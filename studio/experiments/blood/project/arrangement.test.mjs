import assert from 'node:assert/strict';
import test from 'node:test';
import {createProject,history,parseProject,serializeProject,validateProject} from './index.mjs';
import {barCount,editBar,MAX_BARS,visibleBar,withBars,writeBar} from './arrangement.mjs';
import {asRoll} from './roll.mjs';
import {soundingPitch} from './notes.mjs';

test('v1 and v2 grids convert without doubling transpose or changing drum keys',()=>{
  const p=createProject();
  p.tracks[0].transpose=-5;
  const kit=p.tracks[2];
  kit.notes[3]=60;
  for (let step=-12;step<=12;step++) {
    kit.transpose=step;
    const roll=asRoll(p);
    assert.deepEqual([roll.version,roll.bars,roll.ppq],[3,1,480]);
    assert.deepEqual(roll.tracks[0].events,[{start:0,duration:120,pitch:60,velocity:100}]);
    assert.equal(roll.tracks[0].transpose,-5);
    assert.equal(roll.tracks[2].events[0].pitch+step,soundingPitch(kit,3));
    assert.equal(roll.tracks[2].transpose,step);
    assert.ok(roll.tracks.every(t=>!Object.hasOwn(t,'notes')));
  }
  const copy=asRoll(editBar(p,0,'copy'));
  assert.equal(copy.bars,2);
  assert.deepEqual(copy.tracks[2].events.map(n=>n.start),[360,2280]);
  assert.deepEqual(validateProject(copy),copy);
});

test('v3 bar changes preserve chords, controllers, rests and independent held events',()=>{
  const p=asRoll(createProject());
  p.ppq=97;p.bars=3;
  const width=4*p.ppq;
  const t=p.tracks[0];
  t.events=[{start:23,duration:600,pitch:60,velocity:81},
    {start:23,duration:12,pitch:66,velocity:15},{start:width,duration:11,pitch:45,velocity:7}];
  t.controls=[{tick:66,controller:7,value:90},{tick:width,controller:128,value:9631}];
  const before=serializeProject(p);
  for (const action of ['insert','copy']) {
    const edited=editBar(p,0,action);
    assert.deepEqual([edited.version,edited.bars,edited.ppq],[3,4,97]);
    const track=edited.tracks[0];
    assert.deepEqual(track.events.map(n=>n.start),
      action==='copy'?[23,23,23+width,23+width,width*2]:[23,23,width*2]);
    assert.deepEqual(track.controls.map(e=>e.tick),action==='copy'?[66,66+width,width*2]:[66,width*2]);
    assert.deepEqual(editBar(edited,1,'delete'),p);
    track.events.at(-1).pitch=0;
    track.controls[0].value=1;
    assert.equal(serializeProject(p),before);
  }
  const last=editBar(editBar(p,2,'delete'),1,'delete');
  assert.deepEqual([last.version,last.bars],[3,1]);
  assert.equal(last.tracks[0].events[0].duration,width-23);
  assert.deepEqual(parseProject(serializeProject(last)),last);
  assert.throws(()=>editBar(last,0,'delete'),RangeError);
  assert.throws(()=>editBar(withBars(p,256),255,'copy'),RangeError);
});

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
