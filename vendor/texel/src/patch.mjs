// SPDX-License-Identifier: MIT
// TXL1 is also the component state inside a VST3 preset or an Ableton Set.
export const classId = '544558454C314A7D996C8D734EC251A3'
export const knobs = Object.freeze(['level', 'tune', 'color', 'motion', 'time', 'width', 'noise'])
export const modes = Object.freeze(['hit', 'note', 'texture'])
export const patchBytes = 12480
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

// Return a fresh, canonical, Float32-precision patch. A file can supply data only.
export function validatePatch(patch) {
  object(patch, ['version', 'name', 'root', 'duration', 'seed', 'mode', ...knobs, 'model'], 'patch')
  const {version, name, seed, mode, model} = patch
  check(version === 1, 'version')
  check(typeof name === 'string' && /^[ -~]{1,31}$/.test(name) && name.trim().length, 'name')
  check(Number.isInteger(seed) && seed > 0 && seed <= 0xffffffff, 'seed')
  check(modes.includes(mode), 'mode')
  const root = number(patch.root, 0, 127, 'root')
  const duration = number(patch.duration, Math.fround(0.04), 8, 'duration')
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
  return out
}

function crc32(bytes) {
  let crc = -1
  for (let i = 0; i < patchBytes - 4; i++) {
    crc ^= bytes[i]
    for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1))
  }
  return ~crc >>> 0
}

const view = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
const ascii = (bytes, pos, size) => String.fromCharCode(...bytes.subarray(pos, pos + size))
function write(bytes, pos, s) {
  for (let i = 0; i < s.length; i++) bytes[pos + i] = s.charCodeAt(i)
}

export function encodePatch(input) {
  const p = validatePatch(input)
  const bytes = new Uint8Array(patchBytes), data = view(bytes)
  write(bytes, 0, 'TXL1')
  data.setUint32(4, patchBytes, true)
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
  data.setUint32(offset, crc32(bytes), true)
  return bytes
}

export function decodePatch(bytes) {
  check(bytes instanceof Uint8Array && bytes.length === patchBytes, 'state size')
  const data = view(bytes)
  check(ascii(bytes, 0, 4) === 'TXL1' && data.getUint32(4, true) === patchBytes, 'state header')
  check(data.getUint32(patchBytes - 4, true) === crc32(bytes), 'state checksum')
  const block = ascii(bytes, 8, 32)
  check(/^[ -~]{1,31}\0+$/.test(block), 'name')
  const p = {version: 1, name: block.slice(0, block.indexOf('\0')),
    root: data.getFloat32(40, true), duration: data.getFloat32(44, true), seed: data.getUint32(48, true),
    model: {correlation: data.getFloat32(52, true)}}
  let offset = 56
  const get = () => { const n = data.getFloat32(offset, true); offset += 4; return n }
  for (const key of knobs) p[key] = get()
  p.mode = modes[2 * get()]
  for (const [key, [length]] of Object.entries(fields)) p.model[key] = Array.from({length}, get)
  return validatePatch(p)
}

export function vstPreset(patch) {
  const bytes = new Uint8Array(48 + patchBytes + 28), data = view(bytes)
  const table = 48 + patchBytes
  write(bytes, 0, 'VST3')
  data.setUint32(4, 1, true)
  write(bytes, 8, classId)
  data.setBigUint64(40, BigInt(table), true)
  bytes.set(encodePatch(patch), 48)
  write(bytes, table, 'List')
  data.setUint32(table + 4, 1, true)
  write(bytes, table + 8, 'Comp')
  data.setBigUint64(table + 12, 48n, true)
  data.setBigUint64(table + 20, BigInt(patchBytes), true)
  return bytes
}

export function readPreset(bytes) {
  check(bytes instanceof Uint8Array && bytes.length >= 76 && bytes.length <= 1048576, 'preset size')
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
  return decodePatch(component)
}
