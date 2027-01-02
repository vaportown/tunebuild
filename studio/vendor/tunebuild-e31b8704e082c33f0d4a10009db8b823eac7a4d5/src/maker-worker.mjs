// SPDX-License-Identifier: MIT
import { fitAlternatives } from './alternatives.mjs'
import { fitInstrument, validateInstrument } from './instrument-file.mjs'
import {
  prepareInstrument,
  instrumentNote,
  instrumentPreset,
  instrumentRack,
  renderInstrument,
} from './instrument-plan.mjs'
import { movement, validateMovement, prepareMovement, renderMovement, movementPreset } from './movement.mjs'
import { readInstrumentTake, prepareTake, rate, seconds } from './instrument-signal.mjs'
import { matchLevels } from './audition.mjs'
import { encodeWav } from './wav.mjs'
import { decodePatch, maxPatchBytes } from './patch.mjs'
import { unbase64 } from './detail.mjs'
import { render } from './engine.mjs'
import { presets } from './presets.mjs'
import { movementExample } from './movement-bank.mjs'
import { packPerformance, readPerformanceProgram } from './performance.mjs'
import { performanceControls } from './expression.mjs'
import { wrapState } from './patch.mjs'

const take = (s) => (s.wav ? readInstrumentTake(s.wav) : prepareTake(s.channels, s.sampleRate))
function prepare(program, sampleRate, progress) {
  return program.format === 'TXM1'
    ? prepareMovement(program, sampleRate)
    : prepareInstrument(program, {
        onProgress: (k, v) => progress('Preparing key ' + k + (v ? ' · repeat ' + (v + 1) : '') + '…'),
      })
}
function demo(kind, patch) {
  const root = patch ? Math.min(123, Math.round(patch.root)) : 60
  const list =
    kind === 'kit'
      ? [
          [36, 38, 92],
          [36, 38, 120],
          [37, 40, 112],
          [39, 42, 94],
        ]
      : [
          [12, root, 112],
          [12, root + 4, 112],
          [12, root, 36],
          [12, root + 4, 36],
        ]
  return list.map(([n, key, velocity], i) => {
    const p = patch ?? presets[n]
    const sound =
      kind === 'kit' ? { ...p, seed: (p.seed + i) >>> 0 || 1 } : { ...p, color: i >= 2 ? 0.31 : 0.57 }
    const channels = render(sound, {
      sampleRate: rate,
      seconds,
      key: kind === 'kit' ? Math.round(p.root) : key,
      velocity: velocity / 127,
    })
    return { key, velocity, sampleRate: rate, channels, label: p.name }
  })
}
function load(bytes) {
  if (bytes instanceof Uint8Array && bytes[0] === 86 && bytes[1] === 83 && bytes[2] === 84 && bytes[3] === 51)
    return readPerformanceProgram(bytes)
  if (!(bytes instanceof Uint8Array) || bytes.length > 2 * 1024 * 1024)
    throw new Error('Choose an instrument up to 2 MiB.')
  const o = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  return { program: o?.format === 'TXM1' ? validateMovement(o) : validateInstrument(o) }
}

export function makerJob(data, progress = () => {}) {
  const { action, sources, note, sampleRate = rate, options = {} } = data
  if (action === 'demo') return demo(options.kind, data.patch)
  if (action === 'take') return take(sources[0])
  if (action === 'inspect')
    return sources.map((s) => {
      const { pitch, start, seconds, audio } = take(s)
      const level = audio.reduce((s, c) => s + c.reduce((n, v) => n + v * v, 0), 0)
      return { pitch, start, seconds, level }
    })
  if (action === 'alternatives')
    return fitAlternatives(sources[0], { name: options.name, onProgress: progress })
  const input = action === 'open' ? load(data.bytes) : data
  let program = input.program
  if (action === 'movement')
    program = data.example === undefined ? movement(options) : movementExample(data.example)
  if (action === 'fit')
    program = fitInstrument(sources, {
      ...options,
      onProgress: ({ index }) => progress('Measured ' + (index + 1) + ' of ' + sources.length + ' takes…'),
    })
  if (['fit', 'open', 'prepare', 'movement'].includes(action)) {
    program = program?.format === 'TXM1' ? validateMovement(program) : validateInstrument(program)
    return { program, plan: prepare(program, sampleRate, progress), controls: input.controls }
  }
  const motion = program.format === 'TXM1'
  const plan = data.plan ?? prepare(program, sampleRate, progress)
  const controls = performanceControls(input.controls)
  if (action === 'performance' || action === 'set') {
    const host = motion && plan.sampleRate !== 48000 ? prepareMovement(program, 48000) : plan
    const state = packPerformance(program, host, controls)
    return action === 'set' ? state : wrapState(state)
  }
  if (action === 'rack')
    return instrumentRack(plan, {
      repeat: note.repeat,
      onProgress: (i, n) => progress('Calibrating zone ' + i + ' of ' + n + '…'),
    })
  const settings = { key: note.key, velocity: note.velocity / 127, ...controls }
  if (action === 'preset') return motion ? movementPreset(plan, settings) : instrumentPreset(plan, note)
  const current = motion
    ? renderMovement(plan, settings)
    : action === 'wav'
      ? renderInstrument(plan, { ...settings, repeat: note.repeat })
      : instrumentNote(plan, note, controls)
  if (action === 'wav') return encodeWav(current, motion ? plan.sampleRate : rate, { format: 'pcm24' })
  if (action === 'compare') {
    let alternative, label
    if (motion) {
      const knobs = [...plan.controls]
      if (options.fixed) {
        const [, x, y] = plan.points[0]
        alternative = renderMovement(
          {
            ...plan,
            points: [
              [0, x, y],
              [plan.points.at(-1)[0], x, y],
            ],
          },
          settings
        )
        label = 'Fixed position'
      } else {
        knobs[2] = 0
        alternative = renderMovement({ ...plan, controls: knobs }, settings)
        label = 'Source'
      }
    } else if (options.method === 'nearest') {
      const v = validateInstrument({ ...program, blend: !program.blend })
      alternative = instrumentNote(prepare(v, rate, progress), note, controls)
      label = v.blend ? 'Blended' : 'Nearest'
    } else if (options.method === 'single') {
      const candidates = program.takes.filter((t) => t.state && t.technique === program.technique)
      const cost = (t) => Math.abs(t.key - note.key) * 128 + Math.abs(t.velocity - note.velocity)
      const t = candidates.sort((a, b) => cost(a) - cost(b))[0]
      if (!t) throw new Error('Choose a fitted instrument first.')
      const patch = decodePatch(unbase64(t.state, maxPatchBytes))
      alternative = render(patch, { sampleRate: rate, seconds, key: note.key })
      label = 'Single fit'
    } else {
      const v = fitInstrument(sources, { ...options, attackMs: undefined, budgetBytes: undefined })
      alternative = instrumentNote(prepare(v, rate, progress), note, controls)
      label = v.method === 'sample' ? 'Sampler' : v.method === 'hybrid' ? '48 ms hybrid' : 'Fit'
    }
    const reference = data.reference ? take(data.reference).audio : undefined
    const [a, b, original] = matchLevels(current, alternative, ...(reference ? [reference] : []))
    return {
      sampleRate: motion ? plan.sampleRate : rate,
      original,
      choices: [
        { label: 'Current', audio: a },
        { label, audio: b },
      ],
    }
  }
  throw new TypeError('Choose an instrument task.')
}

export function buffers(value, out = new Set()) {
  if (ArrayBuffer.isView(value)) out.add(value.buffer)
  else if (value && typeof value === 'object') for (const v of Object.values(value)) buffers(v, out)
  return out
}
