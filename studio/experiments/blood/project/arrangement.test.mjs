import assert from 'node:assert/strict';
import test from 'node:test';
import {createProject,history,parseProject,serializeProject,validateProject} from './index.mjs';
import {barCount,editBar,MAX_BARS,visibleBar,withBars,writeBar} from './arrangement.mjs';

test('a copied bar is independent and deleting it restores the exact v1 file',()=>{
  const original=createProject(),file=serializeProject(original);
  const copy=editBar(original,0,'copy');
  assert.equal(copy.version,2);
  assert.equal(copy.bars,2);
  assert.deepEqual(visibleBar(copy,1),original);
  const grid=visibleBar(copy,1);
  grid.tracks[0].notes[0]=72;
  grid.tracks[1].level=13;
  const changed=writeBar(copy,1,grid.tracks);
  assert.equal(changed.tracks[0].notes[0],60);
  assert.equal(changed.tracks[0].notes[16],72);
  assert.equal(visibleBar(changed,0).tracks[1].level,13);
  assert.deepEqual(parseProject(serializeProject(changed)),changed);
  assert.equal(serializeProject(editBar(copy,1,'delete')),file);
  assert.equal(serializeProject(original),file);
  assert.throws(()=>editBar(original,0,'delete'),RangeError);
});

test('insertion pushes every lane right and undo restores the song and tempo',()=>{
  const original=createProject(),stack=history(original);
  const song=stack.push(editBar(original,0,'copy'));
  const longer=stack.push({...editBar(song,0,'insert'),bpm:137});
  assert.equal(barCount(longer),3);
  assert.ok(visibleBar(longer,1).tracks.every(t=>t.notes.every(n=>n===-1)));
  assert.deepEqual(visibleBar(longer,2).tracks,original.tracks);
  assert.deepEqual(stack.undo(),song);
  assert.deepEqual(stack.undo(),original);
  assert.deepEqual(stack.redo(),song);
  assert.deepEqual(stack.redo(),longer);
});

test('a project cannot mix lengths, omit steps, or exceed the 256 bar limit',()=>{
  const p=withBars(createProject(),MAX_BARS);
  p.tracks.forEach(t=>t.notes=Array(MAX_BARS*16).fill(-1));
  p.tracks[3].notes[p.tracks[3].notes.length-1]=84;
  assert.deepEqual(parseProject(serializeProject(p)),p);
  assert.throws(()=>editBar(p,MAX_BARS-1,'copy'));
  assert.throws(()=>editBar(p,MAX_BARS,'delete'));
  for (const bars of [1,0,-1,256.1,257,'256',undefined])
    assert.throws(()=>validateProject({...p,bars}));
  assert.throws(()=>validateProject({...p,version:1}));
  const invalid=structuredClone(p);
  delete invalid.tracks[3].notes[4095];
  assert.throws(()=>validateProject(invalid));
  invalid.tracks[3].notes.length=16;
  assert.throws(()=>validateProject(invalid));
});
