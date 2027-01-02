// SPDX-License-Identifier: MIT
import {transform} from './fft.mjs'
import {createEngine} from './engine.mjs'
import {maxDetail} from './detail.mjs'

// All candidates share one decoder and one stereo buffer. A caller
// consumes its measurements before trying the next candidate.
export function preview(length, rate) {
  let engine
  const out = [new Float32Array(length), new Float32Array(length)]
  return (patch, key = 60, seed = 1) => {
    const p = {...patch, mode:'hit', root:60, seed}
    if (engine) engine.setPatch(p)
    else engine = createEngine(p, rate)
    engine.on(key)
    engine.process(...out)
    return out
  }
}

// Compare the instrument's first pass with the example. Render at the
// source pitch even if the caller picked a fractional root or a loop.
// This measures the compressed curves, interpolation and filters that
// the musician will actually hear. No per-example data leaves the fit.
export function compare(left,right,rate,play,attacks) {
  const length = left.length
  const channel = [left,right]
  const hop = Math.round(.004*rate)
  function levels(signals) {
    const values = []
    let total = 0
    for (let start = 0; start < length; start += hop) {
      const end = Math.min(start+hop,length)
      let l = 0, r = 0, mono = 0
      for (let j = start; j < end; ++j) {
        const a = signals[0][j], b = signals[1][j]
        l += a*a
        r += b*b
        mono += (a+b)**2
      }
      total += l+r
      values.push(Math.sqrt(l),Math.sqrt(r),.5*Math.sqrt(mono))
    }
    return {values,total}
  }
  const reference = levels(channel)

  function spectra(seconds,centers,cover = false) {
    const size = Math.min(length,Math.round(rate*seconds))
    // On a sparse recording a uniform grid can miss every strike.
    const limit = 160, overlapping = Math.ceil(2*length/size)
    if (cover && overlapping <= limit) centers = undefined
    const count = centers?.length ?? Math.min(limit,overlapping)
    const bins = 2 ** Math.ceil(Math.log2(size))
    function magnitude(signals) {
      const {re,im,n,compute} = transform(signals[0],signals[1],size)
      const values = new Float32Array(bins*2*count)
      let i = 0, total = 0
      for (let j = 0; j < count; ++j) {
        compute(centers ? centers[j]+size*.12 : (j+.5)*length/count,true)
        for (let k = 1; k <= bins; ++k) {
          const l = (re[k]+re[n-k])**2+(im[k]-im[n-k])**2
          const r = (im[k]+im[n-k])**2+(re[n-k]-re[k])**2
          values[i++] = Math.sqrt(l)
          values[i++] = Math.sqrt(r)
          total += l+r
        }
      }
      return {values,total}
    }
    const base = magnitude(channel)
    return (out,gain) => distance(base,magnitude(out),gain)
  }

  function distance(base,actual,gain) {
    let loss = 0
    for (let j = 0; j < base.values.length; ++j) loss += (base.values[j]-gain*actual.values[j])**2
    return Math.sqrt(loss/Math.max(1e-20,base.total))
  }
  // Center the short windows on contacts. Where the longer windows
  // can overlap throughout the take, include the scrape or ringing
  // between contacts as well.
  const short = spectra(.018,attacks)
  const long = spectra(.072,attacks,true)
  return (patch,seed) => {
    const out = play(patch,60,seed)
    const power = levels(out)
    if (!power.total) return {loss:Infinity}
    const gain = Math.sqrt(reference.total/power.total)
    // Resolve close calls in favor of fewer knots and a smaller state.
    const size = .75*patch.detail.length/maxDetail
    const level = distance(reference,power,gain)
    const color = .31*short(out,gain) + .37*long(out,gain)
    const loss = .32*level + color + .015*size
    return {loss,level,color,out}
  }
}

// A dense group of moving tones can match at the original key and
// separate incorrectly on the keyboard. Compare the same frequency
// bins after raising the key one octave and halving the window length.
// Check vibrato frame by frame on a harmonic tone. For layered sounds,
// compare average spectra so the natural change in beating is free.
export function octave(left, right, rate, harmonic, play) {
  const length = left.length
  const size = Math.round(rate*(harmonic ? .043 : .186))
  const bins = 2 ** Math.ceil(Math.log2(4*size))
  const last = Math.floor(bins*Math.min(.20, 5000/rate))
  const count = Math.min(32, Math.ceil(length/size))
  function signature(l,r,width) {
    const {re,im,n,compute} = transform(l,r,width)
    const power = new Float64Array(2*last*(harmonic ? count : 1))
    let total = 0
    for (let j = 0; j < count; ++j) {
      compute((j+.5)*l.length/count)
      let i = harmonic ? j*2*last : 0
      for (let k = 1; k <= last; ++k) {
        const a = (re[k]+re[n-k])**2+(im[k]-im[n-k])**2
        const b = (im[k]+im[n-k])**2+(re[n-k]-re[k])**2
        power[i++] += a
        power[i++] += b
        total += a+b
      }
    }
    return power.map(p => Math.sqrt(p/Math.max(1e-20,total)))
  }
  const reference = signature(left,right,2*size)
  return patch => {
    const keyTime = patch.mode === 'texture' ? 0 : patch.keyTime
    const [l,r] = play({...patch, motion:0, keyTime},72)
    // A linked key reaches the end of the gesture earlier. Compare at
    // like positions, without the silence after the end of the hit.
    const frames = Math.round(length*2**-keyTime)
    const candidate = signature(l.subarray(0,frames),r.subarray(0,frames),size)
    let error = 0
    for (let i = 0; i < reference.length; ++i) error += (reference[i]-candidate[i])**2
    return Math.sqrt(error)
  }
}
