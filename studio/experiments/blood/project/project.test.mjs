import assert from 'node:assert/strict';
import {test} from 'node:test';
import {pathToFileURL} from 'node:url';
import {createProject,encodeMidi,history,MAX_PROJECT_BYTES,parseProject,
  readProject,serializeProject,validateProject} from './index.mjs';
import {soundingPitch} from './notes.mjs';

test('a new project opens offline, round-trips Unicode and keeps one isolated control note',async()=>{
  const p=createProject();
  p.title='試作 🎹';
  assert.deepEqual(p.tracks.map(t=>t.instrument),['epiano','bass','kit','epiano']);
  assert.deepEqual(p.tracks.flatMap(t=>t.notes).filter(n=>n!==-1),[60]);
  const json=serializeProject(p);
  const opened=await readProject(new Blob([json]));
  assert.deepEqual(opened,p);
  assert.equal(serializeProject(opened),json);
  assert.deepEqual(parseProject(json),p);
  const fresh=validateProject(opened);
  fresh.tracks[0].notes[0]=84;
  assert.equal(opened.tracks[0].notes[0],60);
  assert.equal(fresh.tracks[1].notes[0],-1);
});

test('typing groups never replace the preceding edit when text returns to its original value',()=>{
  const original=createProject(),stack=history(original),group=Symbol();
  const edit=stack.push({...original,bpm:103});
  for (const title of ['t','te','Untitled','D','DJ']) stack.push({...edit,title},{group});
  assert.equal(stack.current.title,'DJ');
  assert.deepEqual(stack.undo(),edit);
  assert.deepEqual(stack.undo(),original);
  assert.deepEqual(stack.redo(),edit);
  stack.push({...edit,title:'T'},{group});
  assert.deepEqual(stack.undo(),edit);
});

test('unsupported, partial, and out-of-range documents fail before replacing the project',()=>{
  const bad=[
    p=>p.version=2, p=>p.title=' ', p=>p.title='x'.repeat(97), p=>p.title='\ud800',
    p=>p.title='https://example.org/input',p=>p.title='abc\n',p=>p.bpm=59,p=>p.bpm=181,
    p=>p.bpm=120.5,p=>p.tracks.length=5,p=>delete p.tracks[1],p=>p.sourceUrl='private',
    (_,t)=>t.instrument='unknown',(_,t)=>t.notes[0]=35,(_,t)=>t.notes[0]=85,
    (_,t)=>t.notes[0]=null,(_,t)=>t.notes[0]=NaN,(_,t)=>delete t.notes[2],
    (_,t)=>t.notes.length=15,(_,t)=>t.notes=Array(17).fill(-1),(_,t)=>t.muted=0,
    (_,t)=>t.level=-1,(_,t)=>t.level=101,(_,t)=>t.transpose=-13,(_,t)=>t.transpose=13,
    (_,t)=>t.color=0.5,(_,t)=>t.motion=Infinity,(_,t)=>t.preset=60,(_,t)=>t.preset='1',
    (_,t)=>t.hold=true,
    (_,t)=>t.patch={},(_,t)=>t.samples=[0,1],(_,t)=>t.providerKey='unknown',
  ];
  const a=createProject(),b=createProject();
  b.bpm=180;
  const stack=history(a);
  stack.push(b);
  stack.undo();
  for (const mutate of bad) {
    const p=createProject();
    mutate(p,p.tracks[0]);
    assert.throws(()=>stack.reset(p),TypeError,String(mutate));
    assert.throws(()=>stack.push(p),TypeError,String(mutate));
    assert.deepEqual(stack.current,a);
    assert.equal(stack.canRedo,true);
  }
  assert.deepEqual(stack.redo(),b);
});

test('bounded UTF-8 input, truncation and an interrupted read never produce a candidate',async()=>{
  const json=serializeProject(createProject());
  const bytes=new TextEncoder().encode(json);
  assert.throws(()=>parseProject(json.slice(0,-1)),TypeError);
  assert.throws(()=>parseProject(Uint8Array.of(0xff)),TypeError);
  assert.throws(()=>parseProject('🎛'.repeat(MAX_PROJECT_BYTES/4+1)),RangeError);
  assert.throws(()=>parseProject(json.replace('"version"', '"__proto__":{}, "version"')),TypeError);
  await assert.rejects(readProject({size:MAX_PROJECT_BYTES+1,arrayBuffer(){assert.fail();}}),RangeError);
  await assert.rejects(readProject({size:bytes.length+1,arrayBuffer:()=>bytes.buffer}),TypeError);
  const abort=new AbortController();
  const pending=readProject(new Blob([bytes]),{signal:abort.signal});
  abort.abort();
  await assert.rejects(pending,{name:'AbortError'});
  await assert.rejects(readProject({size:bytes.length,arrayBuffer(){assert.fail();}},
    {signal:abort.signal}),{name:'AbortError'});
});

test('undo snapshots stay isolated, identical edits retain redo, and new branches truncate it',()=>{
  const a=createProject();
  const stack=history(a);
  a.bpm=180;
  assert.equal(stack.current.bpm,120);
  const edited=stack.push(a);
  edited.tracks[0].notes[0]=73;
  assert.equal(stack.current.tracks[0].notes[0],60);
  assert.equal(stack.canUndo,true);
  stack.undo();
  const reorder=Object.fromEntries(Object.entries(stack.current).reverse());
  assert.deepEqual(stack.push(reorder),createProject());
  assert.equal(stack.canRedo,true);
  assert.equal(stack.redo().bpm,180);
  stack.undo();
  stack.push({...stack.current,bpm:60});
  assert.equal(stack.canRedo,false);
  assert.equal(stack.redo().bpm,60);
  for (let bpm=61;bpm<=100;bpm++) stack.push({...stack.current,bpm});
  let count=0;
  while (stack.canUndo) {stack.undo();count++;}
  assert.equal(count,32);
  assert.equal(stack.undo().bpm,68);
  stack.reset(createProject());
  assert.equal(stack.canUndo || stack.canRedo,false);
});

test('Texel never silently falls back to a different voice',()=>{
  const p=createProject();
  p.tracks[3].instrument='texel';
  assert.throws(()=>validateProject(p),/Texel/);
  assert.throws(()=>parseProject(JSON.stringify(p)),/Texel/);
  // MIDI only uses the grid and can be salvaged without a synth module.
  assert.ok(encodeMidi(p).length>0);
});

// Independent reader for this writer's SMF subset. Check declared chunk
// sizes, the tick of each event, and the complete end-of-track message.
function readMidi(bytes) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
  let i=0;
  function chunk(tag) {
    assert.equal(String.fromCharCode(...bytes.slice(i,i+4)),tag);
    i+=8;
    const end=i+view.getUint32(i-4);
    assert.ok(end<=bytes.length);
    return end;
  }
  const head=chunk('MThd');
  assert.equal(view.getUint16(i),1);
  const count=view.getUint16(i+2);
  assert.equal(view.getUint16(i+4),480);
  i+=6;
  assert.equal(i,head);
  const tracks=[];
  while (i<bytes.length) {
    const end=chunk('MTrk'),events=[];
    let tick=0;
    while (i<end) {
      let n=0,b;
      do {
        assert.ok(i<end);
        b=bytes[i++];
        n=n*128+(b&127);
      } while (b&128);
      tick+=n;
      const status=bytes[i++];
      if (status===255) {
        const kind=bytes[i++],size=bytes[i++];
        events.push([tick,status,kind,...bytes.slice(i,i+size)]);
        i+=size;
      } else {
        const size=(status&240)===192?1:2;
        const args=bytes.slice(i,i+size);
        assert.ok(args.every(x=>x<128));
        events.push([tick,status,...args]);
        i+=size;
      }
    }
    assert.equal(i,end);
    assert.deepEqual(events.at(-1),[1920,255,47]);
    tracks.push(events);
  }
  assert.equal(tracks.length,count);
  return tracks;
}

test('four lanes, one tempo map, rests, adjacent key releases, and silent tracks survive MIDI export',()=>{
  const p=createProject();
  p.bpm=60;
  const [keys,bass,kit,fourth]=p.tracks;
  keys.notes[0]=-1;
  keys.notes[14]=keys.notes[15]=84;
  keys.transpose=12;
  keys.level=50;
  bass.notes[0]=36;
  bass.level=0;
  kit.notes[0]=60;
  kit.transpose=-10;
  kit.level=100;
  fourth.notes[0]=60;
  fourth.muted=true;
  const midi=encodeMidi(p);
  assert.ok(midi instanceof Uint8Array);
  const tracks=readMidi(midi);
  assert.equal(tracks.length,5);
  assert.deepEqual(tracks[0].slice(0,2),[[0,255,81,15,66,64],[0,255,88,4,2,24,8]]);
  const notes=events=>events.filter(([,status])=>[128,144].includes(status&240));
  assert.deepEqual(notes(tracks[1]),[
    [1680,144,96,64],[1800,128,96,0],[1800,144,96,64],[1920,128,96,0],
  ]);
  assert.deepEqual(notes(tracks[2]),[]);
  assert.deepEqual(notes(tracks[3]),[[0,153,38,127],[120,137,38,0]]);
  assert.deepEqual(notes(tracks[4]),[]);
  assert.equal(soundingPitch(kit,1),-1);
  assert.equal(soundingPitch(keys,14),96);
});

test('Texel holds in exported MIDI include rests and release before a new key',()=>{
  const p=createProject();
  const lane=p.tracks[0];
  Object.assign(lane,{instrument:'texel',hold:true,preset:59,level:100});
  lane.notes[9]=65;
  lane.notes[10]=65;
  const events=readMidi(encodeMidi(p))[1].filter(([,status])=>[128,144].includes(status));
  assert.deepEqual(events,[
    [0,144,60,127],[1080,128,60,0],[1080,144,65,127],[1200,128,65,0],
    [1200,144,65,127],[1920,128,65,0],
  ]);
  for (const bad of [1,'yes',null]) {
    lane.hold=bad;
    assert.throws(()=>encodeMidi(p));
  }
});

const texelModule='tunebuild/texel';
if (texelModule) test('compact and detailed patches survive edits and file round trips',async()=>{
  const texel=await import(texelModule==='tunebuild/texel'?texelModule:pathToFileURL(texelModule));
  const options={texel},p=createProject(options);
  assert.equal(p.tracks[3].instrument,'texel');
  const stack=history(p,options);
  for (const patch of texel.presets) {
    const next=stack.current;
    next.tracks[3].patch=patch;
    stack.push(next);
    const saved=serializeProject(stack.current,options);
    const restored=parseProject(saved,options);
    assert.deepEqual(texel.encodePatch(restored.tracks[3].patch),texel.encodePatch(patch));
    assert.throws(()=>parseProject(saved),/Texel/);
  }
  const before=stack.current;
  const corrupt=stack.current;
  corrupt.tracks[3].patch.model.frequency[0]=Infinity;
  assert.throws(()=>stack.reset(corrupt),/Texel/);
  assert.deepEqual(stack.current,before);
  stack.undo();
  assert.deepEqual(stack.redo(),before);
});
