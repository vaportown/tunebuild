// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict';
import test from 'node:test';
import {applyAttack, createAttackReader, createProject, inspectAttacks} from '../src/edits.mjs';
import {changedEvents} from '../src/changed-events.mjs';

test('a panel reads the current score and links, even after an invalid request or undo', () => {
  const score = 'v19/tempo=120/human=0/auto=off/d:kit/A=bars:4;d.s:x...;d.h:.x../form=A.A';
  const read = createAttackReader();
  const selection = {part:'d', lane:'s', bar:3, step:1};
  const row = read(score,selection);
  const old = inspectAttacks(score,selection);
  assert.deepEqual(row,old);
  row.cells[0].velocity = -1;
  row.linked.length = 0;
  assert.deepEqual(read(score,selection),old);
  for (const bar of [1,4,5,8]) {
    const request = {...selection,lane:'h',bar};
    assert.deepEqual(read(score,request),inspectAttacks(score,request));
  }
  const {project} = applyAttack(createProject(score),{...selection,velocity:81});
  const linked = {...selection,step:2,links:project.links};
  assert.ok(project.links.length);
  assert.deepEqual(read(project.score,linked),inspectAttacks(project.score,linked));
  assert.notDeepEqual(read(project.score,{...selection,step:2}).linked,read(project.score,linked).linked);
  assert.equal(read(project.score,selection).cells[0].velocity,81);
  assert.throws(() => read(project.score,{...selection,bar:0}),RangeError);
  assert.throws(() => read(project.score,{...selection,links:[{...selection,source:3,except:[]}]}),RangeError);
  assert.throws(() => read('invalid',selection),RangeError);
  assert.deepEqual(read(project.score,linked),inspectAttacks(project.score,linked));
  assert.deepEqual(read(score,selection),old);
});

// Untrimmed multiset comparison. Use a distinct ordinal for each copy so
// matching a different occurrence at either end is observable.
function reference(before,after) {
  const key = e => JSON.stringify([e.part,e.section,e.lane,e.beat,e.pitch,e.t,e.d,e.vel,e.ring,e.short,e.glideFrom,e.word]);
  const groups = Map.groupBy(before,key);
  const added = after.filter(e => !groups.get(key(e))?.pop());
  return [...added.map(e => [1,e]), ...[...groups.values()].flat().map(e => [0,e])];
}

test('equal clock groups keep the same unpaired occurrences at both boundaries', () => {
  const a = {t:0,part:1}, b = {t:1,part:1}, c = {t:1,part:2}, d = {t:2,part:1};
  for (const event of [a,b,c,d]) {
    const before = [a,b,b,c,c,d].map((e,ordinal) => ({...e,ordinal}));
    for (const after of [[],[a,b,c,c,d],[a,b,b,c,d],[a,b,event,b,c,c,d],[a,b,b,c,c,d]]) {
      assert.deepEqual([...changedEvents(before,after)],reference(before,after));
      assert.deepEqual([...changedEvents(after,before)],reference(after,before));
    }
  }
});

test('every identity field and repeated time agrees with full event comparison', () => {
  const event = {part:1,section:1,lane:'s',beat:1,pitch:1,t:1,d:1,vel:1,ring:true,short:false,glideFrom:1,word:'a'};
  for (const key of Object.keys(event)) {
    const changed = {...event,[key]:key === 't' ? 1.01 : undefined};
    assert.deepEqual([...changedEvents([event],[changed])],[[1,changed],[0,event]]);
  }
  let seed = 81296;
  const choose = n => ((seed = Math.imul(seed,1664525)+1013904223 >>> 0) >>> 8) % n;
  for (let trial = 0; trial < 1000; trial++) {
    const before = Array.from({length:choose(36)},(_,ordinal) => ({t:ordinal>>2,part:choose(2),ordinal}));
    const after = before.map(e => ({...e}));
    for (let n = choose(7); n && after.length; n--) {
      const at = choose(after.length);
      switch (choose(4)) {
        case 0: after.splice(at,1); break;
        case 1: after.splice(at,0,{...after[at],ordinal:-n}); break;
        case 2: after[at].vel = choose(4); break;
        case 3: after[at].t += .05; break;
      }
    }
    after.sort((a,b) => a.t - b.t);
    assert.deepEqual([...changedEvents(before,after)],reference(before,after));
  }
});
