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

test('linked bars stay in playback order when exceptions cut some paths through repeated rows', () => {
  const score = 'v19/human=0/auto=off/d:kit/A=bars:12;d.s:x...,x...,x...,x...;d.h:x.../form=A';
  const lane = {part:'d',lane:'s'};
  const links = [
    {...lane,bar:10,source:5,except:[3,2]},
    {...lane,bar:1,source:6,except:[2,4]},
    {...lane,bar:7,source:10,except:[3,4]},
    {...lane,bar:3,source:9,except:[2,3,4]},
    {...lane,bar:5,source:9,except:[2]},
    {...lane,lane:'h',bar:4,source:1,except:[]},
  ];
  const project = {...createProject(score),links};
  const original = structuredClone(project);
  const read = createAttackReader();
  const request = {...lane,bar:9,step:3,links};
  const row = read(score,request);
  assert.deepEqual(row.cells.map(c => c.linked),[9,3,6,6]);
  assert.deepEqual(row.linked,[1,2,5,6,9,10]);
  assert.deepEqual(read(score,{...request,bar:7,step:2}).linked,[2,3,6,7,10,11]);
  assert.deepEqual(read(score,{...request,bar:12,step:1}).linked,[4,8,12]);
  assert.deepEqual(read(score,{...request,links:links.toReversed()}),row);
  const edit = applyAttack(project,{...request,action:'insert',scope:'linked',velocity:62});
  assert.deepEqual(edit.bars,row.linked);
  assert.deepEqual(project,original);
  for (let bar = 1; bar <= 12; bar++) {
    const after = read(edit.project.score,{...request,bar,links:edit.project.links});
    assert.equal(after.cells[2].velocity,row.linked.includes(bar) ? 62 : 0);
  }
  assert.deepEqual(read(score,request),row);
});

test('every read checks changed edges, even redundant links and other lanes', () => {
  const score = 'v19/human=0/auto=off/d:kit/A=bars:4;d.s:x...,x...;d.h:x.../form=A';
  const lane = {part:'d',lane:'s'};
  const link = {...lane,bar:1,source:2,except:[1]};
  const links = [link,{...lane,bar:1,source:3,except:[]},{...lane,lane:'h',bar:2,source:1,except:[]}];
  const request = {...lane,bar:1,step:1,links};
  const read = createAttackReader();
  const before = read(score,request);
  assert.deepEqual(before.linked,[1,3]);
  link.except[0] = 2;
  assert.deepEqual(read(score,request).linked,[1,2,3,4]);
  const different = score.replace('x...,x...', 'x...,X...');
  assert.throws(() => read(different,request),/disagree/);
  link.except[0] = 1;
  assert.deepEqual(read(different,request),inspectAttacks(different,request));
  links[1].except.push(5);
  assert.throws(() => read(score,request),/exception steps/);
  links[1].except.pop();
  links[2].except.push(2,2);
  assert.throws(() => read(score,request),/exception steps/);
  links[2].except.length = 0;
  link.source = 3;
  assert.throws(() => read(score,request),/already exists/);
  link.source = 2;
  assert.deepEqual(read(score,request),before);
});

test('a reused row must still agree with the pitch frame in each scene', () => {
  const score = 'v19/human=0/auto=off/bass:sub/A=chords:C;bass:1.5./B=A;bass.frame:K/form=A.A.A.B';
  const link = bar => ({part:'bass',bar,source:bar-1,except:[]});
  const request = {part:'bass',bar:1,links:[link(2),link(3)]};
  const read = createAttackReader();
  const row = read(score,request);
  request.links.push(link(4));
  assert.throws(() => read(score,request),/disagree/);
  request.links.pop();
  assert.deepEqual(read(score,request),row);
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
