// SPDX-License-Identifier: MIT
import {design,readDesign} from './design.mjs'
import {bands,gainLimit,trackLimit} from './detail.mjs'
import {simplify} from './dynamics.mjs'
import {attackBands,filterBank,layout} from './filterbank.mjs'

const clamp = (x,lo,hi) => Math.max(lo,Math.min(hi,x))
const lerp = (a,b,t) => a+(b-a)*t
const db = Math.LN10/20

function check(ok) {
  if (!ok) throw new TypeError('Invalid Texel vocoder input.')
}
export function options(input,keys) {
  check(input && typeof input === 'object' && !Array.isArray(input) &&
    Object.keys(input).every(key=>keys.includes(key)))
}
export function signal(channels,rate) {
  check(Array.isArray(channels) && channels.length >= 1 && channels.length <= 2)
  const [left,right=left] = channels
  // Taking a slice for each output preserves the carrier's precision.
  // Keep full precision through repeated edits on cancelling stems.
  const Sample = left instanceof Float64Array ? Float64Array : Float32Array
  check(Number.isFinite(rate) && rate >= 8000 && rate <= 192000)
  for (const x of channels) {
    check(x instanceof Sample && x.length === left.length &&
      x.length >= Math.round(.04*rate) && x.length <= 30*rate)
    for (let i = 0; i < x.length; ++i) check(Math.abs(x[i]) < 1e12)
  }
  const duration = Math.max(.04,left.length/rate)
  return {left,right,duration}
}

function grid(ranges,duration) {
  // For impacts, follow level every millisecond and update the spectrum
  // every two. Spread the same point budget over longer recordings.
  const fast = attackBands(ranges)
  const count = Math.min(4801,Math.ceil((fast ? 500 : 160)*duration)+1)
  const ticks = Math.min(gainLimit,Math.ceil((fast ? 1000 : 250)*duration)+1)
  return {count,ticks}
}

// A short stereo meter follows the attacks between measurements of
// timbre. The same meter measures the result after the spectral edit.
function meter(left,right,count) {
  const levels = new Float64Array(count)
  const hop = left.length/(count-1), radius = Math.round(2*hop)
  for (let i = 0; i < count; ++i) {
    const center = Math.round(i*hop)
    const end = Math.min(left.length,center+radius)
    let power = 0, total = 0
    for (let j = Math.max(0,center-radius+1); j < end; ++j) {
      const w = radius-Math.abs(j-center)
      power += w*(left[j]*left[j]+right[j]*right[j])
      total += w
    }
    levels[i] = Math.sqrt(power/(2*total))
  }
  return levels
}

function power(frame) {
  let sum = 0
  for (let k = 0; k < frame.length; k += 3) sum += frame[k]+frame[k+1]
  return sum
}
function reduce(curve) {
  return simplify(curve,trackLimit,(p,a,b,t)=>{
    const l = Math.abs(p[1]-lerp(a[1],b[1],t))
    const r = Math.abs(p[2]-lerp(a[2],b[2],t))
    const c = Math.abs(p[3]-lerp(a[3],b[3],t))
    return Math.max(l/(.0008+.006*p[1]),r/(.0008+.006*p[2]),
      c*Math.min(p[1],p[2])/.002)
  })
}

// Use ordinary, editable noise tracks for the control signal. The patch
// can play on its own as a shaped noise layer, or filter another sound.
export function fitVocoder(channels,sampleRate,input = {}) {
  options(input,['name','seed','focus'])
  const {name = 'Vocoder',seed = 1,focus='full'} = input
  const {left,right,duration} = signal(channels,sampleRate)
  const edges = layout(focus,sampleRate)
  const ranges = edges.slice(1).map((high,i)=>[edges[i],high])
  const {count,ticks} = grid(ranges,duration)
  const levels = meter(left,right,ticks)
  const peak = Math.max(...levels)
  if (peak < 1e-7) throw new RangeError('Choose an audible sound for the vocoder.')
  const polarity = left === right || left.every((x,i)=>x === right[i]) ? 1 :
    left.every((x,i)=>x === -right[i]) ? -1 : 0
  const frames = filterBank(left,right,sampleRate,ranges).measure(count)
  const scale = frames.map(f => 1/Math.max(power(f),1e-12*peak*peak))
  const noise = ranges.map(([low,high],i) => {
    const k = i*3
    const points = frames.map((f,j) => {
      const l = Math.sqrt(f[k]*scale[j]), r = polarity ? l : Math.sqrt(f[k+1]*scale[j])
      const c = polarity || (l*r > 1e-10 ? clamp(f[k+2]*scale[j]/(l*r),-1,1) : 0)
      return [j/(count-1),l,r,c]
    })
    return {low,high,points:reduce(points)}
  })
  const envelope = Array.from(levels,(v,i)=>[i/(levels.length-1),.16*v/peak])
  return design({name,seed,mode:'texture',duration,envelope,noise})
}

// Traverse each curve once, on the carrier's clock.
function sampler(points) {
  let next = 1
  return t => {
    while (next+1 < points.length && points[next][0] < t) ++next
    const a = points[next-1], b = points[next]
    const u = (t-a[0])/(b[0]-a[0])
    return [lerp(a[1],b[1],u),lerp(a[2],b[2],u),lerp(a[3]??0,b[3]??0,u)]
  }
}

// Find the positive symmetric matrix M with M A M = B for two stereo
// covariance matrices of unit trace. The 2x2 square root reduces to
// M = (B + sqrt(det A det B) inv(A)) / sqrt(tr(AB) + 2 sqrt(det A det B)).
// A small diagonal load keeps an almost mono band from magnifying
// rounding errors in the side channel.
function color(row,k,a,b,c,d,e,f,amount,gain) {
  a += .012
  b += .012
  d += .012
  e += .012
  const det = a*b-c*c
  const s = Math.sqrt(det*(d*e-f*f))
  const w = s/det
  const factor = amount/Math.sqrt(a*d+b*e+2*(c*f+s))
  const l = 1-amount+factor*(d+w*b)
  const r = 1-amount+factor*(e+w*a)
  const cross = factor*(f-w*c)
  const norm = .5*(l+r+Math.hypot(l-r,2*cross))
  const g = gain/Math.max(1,norm/3)
  row[k] = g*l-1
  row[k+1] = g*r-1
  row[k+2] = g*cross
}

function matrices(frames,noise,tone,stereo,limit) {
  const sample = noise.map(band=>sampler(band.points))
  const floor = .000025
  return frames.map((f,j)=>{
    const sum = power(f)
    const row = new Float64Array(f.length)
    if (!sum) return row
    for (let i = 0; i < bands; ++i) {
      const k = i*3
      const [l,r,c] = sample[i](j/(frames.length-1))
      const x = f[k]+f[k+1], y = l*l+r*r
      if (!x) continue
      const level = .5*tone*Math.log((y+floor)/(x/sum+floor))
      const gain = Math.exp(clamp(level,-limit,limit))
      if (!y || !stereo) {
        row[k] = row[k+1] = gain-1
      } else {
        const strength = Math.min(y,x/sum)
        const amount = stereo*strength/(strength+floor)
        color(row,k,f[k]/x,f[k+1]/x,f[k+2]/x,l*l/y,r*r/y,l*r*c/y,amount,gain)
      }
    }
    return row
  })
}

function gains(out,envelope,dry,dynamics,limit) {
  const [left,right] = out
  const count = dry.length
  const levels = meter(left,right,count)
  const at = sampler(envelope)
  const target = Float64Array.from({length:count},(_,i) => {
    const [l,r] = at(i/(count-1))
    return Math.sqrt(.5*(l*l+r*r))
  })
  const norm = v => Math.sqrt(v.reduce((s,x)=>s+x*x,0))
  const initial = norm(dry)
  const scale = initial/Math.max(1e-18,norm(target))
  // With dynamics down, match one gain for the entire pass. Applying
  // the old short-term envelope would bring back the beating between
  // two notes even after the filter has turned one of them down.
  const trim = Math.log(initial/Math.max(1e-18,norm(levels)))
  const floor = .001*Math.max(...dry)
  for (let i = 0; i < count; ++i) {
    const ratio = (scale*target[i]+floor)/(levels[i]+floor)
    const gain = lerp(trim,Math.log(ratio),dynamics)
    levels[i] = clamp(gain,-limit,limit)
  }
  return levels
}

function follow([left,right],levels) {
  if (!levels) return
  const count = levels.length
  for (let i = 0; i < left.length; ++i) {
    const t = i*(count-1)/left.length, j = Math.floor(t)
    const gain = Math.exp(lerp(levels[j],levels[j+1],t-j))
    left[i] *= gain
    right[i] *= gain
  }
}

// A rest can begin and end inside an analysis window. Stop the filter
// there without interrupting a wave that happens to cross zero.
function gaps(left,right,rate) {
  const span = Math.max(2,Math.round(.00025*rate))
  const intervals = []
  for (let i = 0; i < left.length;) {
    if (left[i] || right[i]) { ++i; continue }
    const start = i++
    while (i < left.length && !left[i] && !right[i]) ++i
    if (i-start >= span) intervals.push(start,i)
  }
  return intervals
}
function mute([l,r],intervals) {
  for (let i = 0; i < intervals.length; i += 2) {
    l.fill(0,intervals[i],intervals[i+1])
    r.fill(0,intervals[i],intervals[i+1])
  }
}

// A stem can stop in the middle of a filter tail that is audible in
// the sum. Gate all stems at the same places to preserve that sum.
function frozen(output,rate,ranges,rows,levels,intervals) {
  const n = output[0].length
  function process(channels,stem) {
    const {left,right} = signal(channels,rate)
    check(left.length === n)
    const out = [left.slice(),right.slice()]
    if (rows) {
      filterBank(left,right,rate,ranges).add(out,rows)
      mute(out,stem ? intervals : gaps(left,right,rate))
    }
    follow(out,levels)
    return out
  }
  return {output, apply:channels=>process(channels,false), applyStem:channels=>process(channels,true)}
}

/** Apply the bands' levels and stereo shape to a carrier. Pitch and
 * phase come from the carrier. The duration is one pass through it. */
export function vocode(channels,sampleRate,patch,input = {}) {
  return freezeVocoder(channels,sampleRate,patch,input).output
}

/** Measure against the first carrier once. Apply the same moves to
 * another take or a new balance on the same clock. */
export function freezeVocoder(channels,sampleRate,patch,input = {}) {
  options(input,['tone','dynamics','stereo','range'])
  const {tone=1,dynamics=.85,stereo=.75,range=12} = input
  for (const x of [tone,dynamics,stereo]) check(Number.isFinite(x) && x >= 0 && x <= 1)
  check(Number.isFinite(range) && range >= 0 && range <= 24)
  const {left,right,duration} = signal(channels,sampleRate)
  const {tones,noise,envelope} = readDesign(patch)
  check(!tones.length && noise.length === bands && noise.every((b,i)=>
    b.points.length && (!i || b.low === noise[i-1].high)))
  const out = [left.slice(),right.slice()]
  if (!range || (!tone && !dynamics && !stereo)) return frozen(out,sampleRate)
  const ranges = noise.map(b=>[b.low,b.high])
  const {count,ticks} = grid(ranges,duration)
  const dry = meter(left,right,ticks)
  if (!dry.some(v=>v>0)) return frozen(out,sampleRate)
  let rows, intervals
  if (tone || stereo) {
    const bank = filterBank(left,right,sampleRate,ranges)
    rows = matrices(bank.measure(count),noise,tone,stereo,range*db)
    bank.add(out,rows)
    intervals = gaps(left,right,sampleRate)
    mute(out,intervals)
  }
  const levels = gains(out,envelope,dry,dynamics,range*db)
  follow(out,levels)
  return frozen(out,sampleRate,ranges,rows,levels,intervals)
}
