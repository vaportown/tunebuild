// SPDX-License-Identifier: MIT
import { createProcessor } from './engine.mjs'
import { expression, protect } from './expression.mjs'
import { Body, Angle } from './resonance.mjs'
import { Grains } from './grains.mjs'

const tau = 2 * Math.PI
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v))
const unit = (v) => Number.isFinite(v) && v >= 0 && v <= 1
function check(valid) {
  if (!valid) throw new RangeError('Choose a prepared movement and valid performance controls.')
}
function validNote(key, id) {
  check(Number.isInteger(key) && key >= 0 && key <= 127 && Number.isInteger(id) && id >= -1 && id <= 0x7fffffff)
}
function validate(plan, rate) {
  check(
    plan?.format === 'Texel motion 1' &&
      rate === plan.sampleRate &&
      Number.isInteger(rate) &&
      rate >= 8000 &&
      rate <= 192000 &&
      Number.isInteger(plan.root) &&
      plan.root >= 0 &&
      plan.root <= 127 &&
      Number.isInteger(plan.seed) &&
      plan.seed > 0 &&
      plan.seed <= 0xffffffff &&
      ['body', 'phase', 'grains'].includes(plan.mode) &&
      Array.isArray(plan.points) &&
      plan.points.length >= 2 &&
      plan.points.length <= 1024 &&
      Array.isArray(plan.controls) &&
      plan.controls.length === 4 &&
      Array.from(plan.controls).every(unit)
  )
  let last
  for (const p of plan.points) {
    check(
      Array.isArray(p) &&
        p.length === 3 &&
        Number.isFinite(p[0]) &&
        (last === undefined ? p[0] === 0 : p[0] > last) &&
        p[0] <= 12 &&
        unit(p[1]) &&
        unit(p[2])
    )
    last = p[0]
  }
  check(last >= 0.04)
  if (plan.mode === 'grains') {
    check(Array.isArray(plan.audio) && plan.audio.length === 2)
    for (const stack of plan.audio) {
      check(Array.isArray(stack) && stack.length === 5)
      let length = rate * 4
      for (const pair of stack) {
        check(Array.isArray(pair) && pair.length === 2)
        for (const c of pair) check(c instanceof Float32Array && c.length === length)
        length >>= 1
      }
    }
  } else validNote(plan.exciteKey, -1)
}

// Follow the path forwards and back. A sustained key needs no jump from the
// last point to the first. Clock each voice from its own sample-zero event.
export function pathPosition(points, elapsed, motion, out) {
  const length = points.at(-1)[0],
    phase = (elapsed * 2 ** (2 * motion - 1)) % (2 * length)
  const t = Math.min(phase, length * 2 - phase)
  let i = 0,
    j = points.length - 1
  while (j > i + 1) {
    const k = (i + j) >> 1
    if (t < points[k][0]) j = k
    else i = k
  }
  const a = points[i],
    b = points[j],
    f = (t - a[0]) / (b[0] - a[0])
  out[0] = a[1] + f * (b[1] - a[1])
  out[1] = a[2] + f * (b[2] - a[2])
}
class Voice {
  constructor(plan, control) {
    const rate = plan.sampleRate
    this.plan = plan
    this.control = control
    this.rate = rate
    this.alpha = 1 - Math.exp(-160 / rate)
    this.rise = 1 - Math.exp(-300 / rate)
    this.fall = 1 - Math.exp(-14 / rate)
    this.p = new Float64Array(6)
    this.target = new Float64Array(6)
    this.left = new Float32Array(128)
    this.right = new Float32Array(128)
    if (plan.mode === 'grains') this.cloud = new Grains(rate, plan.audio)
    else {
      this.source = createProcessor(plan.state, rate)
      if (plan.mode === 'body') this.body = new Body(rate)
      else this.angle = new Angle(rate)
    }
    this.alive = false
  }
  rand() {
    let t = this.seed
    t ^= t << 13
    t ^= t >>> 17
    t ^= t << 5
    this.seed = t >>> 0
    return this.seed / 4294967296
  }
  update() {
    const { target, control: c } = this
    if (c.manual) {
      target[0] = c.x
      target[1] = c.y
    } else pathPosition(this.plan.points, this.sample / this.rate, c.motion, target)
    target[1] = clamp(target[1] * (0.5 + 0.5 * this.velocity) + 0.45 * Math.max(c.pressure, this.pressure))
    target[2] = clamp(c.knobs[0] + c.color - 0.5)
    target[3] = c.knobs[1]
    target[4] = c.knobs[2]
    target[5] = clamp(c.knobs[3] + 0.5 * c.wheel)
    this.hz = 440 * 2 ** (clamp(this.key - 69 + this.bend + c.bend, -96, 64) / 12)
  }
  on(key, velocity, id, order) {
    this.order = order
    this.key = key
    this.id = id
    this.velocity = velocity
    this.sample = this.env = this.breath = this.bend = this.pressure = 0
    this.lowL = this.lowR = this.prevL = this.prevR = this.l = this.r = 0
    this.seed = this.plan.seed
    this.release = 0
    this.alive = this.held = true
    this.latched = false
    this.update()
    this.p.set(this.target)
    this.pitch = this.hz
    if (this.source) {
      this.source.reset()
      this.source.on(this.body ? this.plan.exciteKey : key, 0.43 + 0.56 * this.p[1])
      if (this.body) {
        this.body.reset()
        this.body.last = this.p[0]
      } else this.angle.reset()
    } else this.cloud.reset()
  }
  up() {
    if (!this.held) return
    this.held = this.latched = false
    if (this.angle) this.source.off(this.key)
    this.release = Math.round(this.rate * (this.angle ? 0.82 : 1.6))
  }
  render(l, r, start, n) {
    const { p, target, left, right, body, angle, cloud, rate, alpha, source } = this
    if (source) source.process(n === 128 ? left : left.subarray(0, n), n === 128 ? right : right.subarray(0, n))
    for (let i = 0; i < n; i++, this.sample++) {
      if (!(this.sample & 31)) this.update()
      for (let j = 0; j < 6; j++) p[j] += (target[j] - p[j]) * alpha
      const x = p[0],
        y = p[1],
        a = p[2],
        b = p[3],
        blend = p[4],
        mod = p[5]
      this.pitch += (this.hz - this.pitch) * alpha
      this.env += ((this.held ? 1 : 0) - this.env) * (this.held ? this.rise : this.fall)
      const input = 0.5 * (left[i] + right[i])
      let yl = 0,
        yr = 0
      if (body) {
        if (!(this.sample & 31)) body.tune(this.pitch, x, a, b, this.env * y, mod)
        body.tick(input * this.env, x, this.env * y, this.rand() * 2 - 1)
        yl = 2.05 * body.l * blend + 0.6 * left[i] * this.env * (1 - blend)
        yr = 2.05 * body.r * blend + 0.6 * right[i] * this.env * (1 - blend)
      } else if (angle) {
        this.breath += 0.004 * (Math.abs(input) - this.breath)
        // Limit the bandwidth at high keys before oversampling. Fold the
        // feedback at the internal rate, then low-pass before decimation.
        const f = Math.min(this.pitch, 0.4 * rate)
        const ratio = 0.5 + 6.5 * a
        const depth = clamp((rate / f - 2) / (6 * ratio))
        const z = angle.tick(
          f,
          ratio,
          (0.07 + 7.8 * x * x) * (0.46 + 0.54 * y) * depth,
          b * 5,
          input,
          mod * 1.32 * depth
        )
        const out = z * (0.084 + 0.34 * this.breath) * blend * this.env * (0.34 + 0.66 * y)
        yl = out + 0.75 * left[i] * (1 - blend)
        yr = out + 0.75 * right[i] * (1 - blend)
      } else {
        cloud.tick(this, x, y, a, b, blend, mod, this.pitch / this.control.rootHz)
        yl = cloud.l
        yr = cloud.r
      }
      this.lowL = yl - this.prevL + 0.998 * this.lowL
      this.lowR = yr - this.prevR + 0.998 * this.lowR
      this.prevL = yl
      this.prevR = yr
      const gain = 0.68 * this.velocity * (this.held ? 1 : Math.min(1, this.release / (0.04 * rate)))
      this.l = gain * Math.tanh(1.62 * this.lowL)
      this.r = gain * Math.tanh(1.62 * this.lowR)
      l[start + i] += this.l
      r[start + i] += this.r
      if (!this.held && !--this.release) {
        this.alive = false
        break
      }
    }
  }
}

export function createMovementEngine(plan, sampleRate = plan.sampleRate, { color = 0.5, motion = 0.5 } = {}) {
  validate(plan, sampleRate)
  check(unit(color) && unit(motion))
  const c = { color, motion, knobs: [...plan.controls], rootHz: 440 * 2 ** ((plan.root - 69) / 12) }
  const voices = Array.from({ length: 4 }, () => new Voice(plan, c))
  const n = Math.ceil(sampleRate * 0.003)
  const tail = [new Float32Array(n), new Float32Array(n)]
  let order, head, pending
  function reset() {
    c.bend = c.wheel = c.pressure = order = head = pending = 0
    c.pedal = c.manual = false
    for (const voice of voices) voice.alive = false
    for (const v of tail) v.fill(0)
  }
  reset()
  function off(key, id = -1) {
    validNote(key, id)
    for (const v of voices)
      if (v.alive && (id < 0 ? v.key === key : id === v.id)) {
        if (c.pedal) v.latched = true
        else v.up()
      }
  }
  function on(key, velocity = 1, id = -1) {
    validNote(key, id)
    check(unit(velocity))
    if (!velocity) return off(key, id)
    const priority = (v) => (!v.held ? 0 : v.latched ? 1 : 2)
    const voice =
      voices.find((v) => !v.alive) ??
      voices.reduce((a, b) =>
        priority(a) === priority(b) ? (a.order < b.order ? a : b) : priority(a) < priority(b) ? a : b
      )
    if (voice.alive) {
      for (let i = 0; i < n; i++) {
        const gain = (1 - i / n) ** 2
        tail[0][(head + i) % n] += voice.l * gain
        tail[1][(head + i) % n] += voice.r * gain
      }
      pending = n
    }
    voice.on(key, velocity, id, order++)
  }
  return {
    on,
    off,
    reset,
    move(x, y) {
      check(unit(x) && unit(y))
      c.manual = true
      c.x = x
      c.y = y
    },
    follow() {
      c.manual = false
    },
    set(i, value) {
      check(Number.isInteger(i) && i >= 0 && i < 4 && unit(value))
      c.knobs[i] = value
    },
    active() {
      return pending > 0 || voices.some((v) => v.alive)
    },
    ...expression((type, value, id) => {
      if (type === 'pedal') {
        c.pedal = value
        if (!value) for (const v of voices) if (v.alive && v.latched) v.up()
      } else if (type === 'wheel' || id < 0) c[type] = value
      else for (const v of voices) if (v.alive && v.id === id) v[type] = value
    }),
    process(l, r) {
      check(
        l instanceof Float32Array &&
          r instanceof Float32Array &&
          l.length === r.length &&
          (l.buffer !== r.buffer || Math.abs(l.byteOffset - r.byteOffset) >= l.byteLength)
      )
      l.fill(0)
      r.fill(0)
      for (let at = 0; at < l.length; at += 128) {
        const frames = Math.min(l.length - at, 128)
        for (const v of voices) if (v.alive) v.render(l, r, at, frames)
      }
      for (let i = 0; pending && i < l.length; i++) {
        l[i] += tail[0][head]
        r[i] += tail[1][head]
        tail[0][head] = tail[1][head] = 0
        head = (head + 1) % n
        pending--
      }
      protect(l)
      protect(r)
    },
  }
}
