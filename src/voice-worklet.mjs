// SPDX-License-Identifier: MIT
// The adapter is MIT. The voice it imports is FSL-1.1-MIT. See LICENSE.md.
/* global sampleRate, currentTime */
import {createVoice} from '../vendor/voxel/voice.mjs';
import {Resampler} from './resample.mjs';

const source = 24000;

class TuneVoice extends AudioWorkletProcessor {
  constructor({processorOptions: {line, voice, pcm, models, blend, when}}) {
    super();
    this.when = when ?? 0;
    // Two models share one score and one clock. Moving between them is a
    // crossfade, so the same word can be compared halfway through.
    this.voices = models.map(model => createVoice(line, voice, model));
    // The streamed model shares the prepared clip's score and clock. Keep
    // it in step so a live edit can take over without restarting a syllable.
    let offset = 0, mix = 1;
    this.streams = this.voices.map((item, i) => new Resampler(block => {
      const n = item.read(block);
      if (!i && pcm) {
        for (let j = 0; j < n; j++) {
          if (this.edited) mix = Math.max(0, mix - 1 / (.015 * source));
          const sample = pcm[offset++];
          block[j] = mix * sample + (1 - mix) * block[j];
        }
        if (!mix || offset >= pcm.length) pcm = null;
      }
      return n;
    }, source, sampleRate));
    this.other = new Float32Array(128);
    this.blend = this.target = blend;
    this.port.onmessage = ({data}) => {
      if (data.stop) this.stopping = true;
      if (data.voice) { this.edited = true; for (const item of this.voices) item.set(data.voice); }
      if (data.blend !== undefined) this.target = data.blend;
    };
    this.fade = 1;
  }
  process(_, [[out]]) {
    if (!this.started) {
      // Stopped before the first sound, so there is nothing to fade.
      if (this.stopping) { this.port.postMessage('ended'); return false; }
      // Begin on the sample that was asked for, not at the start of its block.
      const wait = Math.max(0, Math.round((this.when - currentTime) * sampleRate));
      if (wait >= out.length) return true;
      out = out.subarray(wait);
      this.started = true;
    }
    let alive = this.streams[0].pull(out);
    if (this.streams[1]) {
      if (this.other.length < out.length) this.other = new Float32Array(out.length);
      const other = this.other.length === out.length ? this.other : this.other.subarray(0, out.length);
      alive = this.streams[1].pull(other) || alive;
      const ease = 1 / (.015 * sampleRate);
      for (let i = 0; i < out.length; i++) {
        this.blend += Math.max(-ease, Math.min(ease, this.target - this.blend));
        out[i] += (other[i] - out[i]) * this.blend;
      }
    }
    if (this.stopping) {
      const step = 1 / (.012 * sampleRate);
      for (let i = 0; i < out.length; i++) out[i] *= this.fade = Math.max(0, this.fade - step);
      if (!this.fade) alive = false;
    }
    if (!alive) this.port.postMessage('ended');
    return alive;
  }
}
registerProcessor('tune-voice', TuneVoice);
