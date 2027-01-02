// SPDX-License-Identifier: MIT
import { plan } from './fft.mjs'
import { readWav } from './wav.mjs'

// An instrument uses a short isolated onset. Use ordinary patches for long
// performances. Every endpoint shares this time base, including the sampler.
export const rate = 48000,
  frames = 60000,
  seconds = frames / rate
export const pair = () => [new Float32Array(frames), new Float32Array(frames)]
export const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v))
export function rms(channels) {
  let sum = 0
  for (const c of channels) for (const x of c) sum += x * x
  return Math.sqrt(sum / (2 * channels[0].length))
}
export function peak(channels) {
  let top = 0
  for (const c of channels) for (const x of c) top = Math.max(top, Math.abs(x))
  return top
}
export function normalize(audio, target) {
  const multiplier = target / rms(audio)
  if (!(multiplier > 0 && Number.isFinite(multiplier))) throw new Error('Choose an audible note.')
  for (const c of audio) for (let i = 0; i < c.length; ++i) c[i] *= multiplier
  return audio
}

// Apply the anti-alias filter before reducing the sample rate or raising a key.
export function transpose([left, right = left], ratio) {
  const out = pair()
  if (ratio === 1) {
    out[0].set(left.subarray(0, frames))
    out[1].set(right.subarray(0, frames))
    return out
  }
  const cut = Math.min(1, 1 / ratio),
    radius = 16,
    width = radius / cut
  for (let i = 0; i < frames && i * ratio < left.length; i++) {
    const t = i * ratio
    let l = 0,
      r = 0,
      sum = 0
    for (let j = Math.max(0, Math.ceil(t - width)); j <= Math.min(left.length - 1, t + width); j++) {
      const x = (j - t) * cut * Math.PI
      const w =
        (Math.abs(x) < 1e-9 ? 1 : Math.sin(x) / x) *
        (0.42 + 0.5 * Math.cos(x / radius) + 0.08 * Math.cos((2 * x) / radius))
      l += left[j] * w
      r += right[j] * w
      sum += w
    }
    out[0][i] = l / sum
    out[1][i] = r / sum
  }
  return out
}

function estimate(c, start) {
  // Look for a persistent fundamental on the louder channel. This is
  // advisory because an upper partial can obscure the actual note.
  const a = new Float32Array(2400)
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < 4; j++) a[i] += c[start + i * 4 + j] * 0.25
  }
  const average = a.reduce((s, v) => s + v, 0) / a.length
  let energy = 0
  for (let i = 0; i < a.length; i++) {
    a[i] -= average
    energy += a[i] * a[i]
  }
  if (energy < 1e-7) return null
  const corr = []
  for (let k = 0; k <= 412; k++) {
    let s = 0,
      p = 0,
      q = 0
    for (let i = k; i < a.length; i++) {
      s += a[i] * a[i - k]
      p += a[i] ** 2
      q += a[i - k] ** 2
    }
    corr[k] = s / Math.sqrt(Math.max(1e-24, p * q))
  }
  const choices = []
  for (let j = 5; j < corr.length - 1; j++) {
    if (corr[j] > corr[j - 1] && corr[j] >= corr[j + 1]) choices.push(j)
  }
  const cutoff = Math.max(0.84, 0.92 * Math.max(...choices.map((i) => corr[i])))
  const k = choices.find((i) => corr[i] >= cutoff)
  if (k == null) return null
  const lag = k + (0.5 * (corr[k - 1] - corr[k + 1])) / (corr[k - 1] - 2 * corr[k] + corr[k + 1])
  return 69 + 12 * Math.log2(12000 / lag / 440)
}
export function prepareTake(channels, sampleRate) {
  if (
    !Array.isArray(channels) ||
    ![1, 2].includes(channels.length) ||
    !Number.isFinite(sampleRate) ||
    sampleRate < 8000 ||
    sampleRate > 192000
  ) {
    throw new TypeError('Choose mono or stereo audio at 8 to 192 kHz.')
  }
  for (const channel of channels) {
    if (
      !(channel instanceof Float32Array) ||
      channel.length !== channels[0].length ||
      channel.length > sampleRate * 4 ||
      !channel.length
    )
      throw new RangeError('Choose one note up to four seconds long.')
  }
  const top = peak(channels)
  if (!Number.isFinite(top) || top > 1.001)
    throw new RangeError('Lower the gain. This recording exceeds full scale.')
  if (top < 1e-4) throw new RangeError('Choose an audible note.')
  const step = Math.round(sampleRate * 0.001),
    len = channels[0].length
  let maximum = 0
  const curve = []
  for (let i = 0; i < len; i += step) {
    let p = 0
    for (const c of channels) for (let j = i; j < Math.min(i + step, len); j++) p += c[j] ** 2
    curve.push(p)
    maximum = Math.max(maximum, p)
  }
  const start = curve.findIndex((x) => x >= maximum * 10 ** -3.2)
  const at = Math.max(0, start * step - Math.round(0.008 * sampleRate))
  if (len - at < Math.round(0.04 * sampleRate)) throw new RangeError('Keep at least 40 ms after the onset.')
  const audio = transpose(
    channels.map((c) => c.subarray(at)),
    sampleRate / rate
  )
  const stop = Math.min(frames, Math.round(((len - at) * rate) / sampleRate))
  const fade = Math.min(960, Math.floor(stop / 4))
  for (const c of audio) {
    for (let i = 0; i < 48; i++) c[i] *= i / 48
    for (let i = 0; i < fade; i++) c[stop - 1 - i] *= i / fade
    c.fill(0, stop)
  }
  if (!(rms(audio) >= 1e-5)) throw new RangeError('Choose a louder note.')
  const levels = audio.map((c) => c.reduce((s, x) => s + x * x, 0))
  const louder = audio[Number(levels[1] > levels[0])]
  const detected = [960, 5760, 12000, 19200].map((k) => estimate(louder, k)).filter((x) => x != null)
  const groups = detected.map((k) => detected.filter((x) => Math.abs(k - x) < 0.5))
  const most = groups.sort((a, b) => b.length - a.length || b[0] - a[0])[0]
  const pitch = most?.length >= 2 ? most.reduce((s, x) => s + x, 0) / most.length : null
  return { audio, pitch, start: at / sampleRate, seconds: stop / rate }
}

export function readInstrumentTake(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length > 12 * 1024 * 1024)
    throw new RangeError('Choose a WAV up to 12 MiB.')
  const { channels, sampleRate, duration } = readWav(bytes, { seconds: 4, quality: 'detailed' })
  if (duration > 4) throw new RangeError('Trim the recording to four seconds or less.')
  return prepareTake(channels, sampleRate)
}

// Blend magnitudes and take phase from the weighted complex sum. Averaging
// samples alone cancels partials on notes played with different phases.
export function spectralBlend(clips, weights) {
  if (clips.length === 1) return clips[0]
  const { n, reverse, run, re, im } = plan(11),
    half = n / 2,
    hop = n / 4
  const win = Float64Array.from({ length: n }, (_, i) => Math.sin(((i + 0.5) * Math.PI) / n))
  const mag = new Float64Array(half + 1),
    x = mag.slice(),
    y = mag.slice()
  const strongest = mag.slice(),
    phaseX = mag.slice(),
    phaseY = mag.slice()
  const out = pair()
  for (let start = hop - n; start < frames; start += hop) {
    const lo = Math.max(0, -start),
      hi = Math.min(n, frames - start)
    for (let s = 0; s < 2; s++) {
      mag.fill(0)
      strongest.fill(0)
      x.fill(0)
      y.fill(0)
      for (let j = 0; j < clips.length; j++) {
        const c = clips[j][s],
          weight = weights[j]
        re.fill(0)
        im.fill(0)
        for (let i = lo; i < hi; i++) re[reverse[i]] = c[start + i] * win[i]
        run()
        for (let i = 0; i <= half; i++) {
          const level = weight * Math.sqrt(re[i] * re[i] + im[i] * im[i])
          if (level > strongest[i]) {
            strongest[i] = level
            phaseX[i] = re[i]
            phaseY[i] = im[i]
          }
          mag[i] += level
          x[i] += weight * re[i]
          y[i] += weight * im[i]
        }
      }
      for (let i = 0; i <= half; i++) {
        const k = reverse[i],
          j = reverse[(n - i) % n]
        // Opposite polarities can erase the phase of the sum. Borrow the
        // strongest contributor's phase only at these near-null bins.
        if (x[i] * x[i] + y[i] * y[i] < 1e-12 * mag[i] * mag[i]) {
          x[i] = phaseX[i]
          y[i] = phaseY[i]
        }
        const gain = mag[i] / Math.sqrt(1e-24 + x[i] * x[i] + y[i] * y[i])
        re[k] = re[j] = x[i] * gain
        im[k] = -y[i] * gain
        im[j] = y[i] * gain
      }
      run()
      for (let i = lo; i < hi; i++) out[s][start + i] += (re[i] * win[i]) / (2 * n)
    }
  }
  return out
}
// One loop per key and repeat. Velocity layers share the same clock. Find
// the body they have in common, then match both stereo channels at the seam.
// Preparation runs outside the worklet. A gate never scans for a loop.
export function loopRegion(row, key, sustain) {
  const hop = 240
  const period = rate / (440 * 2 ** ((key - 69) / 12))
  const profile = new Float64Array(frames / hop).fill(1)
  for (const { audio } of row) {
    const level = new Float64Array(profile.length)
    for (const c of audio) for (let i = 0; i < frames; i++) level[(i / hop) | 0] += c[i] * c[i]
    const maximum = Math.max(...level)
    for (let i = 0; i < level.length; i++) profile[i] = Math.min(profile[i], level[i] / maximum)
  }
  // Favor sustained runs above -19 dB relative to each note's strongest
  // five milliseconds. A noisy attack can be much louder than its body.
  let first = 0,
    last = 0
  for (const margin of [0.013, 0.0003, 0.000001]) {
    let begin = 0
    for (let i = 0; i < profile.length; i++) {
      if (profile[i] < margin && (i === 0 || profile[i - 1] < margin)) begin = i + 1
      if (profile[i] >= margin && i + 1 - begin > last - first) {
        first = begin
        last = i + 1
      }
    }
    if (last - first >= 6 && (last - first) * hop >= 1.6 * period) break
  }
  const span = Math.max(2, last - first) * hop
  const distance = Math.min(18000, Math.max(160, Math.floor(0.28 * span)))
  // A short bass recording may contain only one or two complete periods.
  // Centre the search on a whole number of periods. With too little overlap
  // to measure the seam reliably, use the supplied pitch for one cycle.
  const target = Math.max(128, Math.round(period * Math.max(1, Math.round(distance / period))))
  const tight = span < 1.85 * period
  const fade = Math.min(target, Math.max(48, Math.min(Math.floor(0.53 * distance), span - target - 64)))
  const end = Math.min(frames - 128, first * hop + Math.max(Math.floor(0.79 * span), target + fade + 48))
  if (end > last * hop || end - target - fade < first * hop) {
    if (sustain) throw new RangeError('Keep a longer take on key ' + key + ' or turn off sustain.')
    // A one-shot has no loop. Point its unused marker into the tail in case
    // the host later requests a loop on a take shorter than one period.
    return { end: frames - 128, jump: 12000, fade: 6000 }
  }
  const width = tight ? 0 : Math.min(900, Math.ceil(period * 0.7), Math.floor(target * 0.25))
  const begin = end - fade
  let score = -Infinity,
    jump = target
  const stride = Math.max(1, Math.floor(fade / 384))
  for (
    let lag = Math.max(128, fade, target - width);
    lag <= Math.min(begin - first * hop, target + width);
    lag++
  ) {
    let similarity = 0
    for (const z of row) {
      let dot = 0,
        power = 0
      for (const c of z.audio)
        for (let i = begin; i < end; i += stride) {
          const a = c[i],
            b = c[i - lag]
          dot += a * b
          power += a * a + b * b
        }
      similarity += (2 * dot) / Math.max(1e-16, power)
    }
    const merit = similarity / row.length - (0.003 * Math.abs(lag - target)) / Math.max(width, 1)
    if (merit > score) {
      score = merit
      jump = lag
    }
  }
  return { end, jump, fade }
}

// A periodic jump up a decaying envelope sounds like a repeated bow stroke.
// Ease the decay into a steady level before the join, keeping both channels
// on the same gain curve. Never boost a quiet stretch by more than 6 dB.
export function holdLevel(audio, { end, jump, fade }, key) {
  const start = end - jump - fade
  const radius = Math.min(
    Math.floor(jump * 0.45),
    Math.max(720, Math.round((rate / (440 * 2 ** ((key - 69) / 12))) * 2))
  )
  const ramp = Math.max(1, Math.min(start, fade * 1.4))
  const power = new Float64Array(frames + 1)
  const [l, r] = audio
  for (let i = 0; i < frames; i++) power[i + 1] = power[i] + l[i] * l[i] + r[i] * r[i]
  const middle = (start + end) >> 1
  const target = (power[end] - power[middle]) / (end - middle)
  const envelope = []
  const step = Math.max(1, Math.round(radius / 3))
  for (let i = 0; i <= frames + step; i += step) {
    const a = Math.max(0, i - radius),
      b = Math.min(i + radius, frames)
    envelope.push((power[b] - power[a]) / (b - a))
  }
  for (let i = Math.max(0, Math.floor(start - ramp)); i < Math.min(frames, end + ramp); i++) {
    const f = i / step,
      j = Math.floor(f)
    const local = envelope[j] + (envelope[j + 1] - envelope[j]) * (f - j)
    const correction = clamp(Math.sqrt(target / Math.max(1e-16, local)), 0.33, 2)
    const mix = clamp(1 - Math.max(start - i, i - end, 0) / ramp)
    const gain = 1 + (correction - 1) * mix * mix * (3 - 2 * mix)
    l[i] *= gain
    r[i] *= gain
  }
  // Include the exact crossfade in each channel's mean. An asymmetric
  // attack or partial cycle must not turn into a persistent DC signal.
  for (const c of audio) {
    let sum = 0
    for (let i = end - jump; i < end; i++) {
      const x = clamp(1 - (end - i) / fade)
      sum += x > 0 ? c[i] + x * x * (3 - 2 * x) * (c[i - jump] - c[i]) : c[i]
    }
    const dc = sum / jump
    for (let i = Math.max(0, Math.floor(start - ramp)); i < Math.min(frames, end + ramp); i++) {
      const x = clamp(1 - Math.max(start - i, i - end, 0) / ramp)
      c[i] -= dc * x * x * (3 - 2 * x)
    }
  }
}
