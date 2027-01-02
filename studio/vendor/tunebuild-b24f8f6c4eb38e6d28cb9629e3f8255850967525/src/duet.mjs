// SPDX-License-Identifier: MIT
import {plan} from './fft.mjs'
import {cells} from './residual.mjs'

const turn = 2*Math.PI
const vector = n => new Float64Array(n)
const wrap = x => x-Math.round(x)

function cubic(data,i,t) {
  return -data[i-1]*t*(t-1)*(t-2)/6 + data[i]*(t+1)*(t-1)*(t-2)/2 -
    data[i+1]*t*(t+1)*(t-2)/2 + data[i+2]*t*(t+1)*(t-1)/6
}

// Demodulate a narrow interval around each harmonic. One stereo FFT
// serves all the intervals. Each inverse transform needs only enough
// samples for the bandwidth of one interval, even at a high host rate.
// Keep the middle half of each block to discard the circular overlap.
export function observe(left,right,rate,base,count,limit) {
  const {re,im,n,reverse,run} = plan(Math.floor(Math.log2(rate)))
  const low = plan(10)
  const spacing = rate/n, dt = left.length/(count-1)
  const span = Math.min(.46*base,.46*rate/dt,115)
  const width = .23*span
  const tracks = []
  for (let h = 1; h <= limit && h*base+span < Math.min(20000,.49*rate); ++h) {
    const hz = h*base
    const center = Math.round(hz/spacing)
    const bins = []
    for (let k = Math.ceil((hz-span)/spacing); k*spacing < hz+span; ++k) {
      const t = Math.min(1,(span-Math.abs(k*spacing-hz))/width)
      bins.push({k,index:low.reverse[(k-center)&(low.n-1)],gain:t*t*(3-2*t)/n})
    }
    tracks.push({h,hz,center,bins,samples:vector(4*count)})
  }
  // A bin starts a fresh phase in each block. Subtract the phase of
  // the same continuous carrier at the observation's absolute time.
  let first = 0
  for (let start = -n/4; first < count; start += n/2) {
    re.fill(0)
    im.fill(0)
    for (let i = Math.max(0,-start); i < Math.min(n,left.length-start); ++i) {
      re[reverse[i]] = left[start+i]
      im[reverse[i]] = right[start+i]
    }
    run()
    const last = Math.min(count,Math.ceil((start+.75*n)/dt))
    for (const {samples,bins,hz,center} of tracks) {
      for (let side = 0; side < 2; ++side) {
        low.re.fill(0)
        low.im.fill(0)
        for (const {k,index,gain} of bins) {
          low.re[index] = gain*(side ? im[k]+im[n-k] : re[k]+re[n-k])
          low.im[index] = gain*(side ? re[k]-re[n-k] : im[n-k]-im[k])
        }
        low.run()
        for (let t = first; t < last; ++t) {
          const time = (t*dt-start)/n
          const j = Math.floor(time*low.n), u = low.n*time-j
          const x = cubic(low.re,j,u), y = cubic(low.im,j,u)
          const angle = turn*(time*center-t*dt*hz/rate)
          const cos = Math.cos(angle), sin = Math.sin(angle)
          samples[4*t+2*side] = cos*x-sin*y
          samples[4*t+2*side+1] = sin*x+cos*y
        }
      }
    }
    first = last
  }
  let total = 0
  for (const band of tracks) {
    let power = 0
    for (const x of band.samples) power += x*x
    band.power = power
    total += power
  }
  while (tracks.length && tracks.at(-1).power < .00006*total) tracks.pop()
  if (total > 1e-14 && tracks.length >= 2) return {tracks,total}
}

// A pair may share a vibrato or occupy the same Fourier bin for an
// entire take. Project the two channels at a trial angle. Where one
// voice cancels, each surviving harmonic turns at a multiple of the
// fundamental phase. Its amplitude and initial phase are unrestricted.
function coherence({tracks,total},count) {
  const n = Math.min(250,count)
  const at = Uint32Array.from({length:n},(_,i)=>4*Math.floor((i+.5)*count/n))
  const x = vector(n), y = vector(n), c = vector(n), d = vector(n)
  const bands = tracks.slice(1,13)
  let weight = 0
  for (const b of bands) weight += Math.sqrt(b.power/total)
  const a = tracks[0].samples
  return theta => {
    const p = Math.sin(theta), q = -Math.cos(theta)
    for (let i = 0; i < n; ++i) {
      const j = at[i]
      const u = p*a[j]+q*a[j+2], v = p*a[j+1]+q*a[j+3]
      const s = 1/Math.sqrt(u*u+v*v+1e-24)
      c[i] = x[i] = s*u
      d[i] = y[i] = s*v
    }
    let sum = 0
    for (const {samples:z,power} of bands) {
      let re = 0, im = 0, level = 0
      for (let i = 0; i < n; ++i) {
        const j = at[i]
        const u = p*z[j]+q*z[j+2], v = p*z[j+1]+q*z[j+3]
        const next = x[i]*c[i]-y[i]*d[i]
        y[i] = x[i]*d[i]+y[i]*c[i]
        x[i] = next
        re += u*x[i]+v*y[i]
        im += v*x[i]-u*y[i]
        level += Math.sqrt(u*u+v*v)
      }
      sum += Math.sqrt(power/total)*(re*re+im*im)/Math.max(1e-30,level*level)
    }
    return sum/Math.max(.16,weight)
  }
}

function stereo(x) {
  let l = 0, r = 0, re = 0, im = 0
  for (let i = 0; i < x.length; i += 4) {
    l += x[i]*x[i]+x[i+1]*x[i+1]
    r += x[i+2]*x[i+2]+x[i+3]*x[i+3]
    re += x[i]*x[i+2]+x[i+1]*x[i+3]
    im += x[i]*x[i+3]-x[i+1]*x[i+2]
  }
  return {l,r,cross:re*re+im*im}
}

// Continue the phase of each projection across all analysis blocks.
// With well separated channels, the projections can be the channels
// themselves. With shared overtones, each rejects the other voice.
function phases(x,count,directions) {
  const angles = vector(2*count)
  for (const [j,[p,q]] of directions.entries()) {
    let angle = 0
    for (let t = 0; t < count; ++t) {
      const i = 4*t
      const next = Math.atan2(p*x[i+1]+q*x[i+3],p*x[i]+q*x[i+2])
      angle = next+turn*Math.round((angle-next)/turn)
      angles[2*t+j] = angle
    }
  }
  return angles
}

// A deep vibrato can create a stronger sideband than the carrier.
// Try the channels' own phases as a second starting point for a stack.
export function stereoPair({tracks},count) {
  const x = tracks[0].samples
  const {l,r,cross} = stereo(x)
  if (l*r < .001*(l+r)**2 || cross >= .8*l*r) return
  return phases(x,count,[[1,0],[0,1]])
}

export function separate(data,count) {
  const x = data.tracks[0].samples
  const {l,r,cross} = stereo(x)
  if (l+r < .002*data.total || cross >= .987*l*r) return
  const score = coherence(data,count)
  const steps = 72, step = Math.PI/steps
  const list = Array.from({length:steps},(_,i)=>score(i*step))
  const peaks = []
  for (let i = 0; i < steps; ++i) {
    if (list[i] < .32 || list[i] < list[(i+1)%steps] || list[i] <= list[(i+steps-1)%steps]) continue
    let theta = i*step, value = list[i]
    for (let d = step/2; d >= step/64; d *= .5) {
      const a = score(theta-d), b = score(theta+d)
      if (a > value || b > value) {
        theta += a > b ? -d : d
        value = Math.max(a,b)
      }
    }
    if (value >= .40) peaks.push({theta,value})
  }
  peaks.sort((a,b)=>b.value-a.value)
  if (peaks.length < 2 || peaks[0].value < .58 ||
      Math.abs(Math.sin(peaks[0].theta-peaks[1].theta)) < .08) return
  return phases(x,count,peaks.slice(0,2).map(({theta})=>[Math.sin(theta),-Math.cos(theta)]))
}

// Interference changes the left power, right power, and cross term
// together. Take second differences to reject a slower envelope. In
// the dominant direction (p,q,r) of those differences, the projected
// power p sin²(a) + q cos²(a) - r sin(2a) vanishes at both pan angles.
function images(x,n,step) {
  const left = vector(n), right = vector(n), cross = vector(n)
  for (let i = 0; i < n; ++i) {
    const j = 4*i
    left[i] = x[j]**2+x[j+1]**2
    right[i] = x[j+2]**2+x[j+3]**2
    cross[i] = x[j]*x[j+2]+x[j+1]*x[j+3]
  }
  const delta = (u,i) => u[i-step]+u[i+step]-2*u[i]
  const margin = Math.ceil(2.5*step)
  let aa = 0, ab = 0, ac = 0, bb = 0, bc = 0, cc = 0
  for (let i = margin; i < n-margin; ++i) {
    const a = delta(left,i), b = delta(right,i), c = delta(cross,i)
    aa += a*a
    ab += a*b
    ac += a*c
    bb += b*b
    bc += b*c
    cc += c*c
  }
  let p = 1, q = 1, r = 1, norm = 0
  for (let i = 0; i < 12; ++i) {
    const a = aa*p+ab*q+ac*r, b = ab*p+bb*q+bc*r, c = ac*p+bc*q+cc*r
    norm = Math.sqrt(a*a+b*b+c*c)
    if (!norm) return
    p = a/norm
    q = b/norm
    r = c/norm
  }
  if (norm < .98*(aa+bb+cc)) return
  const radius = Math.hypot(q-p,2*r)
  if (Math.abs(p+q) >= radius) return
  const center = Math.atan2(-2*r,q-p)/2
  const gap = Math.acos(-(p+q)/radius)
  if (Math.sin(gap) < .05) return
  return [center-gap/2,center+gap/2]
}

function isolate(samples,n,dt,theta,other) {
  const norm = Math.sin(other-theta)
  const a = Math.sin(other)/norm, b = -Math.cos(other)/norm
  const phase = vector(n), gain = vector(n)
  let last = 0, power = 0
  for (let i = 0; i < n; ++i) {
    const x = a*samples[4*i]+b*samples[4*i+2], y = a*samples[4*i+1]+b*samples[4*i+3]
    last += wrap(Math.atan2(y,x)/turn-last)
    phase[i] = last
    gain[i] = x*x+y*y
    power += gain[i]
  }
  // At the very start a filter has only half its input. Extrapolate
  // the first few phases from the slope just inside the attack.
  const edge = Math.max(1,Math.round(.016/dt))
  let drift = 0
  for (let i = 0; i < edge; ++i) drift += phase[i+edge]-phase[i]
  for (let i = 0; i < edge; ++i) phase[i] = phase[edge]+(i-edge)*drift/(edge*edge)
  return {theta,phase,gain,power}
}

// A different overtone can put the two voices in the opposite order.
// Compare their pitch changes over the same interval, weighting the
// regions where both the overtone and its fundamental are audible.
function mismatch(band,root,h,step) {
  let sum = 0, weight = 0
  for (let i = step; i < band.phase.length; ++i) {
    const w = band.gain[i]*root.gain[i]
    const change = band.phase[i]-band.phase[i-step]-h*(root.phase[i]-root.phase[i-step])
    sum += w*Math.min(1,Math.abs(change))
    weight += w
  }
  return sum/Math.max(1e-30,weight)
}

// If the pan varies by harmonic, recover two directions per band.
// The common motion drives a silent oscillator one octave below each
// voice. Even the fundamental can then keep an independent phase
// offset without scaling that offset when the musician changes key.
export function spread({tracks,total},base,n,duration,coherent) {
  const dt = duration/(n-1), step = Math.max(1,Math.round(.06/dt))
  if (tracks[0].power < .002*total) return
  const bands = [], reliable = []
  let error = 0, weight = 0
  for (const {h,samples,power} of tracks) {
    if (h > 31 || power < .00007*total) continue
    const angles = images(samples,n,step)
    if (!angles && h === 1) return
    const [a,b] = angles ?? bands[0].angles
    const voices = [isolate(samples,n,dt,a,b),isolate(samples,n,dt,b,a)]
    if (h > 1) {
      const [x,y] = bands[0].voices
      const same = mismatch(voices[0],x,h,step)+mismatch(voices[1],y,h,step)
      const swap = mismatch(voices[1],x,h,step)+mismatch(voices[0],y,h,step)
      if (swap < same) voices.reverse()
      const w = Math.sqrt(power/total)/h
      error += w*Math.min(same,swap)
      weight += w
    }
    const band = {h,voices,angles,gap:Math.abs(Math.sin(a-b))}
    bands.push(band)
    if (angles && h <= 13) reliable.push(band)
  }
  if (reliable.length < 3 || error > .12*weight || (coherent && error < .015*weight)) return
  const frames = Array.from({length:n},(_,i)=>({
    t:Math.round(i*65535/(n-1))/65535,slots:[],weight:1/n,total:0,residual:vector(3*cells),
  }))
  const orders = [], carriers = []
  function append(h,j,phase,theta,gain) {
    orders.push(h === .5 ? 0 : 2*h)
    carriers.push(j)
    const l = Math.cos(theta), r = Math.sin(theta)
    for (let t = 0; t < n; ++t) {
      const first = Math.max(0,t-1), last = Math.min(n-1,t+1)
      const hz = base*h+(phase[last]-phase[first])/((last-first)*dt)
      const f = frames[t], energy = gain?.[t] ?? 0
      const angle = base*h*t*dt+phase[t]+(f.t*duration-t*dt)*hz
      f.slots.push({hz:Math.min(20000,Math.max(16,hz)),l:l*l*energy,r:r*r*energy,energy,
        phase:wrap(angle+(l < 0 ? .5 : 0)),offset:l*r < 0 ? .5 : 0})
      f.total += energy
    }
  }
  for (let j = 0; j < 2; ++j) {
    const clock = vector(n)
    for (let i = 1; i < n; ++i) {
      let sum = 0, mass = 0
      for (const {h,gap,voices} of reliable) {
        const {gain,phase,power} = voices[j]
        const w = Math.sqrt(gap)*(gain[i]/Math.max(1e-30,power))**.2
        sum += w*(phase[i]-phase[i-1])
        mass += w*h
      }
      clock[i] = clock[i-1]+.5*sum/Math.max(1e-30,mass)
    }
    append(.5,j,clock,0)
  }
  for (const {h,voices} of bands) {
    for (const [j,{phase,theta,gain}] of voices.entries()) append(h,j,phase,theta,gain)
  }
  return {frames,count:orders.length,orders,carriers}
}
