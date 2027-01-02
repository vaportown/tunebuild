// SPDX-License-Identifier: MIT
import {tones,trackLimit} from './detail.mjs'
import {analyzer} from './spectrum.mjs'
import {cells} from './residual.mjs'

const turn = 2*Math.PI
const wrap = x => x-Math.round(x)
const clamp = (x,lo,hi) => Math.max(lo,Math.min(hi,x))

// A quiet fundamental may be hidden below a moving filter peak. Score
// each candidate by the energy of its whole series. Higher harmonics
// resolve the fundamental more precisely than a single low FFT peak.
function estimate({t,slots,total,weight}) {
  const peaks = slots.filter(p => p && p.energy > .0002*total).sort((a,b) => b.energy-a.energy)
  let best = 0, hz = 0, energy = 0, count = 0
  for (const p of peaks.slice(0,20)) {
    if (p.hz < 24 || p.hz > 3700 || p.energy < .002*peaks[0].energy) continue
    let mass = 0, moment = 0, matched = 0, score = 0, n = 0
    for (const q of peaks) {
      const order = Math.round(q.hz/p.hz)
      if (!order || order > 64 || Math.abs(q.hz-order*p.hz) > Math.min(.22*p.hz,.012*q.hz+.28)) continue
      const w = q.energy*Math.sqrt(order)
      mass += w
      moment += w*q.hz/order
      matched += q.energy
      score += q.energy/(1+.04*order)
      ++n
    }
    if (score > best) {
      best = score
      hz = moment/mass
      energy = matched
      count = n
    }
  }
  return {t,hz,energy,count,total,weight}
}

export function contour(frames, single) {
  const raw = frames.map(estimate)
  const total = raw.reduce((s,p) => s+p.total*p.weight,0)
  const strong = raw.reduce((s,p) => s+(p.count >= 3 ? p.energy*p.weight : 0),0)
  if (!single && strong < total*.55) return
  const points = raw.filter(p => p.count >= 2 && p.energy > p.total*.36 && p.total > total*.0005)
  if (points.length < 3) return
  // Follow the most audible frame out to both ends. A sudden integral
  // multiple often means the fundamental just fell below the noise floor.
  let pivot = 0
  for (const [i,p] of points.entries()) {
    if (p.count*p.energy > points[pivot].count*points[pivot].energy) pivot = i
  }
  for (const step of [-1,1]) {
    for (let i = pivot+step; i >= 0 && i < points.length; i += step) {
      const p = points[i], q = points[i-step]
      const ratio = p.hz/q.hz
      if (ratio > 1.5 && Math.abs(wrap(ratio)) < .24) p.hz /= Math.round(ratio)
      else if (ratio < .66 && Math.abs(wrap(1/ratio)) < .24) p.hz *= Math.round(1/ratio)
      if (p.hz > 1.3*q.hz || p.hz < q.hz*.7) p.hz = q.hz
      p.hz = clamp(p.hz,20,4000)
    }
  }
  return points
}

const smooth = values => values.map((v,i) => .5*v + .25*((values[i-1] ?? v)+(values[i+1] ?? v)))

function track(points, grid) {
  let i = 0
  const hz = grid.map(({t}) => {
    while (i+1 < points.length && points[i+1].t <= t) ++i
    const a = points[i], b = points[i+1]
    if (!b || t <= a.t) return a.hz
    return a.hz+(t-a.t)/(b.t-a.t)*(b.hz-a.hz)
  })
  return smooth(hz.map((v,i) => {
    const x = hz[i-1] ?? v, y = hz[i+1] ?? v
    return clamp(v,Math.min(x,y),Math.max(x,y))
  }))
}

// Integrate the pitch once. Measuring over two whole periods of this
// moving clock keeps vibrato and sweeps out of neighboring harmonics.
function clock(grid, hz, rate, phase) {
  const n = phase.length-1
  let total = 0, j = 0
  for (const [i,f] of grid.entries()) {
    f.hz = hz[i]
    if (i) {
      const start = grid[i-1].t*n, end = f.t*n
      const slope = (hz[i]-hz[i-1])/(end-start)
      for (; j < end; ++j) {
        const x = j-start
        phase[j] = total+x*(hz[i-1]+.5*slope*x)/rate
      }
      total += (end-start)*.5*(hz[i]+hz[i-1])/rate
    }
    f.angle = total
  }
  phase[n] = total
}

// A Fourier series in phase, with a Hann window. Weight by d(phase)
// so a moment of low pitch does not contribute extra samples per turn.
function measure(grid,phase,left,right,rate,count) {
  const length = left.length
  const a = new Float64Array(count), b = a.slice(), c = a.slice(), d = a.slice()
  const cutoff = Math.min(20000,.475*rate)
  for (const f of grid) {
    const n = Math.min(count,Math.floor(cutoff/f.hz))
    const span = Math.min(phase[length],Math.max(2,Math.round(.007*f.hz)))
    const center = clamp(f.angle,span*.5,phase[length]-span*.5)
    const start = center-span*.5, end = center+span*.5
    let first = Math.floor(f.t*length)
    while (first > 0 && phase[first-1] >= start) --first
    a.fill(0)
    b.fill(0)
    c.fill(0)
    d.fill(0)
    let sum = 0, power = 0
    for (let i = first; i < length && phase[i] < end; ++i) {
      const w = (phase[i+1]-phase[i])*(1+Math.cos(turn*(phase[i]-center)/span))
      const l = w*left[i], r = w*right[i]
      sum += w
      power += left[i]*l+right[i]*r
      const theta = turn*(f.angle-phase[i])
      const u = Math.cos(theta), v = Math.sin(theta)
      let x = u, y = v
      for (let h = 0; h < n; ++h) {
        a[h] += l*x
        b[h] += l*y
        c[h] += r*x
        d[h] += r*y
        const next = x*u-y*v
        y = x*v+y*u
        x = next
      }
    }
    const scale = 2/(sum*sum)
    f.slots = []
    f.total = 0
    for (let k = 0; k < count; ++k) {
      const l = scale*(a[k]*a[k]+b[k]*b[k]), r = scale*(c[k]*c[k]+d[k]*d[k])
      const lp = Math.atan2(b[k],a[k])/turn, rp = Math.atan2(d[k],c[k])/turn
      const single = Math.min(l,r) < 1e-8*(l+r)
      f.slots.push({hz:clamp((k+1)*f.hz,16,20000),l,r,phase:single && r>l ? rp : lp,
        offset:single ? 0 : wrap(rp-lp),energy:l+r})
      f.total += l+r
    }
    f.missing = Math.max(0,power/sum-f.total)
  }
}

// Estimate the small pitch error left in the first pass from the
// residual rotation of each strong component around the shared clock.
function corrections(grid,duration) {
  return smooth(grid.map((f,i) => {
    let norm = 0, change = 0
    for (const [k,p] of f.slots.entries()) {
      let sum = 0, mass = 0
      const side = p.l >= p.r ? 0 : 1
      for (const g of [grid[i-1],grid[i+1]]) {
        if (!g) continue
        const q = g.slots[k], dt = (g.t-f.t)*duration
        const delta = wrap(q.phase-p.phase + side*(q.offset-p.offset) - (k+1)*(g.angle-f.angle))
        const w = Math.sqrt(side ? q.r : q.l)
        sum += w*delta/dt
        mass += w
      }
      const difference = mass ? sum/mass : 0
      const edge = 1-clamp(Math.abs(difference)/(.062*p.hz)-.5,0,1)
      const w = p.energy*Math.sqrt(k+1)*edge
      norm += w
      change += w*difference/(k+1)
    }
    return norm > 1e-12 ? change/norm : 0
  }))
}

// A pair of detuned instruments also looks harmonic in a short window.
// Check phase agreement over the whole note, including across channels.
// Doubling the angle treats a pulse-width polarity reversal as coherent.
function agreement(grid) {
  let sum = 0, stable = 0, spatial = 0, fixed = 0
  for (let i = 1; i < grid[0].slots.length; ++i) {
    let a = 0, b = 0, c = 0, d = 0, u = 0, v = 0
    for (const {slots} of grid) {
      const p = slots[i], q = slots[0]
      const phase = turn*(p.phase-(i+1)*q.phase)
      const w = Math.sqrt(p.energy*q.energy)
      const x = Math.cos(phase), y = Math.sin(phase)
      a += w*x
      b += w*y
      c += w*(x*x-y*y)
      d += 2*w*x*y
      u += w*Math.cos(turn*p.offset)
      v += w*Math.sin(turn*p.offset)
      sum += w
    }
    const same = Math.hypot(a,b)
    stable += Math.max(same,Math.hypot(c,d))
    fixed += same
    spatial += Math.hypot(u,v)
  }
  if (!sum || stable < .7*sum || spatial < .74*sum) return
  return {reversals:stable-fixed > .065*sum}
}

export function harmonics(left,right,rate,points) {
  if (!points) return
  const duration = left.length/rate
  const n = Math.min(trackLimit-1,Math.ceil(duration*140))
  const grid = Array.from({length:n+1},(_,i)=>({t:Math.round(65535*i/n)/65535,weight:1/(n+1)}))
  const phase = new Float64Array(left.length+1)
  const pitch = track(points,grid)
  clock(grid,pitch,rate,phase)
  measure(grid,phase,left,right,rate,11)
  const same = agreement(grid)
  if (!same) return
  const adjust = corrections(grid,duration)
  clock(grid,pitch.map((v,i)=>clamp(v+adjust[i],20,4000)),rate,phase)
  measure(grid,phase,left,right,rate,tones)
  const power = grid.reduce((s,f) => s+f.total,0)
  const missing = grid.reduce((s,f) => s+f.missing,0)
  const kept = []
  for (let k = 0; k < tones; ++k) {
    const mass = grid.reduce((s,f) => s+f.slots[k].energy,0)
    if (mass > .000016*power) kept.push(k)
  }
  if (kept.length < 2 || kept[0] !== 0) return
  // Texture between the harmonics can be breath or bow noise. Keep the
  // measured excess power, without turning a pitch bend into extra air.
  const noise = missing > .004*power ? analyzer(left,right,rate,.033) : null
  for (const f of grid) {
    f.slots = kept.map(k => f.slots[k])
    if (noise) {
      const r = noise(f.t*left.length).residual(f.slots)
      let mass = 0
      for (let i = 0; i < cells; ++i) mass += r[3*i]+r[3*i+1]
      const level = mass > 1e-15 ? clamp((f.missing-.003*f.total)/mass,0,2) : 0
      f.residual = r.map(v => v*level)
      f.total += mass*level
    } else f.residual = new Float64Array(3*cells)
  }
  const orders = kept.map(k => k ? k+1 : 0)
  return {frames:grid,count:kept.length,orders: same.reversals ? orders : undefined}
}
