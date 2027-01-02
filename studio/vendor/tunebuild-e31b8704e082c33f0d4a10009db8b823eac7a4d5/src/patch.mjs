// SPDX-License-Identifier: MIT
import {base64, detailBytes, maxDetail} from './detail.mjs'

// Both formats are also component states inside a VST3 preset or Live Set.
export const classId = '544558454C314A7D996C8D734EC251A3'
export const knobs = Object.freeze(['level', 'tune', 'color', 'motion', 'time', 'width', 'noise'])
export const modes = Object.freeze(['hit', 'note', 'texture'])
// The order is also the published automation order. Append after Mode.
export const defaults = Object.freeze({
  attack: 0, decay: .35, sustain: 1, release: .5, cutoff: 1, resonance: 0, drive: 0,
  rate: .55, vibrato: 0, tremolo: 0, autopan: 0, sweep: 0, glide: 0, neural: 0,
  chorus: 0, delay: .5, feedback: .35, echo: 0, size: .45, damping: .55, space: 0,
  sensitivity: .5, touch: 0, keyTime: 0, keyPan: 0, loop: 1, taper: 0, drift: 0,
})
const advanced = Object.keys(defaults)
export const parameters = Object.freeze([...knobs, 'mode', ...advanced])
export const patchBytes = 12480, extendedBytes = patchBytes + 4 * advanced.length
export const maxPatchBytes = extendedBytes + maxDetail
export const maxFrames = 60 * 384000, maxRender = 150

export function selectionLimit(quality) {
  if (quality === 'compact') return 8
  if (quality === 'detailed') return 30
  throw new TypeError('Choose compact or detailed quality.')
}

const fields = {frequency: [48, -256, 256], phase: [48, -256, 256],
  weights: [56 * 49, -64, 64], envelope: [257, 0, 1]}

function check(ok, label) {
  if (!ok) throw new TypeError('Invalid Texel ' + label + '.')
}

function number(x, min, max, name) {
  check(Number.isFinite(x) && x >= min && x <= max, name)
  return Math.fround(x)
}

function object(value, keys, name) {
  check(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k)), name)
}

export function checkNameAndSeed(name,seed) {
  check(typeof name === 'string' && /^[ -~]{1,31}$/.test(name) && name.trim().length, 'name')
  check(Number.isInteger(seed) && seed > 0 && seed <= 0xffffffff, 'seed')
}

// Return a fresh, canonical, Float32-precision patch. A file can supply data only.
function normalize(patch) {
  object(patch, ['version', 'name', 'root', 'duration', 'seed', 'mode', ...knobs, 'model',
    ...(patch?.version === 2 ? ['detail', ...advanced] : [])], 'patch')
  const {version, name, seed, mode, model} = patch
  check(version === 1 || version === 2, 'version')
  checkNameAndSeed(name,seed)
  check(modes.includes(mode), 'mode')
  const root = number(patch.root, 0, 127, 'root')
  const duration = number(patch.duration, Math.fround(0.04), version === 2 && patch.detail !== null ? 30 : 8, 'duration')
  const out = {version, name, root, duration, seed, mode}
  for (const key of knobs) out[key] = number(patch[key], 0, 1, key)
  object(model, ['correlation', ...Object.keys(fields)], 'model')
  out.model = {correlation: number(model.correlation, -1, 1, 'correlation')}
  for (const [key, [length, lo, hi]] of Object.entries(fields)) {
    const input = model[key]
    check(Array.isArray(input) && input.length === length, key)
    const values = []
    for (let i = 0; i < length; i++) values.push(number(input[i], lo, hi, key))
    out.model[key] = values
  }
  if (version === 2) {
    for (const key of advanced) out[key] = number(patch[key], 0, 1, key)
    check(patch.loop === 0 || patch.loop === 1, 'loop')
    out.detail = patch.detail
    if (out.detail !== null) return {patch: out, extra: detailBytes(out.detail)}
  }
  return {patch: out}
}

export function validatePatch(patch) {
  return normalize(patch).patch
}

// Add performance controls without fitting a new model or changing the sound.
export function extendPatch(patch, controls = {}) {
  const input = validatePatch(patch)
  check(controls && typeof controls === 'object' && !Array.isArray(controls) &&
    Object.keys(controls).every(key => parameters.includes(key)), 'controls')
  return validatePatch({...defaults, detail: null, ...input, version: 2, ...controls})
}

// Keep the underlying neural projection and the original eight controls.
export function compactPatch(patch) {
  const out = validatePatch(patch)
  // TXL1 caps the source at eight seconds, with up to 4x stretch.
  if (out.duration > 8) {
    const time = out.time + .25 * Math.log2(out.duration / 8)
    if (time > 1) throw new RangeError('Reduce Time to fit within 32 seconds in a compact patch.')
    out.time = Math.fround(time)
    out.duration = 8
  }
  out.version = 1
  delete out.detail
  for (const key of advanced) delete out[key]
  return out
}

const crcTable = Uint32Array.from({length: 256}, (_, c) => {
  for (let j = 0; j < 8; j++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  return c
})
export function crc32(bytes) {
  let crc = -1
  for (let i = 0; i < bytes.length-4; ++i) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8)
  return ~crc >>> 0
}

const view = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
const ascii = (bytes, pos, size) => String.fromCharCode(...bytes.subarray(pos, pos + size))
function write(bytes, pos, s) {
  for (let i = 0; i < s.length; i++) bytes[pos + i] = s.charCodeAt(i)
}

export function encodePatch(input) {
  const {patch: p, extra} = normalize(input)
  const bytes = new Uint8Array(p.version === 1 ? patchBytes : extendedBytes + (extra?.length ?? 0)), data = view(bytes)
  write(bytes, 0, 'TXL' + p.version)
  data.setUint32(4, bytes.length, true)
  write(bytes, 8, p.name)
  data.setFloat32(40, p.root, true)
  data.setFloat32(44, p.duration, true)
  data.setUint32(48, p.seed, true)
  data.setFloat32(52, p.model.correlation, true)
  let offset = 56
  const put = value => { data.setFloat32(offset, value, true); offset += 4 }
  for (const key of knobs) put(p[key])
  put(modes.indexOf(p.mode) * 0.5)
  for (const key of Object.keys(fields)) for (const n of p.model[key]) put(n)
  if (p.version === 2) for (const key of advanced) put(p[key])
  if (extra) bytes.set(extra, offset)
  data.setUint32(bytes.length - 4, crc32(bytes), true)
  return bytes
}

export function decodePatch(bytes) {
  check(bytes instanceof Uint8Array && bytes.length >= patchBytes && bytes.length <= maxPatchBytes, 'state size')
  const data = view(bytes)
  const version = bytes.length === patchBytes ? 1 : 2
  check(version === 1 || bytes.length >= extendedBytes, 'state size')
  check(ascii(bytes, 0, 4) === 'TXL' + version && data.getUint32(4, true) === bytes.length, 'state header')
  check(data.getUint32(bytes.length - 4, true) === crc32(bytes), 'state checksum')
  const block = ascii(bytes, 8, 32)
  check(/^[ -~]{1,31}\0+$/.test(block), 'name')
  const p = {version, name: block.slice(0, block.indexOf('\0')),
    root: data.getFloat32(40, true), duration: data.getFloat32(44, true), seed: data.getUint32(48, true),
    model: {correlation: data.getFloat32(52, true)}}
  let offset = 56
  const get = () => { const n = data.getFloat32(offset, true); offset += 4; return n }
  for (const key of knobs) p[key] = get()
  p.mode = modes[2 * get()]
  for (const [key, [length]] of Object.entries(fields)) p.model[key] = Array.from({length}, get)
  if (version === 2) {
    for (const key of advanced) p[key] = get()
    p.detail = bytes.length === extendedBytes ? null : base64(bytes.subarray(offset, -4))
  }
  return validatePatch(p)
}

export function vstPreset(patch) {
  return wrapState(encodePatch(patch))
}

export function wrapState(state) {
  const table = 48 + state.length
  const bytes = new Uint8Array(table + 28), data = view(bytes)
  write(bytes, 0, 'VST3')
  data.setUint32(4, 1, true)
  write(bytes, 8, classId)
  data.setBigUint64(40, BigInt(table), true)
  bytes.set(state, 48)
  write(bytes, table, 'List')
  data.setUint32(table + 4, 1, true)
  write(bytes, table + 8, 'Comp')
  data.setBigUint64(table + 12, 48n, true)
  data.setBigUint64(table + 20, BigInt(state.length), true)
  return bytes
}

export function readPreset(bytes) {
  return decodePatch(unwrapState(bytes,1048576))
}

export function unwrapState(bytes,limit) {
  check(bytes instanceof Uint8Array && bytes.length >= 76 && bytes.length <= limit, 'preset size')
  const data = view(bytes)
  check(ascii(bytes, 0, 4) === 'VST3' && data.getUint32(4, true) === 1 &&
    ascii(bytes, 8, 32).toUpperCase() === classId, 'preset header')
  const table = Number(data.getBigUint64(40, true))
  check(table >= 48 && table + 8 <= bytes.length && ascii(bytes, table, 4) === 'List', 'preset table')
  const count = data.getUint32(table + 4, true)
  check(count > 0 && count <= 128 && table + 8 + count * 20 === bytes.length, 'preset entries')
  let component
  for (let i = 0; i < count; i++) {
    const at = table + 8 + 20 * i
    const start = Number(data.getBigUint64(at + 4, true)), size = Number(data.getBigUint64(at + 12, true))
    check(start >= 48 && start + size <= table, 'preset chunk')
    if (ascii(bytes, at, 4) === 'Comp') {
      check(!component, 'duplicate state')
      component = bytes.subarray(start, start + size)
    }
  }
  check(component,'missing state')
  return component
}
