import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {Resampler} from '../src/resample.mjs';
import {planEnglish, planSpeech, planSong, mouthTimeline} from '../src/voice.mjs';
import {renderSpeech} from '../vendor/voxel/cpu-speech.mjs';
import {renderSinging} from '../vendor/voxel/singing.mjs';
import {renderStudioSinging} from '../vendor/voxel/studio-singing.mjs';
import {renderVoice} from '../vendor/voxel/voice.mjs';
import {renderLine} from '../src/voice-render.mjs';

function assertSamePcm(actual, expected) {
  // Report the first difference without formatting a 720,000-sample diff.
  assert.ok(actual instanceof Float32Array);
  assert.equal(actual.length, expected.length);
  const index = actual.findIndex((value, i) => !Object.is(value, expected[i]));
  assert.equal(index, -1, 'PCM differs at sample ' + index);
}

function run(input, from, to, block = 128) {
  let at = 0;
  const r = new Resampler(out => { const n = Math.min(out.length, input.length - at); out.set(input.subarray(at, at + n)); at += n; return n; }, from, to);
  const out = [];
  for (let alive = true, i = 0; alive && i < 1e5; i++) { const b = new Float32Array(block); alive = r.pull(b); out.push(...b); }
  return Float32Array.from(out);
}
for (const to of [24000, 44100, 48000, 96000]) test(`a 1 kHz tone keeps its pitch, level, and start at ${to} Hz`, () => {
  const from = 24000, input = Float32Array.from({length: from / 2}, (_, i) => Math.sin(2 * Math.PI * 1000 * i / from));
  const out = run(input, from, to);
  let worst = 0;
  for (let i = Math.floor(to * .05); i < to * .45; i++) worst = Math.max(worst, Math.abs(out[i] - Math.sin(2 * Math.PI * 1000 * i / to)));
  assert.ok(worst < .002, 'worst error ' + worst);
  assert.ok(Math.abs(out.length - to / 2) < 512, 'length ' + out.length);
});
test('images of the voice stay below -60 dB at 48 kHz', () => {
  const input = Float32Array.from({length: 12000}, (_, i) => Math.sin(2 * Math.PI * 7000 * i / 24000));
  const out = run(input, 24000, 48000).subarray(2400, 21600);
  const level = hz => { let a = 0, b = 0; out.forEach((y, i) => { a += y * Math.cos(2 * Math.PI * hz * i / 48000); b += y * Math.sin(2 * Math.PI * hz * i / 48000); }); return Math.hypot(a, b) * 2 / out.length; };
  assert.ok(20 * Math.log10(level(17000) / level(7000)) < -60);
});
test('speech and song render, repeat, and stay in range', () => {
  for (const {line} of [planSpeech('Over here, by the harbor.'), planSong('@96 C4 light E4 home G4:2 -')]) {
    const a = renderLine(line), b = renderLine(line);
    assertSamePcm(a, b);
    assert.ok(a.some(x => Math.abs(x) > .02) && a.every(x => Number.isFinite(x) && Math.abs(x) <= 1));
  }
});
test('the mouth closes on lip sounds and opens on vowels, in order', () => {
  const {phones, seconds} = mouthTimeline(planSpeech('My mom bought a map.').line);
  assert.ok(phones.filter(p => 'mpb'.includes(p.symbol)).every(p => p.open === 0));
  assert.ok(phones.some(p => p.vowel && p.open > .5));
  for (let i = 1; i < phones.length; i++) assert.ok(phones[i].start >= phones[i - 1].start);
  assert.ok(phones.at(-1).end <= seconds + 1e-6);
});
test('dist files say which license they carry', () => {
  const dist = new URL('../dist/', import.meta.url);
  for (const name of readdirSync(dist).filter(n => n.endsWith('.js'))) {
    const text = readFileSync(new URL(name, dist), 'utf8'), head = text.slice(0, 200);
    if (name.startsWith('voice')) assert.match(head, /Voxel [0-9a-f]{12}, FSL-1\.1-MIT/, name);
    else { assert.match(head, /MIT/, name); assert.doesNotMatch(head, /FSL/, name); assert.doesNotMatch(text, /Learned spectrum|Contacts requires a speech score/, name); }
  }
});

test('the planner resolves unfamiliar words and keeps the same score for playback', async () => {
  const text = 'Splash the sparkling water.';
  const planned = await planEnglish(text);
  assert.deepEqual(planned.guesses, []);
  assert.ok(planSpeech(text).guesses.length > 0);
  assertSamePcm(renderLine(planned.line), renderSpeech(planned.line));
  const song = planSong('@120 C4 light E4 home').line;
  assertSamePcm(renderLine(song), renderStudioSinging(song));
});

test('prepared singing includes the lead in its 30-second studio limit', () => {
  // A rest keeps the test small while exercising the full sample clock.
  const song = [[65, .5, 'feɪs'], [null, 29.25, '']];
  const voice = {lead: .25, seed: 37, breath: .45, vibrato: 16};
  const atLimit = renderLine(song, {voice});
  assert.equal(atLimit.length, 30 * 24000);
  assertSamePcm(atLimit, renderStudioSinging(song, voice));
  const longer = {...voice, lead: .25 + 1 / 24000};
  assertSamePcm(renderLine(song, {voice: longer}), renderSinging(song, longer));
});

test('explicit voice models keep their renderers and prepared singing validates controls', () => {
  const line = [[65, .4, 'sɛt']];
  const voice = {breath: .37, effort: .45};
  for (const [model, contour] of [['physical', false], ['singing', 'sung']]) {
    assertSamePcm(renderLine(line, {voice, model}), renderVoice(line, voice, contour));
  }
  assert.throws(() => renderLine(line, {voice: {breath: 2}}));
  assert.throws(() => renderLine(line, {voice: {lead: -1}}));
  assert.throws(() => renderLine(line, {model: 'unknown'}), /Choose a model/);
});

test('the built-in English voice shapes lip releases after vowel leveling on the same clock', async () => {
  const {default: english, englishEnsemble} = await import('../vendor/voxel/english-speech.mjs');
  const {createSpeechRenderer} = await import('../vendor/voxel/speech-engine.mjs');
  const {finish} = await import('../vendor/voxel/finish.mjs');
  const {shapeLipReleases} = await import('../vendor/voxel/speech-release.mjs');
  const {plan} = await import('../vendor/voxel/plan.mjs');
  const raw = createSpeechRenderer(english, englishEnsemble());
  const voice = {lead: .28, seed: 73};
  const {line} = await planEnglish('Which way is the park?');
  const score = plan(line, voice.lead), expected = raw(line, voice);
  finish(expected, score);
  const dry = expected.slice();
  shapeLipReleases(expected, score);
  assert.ok(expected.some((x, i) => x !== dry[i]));
  assertSamePcm(renderLine(line, {voice}), expected);
  assertSamePcm(renderSpeech(line, voice, 'fd1'), raw(line, voice, 'fd1'));
});
