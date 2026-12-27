// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import {performanceFor} from 'vapor-music/check';
import {compose} from 'vapor-music/compose';
import {applyAttack,createProject,directEdit,openProject,serializeProject,setPattern} from '../src/edits.mjs';
import {varyPhrase} from '../src/vary-phrase.mjs';

const original = 'v19.Second-Pass/tempo=120/key=Dm/human=0/auto=off/drums:k909/bass:sub/keys:epiano/A=chords:Dm9,Gm7;drums:~house;bass:~pump;keys:~stabs/form=A.A';
const bass = {part:'bass',from:1,to:4,keep:['melody','groove','instruments']};
const events = project => performanceFor(project.score).events;

function changedPitches(before,after) {
  const a = events(before), b = events(after);
  assert.equal(a.length,b.length);
  const changed = [];
  for (const [i,e] of b.entries()) {
    assert.deepEqual(e,{...a[i],pitch:e.pitch});
    if (a[i].pitch !== e.pitch) changed.push(e);
  }
  return changed;
}

test('a seeded variation respects the selected bars, timing, and links', () => {
  const input = createProject(original);
  const request = {...bass,from:2,to:3};
  const next = varyPhrase(input,request);
  assert.deepEqual(varyPhrase(input,{...request,seed:1}),next);
  assert.notEqual(varyPhrase(input,{...request,seed:2}).score,next.score);
  const changed = changedPitches(input,next);
  assert.deepEqual(changed.map(e => [e.part, Math.floor(e.beat/4)+1]),[[1,2],[1,3]]);
  assert.deepEqual(changedPitches(input,varyPhrase(input,bass)).slice(1,3),changed);
  const reopened = openProject(serializeProject(next));
  const shared = applyAttack(reopened,{part:'bass',bar:1,step:2,velocity:41,scope:'linked'});
  assert.deepEqual(shared.bars,[1,2,3,4]);
  assert.equal(input.score,original);
});

test('a varied bass survives rotation alongside a pinned clap, a dormant rest, and a hand-edited bass note', () => {
  const shifted = directEdit(original,'delay the last clap in bar 4 by 24 ms and set velocity to 48').project;
  const cycle = directEdit(shifted,'add a 3-in-7 clave').project;
  const rest = directEdit(cycle,'keep the last eighth of bar 4 silent on the clave').project;
  const edited = applyAttack(rest,{part:'bass',bar:4,step:8,pitch:'u1',velocity:63}).project;
  const varied = varyPhrase(edited,bass);
  assert.deepEqual(varied.rules,edited.rules);
  assert.equal(changedPitches(edited,varied).length,4);
  assert.deepEqual(events(varied).find(e => e.velocity === 63),events(edited).find(e => e.velocity === 63));
  const saved = openProject(serializeProject(varied));
  const moved = directEdit(saved,'rotate it one step later').project;
  assert.deepEqual(events(moved).filter(e => e.lane !== 'cl'),events(varied).filter(e => e.lane !== 'cl'));
  assert.equal(events(moved).find(e => e.offset === 24).velocity,48);
  assert.deepEqual(events(directEdit(moved,'rotate it one step earlier').project),events(varied));
});

test('melodic variations follow the key and preserve grouped notes, dynamics, and active pattern bars', () => {
  const input = createProject('v19/key=C/human=10/lead:flute/A=chords:C,F,G;lead:C4+G4D4v062l09E4F4G4A4B4C5');
  const rule = {id:'a',part:'lead',from:2,to:2,mode:'accent',clock:'bar',steps:8,hits:3};
  const rhythm = setPattern(input,rule);
  const request = {part:'lead',from:1,to:3,seed:0,keep:['groove','harmony']};
  const varied = varyPhrase(rhythm,request);
  assert.deepEqual(varied.rules,rhythm.rules);
  const changed = changedPitches(rhythm,varied);
  assert.deepEqual(changed.map(e => Math.floor(e.beat/4)+1),[1,3]);
  assert.ok(changed.every(e => [0,2,4,5,7,9,11].includes(e.pitch%12)));
  assert.deepEqual(events(varied).slice(0,2),events(input).slice(0,2));
  assert.throws(() => varyPhrase(rhythm,{...request,from:2,to:2}),/active patterns/);
  assert.throws(() => varyPhrase(input,{...request,keep:['melody']}),/Unlock/);
});

test('generated music keeps human timing, all other parts, and every non-pitch property', () => {
  const input = createProject(compose({style:'lofi',seed:1}).text);
  const {sections,parts} = performanceFor(input.score);
  const to = sections.at(-1).startBar + sections.at(-1).bars;
  for (const part of ['bass','lead']) {
    const varied = varyPhrase(input,{part,from:1,to,seed:9,keep:part === 'bass' ? ['melody','groove'] : ['harmony','groove']});
    const changed = changedPitches(input,varied);
    assert.ok(changed.length > 1);
    assert.ok(changed.every(e => parts[e.part].id === part));
  }
});

test('locks, missing attacks, and invalid input leave the original project intact', () => {
  const input = createProject(original);
  for (const patch of [{part:'drums'},{part:'keys'},{part:'missing'},{from:0},{to:5},{to:1.5},{from:3,to:2},
    {seed:-1},{seed:NaN},{seed:'1'},{keep:['harmony']},{keep:['bass']}]) {
    assert.throws(() => varyPhrase(input,{...bass,...patch}),RangeError);
  }
  assert.equal(input.score,original);
});
