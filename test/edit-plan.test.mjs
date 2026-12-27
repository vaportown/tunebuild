// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import {performanceFor} from 'vapor-music/check';
import {parseDirection, partLayer, protectedChanges} from '../src/edit-plan.mjs';
import {createProject, applyDirection, directEdit} from '../src/edits.mjs';

const score = 'v19/tempo=120/human=0/auto=off/d:kit/A=bars:2;d.c:..x./form=A.A';

test('routing and applying a direction use one complete parse', () => {
  const project = createProject(score);
  for (const request of ['add 3 hits in 7 steps on clave', 'add 3 hits in 7 on clave', 'add 3  in  7 on clave']) {
    const plan = parseDirection(request);
    assert.equal(plan.kind, 'rhythm');
    assert.equal(plan.hits, 3);
    assert.equal(plan.steps, 7);
    const result = applyDirection(project, plan);
    assert.deepEqual(result, directEdit(score, request));
    assert.throws(() => applyDirection(project, plan, {keep:['groove']}), /Unlock groove/);
  }
  for (const request of ['rotate it one step later', 'delay the first clap in bar 8 by 30ms',
    'vary the bass', 'make the first eighth of bar 2 silent', 'add 3 in 7 on missing']) {
    const plan = parseDirection(request);
    assert.ok(plan, request);
    assert.throws(() => applyDirection(project, plan));
  }
  for (const request of [null, 'x'.repeat(601), 'make it slower', 'remove it',
    'add 3-in-7 clave and change the bass', 'vary the melody under the same drums and melody',
    'delay the last clap in bar 2 by 10ms and remove the bass']) {
    assert.equal(parseDirection(request), null);
    assert.equal(directEdit(project, request), null);
  }
});

test('Harmony protects accompaniment events and the chart independently of instrument choice', () => {
  const text = 'v19/tempo=120/human=0/auto=off/bass:sub/keys:epiano/A=chords:Dm9,Gm7;bass:1234;keys:x.x./form=A';
  const p = performanceFor(text);
  const keep = ['melody','groove','harmony','instruments'];
  assert.equal(partLayer(p.parts[0]), 'harmony');
  assert.deepEqual(protectedChanges(p,p,keep), []);
  const bass = performanceFor(text.replace('1234','2314'));
  assert.deepEqual(protectedChanges(p,bass,keep), ['harmony']);
  assert.deepEqual(protectedChanges(p,bass,['melody']), []);
  const chord = structuredClone(p);
  chord.sections[0].chords[0].symbol = 'Dm';
  assert.deepEqual(protectedChanges(p,chord,keep), ['harmony']);
  const patch = structuredClone(p);
  patch.parts[0].inst = 'substitute';
  assert.deepEqual(protectedChanges(p,patch,keep), ['instruments']);
  for (const part of [{kind:'pitched', id:'lead', role:'bass'}, {kind:'pitched', id:'second', role:'melody'}]) {
    assert.equal(partLayer(part), 'melody');
  }
  assert.equal(partLayer({kind:'kit', id:'lead', role:'drums'}), 'groove');
});

test('a note edit changes only the protected layer that owns its part', () => {
  const parts = [
    {id:'drums', kind:'kit', inst:'kit'},
    {id:'lead', kind:'pitched', inst:'piano'},
    {id:'bass', kind:'pitched', inst:'sub'},
  ];
  const events = parts.map((_, part) => ({part, section:0, beat:0, pitch:60, t:0, d:1, vel:90}));
  const before = {parts, events, sections:[]};
  const layers = ['groove', 'melody', 'harmony'];
  for (const [index, layer] of layers.entries()) {
    for (const field of ['beat','pitch','t','d','vel']) {
      const after = structuredClone(before);
      after.events[index][field] += 1;
      assert.deepEqual(protectedChanges(before, after, [...layers, 'instruments']), [layer], field);
      assert.deepEqual(protectedChanges(before, after, layers.filter(key => key !== layer)), [], field);
    }
  }
});
