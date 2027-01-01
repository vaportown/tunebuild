// SPDX-License-Identifier: MIT
// Each curve independently spends its points where its sound changes.
// Each free tone can steer several harmonics. Count both toward the
// playback limit, even if the carrier itself is silent.
export const tones = 48, partialLimit = 192
export const edges = Object.freeze([20, 50, 90, 145, 210, 290, 390, 520, 680, 880, 1130, 1450,
  1850, 2350, 2950, 3700, 4600, 5700, 7000, 8550, 10350, 12450, 14850, 17500, 20000])
export const bands = edges.length - 1
// A long stereo contour can borrow unused track bytes. Keep the total
// state bound independent of the maximum size of any one curve.
export const envelopeLimit = 2048, gainLimit = 8192, trackLimit = 1024
export const toneStride = 11, harmonicStride = 8, noiseStride = 5
// Share the space for 256 points per track. A changing sound can spend
// the bytes that stationary or unused layers leave available.
export const trackBytes = 256 * (toneStride * tones + noiseStride * bands)
export const maxDetail = 2 * (3 + tones + bands) + 10 * envelopeLimit + 4 * bands + trackBytes

function check(ok) {
  if (!ok) throw new TypeError('Invalid Texel detail.')
}

// AudioWorkletGlobalScope need not have atob or btoa.
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const digits = new Int16Array(128).fill(-1)
for (let i = 0; i < 64; i++) digits[alphabet.charCodeAt(i)] = i

export function base64(bytes) {
  if (Uint8Array.prototype.toBase64) return Uint8Array.prototype.toBase64.call(bytes)
  let text = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const x = (bytes[i] << 16) | (bytes[i+1] << 8) | bytes[i+2]
    text += alphabet[x >>> 18] + alphabet[(x >>> 12) & 63] +
      (i+1 < bytes.length ? alphabet[(x >>> 6) & 63] : '=') +
      (i+2 < bytes.length ? alphabet[x & 63] : '=')
  }
  return text
}

export function unbase64(text, limit) {
  check(typeof text === 'string' && text.length && !(text.length % 4) && text.length <= 4 * Math.ceil(limit / 3))
  const pad = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0
  const n = text.length / 4 * 3 - pad
  check(n <= limit)
  const out = new Uint8Array(n)
  let bits = 0, value = 0, at = 0
  for (let i = 0; i < text.length - pad; i++) {
    const digit = digits[text.charCodeAt(i)]
    check(digit >= 0)
    value = (value << 6) | digit
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out[at++] = value >>> bits
    }
  }
  check((value & ((1 << bits) - 1)) === 0)
  return out
}

export function detailBytes(text) {
  const bytes = unbase64(text, maxDetail)
  const view = new DataView(bytes.buffer)
  check(bytes.length >= 2)
  const count = view.getUint16(0,true)
  check(count <= partialLimit)
  let at = 2, free = 0
  const sources = new Set()
  function curve(stride, limit, required, index) {
    check(at + 2 <= bytes.length)
    let n = view.getUint16(at, true)
    at += 2
    // Free tones use counts from 0 to 1024. A harmonic uses six bits
    // for its order and ten for count minus one. A byte names an earlier
    // free tone. This excludes cycles, absent carriers, and chains.
    if (stride === toneStride && n >= 2048) {
      check(at < bytes.length && sources.has(bytes[at++]))
      stride = harmonicStride
      n = (n & 1023)+1
    } else if (stride === toneStride && n) {
      check(++free <= tones)
      sources.add(index)
    }
    if (!n && !required) return
    check(n >= 2 && n <= limit && at + stride * n <= bytes.length)
    let last = -1
    for (let i = 0; i < n; i++, at += stride) {
      const time = view.getUint16(at, true)
      check(i === 0 ? time === 0 : time > last)
      last = time
    }
    check(last === 65535)
  }
  curve(6, gainLimit, true)
  for (let i = 0; i < count; ++i) curve(toneStride, trackLimit, false, i)
  for (let i = 0; i < bands; ++i) curve(noiseStride, trackLimit, false)
  curve(4, envelopeLimit, false)
  check(at + 4 * bands === bytes.length)
  for (let i = 0; i < bands; ++i, at += 4) {
    const lo = view.getUint16(at, true), hi = view.getUint16(at + 2, true)
    check(lo >= 16 && hi <= 20000 && hi >= lo + 8)
  }
  return bytes
}

export function packDetail(envelope, partials, noise, ranges = [], transients = [], orders = [], carriers = []) {
  const count = curves => curves.reduce((sum, track) => sum + (track?.length ?? 0), 0)
  const tracks = partials.reduce((sum,track,i) =>
    sum + (orders[i] ? 1+track.length*harmonicStride : (track?.length ?? 0)*toneStride), count(noise)*noiseStride)
  check(2 * (3 + partials.length + bands) + 6 * envelope.length + 4 * (transients.length + bands) + tracks <= maxDetail)
  const bytes = new Uint8Array(maxDetail)
  const view = new DataView(bytes.buffer)
  let at = 0
  function word(x) {
    check(Number.isFinite(x) && x >= 0 && x <= 65535)
    view.setUint16(at, Math.round(x), true)
    at += 2
  }
  function amplitude(x) {
    check(x >= 0 && x <= 1)
    bytes[at++] = Math.round(255 * Math.sqrt(x))
  }
  // Use 24 bits for frequency (1/512 Hz) and 12 each for both
  // amplitudes, the oscillator phase and the interchannel offset.
  function triple(x) {
    bytes[at++] = x
    bytes[at++] = x >>> 8
    bytes[at++] = x >>> 16
  }
  function gain(x) {
    check(x >= 0 && x <= 1)
    return Math.round(4095 * Math.sqrt(x))
  }
  function phase(x) {
    check(Number.isFinite(x))
    return Math.round(x * 4096) & 4095
  }
  check(partials.length <= partialLimit && noise.length <= bands && envelope.length <= gainLimit)
  word(partials.length)
  word(envelope.length)
  for (const [t, l, r = l] of envelope) {
    word(t * 65535)
    word(l * 65535)
    word(r * 65535)
  }
  for (let i = 0; i < partials.length; ++i) {
    const track = partials[i] ?? []
    check(track.length <= trackLimit)
    const order = orders[i] ?? 0
    check(!order || (Number.isInteger(order) && order >= 2 && order <= 63 && track.length >= 2))
    word(order ? order*1024 + track.length-1 : track.length)
    if (order) {
      const carrier = carriers[i] ?? 0
      check(Number.isInteger(carrier) && carrier >= 0 && carrier < i)
      bytes[at++] = carrier
    }
    for (const [t, hz, left, right, angle, offset] of track) {
      word(t * 65535)
      if (!order) {
        check(hz >= 16 && hz <= 16 + 0xffffff/512)
        triple(Math.round((hz-16)*512))
      }
      triple(gain(left) | (gain(right)<<12))
      triple(phase(angle) | (phase(offset)<<12))
    }
  }
  for (let i = 0; i < bands; ++i) {
    const track = noise[i] ?? []
    check(track.length <= trackLimit)
    word(track.length)
    for (const [t, left, right, correlation] of track) {
      word(t * 65535)
      amplitude(left)
      amplitude(right)
      check(correlation >= -1 && correlation <= 1)
      bytes[at++] = Math.round(128 + (correlation < 0 ? 128 : 127) * correlation)
    }
  }
  check(transients.length <= envelopeLimit)
  word(transients.length)
  for (const [t, gain] of transients) {
    word(t * 65535)
    word(gain * 8192)
  }
  for (let i = 0; i < bands; ++i) {
    const [lo, hi] = ranges[i] ?? [edges[i], edges[i+1]]
    word(lo)
    word(hi)
  }
  const text = base64(bytes.subarray(0, at))
  detailBytes(text)
  return text
}

// Decode the validated point streams for editing. Read the quantized
// values back before training so reopening a design preserves its sound.
export function unpackDetail(text) {
  const bytes = detailBytes(text)
  let at = 0
  const byte = () => bytes[at++]
  const word = () => byte() | (byte()<<8)
  const triple = () => word() | (byte()<<16)
  const curve = (fn, length = word()) => Array.from({length}, () => {
    const t = word()/65535
    return [t, ...fn(t)]
  })
  const count = word()
  const envelope = curve(() => [word()/65535, word()/65535])
  const partials = [], orders = [], carriers = []
  for (let i = 0; i < count; ++i) {
    const header = word()
    const order = header >= 2048 ? header >>> 10 : 0
    orders.push(order)
    const carrier = order ? byte() : 0
    carriers.push(carrier)
    let j = 0
    // Supply the compact projection with the carrier's pitch on the
    // overtone's own gain grid. The detailed player shares its clock.
    function frequency(t) {
      if (!order) return 16 + triple()/512
      const base = partials[carrier]
      while (j+2 < base.length && base[j+1][0] < t) ++j
      const a = base[j], b = base[j+1]
      return order * (a[1] + (b[1]-a[1])*(t-a[0])/(b[0]-a[0]))
    }
    partials.push(curve(t => {
      const hz = frequency(t), gains = triple(), angles = triple()
      return [hz, ((gains & 4095)/4095)**2, ((gains >>> 12)/4095)**2,
        (angles & 4095)/4096, (angles >>> 12)/4096]
    }, order ? (header & 1023)+1 : header))
  }
  const noise = Array.from({length:bands}, () => curve(() => {
    const a = byte(), b = byte(), c = byte()-128
    return [(a/255)**2, (b/255)**2, c/(c < 0 ? 128 : 127)]
  }))
  const transients = curve(() => [word()/8192])
  const ranges = Array.from({length:bands}, () => [word(),word()])
  while (noise.length) {
    const i = noise.length-1
    if (noise[i].length || ranges[i][0] !== edges[i] || ranges[i][1] !== edges[i+1]) break
    noise.pop()
    ranges.pop()
  }
  return {envelope, partials, orders, carriers, noise, ranges, transients}
}
