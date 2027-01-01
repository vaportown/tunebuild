import assert from 'node:assert/strict';
import {test} from 'node:test';
import {pathToFileURL} from 'node:url';
import {createProject,encodeMidi,history,MAX_PROJECT_BYTES,parseProject,
  readProject,serializeProject,validateProject} from './index.mjs';
import {soundingPitch} from './notes.mjs';
import {asRoll,rollTrack} from './roll.mjs';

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

test('v3 keeps equal notes, controls and silent tracks through save, undo and redo',()=>{
  const p=asRoll(createProject());
  const t=p.tracks[0];
  assert.equal(asRoll(p),p);
  t.name='Keys 🎹';
  t.channel=15;
  t.program=127;
  t.events.push({start:1919,duration:1,pitch:127,velocity:1},{...t.events[0],velocity:17});
  t.controls=[{tick:1920,controller:64,value:0},{tick:0,controller:128,value:0}];
  p.tracks.push(rollTrack('kit'));
  const stack=history(p),saved=stack.current;
  assert.deepEqual(saved.tracks[0].events.map(e=>e.velocity),[100,17,1]);
  assert.deepEqual(saved.tracks[0].controls.map(e=>e.tick),[0,1920]);
  assert.deepEqual(parseProject(serializeProject(p)),saved);
  t.events[0].velocity=1;
  t.controls[0].tick=1900;
  const next=stack.push(p);
  assert.deepEqual(stack.undo(),saved);
  assert.deepEqual(stack.redo(),next);
  const empty={...p,tracks:[rollTrack()]};
  assert.deepEqual(history(empty).current,empty);
});

test('v3 rejects malformed tracks, unbounded events and extra fields without changing history',()=>{
  const original=asRoll(createProject()),stack=history(original);
  const redo=stack.push({...original,title:'Next'});
  stack.undo();
  const bad=[
    p=>p.version=4,p=>p.bars=0,p=>p.bars=257,p=>delete p.bars,p=>p.ppq=0,p=>p.ppq=32768,
    p=>p.ppq=.5,p=>p.tracks=[],p=>p.tracks=Array(65).fill(rollTrack()),p=>delete p.tracks[1],
    (_,t)=>t.events=null,(_,t)=>delete t.events[0],(_,t)=>t.notes=[],(_,t)=>t.name='<b>name</b>',
    (_,t)=>t.name='x'.repeat(97),(_,t)=>t.name='\u200e',(_,t)=>t.name='   ',(_,t)=>t.channel=16,
    (_,t)=>t.program=128,(_,t)=>t.controls=[null],(_,t)=>t.controls=undefined,
    (_,t)=>t.events=Array(65537),(_,t,e)=>e.start=-1,(_,t,e)=>e.duration=0,
    (_,t,e)=>e.start=1920,(_,t,e)=>e.duration=1921,(_,t,e)=>e.pitch=128,
    (_,t,e)=>e.pitch=-1,(_,t,e)=>e.velocity=0,(_,t,e)=>e.velocity=128,(_,t,e)=>e.other=3,
    (_,t,e,c)=>c.tick=1921,(_,t,e,c)=>c.tick=-1,(_,t,e,c)=>c.controller=130,
    (_,t,e,c)=>c.value=128,(_,t,e,c)=>c.other=1,(_,t,e,c)=>Object.assign(c,{controller:128,value:16384}),
  ];
  for (const mutate of bad) {
    const p=structuredClone(original),t=p.tracks[0];
    const control={tick:0,controller:7,value:100};
    t.controls=[control];
    mutate(p,t,t.events[0],control);
    assert.throws(()=>stack.reset(p),TypeError,String(mutate));
    assert.throws(()=>stack.push(p),TypeError,String(mutate));
    assert.deepEqual(stack.current,original);
  }
  assert.deepEqual(stack.redo(),redo);
});

test('oversized v3 snapshots fail before a history reset can discard redo',()=>{
  const p=asRoll(createProject()),stack=history(p);
  stack.push({...p,title:'Reopen'});
  stack.undo();
  p.tracks[0].events=Array(43000).fill(p.tracks[0].events[0]);
  assert.ok(JSON.stringify(p).length>MAX_PROJECT_BYTES);
  assert.throws(()=>validateProject(p),RangeError);
  assert.throws(()=>stack.reset(p),RangeError);
  assert.equal(stack.redo().title,'Reopen');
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

test('v3 writes absolute key releases, per-note gain, CC, program and bend in tick order',()=>{
  const project=asRoll(createProject());
  const track=project.tracks[0];
  Object.assign(track,{level:50,transpose:5,channel:3,program:12,name:'Test',
    controls:[{tick:7,controller:10,value:29},{tick:9,controller:128,value:16383},
      {tick:30,controller:129,value:42}],
    events:[{start:7,pitch:55,velocity:1,duration:6},{start:7,pitch:127,velocity:98,duration:25},
      {start:13,pitch:55,velocity:47,duration:2}]});
  const events=readMidi(encodeMidi(project))[1];
  assert.deepEqual(events.slice(1),[
    [0,195,12],[7,179,10,29],[7,147,60,1],[7,147,127,49],[9,227,127,127],
    [13,131,60,0],[13,147,60,24],[15,131,60,0],[30,195,42],[32,131,127,0],[1920,255,47],
  ]);
  track.muted=true;
  assert.ok(!readMidi(encodeMidi(project))[1].some(([,status])=>status===147));
});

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
