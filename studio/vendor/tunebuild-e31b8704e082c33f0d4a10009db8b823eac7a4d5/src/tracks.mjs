// SPDX-License-Identifier: MIT
import {project} from './project.mjs'
import {estimateRoot} from './root.mjs'
import {bands, tones, trackLimit, trackBytes, envelopeLimit, gainLimit,
  toneStride, harmonicStride, noiseStride, packDetail, unpackDetail} from './detail.mjs'
import {profile, refinement, transients, balance, gate, simplify} from './dynamics.mjs'
import {analyzer, decimate, scan} from './spectrum.mjs'
import {cell,partition} from './residual.mjs'
import {clusters, sustained} from './layers.mjs'
import {strikes} from './strikes.mjs'
import {air} from './air.mjs'
import {duet} from './choir.mjs'
import {contour,harmonics} from './harmonics.mjs'
import {compare, octave, preview} from './compare.mjs'

const clamp = (v,lo,hi) => Math.max(lo,Math.min(hi,v))
const wrap = v => v-Math.round(v)
const lerp = (a,b,t) => a+(b-a)*t
const turn = 2*Math.PI
const pan = p => (p.r-p.l)/p.energy

// Follow peaks before assigning oscillator numbers. A long, quiet partial
// need not compete with a loud, unrelated event elsewhere in the example.
function trajectories(frames, duration, rapid = false) {
  let active = []
  const tracks = []
  for (const [i, frame] of frames.entries()) {
    const peaks = frame.partials
    const pairs = []
    for (const track of active) {
      const p = track.last
      const dt = duration*(frame.t-p.t)
      const guess = p.hz + dt*track.speed
      const tol = rapid ? 54 + .009*p.hz + dt*(65000 + .27*Math.abs(track.speed)) :
        4 + .013*p.hz + dt*(480 + .4*Math.abs(track.speed))
      for (const q of peaks) {
        const distance = Math.min(Math.abs(q.hz-guess), Math.abs(q.hz-p.hz)*1.45)
        const glide = !rapid && q.energy > .32*frame.total && p.energy > .32*frames[p.i].total
        if (distance > tol && (!glide || distance > 130000*dt + 12 || Math.abs(p.hz-q.hz) > .48*p.hz)) continue
        const cost = distance/tol + .24*Math.abs(pan(p)-pan(q)) +
          .13*Math.abs(Math.log((q.energy+1e-14)/(p.energy+1e-14))) + .35*(i-p.i-1)
        pairs.push({track, q, cost})
      }
    }
    pairs.sort((a,b) => a.cost-b.cost)
    for (const {track, q} of pairs) {
      if (q.track || track.matched === i) continue
      q.track = track
      track.matched = i
    }
    for (const q of peaks) {
      if (!q.track) {
        q.track = {points: [], mass: 0, speed: 0, contrast: 0, fraction: 0}
        active.push(q.track)
        tracks.push(q.track)
      }
      const track = q.track
      delete q.track
      q.i = i
      q.t = frame.t
      if (track.last) {
        track.speed = (q.hz-track.last.hz)/(duration*(q.t-track.last.t))
      }
      track.points.push(q)
      track.last = q
      track.index = i
      track.mass += q.energy * frame.weight / (rapid ? Math.sqrt(frame.total) : 1)
      track.fraction = Math.max(track.fraction, q.energy/frame.total)
      track.contrast += Math.min(500, q.contrast)
    }
    active = active.filter(track => i-track.index < 2 && (frame.t-track.last.t)*duration < .022)
  }
  // Account for the cost of following a long sweep at high resolution.
  const priority = t => t.mass / Math.sqrt(t.last.i-t.points[0].i+3)
  return tracks.sort(rapid ? (a,b) => priority(b)-priority(a) : (a,b) => b.mass-a.mass)
}

function discard(frame, p) {
  const band = cell(p.hz)
  const r = frame.residual
  r[3*band] += p.l
  r[3*band+1] += p.r
  r[3*band+2] += Math.sqrt(p.l*p.r)*Math.cos(turn*p.offset)
}

function distribute(frames, tracks, rapid = false) {
  const lanes = []
  // Leave room for the diffuse energy of the discarded sweeps. Keep
  // whole trajectories so notes don't glide across a missing interval.
  let available = rapid ? Math.floor(trackBytes*.86/toneStride) : Infinity
  for (const track of tracks) {
    const {points, fraction, contrast} = track
    const first = points[0].i, last = points.at(-1).i
    const salient = fraction > (rapid ? .13 : .35) || (points.length >= 2 && (fraction > .018 ||
      (contrast > 32*points.length && points.length >= 4) || points.length >= 12))
    // Separate unrelated resonances by two silent frames so their pitches
    // never slide into one another during an attack.
    const cost = last - first + 3
    const keep = salient && cost <= available
    let index = keep ? lanes.findIndex(lane =>
      lane.budget >= cost && lane.every(t => first >= t.last.i+3 || last+3 <= t.points[0].i)) : -1
    if (keep && index < 0 && lanes.length < tones) index = lanes.push([])-1
    if (index < 0) {
      for (const p of points) discard(frames[p.i],p)
      continue
    }
    available -= cost
    lanes[index].budget = (lanes[index].budget ?? trackLimit - 2) - cost
    lanes[index].push(track)
    for (const p of points) frames[p.i].slots[index] = p
  }
  return lanes
}

// Whistles can move by hundreds of Hz between two ordinary measurements.
// Look for concentrated treble in a few short windows before committing
// to a denser grid. Give quiet calls some weight between louder ones.
function sweeps(left,right,rate) {
  const duration = left.length/rate
  const probe = analyzer(left,right,rate,.0053,20000,2)
  let high = 0, total = 0
  for (let i = 0; i < 64; ++i) {
    const frame = probe(left.length*(i+.5)/64)
    total += frame.total
    for (const p of frame.peaks.slice(0,4)) if (p.hz > 1250) high += p.energy
  }
  if (high < .34*total || !total) return
  const n = Math.ceil(duration/.0026)
  const frames = Array.from({length:n+1}, (_,i) => {
    const t = Math.round(65535*i/n)/65535
    const f = probe(t*left.length,true)
    const partials = f.peaks.slice(0,4).filter(p => p.energy > .038*f.total)
    return {t,partials,residual:f.residual(partials),slots:[],weight:1/(n+1),total:f.total}
  })
  const tracks = trajectories(frames,duration,true)
  const lanes = distribute(frames,tracks,true)
  return {frames,count:lanes.length,rapid:true}
}

function curves(frames, count, duration, polarity) {
  const partials = Array.from({length:count}, () => [])
  const noise = Array.from({length:bands}, () => [])
  let tonal = 0, diffuse = 0
  const max = Math.max(...frames.map(f => f.total))
  for (const f of frames) {
    let pitched = 0, unpitched = 0
    for (const p of f.slots) if (p) pitched += p.energy
    for (let j = 0; j < bands; ++j) unpitched += f.residual[3*j]+f.residual[3*j+1]
    tonal += pitched*f.weight
    diffuse += unpitched*f.weight
    const power = pitched + unpitched
    const gain = power > 1e-10*max ? 1/Math.sqrt(power) : 0
    const norm = v => Math.min(1, Math.sqrt(v)*gain)
    for (let i = 0; i < partials.length; ++i) {
      const p = f.slots[i]
      partials[i].push(p ? [f.t,p.hz,norm(p.l),norm(polarity ? p.l : p.r),p.phase,
        polarity ? (1-polarity)*.25 : p.offset] : [f.t,0,0,0,0,0])
    }
    for (let i = 0; i < bands; ++i) {
      const r = f.residual, l2 = r[3*i], r2 = r[3*i+1]
      const c = l2*r2 > 0 ? clamp(r[3*i+2]/Math.sqrt(l2*r2),-1,1) : 0
      noise[i].push([f.t,norm(l2),norm(polarity ? l2 : r2),polarity || c])
    }
  }

  // A silent bin makes correlation undefined. Carry the nearest
  // measurement over those frames so a mono burst stays mono as it fades.
  for (const track of noise) {
    let previous = track.find(p => p[1]*p[2] > 1e-7)?.[3] ?? polarity
    for (const p of track) {
      if (p[1]*p[2] > 1e-7) previous = p[3]
      else p[3] = previous
    }
  }
  for (const track of partials) {
    let before, after = 0
    for (const [j, p] of track.entries()) {
      if (p[1]) { before = p; continue }
      if (after <= j) {
        after = j+1
        while (after < track.length && !track[after][1]) ++after
      }
      const next = track[after]
      const near = before && (!next || p[0]-before[0] < next[0]-p[0]) ? before : next
      p[1] = near[1]
      p[4] = wrap(near[4] + (p[0] - near[0])*duration*p[1])
      p[5] = near[5]
    }
  }
  return {partials, noise, tonal: tonal/Math.max(tonal+diffuse,1e-30)}
}

// Measure phase against the same cubic used by the renderer. Two knots
// can describe many seconds of a stationary resonance.
function reduceTones(track, duration, locked, carrier) {
  return refinement(track,(p,a,b,t) => {
    const magnitude = Math.max(p[2],p[3])
    const left = Math.abs(p[2]-lerp(a[2],b[2],t))
    const right = Math.abs(p[3]-lerp(a[3],b[3],t))
    const gain = Math.max(left,right)/(.002 + .035*magnitude)
    // A muted carrier can still be steering several audible harmonics.
    if (magnitude < .001 && !carrier) return gain
    const hz = locked ? 0 : Math.abs(p[1]-lerp(a[1],b[1],t))/(carrier ? .03 : .15 + .00027*p[1])
    const seconds = (b[0]-a[0])*duration
    const error = wrap(b[4]-a[4]-.5*(a[1]+b[1])*seconds)
    const phase = locked ? a[4]+t*wrap(b[4]-a[4]) :
      a[4] + seconds*t*(a[1]+.5*t*(b[1]-a[1])) + error*t*t*(3-2*t)
    const spatial = a[5]+t*wrap(b[5]-a[5])
    const weight = carrier ? 1 : Math.min(1,magnitude*25)
    return Math.max(gain, weight*hz, weight*Math.abs(wrap(p[4]-phase))/(carrier ? .001 : .026),
      Math.min(1,20*Math.min(p[2],p[3]))*Math.abs(wrap(p[5]-spatial))/.018)
  })
}

function reduceNoise(track) {
  if (track.every(p => p[1]+p[2] < .002)) return
  return refinement(track,(p,a,b,t) => {
    const l = Math.abs(p[1]-lerp(a[1],b[1],t))
    const r = Math.abs(p[2]-lerp(a[2],b[2],t))
    const c = Math.abs(p[3]-lerp(a[3],b[3],t))
    return Math.max(Math.max(l,r)/(.006 + .08*Math.max(p[1],p[2])),
      c*Math.min(p[1],p[2])/.025)
  })
}

function compress(partials, noise, duration, orders, budget = trackBytes, carriers) {
  const bases = new Set()
  for (const [i,order] of (orders ?? []).entries()) if (order) {
    bases.add(carriers?.[i] ?? 0)
    --budget // harmonic carrier byte
  }
  budget += 2*(tones-partials.length)
  const modes = partials.map((track,i) => reduceTones(track, duration, orders?.[i], bases.has(i)))
  const bands = noise.map(reduceNoise)
  const all = modes.map((curve,i) => ({curve, bytes: orders?.[i] ? harmonicStride : toneStride}))
  for (const curve of bands) if (curve) all.push({curve, bytes: noiseStride})
  let remaining = budget
  const width = all.reduce((sum,t) => sum+t.bytes,0)
  const share = Math.min(256,Math.floor(budget/Math.max(1,width)))
  for (const {curve,bytes} of all) {
    while (curve.size < share && curve.error) curve.next()
    remaining -= bytes * curve.size
  }
  // Give spare bytes to the largest remaining error. Every nonempty
  // layer gets its two endpoints even on a dense unison sound.
  for (;;) {
    let choice, score = 0
    for (const candidate of all) {
      const {curve,bytes} = candidate
      if (bytes > remaining || curve.size === trackLimit) continue
      const value = curve.error / bytes
      if (value > score) { choice = candidate; score = value }
    }
    if (!choice) break
    choice.curve.next()
    remaining -= choice.bytes
  }
  return [modes.map(c => c.finish()), bands.map(c => c?.finish() ?? [])]
}

// Are the partials moving together? Separate pitch changes from
// independent beating by measuring harmonic agreement at each frame.
function harmonic(frames) {
  let matched = 0, total = 0
  for (const {slots,weight} of frames) {
    let peak
    for (const p of slots) if (p && (!peak || p.energy > peak.energy)) peak = p
    for (const p of slots) {
      if (!p) continue
      total += p.energy*weight
      const h = Math.round(p.hz/peak.hz)
      if (h && Math.abs(p.hz-h*peak.hz) < .2 + .0009*p.hz) matched += p.energy*weight
    }
  }
  return matched > .92*total
}

export function analyzeDetail(left, right, rate) {
  const duration = left.length/rate
  const down = Math.max(1,Math.floor(rate/44100))
  const l = decimate(left,down), r = right === left ? l : decimate(right,down)
  let shape = profile(l,r,rate/down)
  const frames = scan(l,r,rate/down,shape.grid,shape.peak)
  if (frames.filter(f => f.steady).length > frames.length*.7) shape = profile(l,r,rate/down,true)
  if (!frames.some(f => f.total > shape.peak*1e-8)) {
    throw new RangeError('Choose a sound with audible energy below 20 kHz.')
  }
  for (const [i,f] of frames.entries()) {
    f.slots = []
    f.weight = .5*((frames[i+1]?.t ?? 1) - (frames[i-1]?.t ?? 0))
  }
  const tracks = trajectories(frames,duration)
  const lanes = distribute(frames,tracks)
  const ranges = partition(frames)
  const polarity = l === r || l.every((v,i) => v === r[i]) ? 1 :
    l.every((v,i) => v === -r[i]) ? -1 : 0
  const {partials,noise,tonal} = curves(frames,lanes.length,duration,polarity)
  if (tonal > .7 && lanes.length > 4 && !shape.impulse && frames.filter(f => f.fast).length < .1*frames.length) {
    shape = profile(l,r,rate/down,true)
  }
  const single = harmonic(frames)
  // With only two peaks there cannot be a third harmonic to confirm
  // the series. A second stereo direction can supply that evidence.
  const sparsePair = !polarity && lanes.length === 2 && duration >= 1
  const guide = duration >= .48 && tonal > .48 && lanes.length > 1 ?
    contour(frames,single || sparsePair) : undefined
  // A bright pulse train can have as much peak energy as a short hit.
  // Keep keyboard tracking when a harmonic series spans the recording.
  if (shape.impulse && !shape.decays && !shape.sparse && (single || tonal > .8) &&
      guide && guide.at(-1).t-guide[0].t > .65) shape = {...shape,impulse:false}
  const mode = shape.decays || shape.sparse || (duration < .25 && tonal < .35)
    ? 'hit' : tonal > .45 && !shape.impulse ? 'note' : 'texture'
  const root = tonal < .1 || mode === 'texture' ? 60 : estimateRoot(lanes.flat()
    .sort((a,b) => b.mass-a.mass).slice(0,48).map(({points,mass})=>({points,energy:mass})))
  const [held,diffuseBands] = compress(partials,noise,duration)
  const pack = levels => packDetail(levels,held,diffuseBands,ranges)
  const detail = pack(shape.envelope)
  let bass = 0, power = 0
  for (const f of frames) {
    power += f.weight*f.total
    for (const p of f.slots) if (p && p.hz < 150) bass += f.weight*p.energy
  }
  const analysis = {l,r,rate:rate/down,tonal,polarity,count:lanes.length,shape,pack,single,guide,
    low:bass > .08*power}
  return {detail, mode, root, analysis, envelope:shape.compact, ...project(frames.length,partials,noise,ranges)}
}

// Dense and sustained layers reproduce much of their own movement
// through interference. Scale with the sum of their powers so beats
// are not imposed a second time through the amplitude envelope.
function encodeLayers({frames,count,orders,carriers,rapid},duration,polarity,contacts,rests) {
  const ranges = partition(frames)
  const {partials,noise} = curves(frames,count,duration,polarity)
  const peak = Math.max(...frames.map(f=>f.total))
  if (!peak || !count) return
  const limit = rapid || contacts ? clamp(Math.ceil(226*duration),envelopeLimit,gainLimit) : envelopeLimit
  const levels = frames.map(f=>[f.t,.16*Math.sqrt(f.total/peak)])
  const envelope = levels.length <= limit ? levels : simplify(levels,limit,
    (p,a,b,t) => 1e4*Math.abs(p[1]-lerp(a[1],b[1],t)))
  if (orders) {
    for (let k = 1; k < partials.length; ++k) {
      if (!orders[k]) continue
      const base = partials[carriers?.[k] ?? 0]
      for (const [i,p] of partials[k].entries()) p[4] = wrap(p[4]-orders[k]*base[i][4])
    }
  }
  const budget = trackBytes - 6*(limit-envelopeLimit) + (rapid ? 4*envelopeLimit : 0)
  const [held,diffuse] = compress(partials,noise,duration,orders,budget,carriers)
  const pack = levels => packDetail(gate(levels,rests,duration,limit),held,diffuse,ranges,contacts,orders,carriers)
  return {envelope,pack,limit}
}

// One draw of filtered noise can put a peak on either side of a hit.
// Estimate expected power over several strikes, then check the correction
// on a disjoint set of draws. Only move gains at the authored times.
function refineHit(patch,left,right,rate,play,evaluate) {
  const {envelope,partials,noise,ranges,transients,orders,carriers} = unpackDetail(patch.detail)
  if (!noise.some(t=>t.length)) return patch
  const sum = [new Float64Array(left.length),new Float64Array(left.length)]
  const n = 6
  for (let i = 0; i < n; ++i) {
    const seed = (0x2b93ddf3 ^ Math.imul(i,0x9e3779b9)) >>> 0
    const out = play(patch,60,seed)
    for (let ch = 0; ch < 2; ++ch) {
      const x = out[ch], a = sum[ch]
      for (let j = 0; j < x.length; ++j) a[j] += x[j]*x[j]
    }
  }
  for (const x of sum) for (let i = 0; i < x.length; ++i) x[i] = Math.sqrt(x[i]/n)
  const levels = balance(left,right,rate,sum,envelope)
  let j = 0
  const adjusted = envelope.map(([time,l,r])=>{
    while (levels[j+1][0] < time) ++j
    const a = levels[j], b = levels[j+1], t = (time-a[0])/(b[0]-a[0])
    const gain = (k,v) => Math.min(1,clamp(a[k]+(b[k]-a[k])*t,.65*v,1.45*v))
    return [time,gain(1,l),gain(2,r)]
  })
  const detail = packDetail(adjusted,partials,noise,ranges,transients,orders,carriers)
  const improved = {...patch,detail}
  let level = 0, color = 0
  for (const seed of [17171,46293,819203]) {
    const a = evaluate(patch,seed), b = evaluate(improved,seed)
    if (!a.out || !b.out) return patch
    level += a.level-b.level
    color += a.color-b.color
  }
  return level > .0045 && color > -.002 && level*.32+color > 0 ? improved : patch
}

export function selectDetail(patch, {l,r,rate,tonal,polarity,count,shape,pack,single,guide,low}) {
  const duration = l.length/rate
  const linked = patch.mode === 'texture' ? 0 : patch.keyTime
  const isolated = shape.impulse || (shape.decays && duration < 1) || duration < .16
  const attack = isolated ? strikes(l,r,rate) : undefined
  // Low duty cycle alone can't separate a few taps from a struck key.
  // Let the short-window model compete when the decay extends beyond
  // the modes measured by strikes(). Keep isolated impulses isolated.
  const tail = !attack && shape.decays && shape.last-shape.first >= 16
  const brief = duration < .16 && (tonal >= .72 || shape.last-shape.first < 16)
  const limited = brief || (shape.sparse && !tail) || (count <= 1 && tonal > .95 && !shape.decays)
  if (limited && !attack) return patch
  const play = preview(l.length,rate)
  const evaluate = compare(l,r,rate,play,attack?.centers)
  const choices = []
  let best = Infinity
  function consider(candidate, result, penalty = 0) {
    best = Math.min(best,result.loss)
    choices.push({candidate,loss:result.loss,score:result.loss+penalty})
  }
  function tryLayers(layers,penalty,contacts) {
    if (!layers) return
    const data = encodeLayers(layers,duration,polarity,contacts,shape.rests)
    if (!data) return
    const candidate = {...patch,detail:data.pack(data.envelope)}
    const result = evaluate(candidate)
    consider(candidate,result,penalty)
    if ((contacts || layers.rapid) && result.out && result.loss > .11 && result.loss < best+.15) {
      const levels = balance(l,r,rate,result.out,data.envelope,data.limit,{
        average:layers.average,
        series:layers.rapid && duration > 2,
      })
      const adjusted = {...patch,detail:data.pack(levels)}
      consider(adjusted,evaluate(adjusted),penalty)
    }
    return {candidate,loss:result.loss}
  }
  const initial = evaluate(patch)
  // A strong onset can belong to a pitched, sustained resonance.
  const ringing = shape.decays && tonal > .8
  const pitched = duration >= 1 && tonal > .48 && (!shape.impulse || ringing) && count > 1
  // Two nearly equal pitches may fit at the original key with a single
  // oscillator. Check how their beat rate changes at other keys too.
  if (initial.loss < (pitched || guide ? .01 : .028)) return patch
  consider(patch,initial)
  // Each preview reuses the same output buffer. Measure this patch's
  // level error before rendering a different candidate into it.
  if (!limited && initial.out && initial.loss > .115) {
    const levels = balance(l,r,rate,initial.out,shape.envelope)
    const adjusted = {...patch,detail:pack(gate(levels,shape.rests,duration))}
    consider(adjusted,evaluate(adjusted),.003)
  }
  if (attack) {
    const candidate = {...patch,detail:attack.detail}
    const result = evaluate(candidate)
    consider(candidate,result)
    if (result.out && result.loss < initial.loss+.05) {
      const refined = {...patch,detail:attack.refine(result.out)}
      consider(refined,evaluate(refined))
    }
  }
  if (limited) return choices.sort((a,b) => a.score-b.score)[0].candidate
  if (duration >= .5 && tonal < .12 && best > .19) {
    const detail = air(l,r,rate,polarity,shape.rests)
    if (detail) {
      const candidate = {...patch,detail}
      consider(candidate,evaluate(candidate),-.01)
    }
  }
  const connected = guide && (!shape.impulse || ringing) ? harmonics(l,r,rate,guide) : undefined
  const sharedLoss = tryLayers(connected,0)?.loss
  const coherent = sharedLoss < .10
  const held = pitched && !coherent ? sustained(l,r,rate) : undefined
  const sustainedLoss = tryLayers(held?.primary,0)?.loss
  const unisonLoss = tryLayers(held?.detuned,0)?.loss
  // A coherent stack retains the pitch trajectory of each voice. On
  // close matches prefer it to an envelope tracking their interference.
  const preference = -.025*(1-linked)
  const ensemble = tryLayers(held?.ensemble,preference)
  // Long-window peaks can put an extra voice on a vibrato sideband.
  // If that fit is poor, try separating the two stereo directions.
  const pair = pitched && guide && !polarity && !(ensemble?.loss < .035) ?
    tryLayers(duet(l,r,rate,guide),preference) : undefined
  // A single oscillator can follow a beat at the original pitch.
  // Changing pitch must also change the beat rate. Comparing spectral
  // frames at their original times would reward keeping it fixed.
  if (pair && linked < .5 && pair.loss < .055 && pair.loss <= best+.014) {
    return pair.candidate
  }
  if (best > .105) tryLayers(sweeps(l,r,rate),.003)
  // Prefer independently tuned families over fixed analysis bins if
  // both play the source well. Keep a tighter match on nonstationary
  // sounds such as a motor changing speed or a moving filter.
  const layered = (held?.primary?.layered && !single && sustainedLoss < .10) ||
    unisonLoss < .10 || ensemble?.loss < .10 || pair?.loss < .10
  if (best > .062-.035*linked || (pitched && best > .04) || (tail && best > .028)) {
    // When the source clock follows pitch, the interference between
    // neighboring bins speeds up by exactly the same amount as a beat.
    const penalty = layered ? .05*(1-linked) : .003
    const contacts = transients(l,r,rate)
    if (tail && duration <= 8) {
      tryLayers(clusters(l,r,rate,{strike:low ? 36 : 70}),penalty,contacts)
    }
    tryLayers(clusters(l,r,rate),penalty,contacts)
    if (duration <= 4 && best > .10 && tonal < .72) {
      // Fit shorter windows to dense contacts. Allow roughly the same
      // number of phase measurements on a scrape and a brief crack.
      const strike = Math.min(145/duration,215)
      tryLayers(clusters(l,r,rate,{strike,split:true}),penalty)
      if ((duration < .36 || (shape.decays && shape.first < 20)) && best > .10) {
        const width = clamp(195/duration,280,655)
        tryLayers(clusters(l,r,rate,{strike:width,split:true,decay:shape.decays}),penalty)
      }
    }
    if (duration > 8 && best > .09 && tonal > .025) {
      tryLayers(clusters(l,r,rate,{focused:true}),penalty,contacts)
    }
    if (duration > 8 && best > .09 && tonal < .65) {
      // Broad spray benefits from shorter windows. Keep the finer
      // frequency spacing for a low wash or a pitched component.
      const fixed = !low && tonal < .10 ? 24 : 18
      tryLayers(clusters(l,r,rate,{fixed}),penalty,contacts)
    }
  }
  const window = coherent ? .075 : layered ? .06 : .03
  const shortlist = choices.filter(option => option.loss <= best+window)
  if ((pitched || coherent) && shortlist.length > 1) {
    const transpose = octave(l,r,rate,coherent || (single && !layered),play)
    for (const c of shortlist) c.score += .55*transpose(c.candidate)
  }
  const winner = shortlist.sort((a,b) => a.score-b.score)[0].candidate
  if (duration <= 2 && best > .065 && (shape.decays || patch.mode === 'hit')) {
    // Recheck the entire decay. A comparison at attack centers alone
    // cannot tell which envelope fits the quieter portion of the sound.
    return refineHit(winner,l,r,rate,play,attack ? compare(l,r,rate,play) : evaluate)
  }
  return winner
}
