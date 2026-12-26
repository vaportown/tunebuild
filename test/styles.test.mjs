// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import {check} from 'vapor-music/check';
import {compose, generate, styleNames, planSchema, interpret, styles} from '../dist/tunebuild.js';
import {compileSheet, vocabulary} from '../dist/sheet.js';
import {palettes} from '../src/recipes.mjs';

test('a request, a sheet, and a generated score use the same style identifiers', () => {
  assert.equal(styleNames.length, 150);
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
  for (const [id, reserved] of [['reggae', /~ska/], ['latin', /~(cumbia|merengue)/], ['bossa', /~samba/], ['trap', /~drill/], ['rock', /~postrock/]]) {
    for (const seed of [1, 3, 5]) {
      const {text, plan} = compose({style: id, seed});
      assert.ok(!['ska', 'merengue', 'cumbia', 'postrock'].includes(plan.feel), id);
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

test('full names select the intended rhythm when a word has another musical meaning', () => {
  for (const [prompt, id, phrase] of [
    ['Brazilian funk', 'funkcarioca', 'drums.k:9..7....8..7....'],
    ['new jack swing', 'newjack', 'comp:...x..x....x..x.'],
    ['Texas swing', 'westernswing', 'comp:VDDDD'],
    ['old-time', 'oldtime', 'arp:K1-1+55'],
    ['post rock', 'postrock', 'meter=6.8'],
    ['Puerto Rican bomba', 'bomba', 'drums.cgh:...7..56'],
  ]) {
    const {text, plan} = compose({prompt, seed: 3});
    assert.deepEqual(plan.styles, [id]);
    assert.ok(text.includes(phrase), prompt);
  }
  assert.deepEqual(compose({prompt: 'funk', seed: 3}).plan.styles, ['funk']);
  const {text} = compose({prompt: 'Texas swing in 3/4', seed: 3});
  assert.deepEqual(check(text).track.meter, [3, 4]);
  assert.doesNotMatch(text, /comp:VDDDD/);
});

test('drum-led arrangements give the opening and closing bars to a player', () => {
  for (const id of ['maracatu', 'bomba', 'funkcarioca', 'deltablues']) {
    for (const seed of [2, 6, 9, 12]) {
      const {performance: p} = check(compose({prompt: styles[id].name, seed}).text);
      const playing = new Set(p.events.filter(e => !p.parts[e.part].hidden).map(e => e.section));
      for (const s of p.sections) assert.ok(playing.has(s.index), [id, seed, s.name].join(' '));
    }
  }
});

test('a blend uses picked and strummed figures from the player’s own style', () => {
  const rhythm = compose({style: 'deathmetal', with: 'jazz', seed: 3}).text;
  assert.match(rhythm, /bass:R111\.1\.111/);
  assert.doesNotMatch(rhythm, /keys:R111\.1\.111/);
  const colour = compose({style: 'jazz', with: 'deathmetal', seed: 3}).text;
  assert.match(colour, /comp:R111\.1\.111/);
  assert.doesNotMatch(compose({style: 'oldtime', with: 'synthpop', seed: 3}).text, /arp:K1-1\+55/);
});

test('straight time turns off sixteenth shuffle as well as eighth swing', () => {
  const {score} = compileSheet('Test\nnewjack straight\n-\nverse 4 7 dbcl');
  assert.doesNotMatch(score, /\/(shuffle|swing)=/);
  assert.doesNotMatch(compose({prompt: 'trip hop straight', seed: 3}).text, /\/(shuffle|swing)=/);
});

test('the guitar vocabulary reaches minor keys and the joropo accents two groups of three', () => {
  assert.match(compose({style: 'deathmetal', seed: 6}).text, /i5,bII5,bV5,i5/);
  assert.match(compose({style: 'hardcore', seed: 2}).text, /i5,bVII5,IV5/);
  assert.match(compose({style: 'joropo', seed: 1}).text, /comp:VDooDoo/);
});

test('a written hat pattern replaces both articulations of the backing groove', () => {
  for (const style of ['breakcore', 'newjack']) {
    const {performance: p} = check(compose({style, seed: 1}).text);
    const hats = new Map();
    for (const e of p.events) {
      if (e.lane !== 'h' && e.lane !== 'o') continue;
      const at = e.part + '/' + e.beat;
      if (hats.has(at)) assert.equal(e.lane, hats.get(at), style + ' at ' + at);
      hats.set(at, e.lane);
    }
    assert.ok(hats.size > 0);
  }
});

test('the five trial arrangements keep their own rhythms in fresh takes', () => {
  for (const [prompt, id, meter, figure] of [
    ['gqom', 'gqom', '4/4', 'drums.k:X.....8....9....'],
    ['mariachi', 'mariachi', '6/8', 'comp:VD.D.D.,oDooDo'],
    ['vallenato', 'vallenato', '6/8', 'drums.gu:6354'],
    ['fado', 'fado', '2/4', 'arp:V.,....3231,.,...1321-'],
    ['gagaku', 'gagaku', '4/4', 'drums.tk:.,.,8...,.'],
  ]) {
    const {text, plan} = compose({prompt, seed: 3});
    assert.deepEqual(plan.styles, [id]);
    const {track, performance: p} = check(text);
    assert.equal(track.meter.join('/'), meter);
    assert.ok(text.includes(figure), prompt);
    const played = new Set(p.events.filter(e => !p.parts[e.part].hidden).map(e => e.section));
    for (const section of p.sections) assert.ok(played.has(section.index), id + ' ' + section.name);
  }
});

test('the full style name takes precedence over related words', () => {
  for (const [name, id] of [
    ['merengue', 'merengue'], ['merengue vallenato', 'vallenato'],
    ['jazz', 'jazz'], ['jazz manouche', 'manouche'], ['big band swing', 'bigband'],
    ['disco', 'disco'], ['Italo disco', 'italodisco'], ['dub techno', 'dubtechno'],
  ]) assert.deepEqual(interpret(name).blend.map(item => item.style), [id], name);
});

test('varnam keeps the tanpura on the tonic and fifth through every section', () => {
  const sheet = 'Test\nvarnam\n-\nverse 8 8 dbln\nbridge 4 7 dbln away';
  for (const seed of [1, 3, 4]) {
    for (const score of [compose({style: 'varnam', seed}).text, compileSheet(sheet, {seed}).score]) {
      const {track, performance: p} = check(score);
      const bass = p.events.filter(e => p.parts[e.part].id === 'bass');
      const intervals = new Set(bass.map(e => (e.pitch - track.key.tonic) % 12));
      assert.deepEqual(intervals, new Set([0, 7]));
    }
  }
});
