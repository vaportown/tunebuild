// SPDX-License-Identifier: MIT
import {design} from '../design.mjs'

export const sin = cycles => Math.sin(2*Math.PI*cycles)
export const bell = (x, width) => Math.exp(-.5*(x/width)**2)
export const fall = (s, time) => Math.exp(-s/time)
export const rise = (s, time) => 1 - fall(s,time)
export const grid = (n, power = 1) => Array.from({length:n+1}, (_,i) => (i/n)**power)
export const clamp = x => Math.max(0,Math.min(1,x))
export const mix = (a,b,x) => a+(b-a)*x

// Merge event-specific grids at the resolution of a patch. Events may
// overlap and arrive in any order. The endpoints are always present.
export function knots(...times) {
  const sorted = times.flat().concat(0,1).map(t => Math.round(65535*clamp(t)))
  return [...new Set(sorted)].sort((a,b)=>a-b).map(t=>t/65535)
}

// All recipes are data generators for the public design API. Gain sets
// relative weight. The stereo envelope sets the overall level.
export function build({name, mode, root, duration, seed, controls, write}) {
  let state = seed, envelope, transients
  const noise = [], tones = []
  const random = () => {
    state = (Math.imul(1664525,state) + 1013904223) >>> 0
    return state / 4294967296
  }
  function points(times,fn) {
    return knots(times).map(t => {
      const x = fn(t,t*duration)
      return [t,...(Array.isArray(x) ? x : [x])]
    })
  }
  function level(times,fn) { envelope = points(times,fn) }
  function burst(times,fn) { transients = points(times,fn) }
  function pair(gain,pan) {
    return [gain*Math.sqrt(1-pan), gain*Math.sqrt(1+pan)]
  }
  function tone(times,fn,phase = random()) {
    tones.push(points(times,(t,s) => {
      const [hz,gain,pan = 0,offset = 0] = fn(t,s)
      return [hz,...pair(gain,pan),t === 0 ? phase : null,offset]
    }))
  }
  // Define initial phases in cycles for the whole series. Store every
  // overtone relative to the fundamental so bends preserve the waveform.
  function series(times,count,pitch,shape,phase,pitchGrid = times) {
    const start = phase(1), carrier = tones.length
    tone(pitchGrid,(t,s) => [pitch(t,s),...shape(1,t,s)],start)
    for (let n = 2; n <= count; ++n) {
      const offset = phase(n)-n*start
      tones.push({harmonic:n,carrier,points:points(times,(t,s) => {
        const [gain,pan = 0,lag = 0] = shape(n,t,s)
        return [...pair(gain,pan),offset,lag]
      })})
    }
  }
  function band(low, high, times, fn) {
    noise.push({low,high,points:points(times,(t,s) => {
      const [gain,pan = 0,correlation = 0] = fn(t,s)
      return [...pair(gain,pan),correlation]
    })})
  }
  const hz = 440 * 2**((root-69)/12)
  write({hz,duration,random,tone,series,band,burst,level})
  let peak = 0
  function weights(f) {
    for (const track of tones) {
      for (const p of track.points ?? track) f(p,track.harmonic ? 1 : 2)
    }
    for (const {points} of noise) for (const p of points) f(p,1)
  }
  weights((p,i) => { peak = Math.max(peak,p[i],p[i+1]) })
  weights((p,i) => { p[i] /= peak; p[i+1] /= peak })
  return design({name, mode, root, duration, seed, controls, envelope, tones, noise, transients})
}

// A contact reaches its peak after "attack" seconds and then decays
// exponentially. Use anchors in seconds so several layers can share
// one physical event, even in a scene that lasts half a minute.
export function contact(s, start, attack, decay) {
  const t = s-start
  if (t < 0) return 0
  if (t < attack) return t/attack
  return fall(t-attack,decay)
}
export function anchors(duration, events, offsets) {
  return events.flatMap(at => offsets.map(n => (at+n)/duration))
}

// Several contacts can excite the same object. Each has a time,
// pressure, and position. Use the same locations for ringing and air.
export function impacts(duration, events, offsets = []) {
  const times = knots(anchors(duration,events.map(e=>e[0]),[-.001,0,.0007,.002,.006,.014,.03,.061,.12,.22,...offsets]))
  function weight(s, decay, attack = .0007) {
    let pressure = 0, pan = 0
    for (const [at,gain,side] of events) {
      const g = gain*contact(s,at,attack,decay)
      pressure += g
      pan += side*g
    }
    return [pressure,pan/(pressure+.0001)]
  }
  return {times,weight,amount:(...args)=>weight(...args)[0]}
}
