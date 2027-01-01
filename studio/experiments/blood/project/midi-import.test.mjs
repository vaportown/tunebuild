import assert from 'node:assert/strict';
import test from 'node:test';
import {performanceFor} from 'vapor-music/check';
import {trackMidi} from 'vapor-music/track';
import {createProject,encodeMidi} from './index.mjs';
import {editBar,withBars} from './arrangement.mjs';
import {importBase64,importMidi,MAX_MIDI_BYTES,readMidi} from './midi-import.mjs';
import {soundingPitch} from './notes.mjs';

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
  assert.equal(project.tracks[0].notes[16],60);
  project.tracks[0].notes[16]=61;
  assert.equal(importMidi(encodeMidi(project)).project.tracks[0].notes[16],61);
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
    assert.equal(soundingPitch(project.tracks[2],4053),soundingPitch(t,4053));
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
  assert.equal(project.tracks[0].notes[0],40);
  assert.equal(project.version,1);
  assert.equal(project.bpm,120);
});

test('an overfull grid reports dropped attacks and octave shifts',()=>{
  const {notes,omitted,shifted}=importMidi(format0([0,144,12,90,...Array(4).fill([0,60,90]).flat()]));
  assert.equal(notes,4);
  assert.equal(omitted,1);
  assert.equal(shifted,1);
});

test('every truncation, malformed status, long delta, bad meter, and interrupted read is rejected',async()=>{
  const file=encodeMidi(createProject());
  for (let i=0;i<file.length;i++) assert.throws(()=>importMidi(file.subarray(0,i)),TypeError);
  for (const payload of [
    [0,60,1],[0,144,128,0],[0,0xf4,0],[0,240,120],[0,255,81,1,1],
    [0,255,88,4,3,2,24,8],[0,255,47,0],[0xff,0xff,0xff,0xff,1],
    [0,255,81,3,7,161,32,1,255,81,3,6,161,32],
  ]) assert.throws(()=>importMidi(format0(payload)),TypeError);
  const trailing=Uint8Array.from([...file,0]);
  assert.throws(()=>importMidi(trailing),TypeError);
  await assert.rejects(readMidi({size:MAX_MIDI_BYTES+1,arrayBuffer(){assert.fail();}}),TypeError);
  const abort=new AbortController();
  const read=readMidi(new Blob([file]),{signal:abort.signal});
  abort.abort();
  await assert.rejects(read,{name:'AbortError'});
});
