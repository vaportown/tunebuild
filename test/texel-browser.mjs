// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict';

// Serve the consumer page on one origin and all four SDK assets on another.
export async function checkTexel(page, sdk, kind) {
  const result = await page.evaluate(async sdk => {
    if (location.origin === new URL(sdk).origin) throw Error('Use a cross-origin SDK.');
    const api = await import(sdk + '/texel.js');
    const rate = 24000;
    const source = Float32Array.from({length: 6000}, (_, i) => .28 * Math.exp(-i / 1450) * Math.sin(i * (.08 + i / 23000)));
    const channels = [source, source.map((x, i) => i % 4 ? -x : x)];
    const options = {name: 'Pulse', mode: 'note', root: 60, seed: 11};
    const controller = new AbortController();
    const cancelled = api.fitAsync(channels, rate, {...options, signal: controller.signal});
    controller.abort();
    if (await cancelled.catch(e => e.name) !== 'AbortError') throw Error('Texel fit did not cancel.');
    const bad = await api.fitAsync([new Float32Array(1200)], rate).catch(e => e.message);
    if (!/silence/.test(bad)) throw Error('Worker accepted silence.');
    const patch = await api.fitAsync(channels, rate, options);
    const bytes = api.encodePatch(api.fit(channels, rate, options));
    function same(p) {
      const actual = api.encodePatch(p);
      return bytes.length === actual.length && bytes.every((v, i) => actual[i] === v);
    }
    if (!same(patch)) throw Error('Worker and synchronous fits disagree.');
    const restored = api.readPreset(api.vstPreset(patch));
    if (!same(restored) || !same(api.decodePatch(bytes))) throw Error('Texel preset round trip changed the patch.');
    if (patch.version !== 1) throw Error('Default fit changed the component version.');
    if (api.fitNoiseLayer(channels, channels, rate) !== null) throw Error('Duplicated a complete texture.');
    const extra = api.fitNoiseLayer(channels, [new Float32Array(source.length)], rate);
    const noise = api.readPreset(api.vstPreset(extra.patch));
    if (!(extra.gain > 0) || !api.render(noise, {sampleRate: rate})[0].some(Boolean)) {
      throw Error('The exported texture is silent.');
    }

    const stages = [];
    const pair = await api.fitWithPreview(channels, rate, {...options, quality: 'detailed',
      keyTime: 1, onProgress: stage => stages.push(stage)});
    if (stages.join() !== 'analysis,training,comparison') throw Error('Missing progress from the cross-origin worker.');
    const fitted = api.readPreset(api.vstPreset(pair.patch));
    if (fitted.version !== 2 || fitted.keyTime !== 1 || pair.sampleRate !== rate || !fitted.detail) {
      throw Error('The detailed layer did not survive export.');
    }
    const rms = audio => Math.sqrt(audio.reduce((sum, side) => sum + side.reduce((s, v) => s + v*v, 0), 0)
      / (audio.length * audio[0].length));
    if (!pair.fitted.every(x => x.length === source.length) || !(rms(pair.fitted) > 0) ||
        Math.abs(rms(pair.fitted) - rms(pair.original)) > 1e-7) throw Error('Unmatched comparison.');
    const wave = await api.exportWav(fitted, {sampleRate: rate, key: 48});
    const reference = api.encodeWav(api.bounce(fitted, {sampleRate: rate, key: 48}), rate, {format: 'pcm24'});
    if (wave.length !== reference.length || !wave.every((x, i) => x === reference[i]) ||
        api.readWav(wave).duration < .5) throw Error('Worker export lost part of the stretched sound.');

    await import(sdk + '/texel-editor.js');
    const waveform = document.createElement('texel-waveform');
    document.body.append(waveform);
    await waveform.load({frames: source.length, count: channels.length, sampleRate: rate, sample: (i, ch) => channels[ch][i]});
    waveform.select(.02, .1, .25);
    waveform.position(.5);
    if (waveform.shadowRoot.querySelector('i').hidden) throw Error('Missing playback cursor.');
    waveform.clear();
    waveform.remove();
    const element = document.createElement('texel-editor');
    document.body.append(element);
    const editor = api.connectEditor(element);
    try {
      editor.load(restored);
      if (editor.playing !== -1 || !same(editor.patch)) throw Error('The editor failed to load the fitted patch.');
      element.choose(59);
      if (editor.patch.name !== api.presets[59].name) throw Error('The bank ends early.');
      editor.load(fitted);
      element.page(4);
      element.set(api.parameters.indexOf('keyTime'), .5);
      if (editor.patch.keyTime !== .5 || editor.patch.detail !== fitted.detail) throw Error('Lost the detail layer during an edit.');
    } finally {
      await editor.dispose();
      element.remove();
    }

    const results = [];
    const keys = api.fitInstrument([{key: 60, channels, sampleRate: rate}], {method: 'sample'});
    const bank = api.readPerformancePreset(api.performancePreset(keys));
    const controls = {color: Math.fround(.1217), motion: Math.fround(.93)};
    const note = {key: 60, velocity: .76, id: 4};
    for (const [sampleRate, file] of [[24000, bank], [44100, api.movementExample(0)],
      [48000, api.movementExample(4)], [48000, api.movementExample(8)]]) {
      const mapped = file.format === 'TXI1';
      const plan = mapped ? api.prepareInstrument(file) : api.prepareMovement(file, sampleRate);
      const native = mapped ? api.createInstrumentEngine(plan, sampleRate, controls) :
        api.createMovementEngine(plan, sampleRate, controls);
      const ref = [new Float32Array(8093), new Float32Array(8093)];
      native.on(note.key, note.velocity, note.id);
      native.process(...ref);
      const context = new OfflineAudioContext(2, ref[0].length, sampleRate);
      const player = await api.createTexel(context, {plan, note, controls});
      try {
        const audio = await context.startRendering();
        let peak = 0, difference = 0;
        for (const [ch, expected] of ref.entries()) {
          const samples = audio.getChannelData(ch);
          for (let i = 0; i < samples.length; i++) {
            peak = Math.max(peak, Math.abs(samples[i]));
            difference = Math.max(difference, Math.abs(samples[i] - expected[i]));
          }
        }
        results.push({sampleRate, mode: file.name, peak, difference});
      } finally {
        player.dispose();
      }
    }
    // A CDN-hosted builder resolves its worker beside the public module.
    let applied, values;
    const maker = api.connectMaker({onApply: (file, report, mixer) => {
      applied = file;
      values = mixer;
      return true;
    }});
    try {
      await maker.open({program: api.performancePreset(bank, controls)});
      const root = document.querySelector('texel-maker').shadowRoot;
      if (root.querySelector('#apply').disabled) throw Error(root.querySelector('#notice').textContent);
      root.querySelector('#apply').click();
      if (applied?.format !== 'TXI1' || root.querySelector('dialog').open) throw Error('Missing instrument.');
      if (values?.color !== controls.color || values.motion !== controls.motion)
        throw Error('Lost the saved Color or Motion.');
      await maker.open({program: api.movementExample(1), controls: {color: 0, motion: 1}});
      root.querySelector('#apply').click();
      if (values?.color !== 0 || values.motion !== 1) throw Error('Lost the track controls.');
    } finally {
      maker.dispose();
    }
    for (const [sampleRate, sound] of [[24000, api.presets[0]], [44100, restored], [48000, api.presets.find(p => p.mode === 'texture')],
      [48000, fitted], [44100, api.presets.find(p => p.mode === 'texture' && p.version === 2)]]) {
      const key = Math.round(sound.root), velocity = sampleRate === 24000 ? 1 : .8;
      const dry = api.render(sound, {sampleRate, seconds: .15, key, velocity});
      const context = new OfflineAudioContext(2, dry[0].length, sampleRate);
      // Offline rendering can finish before MessagePort delivers its first note.
      const note = velocity === 1 ? {key} : {key, velocity, id: -1};
      const player = await api.createTexel(context, {patch: sound, note});
      let processorError;
      player.node.onprocessorerror = e => { processorError = e.message || 'AudioWorkletProcessor failed'; };
      try {
        const audio = await context.startRendering();
        let peak = 0, difference = 0;
        for (const [ch, reference] of dry.entries()) {
          const output = audio.getChannelData(ch);
          for (let i = 0; i < output.length; i++) {
            peak = Math.max(peak, Math.abs(output[i]));
            difference = Math.max(difference, Math.abs(output[i] - reference[i]));
          }
        }
        results.push({sampleRate, mode: sound.mode, peak, difference, processorError});
      } finally {
        player.dispose();
      }
    }
    return results;
  }, sdk);
  for (const row of result) {
    console.log(kind, 'Texel', row.mode, row.sampleRate, 'Hz peak', row.peak, 'maximum error', row.difference);
    assert.ok(!row.processorError && Number.isFinite(row.peak) && row.peak > 0 && row.difference === 0, JSON.stringify(row));
  }
}
