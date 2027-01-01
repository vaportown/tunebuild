// SPDX-License-Identifier: MIT
import {edges as compactEdges} from './analysis.mjs'

const clamp = (x,a,b) => Math.max(a,Math.min(b,x))
const lerp = (a,b,t) => a + (b-a)*t
const wrap = x => x-Math.round(x)
const turn = 2*Math.PI

// Project the same measurements onto the compact network. Fold quieter
// modes into the residual rather than losing all their energy.
export function project(samples, partials, noise, ranges, transients = []) {
  const count = Math.min(256, Math.max(96, samples))
  const rows = []
  const position = new Uint16Array(partials.length+noise.length+1)
  function segment(curve, index, t) {
    let i = position[index]
    while (i+2 < curve.length && curve[i+1][0] <= t) ++i
    position[index] = i
    const a = curve[i], b = curve[i+1]
    return [a,b,(t-a[0])/(b[0]-a[0])]
  }
  let l2 = 0, r2 = 0, lr = 0
  function band(hz) {
    let k = 0
    while (k < 9 && hz >= compactEdges[k+1]) ++k
    return k
  }
  for (let j = 0; j < count; ++j) {
    const t = ((j+.5)/count)**2
    const row = new Float64Array(56)
    function add(k,l,r,c) {
      row[36+2*k] += l*l
      row[37+2*k] += r*r
      l2 += l*l*(j+.5)
      r2 += r*r*(j+.5)
      lr += l*r*c*(j+.5)
    }
    for (const [i,track] of partials.entries()) {
      const [a,b,f] = segment(track,i,t)
      const hz = lerp(a[1],b[1],f)
      const l = lerp(a[2],b[2],f), r = lerp(a[3],b[3],f)
      if (i < 12) {
        row[3*i] = Math.log2(hz)
        row[3*i+1] = l
        row[3*i+2] = r
      } else add(band(hz),l,r,Math.cos(turn*(a[5]+f*wrap(b[5]-a[5]))))
    }
    let air = 1
    if (transients.length) {
      const [a,b,f] = segment(transients,partials.length+noise.length,t)
      air = lerp(a[1],b[1],f)
    }
    for (const [i,track] of noise.entries()) {
      if (!track.length) continue
      const [a,b,f] = segment(track,partials.length+i,t)
      add(band((ranges[i][0]+ranges[i][1])*.5),air*lerp(a[1],b[1],f),air*lerp(a[2],b[2],f),lerp(a[3],b[3],f))
    }
    for (let k = 36; k < 56; ++k) row[k] = Math.sqrt(row[k])
    let max = 1
    for (let k = 0; k < 56; ++k) if (k >= 36 || k%3) max = Math.max(max,row[k])
    if (max > 1) for (let k = 0; k < 56; ++k) if (k >= 36 || k%3) row[k] /= max
    rows.push(row)
  }
  const power = rows.map(row => row.reduce((v,x,k) => v + (k < 36 && k%3 === 0 ? 0 : x*x),0))
  let prev = power.findIndex(v => v > .00001)
  if (prev < 0) {
    // The midpoint grid can miss every nonzero point of a short strike.
    // Use the strongest actual tone or band for its compact timbre. The
    // separate envelope retains the position of the contact.
    const row = rows[0]
    let best = 0
    for (const track of partials) for (const [,hz,l,r] of track) {
      if (l*l+r*r <= best) continue
      best = l*l+r*r
      row.fill(0)
      row[0] = Math.log2(hz)
      row[1] = l
      row[2] = r
    }
    for (const [i,track] of noise.entries()) for (const [,l,r,c] of track) {
      if (l*l+r*r <= best) continue
      best = l*l+r*r
      row.fill(0)
      const k = band((ranges[i][0]+ranges[i][1])*.5)
      row[36+2*k] = l
      row[37+2*k] = r
      l2 = l*l
      r2 = r*r
      lr = l*r*c
    }
    prev = 0
  }
  for (let i = 0; i < count; ++i) {
    if (power[i] > .00001) prev = i
    else rows[i] = rows[prev]
  }
  return {rows, correlation: l2*r2 > 0 ? clamp(lr/Math.sqrt(l2*r2),-1,1) : 0}
}
