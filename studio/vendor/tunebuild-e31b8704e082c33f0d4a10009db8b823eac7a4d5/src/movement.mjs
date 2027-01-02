// SPDX-License-Identifier: MIT
import { base64, unbase64 } from './detail.mjs'
import { checkNameAndSeed, encodePatch, decodePatch, extendPatch, maxPatchBytes, vstPreset } from './patch.mjs'
import { render } from './engine.mjs'
import { presets } from './presets.mjs'
import { fit } from './fit.mjs'
import { octaves } from './grains.mjs'
import { createMovementEngine } from './movement-engine.mjs'

const modes = ['body', 'phase', 'grains']
const settings = [
  ['Tension bridge', [30], [0.63, 0.68, 0.9, 0.54]],
  ['Reed current', [2], [3 / 13, 0.37, 0.73, 0.32]],
  ['Frost and embers', [26, 25], [0.5, 0.28, 0.92, 0.52]],
]
const fields = ['format', 'name', 'mode', 'seed', 'root', 'controls', 'points', 'sources']
const unit = (x) => Number.isFinite(x) && x >= 0 && x <= 1
function check(ok, what) {
  if (!ok) throw new TypeError('Invalid Texel movement ' + what + '.')
}
function path(mode) {
  return Array.from({ length: 81 }, (_, i) => {
    const w = (i / 80) * Math.PI * 2
    let x = 0.5 - 0.38 * Math.cos(w),
      y = 0.55 + 0.29 * Math.cos(w * 1.6)
    if (mode === 'body') {
      x += 0.052 * Math.sin(11 * w)
      y = 0.64 + 0.3 * Math.cos(w * 1.87)
    }
    if (mode === 'grains') {
      x = 0.5 - 0.39 * Math.cos(w * 0.66)
      y = 0.6 + 0.29 * Math.cos(1.4 * w)
    }
    return [i * 0.044, +x.toFixed(5), +y.toFixed(5)]
  })
}
export function movement({ mode = 'body', name, seed = 1597, root = 57, controls, points, sources } = {}) {
  const i = modes.indexOf(mode)
  check(i >= 0, 'type')
  const [title, ids, knobs] = settings[i]
  const patches = sources ?? ids.map((n) => presets[n])
  check(Array.isArray(patches) && patches.length === ids.length, 'sources')
  return validateMovement({
    format: 'TXM1',
    name: name ?? title,
    mode,
    seed,
    root,
    controls: controls ?? knobs,
    points: points ?? path(mode),
    sources: Array.from(patches, (p) => base64(encodePatch(p))),
  })
}

export function validateMovement(input) {
  check(
    input &&
      typeof input === 'object' &&
      !Array.isArray(input) &&
      input.format === 'TXM1' &&
      Object.keys(input).length === fields.length &&
      fields.every((k) => Object.hasOwn(input, k)),
    'fields'
  )
  const { format, name, mode, seed, root, controls, points, sources } = input
  checkNameAndSeed(name, seed)
  check(name === name.trim() && !/(?:[a-z][\w+.-]*:\/\/|\b(?:data|file|javascript):)/i.test(name), 'name')
  check(modes.includes(mode), 'type')
  check(Number.isInteger(root) && root >= 0 && root <= 127, 'root')
  check(Array.isArray(controls) && controls.length === 4 && Array.from(controls).every(unit), 'controls')
  check(Array.isArray(points) && points.length >= 2 && points.length <= 1024, 'point count')
  let last
  const data = Array.from(points, (p, i) => {
    check(Array.isArray(p) && p.length === 3, 'point')
    const [t, x, y] = p
    check(Number.isFinite(t) && (i ? t > last : t === 0) && t <= 12 && unit(x) && unit(y), 'path')
    last = t
    return [t, x, y]
  })
  check(last >= 0.04, 'duration')
  check(Array.isArray(sources) && sources.length === (mode === 'grains' ? 2 : 1), 'sources')
  for (const state of sources) {
    const bytes = unbase64(state, maxPatchBytes)
    check(base64(encodePatch(decodePatch(bytes))) === state, 'source state')
  }
  return { format, name, mode, seed, root, controls: [...controls], points: data, sources: [...sources] }
}
export function readMovement(bytes) {
  check(bytes instanceof Uint8Array && bytes.length > 0 && bytes.length <= 1024 * 1024, 'file size')
  return validateMovement(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)))
}

// A short, per-octave pyramid replaces random reads into an unbounded
// recording. All grains come from local, editable Texel patches.
function grainSource(patch, rate, key) {
  const audio = render(extendPatch(patch, { mode: 'note', loop: 1 }), { sampleRate: rate, seconds: 4, key })
  let energy = 0,
    peak = 0
  for (const c of audio)
    for (const v of c) {
      energy += v * v
      peak = Math.max(peak, Math.abs(v))
    }
  const level = Math.sqrt(energy / (2 * audio[0].length))
  if (!(Number.isFinite(level) && level > 1e-6))
    throw new RangeError('Choose a source with an audible first four seconds.')
  const gain = Math.min(0.065 / level, 0.72 / peak)
  for (const c of audio) for (let i = 0; i < c.length; i++) c[i] *= gain
  return octaves(audio)
}
export function prepareMovement(input, sampleRate = 48000) {
  const { mode, seed, root, controls, points, sources, name } = validateMovement(input)
  check(Number.isInteger(sampleRate) && sampleRate >= 8000 && sampleRate <= 192000, 'sample rate')
  const patches = sources.map((v) => decodePatch(unbase64(v, maxPatchBytes)))
  const result = { format: 'Texel motion 1', name, mode, seed, root, controls, points, sampleRate }
  if (mode === 'grains') result.audio = patches.map((p) => grainSource(p, sampleRate, root))
  else {
    const body = mode === 'body'
    result.exciteKey = Math.round(patches[0].root)
    result.state = encodePatch(
      extendPatch(patches[0], { mode: body ? 'hit' : 'note', loop: body ? 0 : 1, release: 0.28 })
    )
  }
  return result
}
export function renderMovement(input, options = {}) {
  const plan = input?.format === 'Texel motion 1' ? input : prepareMovement(input, options.sampleRate)
  const {
    sampleRate = plan.sampleRate,
    key = plan.root,
    velocity = 1,
    gate = plan.points.at(-1)[0],
    seconds = gate + 1.6,
  } = options
  check(
    Number.isFinite(gate) && Number.isFinite(seconds) && gate > 0 && gate <= seconds && seconds <= 30,
    'duration'
  )
  const engine = createMovementEngine(plan, sampleRate, options)
  const n = Math.round(sampleRate * seconds),
    cut = Math.round(sampleRate * gate)
  check(cut > 0, 'gate')
  const l = new Float32Array(n),
    r = new Float32Array(n)
  engine.on(key, velocity)
  engine.process(l.subarray(0, cut), r.subarray(0, cut))
  engine.off(key)
  engine.process(l.subarray(cut), r.subarray(cut))
  const fade = Math.min(n, Math.round(0.008 * sampleRate))
  for (const c of [l, r]) for (let i = 0; i < fade; i++) c[n - 1 - i] *= i / fade
  return [l, r]
}

export function movementPreset(input, options = {}) {
  const plan = input?.format === 'Texel motion 1' ? input : prepareMovement(input, options.sampleRate)
  const audio = renderMovement(plan, options)
  const patch = fit(audio, plan.sampleRate, {
    quality: 'detailed',
    mode: 'hit',
    name: plan.name,
    root: options.key ?? plan.root,
  })
  return vstPreset(patch)
}
