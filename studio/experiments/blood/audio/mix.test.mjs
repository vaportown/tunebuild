import assert from 'node:assert/strict';
import test from 'node:test';
import {pathToFileURL} from 'node:url';
import {renderAudition} from '../../../src/audition-render.mjs';
import {createProject} from '../project/index.mjs';
import {encodeWav,renderMix} from './mix.mjs';

const texelModule='tunebuild/texel';
const channels=['left','right'];
function control(instrument='epiano',step=0) {
  const project=createProject();
  const track=project.tracks[0];
  track.instrument=instrument;
  track.level=100;
  track.notes.fill(-1);
  track.notes[step]=60;
  return project;
}

function sameAudio(actual,expected,scale=1) {
  for (const side of channels) {
    assert.equal(actual[side].length,expected[side].length);
    assert.ok(actual[side].every((sample,i)=>sample===Math.fround(expected[side][i]*scale)));
  }
}

test('the grid uses absolute sample positions at uneven tempos and one exact bar',()=>{
  for (const bpm of [60,119,137,180]) {
    const project=control('epiano',15);
    project.bpm=bpm;
    const audio=renderMix(project);
    assert.equal(audio.rate,44100);
    assert.deepEqual(audio.bars,Array.from({length:17},(_,i)=>Math.round(44100*15*i/bpm)));
    for (const side of channels) {
      const data=audio[side];
      assert.equal(data.length,audio.bars[16]);
      assert.ok(data.subarray(0,audio.bars[15]-1).every(x=>x===0));
      assert.ok(data.subarray(audio.bars[15]).some(x=>Math.abs(x)>.001));
      assert.equal(Math.abs(data.at(-1)),0);
    }
  }
});

test('an isolated selection at the last step auditions immediately through the web renderer',()=>{
  const project=control('epiano',15);
  const voice=project.tracks[0];
  voice.transpose=-12;
  const mix=renderMix(project,{soloStep:15,soloTrack:0});
  const reference=renderAudition({
    score:'v19/tempo=120/human=0/auto=off/keys:epiano/A=chords:C;keys:C3...............',
    part:'keys',hit:{beat:0},
  });
  assert.deepEqual(mix.bars,[0,28665]);
  sameAudio(mix,reference);
  assert.equal(voice.notes[15],60);
  const empty=renderMix(project,{soloStep:1,soloTrack:0});
  assert.ok(channels.every(side=>empty[side].every(x=>x===0)));
});

test('bass, kit, transpose, level, mute and solo affect the same track across renders',()=>{
  const project=control('bass');
  project.tracks[0].level=50;
  project.tracks[2].notes[0]=60;
  project.tracks[2].transpose=2;
  project.tracks[2].muted=true;
  const bass=renderAudition({score:'v19/tempo=120/human=0/auto=off/bass:sub/A=chords:C;bass:C4...............'});
  sameAudio(renderMix(project),bass,.5);
  project.tracks[2].muted=false;
  const snare=renderAudition({score:'v19/tempo=120/human=0/auto=off/drums:k909/A=bars:1;drums.s:x...............'});
  sameAudio(renderMix(project,{soloTrack:2}),snare,.8);
  project.tracks[0].level=0;
  sameAudio(renderMix(project),snare,.8);
  assert.ok(renderMix(project,{soloTrack:0}).left.every(x=>x===0));
});

test('a hot sum fits full scale and the site encoder writes the auditioned stereo frames',()=>{
  const project=control('bass');
  for (const t of project.tracks) Object.assign(t,structuredClone(project.tracks[0]));
  const audio=renderMix(project);
  assert.ok(channels.every(side=>audio[side].every(x=>Math.abs(x)<=1)));
  const wav=encodeWav(audio);
  const view=new DataView(wav.buffer,wav.byteOffset,wav.byteLength);
  assert.equal(Buffer.from(wav.subarray(0,4)).toString(),'RIFF');
  assert.equal(view.getUint16(22,true),2);
  assert.equal(view.getUint32(24,true),44100);
  assert.equal(view.getUint16(34,true),16);
  assert.equal(wav.length,44+audio.left.length*4);
  for (const i of [45,400,3100]) for (const [c,side] of channels.entries())
    assert.ok(Math.abs(view.getInt16(44+i*4+c*2,true)-audio[side][i]*32767)<2);
});

test('invalid selections, unavailable instruments and invalid samples are rejected',()=>{
  assert.throws(()=>renderMix(control(),{soloStep:16}),RangeError);
  assert.throws(()=>renderMix(control(),{soloTrack:1.5}),RangeError);
  assert.throws(()=>renderMix(control('texel')),/Texel/);
  assert.throws(()=>renderMix({...control(),bpm:0}));
  assert.throws(()=>encodeWav({left:Float32Array.of(NaN),right:Float32Array.of(1),rate:44100}));
  assert.throws(()=>encodeWav({left:Float32Array.of(0),right:new Float32Array(2),rate:44100}));
});

test('Texel receives the selected patch, normalized knobs and a sample-accurate note gate',()=>{
  const project=control('texel',13);
  const calls=[];
  const preset=Object.freeze({name:'Fixture',mode:'note',color:.5,motion:.5});
  const texel={
    presets:[preset],
    validatePatch:p=>p,
    createEngine(patch,rate) {
      assert.equal(rate,44100);
      assert.deepEqual(patch,{...preset,color:.25,motion:.75});
      let cursor=0;
      return {
        on(key,velocity,id) {calls.push(['on',cursor,key,velocity,id]);},
        off(key,id) {calls.push(['off',cursor,key,id]);},
        process(left,right) {assert.equal(left.length,right.length);cursor+=left.length;},
      };
    },
  };
  project.bpm=137;
  Object.assign(project.tracks[0],{color:25,motion:75,transpose:7});
  const mix=renderMix(project,{texel});
  assert.deepEqual(calls,[['on',mix.bars[13],67,1,13],['off',mix.bars[14],67,13]]);
});

test('real Texel WASM renders both factory and imported TXL1 patches',
  {skip:!texelModule && 'Set TEXEL_MODULE to tunebuild/texel or the Texel public entry file.'},async()=>{
    const texel=await import(texelModule==='tunebuild/texel'?texelModule:pathToFileURL(texelModule));
    const project=control('texel');
    const track=project.tracks[0];
    track.preset=2;
    const patch=texel.decodePatch(texel.encodePatch(texel.presets[2]));
    const factory=renderMix(project,{texel});
    assert.ok(factory.left.some(x=>Math.abs(x)>.001));
    track.preset=1;
    track.patch=patch;
    const copy=structuredClone(project);
    sameAudio(renderMix(project,{texel}),factory);
    assert.deepEqual(project,copy);
    track.color=13;
    assert.ok(renderMix(project,{texel}).left.some((x,i)=>x!==factory.left[i]));
    // Textures ignore key pitch, so transpose must shift the tune knob
    // during playback without changing the custom or factory patch.
    track.patch=texel.presets.find(p=>p.mode==='texture');
    const texture=renderMix(project,{texel,soloStep:0});
    track.transpose=12;
    const unchanged=structuredClone(project);
    const shifted=renderMix(project,{texel,soloStep:0});
    assert.ok(shifted.left.some((x,i)=>x!==texture.left[i]));
    assert.deepEqual(project,unchanged);
  });
