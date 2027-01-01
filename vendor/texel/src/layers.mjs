// SPDX-License-Identifier: MIT
import {tones, trackLimit} from './detail.mjs'
import {transform} from './fft.mjs'
import {cells, cell} from './residual.mjs'
import {analyzer} from './spectrum.mjs'
import {unison, directions} from './unison.mjs'
import {choir} from './choir.mjs'

const turn = 2*Math.PI
const wrap = x => x - Math.round(x)
const clamp = (x,lo,hi) => Math.min(hi,Math.max(lo,x))

function times(duration, density, limit) {
  const n = Math.min(limit-1, Math.ceil(duration * density))
  return Array.from({length:n+1}, (_,i) => Math.round(65535*i/n)/65535)
}

// Gains are complex. Refer the phase to the left channel except when
// only the right one is audible. A negative offset wraps across zero.
function point(hz, angle, a, b, c, d, scale) {
  const l = scale*(a*a+b*b), r = scale*(c*c+d*d)
  const lp = Math.atan2(b,a)/turn, rp = Math.atan2(d,c)/turn
  const single = Math.min(l,r) < 1e-10*(l+r)
  return {hz, carrier:hz, phase:wrap(angle + (single && r>l ? rp : lp)),
    offset:single ? 0 : wrap(rp-lp), l, r, energy:l+r}
}

// A bin is an anchor, not a pitch estimate. Unwrap the phase change
// nearest to its center frequency. Weight each difference by how much
// of this partial was audible in the neighboring frame.
function frequencies(frames, duration) {
  for (const [i,f] of frames.entries()) {
    for (const [j,p] of f.slots.entries()) {
      if (!p) continue
      let sum = 0, mass = 0
      for (const n of [i-1,i+1]) {
        const q = frames[n]?.slots[j]
        if (!q || q.carrier !== p.carrier) continue
        const dt = (frames[n].t-f.t)*duration
        const w = Math.sqrt(q.l)+Math.sqrt(q.r)
        sum += w * wrap(q.phase-p.phase-p.carrier*dt)/dt
        mass += w
      }
      if (mass) p.hz = clamp(p.carrier+sum/mass,16,20000)
    }
  }
}

// A dense texture may have no isolated peaks. Use a bank of narrow
// overlapping Hann windows in frequency. Spacing is two cycles per
// analysis window. A sinusoid half way between two centers contributes
// half its amplitude to each, with both phases referred to the same time.
export function clusters(left, right, rate, {focused = false, strike = 0} = {}) {
  const duration = left.length/rate
  // For a moving source, trade the weakest partials for closer
  // measurements of the strongest ones. Keep the same byte budget.
  const capacity = focused ? 12 : tones
  // A hammer can leave a slowly ringing body after a few milliseconds.
  // A wider bin shortens the window. Sample the complex phase about
  // nine times per window so the attack doesn't bleed into the decay.
  const grid = strike ? times(duration,4.5*strike,trackLimit) :
    focused ? times(duration,45,trackLimit) : times(duration,60,512)
  const step = strike || (focused ? 18 : 17.5)
  const span = 2 ** Math.ceil(Math.log2(4*rate/step))
  const stride = Math.round(span*step/rate)
  const length = Math.floor(2*span/stride)
  const {re,im,n,compute} = transform(left,right,length)
  const skip = Math.round(stride*n/span)
  const spacing = skip*rate/n
  const end = Math.floor(Math.min(20000, .475*rate)/spacing)
  const scale = 2/(length*length)
  const spectra = grid.map(t => {
    const center = t*left.length
    const offset = (center-compute(center,true))/rate
    const complex = new Float64Array(4*(end+1)), power = new Float64Array(end+1)
    let total = 0
    for (let j = 1; j <= end; ++j) {
      const k = skip*j
      const a = re[k]+re[n-k], b = im[n-k]-im[k]
      const c = im[k]+im[n-k], d = re[k]-re[n-k]
      complex[j*4] = a
      complex[j*4+1] = b
      complex[j*4+2] = c
      complex[j*4+3] = d
      power[j] = scale*(a*a+b*b+c*c+d*d)
      total += power[j]
    }
    return {t, offset, complex, power, total}
  })
  const peak = Math.max(...spectra.map(f=>f.total))
  const radius = Math.max(1,Math.round((strike ? .013 : .073)*(grid.length-1)/duration))
  const voices = Array.from({length:capacity}, () => ({bin:0, idle:2}))
  const weights = new Float64Array(end+1)
  const owner = new Int16Array(end+1)
  let count = 0
  const frames = spectra.map(({t,offset,complex,total},index) => {
    // Rank over a neighborhood so that two crossing bands do not keep
    // displacing each other from the last oscillator.
    weights.fill(0)
    for (let i = Math.max(0,index-radius); i <= Math.min(grid.length-1,index+radius); ++i) {
      const w = 1 - Math.abs(i-index)/(radius+1)
      const power = spectra[i].power
      for (let j = 1; j <= end; ++j) weights[j] += w*power[j]
    }
    for (const {idle,bin} of voices) if (bin && !idle) weights[bin] *= 2
    const ranked = []
    for (let j = 1; j <= end; ++j) {
      if (j*spacing >= 16 && weights[j] > peak*1e-7) ranked.push(j)
    }
    ranked.sort((a,b) => weights[b]-weights[a])
    const wanted = new Set(ranked.slice(0,capacity))
    owner.fill(-1)
    for (const [i,v] of voices.entries()) {
      if (wanted.delete(v.bin)) { owner[v.bin] = i; v.idle = 0 }
      else v.idle++
    }
    const next = wanted.values()
    for (const [i,v] of voices.entries()) {
      if (v.idle <= 2) continue
      const bin = next.next().value
      if (!bin) break
      v.bin = bin
      owner[bin] = i
      v.idle = 0
      count = Math.max(count,i+1)
    }
    const slots = [], residual = new Float64Array(3*cells)
    for (let j = 1; j <= end; ++j) {
      const a = complex[j*4], b = complex[j*4+1], c = complex[j*4+2], d = complex[j*4+3]
      const hz = j*spacing
      if (owner[j] >= 0) slots[owner[j]] = point(hz,hz*offset,a,b,c,d,scale)
      else {
        const k = 3*cell(hz)
        residual[k] += scale*(a*a+b*b)
        residual[k+1] += scale*(c*c+d*d)
        residual[k+2] += scale*(a*c+b*d)
      }
    }
    // Neighboring Hann windows add coherently in the pitched layer.
    // For independent noise, compensate their mean squared overlap.
    for (let i = 0; i < cells; ++i) total += (residual[i*3]+residual[i*3+1])/3
    for (let i = 0; i < residual.length; ++i) residual[i] *= 4/3
    return {t,slots,total,residual,weight:1/grid.length}
  })
  frequencies(frames,duration)
  return {frames,count}
}

// Estimate the centers of sustained layers using the full observation.
// Two detuned voices may be less than three Hz apart. A contact or a
// wide sweep will not place enough energy in persistent modes.
function centers(left, right, rate) {
  // Pool overlapping observations of a long drone. The largest FFT
  // remains 2^20 bins, even when the input is half a minute of stereo.
  const length = Math.min(left.length, Math.round(8*rate), 524288)
  const intervals = Math.ceil(2*(left.length-length)/length)
  const {n,compute,re,im} = transform(left,right,length)
  const step = rate/n, last = Math.floor(Math.min(19999,.475*rate)/step)
  const sums = new Float64Array(last+1), power = new Float64Array(last+1)
  for (let i = 0; i <= intervals; ++i) {
    compute(length*.5 + i*(left.length-length)/Math.max(1,intervals))
    for (let k = 1; k <= last; ++k) {
      power[k] += re[k]**2+im[k]**2+re[n-k]**2+im[n-k]**2
    }
  }
  for (let k = 1; k <= last; ++k) sums[k] = sums[k-1]+power[k]
  const peaks = []
  const radius = Math.max(3, Math.round(.72/step))
  for (let k = Math.ceil(18/step); k < last; ++k) {
    const v = power[k]
    if (v < power[k-1] || v <= power[k+1] || v < 1e-6*sums[last]) continue
    const energy = (sums[Math.min(last,k+radius)]-sums[Math.max(0,k-radius)])/sums[last]
    if (energy < 1e-5) continue
    const a = Math.log(Math.max(1e-30,power[k-1])/v)
    const b = Math.log(Math.max(1e-30,power[k+1])/v)
    const hz = step*(k+clamp(.5*(a-b)/(a+b || 1),-.5,.5))
    peaks.push({hz,energy,peak:v})
  }
  peaks.sort((a,b) => b.peak-a.peak)
  const alternative = unison(peaks,power,sums,step,rate/length)
  const group = families(peaks,sums,step,rate/length)
  if (group?.length > 2) return {picks:group, layered:true, alternative, peaks}
  const picked = []
  for (const p of peaks) {
    if (picked.some(q => Math.abs(p.hz-q.hz) < Math.max(step*3.4,1.5*rate/length,q.peak > 2.35*p.peak ? 2.5 : .52))) continue
    picked.push(p)
    if (picked.length === tones) break
  }
  if (picked.length < 2 || picked.reduce((s,p)=>s+p.energy,0) < .54) {
    if (alternative) return {picks:[],alternative,peaks}
    return
  }
  return {picks:picked, layered:false, alternative, peaks}
}

// Vibrato can put several peaks around one pitch. In a layered sound,
// evidence at several harmonics is more useful than the rank of a
// single peak. Reserve independent oscillators for detuned families.
function families(peaks, sums, step, resolution) {
  const strongest = peaks[0]?.peak ?? 0
  const last = sums.length-1
  const span = Math.max(.3,1.75*resolution)
  function energy(hz, spread) {
    const lo = Math.max(0,Math.floor((hz-spread)/step))
    const hi = Math.min(last,Math.ceil((hz+spread)/step))
    return hi <= lo ? 0 : sums[hi]-sums[lo]
  }
  const roots = []
  for (const p of peaks) {
    if (p.peak < strongest*.027) break
    if (p.hz > 1800) continue
    let support = 0, count = 0
    for (let h = 2; h <= 8; ++h) {
      const ratio = energy(p.hz*h,span+.06*h)/p.peak
      if (ratio > .03) { ++count; support += Math.min(1,ratio*h) }
    }
    if (count < 2 || support < .55) continue
    const covered = roots.some(q => {
      const h = Math.round(p.hz/q.hz)
      const tolerance = h === 1 && q.peak > 2.8*p.peak ? 2.35 : 0
      return h > 0 && Math.abs(p.hz-h*q.hz) < Math.max(span+.075*h,tolerance)
    })
    if (!covered) roots.push(p)
  }
  if (roots.length < 2) return
  const ranked = []
  for (const p of roots) {
    const weight = p.peak**.7 * strongest**.3
    for (let h = 1; h <= 32; ++h) {
      const hz = p.hz*h
      if (hz > last*step) break
      const mass = energy(hz,span+.35*h)
      if (h > 1 && mass < p.peak*.08/h**1.5) continue
      const peak = Math.min(mass,3*weight/h**1.82)
      ranked.push({hz,peak,energy:peak/sums[last]})
    }
  }
  // Leave room for unrelated resonances between the harmonic families.
  for (const p of peaks.slice(0,tones)) {
    if (!ranked.some(q => Math.abs(q.hz-p.hz) < Math.max(6,.009*p.hz))) {
      ranked.push({...p,peak:p.peak*.37})
    }
  }
  ranked.sort((a,b) => b.peak-a.peak)
  const result = []
  for (const p of ranked) {
    if (!result.some(q => Math.abs(q.hz-p.hz) < Math.max(span*.72,.175))) result.push(p)
    if (result.length === tones) break
  }
  return result
}

// Demodulate a carrier once, then measure its complex envelope. Closely
// spaced modes use longer averaging windows to reject one another. Group
// the products into 1 ms intervals before applying the sliding window.
function follow(left,right,rate,hz,width,frames,index) {
  const size = Math.ceil(left.length*1000/rate)
  const a = new Float64Array(size), b = new Float64Array(size)
  const c = new Float64Array(size), d = new Float64Array(size)
  const dx = Math.cos(turn*hz/rate), dy = -Math.sin(turn*hz/rate)
  let x = 1, y = 0
  for (let i = 0, j = 0; i < size; ++i) {
    const end = Math.round((i+1)*left.length/size)
    let u = 0, v = 0, g = 0, h = 0
    for (; j < end; ++j) {
      u += x*left[j]
      v += y*left[j]
      g += x*right[j]
      h += y*right[j]
      const next = x*dx-y*dy
      y = x*dy+y*dx
      x = next
    }
    a[i] = u
    b[i] = v
    c[i] = g
    d[i] = h
  }
  const half = .5*width*rate*size/left.length
  for (const {t,slots} of frames) {
    const mid = t*size-.5
    const first = Math.max(0,Math.ceil(mid-half)), last = Math.min(size-1,Math.floor(mid+half))
    let u = 0, v = 0, g = 0, h = 0, sum = 0
    for (let k = first; k <= last; ++k) {
      const w = 1 + Math.cos(Math.PI*(mid-k)/half)
      u += w*a[k]
      v += w*b[k]
      g += w*c[k]
      h += w*d[k]
      sum += w
    }
    const scale = Math.SQRT2 * size/(left.length*sum)
    const angle = turn*t*left.length*hz/rate
    const cos = Math.cos(angle)*scale, sin = Math.sin(angle)*scale
    slots[index] = [cos*u-sin*v,sin*u+cos*v,cos*g-sin*h,sin*g+cos*h]
  }
}

function sinc(x) {
  return Math.abs(x) < 1e-6 ? 1 : Math.sin(Math.PI*x)/(Math.PI*x)
}

// Normalized response of a centered Hann window at a neighboring pitch.
// At either end of the source the available window is asymmetric. Keep
// its imaginary part or two close voices bleed into each other's attack.
function overlap(hz, width, t, duration) {
  const left = -Math.min(t,width/2), right = Math.min(duration-t,width/2)
  const span = right-left, center = (right+left)/2, w = 1/width
  const cos = Math.cos(turn*w*center), sin = Math.sin(turn*w*center)
  const u = Math.cos(turn*hz*center), v = Math.sin(turn*hz*center)
  const scale = 1/(1 + cos*sinc(w*span))
  const plus = .5*sinc((hz+w)*span), minus = .5*sinc((hz-w)*span)
  const a = scale*(sinc(hz*span) + cos*(plus+minus))
  const b = scale*sin*(plus-minus)
  return [u*a-v*b, v*a+u*b]
}

// Remove each carrier's contribution to the nearby measurements. A
// small penalty and a fixed pass count bound the solve at unison.
function separate(frames, picks, duration) {
  const adjacent = picks.map((p,i) => {
    const neighbors = []
    for (const [j,q] of picks.entries()) {
      if (j !== i && Math.abs(q.hz-p.hz)*p.width < 6) neighbors.push({j, hz:q.hz-p.hz})
    }
    return neighbors
  })
  for (const frame of frames) {
    const values = frame.slots.map(z => z.slice())
    const weights = adjacent.map((neighbors,i) => neighbors.map(({j,hz}) =>
      [j, ...overlap(hz,picks[i].width,frame.t*duration,duration)]))
    for (let step = 0; step < 4; ++step) {
      for (let i = 0; i < picks.length; ++i) {
        let [u,v,g,h] = frame.slots[i]
        for (const [j,a,b] of weights[i]) {
          const x = values[j]
          u -= x[0]*a - x[1]*b
          v -= x[1]*a + x[0]*b
          g -= x[2]*a - x[3]*b
          h -= x[3]*a + x[2]*b
        }
        const z = values[i]
        z[0] = u/1.02
        z[1] = v/1.02
        z[2] = g/1.02
        z[3] = h/1.02
      }
    }
    frame.slots = values.map(([a,b,c,d],i) => point(picks[i].hz,0,a,b,c,d,1))
  }
}

export function sustained(left,right,rate) {
  const found = centers(left,right,rate)
  if (!found) return
  const primary = found.picks.length ? sustainTracks(left,right,rate,found) : undefined
  const detuned = found.alternative && sustainTracks(left,right,rate,found.alternative,true)
  const ensemble = choir(left,right,rate,found.peaks)
  return {primary,detuned,ensemble}
}

function sustainTracks(left,right,rate,{picks,layered,pair},refined = false) {
  const duration = left.length/rate
  const grid = times(duration,90,trackLimit)
  const frames = grid.map(t => ({t,slots:[],weight:1/grid.length}))
  for (const [i,p] of picks.entries()) {
    let nearest = 2*p.hz
    for (const q of picks) {
      if (q !== p && q.energy > .0001*p.energy) nearest = Math.min(nearest,Math.abs(p.hz-q.hz))
    }
    p.width = clamp(2.1/nearest,.032,Math.min(5,duration))
    follow(left,right,rate,p.hz,p.width,frames,i)
  }
  separate(frames,picks,duration)
  if (pair) directions(frames,picks)
  frequencies(frames,duration)
  const measure = analyzer(left,right,rate,.033)
  for (const f of frames) {
    const body = measure(f.t*left.length)
    f.residual = body.solve(f.slots,body.center,true,refined)
    f.total = f.slots.reduce((s,p)=>s+p.energy,0)
    for (let j = 0; j < cells; ++j) f.total += f.residual[3*j]+f.residual[3*j+1]
  }
  frequencies(frames,duration)
  return {frames,count:picks.length,layered}
}
