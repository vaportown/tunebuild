// SPDX-License-Identifier: MIT
import { expression, protect } from './expression.mjs'
import { clamp, frames, rate } from './instrument-signal.mjs'

// The crossover compensation accounts for correlation between adjacent
// dynamics. A common source should stay at constant gain in a crossfade.
export function routes(plan) {
  const rows = new Map()
  for (const z of plan.zones) {
    const id = z.key + 128 * z.variant
    if (!rows.has(id)) rows.set(id, [])
    const row = rows.get(id)
    row.push(z)
  }
  return (key, velocity, repeat) => {
    // Recover exact MIDI velocities carried through a float host API.
    if (Math.abs(velocity - Math.round(velocity)) < 1e-5) velocity = Math.round(velocity)
    const pitch = plan.keys.reduce((a, b) => (Math.abs(b - key) < Math.abs(a - key) ? b : a))
    const row = rows.get(pitch + 128 * (repeat % plan.repeats))
    let left = row[0],
      right = row.at(-1)
    for (const z of row) {
      if (z.velocity <= velocity) left = z
      if (z.velocity >= velocity) {
        right = z
        break
      }
    }
    if (left === right) {
      return { pitch, left, right, lo: Math.min(2, velocity / left.velocity), hi: 0 }
    }
    const t = (velocity - left.velocity) / (right.velocity - left.velocity)
    const u = Math.log(velocity / left.velocity) / Math.log(right.velocity / left.velocity)
    const level = left.level * (right.level / left.level) ** u
    const f = plan.blend ? t : Number(t > 0.5)
    const amp = level / Math.sqrt(1 - 2 * f * (1 - f) * (1 - right.corr))
    return { pitch, left, right, lo: ((1 - f) * amp) / left.level, hi: (f * amp) / right.level }
  }
}
function validKey(key, id) {
  if (!Number.isInteger(key) || key < 0 || key > 127 || !Number.isInteger(id) || id < -1 || id > 0x7fffffff) {
    throw new RangeError('Choose a MIDI key and a valid note ID.')
  }
}
function checkPlan(plan) {
  const valid =
    plan &&
    typeof plan.blend === 'boolean' &&
    typeof plan.sustain === 'boolean' &&
    ['keys', 'kit'].includes(plan.kind) &&
    plan.format === 'Texel plan 1' &&
    Array.isArray(plan.zones) &&
    plan.zones.length > 0 &&
    plan.zones.length <= 156 &&
    Number.isInteger(plan.repeats) &&
    plan.repeats > 0 &&
    plan.repeats <= 6 &&
    Array.isArray(plan.keys) &&
    plan.keys.length >= 1 &&
    plan.keys.length <= 13 &&
    plan.keys.every((k) => Number.isInteger(k) && k >= 0 && k <= 127) &&
    plan.zones.every(
      (z) =>
        plan.keys.includes(z.key) &&
        Number.isInteger(z.velocity) &&
        z.velocity > 0 &&
        z.velocity <= 127 &&
        Number.isInteger(z.variant) &&
        z.variant >= 0 &&
        z.variant < plan.repeats &&
        Number.isFinite(z.corr) &&
        z.corr >= -0.45 &&
        z.corr <= 1 &&
        Number.isFinite(z.level) &&
        z.level > 0 &&
        z.level <= 1 &&
        Number.isInteger(z.loop?.end) &&
        z.loop.end <= frames - 128 &&
        Number.isInteger(z.loop.jump) &&
        z.loop.jump >= 128 &&
        Number.isInteger(z.loop.fade) &&
        z.loop.fade >= 1 &&
        z.loop.fade <= z.loop.jump &&
        z.loop.jump + z.loop.fade <= z.loop.end &&
        Array.isArray(z.audio) &&
        z.audio.length === 2 &&
        z.audio.every((c) => c instanceof Float32Array && c.length === frames)
    )
  if (!valid) throw new TypeError('Invalid prepared instrument.')
  for (const key of plan.keys)
    for (let variant = 0; variant < plan.repeats; variant++) {
      if (!plan.zones.some((z) => z.key === key && z.variant === variant))
        throw new TypeError('Incomplete prepared instrument.')
    }
}
const sample = (a, i, f) => a[i] + (a[i + 1] - a[i]) * f
const tau = 2 * Math.PI
// Band-limit *before* reading a transposed layer. A filter on the output
// cannot distinguish a folded partial from a played note. Interpolate a
// windowed-sinc table to follow continuous bends without quantizing pitch.
const scale = 512
const kernel = Float64Array.from({ length: 10 * scale + 2 }, (_, i) => {
  const x = (Math.PI * i) / scale
  return x ? (Math.sin(x) / x) * (0.42 + 0.5 * Math.cos(x / 10) + 0.08 * Math.cos(x / 5)) : 1
})
function readPair(v, f, speed) {
  const left = v.left.audio,
    right = v.right.audio
  if (speed <= 1) {
    const i = Math.floor(f)
    v.a = v.lo * sample(left[0], i, f - i) + v.hi * sample(right[0], i, f - i)
    v.b = v.lo * sample(left[1], i, f - i) + v.hi * sample(right[1], i, f - i)
    return
  }
  const radius = Math.min(64, 10 * speed),
    step = scale / speed
  const start = Math.max(0, Math.ceil(f - radius)),
    end = Math.min(frames - 1, Math.floor(f + radius))
  let l = 0,
    r = 0,
    total = 0
  for (let j = start; j <= end; j++) {
    const pos = Math.abs(j - f) * step,
      i = pos | 0
    const w = kernel[i] + (pos - i) * (kernel[i + 1] - kernel[i])
    l += w * (v.lo * left[0][j] + v.hi * right[0][j])
    r += w * (v.lo * left[1][j] + v.hi * right[1][j])
    total += w
  }
  v.a = l / total
  v.b = r / total
}
const voices = 12
// Keep the decoded data outside the note pool. Each note needs only two
// pointers into that pool and its own clock, expression, and release.
export function createInstrumentEngine(plan, sampleRate = 48000, controls = {}) {
  checkPlan(plan)
  if (!Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 384000)
    throw new RangeError('Invalid sample rate.')
  const { color = 0.5, motion = 0.5 } = controls
  if (![color, motion].every((t) => Number.isFinite(t) && t >= 0 && t <= 1))
    throw new RangeError('Invalid instrument control.')
  const select = routes(plan),
    count = new Uint32Array(128)
  const pool = Array.from({ length: voices }, () => ({ alive: false }))
  const tail = Array.from({ length: 2 }, () => new Float32Array(Math.ceil(sampleRate * 0.003)))
  const fall = Math.exp(-7 / (0.085 * sampleRate))
  const smooth = 1 - Math.exp(-250 / sampleRate)
  let pedal, globalBend, pressure, wheel, order, head, leftOver
  function reset() {
    pedal = false
    globalBend = pressure = wheel = order = head = leftOver = 0
    count.fill(0)
    for (const v of pool) v.alive = false
    for (const a of tail) a.fill(0)
  }
  reset()
  function release(v) {
    if (plan.kind !== 'kit') {
      v.up = true
      if (!pedal) v.releasing = true
    }
  }
  function off(key, id = -1) {
    validKey(key, id)
    for (const v of pool) if (v.alive && (id < 0 ? v.key === key : v.id === id)) release(v)
  }
  function on(key, velocity = 1, id = -1, repeat) {
    validKey(key, id)
    if (!(Number.isFinite(velocity) && velocity >= 0 && velocity <= 1))
      throw new RangeError('Use velocity from 0 to 1.')
    if (velocity === 0) return off(key, id)
    if (repeat !== undefined && (!Number.isSafeInteger(repeat) || repeat < 0))
      throw new RangeError('Choose a repeat.')
    const route = select(key, Math.max(1, velocity * 127), repeat ?? count[key]++)
    const priority = (v) => (v.releasing ? 0 : v.up ? 1 : 2)
    const slot =
      pool.find((x) => !x.alive) ??
      pool.reduce((a, b) =>
        priority(a) === priority(b) ? (a.order < b.order ? a : b) : priority(a) < priority(b) ? a : b
      )
    if (slot.alive) {
      for (let i = 0; i < tail[0].length; i++) {
        const k = (head + i) % tail[0].length,
          gain = (1 - i / tail[0].length) ** 2
        tail[0][k] += slot.l * gain
        tail[1][k] += slot.r * gain
      }
      leftOver = tail[0].length
    }
    Object.assign(slot, route, route.left.loop, {
      alive: true,
      releasing: false,
      up: false,
      key,
      id,
      order: order++,
      phase: 0,
      position: 0,
      gain: 1,
      bend: 0,
      slide: globalBend,
      touch: 0,
      force: pressure,
      l: 0,
      r: 0,
      lowL: 0,
      lowR: 0,
    })
  }
  function tick(v) {
    const f = v.position,
      i = Math.floor(f)
    if (i >= frames - 1 || v.gain < 0.0001) {
      v.alive = false
      return
    }
    v.slide += (globalBend + v.bend - v.slide) * smooth
    v.force += (Math.max(pressure, v.touch) - v.force) * smooth
    const vibrato = wheel * 0.45 + Math.max(0, motion - 0.5) * 0.3
    const amount = Math.sin(v.phase)
    v.phase += (tau * 5.3) / sampleRate
    const ratio = (rate / sampleRate) * 2 ** (clamp(v.key - v.pitch + v.slide + amount * vibrato, -48, 48) / 12)
    const tone = clamp(color + 0.35 * v.force)
    const cutoff = Math.min(sampleRate * 0.46, 22000 / Math.max(1, ratio)) * 2 ** Math.min(0, (tone - 0.5) * 8)
    const low = 1 - Math.exp((-tau * cutoff) / sampleRate)
    const high = Math.max(0, tone - 0.5) * 1.5
    const mix = tone < 0.5 ? 1 : 0
    readPair(v, f, ratio)
    let a = v.a,
      b = v.b
    if (plan.sustain && f >= v.end - v.fade) {
      const u = clamp((f - (v.end - v.fade)) / v.fade)
      const t = u * u * (3 - 2 * u)
      readPair(v, f - v.jump, ratio)
      a += t * (v.a - a)
      b += t * (v.b - b)
      if (f >= v.end) v.position -= v.jump
    }
    v.lowL += (a - v.lowL) * low
    v.lowR += (b - v.lowR) * low
    const gain = v.gain * (1 + 0.32 * v.force) * (1 - Math.max(0, 0.5 - motion) * (0.5 - 0.5 * amount))
    v.l = (a + (mix - high) * (v.lowL - a)) * gain
    v.r = (b + (mix - high) * (v.lowR - b)) * gain
    if (v.releasing) v.gain *= fall
    v.position += ratio
  }
  return {
    ...expression((kind, value, id) => {
      if (kind === 'pedal') {
        pedal = value
        if (!pedal) for (const v of pool) if (v.alive && v.up) release(v)
      } else if (kind === 'wheel') wheel = value
      else if (id < 0) {
        if (kind === 'bend') globalBend = value
        else pressure = value
      } else {
        for (const v of pool) if (v.alive && v.id === id) v[kind === 'bend' ? 'bend' : 'touch'] = value
      }
    }),
    on,
    off,
    reset,
    active() {
      return leftOver > 0 || pool.some((v) => v.alive)
    },
    process(left, right) {
      if (
        !(
          left instanceof Float32Array &&
          right instanceof Float32Array &&
          left.length === right.length &&
          (left.buffer !== right.buffer || Math.abs(left.byteOffset - right.byteOffset) >= left.byteLength)
        )
      ) {
        throw new RangeError('Use separate Float32Array channels of equal length.')
      }
      left.fill(0)
      right.fill(0)
      for (const v of pool)
        if (v.alive) {
          for (let i = 0; i < left.length; ++i) {
            tick(v)
            if (!v.alive) break
            left[i] += v.l
            right[i] += v.r
          }
        }
      for (let i = 0; leftOver > 0 && i < left.length; ++i) {
        left[i] += tail[0][head]
        right[i] += tail[1][head]
        tail[0][head] = tail[1][head] = 0
        head = (head + 1) % tail[0].length
        leftOver--
      }
      protect(left)
      protect(right)
    },
  }
}
