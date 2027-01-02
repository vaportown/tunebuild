// SPDX-License-Identifier: MIT
import {maxFrames, maxRender, selectionLimit} from './patch.mjs'

// Little-endian PCM and IEEE float WAV. Inspect lengths before allocating PCM.
const text = (bytes, start) => String.fromCharCode(...bytes.subarray(start, start + 4))
const fail = () => { throw new Error('Choose a mono or stereo PCM16, PCM24, PCM32 or float32 WAV.') }

// Keep the source in its original representation while choosing an
// excerpt. A long take does not need a second, fully decoded copy.
export function wavSource(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 44 ||
    text(bytes, 0) !== 'RIFF' || text(bytes, 8) !== 'WAVE') fail()
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u16 = at => v.getUint16(at, true), u32 = at => v.getUint32(at, true)
  const end = 8 + u32(4)
  if (end > bytes.length) fail()
  let fmt = 0, fmtSize = 0, data = 0, length
  for (let i = 12; i < end;) {
    if (i > end - 8) fail()
    const tag = text(bytes, i), size = u32(i + 4)
    i += 8
    if (i + size > end) fail()
    if (tag === 'fmt ') {
      if (fmt || size < 16) fail()
      fmt = i
      fmtSize = size
    } else if (tag === 'data') {
      if (data) fail()
      data = i
      length = size
    }
    i += size + (size & 1)
  }
  if (!fmt || !data || !length) fail()
  let codec = u16(fmt)
  const n = u16(fmt + 2), sampleRate = u32(fmt + 4)
  const stride = u16(fmt + 12), width = u16(fmt + 14) / 8
  if (codec === 0xfffe) {
    // WAVEFORMATEXTENSIBLE. PCM is left-aligned even when a DAW puts
    // 24 significant bits in a 32-bit container. Check the full GUID.
    if (fmtSize < 40 || u16(fmt+16) < 22 || u16(fmt+16)+18 > fmtSize) fail()
    const valid = u16(fmt+18), mask = u32(fmt+20)
    codec = u32(fmt+24)
    if (u32(fmt+28) !== 0x00100000 || u32(fmt+32) !== 0xaa000080 || u32(fmt+36) !== 0x719b3800 ||
        valid > width*8 || (codec === 3 && valid && valid !== 32)) fail()
    let count = 0
    for (let bits = mask; bits; bits &= bits-1) ++count
    if (mask && count !== n) fail()
  }
  if ((codec === 1 ? ![2, 3, 4].includes(width) : codec !== 3 || width !== 4) ||
    ![1, 2].includes(n) || sampleRate < 8000 || sampleRate > 192000 ||
    stride !== width * n || length % stride || u32(fmt + 8) !== stride * sampleRate) fail()
  const frames = length / stride
  const duration = frames / sampleRate
  function sample(frame, ch) {
    const pos = data + frame * stride + ch * width
    const x = codec === 3 ? v.getFloat32(pos, true) :
      width === 2 ? v.getInt16(pos, true) / 32768 :
      width === 3 ? (v.getInt8(pos + 2) * 65536 + u16(pos)) / 8388608 :
      v.getInt32(pos, true) / 2147483648
    if (!Number.isFinite(x)) fail()
    return x
  }
  return {frames, sampleRate, duration, sample, count:n}
}

export function readWav(bytes, {quality = 'compact', start = 0, seconds = selectionLimit(quality)} = {}) {
  const limit = selectionLimit(quality)
  const {frames, sampleRate, duration, sample, count:n} = wavSource(bytes)
  if (!(Number.isFinite(start) && start >= 0 && start < duration &&
      Number.isFinite(seconds) && seconds >= .04 && seconds <= limit)) {
    throw new RangeError('Choose a start inside the WAV and a duration from 0.04 to ' + limit + ' seconds.')
  }
  const offset = Math.round(start * sampleRate)
  const count = Math.min(frames - offset, Math.round(seconds * sampleRate))
  if (count < Math.round(.04 * sampleRate)) throw new Error('Select at least 40 ms of the WAV.')
  const channels = Array.from({length: n}, (_, ch) => {
    const samples = new Float32Array(count)
    for (let i = 0; i < count; ++i) samples[i] = sample(offset + i, ch)
    return samples
  })
  return {channels, sampleRate, duration}
}

export function encodeWav(channels, sampleRate = 48000, {format = 'pcm16'} = {}) {
  if (!['pcm16','pcm24','float32'].includes(format)) {
    throw new TypeError('Choose pcm16, pcm24, or float32 for WAV export.')
  }
  if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 384000 ||
    !Array.isArray(channels) || channels.length !== 2 || !(channels[0] instanceof Float32Array) ||
    !(channels[1] instanceof Float32Array) || channels[0].length !== channels[1].length ||
    !channels[0].length || channels[0].length > Math.min(sampleRate * maxRender, maxFrames)) {
    throw new RangeError('Use equal stereo channels up to 150 seconds and 23,040,000 frames long.')
  }
  const n = channels[0].length
  const floating = format === 'float32'
  const header = floating ? 58 : 44
  const width = floating ? 4 : format === 'pcm24' ? 3 : 2
  const stride = 2*width
  const bytes = new Uint8Array(header+stride*n), v = new DataView(bytes.buffer)
  function write(pos, tag) {
    for (let i = 0; i < 4; i++) bytes[pos + i] = tag.charCodeAt(i)
  }
  write(0, 'RIFF')
  v.setUint32(4, bytes.length - 8, true)
  write(8, 'WAVE')
  write(12, 'fmt ')
  v.setUint32(16, floating ? 18 : 16, true)
  v.setUint16(20, floating ? 3 : 1, true)
  v.setUint16(22, 2, true)
  v.setUint32(24, sampleRate, true)
  v.setUint32(28, stride*sampleRate, true)
  v.setUint16(32, stride, true)
  v.setUint16(34, 8*width, true)
  if (floating) {
    write(38,'fact')
    v.setUint32(42,4,true)
    v.setUint32(46,n,true)
  }
  write(header-8, 'data')
  v.setUint32(header-4, stride*n, true)
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 2; j++) {
      const sample = channels[j][i]
      if (!Number.isFinite(sample)) throw new Error('Use finite audio samples.')
      const offset = header+stride*i+width*j
      if (floating) v.setFloat32(offset,sample,true)
      else if (width === 3) {
        const value = Math.max(-8388608,Math.min(8388607,Math.round(sample*8388608)))
        v.setUint16(offset,value,true)
        bytes[offset+2] = value >> 16
      } else v.setInt16(offset, Math.max(-32768, Math.min(32767, Math.round(sample * 32768))), true)
    }
  }
  return bytes
}
