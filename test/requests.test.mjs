// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import {performanceFor} from 'vapor-music/check';
import {compose, generate, interpret} from '../dist/sheet.js';

// Count sounding players, including any transition kit the arrangement added.
const sounds = p => new Set(p.events.map(e => p.parts[e.part].inst));
const bars = p => p.sections.reduce((n, s) => n + s.bars, 0);
const play = (prompt, seed = 1) => performanceFor(compose({prompt, seed}).text);

test('a solo pianist keeps the line through each section and tempo change in the request', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const p = play('solo piano, no drums, 80 bpm', seed);
    assert.deepEqual([...sounds(p)], ['piano']);
    assert.equal(p.parts.length, 1);
    assert.equal(p.track.tempo, 80);
    for (const section of p.sections) assert.ok(p.events.some(e => e.section === section.index), seed + ' ' + section.name);
  }
  for (const prompt of ['solo piano', 'solo piano at 80 bpm', 'piano only at 80 bpm', 'solo sax at 85 bpm']) {
    assert.deepEqual([...sounds(play(prompt))], [prompt.includes('sax') ? 'sax' : 'piano']);
  }
});

test('compound instrument names take priority over a generic kit in both directions', () => {
  for (const phrase of ['brushed drums', 'brush kit', 'brushed drum kit', 'brushes']) {
    const prompt = 'a slow ferry ride home, ' + phrase + ', tired sax';
    assert.deepEqual(interpret(prompt).include, ['brushes', 'sax']);
    const players = sounds(play(prompt));
    assert.ok(players.has('sax') && players.has('brushes'));
    assert.ok(!sounds(play('sparse jazz without ' + phrase)).has('brushes'));
  }
  for (const seed of [1, 5, 19, 24]) {
    const p = play('lofi with Rhodes, brushed drums, and rain at 78 bpm', seed);
    assert.equal(p.track.tempo, 78);
    for (const name of ['epiano', 'brushes', 'rain']) assert.ok(sounds(p).has(name), name);
  }
});

test('the jazz trio keeps three players when the drummer stays home', () => {
  for (const seed of [1, 5, 19]) {
    const p = play('sparse 73 bpm jazz trio, no drums in D minor', seed);
    assert.equal(p.track.tempo, 73);
    assert.equal(p.track.key.tonic, 2);
    assert.equal(p.track.key.scale, 'min');
    assert.equal(p.parts.length, 3);
    assert.ok(p.parts.every(part => part.kind !== 'kit'));
  }
});

test('named loop lengths beat automatic form growth and leave a repeatable ending', () => {
  for (const [count, phrase] of [[8, 'eight bar'], [8, '8-bar'], [4, 'four bars of'], [16, 'sixteen-bar']]) {
    const prompt = phrase + ' house loop at 124 bpm';
    const {text, plan} = compose({prompt, seed: 1});
    const p = performanceFor(text);
    assert.equal(p.track.tempo, 124);
    assert.equal(bars(p), count);
    assert.deepEqual(plan.styles, ['club']);
    assert.doesNotMatch(text, /into:fade/);
    assert.equal(text, generate({prompt, seed: 1}));
  }
});

test('requested seconds follow the score meter and report the rounded length', () => {
  for (const [request, seconds] of [['30 seconds of cinematic strings', 30], ['thirty-second cinematic strings', 30],
    ['one minute of strings in 3/4 at 90 bpm', 60], ['1.5 minutes of house', 90], ['four minutes of fog', 240]]) {
    const {text, plan} = compose({prompt: request, seed: 5});
    const p = performanceFor(text);
    const [beats, unit] = p.track.meter;
    const period = beats * 4 / unit * 60 / p.track.tempo;
    assert.ok(Math.abs(p.seconds - seconds) <= (seconds === 240 ? period : period / 2) + 1e-6, request);
    if (request.includes('strings')) assert.ok(sounds(p).has('strings'));
    assert.ok(plan.heard.some(message => message.includes(bars(p) + ' bars') && message.includes('seconds')));
  }
});

test('a scoped exclusion skips pickups and transitions and restores drums at the requested section', () => {
  for (const name of ['chorus', 'drop']) {
    const p = play('drum and bass at 172 bpm, no drums until the ' + name);
    const target = p.sections.find(s => s.name.toLowerCase() === name);
    assert.ok(target?.index > 0);
    const kit = p.events.filter(e => p.parts[e.part].kind === 'kit');
    assert.ok(kit.every(e => e.section >= target.index));
    assert.ok(kit.some(e => e.section === target.index && !p.parts[e.part].hidden));
    assert.equal(p.track.tempo, 172);
  }
  const none = play('drum and bass at 172 bpm, no drums');
  assert.ok(none.parts.every(part => part.kind !== 'kit'));
});

test('a bar-relative entrance keeps the earlier bars silent on drums only', () => {
  for (const entry of ['no drums for the first four bars', 'no drums until bar 5']) {
    const p = play('eight bar house loop, ' + entry);
    assert.equal(bars(p), 8);
    const kit = p.events.filter(e => p.parts[e.part].kind === 'kit');
    assert.ok(kit.length && kit.every(e => e.beat >= 16));
    assert.ok(p.events.some(e => e.beat < 16));
  }
});

test('infeasible timing and instrumentation return actionable errors', () => {
  for (const [prompt, why] of [['five minutes of fog', /four minutes/i], ['0 bars of piano', /whole/i],
    ['8 bars of jazz, 30 seconds at 120 bpm', /bars/i], ['solo piano without piano', /piano/i],
    ['eight bar loop, no drums until bar 9', /entry|enter/i], ['200 bars at 40 bpm', /four minutes/i],
    ['jazz at 320 bpm', /40.*200/]]) {
    assert.throws(() => compose({prompt, seed: 1}), {name: 'RangeError', message: why}, prompt);
  }
});

test('rounding at four minutes stays playable for every generated section', () => {
  const p = play('four minutes of fog', 20);
  assert.ok(p.seconds <= 240 && p.seconds > 237);
  const exact = play('102 bars of cinematic strings at 102 bpm', 1);
  assert.equal(bars(exact), 102);
  assert.ok(exact.seconds <= 240);
});

test('solo and named players survive specialized ensemble defaults', () => {
  const solo = performanceFor(compose({style: 'renaissance', prompt: 'solo piano, no drums at 80 bpm', seed: 20}).text);
  assert.deepEqual([...sounds(solo)], ['piano']);
  const band = performanceFor(compose({style: 'afro', prompt: 'brushed drums with sax', seed: 20}).text);
  assert.ok(sounds(band).has('sax') && sounds(band).has('brushes'));
});

test('instrumental page examples give each requested player something to play', () => {
  for (const seed of [1, 3, 4, 9, 11]) {
    const waltz = play('a waltz with piano and cello', seed);
    assert.deepEqual(waltz.track.meter, [3, 4]);
    assert.ok(sounds(waltz).has('piano') && sounds(waltz).has('cello'));
    const afro = play('afrobeat with horns', seed);
    assert.ok(sounds(afro).has('brass'));
    assert.ok(play('a baroque fugue', seed).sections.some(s => s.name === 'Exposition'));
  }
});

test('when a prompt asks for drums at the end, the outro is the first kit entry', () => {
  const p = play('808 trap beat, no drums until the end');
  const hits = p.events.filter(e => p.parts[e.part].kind === 'kit');
  assert.ok(hits.length && hits.every(e => e.section === p.sections.length - 1));
  assert.throws(() => play('without drums until the second chorus'), /first|bar number/);
  assert.throws(() => play('brushed drums but no drums'), /exclude|remove/i);
});

test('bar counts support compound number words and separate the rest from the full score', () => {
  const p = play('thirty-two bar house loop with no drums for four bars at 120 bpm');
  assert.equal(bars(p), 32);
  const first = p.events.find(e => p.parts[e.part].kind === 'kit');
  assert.ok(first.t >= 8 && first.t < 8.02);
  assert.equal(bars(play('house loop in 4/4')), 8);
  assert.throws(() => play('solo drums, no drums until the chorus'), /drums/i);
  assert.throws(() => play('house loop at 280'), /40.*200/);
});

test('human timing cannot put the first kit attack inside an excluded bar', () => {
  for (const seed of [1, 2, 3, 4, 8, 13, 20, 22]) {
    const p = play('drum and bass at 172 bpm, no drums until the chorus', seed);
    const downbeat = p.sections.find(s => s.name === 'Chorus').start;
    const attack = p.events.find(e => p.parts[e.part].kind === 'kit').t;
    assert.ok(attack >= downbeat && attack < downbeat + .02, seed + ' ' + (attack - downbeat));
  }
});

test('piano phrases vary their rhythm against the same meter and tempo', () => {
  const rhythms = new Set();
  for (let seed = 1; seed <= 24; seed++) {
    const p = play('eight bar solo piano loop in 4/4 at 80 bpm', seed);
    const attacks = new Set(p.events.map(e => e.beat));
    rhythms.add([...attacks].join(','));
    assert.ok(p.events.length > attacks.size, 'both hands meet on at least one beat');
  }
  assert.ok(rhythms.size >= 10, rhythms.size + ' rhythms');
});

test('timed drums reserve one of the three requested seats in a jazz trio', () => {
  const p = play('jazz trio with piano and sax, no drums until bar 5', 23);
  const hits = p.events.filter(e => p.parts[e.part].kind === 'kit');
  assert.equal(p.parts.filter(part => !part.hidden).length, 3);
  assert.ok(sounds(p).has('sax') && sounds(p).has('piano'));
  assert.ok(hits.length && hits[0].beat >= 16 && hits[0].beat < 20);
  assert.throws(() => play('jazz trio with piano, sax and bass, no drums until bar 5', 23), /trio/);
});

test('four-minute scores fit across distant phrase boundaries and report their performed length', () => {
  for (const request of [
    {style: 'mathrock', seed: 73, prompt: 'four minutes of fog'},
    {seed: 18, prompt: 'four minutes of house at 168 bpm'},
    {seed: 18, prompt: '168 bars of house at 168 bpm'},
  ]) {
    const {text, plan} = compose(request);
    const p = performanceFor(text);
    assert.ok(p.seconds > 238 && p.seconds <= 240);
    assert.ok(plan.heard.some(s => s.includes(bars(p) + ' bars') && s.includes(p.seconds.toFixed(1) + ' seconds')));
    if (request.prompt.startsWith('168 bars')) assert.equal(bars(p), 168);
  }
});
