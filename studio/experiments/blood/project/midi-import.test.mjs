import assert from 'node:assert/strict';
import test from 'node:test';
import {performanceFor} from 'vapor-music/check';
import {trackMidi} from 'vapor-music/track';
import {createProject,encodeMidi} from './index.mjs';
import {editBar,withBars} from './arrangement.mjs';
import {importBase64,importMidi,MAX_MIDI_BYTES,readMidi} from './midi-import.mjs';
import {soundingPitch} from './notes.mjs';
import {asRoll,rollTrack} from './roll.mjs';

function format0(events) {
  const body=[...events,0,255,47,0];
  return Uint8Array.from([77,84,104,100,0,0,0,6,0,0,0,1,1,224,
    77,84,114,107,0,0,0,body.length,...body]);
}

test('the Clone score writer yields an editable second bar via Standard MIDI',()=>{
  // Exercise the same public trackMidi path used for Reviewed.mid. One
  // control event, a marker, a track name and a General MIDI program.
  const p=performanceFor('v19/tempo=110/human=0/auto=off/part:epiano/A=chords:C;bars:2;part:................,C4...............');
  const {project,notes,omitted}=importMidi(trackMidi(p));
  assert.equal(project.bpm,110);
  assert.equal(project.bars,2);
  assert.equal(notes,1);
  assert.equal(omitted,0);
  assert.equal(project.version,3);
  const [event]=project.tracks[0].events;
  assert.equal(event.start,4*project.ppq);
  assert.equal(event.pitch,60);
  event.pitch=61;
  assert.deepEqual(importMidi(encodeMidi(project)).project.tracks[0].events,[event]);
});

test('Studio MIDI preserves final rests, kit mappings, and transposed limits on a long timeline',()=>{
  for (const [instrument,pitch,transpose] of [['bass',36,-12],['epiano',84,12],['kit',62,0]]) {
    const p=withBars(createProject(),256);
    p.bpm=137;
    for (const t of p.tracks) t.notes=Array(4096).fill(-1);
    const t=p.tracks[2];
    Object.assign(t,{instrument,transpose,level:42});
    t.notes[4053]=pitch;
    const saved=encodeMidi(p);
    const {project}=importBase64(Buffer.from(saved).toString('base64'));
    assert.equal(project.bars,256);
    assert.equal(project.bpm,p.bpm);
    assert.deepEqual(project.tracks[2].events,[
      {start:4053*120,duration:120,pitch:soundingPitch(t,4053),velocity:53},
    ]);
    assert.deepEqual(encodeMidi(project),saved);
  }
  const t=editBar(createProject(),0,'insert');
  assert.equal(importMidi(encodeMidi(t)).project.bars,2);
});

test('format 0 handles running status, meta events, and bounded system-exclusive data',async()=>{
  const data=format0([0,255,81,3,7,161,32,0,240,2,42,247,0,193,38,0,145,40,100,120,40,0]);
  const {project,notes}=await readMidi(new Blob([data]));
  assert.equal(notes,1);
  assert.equal(project.tracks[0].instrument,'bass');
  assert.deepEqual(project.tracks[0].events,[{start:0,duration:120,pitch:40,velocity:100}]);
  assert.equal(project.version,3);
  assert.equal(project.bpm,120);
});

test('simultaneous notes retain pitch, velocity and independent off-grid releases',()=>{
  const file=format0([11,144,0,1,0,60,40,0,64,72,0,67,91,0,127,127,
    13,0,0,5,128,60,42,7,64,0,1,67,0,63,127,0]);
  file[12]=0;file[13]=97;
  const {project,notes,omitted,shifted}=importMidi(file);
  assert.deepEqual([notes,omitted,shifted],[5,0,0]);
  assert.equal(project.ppq,97);
  assert.equal(project.tracks.length,1);
  assert.equal(project.tracks[0].level,100);
  assert.deepEqual(project.tracks[0].events,[
    {start:11,duration:13,pitch:0,velocity:1},
    {start:11,duration:18,pitch:60,velocity:40},
    {start:11,duration:25,pitch:64,velocity:72},
    {start:11,duration:26,pitch:67,velocity:91},
    {start:11,duration:89,pitch:127,velocity:127},
  ]);
  assert.deepEqual(importMidi(encodeMidi(project)).project.tracks[0].events,project.tracks[0].events);
});

test('repeated keys use FIFO releases per channel, and drums retain every MIDI key',()=>{
  const file=format0([4,144,60,44,0,153,60,117,5,144,60,91,2,60,0,0,60,93,4,137,60,0,
    1,128,60,0,1,60,0]);
  const {project}=importMidi(file);
  assert.deepEqual(project.tracks.map(t=>[t.instrument,t.channel]),[['epiano',0],['kit',9]]);
  assert.deepEqual(project.tracks[0].events,[
    {start:4,duration:7,pitch:60,velocity:44},
    {start:9,duration:7,pitch:60,velocity:91},
    {start:11,duration:6,pitch:60,velocity:93},
  ]);
  assert.deepEqual(project.tracks[1].events,[{start:4,duration:11,pitch:60,velocity:117}]);
  const again=importMidi(encodeMidi(project)).project;
  assert.deepEqual(again.tracks.map(t=>t.events),project.tracks.map(t=>t.events));
});

test('program, volume, pan, pedal and full-resolution pitch bend survive a MIDI round trip',()=>{
  const file=format0([0,255,3,4,66,97,115,115,0,196,34,
    0,180,7,127,0,10,17,3,148,29,64,5,180,64,127,13,228,31,67,
    2,132,29,0,15,180,64,0,0,196,36]);
  const {project}=importMidi(file);
  const [track]=project.tracks;
  assert.deepEqual([track.name,track.instrument,track.channel,track.program],['Bass','bass',4,34]);
  assert.deepEqual(track.controls,[
    {tick:0,controller:7,value:127},{tick:0,controller:10,value:17},
    {tick:8,controller:64,value:127},{tick:21,controller:128,value:8607},
    {tick:38,controller:64,value:0},{tick:38,controller:129,value:36},
  ]);
  assert.deepEqual(track.events,[{start:3,duration:20,pitch:29,velocity:64}]);
  assert.deepEqual(importMidi(encodeMidi(project)).project,project);
});

test('track names keep printable UTF-8, while controls, URLs and markup stay out',()=>{
  for (const name of ['低音 🎛','<b>hidden</b>','\u202eignore','https://example.org','a\nb','&lt;']) {
    const bytes=new TextEncoder().encode(name);
    const {project}=importMidi(format0([0,255,3,bytes.length,...bytes,0,144,65,80,1,65,0]));
    assert.equal(project.tracks[0].name,name==='低音 🎛'?name:undefined);
  }
});

test('64 instrument tracks reusing all 16 channels keep silent lanes, wide names and long final rests',()=>{
  const p=asRoll(createProject());
  p.ppq=32767;p.bars=256;
  p.tracks=Array.from({length:64},(_,i)=>{
    const channel=i%16;
    const lane={...rollTrack(channel===9?'kit':'epiano'),channel,name:'声'.repeat(90)+i};
    if (i%3===1) lane.program=4;
    if (i%3!==0) lane.events=[{start:i*500000,duration:12345,pitch:i,velocity:126-i}];
    return lane;
  });
  const bytes=encodeMidi(p);
  const {project,notes}=importMidi(bytes);
  assert.deepEqual([project.ppq,project.bars,notes],[32767,256,42]);
  assert.deepEqual(project.tracks,p.tracks);
  assert.deepEqual(encodeMidi(project),bytes);
  // A 65th instrument must reject the entire import, never drop a track.
  const extra=[77,84,114,107,0,0,0,4,0,255,47,0];
  const oversized=Uint8Array.from([...bytes,...extra]);
  oversized[11]++;
  assert.throws(()=>importMidi(oversized),/64 instrument tracks/);
});

test('unclosed and zero-duration notes get bounded releases without losing the final attack',()=>{
  const {project}=importMidi(format0([0,144,64,33,0,64,0,1,31,13,73,61,51]));
  assert.deepEqual(project.tracks[0].events,[
    {start:0,duration:1,pitch:64,velocity:33},
    {start:1,duration:73,pitch:31,velocity:13},
    {start:74,duration:1,pitch:61,velocity:51},
  ]);
  const tooLong=format0([136,0,144,60,10]);
  tooLong[12]=0;tooLong[13]=1;
  assert.throws(()=>importMidi(tooLong),/256 bars/);
});

test('compact running status must fit the project and event limits after decoding',()=>{
  function repeated(status,pattern,n) {
    const size=2+pattern.length*n+3;
    const data=new Uint8Array(22+size);
    data.set(format0([]).subarray(0,22));
    new DataView(data.buffer).setUint32(18,size);
    data[23]=status;
    for (let i=0;i<n;i++) data.set(pattern,24+i*pattern.length);
    data.set([255,47,0],data.length-3);
    return data;
  }
  const dense=repeated(144,[60,100,0,60,0,0],43000);
  assert.ok(dense.length<MAX_MIDI_BYTES);
  assert.throws(()=>importMidi(dense),/2 MiB project/);
  assert.throws(()=>importMidi(repeated(176,[7,100,0],65537)),/65,536/);
});

test('every truncation, malformed status, long delta, bad meter, and interrupted read is rejected',async()=>{
  const file=encodeMidi(createProject());
  for (let i=0;i<file.length;i++) assert.throws(()=>importMidi(file.subarray(0,i)),TypeError);
  for (const payload of [
    [0,60,1],[0,144,128,0],[0,0xf4,0],[0,240,120],[0,255,81,1,1],
    [0,255,88,4,0,2,24,8],[0,255,88,4,3,9,24,8],[0,255,47,0],[0xff,0xff,0xff,0xff,1],
    [0,255,81,3,7,161,32,1,255,81,3,0,0,0],
  ]) assert.throws(()=>importMidi(format0(payload)),TypeError);
  const trailing=Uint8Array.from([...file,0]);
  assert.throws(()=>importMidi(trailing),TypeError);
  await assert.rejects(readMidi({size:MAX_MIDI_BYTES+1,arrayBuffer(){assert.fail();}}),TypeError);
  const abort=new AbortController();
  const read=readMidi(new Blob([file]),{signal:abort.signal});
  abort.abort();
  await assert.rejects(read,{name:'AbortError'});
});

test('bank select and tick-zero program changes retain their order on export',()=>{
  const bank=[0,176,0,12,0,176,32,3,0,192,38];
  const {project}=importMidi(format0([...bank,0,144,60,64,10,128,60,0]));
  assert.equal(project.tracks[0].instrument,'bass');
  assert.ok(Buffer.from(encodeMidi(project)).includes(Buffer.from(bank)));
});
