// SPDX-License-Identifier: MIT
import { unbase64 } from './detail.mjs'
import { decodePatch, encodePatch, extendPatch, maxPatchBytes, vstPreset } from './patch.mjs'
import { render } from './engine.mjs'
import { fit } from './fit.mjs'
import { validateInstrument, readAudio } from './instrument-file.mjs'
import { createInstrumentEngine, routes } from './instrument-engine.mjs'
import {
  clamp,
  frames,
  holdLevel,
  loopRegion,
  normalize,
  pair,
  peak,
  rate,
  rms,
  seconds,
  spectralBlend,
  transpose,
} from './instrument-signal.mjs'

function sorted(values) {
  return [...new Set(values)].sort((a, b) => a - b)
}
function span(keys, key) {
  let below = keys[0],
    above = keys[keys.length - 1]
  for (const k of keys) {
    if (k <= key) below = k
    if (k >= key) {
      above = k
      break
    }
  }
  if (below === above) return [[below, 1]]
  const weight = (key - below) / (above - below)
  return [
    [below, 1 - weight],
    [above, weight],
  ]
}

function renderSource(t, key, variant) {
  const ratio = 2 ** ((key - t.key) / 12)
  if (!t.patch) return normalize(transpose(t.pcm, ratio), 1)
  // Repeats change the noise realization. Keep the measured pitch, attack,
  // and every user edit when there is only one performance for a key.
  const p = t.extra && variant ? { ...t.patch, seed: (t.patch.seed ^ 0x9e3779b9) >>> 0 || 1 } : t.patch
  const audio = normalize(render(p, { key, seconds, sampleRate: 48000 }), t.level)
  if (t.pcm) {
    const attack = transpose(t.pcm, ratio)
    const end = Math.min(frames, Math.round(t.pcm[0].length / ratio))
    for (let i = 0; i < end; ++i) {
      const mix = 0.5 - 0.5 * Math.cos(Math.PI * clamp((end - i) / 192))
      for (let c = 0; c < 2; c++) audio[c][i] += mix * (attack[c][i] - audio[c][i])
    }
  }
  return normalize(audio, 1)
}

function compile(sourceKeys, takes, key, bank, variant) {
  const data = new Map(),
    weights = span(sourceKeys, key)
  const velocities = sorted(takes.filter((t) => t.key === weights[0][0]).map((t) => t.velocity))
  if (bank.blend && velocities.length === 2 && velocities[1] - velocities[0] > 1) {
    velocities.splice(1, 0, Math.round((velocities[0] + velocities[1]) / 2))
  }
  for (const [pitch, amount] of weights) {
    const sources = takes.filter((t) => t.key === pitch)
    for (const strength of sorted(sources.map((t) => t.velocity))) {
      const group = sources.filter((t) => t.velocity === strength)
      const take = group[variant % group.length]
      const audio = renderSource({ ...take, extra: group.length === 1 }, key, variant)
      data.set(pitch + ':' + strength, { audio, amount, take })
    }
  }
  const strengths = sorted([...data.values()].map((s) => s.take.velocity))
  return velocities.map((velocity) => {
    const signals = [],
      fractions = []
    let logLevel = 0
    for (const [v, w] of span(strengths, velocity))
      for (const [pitch] of weights) {
        const { audio, amount, take } = data.get(pitch + ':' + v)
        signals.push(audio)
        fractions.push(w * amount)
        const low = strengths[0],
          high = strengths.at(-1)
        const u = strengths.length === 2 ? Math.log(velocity / low) / Math.log(high / low) : 0
        const loudness = strengths.length === 2 ? (v === high ? u : 1 - u) : w
        logLevel += Math.log(take.level) * amount * loudness
      }
    const loudest = fractions.indexOf(Math.max(...fractions))
    // Never change a cached endpoint while compiling another dynamic.
    const audio =
      bank.blend && signals.length > 1
        ? spectralBlend(signals, fractions)
        : signals[loudest].map((c) => c.slice())
    // Overlap-add spreads a transient into the adjacent windows. Restore
    // zero crossings at the boundaries even if every input ended at zero.
    for (const c of audio) {
      for (let i = 1; i < 24; i++) c[i] *= i / 24
      for (let i = 1; i < 240; i++) c[frames - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / 240)
      c[0] = c[frames - 1] = 0
    }
    const level = Math.exp(logLevel)
    normalize(audio, level)
    const anchor = signals.length === 1 && weights[0][0] === key ? data.get(key + ':' + velocity).take : null
    const state = anchor?.state && !variant ? anchor.state : ''
    return { key, velocity, variant, level, audio, state }
  })
}

// The FFT and model fitting run outside the audio callback. This plan is
// transient and can be transferred to a worker or an AudioWorklet.
export function prepareInstrument(input, options = {}) {
  const bank = validateInstrument(input)
  const takes = bank.takes
    .filter((t) => t.technique === bank.technique)
    .map((t) => ({
      ...t,
      patch: t.state ? decodePatch(unbase64(t.state, maxPatchBytes)) : null,
      pcm: t.clip < 0 ? null : readAudio(bank, t),
    }))
  const sourceKeys = sorted(takes.map((t) => t.key))
  const keys =
    bank.kind === 'kit'
      ? sourceKeys
      : Array.from({ length: sourceKeys.at(-1) - sourceKeys[0] + 1 }, (_, i) => sourceKeys[0] + i)
  const repeats = bank.alternate
    ? Math.max(
        2,
        ...takes.map((t) => takes.filter((other) => t.key === other.key && t.velocity === other.velocity).length)
      )
    : 1
  const zones = []
  let peakLevel = 0
  for (let variant = 0; variant < repeats; ++variant) {
    for (const key of keys) {
      const row = compile(sourceKeys, takes, key, bank, variant)
      const loop = loopRegion(row, key, bank.sustain)
      for (const item of row) {
        item.loop = loop
        if (bank.sustain) {
          holdLevel(item.audio, loop, key)
          item.level = rms(item.audio)
        }
        item.low =
          zones.length && zones.at(-1).key === key && zones.at(-1).variant === variant ? zones.at(-1).high + 1 : 1
        const next = row[row.indexOf(item) + 1]
        item.high = next ? Math.floor((item.velocity + next.velocity) / 2) : 127
        const boost = next ? 1 : Math.min(2, 127 / item.velocity)
        peakLevel = Math.max(peakLevel, peak(item.audio) * boost)
        zones.push(item)
      }
      options.onProgress?.(key, variant)
    }
  }
  if (!(peakLevel > 0 && Number.isFinite(peakLevel))) throw new Error('These notes could not be calibrated.')
  const gain = Math.min(0.38 / peakLevel, 0.085 / Math.max(...zones.map((t) => t.level)))
  for (const zone of zones) {
    for (const c of zone.audio) for (let i = 0; i < frames; i++) c[i] *= gain
    zone.level *= gain
  }
  let a
  for (const z of zones) {
    let corr = 1
    if (a && a.key === z.key && a.variant === z.variant) {
      let sum = 0
      for (let s = 0; s < 2; s++) {
        const x = z.audio[s],
          y = a.audio[s]
        for (let i = 0; i < frames; ++i) sum += x[i] * y[i]
      }
      corr = clamp(sum / (frames * 2 * a.level * z.level), -0.45, 1)
    }
    z.corr = corr
    a = z
  }
  return {
    sustain: bank.sustain,
    format: 'Texel plan 1',
    name: bank.name,
    kind: bank.kind,
    method: bank.method,
    blend: bank.blend,
    keys,
    zones,
    repeats,
  }
}

function selection(plan, { key, velocity = 112, repeat = 0 }) {
  if (
    !Number.isInteger(key) ||
    key < 0 ||
    key > 127 ||
    !Number.isInteger(velocity) ||
    velocity < 1 ||
    velocity > 127 ||
    !Number.isSafeInteger(repeat) ||
    repeat < 0
  )
    throw new RangeError('Choose a MIDI key, velocity, and repeat.')
  return routes(plan)(key, velocity, repeat)
}

export function instrumentNote(plan, note, controls) {
  selection(plan, note)
  const audio = pair()
  const player = createInstrumentEngine(plan, rate, controls)
  player.on(note.key, note.velocity / 127, -1, note.repeat ?? 0)
  player.process(...audio)
  return audio
}

/** Render a gated performance. In this API velocity is normalized, as it is
 * in render() and the live player. instrumentNote uses MIDI velocity instead. */
export function renderInstrument(file, options = {}) {
  const plan = file?.format === 'TXI1' ? prepareInstrument(file) : file
  const {
    sampleRate = 48000,
    key = plan.keys[Math.floor((plan.keys.length - 1) / 2)],
    velocity = 1,
    repeat = 0,
    seconds: duration = seconds,
    gate = duration,
  } = options
  const engine = createInstrumentEngine(plan, sampleRate, options)
  const n = Math.round(sampleRate * duration),
    cut = Math.round(sampleRate * gate)
  if (
    !Number.isFinite(duration) ||
    !Number.isFinite(gate) ||
    duration > 30 ||
    gate <= 0 ||
    gate > duration ||
    !cut
  ) {
    throw new RangeError('Choose up to 30 seconds and a gate inside the render.')
  }
  const l = new Float32Array(n),
    r = new Float32Array(n)
  engine.on(key, velocity, -1, repeat)
  engine.process(l.subarray(0, cut), r.subarray(0, cut))
  engine.off(key)
  if (cut < n) engine.process(l.subarray(cut), r.subarray(cut))
  if (engine.active()) {
    const fade = Math.min(n, Math.round(0.006 * sampleRate))
    for (const c of [l, r]) for (let i = 0; i < fade; i++) c[n - 1 - i] *= i / fade
  }
  return [l, r]
}

// A single VST3 program represents the selected key and velocity. Recording
// layers stay explicit. Never export a hidden approximation of a sample.
export function instrumentPreset(plan, note) {
  if (plan.method !== 'fit')
    throw new Error('Save a WAV to keep recorded sound, or select the fitted instrument.')
  const { left, right } = selection(plan, note)
  const zone = left === right && left.key === note.key ? left : null
  return vstPreset(patchFor(plan, note.key, zone ?? { audio: instrumentNote(plan, note) }))
}

function patchFor(plan, key, zone) {
  const mode = plan.kind === 'kit' ? 'hit' : 'note'
  const p = zone.state
    ? decodePatch(unbase64(zone.state, maxPatchBytes))
    : fit(zone.audio, 48000, { mode, name: plan.name, root: key, quality: 'detailed' })
  return { ...extendPatch(p, { mode, loop: Number(plan.sustain), taper: 0.8, release: 0.42 }), name: plan.name }
}

// One VST3 state per pitch and velocity interval. Keep the original fits for
// the recorded keys, and calibrate the interpolated layers at their own
// playing velocity. Use one trim for the entire rack to preserve dynamics.
export function instrumentRack(plan, { repeat = 0, onProgress } = {}) {
  if (plan.method !== 'fit') throw new Error('Choose the fitted instrument for a VST3 rack.')
  if (!Number.isSafeInteger(repeat) || repeat < 0) throw new RangeError('Choose a repeat.')
  const notes = plan.zones.filter((z) => z.variant === repeat % plan.repeats)
  const zones = []
  let trim = 1
  for (const z of notes) {
    const { key, velocity, low, high } = z
    const row = notes.filter((s) => s.key === key),
      a = row[0],
      b = row.at(-1)
    const exponent =
      a === b ? 1 : clamp(Math.log(b.level / a.level) / Math.log(b.velocity / a.velocity), 0.05, 3.5)
    const patch = { ...patchFor(plan, key, z), sensitivity: 0.5 * Math.sqrt(exponent) }
    const state = encodePatch(patch)
    const sound = (v) => render(patch, { seconds, key, velocity: v / 127, sampleRate: 48000 })
    const gain = z.level / rms(sound(velocity))
    const top = peak(sound(high))
    if (!(gain > 0 && top > 0 && Number.isFinite(top * gain))) throw new Error('Choose an audible instrument.')
    trim = Math.min(trim, 0.245 / (top * gain), 1.95 / gain)
    zones.push({ key, velocity, low, high, state, gain })
    onProgress?.(zones.length, notes.length)
  }
  for (const z of zones) z.gain *= trim
  return { name: plan.name, kind: plan.kind, keys: [...plan.keys], zones, trim }
}
