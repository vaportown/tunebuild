// SPDX-License-Identifier: MIT
import {bands, envelopeLimit, gainLimit, packDetail, partialLimit, trackLimit, unpackDetail} from './detail.mjs'
import {compactEnvelope} from './dynamics.mjs'
import {defaults, parameters, validatePatch} from './patch.mjs'
import {project} from './project.mjs'
import {train} from './train.mjs'

const controls = parameters.filter(k => k !== 'mode')
const names = ['name','root','duration','mode','seed','envelope','tones','noise','transients','controls']
function check(ok, field) {
  if (!ok) throw new TypeError('Invalid Texel design ' + field + '.')
}
function record(value, keys, field) {
  check(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(k => keys.includes(k)), field)
}

function curve(input, kind, max, minSize, maxSize) {
  check(Array.isArray(input) && input.length >= 2 && input.length <= max, kind)
  let previous = -1
  for (const point of input) {
    check(Array.isArray(point) && point.length >= minSize && point.length <= maxSize, kind)
    for (let j = 0; j < point.length; ++j) {
      if (kind === 'tone' && j === 4 && point[j] === null) continue
      check(Number.isFinite(point[j]), kind)
    }
    const time = Math.round(point[0]*65535)
    check(time > previous && point[0] <= 1, kind+' times')
    previous = time
  }
  check(input[0][0] === 0 && input.at(-1)[0] === 1, kind+' endpoints')
  return input
}

function oscillator(input, duration) {
  if (Array.isArray(input) && !input.length) return []
  let time = 0, frequency = 0, angle = 0
  return curve(input,'tone',trackLimit,3,6).map(([t, hz, left, right = left, phase, offset = 0]) => {
    const at = Math.round(t*65535)/65535
    const quantized = Math.round(hz*512)/512
    // The integral uses the encoded frequencies and times, including
    // both ends of a slide. Phase is in cycles relative to a cosine.
    angle = phase ?? angle + .5*(frequency+quantized)*(at-time)*duration
    angle -= Math.floor(angle)
    frequency = quantized
    time = at
    return [at, hz, left, right, angle, offset-Math.floor(offset)]
  })
}

// Rank the tones by integrated energy for the 12 available neural slots.
// Keep the order in the editable detailed layer exactly as authored.
function importance(points) {
  let sum = 0
  for (let i = 1; i < points.length; ++i) {
    const a = points[i-1], b = points[i]
    sum += (b[0]-a[0]) * (a[2]**2 + a[3]**2 + b[2]**2 + b[3]**2)
  }
  return sum
}

// When every layer is silent, carry the gap across to the compact
// envelope even if the top-level gain is constant. A difference array
// keeps the work linear in the number of authored knots.
function gatedLevels(levels, partials, noise) {
  const mask = new Int32Array(258)
  function include(track,k) {
    for (let i = 1; i < track.length; ++i) {
      const a = track[i-1], b = track[i]
      if (a[k] || a[k+1] || b[k] || b[k+1]) {
        ++mask[Math.round(256*Math.sqrt(a[0]))]
        --mask[Math.round(256*Math.sqrt(b[0]))+1]
      }
    }
  }
  for (const lane of partials) include(lane,2)
  for (const lane of noise) include(lane,1)
  let active = 0
  return compactEnvelope(levels).map((v,i) => (active += mask[i]) ? v : 0)
}

export function design(input) {
  record(input,names,'fields')
  const {name = 'New sound', root = 60, mode = 'note', seed = 1, duration = 1,
    envelope = [[0,.12],[1,.12]], tones: pitched = [], noise = [], transients = [], controls: values = {}} = input
  record(values,controls,'controls')
  check(Number.isFinite(duration) && duration >= Math.fround(.04) && duration <= 30, 'duration')
  check(Array.isArray(pitched) && pitched.length <= partialLimit, 'tones')
  check(Array.isArray(noise) && noise.length <= bands, 'noise')
  curve(envelope,'envelope',gainLimit,2,3)
  check(Array.isArray(transients), 'transients')
  if (transients.length) curve(transients,'transients',envelopeLimit,2,2)
  const orders = [], carriers = []
  const partials = Array.from(pitched, (track,i) => {
    if (Array.isArray(track)) return oscillator(track,Math.fround(duration))
    record(track,['harmonic','carrier','points'],'harmonic')
    const {harmonic,carrier=0,points} = track
    check(Number.isInteger(carrier) && carrier >= 0 && carrier < i &&
      Array.isArray(pitched[carrier]) && pitched[carrier].length,'harmonic carrier')
    check(Number.isInteger(harmonic) && harmonic >= 2 && harmonic <= 63,'harmonic order')
    orders[i] = harmonic
    carriers[i] = carrier
    return curve(points,'harmonic',trackLimit,2,5).map(([t,l,r = l,phase = 0,offset = 0]) =>
      [t,0,l,r,phase,offset])
  })
  const ranges = []
  const air = Array.from(noise, band => {
    record(band,['low','high','points'],'noise band')
    const {low,high,points} = band
    check(Number.isInteger(low) && Number.isInteger(high) && low >= 16 && high <= 20000 &&
      high >= low+8, 'band limits')
    ranges.push([low,high])
    if (Array.isArray(points) && !points.length) return []
    return curve(points,'noise',trackLimit,2,4).map(([t,l,r = l,c = 0]) => [t,l,r,c])
  })
  const detail = packDetail(envelope,partials,air,ranges,transients,orders,carriers)
  const data = unpackDetail(detail)
  const audible = data.partials.filter(track => importance(track) > 0)
  check(audible.length || data.noise.some(track => track.some(p => p[1] || p[2])), 'silent layers')
  const levels = data.envelope.map(([t,l,r]) => [t, Math.sqrt(.5*(l*l + r*r))])
  check(levels.some(p => p[1]), 'silent envelope')
  audible.sort((a,b) => importance(b)-importance(a))
  const count = Math.max(levels.length,...audible.map(p => p.length),...data.noise.map(p => p.length))
  const {rows,correlation} = project(count,audible,data.noise,data.ranges,data.transients)
  return validatePatch({
    version:2, name, root, duration, mode, seed,
    level:.7, tune:.5, color:.5, motion:.5, time:.5, width:.5, noise:.5, ...defaults, ...values,
    model:{...train(rows), correlation, envelope:gatedLevels(levels,audible,data.noise)}, detail,
  })
}

export function readDesign(input) {
  const p = validatePatch(input)
  if (!p.detail) throw new TypeError('Choose a Texel patch with a detailed layer.')
  const {partials,orders,carriers,envelope,noise,ranges,transients} = unpackDetail(p.detail)
  const tones = partials.map((track,i) => orders[i] ? {
    harmonic:orders[i], carrier:carriers[i], points:track.map(([t,,l,r,phase,offset]) => [t,l,r,phase,offset]),
  } : track)
  return {
    name:p.name, duration:p.duration, root:p.root, mode:p.mode, seed:p.seed,
    controls:Object.fromEntries(controls.map(k => [k,p[k]])),
    envelope, tones, transients,
    noise:noise.map((points,i) => ({low:ranges[i][0],high:ranges[i][1],points})),
  }
}
