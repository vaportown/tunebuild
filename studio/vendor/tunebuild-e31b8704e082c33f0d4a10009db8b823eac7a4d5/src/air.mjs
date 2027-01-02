// SPDX-License-Identifier: MIT
import {analyzer} from './spectrum.mjs'
import {partition} from './residual.mjs'
import {bands, gainLimit, packDetail} from './detail.mjs'
import {gate, simplify} from './dynamics.mjs'

const clamp = (x,low,high) => Math.max(low,Math.min(high,x))
const turn = 2*Math.PI

// Half-millisecond power bins preserve the leading edge of a drop. Keep
// the gain of each side independent of the noise realization on playback.
function contour(input, n) {
  const data = new Float64Array(n)
  for (let i = 0, j = 0; i < n; ++i) {
    const stop = Math.round((i+1)*input.length/n)
    let sum = 0
    for (; j < stop; ++j) sum += input[j]*input[j]
    data[i] = sum
  }
  const k = 1-Math.exp(-Math.SQRT2*.5/.45)
  for (let i = 1; i < n; ++i) data[i] = data[i-1]+k*(data[i]-data[i-1])
  for (let i = n-2; i >= 0; --i) data[i] = data[i+1]+k*(data[i]-data[i+1])
  return data.map(Math.sqrt)
}

// If two bursts happen at different times their integrated correlation
// is low, even with an identical noise source. Remove the part explained
// by the two envelopes before setting the filters' correlation.
function overlap(x,y,center,width) {
  const at = clamp(center,width/2,x.length-width/2)
  const start = Math.max(0,Math.round(at-width/2)), end = Math.min(x.length,Math.round(at+width/2))
  let l = 0, r = 0, cross = 0
  for (let j = start; j < end; ++j) {
    const w = (1+Math.cos(turn*(j+.5-at)/width))**2
    l += w*x[j]*x[j]
    r += w*y[j]*y[j]
    cross += w*x[j]*y[j]
  }
  return cross/Math.sqrt(Math.max(1e-30,l*r))
}

// On broad, unpitched textures, rapid changes in level need not move
// the resonances. Measure color over longer windows and spend the extra
// bytes on the timing of independent events in the two channels.
export function air(left,right,rate,polarity,rests) {
  const duration = left.length/rate
  const n = Math.ceil(2000*duration)
  const x = contour(left,n), y = polarity ? x : contour(right,n)
  const peak = Math.max(x.reduce((a,b)=>Math.max(a,b),0),y.reduce((a,b)=>Math.max(a,b),0))
  if (!peak) return
  const width = .062
  const measure = analyzer(left,right,rate,width)
  const count = Math.ceil(duration/.06)
  const frames = Array.from({length:count+1},(_,i) => {
    const t = Math.round(65535*i/count)/65535
    const f = measure(t*left.length)
    const shared = polarity ? 1 : overlap(x,y,t*n,n*width/duration)
    return {t,weight:1/(count+1),total:f.total,residual:f.residual([]),shared}
  })
  const ranges = partition(frames)
  const noise = Array.from({length:bands},()=>[])
  for (const [i,{t}] of frames.entries()) {
    const energy = new Float64Array(4*bands)
    let totalL = 0, totalR = 0
    for (let j = Math.max(i-1,0); j <= Math.min(i+1,count); ++j) {
      const {residual:r,shared} = frames[j]
      const w = j === i ? 1 : .5
      for (let k = 0; k < bands; ++k) {
        const l = w*r[3*k], h = w*r[3*k+1]
        totalL += l
        totalR += h
        energy[4*k] += l
        energy[4*k+1] += h
        energy[4*k+2] += w*r[3*k+2]
        energy[4*k+3] += shared*Math.sqrt(l*h)
      }
    }
    for (let k = 0; k < bands; ++k) {
      const l = energy[4*k], r = energy[4*k+1]
      const a = Math.sqrt(.5*l/Math.max(totalL,1e-20))
      const b = Math.sqrt(.5*r/Math.max(totalR,1e-20))
      const bound = .95*energy[4*k+3]+.05*Math.sqrt(l*r)
      const c = polarity || clamp(energy[4*k+2]/Math.max(1e-20,bound),-1,1)
      noise[k].push([t,a,polarity ? a : b,c])
    }
  }
  const levels = Array.from(x,(l,i) => [(i+.5)/n,.16*l/peak,.16*y[i]/peak])
  levels.unshift([0,...levels[0].slice(1)])
  levels.push([1,...levels.at(-1).slice(1)])
  const envelope = simplify(levels,gainLimit,(p,a,b,t) => {
    let score = 0
    for (let i = 1; i <= 2; ++i) {
      const error = Math.abs(p[i]-a[i]-t*(b[i]-a[i]))
      score = Math.max(score,error/(.002*(.002+p[i])**.35))
    }
    return score
  })
  return packDetail(gate(envelope,rests,duration,gainLimit),[],noise,ranges)
}
