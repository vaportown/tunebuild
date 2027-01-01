import assert from 'node:assert/strict';
import test from 'node:test';
import {pathToFileURL} from 'node:url';
import {check} from 'vapor-music/check';
import {createRenderer} from 'vapor-music/audio';
import {createProject} from '../project/index.mjs';
import {editBar} from '../project/arrangement.mjs';
import {encodeWav,renderBlocks,renderMix} from './mix.mjs';
import {writeWav} from './export.mjs';

function fixture() {
  const p=editBar(createProject(),0,'insert');
  p.bpm=137;
  p.tracks[0].notes[0]=-1;
  p.tracks[0].notes[15]=60;
  p.tracks[0].level=100;
  return p;
}

test('a crossing note retains the web renderer tail across unequal bar lengths',()=>{
  const blocks=renderBlocks(fixture());
  const first=blocks.next().value,second=blocks.next().value;
  assert.equal(first.left.length,77255);
  assert.equal(second.left.length,77256);
  assert.equal(first.left.length+second.left.length,Math.round(44100*480/137));
  assert.ok(blocks.next().done);
  const score='v19/tempo=137/human=0/auto=off/part:epiano/A=chords:C;bars:2;part:...............C4,................';
  const reference=createRenderer(check(score).performance,{rate:44100,tail:.01}).render(first.left.length+4096);
  for (const [i,channel] of ['left','right'].entries()) {
    assert.ok(Math.abs(first[channel].at(-1))>.001);
    assert.ok(Math.abs(second[channel][0])>.001);
    assert.deepEqual(reference[i].subarray(first.left.length),second[channel].subarray(0,4096));
    assert.equal(Math.abs(second[channel].at(-1)),0);
  }
});

test('an audition in the final bar starts at the selected step without an earlier tail',()=>{
  const p=fixture();
  assert.ok(renderMix(p,{soloStep:16}).left.every(x=>x===0));
  p.tracks[0].notes[31]=60;
  assert.ok(renderMix(p,{soloStep:31}).left.some(x=>Math.abs(x)>.01));
  assert.throws(()=>renderMix(p,{soloStep:32}),RangeError);
});

test('a held Texel key spans bar lines and stops before the next strike or song end',()=>{
  const p=fixture();
  const track=p.tracks[0];
  Object.assign(track,{instrument:'texel',hold:true});
  track.notes[22]=62;
  const events=[];
  const texel={
    presets:[{name:'Pad',mode:'note',color:.5,motion:.5}], validatePatch:p=>p,
    createEngine() {
      let at=0;
      return {
        on(key,velocity,id){events.push([at,'on',key,id]);},
        off(key,id){events.push([at,'off',key,id]);},
        process(left){at+=left.length;},
      };
    },
  };
  const frame=i=>Math.round(44100*15*i/137);
  assert.equal([...renderBlocks(p,{texel})].length,2);
  assert.deepEqual(events,[[frame(15),'on',60,15],[frame(22),'off',60,15],
    [frame(22),'on',62,22],[frame(32),'off',62,22]]);
  events.length=0;
  const solo=renderMix(p,{texel,soloStep:15,soloTrack:0});
  assert.equal(solo.left.length,frame(16));
  assert.deepEqual(events,[[0,'on',60,0],[frame(16),'off',60,0]]);
});

const moduleName='tunebuild/texel';
test('Texel keeps its voice alive across a bar line',{skip:!moduleName},async()=>{
  const texel=await import(moduleName==='tunebuild/texel'?moduleName:pathToFileURL(moduleName));
  const p=fixture();
  Object.assign(p.tracks[0],{instrument:'texel',patch:texel.presets[0]});
  const [a,b]=renderBlocks(p,{texel});
  assert.ok(a.left.some(x=>Math.abs(x)>.001));
  assert.ok(b.left.some(x=>Math.abs(x)>.001));
});

test('chunked browser WAV bytes include one header and one continuous dither sequence',async()=>{
  const blocks=[...renderBlocks(fixture())],frames=blocks.reduce((n,b)=>n+b.left.length,0);
  const read=async i=>blocks[i];
  let bytes;
  await writeWav({frames,count:blocks.length,read,signal:new AbortController().signal,progress(){},
    async save(ext,blob){assert.equal(ext,'wav');bytes=new Uint8Array(await blob.arrayBuffer());}});
  const join=key=>Float32Array.from([...blocks[0][key],...blocks[1][key]]);
  assert.deepEqual(bytes,encodeWav({left:join('left'),right:join('right'),rate:44100}));
});

test('native WAV writes wait for bounded acknowledgments and abort interrupted files',async()=>{
  const controller=new AbortController();
  const frames=88200;
  const calls=[];
  const bridge={async postMessage(message){
    calls.push(message.op);
    if (message.op==='begin') assert.equal(message.size,44+4*frames);
    if (message.op==='append') {
      assert.ok(Buffer.from(message.base64,'base64').length<=256*1024);
      controller.abort();
    }
    return true;
  }};
  const read=()=>({left:new Float32Array(frames),right:new Float32Array(frames)});
  const opts={frames,read,count:1,bridge,name:'Control.wav',signal:controller.signal,progress(){}};
  await assert.rejects(writeWav(opts),{name:'AbortError'});
  assert.deepEqual(calls,['begin','append','abort']);
  calls.length=0;
  await writeWav({...opts,signal:new AbortController().signal});
  assert.deepEqual(calls,['begin','append','append','end']);
});
