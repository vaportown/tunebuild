// SPDX-License-Identifier: MIT
// Resolve detuned oscillators that move independently, even in mono. A
// voice has one changing phase, shared by its harmonics, but each partial
// has its own stereo gains, phase offset, and slow changes in level.
import {observe,separate,spread,stereoPair} from './duet.mjs'
import {cells} from './residual.mjs'
import {partialLimit} from './detail.mjs'

const turn = 2*Math.PI
const clamp = (v,a,b) => Math.max(a,Math.min(b,v))
const square = x => x*x
const vector = n => new Float64Array(n)

// Each overtone gives a finer estimate of the fundamental. A strong
// vibrato sideband can mask the fundamental, so count distinct orders
// that agree, and give each order at most one vote.
function identify(peaks,resolution) {
  let center = peaks[0]?.hz
  if (!(center >= 36 && center < 1800 && peaks.length >= 8)) return
  // The loudest voice can sit at one edge of a wide stack. Center the
  // search on the cluster to keep high orders on the correct harmonic.
  const near = peaks.slice(0,60).filter(p=>p.peak>.1*peaks[0].peak && Math.abs(p.hz-center)<.13*center)
  const range = near.map(p=>p.hz)
  center = .5*(Math.min(...range)+Math.max(...range))
  const span = clamp(center*.1,3,19)
  const votes = []
  for (const p of peaks.slice(0,350)) {
    const h = Math.max(1,Math.round(p.hz/center))
    const root = p.hz/h
    if (h > 16 || Math.abs(root-center) >= span) continue
    const strength = p.peak/peaks[0].peak*h**1.7
    if (strength >= .0025) votes.push({h,root,w:Math.min(1,strength**.43),width:.30*resolution/h+.0008})
  }
  if (votes.length < 8) return
  const weight = (v,f) => Math.abs(v.root-f) > 5*v.width ? 0 : v.w*Math.exp(-.5*square((v.root-f)/v.width))
  const ranks = vector(17), candidates = []
  for (const {root} of votes) {
    ranks.fill(0)
    for (const v of votes) ranks[v.h] = Math.max(ranks[v.h],weight(v,root))
    let sum = 0, hits = 0
    for (let h = 1; h <= 16; ++h) {
      sum += Math.min(.8,ranks[h])
      if (ranks[h] > .17) ++hits
    }
    sum *= .45+.55*Math.min(1,4*ranks[1])
    sum *= .68+.32*Math.min(1,1.4*(ranks[2]+ranks[3]))
    const score = sum+.5*ranks[1]+.53*ranks[2]+.25*ranks[3]
    if (score >= 1.2 && hits >= 5) candidates.push({root,score,hits})
  }
  const picked = []
  candidates.sort((a,b)=>b.score-a.score)
  for (const candidate of candidates) {
    if (candidate.score < .29*candidates[0].score) break
    if (candidate.hits < .48*candidates[0].hits) continue
    let f = candidate.root
    if (picked.some(x=>Math.abs(f-x)<.75*resolution+.001)) continue
    for (let i = 0; i < 4; ++i) {
      let num = 0, den = 0
      for (const v of votes) {
        const w = weight(v,f)*v.h**1.35
        num += v.root*w
        den += w
      }
      if (den) f = num/den
    }
    if (!picked.some(x=>Math.abs(f-x)<.75*resolution)) picked.push(f)
    if (picked.length > 13) return
  }
  if (picked.length < 2 || Math.max(...picked)>1.15*Math.min(...picked)) return
  picked.sort((a,b)=>a-b)
  if (picked.length >= 6 && picked.length < 13) {
    const gaps = picked.slice(1).map((v,i)=>v-picked[i])
    const regular = gaps.toSorted((a,b)=>a-b)
    const unit = regular[gaps.length>>1]
    // One vibrato sideband can split a single interval in an otherwise
    // regular stack. Require agreement of all the remaining intervals.
    if (regular[1] < .74*unit && regular[2] > .78*unit && regular.at(-1) < 1.22*unit) {
      const i = gaps.findIndex(v=>v<.74*unit)
      const size = gaps[i]+gaps[i+1]
      if (Math.abs(size/unit-1)<.19) return picked.toSpliced(i+1,1)
    }
    const steps = gaps.map(g=>Math.round(g/unit))
    const size = 1+steps.reduce((s,n)=>s+n)
    if (size > picked.length && size <= 13 && gaps.every((g,i)=>steps[i] && Math.abs(g/unit-steps[i]) < .16)) {
      const completed = [picked[0]]
      for (const [i,n] of steps.entries()) {
        for (let j = 1; j <= n; ++j) completed.push(picked[i]+gaps[i]*j/n)
      }
      return completed
    }
  }
  return picked
}

// Store the lower triangle as rows with the diagonal first. The phase
// solve couples each observation only to its two immediate neighbors.
// Keeping this bandwidth avoids a dense matrix over the whole take.
class System {
  constructor(n,width=n,columns=1) {
    this.n = n
    this.width = width
    this.columns = columns
    this.a = vector(n*width)
    this.b = vector(n*columns)
  }
  clear() { this.a.fill(0); this.b.fill(0) }
  solve() {
    const {a,b,n,width:w,columns:c} = this
    for (let i = 0; i < n; ++i) {
      const lo = Math.max(0,i+1-w)
      for (let j = lo; j <= i; ++j) {
        let v = a[i*w+i-j]
        for (let k = lo; k < j; ++k) v -= a[i*w+i-k]*a[j*w+j-k]
        if (j === i && !(v > 0)) return false
        a[i*w+i-j] = j === i ? Math.sqrt(v) : v/a[j*w]
      }
      for (let col = 0; col < c; ++col) {
        let v = b[i*c+col]
        for (let j = lo; j < i; ++j) v -= a[i*w+i-j]*b[j*c+col]
        b[i*c+col] = v/a[i*w]
      }
    }
    for (let i = n-1; i >= 0; --i) {
      const hi = Math.min(n,i+w)
      for (let col = 0; col < c; ++col) {
        let v = b[i*c+col]
        for (let j = i+1; j < hi; ++j) v -= a[j*w+j-i]*b[j*c+col]
        b[i*c+col] = v/a[i*w]
      }
    }
    return true
  }
}

// Estimate the initial complex amplitude of each voice in each channel.
// The two channels share the same matrix. Its complex entries expand to
// 2-by-2 blocks of a symmetric positive definite system.
function amplitudes(band,basis,k,system) {
  const {samples,gain,coefficients} = band
  const {a,b,width} = system
  system.clear()
  for (let t = 0; t < samples.length/4; ++t) {
    const l = samples[4*t], m = samples[4*t+1], r = samples[4*t+2], s = samples[4*t+3]
    for (let i = 0; i < k; ++i) {
      const at = t*k+i
      const x = basis[2*at]*gain[at], y = basis[2*at+1]*gain[at]
      b[4*i] += x*l+y*m
      b[4*i+1] += x*r+y*s
      b[4*i+2] += x*m-y*l
      b[4*i+3] += x*s-y*r
      for (let j = 0; j <= i; ++j) {
        const col = t*k+j
        const u = basis[2*col]*gain[col], v = basis[2*col+1]*gain[col]
        const real = x*u+y*v, imag = x*v-y*u
        const pos = 2*i*width+2*(i-j)
        a[pos] += real
        a[pos+width] += real
        if (i !== j) {
          a[pos-1] -= imag
          a[pos+width+1] += imag
        }
      }
    }
  }
  for (let i = 0; i < width; ++i) a[i*width] += .001*samples.length/4
  if (!system.solve()) return false
  for (let i = 0; i < k; ++i) {
    coefficients[4*i] = b[4*i]
    coefficients[4*i+1] = b[4*i+2]
    coefficients[4*i+2] = b[4*i+1]
    coefficients[4*i+3] = b[4*i+3]
  }
  return true
}

function response(coef,phase,out,t,k,gain) {
  for (let i = 0; i < k; ++i) {
    const slot = t*k+i, q = 4*i
    const a = gain ? gain[slot] : 1
    const x = phase[2*slot]*a, y = phase[2*slot+1]*a
    out[q] = x*coef[q]-y*coef[q+1]
    out[q+1] = y*coef[q]+x*coef[q+1]
    out[q+2] = x*coef[q+2]-y*coef[q+3]
    out[q+3] = y*coef[q+2]+x*coef[q+3]
  }
}
function dot(x,i,y,j) {
  return x[i]*y[j]+x[i+1]*y[j+1]+x[i+2]*y[j+2]+x[i+3]*y[j+3]
}

// Separate slow timbre changes from phase modulation. Expand each
// partial's level in low-order cosines times a shared envelope. Products
// of cosines are sums of cosines so each pair needs only 2*order+1 sums.
function levels(band,basis,env,k,table,values,system,sums,power,penalty) {
  const {coefficients,gain,samples} = band
  const {a,b,n} = system
  const q = n/k, width = 2*q-1, count = env.length
  sums.fill(0)
  system.clear()
  for (let t = 0; t < count; ++t) {
    response(coefficients,basis,values,t,k)
    for (let i = 0; i < k; ++i) {
      const r = dot(values,4*i,samples,4*t)*env[t]
      for (let m = 0; m < q; ++m) b[i*q+m] += r*table[t*width+m]
      for (let j = 0; j <= i; ++j) {
        const w = dot(values,4*i,values,4*j)*env[t]*env[t]
        const pos = (i*k+j)*width
        for (let m = 0; m < width; ++m) sums[pos+m] += w*table[t*width+m]
      }
    }
  }
  for (let i = 0; i < k; ++i) {
    const scale = penalty*count*(dot(coefficients,4*i,coefficients,4*i)+.004*power)
    for (let m = 0; m < q; ++m) {
      const row = i*q+m
      for (let j = 0; j <= i; ++j) {
        const pos = (i*k+j)*width
        for (let l = 0; l < (i === j ? m+1 : q); ++l) {
          a[row*n+row-j*q-l] = .5*(sums[pos+m+l]+sums[pos+Math.abs(m-l)])
        }
      }
      a[row*n] += scale*(.05+(m/(q-1))**4)
      if (!m) b[row] += scale*.05
    }
  }
  if (!system.solve()) return false
  for (let t = 0; t < count; ++t) {
    for (let i = 0; i < k; ++i) {
      let value = 0
      for (let m = 0; m < q; ++m) value += table[t*width+m]*b[i*q+m]
      gain[t*k+i] = clamp(value*env[t],0,4)
    }
  }
  return true
}

// A phase change rotates a partial by its harmonic order times the
// change in the fundamental. Accumulate a Gauss-Newton update from the
// two complex residuals. Introduce higher orders as the pitch settles.
function gradient(band,basis,k,values,system,level,corner) {
  const {coefficients,gain,samples,h} = band
  const {a,b,width:w} = system
  const weight = 1/(1+(h/corner)**5)
  let error = 0
  for (let t = 0; t < samples.length/4; ++t) {
    response(coefficients,basis,values,t,k,gain)
    let u = 0, v = 0, x = 0, y = 0
    for (let i = 0; i < 4*k; i += 4) {
      u += values[i]
      v += values[i+1]
      x += values[i+2]
      y += values[i+3]
    }
    level[2*t] += u*samples[4*t]+v*samples[4*t+1]+x*samples[4*t+2]+y*samples[4*t+3]
    level[2*t+1] += u*u+v*v+x*x+y*y
    u -= samples[4*t]
    v -= samples[4*t+1]
    x -= samples[4*t+2]
    y -= samples[4*t+3]
    error += u*u+v*v+x*x+y*y
    for (let i = 0; i < k; ++i) {
      const row = t*k+i
      b[row] += h*weight*(values[4*i+1]*u-values[4*i]*v+values[4*i+3]*x-values[4*i+2]*y)
      for (let j = 0; j <= i; ++j) a[w*row+i-j] += h*h*weight*dot(values,4*i,values,4*j)
    }
  }
  return error
}

// Penalize the second difference of the phase. A straight line (a
// stationary pitch) costs nothing. Near a soft attack, the neighboring
// observations keep the extrapolated starting phase from wandering.
function advance(theta,k,system,power,dt,smoothness) {
  const {a,b,n,width:w} = system
  for (let t = 0; t < n; t += k) {
    let trace = 0
    for (let i = 0; i < k; ++i) trace += a[(t+i)*w]
    const damping = .001*power+.07*trace/k
    for (let i = 0; i < k; ++i) a[(t+i)*w] += damping
  }
  const steady = smoothness*power/k*(.006/dt)**4
  // Transposition scales the change since the *first* phase. In a
  // crowded attack, a brief pitch error there can shift an entire voice
  // at every other key. Tie its onset to the motion of the early body.
  let edge = k >= 5 ? 500*power/k : 0
  const fade = Math.exp(-dt/(k*.16))
  for (let i = 0; i < n-2*k; ++i) {
    const weight = steady+edge
    edge *= fade
    const penalty = weight*(theta[i]-2*theta[i+k]+theta[i+2*k])
    b[i] -= penalty
    b[i+k] += 2*penalty
    b[i+2*k] -= penalty
    a[i*w] += weight
    a[(i+k)*w] += 4*weight
    a[(i+2*k)*w] += weight
    a[(i+k)*w+k] -= 2*weight
    a[(i+2*k)*w+k] -= 2*weight
    a[(i+2*k)*w+2*k] += weight
  }
  if (!system.solve()) return false
  for (let i = 0; i < n; ++i) theta[i] += .72*clamp(b[i],-.21,.21)
  return true
}

function initial(tracks,count,dt) {
  const power = vector(count)
  for (const {samples} of tracks) {
    for (let i = 0; i < count; ++i) power[i] += dot(samples,4*i,samples,4*i)
  }
  const env = vector(count).fill(1)
  for (const sign of [1,-1]) {
    const at = j => sign === 1 ? j : count-1-j
    const mean = seconds => {
      const n = clamp(Math.round(seconds/dt),2,count)
      let total = 0
      for (let i = 0; i < n; ++i) total += power[at(i)]
      return total/n
    }
    if (mean(.022) < .05*mean(.35)) {
      for (let i = 0; i < count; ++i) env[at(i)] *= 1-Math.exp(-8*Math.max(.005,i*dt))
    }
  }
  return env
}

function adjust(env,level,tracks,k,power,dt) {
  const sigma = .011/dt, radius = Math.round(4*sigma)
  const kernel = Float64Array.from({length:radius+1},(_,i)=>Math.exp(-.5*square(i/sigma)))
  const eps = power*.0005
  for (let t = 0; t < env.length; ++t) {
    let sum = 0, weight = 0
    for (let j = Math.max(0,t-radius); j <= Math.min(env.length-1,t+radius); ++j) {
      const w = kernel[Math.abs(t-j)]
      sum += w*(level[2*j]+eps)/(level[2*j+1]+eps)
      weight += w
    }
    const next = clamp(env[t]*clamp(sum/weight,.45,2.4),.001,2)
    for (const {gain} of tracks) {
      for (let i = 0; i < k; ++i) gain[t*k+i] *= next/env[t]
    }
    env[t] = next
  }
}

// For two distinct directions, solve for both amplitudes at each
// observation. Near coincident phases use the last estimate as a
// prior. A clipping or filter change can affect only one side, so do
// one last pass per channel once the pitches have settled.
function pairLevels(band,phase,values,power,final) {
  const {coefficients,samples,gain} = band
  if (final) band.sides ??= vector(gain.length*2)
  for (let t = 0; t < samples.length/4; ++t) {
    response(coefficients,phase,values,t,2)
    const width = final ? 2 : 4
    for (let offset = 0; offset < 4; offset += width) {
      let aa = 0, ab = 0, bb = 0, a = 0, b = 0
      for (let i = offset; i < offset+width; ++i) {
        const x = values[i], y = values[4+i]
        aa += x*x
        ab += x*y
        bb += y*y
        a += x*samples[4*t+i]
        b += y*samples[4*t+i]
      }
      const lambda = .005*(aa+bb+.001*power)
      aa += lambda
      bb += lambda
      a += lambda*gain[2*t]
      b += lambda*gain[2*t+1]
      const det = aa*bb-ab*ab
      const index = final ? 4*t+offset : 2*t
      const out = final ? band.sides : gain
      out[index] = clamp((a*bb-b*ab)/det,.001,6)
      out[index+1] = clamp((b*aa-a*ab)/det,.001,6)
    }
  }
}

function refine({tracks,total},angles,k,count,duration,duet = false) {
  const dt = duration/(count-1), power = total/count
  const order = Math.min(8,Math.ceil(1.18*duration))
  const env = initial(tracks,count,dt)
  const table = vector(count*(2*order+1))
  for (let i = 0; i < count; ++i) {
    for (let j = 0; j <= 2*order; ++j) table[i*(2*order+1)+j] = Math.cos(Math.PI*j*i/(count-1))
  }
  for (const band of tracks) {
    band.coefficients = vector(4*k)
    band.gain = Float64Array.from({length:count*k},(_,i)=>env[Math.floor(i/k)])
  }
  const stereo = new System(2*k,2*k,2)
  const volume = new System(k*(order+1))
  const shifts = new System(count*k,2*k+1)
  const phase = vector(2*count*k), values = vector(4*k)
  const sums = vector(k*k*(2*order+1)), level = vector(2*count)
  // With many near-coincident voices the beating of one can explain
  // another's vibrato. Anchor the phase curvature and individual levels
  // tightly at first. Relax the constraints once their pitches settle.
  const dense = k >= 5
  const limit = duet ? 24 : dense ? 60 : 38
  for (let step = 0; step <= limit; ++step) {
    const strength = dense ? clamp((44-step)/19,0,1) : 0
    const corner = dense ? 1.7+.3*step : 2+.85*step
    const penalty = .02+.16*strength
    shifts.clear()
    level.fill(0)
    let loss = 0
    for (const band of tracks) {
      for (let j = 0; j < angles.length; ++j) {
        const x = angles[j]*band.h
        phase[2*j] = Math.cos(x)
        phase[2*j+1] = Math.sin(x)
      }
      if (!amplitudes(band,phase,k,stereo)) return
      if (duet) {
        pairLevels(band,phase,values,power,false)
        if (!amplitudes(band,phase,k,stereo)) return
        if (step >= 18) pairLevels(band,phase,values,power,true)
      } else if (!(step%2)) {
        if (!levels(band,phase,env,k,table,values,volume,sums,power,penalty)) return
        if (!amplitudes(band,phase,k,stereo)) return
      }
      loss += gradient(band,phase,k,values,shifts,level,corner)
    }
    // A second, unrelated instrument or a moving filter can break the
    // shared-phase model. Fall back to the independent spectral tracks.
    if (step === 7 && loss > .17*total) return
    if (step === 18 && loss > .0625*total) return
    if (step >= 18 && loss < (dense ? .000004 : .0001)*total) return true
    if (step === limit) return loss < (dense ? .004 : .0225)*total
    const smoothness = step ? .06+240*strength**2 : 0
    if (!advance(angles,k,shifts,power,dt,smoothness)) return
    if (!duet && step >= (dense ? 8 : 3)) adjust(env,level,tracks,k,power,dt)
  }
}

// Keep one continuous carrier per voice, including when it fades to
// silence. Each overtone follows that carrier at every key and speed.
// Spend the remaining slots on the strongest audible harmonics.
function tracksFor({tracks},angles,base,k,count,duration) {
  const dt = duration/(count-1)
  const frames = Array.from({length:count},(_,i)=>({
    t:Math.round(i*65535/(count-1))/65535, slots:[], residual:vector(3*cells), total:0, weight:1/count,
  }))
  const candidates = [], orders = [], carriers = []
  let sum = 0
  for (const {h,gain,sides,coefficients:a} of tracks) {
    for (let i = 0; i < k; ++i) {
      const j = 4*i
      const l = square(a[j])+square(a[j+1]), r = square(a[j+2])+square(a[j+3])
      const rp = Math.atan2(a[j+3],a[j+2])/turn
      const phase = l ? Math.atan2(a[j+1],a[j])/turn : rp
      let energy = 0
      for (let t = 0; t < count; ++t) energy += square(gain[t*k+i])*(l+r)
      candidates.push({h,i,phase,offset:r ? rp-phase : 0,gain,sides,l,r,energy})
      sum += energy
    }
  }
  candidates.sort((a,b) => a.h === 1 || b.h === 1 ? a.h-b.h : b.energy-a.energy)
  for (const {h,i,phase,offset,gain,sides,l,r,energy} of candidates.slice(0,partialLimit)) {
    if (h > 1 && energy < .000001*sum) break
    carriers.push(i)
    orders.push(h === 1 ? 0 : h)
    for (let t = 0; t < count; ++t) {
      const start = Math.max(0,t-1), end = Math.min(count-1,t+1)
      const delta = angles[end*k+i]-angles[start*k+i]
      const hz = h*(base+delta/(turn*(end-start)*dt))
      const left = l*square(sides ? sides[4*t+i] : gain[t*k+i])
      const right = r*square(sides ? sides[4*t+2+i] : gain[t*k+i])
      const f = frames[t]
      const position = phase+h*(base*t*dt+angles[t*k+i]/turn)+(f.t*duration-t*dt)*hz
      f.slots.push({hz:clamp(hz,16,20000),l:left,r:right,phase:position-Math.round(position),
        offset,energy:left+right})
      f.total += left+right
    }
  }
  return {frames,count:orders.length,orders,carriers}
}

export function choir(left,right,rate,peaks) {
  const duration = left.length/rate
  if (duration < 1 || duration > 8 || left.length > 524288) return
  const roots = identify(peaks,1/duration)
  if (!roots) return
  const k = roots.length, base = roots.reduce((a,b)=>a+b)/k
  const count = Math.min(990,Math.round(duration*180)+1)
  const data = observe(left,right,rate,base,count,16)
  if (!data || data.tracks.length < 5) return
  const angles = vector(k*count)
  for (let t = 0; t < count; ++t) {
    for (let i = 0; i < k; ++i) angles[t*k+i] = turn*(roots[i]-base)*t*duration/(count-1)
  }
  if (refine(data,angles,k,count,duration)) return tracksFor(data,angles,base,k,count,duration)
  const pair = stereoPair(data,count)
  if (pair && refine(data,pair,2,count,duration)) return tracksFor(data,pair,base,2,count,duration)
}

// A stereo pair can survive even when both fundamentals and their
// harmonics merge into single peaks. Follow the local pitch estimate
// rather than assuming that the strongest peak is the first harmonic.
export function duet(left,right,rate,guide) {
  const pitch = guide.map(p=>p.hz).sort((a,b)=>a-b)
  const base = pitch[pitch.length>>1]
  if (!(base >= 44 && base <= 1500)) return
  const edge = Math.floor(.1*pitch.length)
  if (pitch[pitch.length-1-edge]-pitch[edge] > .1*base) return
  const duration = left.length/rate
  const count = Math.min(2048,1+Math.ceil(duration*160))
  const data = observe(left,right,rate,base,count,32)
  if (!data) return
  const angles = separate(data,count)
  const coherent = angles && refine(data,angles,2,count,duration,true)
  const layers = spread(data,base,count,duration,coherent)
  if (layers) return layers
  if (coherent) return tracksFor(data,angles,base,2,count,duration)
}
