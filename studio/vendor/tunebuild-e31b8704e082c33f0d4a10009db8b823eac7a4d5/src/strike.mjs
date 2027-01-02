// SPDX-License-Identifier: MIT
import {packDetail,unpackDetail} from './detail.mjs'
import {validatePatch} from './patch.mjs'

// Restrict the edit to a short attack followed by one decaying body. The
// envelope uses normalized times. Leading and trailing silence are allowed.
function contact(data,seconds) {
  const level = p => Math.hypot(p[1],p[2])
  const {envelope,partials} = data
  const peak = envelope.reduce((m,p)=>Math.max(m,level(p)),0)
  if (!peak || !partials.some(track=>track.some(p=>p[2] || p[3]))) return
  const first = envelope.findIndex(p=>level(p)>.035*peak)
  const start = envelope[first][0]*seconds
  let top = 0, trough = 1, body = false
  for (let i = first; i < envelope.length; ++i) {
    const p = envelope[i], age = p[0]*seconds-start, gain = level(p)/peak
    // Reject slow swells and a sustained plateau cut off at the end.
    if ((age > .025 && top < .55) || (age > .45 && gain > .65)) return
    if (age > .012 && gain > .075) body = true
    if (top >= .55) {
      if (gain > .21 && gain > 2.9*trough) return
      trough = Math.min(trough,gain)
    }
    top = Math.max(top,gain)
  }
  if (body && level(envelope.at(-1)) < .28*peak) return start
}

export function strikeStart(detail,duration) {
  if (detail && duration <= 5) return contact(unpackDetail(detail),duration)
}

export function canEditStrike(input) {
  const p = validatePatch(input)
  return p.mode === 'hit' && strikeStart(p.detail,p.duration) !== undefined
}

// Model a force pulse as a pair of first-order low-pass sections. A soft
// contact takes longer to reach its peak and excites fewer high modes.
// Leave the free vibration alone once the contact has passed. Damping
// adds an independent loss term to the ringing modes after the attack.
export function strikeDetail(detail,duration,options={}) {
  if (!options || typeof options !== 'object' || Array.isArray(options) ||
      Object.keys(options).some(k=>k !== 'hardness' && k !== 'damping'))
    throw new TypeError('Use hardness and damping for a strike.')
  const {hardness=.5,damping=0} = options
  if (![hardness,damping].every(x=>Number.isFinite(x) && x>=0 && x<=1))
    throw new RangeError('Use hardness and damping between 0 and 1.')
  const data = unpackDetail(detail)
  const start = duration <= 5 ? contact(data,duration) : undefined
  if (start === undefined) throw new TypeError('Choose a detailed Hit with a single tap.')
  if (hardness === .5 && !damping) return detail
  const {envelope,partials,noise,orders,carriers,ranges,transients} = data
  const soft = Math.max(0,1-hardness*2), hard = Math.max(0,hardness*2-1)
  const age = t => Math.max(0,t*duration-start)
  const loss = t => damping*damping*Math.max(0,t-.008)
  const envelopeGain = t => (1-.94*soft*Math.exp(-t/.0048)+.16*hard*Math.exp(-t/.0032))*Math.exp(-19*loss(t))
  function scale(p,i,gain) {
    p[i] = Math.min(1,p[i]*gain)
    p[i+1] = Math.min(1,p[i+1]*gain)
  }
  for (const p of envelope) scale(p,1,envelopeGain(age(p[0])))
  function response(t,hz,air) {
    const high = hz*hz/(hz*hz+1900**2)
    const contact = Math.max(0,1-t/.066)**2
    const force = 1/(1+(hz/1150)**2)
    // A harder tip excites more broadband contact noise. Give it a
    // short rise so an instantaneous spike cannot dominate the attack.
    const stick = air ? 8*(1-.7*Math.exp(-t/.002)) : .9*high-.12
    return (1+contact*(hard*stick-soft*(air ? .96 : 1-force))) *
      Math.exp(-10*high*loss(t))
  }
  for (const track of partials)
    for (const p of track) scale(p,2,response(age(p[0]),p[1],false))
  for (const [j,band] of noise.entries()) {
    const hz = Math.sqrt(ranges[j][0]*ranges[j][1])
    for (const p of band) scale(p,1,response(age(p[0]),hz,true))
  }
  return packDetail(envelope,partials,noise,ranges,transients,orders,carriers)
}

export function editStrike(input,options) {
  const p = validatePatch(input)
  if (p.mode !== 'hit' || !p.detail) throw new TypeError('Choose a detailed Hit with a single tap.')
  p.detail = strikeDetail(p.detail,p.duration,options)
  return p
}
