// SPDX-License-Identifier: MIT
// Voxel renders at 24 kHz. A game or a phone runs its audio at 44.1 or 48 kHz,
// so a voice has to change rate before it can reach a panner in that context.
// Windowed sinc, 24 taps, with no allocation once it is running.
const taps = 24, phases = 512;

/** The filter for a cutoff given as a fraction of the source's Nyquist frequency. */
function kernel(cutoff) {
  const table = new Float32Array((phases + 1) * taps), half = taps / 2;
  for (let phase = 0; phase <= phases; phase++) {
    let sum = 0;
    for (let i = 0; i < taps; i++) {
      const x = i - half + 1 - phase / phases;
      const sinc = x === 0 ? cutoff : Math.sin(Math.PI * cutoff * x) / (Math.PI * x);
      const w = Math.abs(x) >= half ? 0 : .42 + .5 * Math.cos(Math.PI * x / half) + .08 * Math.cos(2 * Math.PI * x / half);
      sum += table[phase * taps + i] = sinc * w;
    }
    for (let i = 0; i < taps; i++) table[phase * taps + i] /= sum;
  }
  return table;
}

export class Resampler {
  /** `read(block)` fills a Float32Array and returns how many samples it had left. */
  constructor(read, from, to) {
    this.read = read;
    this.step = from / to;
    this.same = from === to;
    this.table = this.same ? null : kernel(Math.min(.94, .94 * to / from));
    this.block = new Float32Array(256);
    this.ring = new Float32Array(1024);
    this.written = taps / 2 - 1; // leading silence centres the filter on sample zero
    this.at = 0;                 // source position, in samples
    this.ended = Infinity;       // source position after the last sample
  }
  #fill(until) {
    while (this.written < until) {
      let count = 0;
      if (this.ended === Infinity) {
        count = this.read(this.block);
        if (count < this.block.length) {
          this.ended = this.written - (taps / 2 - 1) + count;
          this.block.fill(0, count);
        }
      } else this.block.fill(0);
      for (let i = 0; i < this.block.length; i++) this.ring[(this.written + i) & 1023] = this.block[i];
      this.written += this.block.length;
    }
  }
  /** Fill `out`. Returns false once the source and its tail are finished. */
  pull(out) {
    if (this.same) {
      const count = this.ended === Infinity ? this.read(out) : 0;
      if (count < out.length) { out.fill(0, count); this.ended = 0; }
      return this.ended === Infinity;
    }
    for (let n = 0; n < out.length; n++) {
      const whole = Math.floor(this.at);
      if (whole + taps > this.written) this.#fill(whole + taps);
      const x = (this.at - whole) * phases, phase = Math.floor(x), mix = x - phase, row = phase * taps;
      let y = 0;
      for (let i = 0; i < taps; i++) {
        const a = this.table[row + i], b = this.table[row + taps + i];
        y += this.ring[(whole + i) & 1023] * (a + (b - a) * mix);
      }
      out[n] = y;
      this.at += this.step;
    }
    return this.at < this.ended + taps / 2;
  }
}
