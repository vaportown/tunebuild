// SPDX-License-Identifier: MIT
import { decodePatch, encodePatch, maxPatchBytes } from './patch.mjs'
import { base64, unbase64 } from './detail.mjs'
import { fit } from './fit.mjs'
import { attacks, chooseAttacks } from './attack-budget.mjs'
import { readInstrumentTake, prepareTake, rate, frames, seconds, rms } from './instrument-signal.mjs'

export const instrumentBytes = 2 * 1024 * 1024
const fields = [
  'format',
  'name',
  'kind',
  'method',
  'attackMs',
  'blend',
  'alternate',
  'sustain',
  'technique',
  'takes',
  'clips',
]
const takeFields = ['key', 'velocity', 'technique', 'level', 'state', 'clip', 'gain']
function check(ok, what) {
  if (!ok) throw new TypeError('Invalid Texel instrument ' + what + '.')
}
function record(o, keys) {
  check(
    o &&
      typeof o === 'object' &&
      !Array.isArray(o) &&
      Object.keys(o).length === keys.length &&
      keys.every((k) => Object.hasOwn(o, k)),
    'fields'
  )
}
function text(s) {
  check(
    typeof s === 'string' &&
      s.length <= 31 &&
      /^[ -~]+$/.test(s) &&
      s.trim() === s &&
      !/(?:[a-z][\w+.-]*:\/\/|\b(?:data|file|javascript):)/i.test(s),
    'name'
  )
  return s
}
function limits(takes) {
  check(Array.isArray(takes) && takes.length >= 1 && takes.length <= 6, 'source count')
}
function settings({ name, kind, method, attackMs, blend, alternate, sustain, technique }) {
  text(name)
  text(technique)
  check(kind === 'keys' || kind === 'kit', 'type')
  check(['fit', 'hybrid', 'sample'].includes(method), 'method')
  check(attackMs === 0 || (method === 'hybrid' && attacks.includes(attackMs)), 'attack')
  check(
    typeof blend === 'boolean' &&
      typeof alternate === 'boolean' &&
      typeof sustain === 'boolean' &&
      (!sustain || kind === 'keys'),
    'controls'
  )
}
function address({ key, velocity, technique }) {
  check(
    Number.isInteger(key) &&
      key >= 0 &&
      key <= 127 &&
      Number.isInteger(velocity) &&
      velocity > 0 &&
      velocity <= 127,
    'key or velocity'
  )
  text(technique)
}
function grouping(takes, kind, technique) {
  const styles = [...new Set(takes.map((t) => t.technique))]
  check(styles.includes(technique), 'selected technique')
  for (const style of styles) {
    const row = takes.filter((t) => t.technique === style)
    const keys = [...new Set(row.map((t) => t.key))]
    if (kind === 'kit') continue
    check(Math.max(...keys) - Math.min(...keys) <= 12, 'pitch span (use at most one octave)')
    const pattern = (key) =>
      row
        .filter((t) => t.key === key)
        .map((t) => t.velocity)
        .sort((a, b) => a - b)
    const reference = pattern(keys[0])
    check(
      keys.every((k) => {
        const v = pattern(k)
        return v.length === reference.length && v.every((x, i) => x === reference[i])
      }),
      'layers (give each key the same velocities)'
    )
  }
}

function checkAudio(text, length) {
  check(typeof text === 'string' && text.length === Math.ceil(length / 3) * 4, 'audio size')
  const bytes = unbase64(text, length)
  check(bytes.length === length && base64(bytes) === text && bytes.some((v) => v !== 0), 'audio data')
  return bytes
}

// TXI1 carries bounded TXL states, optional stereo PCM16, and MIDI addresses.
// Reject unused data so a fit-only instrument cannot hide an audio attachment.
export function validateInstrument(input) {
  record(input, fields)
  const { format, name, kind, method, attackMs, blend, alternate, sustain, technique } = input
  check(format === 'TXI1', 'format')
  settings(input)
  limits(input.takes)
  check(Array.isArray(input.clips) && input.clips.length <= input.takes.length, 'audio count')
  const varying = method === 'hybrid' && !attackMs
  const length = method === 'hybrid' ? attackMs * 48 : frames
  const clips = []
  for (const s of input.clips) {
    const n = varying ? attacks.find((ms) => s?.length === ms * 256) * 48 : length
    checkAudio(s, n * 4)
    clips.push(s)
  }
  const used = new Set()
  const takes = []
  for (const t of input.takes) {
    record(t, takeFields)
    address(t)
    const { key, velocity, technique, level, state, clip, gain } = t
    check(Number.isFinite(level) && level >= 1e-5 && level <= 1.01, 'level')
    if (method === 'sample') check(state === '', 'sample state')
    else {
      const b = unbase64(state, maxPatchBytes)
      const p = decodePatch(b)
      check(base64(b) === state && p.root === key && p.mode === 'hit' && p.duration === seconds, 'source state')
    }
    if (method === 'fit' || (varying && clip === -1)) check(clip === -1 && gain === 1, 'unexpected audio')
    else {
      check(Number.isInteger(clip) && clip >= 0 && clip < clips.length, 'audio index')
      check(Number.isFinite(gain) && gain > 0 && gain <= 1.001, 'audio gain')
      used.add(clip)
    }
    takes.push({ key, velocity, technique, level, state, clip, gain })
  }
  check(used.size === clips.length, 'unassigned audio')
  grouping(takes, kind, technique)
  const bank = { format, name, kind, method, attackMs, blend, alternate, sustain, technique, takes, clips }
  // All serialized fields are ASCII. Only stringify our rebuilt data.
  check(JSON.stringify(bank).length <= instrumentBytes, 'size (use fewer takes)')
  return bank
}

export function readInstrument(bytes) {
  check(bytes instanceof Uint8Array && bytes.length > 0 && bytes.length <= instrumentBytes, 'file size')
  return validateInstrument(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)))
}

function encodeAudio(audio, length) {
  const bytes = new Uint8Array(length * 4),
    data = new DataView(bytes.buffer)
  for (let i = 0; i < length; i++)
    for (let s = 0; s < 2; s++) {
      data.setInt16(i * 4 + 2 * s, Math.max(-32767, Math.min(32767, Math.round(audio[s][i] * 32767))), true)
    }
  return base64(bytes)
}
export function readAudio(bank, t) {
  const size = (bank.clips[t.clip].length * 3) / 16
  const data = new DataView(unbase64(bank.clips[t.clip], size * 4).buffer)
  return [0, 1].map((s) =>
    Float32Array.from({ length: size }, (_, i) => (data.getInt16(i * 4 + s * 2, true) * t.gain) / 32767)
  )
}
function dot(a, b) {
  let s = 0
  for (let j = 0; j < 2; j++) for (let i = 0; i < frames; i++) s += a[j][i] * b[j][i]
  return s
}

// Compare entire stereo waveforms, even when only a short prefix will travel.
// Every member must agree with every other. Keep the strongest take as donor.
function groupAudio(rows, length, priorities, budget) {
  const groups = [],
    clips = []
  for (const row of [...rows].sort((a, b) => b.level - a.level)) {
    const group = groups.find((members) =>
      members.every((t) => dot(row.audio, t.audio) >= 0.99999 * (2 * frames) * row.level * t.level)
    )
    if (group) {
      const donor = group[0]
      row.gain = Math.fround(dot(row.audio, donor.audio) / dot(donor.audio, donor.audio))
      group.push(row)
    } else {
      groups.push([row])
    }
  }
  const lengths = length ? groups.map(() => length) : chooseAttacks(groups, priorities, budget)
  for (const [i, group] of groups.entries()) {
    for (const row of group) {
      if (lengths[i]) row.clip = clips.length
      else row.gain = 1
    }
    if (lengths[i]) clips.push(encodeAudio(group[0].audio, lengths[i]))
  }
  return clips
}

export function fitInstrument(sources, options = {}) {
  limits(sources)
  const {
    name = 'My instrument',
    kind = 'keys',
    method = 'fit',
    budgetBytes,
    attackMs = method === 'hybrid' && budgetBytes === undefined ? 48 : 0,
    quality = 'detailed',
    blend = true,
    alternate = false,
    sustain = false,
    technique = sources[0]?.technique ?? 'Main',
    onProgress,
  } = options
  settings({ name, kind, method, attackMs, blend, alternate, sustain, technique })
  check(['compact', 'detailed'].includes(quality), 'quality')
  if (budgetBytes !== undefined || (method === 'hybrid' && !attackMs)) {
    check(
      method === 'hybrid' &&
        !attackMs &&
        Number.isSafeInteger(budgetBytes) &&
        budgetBytes >= 0 &&
        budgetBytes <= instrumentBytes,
      'attack budget'
    )
  }
  const priorities = new Map()
  const rows = Array.from(sources, (s) => ({
    key: s.key,
    velocity: s.velocity ?? 112,
    technique: s.technique ?? 'Main',
  }))
  rows.forEach(address)
  grouping(rows, kind, technique)
  for (const [i, row] of rows.entries()) {
    const s = sources[i]
    check(
      s.priority === undefined || (Number.isFinite(s.priority) && s.priority > 0 && s.priority <= 1e6),
      'priority'
    )
    priorities.set(row, s.priority ?? 1)
    const { audio, pitch, start } = s.wav ? readInstrumentTake(s.wav) : prepareTake(s.channels, s.sampleRate)
    row.audio = audio
    row.level = rms(audio)
    row.clip = -1
    row.gain = 1
    row.state = ''
    if (method !== 'sample') {
      const patch = fit(audio, rate, { name: 'Take ' + (i + 1), root: row.key, mode: 'hit', quality })
      row.state = base64(encodePatch(patch))
    }
    onProgress?.({ index: i, pitch, start, level: row.level })
  }
  const clips =
    method === 'fit'
      ? []
      : groupAudio(rows, method === 'sample' ? frames : attackMs * 48, priorities, budgetBytes)
  const takes = rows.map(({ audio, ...t }) => t)
  return validateInstrument({
    format: 'TXI1',
    name,
    kind,
    method,
    attackMs,
    blend,
    alternate,
    sustain,
    technique,
    takes,
    clips,
  })
}
