// SPDX-License-Identifier: MIT
import {expression} from './expression.mjs'
import {unbase64} from './detail.mjs'
import {wasm} from './wasm.mjs'
import {encodePatch, maxFrames, maxPatchBytes, maxRender, parameters} from './patch.mjs'

let compiled
// AudioWorkletGlobalScope does not expose atob in every browser.
function module() {
  if (!compiled) {
    const data = unbase64(wasm, wasm.length)
    compiled = new WebAssembly.Module(data)
  }
  return compiled
}

function check(ok, message) {
  if (!ok) throw new RangeError(message)
}

function note(key, id) {
  check(Number.isInteger(key) && key >= 0 && key <= 127, 'Choose a MIDI key from 0 to 127.')
  check(Number.isInteger(id) && id >= -1 && id <= 0x7fffffff, 'Invalid note ID.')
}

export function createEngine(patch, sampleRate = 48000) {
  const engine = createProcessor(encodePatch(patch), sampleRate)
  const load = engine.setPatch
  engine.setPatch = p => load(encodePatch(p))
  return engine
}

// The worklet receives the native binary form and never parses JSON or
// base64 on a patch change. The C++ decoder validates it before use.
export function createProcessor(first, sampleRate) {
  check(Number.isFinite(sampleRate) && sampleRate >= 8000 && sampleRate <= 384000,
    'Use a sample rate between 8000 and 384000 Hz.')
  const api = new WebAssembly.Instance(module()).exports
  const buffer = api.memory.buffer
  const state = new Uint8Array(buffer, api.patch(), maxPatchBytes)
  const l = new Float32Array(buffer, api.left(), 1024), r = new Float32Array(buffer, api.right(), 1024)
  function load(bytes) {
    check(bytes instanceof Uint8Array && bytes.length <= state.length, 'Invalid Texel state.')
    state.set(bytes)
    check(api.load(bytes.length), 'Invalid Texel state.')
  }
  api.reset(sampleRate)
  load(first)
  return {
    ...expression((type, ...args) => api[type](...args)),
    setPatch: load,
    reset() { api.reset(sampleRate) },
    set(index, value) {
      check(Number.isInteger(index) && index >= 0 && index < parameters.length && Number.isFinite(value) &&
        value >= 0 && value <= 1, 'Use a parameter from 0 to ' + (parameters.length-1) + ' and a value from 0 to 1.')
      api.param(index, value)
    },
    active() { return Boolean(api.active()) },
    on(key, velocity = 1, id = -1) {
      note(key, id)
      check(Number.isFinite(velocity) && velocity >= 0 && velocity <= 1, 'Use velocity from 0 to 1.')
      if (velocity) api.on(key, velocity, id)
      else api.off(key, id)
    },
    off(key, id = -1) {
      note(key, id)
      api.off(key, id)
    },
    process(left, right) {
      check(left instanceof Float32Array && right instanceof Float32Array && left.length === right.length &&
        (left.buffer !== right.buffer || Math.abs(left.byteOffset - right.byteOffset) >= left.byteLength),
      'Use separate Float32Array channels of equal length.')
      for (let at = 0; at < left.length; at += 1024) {
        const n = Math.min(left.length - at, 1024)
        api.process(n)
        if (n === 1024) {
          left.set(l, at)
          right.set(r, at)
        } else {
          for (let i = 0; i < n; i++) { left[at + i] = l[i]; right[at + i] = r[i] }
        }
      }
    },
  }
}

export function render(patch, {sampleRate = 48000, seconds = patch.duration, key = Math.round(patch.root),
  velocity = 1, gate = seconds} = {}) {
  const limit = patch.version === 2 ? maxRender : 60
  check(Number.isFinite(seconds) && seconds > 0 && seconds <= limit &&
    Number.isFinite(gate) && gate >= 0 && gate <= seconds, 'Choose up to ' + limit + ' seconds and a gate inside the render.')
  const engine = createEngine(patch, sampleRate)
  engine.on(key, velocity)
  const n = Math.round(seconds * sampleRate), trigger = Math.round(gate * sampleRate)
  check(n > 0 && n <= maxFrames, 'Render from 1 to 23,040,000 frames.')
  const l = new Float32Array(n), r = new Float32Array(n)
  if (trigger) engine.process(l.subarray(0, trigger), r.subarray(0, trigger))
  if (trigger < n) {
    if (!trigger) engine.reset()
    else engine.off(key)
    engine.process(l.subarray(trigger), r.subarray(trigger))
  }
  return [l, r]
}

/** Play one key and retain the tail. A wet delay can be silent for
 * nearly a second, so only the processor can tell us when to stop. */
export function bounce(patch, {sampleRate = 48000, key = Math.round(patch.root), velocity = 1, gate} = {}) {
  const engine = createEngine(patch,sampleRate)
  const limit = Math.min(maxFrames,Math.floor(maxRender*sampleRate))
  // Match the per-key clock in Dsp.h. A transposed one-pass note can
  // reach its first audible point after the untransposed key would end.
  const octave = patch.mode === 'texture' ? 0 : (key - patch.root) * (patch.keyTime ?? 0) / 12
  const size = Math.max(-2,Math.min(2,4*patch.time-2-octave))
  const duration = patch.duration*2**size
  if (gate === undefined) gate = duration
  const trigger = Math.round(gate*sampleRate)
  const body = patch.mode === 'hit' ? Math.round(duration*sampleRate) : trigger
  check(Number.isFinite(gate) && trigger > 0 && trigger <= limit && body <= limit,
    'Choose a gate within 150 seconds and 23,040,000 frames.')
  engine.on(key,velocity)
  const blocks = []
  let total = 0, last = body
  function append(n) {
    const l = new Float32Array(n), r = new Float32Array(n)
    engine.process(l,r)
    blocks.push([l,r])
    if (total) {
      for (let i = n-1; i >= 0; --i) {
        if (Math.abs(l[i]) > 1e-6 || Math.abs(r[i]) > 1e-6) {
          last = total+i+1
          break
        }
      }
    }
    total += n
  }
  append(body)
  engine.off(key)
  while (engine.active() && total < limit) append(Math.min(8192,limit-total))
  const length = last === body ? body : Math.min(total,last+Math.round(.005*sampleRate))
  const out = length === body ? blocks[0] : [new Float32Array(length),new Float32Array(length)]
  if (length > body) {
    let at = 0
    for (const block of blocks) {
      if (at >= length) break
      out[0].set(block[0].subarray(0,length-at),at)
      out[1].set(block[1].subarray(0,length-at),at)
      at += block[0].length
    }
  }
  // At the memory or duration limit a long feedback path may remain
  // audible. Ease it out instead of cutting a waveform at full level.
  if (engine.active() && length === limit) {
    const fade = Math.round(sampleRate*.01)
    for (const x of out) for (let j = 0; j < fade; ++j) {
      const t = j/fade
      x[length-1-j] *= t*t*(3-2*t)
    }
  }
  return out
}
