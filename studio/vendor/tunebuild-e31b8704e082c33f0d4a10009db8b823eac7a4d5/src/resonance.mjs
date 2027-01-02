// SPDX-License-Identifier: MIT
const tau = 2 * Math.PI
const unit = (x) => Math.max(0, Math.min(1, x))
const buffers = (n, m) => Array.from({ length: n }, () => new Float64Array(m))
const woods = [1, 1.54, 2.04, 2.78, 3.13, 4.23, 5.38, 6.81, 8.7, 10.02, 12, 15.2]
const steels = [1, 1.009, 1.483, 2.011, 2.337, 2.351, 3.267, 4.18, 5.696, 6.724, 9.01, 12.152]
const shell = [1, 1.29, 1.766, 2.48, 3.19, 3.942, 4.866, 5.837, 7.699, 8.68, 11.82, 14.137]
// Each pair rotates with its own decay. The bridge rotates the pair in
// the other dimension, transferring energy without adding energy.
export class Body {
  constructor(rate) {
    this.rate = rate
    ;[this.x, this.y, this.c, this.s, this.w] = buffers(5, 24)
    this.reset()
  }
  reset() {
    this.x.fill(0)
    this.y.fill(0)
    this.hp = 0
    this.clack = 0
    this.scuff = 0
    this.prev = 0
    this.last = 0.5
    this.travel = 0
    this.drag = 0
  }
  tune(f, point, hardness, ring, touch, bridge) {
    const { rate, c, s, w } = this
    const q = (tau * (0.15 + 9.6 * bridge * bridge)) / rate
    this.link = Math.sin(q)
    this.own = Math.cos(q)
    for (let j = 0; j < 24; j++) {
      const k = j % 12,
        other = j >= 12
      const pitch = other ? (141 + 38 * hardness) * shell[k] : f * (woods[k] + hardness * (steels[k] - woods[k]))
      const decay =
        ((other ? 0.76 : 1) * (0.065 + ring * ring * (0.62 + 4.4 * hardness))) /
        (1 + 0.07 * k + 0.008 * k * k + 0.35 * touch)
      const r = Math.exp(-6.907755 / (decay * rate)),
        t = tau * Math.min(0.45, pitch / rate)
      c[j] = r * Math.cos(t)
      s[j] = r * Math.sin(t)
      const excited = Math.sin(Math.PI * (k + 1) * (0.062 + 0.75 * point))
      w[j] =
        (((other ? 0.14 : 1) * excited * (0.45 + hardness * k * 0.1)) / (1 + 0.16 * k)) *
        unit((0.45 - pitch / rate) * 40)
    }
  }
  tick(signal, point, touch, white) {
    const { x, y, c, s, w } = this
    // Contact follows travel. A stationary pointer gives the body time to ring.
    const travel = Math.abs(point - this.last) * this.rate
    this.last = point
    this.drag += Math.min(1, 48 / this.rate) * (unit(travel * 0.32) - this.drag)
    this.scuff += 0.15 * (white - this.scuff)
    this.travel += (this.drag * 900 * (0.1 + 0.8 * point)) / this.rate
    if (this.travel >= 1) {
      this.travel -= 1
      this.clack = (0.2 + 0.8 * white) * this.drag
    }
    this.clack *= 0.91
    const d = signal - this.prev + 0.96 * this.hp
    this.hp = d
    this.prev = signal
    const push = 0.018 * d + touch * (0.0065 * this.scuff * this.drag + 0.013 * this.clack)
    let l = 0,
      r = 0
    for (let j = 0; j < 12; j++) {
      const b = j + 12
      const u = c[j] * x[j] - s[j] * y[j] + w[j] * push
      const v = s[j] * x[j] + c[j] * y[j]
      const g = c[b] * x[b] - s[b] * y[b] + w[b] * push
      const h = s[b] * x[b] + c[b] * y[b]
      x[j] = u * this.own - g * this.link
      y[j] = v * this.own - h * this.link
      x[b] = g * this.own + u * this.link
      y[b] = h * this.own + v * this.link
      const pan = j % 2 ? 0.25 : -0.25
      l += x[j] * (1 - pan) + x[b] * (0.68 + pan)
      r += x[j] * (1 + pan) + x[b] * (0.68 - pan)
    }
    this.l = l * 0.42
    this.r = r * 0.42
  }
}
// Low-pass the phase-modulated oscillator at its internal rate before
// decimation. The FIR spans 24 output samples, with 12 samples delay.
export class Angle {
  constructor(rate, factor = 4) {
    this.rate = rate
    this.factor = factor
    this.head = 0
    this.ph = 0
    this.op = 0
    this.last = 0
    this.fb = 0
    const n = 24 * factor + 1
    this.taps = new Float64Array(n)
    this.memory = new Float64Array(n)
    let sum = 0
    const fc = 0.442 / factor
    for (let i = 0; i < n; i++) {
      const t = i - (n - 1) / 2
      const a = (tau * i) / (n - 1)
      const w = 0.42 - 0.5 * Math.cos(a) + 0.08 * Math.cos(2 * a)
      sum += this.taps[i] = (t ? Math.sin(tau * fc * t) / (Math.PI * t) : 2 * fc) * w
    }
    for (let i = 0; i < n; i++) this.taps[i] /= sum
  }
  reset() {
    this.head = this.ph = this.op = this.last = this.fb = 0
    this.memory.fill(0)
  }
  tick(f, ratio, index, bend, drive, feedback = 0) {
    const { memory, taps, factor } = this
    const step = (tau * f) / (this.rate * factor)
    let z = 0
    for (let k = 1; k <= factor; k++) {
      this.ph += step
      this.op += step * ratio
      if (this.ph >= tau) this.ph -= tau
      if (this.op >= tau) this.op -= tau
      const signal = this.last + ((drive - this.last) * k) / factor
      const mod = Math.sin(this.op + bend * signal + feedback * this.fb)
      this.fb = 0.5 * (this.fb + mod)
      z = Math.sin(this.ph + index * mod + 1.85 * signal)
      if (++this.head === memory.length) this.head = 0
      memory[this.head] = z
    }
    this.last = drive
    if (factor === 1) return z
    let y = 0,
      h = this.head
    for (let j = 0; j < memory.length; j++) {
      y += memory[h] * taps[j]
      if (--h < 0) h = memory.length - 1
    }
    return y
  }
}
