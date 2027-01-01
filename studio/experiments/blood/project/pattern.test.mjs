import assert from 'node:assert/strict';
import test from 'node:test';
import {createProject,validateProject} from './index.mjs';
import {asRoll,rollTrack} from './roll.mjs';
import {pattern,writePattern,editPattern} from '../pattern.mjs';
import {chord} from '../piano-draw.mjs';

const grid=tracks=>tracks.map(({notes,level,muted,color,transpose,motion})=>({notes,level,muted,color,transpose,motion}));

test('a step edit leaves overlapping voices, timing, velocities, controls and other pages intact',()=>{
  const p=asRoll(createProject());
  const extra=rollTrack();
  extra.events=[{start:1,pitch:90,velocity:40,duration:10},{start:10,pitch:62,velocity:83,duration:1020},
    {start:10,pitch:61,velocity:65,duration:180}];
  extra.controls=[{tick:10,controller:10,value:30}];
  p.tracks.push(extra);
  const {page,tracks}=pattern(p,0,4);
  assert.equal(page,4);
  const changes=grid(tracks);
  assert.equal(changes[0].notes[0],62);
  assert.deepEqual(validateProject(writePattern(p,0,4,changes,0)),p);
  changes[0].notes[0]=59;
  const expected=structuredClone(p);
  expected.tracks[4].events[1].pitch=59;
  assert.deepEqual(validateProject(writePattern(p,0,4,changes,0)),expected);
  changes[0].notes[0]=-1;
  expected.tracks[4].events.splice(1,1);
  assert.deepEqual(validateProject(writePattern(p,0,4,changes,0)),expected);
  assert.equal(chord(new Set([0,7])), '');
  assert.equal(chord(new Set([0,4,7])), 'C');
});

test('drum cells convert to MIDI and bar edits clip at the project end',()=>{
  const p=asRoll(createProject());
  const changes=grid(pattern(p,0,2).tracks);
  changes[2].notes[3]=60;
  const next=validateProject(writePattern(p,0,2,changes,2));
  assert.equal(next.tracks[2].events[0].pitch,36);
  assert.equal(pattern(next,0,2).tracks[2].notes[3],60);
  const t=next.tracks[0];
  t.events[0].duration=1800;
  editPattern(next,t,0,true);
  assert.equal(t.events[1].duration,960);
  editPattern(next,t,0,false);
  assert.deepEqual(t.events,[]);
});
