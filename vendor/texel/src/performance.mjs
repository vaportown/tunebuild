// SPDX-License-Identifier: MIT
import { validateInstrument } from './instrument-file.mjs'
import { prepareInstrument } from './instrument-plan.mjs'
import { prepareMovement, validateMovement } from './movement.mjs'
import { crc32, defaults, parameters, unwrapState, wrapState } from './patch.mjs'
import { frames, peak } from './instrument-signal.mjs'

// TXP1 is a processor state, not a list of external files. The native player
// consumes only the bounded binary section. The builder reopens the original
// validated model and rebuilds the transient plan instead of trusting PCM.
const header = 256,
  limit = 22 * 1024 * 1024
const types = ['', 'keys', 'kit', 'body', 'phase', 'grains']
const magic = 0x31505854
function check(ok) {
  if (!ok) throw new TypeError('Invalid Texel performance preset.')
}
function levels(data, at, pair, scale) {
  for (let i = 0; i < pair[0].length; i++)
    for (let s = 0; s < 2; s++) {
      data.setInt16(at, Math.max(-32767, Math.min(32767, Math.round(pair[s][i] / scale))), true)
      at += 2
    }
  return at
}
export function performanceState(input, { onProgress, color, motion } = {}) {
  const moving = input?.format === 'TXM1'
  const file = moving ? validateMovement(input) : validateInstrument(input)
  const plan = moving ? prepareMovement(file, 48000) : prepareInstrument(file, { onProgress })
  return packPerformance(file, plan, { color, motion })
}
function macros(color, motion) {
  check([color, motion].every((value) => Number.isFinite(value) && value >= 0 && value <= 1))
  return { color, motion }
}
export function packPerformance(file, plan, { color = 0.5, motion = 0.5 } = {}) {
  const json = new TextEncoder().encode(JSON.stringify(file))
  const kind = types.indexOf(file.mode ?? file.kind)
  const { points = [], zones = [], controls = [0, 0, 0, 0], audio = [], state = new Uint8Array() } = plan
  const grainBytes = audio.flat().reduce((n, pair) => n + 4 * pair[0].length, 0)
  const n =
    header + json.length + state.length + 24 * points.length + grainBytes + zones.length * (24 + 4 * frames) + 4
  check(
    n <= limit &&
      kind >= 1 &&
      zones.length <= 78 &&
      parameters.length === 36 &&
      (!points.length || plan.sampleRate === 48000)
  )
  const bytes = new Uint8Array(n),
    v = new DataView(bytes.buffer)
  const root = plan.root ?? plan.keys[Math.floor((plan.keys.length - 1) / 2)]
  const flags = Number(!!plan.blend) + 2 * Number(!!plan.sustain)
  const head = [
    magic,
    n,
    kind,
    flags,
    plan.repeats ?? 0,
    zones.length,
    root,
    plan.seed ?? 1,
    json.length,
    state.length,
    points.length,
    0,
  ]
  head.forEach((x, i) => v.setUint32(4 * i, x, true))
  bytes.set(new TextEncoder().encode(file.name), 48)
  controls.forEach((x, i) => v.setFloat64(80 + i * 8, x, true))
  const params = {
    level: 0.7,
    tune: 0.5,
    time: 0.5,
    width: 0.5,
    noise: 0.5,
    mode: kind === 2 ? 0 : 0.5,
    ...defaults,
    ...macros(color, motion),
    loop: Number(kind > 2 || plan.sustain),
  }
  parameters.forEach((key, i) => v.setFloat32(112 + 4 * i, params[key], true))
  let at = header
  for (const z of zones) {
    bytes[at] = z.key
    bytes[at + 1] = z.velocity
    bytes[at + 2] = z.variant
    const scale = Math.fround(peak(z.audio) / 32767)
    check(scale > 0 && scale <= 1 / 32000)
    v.setFloat32(at + 4, z.level, true)
    v.setFloat32(at + 8, z.corr, true)
    v.setFloat32(at + 12, scale, true)
    v.setUint32(at + 16, z.loop.end, true)
    v.setUint16(at + 20, z.loop.jump, true)
    v.setUint16(at + 22, z.loop.fade, true)
    at = levels(v, at + 24, z.audio, scale)
  }
  for (const p of points)
    for (const x of p) {
      v.setFloat64(at, x, true)
      at += 8
    }
  for (const stack of audio) for (const a of stack) at = levels(v, at, a, 1 / 32767)
  bytes.set(state, at)
  at += state.length
  check(at + json.length === n - 4)
  bytes.set(json, at)
  v.setUint32(n - 4, crc32(bytes), true)
  return bytes
}
export function performancePreset(file, options) {
  return wrapState(performanceState(file, options))
}
// A host may prepend metadata. Only the chunk table locates the component.
export function isPerformancePreset(bytes) {
  const state = unwrapState(bytes, limit + 1024 * 1024)
  return (
    state.length >= 4 &&
    new DataView(state.buffer, state.byteOffset, state.byteLength).getUint32(0, true) === magic
  )
}
export function readPerformancePreset(bytes) {
  return readPerformanceProgram(bytes).program
}
export function readPerformanceProgram(bytes) {
  const state = unwrapState(bytes, limit + 1024 * 1024)
  check(state.length >= header + 4 && state.length <= limit)
  const v = new DataView(state.buffer, state.byteOffset, state.byteLength)
  const word = (i) => v.getUint32(i, true)
  check(word(0) === magic && word(4) === state.length && word(state.length - 4) === crc32(state))
  const n = word(32),
    kind = word(8)
  check(n > 0 && n <= 2 * 1024 * 1024 && n <= state.length - header - 4 && kind >= 1 && kind < types.length)
  const json = state.subarray(state.length - n - 4, state.length - 4)
  const raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json))
  const file = kind >= 3 ? validateMovement(raw) : validateInstrument(raw)
  check((file.mode ?? file.kind) === types[kind])
  const value = (key) => v.getFloat32(112 + 4 * parameters.indexOf(key), true)
  return { program: file, controls: macros(value('color'), value('motion')) }
}
