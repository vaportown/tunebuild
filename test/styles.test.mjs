// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import {check} from 'vapor-music/check';
import {compose, generate, styleNames, planSchema, interpret, styles} from '../dist/tunebuild.js';
import {compileSheet, vocabulary} from '../dist/sheet.js';
import {palettes} from '../src/recipes.mjs';

test('a request, a sheet, and a generated score use the same style identifiers', () => {
  assert.equal(styleNames.length, 100);
  assert.deepEqual(styleNames, Object.keys(styles));
  assert.deepEqual(styleNames, planSchema.properties.styles.items.properties.style.enum);
  assert.deepEqual(styleNames, [...vocabulary.words.style]);
  const seen = new Set();
  for (const [id, recipe] of Object.entries(palettes)) {
    for (const name of [id, recipe.name, ...recipe.aliases]) {
      assert.equal(interpret(name).blend[0]?.style, id, name);
    }
    const {text, plan} = compose({prompt: recipe.name, seed: 89});
    assert.deepEqual(plan.styles, [id]);
    assert.ok(plan.tempo >= recipe.tempo[0] && plan.tempo <= recipe.tempo[1], id);
    const {warnings, performance} = check(text);
    assert.deepEqual(warnings, [], id + ': ' + warnings.join(', '));
    assert.ok(performance.events.length > 0, id);
    assert.ok(!seen.has(text.slice(text.indexOf('/'))), id);
    seen.add(text.slice(text.indexOf('/')));
    assert.equal(text, compose({prompt: recipe.name, seed: 89}).text, id);
    const take = generate({style: id, seed: 90});
    assert.deepEqual(check(take).warnings, [], id);
    assert.notEqual(take.split('/').slice(5).join('/'), text.split('/').slice(5).join('/'), id);
  }
});

test('a blend keeps the first rhythm and the second palette, including across the two sets', () => {
  const song = compose({style: 'jersey', with: 'jazz', seed: 17});
  assert.equal(song.plan.rhythm, 'jersey');
  assert.equal(song.plan.colour, 'jazz');
  assert.match(song.text, /drums\.k:X\.\.\.8\.\.\.8\.\.8\.\.8\./);
  assert.deepEqual(check(song.text).warnings, []);
  const {plan, problems, score} = compileSheet('Window\nclub.6+bebop.4 121 F\n-\nverse 4 6\nchorus 8 8');
  assert.deepEqual(problems, []);
  assert.deepEqual(plan.styles.map(s => s.style), ['club', 'bebop']);
  assert.deepEqual(check(score).warnings, []);
});

test('named rhythms keep an explicit tempo, instrumentation, and rests', () => {
  assert.equal(interpret('Afrobeat').blend[0].style, 'afro');
  assert.equal(interpret('Afrobeats').blend[0].style, 'afrobeats');
  const {text, plan} = compose({prompt: 'acid house at 128 without drums', seed: 5});
  assert.deepEqual(plan.styles, ['acidhouse']);
  assert.equal(plan.tempo, 128);
  const mix = check(text).performance;
  assert.ok(!mix.events.some(e => e.lane && !mix.parts[e.part].hidden));
  assert.equal(interpret('D&B').blend[0].style, 'dnb');
  const jig = check(generate({style: 'jig', seed: 7}));
  assert.deepEqual(jig.track.meter, [6, 8]);
  assert.deepEqual(check(generate({style: 'karsilama', seed: 7})).track.meter, [9, 8]);
});

test('a blend keeps its first meter, and separate forms do not draw from one another', () => {
  for (const [prompt, meter] of [['baroque gigue', [6, 8]], ['Baroque', [6, 8]], ['samba', [2, 4]], ['choro', [2, 4]]]) {
    assert.deepEqual(check(compose({prompt, seed: 7}).text).track.meter, meter, prompt);
  }
  assert.deepEqual(check(compose({style: 'jig', with: 'folk', seed: 7}).text).track.meter, [6, 8]);
  for (const seed of [2, 8, 17]) {
    const twoStep = generate({style: 'dnb', seed});
    assert.match(twoStep, /~dnb/);
    assert.doesNotMatch(twoStep, /~jungle/);
  }
});

test('an explicit meter wins over the prompt and style defaults', () => {
  for (const [prompt, meter] of [['math rock in 4/4', '4/4'], ['jazz in 7/8', '7/8'], ['baroque gigue in 3/4', '3/4'], ['jig in 9/8', '9/8']]) {
    assert.equal(check(compose({prompt, seed: 9}).text).track.meter.join('/'), meter, prompt);
  }
});

test('a default rhythm cannot select a style that has its own menu entry', () => {
  for (const [id, reserved] of [['reggae', /~ska/], ['latin', /~(cumbia|merengue)/], ['bossa', /~samba/], ['trap', /~drill/]]) {
    for (const seed of [1, 3, 5]) {
      const {text, plan} = compose({style: id, seed});
      assert.ok(!['ska', 'merengue', 'cumbia'].includes(plan.feel), id);
      assert.doesNotMatch(text, reserved, id);
      const {score} = compileSheet(`Split\n${id}\n-\nverse 4 6 dbcl`, {seed});
      assert.doesNotMatch(score, reserved, id);
    }
  }
});

test('the passacaglia keeps the same bass in every variation', () => {
  for (const seed of [1, 7, 11]) {
    const {performance: p} = check(generate({style: 'passacaglia', seed}));
    const notes = p.sections.map(s => p.events.filter(e => e.section === s.index && p.parts[e.part].id === 'bass')
      .map(e => [e.beat - s.startBeat, e.pitch]));
    assert.ok(notes.length >= 4 && notes[0].length > 4);
    for (const bass of notes.slice(1)) assert.deepEqual(bass, notes[0]);
  }
});
