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

    await import(sdk + '/texel-editor.js');
    const element = document.createElement('texel-editor');
    document.body.append(element);
    const editor = api.connectEditor(element);
    try {
      editor.load(restored);
      if (editor.playing !== -1 || !same(editor.patch)) throw Error('The editor failed to load the fitted patch.');
    } finally {
      await editor.dispose();
      element.remove();
    }

    const results = [];
    for (const [sampleRate, sound] of [[24000, api.presets[0]], [44100, restored], [48000, api.presets.find(p => p.mode === 'texture')]]) {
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
