// SPDX-License-Identifier: MIT

// Prepare low-pass octaves once. Changing pitch must not change the density
// or length of a grain, nor require a long interpolator in the audio callback.
const tau = 2 * Math.PI
const count = 48
const size = 16
const filter = Float64Array.from({ length: 2 * size + 1 }, (_, i) => {
  const x = i - size,
    a = (Math.PI * x) / size
  return (
    (x ? Math.sin(0.44 * Math.PI * x) / (Math.PI * x) : 0.44) *
    (0.42 + 0.5 * Math.cos(a) + 0.08 * Math.cos(2 * a))
  )
})
function downsample(c) {
  const out = new Float32Array(c.length >> 1)
  for (let i = 0; i < out.length; i++) {
    let n = 0
    for (let j = Math.max(0, size - 2 * i); j <= Math.min(size * 2, c.length - 1 - 2 * i + size); j++)
      n += filter[j] * c[2 * i + j - size]
    out[i] = n
  }
  return out
}
export function octaves(channels) {
  const pyramid = [channels]
  while (pyramid.length < 5) pyramid.push(pyramid.at(-1).map(downsample))
  return pyramid
}
const interp = (c, i, t) => c[i] + t * (c[i + 1] - c[i])
const limit = (x) => Math.max(0.0625, Math.min(16, x))
const band = (x) => Math.min(4, Math.max(0, Math.ceil(Math.log2(x) - 0.04)))
const buffer = () => new Float64Array(count)
export class Grains {
  constructor(rate, bank) {
    this.rate = rate
    this.bank = bank
    this.pos = buffer()
    this.step = buffer()
    this.age = buffer()
    this.inv = buffer()
    this.kind = buffer()
    this.left = buffer()
    this.right = buffer()
    this.room = [0.0517, 0.0731, 0.0913].map((t) => new Float32Array(Math.round(rate * t)))
    this.reset()
  }
  reset() {
    this.age.fill(2)
    this.wait = this.dry = this.lowL = this.lowR = this.events = this.full = 0
    this.dryBand = 0
    this.head = 0
    for (const line of this.room) line.fill(0)
  }
  trigger(rig, x, force, scale, far, spread, pitch) {
    let i = 0
    while (i < count && this.age[i] < 1) i++
    if (i === count) {
      this.full++
      return
    }
    const source = rig.rand() < x ? 1 : 0
    const duration = (0.035 + 0.67 * scale * scale) * (0.52 + 0.95 * rig.rand())
    const ratio = limit(pitch * 2 ** ((rig.rand() - 0.5) * spread * 1.5))
    const octave = band(ratio)
    const step = ratio / 2 ** octave
    const length = this.bank[source][octave][0].length
    const span = Math.max(1, Math.min(duration * this.rate, (length - 2) / step))
    const pan = 0.08 + 0.84 * rig.rand()
    const gain =
      (0.37 + 0.68 * rig.rand()) *
      (1 - 0.45 * far) *
      Math.min(1, 1.55 / Math.sqrt(0.7 + duration * (4 + 40 * force * force)))
    this.kind[i] = source * 5 + octave
    this.step[i] = step
    this.pos[i] = rig.rand() * Math.max(0, length - 2 - span * step)
    this.inv[i] = 1 / span
    this.age[i] = 0
    this.left[i] = gain * Math.sqrt(1 - pan)
    this.right[i] = gain * Math.sqrt(pan)
    this.events++
  }
  tick(rig, x, force, scale, far, blend, spread, pitch) {
    if (rig.held && --this.wait <= 0) {
      this.trigger(rig, x, force, scale, far, spread, pitch)
      this.wait = (this.rate * (0.25 - 0.75 * Math.log(1 - rig.rand()))) / (4 + 40 * force * force)
    }
    let l = 0,
      r = 0
    for (let j = 0; j < count; j++) {
      const a = this.age[j]
      if (a >= 1) continue
      const pos = this.pos[j],
        i = Math.floor(pos),
        t = pos - i
      const data = this.bank[Number(this.kind[j] >= 5)][this.kind[j] % 5]
      const window = 0.5 - 0.5 * Math.cos(tau * a)
      l += interp(data[0], i, t) * window * this.left[j]
      r += interp(data[1], i, t) * window * this.right[j]
      this.pos[j] += this.step[j]
      this.age[j] += this.inv[j]
    }
    const pole = 1 - Math.exp((-tau * (12000 * 2 ** (-4 * far))) / this.rate)
    this.lowL += pole * (l - this.lowL)
    this.lowR += pole * (r - this.lowR)
    // Pin the band of the direct path at note-on so a slow bend through a
    // mip boundary does not switch filters in the middle of a held note.
    if (!rig.sample) this.dryBand = band(limit(pitch))
    const k = this.dryBand
    const a = this.bank[0][k],
      b = this.bank[1][k]
    const p = this.dry,
      i = Math.floor(p),
      t = p - i
    const dry = rig.env * (1 - blend) * 1.7
    const overlap = Math.round((0.12 * this.rate) / 2 ** k),
      length = a[0].length - 1,
      loop = length - overlap
    let dl = interp(a[0], i, t) * (1 - x) + interp(b[0], i, t) * x
    let dr = interp(a[1], i, t) * (1 - x) + interp(b[1], i, t) * x
    if (p >= loop) {
      const q = i - loop,
        u = (p - loop) / overlap
      dl += u * (interp(a[0], q, t) * (1 - x) + interp(b[0], q, t) * x - dl)
      dr += u * (interp(a[1], q, t) * (1 - x) + interp(b[1], q, t) * x - dr)
    }
    // Diffuse the last few grains with three unequal delays. The reflection
    // preserves energy and the loop gain stays below one at every distance.
    const u = this.room[0],
      v = this.room[1],
      w = this.room[2]
    const j = this.head % u.length,
      k2 = this.head % v.length,
      h = this.head % w.length
    const sum = (2 / 3) * (u[j] + v[k2] + w[h]),
      ring = 0.58 + 0.13 * far
    const level = 0.29 + 0.55 * far
    this.l = dl * dry + (this.lowL * 2.6 + level * (u[j] + w[h])) * blend
    this.r = dr * dry + (this.lowR * 2.6 + level * (v[k2] + w[h])) * blend
    u[j] = this.lowL + ring * (u[j] - sum)
    v[k2] = this.lowR + ring * (v[k2] - sum)
    w[h] = (this.lowL + this.lowR) * 0.5 + ring * (w[h] - sum)
    this.head++
    this.dry += limit(pitch) / 2 ** k
    if (this.dry >= length) this.dry -= loop
  }
}
