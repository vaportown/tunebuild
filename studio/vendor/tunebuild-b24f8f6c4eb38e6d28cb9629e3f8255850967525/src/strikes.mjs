// SPDX-License-Identifier: MIT
import {transform} from './fft.mjs'
import {packDetail, tones, trackBytes, toneStride} from './detail.mjs'

const turn = 2*Math.PI
const clamp = (x,lo,hi) => Math.max(lo,Math.min(hi,x))

// A short tap and a steady tone can have the same peak level. Detect
// changes in the second difference, relative to the last millisecond.
// Keep a little full-band energy for the lower-pitched resonances.
function detect(l,r,rate) {
  const n = l.length, power = new Float64Array(n)
  let peak = 0, total = 0
  for (let i = 0; i < n; ++i) {
    const a = l[i], b = r[i], e = a*a + b*b
    const x = a - 2*(l[i-1] ?? 0) + (l[i-2] ?? 0)
    const y = b - 2*(r[i-1] ?? 0) + (r[i-2] ?? 0)
    power[i] = .012*e + x*x + y*y
    peak = Math.max(peak,power[i])
    total += e
  }
  const hits = [], skip = Math.floor(.0034*rate)
  const before = Math.round(.00116*rate), after = Math.round(.00039*rate)
  let ahead = 0, behind = 0
  for (let i = 0; i < after; ++i) ahead += power[i]
  for (let i = 0; i < n; ++i) {
    const floor = Math.max(0,behind)/before
    const score = ahead/after/(peak*.000019+floor)
    if (score > 6 && power[i] > floor*1.52 + peak*.000001) {
      const last = hits.at(-1)
      if (!last || i-last.start >= skip) {
        if (hits.length >= 200) return
        hits.push({start:i,score})
      } else if (last.score < score && i-last.start < .001*rate) {
        last.start = i
        last.score = score
      }
    }
    behind += power[i] - (power[i-before] ?? 0)
    ahead += (power[i+after] ?? 0) - power[i]
  }

  // A longer tail or a continuous background belongs in the general
  // analysis. Reject an isolated-attack model that would drop either.
  const window = Math.round((hits.length > 24 ? .11 : .24)*rate)
  // A single-sample impulse has no measured decay. Keep the general
  // model for it. On a train of taps, measure at least two output
  // samples even at 8 kHz and the fastest sweep of the source clock.
  const minimum = Math.ceil(rate*.0011)
  let covered = 0, early = 0, frames = 0
  for (const [i,hit] of hits.entries()) {
    const {start} = hit
    let end = Math.min(n, hits[i+1]?.start ?? n, start+window)
    let peak = 0
    for (let j = start; j < end; ++j) peak = Math.max(peak,Math.abs(l[j]),Math.abs(r[j]))
    while (end > start+minimum && Math.abs(l[end-1])+Math.abs(r[end-1]) < .0007*peak) --end
    if (!peak || end-start < minimum || (hits.length === 1 && end-start === minimum)) return
    frames += end-start
    if (frames > rate*5) return
    for (let j = start; j < end; ++j) {
      const v = l[j]**2 + r[j]**2
      if (j-start < rate*.0015) early += v
      covered += v
    }
    hit.end = end
  }
  if (hits.length > 24 && early < .36*total) return
  if (covered > .9999*total) return hits
}

// A bank of causal exponential windows searches for the frequency and
// decay time that explain the most energy in the remaining signal.
function search(l,r,rate,life) {
  const length = Math.min(l.length,Math.max(12,Math.round(4*life*rate)))
  const window = Float64Array.from({length}, (_,i) => Math.exp(-i/(rate*life)))
  const energy = window.reduce((a,x) => a+x*x,0)
  const {n,re,im,compute} = transform(l,r,length,window)
  const high = Math.min(.46*rate,20000)
  const start = Math.round(n*20/rate), last = Math.floor(n*high/rate)
  const power = new Float64Array(last+1)
  return best => {
    compute(length/2,true)
    let index = -1
    for (let k = start; k <= last; ++k) {
      const e = re[k]**2 + im[k]**2
      const sum = (k ? e + re[n-k]**2 + im[n-k]**2 : e)/energy
      power[k] = sum
      if (sum > best.energy) { best.energy = sum; index = k }
    }
    if (index < 0) return
    let fraction = 0
    if (index > start && index < last) {
      const a = power[index-1], b = power[index+1]
      const d = a + b - 2*power[index]
      if (d < 0) fraction = clamp(.5*(a-b)/d,-.5,.5)
    }
    best.hz = clamp((index+fraction)*rate/n,Math.max(20,.1/life),high)
    best.life = life
  }
}

// Fit both quadratures separately in each channel. A short decay may
// cover a fraction of a cycle, so cosine and sine need not be orthogonal.
function resonance(l,r,rate,hz,life) {
  const n = Math.min(l.length,Math.round(8*life*rate))
  const decay = Math.exp(-1/(rate*life))
  const c = Math.cos(turn*hz/rate)*decay, s = Math.sin(turn*hz/rate)*decay
  const a = new Float64Array(n), b = new Float64Array(n)
  let cc = 0, sc = 0, ss = 0, u = 1, v = 0
  for (let i = 0; i < n; ++i) {
    cc += u*u
    sc += u*v
    ss += v*v
    a[i] = u
    b[i] = v
    const next = c*u-s*v
    v = s*u+c*v
    u = next
  }
  const alpha = (cc+ss)*.0007
  cc += alpha
  ss += alpha
  const div = 1/(cc*ss-sc*sc)
  function channel(data) {
    let cosine = 0, sine = 0
    return () => {
      let p = 0, q = 0
      for (let i = 0; i < n; ++i) {
        p += a[i]*data[i]
        q += b[i]*data[i]
      }
      const x = (p*ss-q*sc)*div, y = (q*cc-p*sc)*div
      for (let i = 0; i < n; ++i) data[i] -= x*a[i] + y*b[i]
      cosine += x
      sine += y
      return {gain:Math.hypot(cosine,sine), phase:Math.atan2(-sine,cosine)/turn}
    }
  }
  const left = channel(l), right = channel(r)
  const tone = {hz:Math.round(hz*512)/512, life}
  tone.update = () => {
    const a = left(), b = right()
    const oneSided = Math.min(a.gain,b.gain) < 1e-6*Math.max(a.gain,b.gain)
    tone.l = a.gain
    tone.r = b.gain
    tone.phase = oneSided && b.gain > a.gain ? b.phase : a.phase
    tone.offset = oneSided ? 0 : b.phase-a.phase
    tone.score = life*(a.gain*a.gain + b.gain*b.gain)
  }
  tone.update()
  return tone
}

function solve(left,right,rate,max,rapid) {
  const l = Float64Array.from(left), r = Float64Array.from(right)
  const seconds = l.length/rate
  const lives = []
  for (let d = .000134; d < seconds*.88; d *= 1.96) lives.push(d)
  lives.push(Math.max(.00017,seconds*.92))
  const seek = lives.map(d => search(l,r,rate,d))
  const energy = l.reduce((sum,v,i) => sum+v*v+r[i]*r[i],0)
  const found = []
  for (let i = 0; i < max; ++i) {
    const best = {energy:0}
    // Find the body first. Spend the remaining budget on the contact.
    for (let k = 0; k < seek.length; ++k) {
      if (i < (rapid ? 3 : 4) || lives[k] < (rapid ? .0035 : .0065)) seek[k](best)
    }
    if (best.energy < .000019*energy) break
    found.push(resonance(l,r,rate,best.hz,best.life))
    if (i%4 === 3) for (const item of found) item.update()
  }
  for (let i = 0; i < 4; ++i) for (const item of found) item.update()
  for (const mode of found) delete mode.update
  return found.sort((a,b) => b.score-a.score)
}

// Store decays in ordinary editable oscillator lanes. All modes in a
// contact share the same times, with two silent knots between contacts.
const knots = [.00009,.00021,.00036,.00057,.00083,.00121,.00175,.0025,.0036,.005,
  .007,.0095,.013,.018,.025,.034,.048,.064,.092,.13,.18]

// For a long series of contacts, the gain curve carries most of the
// decay. At 200 contacts, five points per oscillator and ten per gain
// curve leave room for both endpoints.
const quick = [.00014,.00038,.00084,.0018,.0038,.0078]

export function strikes(l,r,rate) {
  const hits = detect(l,r,rate)
  if (!hits) return
  const tick = Math.fround(l.length/rate)/65535
  const time = sample => Math.round(sample/l.length*65535)
  const rapid = hits.length > 24
  const delays = rapid ? quick : knots
  let slots = 2
  for (const [i,hit] of hits.entries()) {
    const next = hits[i+1]
    const low = time(hit.start), high = Math.min(next ? time(next.start)-3 : 65535,time(hit.end-1))
    if (low > high) return
    hit.times = [...new Set([low,...delays.map(s => Math.min(high,time(hit.start+s*rate))),high])]
    const middle = Math.min(high,low+Math.round(.0011/tick))
    hit.anchors = rapid ? new Set([low,middle,high]) : new Set(hit.times)
    slots += hit.anchors.size+2
  }
  const count = Math.min(tones,Math.floor(trackBytes/(slots*toneStride)))
  const curves = [], envelope = []
  let peak = 0
  for (const {start,end,times,anchors} of hits) {
    const modes = solve(l.subarray(start,end),r.subarray(start,end),rate,count,rapid)
    if (!modes.length) return
    const low = times[0], high = times.at(-1)
    function add(i,t,gain) {
      const m = modes[i]
      const phase = m.phase+m.hz*(t*tick-start/rate)
      curves[i] ??= []
      curves[i].push([t/65535,m.hz,clamp(m.l*gain,0,1),clamp(m.r*gain,0,1),phase,m.offset])
    }
    function silence(time) {
      envelope.push([time/65535,0])
      for (let i = 0; i < modes.length; ++i) add(i,time,0)
    }
    if (low) silence(low-1)
    const grid = rapid ? Array.from(new Set([...times,...anchors])).sort((a,b) => a-b) : times
    for (const t of grid) {
      const age = (t-low)*tick
      let power = 0
      for (const m of modes) power += (m.l**2+m.r**2)*Math.exp(-2*age/m.life)
      const norm = Math.sqrt(power)
      if (!rapid || times.includes(t)) {
        envelope.push([t/65535,norm])
        peak = Math.max(peak,norm)
      }
      if (!anchors.has(t)) continue
      for (let i = 0; i < modes.length; ++i) {
        add(i,t,Math.exp(-age/modes[i].life)/(norm+1e-12))
      }
    }
    if (high < 65535) silence(high+1)
  }
  if (envelope[0][0] > 0) envelope.unshift([0,0])
  if (envelope.at(-1)[0] < 1) envelope.push([1,0])
  // At a low playback rate a control step can cross the last silent
  // knot. Continue its pitch and stereo phase out to the endpoint.
  function extend([t,hz,,,phase,offset],at) {
    return [at,hz,0,0,phase+(at-t)*65535*tick*hz,offset]
  }
  for (const lane of curves) {
    if (lane[0][0] > 0) lane.unshift(extend(lane[0],0))
    if (lane.at(-1)[0] < 1) lane.push(extend(lane.at(-1),1))
  }
  for (const point of envelope) point[1] *= Math.min(.24,.30/peak)
  return {
    detail:packDetail(envelope,curves,[]),
    centers:hits.map(hit => hit.start),
    refine: out => packDetail(calibrate(l,r,out,envelope),curves,[]),
  }
}

// Correct gain on the encoded time grid, including the effect of two
// resonances reinforcing each other. Both speakers share the same
// overall gain. Never turn a digital rest into a faint tail.
function calibrate(l,r,[a,b],envelope) {
  const weights = envelope.map(() => [0,0,0,0])
  let input = 0, output = 0, k = 0
  for (let i = 0; i < l.length; ++i) {
    const t = i/l.length
    while (envelope[k+1][0] < t) ++k
    const x = l[i]**2, y = r[i]**2, u = a[i]**2, v = b[i]**2
    input += x+y
    output += u+v
    if (!envelope[k][1] && !envelope[k+1][1]) continue
    const f = (t-envelope[k][0])/(envelope[k+1][0]-envelope[k][0])
    const m = weights[k], n = weights[k+1]
    m[0] += (1-f)*x
    m[1] += (1-f)*y
    m[2] += (1-f)*u
    m[3] += (1-f)*v
    n[0] += f*x
    n[1] += f*y
    n[2] += f*u
    n[3] += f*v
  }
  const gain = output/input, floor = .006*output/envelope.length
  return envelope.map(([t,level],i) => {
    const [x,y,u,v] = weights[i]
    const adjust = (p,q) => Math.min(.52,level*clamp(((p*gain+floor)/(q+floor))**.45,.4,2.5))
    return [t,adjust(x,u),adjust(y,v)]
  })
}
