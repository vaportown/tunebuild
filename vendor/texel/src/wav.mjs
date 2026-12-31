// SPDX-License-Identifier: MIT
// Little-endian PCM and IEEE float WAV. Inspect lengths before allocating PCM.
const text = (bytes, start) => String.fromCharCode(...bytes.subarray(start, start + 4))
const fail = () => { throw new Error('Choose a mono or stereo PCM16, PCM24, PCM32 or float32 WAV.') }

export function readWav(bytes, {start = 0, seconds = 8} = {}) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 44 ||
    text(bytes, 0) !== 'RIFF' || text(bytes, 8) !== 'WAVE') fail()
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u16 = at => v.getUint16(at, true), u32 = at => v.getUint32(at, true)
  const end = 8 + u32(4)
  if (end > bytes.length) fail()
  let fmt = 0, data = 0, length
  for (let i = 12; i < end;) {
    if (i > end - 8) fail()
    const tag = text(bytes, i), size = u32(i + 4)
    i += 8
    if (i + size > end) fail()
    if (tag === 'fmt ') {
      if (fmt || size < 16) fail()
      fmt = i
    } else if (tag === 'data') {
      if (data) fail()
      data = i
      length = size
    }
    i += size + (size & 1)
  }
  if (!fmt || !data || !length) fail()
  const codec = u16(fmt), n = u16(fmt + 2), sampleRate = u32(fmt + 4)
  const stride = u16(fmt + 12), width = u16(fmt + 14) / 8
  if ((codec === 1 ? ![2, 3, 4].includes(width) : codec !== 3 || width !== 4) ||
    ![1, 2].includes(n) || sampleRate < 8000 || sampleRate > 192000 ||
    stride !== width * n || length % stride || u32(fmt + 8) !== stride * sampleRate) fail()
  const duration = length / stride / sampleRate
  if (!(Number.isFinite(start) && start >= 0 && start < duration &&
      Number.isFinite(seconds) && seconds >= .04 && seconds <= 8)) {
    throw new RangeError('Choose a start inside the WAV and a duration from 0.04 to 8 seconds.')
  }
  const offset = Math.round(start * sampleRate)
  const count = Math.min(length / stride - offset, Math.round(seconds * sampleRate))
  if (count < Math.round(.04 * sampleRate)) throw new Error('Select at least 40 ms of the WAV.')
  const channels = Array.from({length: n}, (_, ch) => {
    const samples = new Float32Array(count)
    for (let i = 0, pos = data + offset * stride + ch * width; i < count; i++, pos += stride) {
      samples[i] = codec === 3 ? v.getFloat32(pos, true) :
        width === 2 ? v.getInt16(pos, true) / 32768 :
        width === 3 ? (v.getInt8(pos + 2) * 65536 + u16(pos)) / 8388608 :
        v.getInt32(pos, true) / 2147483648
      if (!Number.isFinite(samples[i])) fail()
    }
    return samples
  })
  return {channels, sampleRate, duration}
}

export function encodeWav(channels, sampleRate = 48000) {
  if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 384000 ||
    !Array.isArray(channels) || channels.length !== 2 || !(channels[0] instanceof Float32Array) ||
    !(channels[1] instanceof Float32Array) || channels[0].length !== channels[1].length ||
    !channels[0].length || channels[0].length > sampleRate * 60) {
    throw new RangeError('Use equal stereo channels up to 60 seconds long.')
  }
  const n = channels[0].length
  const bytes = new Uint8Array(44 + 4 * n), v = new DataView(bytes.buffer)
  function write(pos, tag) {
    for (let i = 0; i < 4; i++) bytes[pos + i] = tag.charCodeAt(i)
  }
  write(0, 'RIFF')
  v.setUint32(4, bytes.length - 8, true)
  write(8, 'WAVE')
  write(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 2, true)
  v.setUint32(24, sampleRate, true)
  v.setUint32(28, 4 * sampleRate, true)
  v.setUint16(32, 4, true)
  v.setUint16(34, 16, true)
  write(36, 'data')
  v.setUint32(40, 4 * n, true)
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 2; j++) {
      const sample = channels[j][i]
      if (!Number.isFinite(sample)) throw new Error('Use finite audio samples.')
      v.setInt16(44 + 4 * i + 2 * j, Math.max(-32768, Math.min(32767, Math.round(sample * 32768))), true)
    }
  }
  return bytes
}
