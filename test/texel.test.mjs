// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {
  classId, createEngine, decodePatch, encodePatch, encodeWav, fit, fitAsync, modes,
  presets, readPreset, readWav, render, validatePatch, vstPreset, compactPatch,
  design, readDesign, parameters, fitVocoder, freezeVocoder, fitNoiseLayer,
  movementCatalog, movementExample, fitInstrument, performanceState, performancePreset, readPerformancePreset,
  prepareInstrument, createInstrumentEngine, prepareMovement, createMovementEngine,
  readPerformanceProgram, isPerformancePreset,
} from 'tunebuild/texel';

test('the Texel entry exports playable instruments and self-contained host state', () => {
  assert.equal(movementCatalog.length, 12);
  const channels = [Float32Array.from({length: 12000}, (_, i) => .25 * Math.sin(i * .183) * Math.exp(-i / 4800))];
  const instrument = fitInstrument([{key: 60, channels, sampleRate: 24000}], {method: 'sample'});
  for (const program of [instrument, movementExample(4)]) {
    const controls = {color: .25, motion: .875};
    const preset = performancePreset(program, controls);
    assert.ok(isPerformancePreset(preset));
    assert.deepEqual(readPerformanceProgram(preset), {program, controls});
    const file = readPerformancePreset(preset);
    assert.deepEqual(file, program);
    const state = performanceState(file, controls);
    assert.deepEqual(preset.slice(48, 48 + state.length), state);
    assert.equal(new TextDecoder().decode(state.slice(0, 4)), 'TXP1');
    const player = file.format === 'TXI1' ? createInstrumentEngine(prepareInstrument(file)) :
      createMovementEngine(prepareMovement(file));
    const l = new Float32Array(9600), r = l.slice();
    player.on(60, .72, 3);
    player.pressure(.5, 3);
    player.process(l, r);
    assert.ok(l.some(x => Math.abs(x) > .001));
    assert.ok(r.every(Number.isFinite));
    player.off(60, 3);
    player.reset();
    assert.equal(player.active(), false);
  }
});

test('the six original factory VST3 files keep their bytes and order', () => {
  // Complete preset digests from the TXL1 SDK at e90fb7c.
  assert.deepEqual(presets.slice(0, 6).map(p => createHash('sha256').update(vstPreset(p)).digest('hex')), [
    'fe09e1d0595e385499b378a78622e55175d74f7fc8d1dc3c780e46e80c8cf2c2',
    'bc743ee80213509739dfb6e3ed63698a8d31551ea24bb8e19cac4cec32ec1ce1',
    '2ddba589d3d8ce8fae9027d415f3af8ca5ab39f72797a32313596323075c3ada',
    '3baa696f80af6b48d4a0bbdaaa9052a0c896252af475598f69338b7c86f2a547',
    'dea91c71da4a9a3cb7551f1e422cff1d78e02be352516bbfaeac44110cefdedd',
    '733186244044ca9c4bc2849ddc847b91c9d3c30a5576c3c0911470ddb831814b',
  ]);
});

test('the fitted organ keeps its stereo beat above and below the recorded key', () => {
  const sampleRate = 24000;
  const organ = presets.find(p => p.name === 'Glass organ');
  const play = (p, key) => render({...p, mode: 'hit'}, {sampleRate, key});
  const fitted = fit(play(organ, 60), sampleRate, {quality: 'detailed', mode: 'hit', root: 60});
  const saved = readPreset(vstPreset(fitted));
  for (const key of [48, 60, 67]) {
    const target = play(organ, key), actual = play(saved, key);
    // Compare short stereo envelopes after a single level match across the note.
    let a = 0, b = 0, cross = 0;
    for (let c = 0; c < 2; ++c) {
      assert.equal(target[c].length, actual[c].length);
      for (let i = 0; i < target[c].length; i += 256) {
        let x = 0, y = 0;
        for (let j = i; j < Math.min(i + 256, target[c].length); ++j) {
          x += target[c][j] ** 2;
          y += actual[c][j] ** 2;
        }
        a += x;
        b += y;
        cross += Math.sqrt(x * y);
      }
    }
    const error = Math.sqrt(Math.max(0, 2 - 2 * cross / Math.sqrt(a * b)));
    assert.ok(error < .055, JSON.stringify({key, error}));
  }
});

test('the SDK and VST3 container use one component for every factory sound', () => {
  assert.equal(classId, '544558454C314A7D996C8D734EC251A3');
  assert.equal(presets.length, 60);
  assert.equal(parameters.length, 36);
  assert.deepEqual(new Set(presets.map(p => p.mode)), new Set(modes));
  for (const [index, patch] of presets.entries()) {
    assert.equal(patch.version, index < 6 ? 1 : 2);
    const component = encodePatch(patch);
    const file = Buffer.from(vstPreset(patch));
    assert.equal(file.toString('ascii', 0, 4), 'VST3');
    assert.equal(file.toString('ascii', 8, 40), classId);
    const table = Number(file.readBigUInt64LE(40));
    assert.equal(file.toString('ascii', table, table + 4), 'List');
    assert.equal(file.readUInt32LE(table + 4), 1);
    assert.equal(file.toString('ascii', table + 8, table + 12), 'Comp');
    const offset = Number(file.readBigUInt64LE(table + 12));
    assert.equal(file.toString('ascii', offset, offset + 4), 'TXL' + patch.version);
    assert.equal(Number(file.readBigUInt64LE(table + 20)), component.length);
    assert.deepEqual(file.subarray(offset, table), Buffer.from(component));
    assert.deepEqual(readPreset(file), patch);
    assert.deepEqual(decodePatch(component), patch);
    assert.ok(render(patch, {seconds: .08})[0].some(Boolean));
    if (patch.version === 2) {
      assert.deepEqual(design(readDesign(patch)), patch);
      const compact = compactPatch(patch);
      assert.equal(encodePatch(compact).length, 12480);
      assert.equal(readPreset(vstPreset(compact)).version, 1);
      component[component.length - 5] ^= 1;
      assert.throws(() => decodePatch(component), /checksum/);
    }
  }
});

test('the bundled vocoder preserves a double precision sum across separate stem edits', () => {
  const rate = 24000;
  const a = Float64Array.from({length: rate / 4}, (_, i) => .14 * Math.sin(.11 * i));
  const b = a.map((v, i) => i < 600 ? -v : -.97 * v + .002 * Math.sin(.34 * i));
  const reference = render(presets[1], {sampleRate: rate, seconds: .25});
  const profile = fitVocoder(reference, rate, {focus: 'attack'});
  const {output, applyStem} = freezeVocoder([a.map((v, i) => v + b[i])], rate, readPreset(vstPreset(profile)));
  const left = applyStem([a]), right = applyStem([b]);
  for (const [ch, samples] of output.entries()) {
    assert.ok(samples instanceof Float64Array && samples.some(Boolean));
    assert.ok(samples.every((v, i) => Math.abs(v - left[ch][i] - right[ch][i]) < 1e-10));
  }
});

test('an aligned mix can supply part or all of a texture', () => {
  const rate = 16000;
  const a = Float64Array.from({length: rate / 4}, (_, i) => (i % 2 ? -.2 : .2) * Math.cos(.037 * i));
  const range = {low: 7800, high: 8000};
  assert.equal(fitNoiseLayer([a], [a], rate, range), null);
  assert.throws(() => fitNoiseLayer([a], [a.subarray(1)], rate, range), /length/);
  const body = a.map((v, i) => i < a.length / 2 ? v : 0);
  const {patch, gain} = fitNoiseLayer([a], [body], rate, range);
  const layer = readPreset(vstPreset(patch));
  assert.equal(layer.version, 2);
  // The 7.8 to 8 kHz range exceeds the playback filter at the input
  // rate. The preset keeps the full band for a 48 kHz project.
  const [added] = render(layer, {sampleRate: 48000});
  assert.equal(added.length, 12000);
  const power = p => p.reduce((sum, v) => sum + (gain * v) ** 2, 0);
  assert.ok(power(added.subarray(9000)) > 1);
  assert.ok(power(added.subarray(0, 3000)) < .0001);
});

test('a synthetic stereo fit survives JSON, VST3, block rendering and WAV export', () => {
  const rate = 24000;
  const source = Float32Array.from({length: rate / 4}, (_, i) => .32 * Math.exp(-i / 900) * Math.sin(i * (.12 + i / 85000)));
  const channels = [source, source.map((x, i) => i % 7 ? -x : x)];
  const before = structuredClone(channels);
  const patch = fit(channels, rate, {name: 'Sweep', mode: 'note', seed: 7, root: 59.5});
  assert.equal(patch.version, 1);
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
