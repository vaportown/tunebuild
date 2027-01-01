// SPDX-License-Identifier: MIT
import {design} from './design.mjs'
import {bands,gainLimit,trackLimit} from './detail.mjs'
import {simplify} from './dynamics.mjs'
import {plan} from './fft.mjs'
import {checkNameAndSeed} from './patch.mjs'
import {options,signal} from './vocoder.mjs'

const limit = x => Math.min(1,Math.max(0,x))

// Pack stereo into one transform. Each group of three accumulators
// holds left power, right power, and the real cross spectrum. Include
// the fractional part of a bin at both edges of a selected region.
function meter(left,right,rate,seconds,edges) {
  const span = Math.round(rate*seconds)
  const {n,re,im,reverse,run} = plan(Math.ceil(Math.log2(span)))
  const w = Float64Array.from({length:span},(_,i)=>.5-.5*Math.cos(2*Math.PI*(i+.5)/span))
  const scale = .5/(n*w.reduce((s,v)=>s+v*v,0))
  const bins = edges.map(hz=>hz*n/rate)
  return (center,frame) => {
    re.fill(0)
    im.fill(0)
    const start = center-Math.floor(span/2)
    for (let i = Math.max(0,-start); i < Math.min(span,left.length-start); ++i) {
      re[reverse[i]] = left[start+i]*w[i]
      im[reverse[i]] = right[start+i]*w[i]
    }
    run()
    let squares = 0, total = 0, previous = -1, shared = 0
    for (let j = 0; j+1 < bins.length; ++j) {
      const lo = bins[j], hi = bins[j+1]
      for (let k = Math.round(lo); k < hi+.5; ++k) {
        const m = k ? n-k : 0
        const a = re[k]+re[m], b = im[k]-im[m]
        const c = im[k]+im[m], d = re[m]-re[k]
        const weight = scale*(Math.min(k+.5,hi)-Math.max(k-.5,lo))
        const l = weight*(a*a+b*b), r = weight*(c*c+d*d)
        frame[3*j] += l
        frame[3*j+1] += r
        frame[3*j+2] += weight*(a*c+b*d)
        // Score the concentration of energy per Fourier bin. Regroup
        // the two pieces of a bin split by a boundary before squaring.
        if (previous !== k) shared = 0
        previous = k
        squares += (l+r)*(l+r+2*shared)
        shared += l+r
        total += l+r
      }
    }
    return [Math.sqrt(.5*total),total ? (squares/(total*total))*(n/span) : 0]
  }
}

// Zero-phase smoothing keeps a change of color aligned with its attack.
function smooth(values,seconds,step) {
  const a = Math.exp(-Math.SQRT2*step/seconds)
  const n = values.length
  for (let i = 1; i < n; ++i) values[i] += a*(values[i-1]-values[i])
  for (let i = n-2; i >= 0; --i) values[i] += a*(values[i+1]-values[i])
}

function error(p,a,b,t) {
  const delta = i => Math.abs(p[i]-a[i]-(b[i]-a[i])*t)
  return Math.max(delta(1),delta(2),.35*delta(3)*Math.min(p[1],p[2]))/.002
}

// Estimate coverage over several noise cycles. Apply the resulting
// amplitude ratios to the original short windows to keep sharp attacks.
// Scaling both sides of the covariance also preserves polarity.
function uncover(frames,base,amp,step,window) {
  const count = frames.length
  const width = frames[0].length
  const desired = new Float64Array(count), present = desired.slice()
  const total = desired.slice(), kept = desired.slice()
  const span = Math.max(.011,window*.75)
  function channel(j,cross) {
    for (let i = 0; i < count; ++i) {
      desired[i] = frames[i][j]
      present[i] = base[i][j]
    }
    smooth(desired,span,step)
    smooth(present,span,step)
    for (let i = 0; i < count; ++i) {
      const scale = desired[i] > 0 ? limit(1-present[i]/desired[i]) : 0
      const row = frames[i]
      total[i] += row[j]
      row[j] *= scale*scale
      row[cross] *= scale
      kept[i] += row[j]
    }
  }
  for (let k = 0; k < width; k += 3) {
    channel(k,k+2)
    channel(k+1,k+2)
  }
  for (let i = 0; i < count; ++i) amp[i] *= total[i] ? Math.sqrt(kept[i]/total[i]) : 0
}

/** Isolate a noise texture, such as the brush on a drum, as a playable
 * patch. Multiply a root-key render by gain for the measured level. */
export function extractNoise(channels,rate,input = {}) {
  return analyze(channels,rate,input,null)
}

/** Fit a separate texture over a mix on the same clock and at the same
 * level as the reference. Return null when the mix covers the range. */
export function fitNoiseLayer(reference,mix,rate,input = {}) {
  return analyze(reference,rate,input,signal(mix,rate))
}

function analyze(channels,rate,input,mix) {
  options(input,['name','seed','low','high','bands','guard','window'])
  const {left,right,duration} = signal(channels,rate)
  if (mix && left.length !== mix.left.length) throw new RangeError('Use the same length for the reference and the mix.')
  const top = Math.min(20000,Math.floor(.5*rate))
  const {name='Noise',seed=1,low=16,high=top,bands:size=16,guard=.65,window=.014} = input
  checkNameAndSeed(name,seed)
  if (!Number.isInteger(low) || low < 16 || !Number.isInteger(high) || high > top ||
      !Number.isInteger(size) || size < 1 || size > bands || high-low < 8*size ||
      !Number.isFinite(guard) || guard < 0 || guard > 1 ||
      !Number.isFinite(window) || window < .005 || window > .12) {
    throw new RangeError('Choose 1 to 24 bands of at least 8 Hz each, a window of 5 to 120 ms, and a guard from 0 to 1.')
  }
  const edges = Array.from({length:size+1},(_,i)=>Math.round(low+(high-low)*i/size))
  const count = Math.min(gainLimit,Math.ceil(6*duration/window)+1)
  const measure = meter(left,right,rate,window,edges)
  const frames = Array.from({length:count},()=>new Float64Array(3*size))
  const against = mix && meter(mix.left,mix.right,rate,window,edges)
  const base = mix && Array.from({length:count},()=>new Float64Array(3*size))
  const amp = new Float64Array(count), narrow = amp.slice()
  for (let i = 0; i < count; ++i) {
    const at = Math.round(left.length*i/(count-1))
    const [power,share] = measure(at,frames[i])
    if (mix) against(at,base[i])
    amp[i] = power
    narrow[i] = share
  }
  // Attenuate persistent narrow lines before turning them into hiss.
  // Disable the guard if the selected range spans only a few bins.
  const step = duration/(count-1)
  if (mix) uncover(frames,base,amp,step,window)
  smooth(narrow,.067,step)
  const strength = guard*limit(((high-low)*window-8)/16)
  let peak = 0
  for (let i = 0; i < count; ++i) {
    amp[i] *= 1-.85*strength*limit((narrow[i]-.12)/.29)
    peak = Math.max(peak,amp[i])
  }
  if (peak < 1e-8) {
    if (mix) return null
    throw new RangeError('Choose an audible frequency range for the noise layer.')
  }
  const column = new Float64Array(count)
  for (let j = 0; j < 3*size; ++j) {
    for (let i = 0; i < count; ++i) column[i] = frames[i][j]
    smooth(column,.2*window,step)
    for (let i = 0; i < count; ++i) frames[i][j] = column[i]
  }
  const norm = frames.map(f=>{
    let sum = 0
    for (let k = 0; k < f.length; k += 3) sum += f[k]+f[k+1]
    return 1/Math.max(1e-14*peak*peak,sum)
  })
  const noise = edges.slice(1).map((high,j)=>{
    const k = 3*j
    const points = frames.map((f,i)=>{
      const l = Math.sqrt(f[k]*norm[i]), r = Math.sqrt(f[k+1]*norm[i])
      const c = l*r ? f[k+2]*norm[i]/(l*r) : 0
      return [i/(count-1),l,r,Math.max(-1,Math.min(1,c))]
    })
    return {low:edges[j],high,points:simplify(points,trackLimit,error)}
  })
  const gain = peak/.09
  const envelope = Array.from(amp,(v,i)=>[i/(count-1),v/gain])
  const patch = design({name,seed,duration,mode:'hit',controls:{motion:0},envelope,noise})
  return {patch,gain}
}
