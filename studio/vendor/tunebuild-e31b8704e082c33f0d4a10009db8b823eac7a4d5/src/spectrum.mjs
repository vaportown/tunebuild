// SPDX-License-Identifier: MIT
import {transform} from './fft.mjs'
import {tones} from './detail.mjs'
import {cell,cells} from './residual.mjs'

const turn = 2 * Math.PI
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const sinc = t => Math.abs(t) < 1e-9 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t)

// Remove the upper bands before taking a longer view of the bass. The
// symmetric kernel is centered on the output sample, with no delay.
export function decimate(input, factor) {
  if (factor === 1) return input
  const radius = 12 * factor, cutoff = .86 / factor
  const taps = Float64Array.from({length: 2*radius+1}, (_, i) => {
    const x = (i - radius) / radius
    return cutoff * sinc((i - radius) * cutoff) *
      (.42 + .5 * Math.cos(Math.PI * x) + .08 * Math.cos(turn * x))
  })
  const sum = taps.reduce((s,v) => s+v, 0)
  const result = new Float32Array(Math.ceil(input.length / factor))
  for (let i = 0; i < result.length; ++i) {
    let v = 0
    const start = i*factor - radius, end = Math.min(taps.length, input.length - start)
    for (let j = Math.max(0,-start); j < end; ++j) v += input[start+j]*taps[j]
    result[i] = v/sum
  }
  return result
}

// The transform uses a positive exponent. Recover amplitude, phase at the
// requested sample, and relative phase of the right channel. Correct both
// the Hann response between bins and the distance to the window midpoint.
export function analyzer(left, right, rate, seconds, top = 20000, minimumContrast = 14) {
  const length = Math.min(left.length, Math.round(seconds * rate))
  const {re, im, n, compute} = transform(left, right, length)
  const width = rate / length, hz = rate / n, bins = n / length
  const last = Math.min(n / 2 - 1, Math.floor(top / hz))
  const scale = 1 / (2 * n * length * .375)
  const data = new Float64Array(3 * (last+1)), power = new Float64Array(last+1), sums = new Float64Array(last+1)
  const band = new Uint16Array(last+1), mask = new Float64Array(last+1)
  const mid = (length-1)/2
  const recenter = new Float64Array((last+1)*2), complex = new Float64Array((last+1)*4)
  for (let k = 1; k <= last; ++k) {
    recenter[k*2] = Math.cos(turn * k * mid / n) * Math.sqrt(scale)
    recenter[k*2+1] = Math.sin(turn * k * mid / n) * Math.sqrt(scale)
    band[k] = cell(k*hz)
  }
  function measure(center, pad = false) {
    const start = compute(center, pad)
    let total = 0, low = 0, high = 0
    for (let k = 1; k <= last; ++k) {
      const a = re[k] + re[n-k], b = im[k] - im[n-k]
      const c = im[k] + im[n-k], d = re[n-k] - re[k]
      const l = (a*a + b*b)*scale, r = (c*c + d*d)*scale
      power[k] = l + r
      data[k*3] = l
      data[k*3+1] = r
      data[k*3+2] = (a*c + b*d)*scale
      total += power[k]
      sums[k] = total
      if (k*hz < 1800) low += power[k]
      if (k*hz > 280) high += power[k]
    }
    const peaks = []
    let tonal = 0
    for (let k = 2; k < last; k++) {
      const p = power[k]
      if (p <= 0 || p < power[k-1] || p <= power[k+1] || p*bins < .000012*total) continue
      const a = Math.log(Math.max(1e-30,power[k-1]) / p)
      const b = Math.log(Math.max(1e-30,power[k+1]) / p)
      const offset = clamp(.5 * (a-b) / (a+b || 1), -.5, .5)
      const f = (k+offset)*hz
      if (f < 19 || f < 1.35*width) continue
      let shoulders = 0, points = 0
      for (let side = -1; side <= 1; side+=2) {
        for (let j = 0; j < 5; ++j) {
          const index = Math.round(k + offset + side * bins*(1.82 + j*.33))
          if (index >= 1 && index <= last) { shoulders += power[index]; ++points }
        }
      }
      let contrast = p*points / Math.max(1e-30, shoulders)
      if (seconds > .22 && contrast < 20 && p*bins > .00009*total) {
        // Two nearby sinusoids can fill each other's shoulders. Look
        // for a resolved valley on *both* sides before splitting them.
        let valley = 0
        for (const side of [-1,1]) {
          let lowest = p
          for (let j = Math.ceil(1.15*bins); j <= 2.75*bins; ++j) {
            const k2 = k + side*j
            if (k2 > 0 && k2 <= last) lowest = Math.min(lowest,power[k2])
          }
          valley = Math.max(valley,lowest)
        }
        contrast = Math.max(contrast, 2.2*p/Math.max(1e-30,valley))
      }
      if (contrast < minimumContrast) continue
      const u = offset/bins
      const response = sinc(u) / (1-u*u)
      const gain = 1.5*bins / (response*response)
      const l = data[3*k]*gain, r = data[3*k+1]*gain
      const angle = (k*mid + (k+offset)*(center - start - mid)) / n
      const lp = Math.atan2(im[k]-im[n-k], re[k]+re[n-k])/turn
      const rp = Math.atan2(re[n-k]-re[k], im[k]+im[n-k])/turn
      const single = Math.min(l,r) < 1e-9*(l+r)
      const phase = angle - (single && r>l ? rp : lp)
      const spatial = single ? 0 : lp-rp
      peaks.push({hz:f, l, r, phase: phase - Math.round(phase), offset: spatial - Math.round(spatial),
        contrast, energy: l+r})
      tonal += l+r
    }
    peaks.sort((a,b) => b.energy-a.energy)
    if (peaks.length > 96) peaks.length = 96
    return {total, low, high, peaks, width, local, solve, center: center - start - mid, ratio: tonal/Math.max(1e-30, total), residual}
  }

  function local(lower, upper) {
    const a = clamp(Math.ceil(lower/hz)-1,0,last)
    const b = clamp(Math.floor(upper/hz),0,last)
    return sums[b]-sums[a]
  }

  // Estimate complex gain jointly, since several nearby partials can
  // illuminate the same bins. Centering the time axis makes the Hann
  // response real. The same small system applies to both stereo channels.
  function solve(peaks, offset, refinePrior = false, detuned = false) {
    for (let k = 1; k <= last; ++k) {
      const a = re[k]+re[n-k], b = im[k]-im[n-k]
      const c = im[k]+im[n-k], d = re[n-k]-re[k]
      const x = recenter[k*2], y = recenter[k*2+1]
      complex[4*k] = x*a + y*b
      complex[4*k+1] = x*b - y*a
      complex[4*k+2] = x*c + y*d
      complex[4*k+3] = x*d - y*c
    }
    const factors = []
    const norm = 1/Math.sqrt(1.5*bins)
    for (const p of peaks) {
      const bin = p.hz/hz
      const first = Math.max(1,Math.ceil(bin-3.5*bins))
      const end = Math.min(last,Math.floor(bin+3.5*bins))
      const weights = new Float64Array(end-first+1)
      let power = 0
      for (let i = first; i <= end; ++i) {
        const u = (i-bin)/bins
        const w = norm*(Math.abs(Math.abs(u)-1)<1e-6 ? .5 : sinc(u)/(1-u*u))
        weights[i-first] = w
        power += w*w
      }
      const phase = turn*(p.phase - offset*p.hz/rate)
      const right = phase + turn*p.offset
      const l = Math.sqrt(p.l), r = Math.sqrt(p.r)
      const prior = [l*Math.cos(phase), -l*Math.sin(phase), r*Math.cos(right), -r*Math.sin(right)]
      if (p.direction) {
        const [x,y] = p.direction
        for (let c = 0; c < 2; ++c) {
          const z = prior[c]*x + prior[c+2]*y
          prior[c] = z*x
          prior[c+2] = z*y
        }
      }
      factors.push({p, first, weights, power, prior, value:[0,0,0,0]})
    }
    // When long windows already resolved close pitches, initialize with
    // those complex gains. Correct only the remaining local error. A
    // short window alone cannot distinguish a pair less than 1 Hz apart.
    if (refinePrior) {
      for (const {first, weights, prior, value} of factors) {
        for (let c = 0; c < 4; ++c) {
          const start = first*4+c
          value[c] = prior[c]
          for (let j = 0; j < weights.length; ++j) complex[start+4*j] -= weights[j]*value[c]
        }
      }
    }
    const penalty = detuned ? .03 : refinePrior ? .08 : .025
    const passes = detuned ? 8 : refinePrior ? 5 : 4
    for (let pass = 0; pass < passes; ++pass) {
      for (const {p, first, weights, power, prior, value} of factors) {
        // Close voices can excite the same bins. When a stable pan is
        // known, solve for one gain in that direction across both ears.
        if (p.direction) {
          const [x,y] = p.direction
          for (let c = 0; c < 2; ++c) {
            const start = first*4+c
            let sum = 0
            for (let j = 0; j < weights.length; ++j) {
              const k = start+4*j
              sum += weights[j]*(x*complex[k]+y*complex[k+2])
            }
            const delta = (prior[c]-value[c])*x+(prior[c+2]-value[c+2])*y
            const step = (sum+penalty*delta)/(power+penalty)
            const l = x*step, r = y*step
            for (let j = 0; j < weights.length; ++j) {
              complex[start+j*4] -= l*weights[j]
              complex[start+j*4+2] -= r*weights[j]
            }
            value[c] += l
            value[c+2] += r
          }
          continue
        }
        for (let c = 0; c < 4; ++c) {
          let sum = 0
          const start = first*4+c
          for (let j = 0; j < weights.length; ++j) sum += weights[j]*complex[start+4*j]
          const step = (sum+penalty*(prior[c]-value[c]))/(power+penalty)
          for (let j = 0; j < weights.length; ++j) complex[start+4*j] -= weights[j]*step
          value[c] += step
        }
      }
    }
    for (const {p,value:[a,b,c,d]} of factors) {
      p.l = a*a+b*b
      p.r = c*c+d*d
      p.energy = p.l+p.r
      const la = Math.atan2(-b,a)/turn, ra = Math.atan2(-d,c)/turn
      const single = Math.min(p.l,p.r) < 1e-9*p.energy
      const phase = (single && p.r > p.l ? ra : la)+offset*p.hz/rate
      p.phase = phase - Math.round(phase)
      p.offset = single ? 0 : ra-la-Math.round(ra-la)
    }
    const result = new Float64Array(3*cells)
    for (let k = 1; k <= last; ++k) {
      const a = complex[4*k], b = complex[4*k+1], c = complex[4*k+2], d = complex[4*k+3]
      const j = 3*band[k]
      result[j] += a*a+b*b
      result[j+1] += c*c+d*d
      result[j+2] += a*c+b*d
    }
    return result
  }

  // Remove the main lobes of tracked peaks. Keep the three entries of
  // each residual stereo covariance together, including negative values.
  function residual(peaks) {
    mask.fill(0)
    for (const peak of peaks) {
      const bin = peak.hz/hz
      const lower = Math.max(1,Math.ceil(bin-2.25*bins)), upper = Math.min(last,Math.floor(bin+2.25*bins))
      for (let i = lower; i <= upper; i++) {
        const u = Math.abs(i-bin)/bins
        const value = Math.abs(u-1) < 1e-6 ? .5 : sinc(u)/(1-u*u)
        mask[i] += 1.07 * peak.energy * value*value / (1.5*bins)
      }
    }
    const result = new Float64Array(cells * 3)
    for (let i = 1; i <= last; ++i) {
      if (power[i] <= mask[i]) continue
      const scale = 1 - mask[i]/power[i]
      const j = 3*band[i]
      result[j] += scale*data[3*i]
      result[j+1] += scale*data[3*i+1]
      result[j+2] += scale*data[3*i+2]
    }
    return result
  }
  return measure
}

// Resolve groups of stationary tones that beat inside one short-window bin.
// Require supporting energy in the current frame. A distant hit in the long
// window must never make a note appear in an earlier rest.
function refine(frame, slow, limit, floor = 0) {
  const groups = []
  for (const peak of slow.peaks.filter(p => p.hz > floor && p.hz <= limit && p.contrast > 18).sort((a,b) => a.hz-b.hz)) {
    const last = groups.at(-1)
    if (last && peak.hz - last.high < 3.3*frame.width) {
      last.peaks.push(peak)
      last.high = peak.hz
      last.energy += peak.energy
    } else groups.push({low:peak.hz, high:peak.hz, energy:peak.energy, peaks:[peak]})
  }

  let peaks = frame.peaks
  for (const group of groups) {
    const near = p => p.hz >= group.low - 1.4*frame.width && p.hz <= group.high + 1.4*frame.width
    const matching = peaks.filter(near)
    const amount = matching.reduce((s,p) => s+p.energy,0)
    if (amount > 2.6*group.energy) continue
    if (matching.length === 1 && group.peaks.length === 1 &&
      (matching[0].hz > 130 || frame.ratio > .78)) continue
    if (matching.length && group.low > 130) {
      // A moving tone has sidebands in a long window. A strong short
      // measurement already accounts for these unless the slower view
      // exposes voices at distinct stereo positions.
      if (group.peaks.length <= matching.length) continue
      const pans = group.peaks.map(p => (p.r-p.l)/p.energy)
      if (Math.max(...pans)-Math.min(...pans) < .25 && frame.ratio > .75) continue
    }
    const nearby = frame.local(group.low - frame.width*1.65, group.high + frame.width*1.65)
    if (group.energy > nearby*2.2 || group.energy < nearby*.26 || group.energy < .00005*frame.total) continue
    peaks = peaks.filter(p => !near(p)).concat(group.peaks)
  }
  return peaks
}

export function scan(left, right, rate, grid, peak) {
  const factor = Math.max(1, Math.floor(rate/11000))
  const body = analyzer(left,right,rate,.072)
  const quick = analyzer(left,right,rate,.024)
  let bass, middle, fast, transient, lowLeft, lowRight
  const duration = left.length / rate
  const frames = []
  for (const g of grid) {
    const center = g.t*left.length
    let strike = g.elapsed < 24
    let frame = body(center, strike)
    if (!frame.total || frame.total < 1e-10*peak) {
      frames.push({...g, total: 0, partials: [], residual: new Float64Array(3*cells)})
      continue
    }
    // A saw, pulse or tremolo can trigger the contact detector on
    // each period. Before zooming into a single edge, look for a
    // consistent family of resolved modes in a slower view.
    let steady = false
    const lowCycle = strike && frame.peaks[0]?.hz < 86
    if (duration >= .29 && (frame.ratio < .42 || lowCycle) && frame.local(18,3900) > .82*frame.total) {
      lowLeft ??= decimate(left,factor)
      lowRight ??= decimate(right,factor)
      middle ??= analyzer(lowLeft,lowRight,rate/factor,.29,4600)
      const mid = middle(center/factor)
      if (mid.ratio > .73 && mid.total > .52*frame.total && mid.total < 2.1*frame.total &&
          (mid.peaks.length >= 4 || (mid.ratio > .91 && mid.peaks[0]?.hz < 110))) {
        frame = mid
        strike = false
        steady = true
      }
    }
    const primary = frame.peaks[0]
    const solo = primary?.hz > 220 && primary.energy > .60*frame.total
    if (!steady && (strike || solo || frame.ratio < .93)) {
      const short = quick(center, strike)
      const complex = !g.fast && frame.ratio < .16 && short.ratio < .2 && !strike
      const better = short.peaks[0]?.hz > (short.ratio > .82 ? 72 : 115) &&
        short.ratio > frame.ratio+.11 && short.ratio > .38
      if (better || (solo && short.ratio > frame.ratio-.005 &&
        Math.abs(short.peaks[0]?.hz - primary.hz) < 55) || (strike && (g.fast || (frame.ratio < .45 && frame.high > .35*frame.total)))) frame = short
      if (complex && frame.high > .40*frame.total) frame = short
      if ((!complex || duration < .5) && ((g.fast && g.elapsed < 10) || (frame.ratio < .91 && frame.high > .45*frame.total))) {
        fast ??= analyzer(left,right,rate,.009)
        const micro = fast(center, strike)
        if ((micro.ratio > .58 && micro.ratio > frame.ratio+.08 && micro.peaks[0]?.hz > 250) ||
          (g.fast && g.elapsed < 5 && frame.ratio < .45)) frame = micro
        if ((strike || micro.ratio > .3) && frame.ratio < .93) {
          transient ??= analyzer(left,right,rate,.0045)
          const snap = transient(center, g.fast)
          if (snap.ratio > .74 && snap.ratio > frame.ratio+.08 && snap.peaks[0]?.hz > 750) frame = snap
        }
      }
    }
    let partials = frame.peaks
    if (!strike && !steady && duration >= .15 && frame.ratio < .98 && frame.low > .025*frame.total) {
      lowLeft ??= decimate(left,factor)
      lowRight ??= decimate(right,factor)
      if (frame.local(15,155) > .025*frame.total) {
        bass ??= analyzer(lowLeft,lowRight,rate/factor,.205,1940)
        const low = bass(center/factor)
        if (low.ratio > .32) partials = refine(frame, low, 145)
      }
      if (duration >= .22 && frame.high > .02*frame.total && frame.ratio > .12) {
        middle ??= analyzer(lowLeft,lowRight,rate/factor,.29,4600)
        const mid = middle(center/factor)
        if (mid.ratio > .35) partials = refine({...frame,peaks:partials}, mid, 4050, 145)
      }
    }
    partials.sort((a,b) => b.energy-a.energy)
    partials = partials.slice(0, tones)
    const residual = partials.length > 1 && frame.width < 20 ?
      frame.solve(partials, frame.center) : frame.residual(partials)
    frames.push({...g, total: frame.total, partials, residual, steady})
  }
  return frames
}
