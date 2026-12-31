// SPDX-License-Identifier: MIT
import {wasm} from './wasm.mjs'
import {encodePatch, patchBytes} from './patch.mjs'

let compiled
// AudioWorkletGlobalScope does not expose atob in every browser.
function module() {
  if (!compiled) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
    const data = new Uint8Array(Math.floor(wasm.replace(/=+$/, '').length * 3 / 4))
    let at = 0, bits = 0, value = 0
    for (const c of wasm) {
      if (c === '=') break
      value = (value << 6) | alphabet.indexOf(c)
      bits += 6
      if (bits >= 8) {
        bits -= 8
        data[at++] = value >>> bits
      }
    }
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
  check(Number.isFinite(sampleRate) && sampleRate >= 8000 && sampleRate <= 384000,
    'Use a sample rate between 8000 and 384000 Hz.')
  const first = encodePatch(patch)
  const api = new WebAssembly.Instance(module()).exports
  const buffer = api.memory.buffer
  const state = new Uint8Array(buffer, api.patch(), patchBytes)
  const l = new Float32Array(buffer, api.left(), 1024), r = new Float32Array(buffer, api.right(), 1024)
  function load(bytes) {
    state.set(bytes)
    check(api.load(), 'Invalid Texel state.')
  }
  api.reset(sampleRate)
  load(first)
  return {
    setPatch(p) { load(encodePatch(p)) },
    reset() { api.reset(sampleRate) },
    set(index, value) {
      check(Number.isInteger(index) && index >= 0 && index <= 7 && Number.isFinite(value) &&
        value >= 0 && value <= 1, 'Use a parameter from 0 to 7 and a value from 0 to 1.')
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
  check(Number.isFinite(seconds) && seconds > 0 && seconds <= 60 &&
    Number.isFinite(gate) && gate >= 0 && gate <= seconds, 'Choose up to 60 seconds and a gate inside the render.')
  const engine = createEngine(patch, sampleRate)
  engine.on(key, velocity)
  const n = Math.round(seconds * sampleRate), trigger = Math.round(gate * sampleRate)
  check(n > 0, 'Render at least one sample.')
  const l = new Float32Array(n), r = new Float32Array(n)
  if (trigger) engine.process(l.subarray(0, trigger), r.subarray(0, trigger))
  if (trigger < n) {
    if (!trigger) engine.reset()
    else engine.off(key)
    engine.process(l.subarray(trigger), r.subarray(trigger))
  }
  return [l, r]
}
