// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classId, createEngine, decodePatch, encodePatch, encodeWav, fit, fitAsync, modes,
  presets, readPreset, readWav, render, validatePatch, vstPreset,
} from 'tunebuild/texel';

test('the SDK and VST3 container use one TXL1 component for every factory mode', () => {
  assert.equal(classId, '544558454C314A7D996C8D734EC251A3');
  assert.deepEqual(new Set(presets.map(p => p.mode)), new Set(modes));
  for (const patch of presets) {
    const component = encodePatch(patch);
    const file = Buffer.from(vstPreset(patch));
    assert.equal(file.toString('ascii', 0, 4), 'VST3');
    assert.equal(file.toString('ascii', 8, 40), classId);
    const table = Number(file.readBigUInt64LE(40));
    assert.equal(file.toString('ascii', table, table + 4), 'List');
    assert.equal(file.readUInt32LE(table + 4), 1);
    assert.equal(file.toString('ascii', table + 8, table + 12), 'Comp');
    const offset = Number(file.readBigUInt64LE(table + 12));
    assert.equal(file.toString('ascii', offset, offset + 4), 'TXL1');
    assert.equal(Number(file.readBigUInt64LE(table + 20)), component.length);
    assert.deepEqual(file.subarray(offset, table), Buffer.from(component));
    assert.deepEqual(readPreset(file), patch);
    assert.deepEqual(decodePatch(component), patch);
    assert.ok(render(patch, {seconds: .08})[0].some(Boolean));
  }
});

test('a synthetic stereo fit survives JSON, VST3, block rendering and WAV export', () => {
  const rate = 24000;
  const source = Float32Array.from({length: rate / 4}, (_, i) => .32 * Math.exp(-i / 900) * Math.sin(i * (.12 + i / 85000)));
  const channels = [source, source.map((x, i) => i % 7 ? -x : x)];
  const before = structuredClone(channels);
  const patch = fit(channels, rate, {name: 'Sweep', mode: 'note', seed: 7, root: 59.5});
  assert.deepEqual(channels, before);
  assert.equal(patch.mode, 'note');
  assert.equal(patch.root, 59.5);
  const saved = validatePatch(JSON.parse(JSON.stringify(patch)));
  const restored = readPreset(vstPreset(saved));
  assert.deepEqual(restored, patch);
  const stereo = render(patch, {sampleRate: rate, seconds: .25, key: 60, velocity: .8, gate: .1});
  const engine = createEngine(restored, rate);
  const left = new Float32Array(source.length), right = left.slice();
  engine.on(60, .8);
  assert.equal(engine.active(), true);
  const process = (a, b) => engine.process(left.subarray(a, b), right.subarray(a, b));
  process(0, 127);
  process(127, 2400);
  engine.off(60);
  process(2400, left.length);
  assert.deepEqual([left, right], stereo);
  engine.reset();
  assert.equal(engine.active(), false);
  const wav = readWav(encodeWav(stereo, rate), {start: .01, seconds: .12});
  assert.equal(wav.sampleRate, rate);
  assert.equal(wav.duration, .25);
  assert.equal(wav.channels.length, 2);
  for (const [ch, data] of wav.channels.entries()) {
    assert.equal(data.length, 2880);
    assert.ok(data.every(Number.isFinite) && data.some(Boolean));
    assert.ok(data.every((sample, i) => Math.abs(stereo[ch][240 + i] - sample) <= 1 / 32768));
  }
});

test('the SDK rejects damaged state, foreign presets and cancelled fits before playback', async () => {
  const state = encodePatch(presets[0]), file = vstPreset(presets[0]);
  state[72] ^= 1;
  assert.throws(() => decodePatch(state), /checksum/);
  file[8] ^= 1;
  assert.throws(() => readPreset(file), /header/);
  assert.throws(() => readPreset(file.subarray(0, 48)), /size/);
  assert.throws(() => fit([new Float32Array(4800)], 48000), /silence/);
  const signal = AbortSignal.abort();
  await assert.rejects(fitAsync([], 48000, {signal}), error => error === signal.reason);
});
