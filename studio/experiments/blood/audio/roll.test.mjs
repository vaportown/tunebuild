import assert from 'node:assert/strict';
import test from 'node:test';
import {pathToFileURL} from 'node:url';
import {BEND,rollTrack} from '../project/roll.mjs';
import {transport} from '../transport.mjs';
import {writeWav} from './export.mjs';
import {renderBlocks,renderMix,encodeWav} from './mix.mjs';
import {frameAt,rate,rollPlayback,rollSpan} from './timing.mjs';

const note=(start=13,duration=47,pitch=60,velocity=92)=>({start,duration,pitch,velocity});
const project=(instrument='epiano',events=[note()],bars=1)=>({
  version:3,title:'Test notes',bpm:137,bars,ppq:113,tracks:[{...rollTrack(instrument),events}],
});
const energy=data=>data.reduce((sum,n)=>sum+n*n,0);
const playing=data=>data.some(x=>Math.abs(x)>.0001);

test('polyphony preserves individual off-grid attacks, velocities, levels, and releases',()=>{
  const a=note(),b=note(21,81,66,57),p=project('epiano',[a,b]);
  const left=renderMix(p).left,first=renderMix(project('epiano',[a])).left,second=renderMix(project('epiano',[b])).left;
  const at=Math.round(13*60*44100/(113*137));
  assert.equal(left.findIndex(x=>x!==0),at+1);
  assert.ok(playing(second));
  assert.ok(left.every((x,i)=>Math.abs(x-first[i]-second[i])<1e-6));
  p.tracks[0].level=50;
  assert.ok(renderMix(p).left.every((x,i)=>x===left[i]/2));
  p.tracks[0].muted=true;
  assert.ok(!playing(renderMix(p).left));
  for (const instrument of ['epiano','bass','kit']) {
    const soft=renderMix(project(instrument,[note(0,90,36,20)]));
    const loud=renderMix(project(instrument,[note(0,90,36,112)]));
    assert.ok(energy(loud.left)>energy(soft.left)*2);
  }
});

test('GM percussion uses absolute MIDI keys, including track transpose and overlapping hits',()=>{
  const p=project('kit',[note(0,1,36)]);
  const kick=renderMix(p).left;
  p.tracks[0].transpose=2;
  const snare=renderMix(p).left;
  assert.ok(playing(kick) && playing(snare));
  assert.ok(kick.some((x,i)=>x!==snare[i]));
  assert.deepEqual(snare,renderMix(project('kit',[note(0,6,38)])).left);
  const keys=Array.from({length:47},(_,i)=>note(4*i,2,35+i));
  assert.ok(playing(renderMix(project('kit',keys)).left));
});

test('a bounded long hold reaches its exact release across bars and survives seeking',()=>{
  const p=project('bass',[note(34,1116,45)],4);
  const blocks=[...renderBlocks(p)];
  assert.deepEqual(blocks.map(b=>b.left.length),[77255,77256,77255,77256]);
  const release=frameAt(p,1150)-frameAt(p,904);
  assert.ok(blocks.slice(0,3).every(b=>playing(b.left)));
  assert.ok(playing(blocks[2].left.subarray(release,release+1000)));
  assert.ok(!playing(blocks[2].left.subarray(release+10000)));
  assert.ok(!playing(blocks[3].left));
  const seek=renderBlocks(p,{startTick:904,endTick:1211}).next().value;
  assert.equal(seek.left.length,frameAt(p,1211)-frameAt(p,904));
  assert.deepEqual(seek.left.subarray(0,-300),blocks[2].left.subarray(0,seek.left.length-300));
  p.bars=256;
  p.tracks[0].events[0].duration=256*452-34;
  const last=renderBlocks(p,{startTick:255*452}).next().value;
  assert.ok(playing(last.left));
});

test('CC volume, pan, and expression apply precisely at controller ticks',()=>{
  const p=project('bass',[note(0,430,45)]);
  p.tracks[0].controls=[{tick:0,controller:10,value:0},{tick:14,controller:7,value:0},
    {tick:28,controller:7,value:127},{tick:28,controller:10,value:127},{tick:70,controller:11,value:0}];
  const {left,right}=renderMix(p);
  assert.ok(playing(left) && playing(right));
  assert.ok(left.subarray(frameAt(p,14)).every(x=>!x));
  assert.ok(right.subarray(0,frameAt(p,28)).every(x=>!x));
  assert.ok(right.subarray(frameAt(p,70)).every(x=>!x));
});

test('a bend during a held key changes pitch without moving the release or breaking a seek',()=>{
  const p=project('bass',[note(0,390,57)]);
  const plain=renderMix(p).left;
  p.tracks[0].controls=[{tick:113,controller:BEND,value:16383},{tick:282,controller:BEND,value:8192}];
  const bent=renderMix(p).left;
  const at=frameAt(p,113);
  assert.deepEqual(bent.subarray(0,at),plain.subarray(0,at));
  function crossings(data) {
    let n=0;
    for (let i=at+1;i<at+rate/2;i++) if (data[i-1]<=0 && data[i]>0) n++;
    return n;
  }
  assert.ok(crossings(bent)>crossings(plain)*1.1);
  assert.ok(Math.abs(plain.findLastIndex(Boolean)-bent.findLastIndex(Boolean))<rate/200);
  assert.deepEqual(renderMix(p,{startTick:173}).left,bent.subarray(frameAt(p,173)));
});

test('Texel tracks use independent voice IDs, sustain, and sample-timed wheel and bend',()=>{
  const p=project('texel',[note(408,57),note(427,72),note(499,3)],2);
  p.tracks[0].controls=[{tick:452,controller:64,value:127},{tick:453,controller:1,value:127},
    {tick:454,controller:BEND,value:12288},{tick:491,controller:64,value:0}];
  const calls=[];
  const texel={
    presets:[{name:'Pad',mode:'note',color:.5,motion:.5}],validatePatch:p=>p,
    createEngine(){
      let at=0;
      return {
        on(key,vel,id){calls.push([at,'on',key,vel,id]);},
        off(key,id){calls.push([at,'off',key,id]);},
        wheel(v){calls.push([at,'wheel',v]);},
        bend(v){calls.push([at,'bend',v]);},
        process(left){at+=left.length;},
      };
    },
  };
  const f=t=>frameAt(p,t);
  assert.equal([...renderBlocks(p,{texel})].length,2);
  assert.deepEqual(calls,[[f(408),'on',60,92/127,0],[f(427),'on',60,92/127,1],
    [f(453),'wheel',1],[f(454),'bend',1],[f(491),'off',60,0],[f(499),'off',60,1],
    [f(499),'on',60,92/127,2],[f(502),'off',60,2]]);
  calls.length=0;
  renderMix(p,{texel,soloTrack:0,soloEvent:2});
  assert.deepEqual(calls.filter(e=>e[1]==='on'),[[0,'on',60,92/127,2]]);
});

const moduleName='tunebuild/texel';
test('Texel keeps a chord sounding on both sides of a bar line',{skip:!moduleName},async()=>{
  const texel=await import(moduleName==='tunebuild/texel'?moduleName:pathToFileURL(moduleName));
  const p=project('texel',[note(428,123,60),note(428,94,66)],2);
  const [first,second]=renderBlocks(p,{texel});
  assert.ok(playing(first.left) && playing(second.left));
  assert.ok(playing(renderBlocks(p,{texel,startTick:452}).next().value.left));
});

test('WAV bytes cover the entire arrangement regardless of loop range or cursor',async()=>{
  const p=project('epiano',[note(79,8),note(451,190)],2);
  const selected={project:p,cursor:495,loopStart:365,loopEnd:567};
  const {first,repeat}=rollPlayback(selected,'play',true);
  assert.deepEqual(first.options,{startTick:495,endTick:567});
  assert.deepEqual(repeat.options,{startTick:365,endTick:567});
  const plan=rollPlayback(selected,'wav',true).first;
  assert.equal(plan.count,p.bars);
  assert.equal(plan.total,frameAt(p,904));
  const blocks=[...renderBlocks(p,plan.options)];
  const joined=k=>Float32Array.from([...blocks[0][k],...blocks[1][k]]);
  let bytes;
  await writeWav({frames:plan.total,count:plan.count,read:i=>blocks[i],
    signal:new AbortController().signal,progress(){},
    async save(ext,blob){bytes=new Uint8Array(await blob.arrayBuffer());}});
  assert.deepEqual(bytes,encodeWav({left:joined('left'),right:joined('right'),rate}));
  assert.throws(()=>rollSpan(p,{endTick:905}),RangeError);
  assert.throws(()=>rollSpan(p,{startTick:12,endTick:12}),RangeError);
  assert.throws(()=>rollSpan(p,{soloTrack:0,soloEvent:2}),RangeError);
  assert.throws(()=>rollPlayback(selected,'audition',false),/Select a note/);
});

// Use the actual worker protocol and renderer with a deterministic audio
// clock. No speaker, GUI, files, or wall-clock waits enter these checks.
function playerFixture(t,selected) {
  const nodes=[],ticks=[],messages=[],errors=[];
  let refresh,context;
  const listeners={};
  const elements={play:{classList:{add(){},remove(){}}},clock:{},loop:{ariaPressed:'true'},wav:{},audition:{},
    meter:{width:100,height:40,getContext:()=>({clearRect(){},fillRect(){}})}};
  const globals={
    __AUDIO_WORKER__:'',
    requestAnimationFrame(fn){refresh=fn;},cancelAnimationFrame(){refresh=undefined;},
    document:{addEventListener(){}},window:{addEventListener(name,fn){listeners[name]=fn;}},
    Worker:class {
      postMessage(data){
        messages.push(data);
        if (!data.next) this.blocks=renderBlocks(data.project,data);
        const mix=this.blocks.next().value;
        if (data.last) this.blocks=undefined;
        queueMicrotask(()=>this.onmessage?.({data:{id:data.id,mix}}));
      }
      terminate(){this.blocks=undefined;}
    },
    AudioContext:class {
      constructor(){this.currentTime=5;context=this;}
      resume(){}
      close(){}
      createBuffer(channels,length){return {length,copyToChannel(){}};}
      createBufferSource(){
        const node={connect(){},disconnect(){},start(when){this.when=when;},stop(){this.stopped=true;}};
        nodes.push(node);
        return node;
      }
    },
  };
  const previous=new Map();
  for (const [key,value] of Object.entries(globals)) {
    previous.set(key,Object.getOwnPropertyDescriptor(globalThis,key));
    globalThis[key]=value;
  }
  t.after(()=>{
    listeners.pagehide({persisted:false});
    for (const [key,descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis,key,descriptor);
      else delete globalThis[key];
    }
  });
  const player=transport({get:key=>elements[key],selection:()=>selected,playhead:tick=>ticks.push(tick),
    status(){},report(error){if (error) errors.push(error);}});
  return {player,nodes,ticks,messages,elements,errors,advance(time){context.currentTime=time;refresh();}};
}

test('play, seek, and audition replace scheduled nodes and follow the audio clock over loop boundaries',async t=>{
  const p=project('epiano',[note(92,100),note(151,100)],2);
  const selected={project:p,lane:0,eventIndex:1,cursor:137,loopStart:79,loopEnd:297};
  const {player,nodes,ticks,messages,errors,advance}=playerFixture(t,selected);
  await player.seek(120);
  assert.equal(nodes.length,0);
  await player.play();
  assert.deepEqual(errors,[]);
  assert.equal(player.playing,true);
  assert.equal(nodes.length,2);
  assert.equal(nodes[0].loop,false);
  assert.equal(nodes[1].loop,true);
  assert.equal(nodes[0].buffer.length,frameAt(p,297)-frameAt(p,137));
  assert.equal(nodes[1].buffer.length,frameAt(p,297)-frameAt(p,79));
  assert.equal(nodes[1].when,nodes[0].when+nodes[0].buffer.length/rate);
  assert.ok(Math.abs(ticks.at(-1)-137)<.01);
  advance(nodes[1].when+1/rate);
  assert.ok(Math.abs(ticks.at(-1)-79)<.02);
  await player.seek(5);
  assert.ok(nodes[0].stopped && nodes[1].stopped);
  assert.equal(messages.at(-1).startTick,79);
  assert.equal(nodes[2].loop,true);
  await player.audition(0,1);
  assert.ok(nodes[2].stopped);
  assert.equal(player.playing,false);
  assert.equal(messages.at(-1).soloEvent,1);
  assert.equal(nodes.at(-1).loop,false);
  player.stop();
  assert.equal(ticks.at(-1),-1);
  await player.audition(0,99);
  assert.match(errors.at(-1).message,/Select a note/);
});

test('a partial first bar and multi-bar repeat use at most three scheduled blocks',async t=>{
  const p=project('bass',[note()],8);
  const selected={project:p,cursor:1101,loopStart:541,loopEnd:1280};
  const {player,nodes,messages,errors,elements}=playerFixture(t,selected);
  await player.play();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(errors,[]);
  assert.equal(nodes.length,3);
  assert.deepEqual(messages.map(m=>m.last),[true,false,true]);
  assert.equal(nodes[2].when,nodes[0].when+(frameAt(p,1280)-frameAt(p,1101)+frameAt(p,993)-frameAt(p,541))/rate);
  assert.ok(nodes.every(n=>!n.loop));
  await elements.loop.onclick();
  assert.equal(elements.loop.ariaPressed,'false');
  assert.equal(messages.slice(3)[0].endTick,p.ppq*4*p.bars);
  assert.ok(nodes.slice(0,3).every(n=>n.stopped));
  player.stop();
  assert.deepEqual(errors,[]);
});

test('a seek during rendering suppresses stale playback and respects the selected loop',async t=>{
  const p=project('epiano',[note(314,172)],2);
  const selected={project:p,lane:0,eventIndex:0,cursor:0,loopStart:452,loopEnd:621};
  const {player,nodes,ticks,messages,errors}=playerFixture(t,selected);
  const loading=player.play(527);
  await player.seek(42);
  await loading;
  assert.deepEqual(messages.map(m=>m.startTick),[527,452]);
  assert.deepEqual(errors,[]);
  assert.equal(nodes.length,1);
  assert.equal(nodes[0].loop,true);
  assert.equal(ticks.at(-1),452);
  await player.audition(0,0);
  assert.equal(ticks.at(-1),314);
  player.stop();
  assert.ok(nodes.every(n=>n.stopped));
});

test('a dense 64-track bar stays finite and limited at maximum MIDI resolution',()=>{
  const p=project('bass',[],256);
  p.ppq=32767;
  p.bpm=180;
  const start=255*4*p.ppq;
  p.tracks=Array.from({length:64},()=>({...rollTrack('bass'),events:[note(start,131068,48,127)]}));
  const reader=renderBlocks(p,{startTick:start});
  const {left,right}=reader.next().value;
  assert.equal(left.length,58800);
  assert.ok(left.some(x=>Math.abs(x)>.95));
  assert.ok([left,right].every(samples=>samples.every(x=>Number.isFinite(x)&&Math.abs(x)<=1)));
  assert.ok(reader.next().done);
  assert.throws(()=>rollSpan(p,{startTick:start+2,endTick:start+3}),/longer/);
});

test('turning off a repeating range continues from the audible tick on the second pass',async t=>{
  const p={...project('epiano',[],5),bpm:120,ppq:480};
  const selection={project:p,cursor:480,loopStart:480,loopEnd:960};
  const {player,nodes,messages,elements,errors,advance,ticks}=playerFixture(t,selection);
  await player.play();
  advance(nodes[0].when+frameAt(p,720)/rate);
  assert.equal(Math.round(ticks.at(-1)),720);
  const before=messages.length;
  await elements.loop.onclick();
  assert.deepEqual(errors,[]);
  assert.equal(messages[before].startTick,720);
  assert.equal(Math.round(ticks.at(-1)),720);
});

test('seeking into a long Texel hit or held voice preserves its original attack and phase',{skip:!moduleName},async()=>{
  const texel=await import(moduleName==='tunebuild/texel'?moduleName:pathToFileURL(moduleName));
  for (const mode of ['hit','note']) {
    const patch=texel.validatePatch({...texel.presets[0],mode,duration:8,time:1});
    const p={...project('texel',[note(0,mode==='hit'?120:5400,Math.round(patch.root),110)],3),ppq:480,bpm:120};
    p.tracks[0].patch=patch;
    const full=[...renderBlocks(p,{texel})][2],seek=renderBlocks(p,{texel,startTick:3840}).next().value;
    assert.ok(playing(full.left));
    for (const key of ['left','right']) {
      const mismatch=full[key].findIndex((x,i)=>x!==seek[key][i]);
      assert.equal(mismatch,-1,mode+' '+key+' at '+mismatch);
    }
  }
});
