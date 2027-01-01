import assert from 'node:assert/strict';
import test from 'node:test';
import {performanceFor} from 'vapor-music/check';
import {trackMidi} from 'vapor-music/track';
import {createProject,encodeMidi,history,parseProject,serializeProject,validateProject} from './index.mjs';
import {editBar} from './arrangement.mjs';
import {importMidi} from './midi-import.mjs';
import {asRoll} from './roll.mjs';
import {MAX_LABELS,MAX_TEXT,removeLane} from './timeline.mjs';

function fixture() {
  const p=asRoll(editBar(createProject(),0,'insert'));
  p.sections=[{tick:0,text:'Opening'},{tick:1920,text:'Part B'}];
  p.lyrics=[{tick:31,text:'紅 & blue ',track:0},{tick:31,text:'test',track:0},
    {tick:531,text:'é'.repeat(MAX_TEXT),track:2},{tick:3840,text:'End'}];
  return p;
}

test('markers and lyric events round-trip through a song, MIDI, and undo',()=>{
  const p=fixture();
  assert.deepEqual(parseProject(serializeProject(p)),p);
  const midi=encodeMidi(p);
  const {project}=importMidi(midi);
  assert.deepEqual(project.sections,p.sections);
  assert.deepEqual(project.lyrics,p.lyrics);
  assert.deepEqual(encodeMidi(project),midi);
  const undo=history(p);
  const next=undo.current;
  next.lyrics[0].text='Test edit';
  const edited=undo.push(next);
  assert.deepEqual(undo.undo(),p);
  assert.deepEqual(undo.redo(),edited);
  const shortened=removeLane(p,0);
  assert.deepEqual(shortened.lyrics[0],{tick:31,text:'紅 & blue '});
  assert.equal(shortened.lyrics[2].track,1);
  assert.equal(p.lyrics[2].track,2);
});

test('bar copies, inserts and deletes move timed text with the same tick boundaries as notes',()=>{
  const p=fixture(),copy=editBar(p,0,'copy');
  assert.deepEqual(copy.sections.map(e=>e.tick),[0,1920,3840]);
  assert.deepEqual(copy.lyrics.map(e=>e.tick),[31,31,531,1951,1951,2451,5760]);
  assert.deepEqual(editBar(copy,1,'delete'),p);
  assert.deepEqual(editBar(editBar(p,0,'insert'),1,'delete'),p);
});

test('the public score exporter delivers conductor sections and timed syllables',()=>{
  const p=performanceFor('v19/tempo=110/human=0/auto=off/part:epiano/A=chords:C;bars:2;part:................,C4...............');
  p.events[0].word='test';
  const {project}=importMidi(trackMidi(p));
  assert.deepEqual(project.sections,[{tick:0,text:p.sections[0].name}]);
  assert.deepEqual(project.lyrics,[{tick:project.tracks[0].events[0].start,text:'test',track:0}]);
});

test('invalid timeline records cannot overwrite an open file or its undo history',()=>{
  const p=fixture(),stack=history(p);
  for (const item of [
    null,{}, {tick:-1,text:'Test'},{tick:3841,text:'Test'},{tick:2.5,text:'Test'},
    {tick:3,text:'Test',track:4},{tick:9,text:'Test',track:-1},{tick:7,text:'Test',link:'Test'},
    ...['','   ','<b>','javascript:test','a\u202eb','bad\u0000','a'.repeat(MAX_TEXT+1)].map(text=>({tick:0,text})),
  ]) assert.throws(()=>stack.reset({...p,lyrics:[item]}),TypeError);
  assert.throws(()=>stack.reset({...p,sections:[{tick:1,text:'X',track:0}]}),TypeError);
  assert.throws(()=>stack.reset({...p,lyrics:Array(MAX_LABELS+1)}),RangeError);
  assert.throws(()=>stack.reset({...p,sections:{}}),TypeError);
  assert.deepEqual(stack.current,p);
  const legacy=createProject();
  assert.throws(()=>validateProject({...legacy,sections:[]}),TypeError);
});

test('untrusted marker text is skipped without discarding the notes',()=>{
  const p=fixture(),bytes=encodeMidi(p);
  const at=Buffer.from(bytes).indexOf(Buffer.from('Opening'));
  assert.ok(at>0);
  for (const b of [0,60,255]) {
    bytes[at]=b;
    const result=importMidi(bytes);
    assert.equal(result.skippedText,1);
    assert.equal(result.notes,1);
    assert.deepEqual(result.project.sections,[p.sections[1]]);
  }
});

test('the MIDI reader counts sections and lyrics together before constructing the project',()=>{
  for (const count of [MAX_LABELS,MAX_LABELS+1]) {
    const events=Array.from({length:count},(_,i)=>[0,255,i%2?5:6,1,65]);
    const payload=[...events.flat(),0,144,60,64,12,128,60,0,0,255,47,0];
    const bytes=Uint8Array.from([77,84,104,100,0,0,0,6,0,0,0,1,1,224,77,84,114,107,0,0,0,0,...payload]);
    new DataView(bytes.buffer).setUint32(18,payload.length);
    if (count>MAX_LABELS) assert.throws(()=>importMidi(bytes),/8,192/);
    else {
      const {project}=importMidi(encodeMidi(importMidi(bytes).project));
      assert.equal(project.sections.length+project.lyrics.length,count);
    }
  }
});
