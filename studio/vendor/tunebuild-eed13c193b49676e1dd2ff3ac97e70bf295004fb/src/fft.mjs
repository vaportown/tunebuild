// SPDX-License-Identifier: MIT
const turn = 2 * Math.PI
const clamp = (x, min, max) => Math.max(min, Math.min(max, x))

// Load the samples at reverse[i], then call run(). The analysis and
// synthesis passes of a filter bank can reuse the plan and both buffers.
export function plan(bits) {
  const n = 2 ** bits
  const re = new Float64Array(n), im = new Float64Array(n), reverse = new Uint32Array(n)
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2)
  for (let i = 1; i < n; i++) reverse[i] = (reverse[i >> 1] >> 1) | ((i & 1) << (bits - 1))
  for (let i = 0; i < n / 2; i++) {
    cos[i] = Math.cos(turn * i / n)
    sin[i] = Math.sin(turn * i / n)
  }
  function run() {
    for (let half = 1; half < n; half *= 2) {
      const step = n / (2 * half)
      for (let base = 0; base < n; base += 2 * half) {
        for (let i = base, j = 0; i < base + half; i++, j += step) {
          const b = i + half
          const u = re[b] * cos[j] - im[b] * sin[j]
          const v = re[b] * sin[j] + im[b] * cos[j]
          re[b] = re[i] - u
          im[b] = im[i] - v
          re[i] += u
          im[i] += v
        }
      }
    }
  }
  return {re,im,n,reverse,run}
}

// Put left in the real part and right in the imaginary part of one FFT.
// Conjugate symmetry recovers both spectra, even for opposite-polarity stereo.
export function transform(left, right, length, window) {
  const {re,im,n,reverse,run} = plan(Math.ceil(Math.log2(2 * length)))
  window ??= Float64Array.from({length}, (_, i) => 0.5 - 0.5 * Math.cos(turn * (i + 0.5) / length))
  function compute(center, pad) {
    const offset = Math.round(center - length / 2)
    const start = pad ? offset : clamp(offset, 0, left.length - length)
    re.fill(0)
    im.fill(0)
    for (let i = Math.max(0, -start); i < Math.min(length, left.length - start); i++) {
      re[reverse[i]] = left[start + i] * window[i]
      im[reverse[i]] = right[start + i] * window[i]
    }
    run()
    return start
  }
  return {re, im, n, compute}
}
