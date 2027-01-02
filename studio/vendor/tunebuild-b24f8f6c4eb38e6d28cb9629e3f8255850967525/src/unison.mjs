// SPDX-License-Identifier: MIT
import {tones} from './detail.mjs'

// Two voices less than one bin apart can have clearly separated fifth
// or seventh harmonics. Look for a consistent spacing near strong peaks,
// giving each harmonic a vote and clipping isolated high peaks.
function roots(peaks,power,step,resolution) {
  const strongest = peaks[0].peak
  const spacing = Math.max(.005,.031*resolution)
  const centers = new Set()
  for (const p of peaks.slice(0,48)) {
    if (p.peak < .019*strongest || p.hz > 2200) continue
    const center = Math.round(p.hz/spacing)
    const size = Math.ceil(Math.min(6,.016*p.hz)/spacing)
    for (let i = center-size; i <= center+size; ++i) centers.add(i)
  }
  const scores = new Map()
  for (const i of centers) {
    const hz = i*spacing
    if (hz < 18) continue
    let score = 0, count = 0
    for (let h = 1; h <= 12; ++h) {
      const k = hz*h/step, bin = Math.floor(k)
      if (bin+1 >= power.length) break
      const energy = power[bin] + (k-bin)*(power[bin+1]-power[bin])
      const strength = Math.min(1,energy*h**1.82/strongest)
      if (h === 1 && strength <= .003) break
      if (strength > .005) ++count
      score += strength**.63
    }
    if (count >= 3) scores.set(i,score)
  }
  const ranked = []
  for (const [i,score] of scores) {
    if (score >= 1.2 && score >= (scores.get(i-1) ?? 0) && score > (scores.get(i+1) ?? 0)) {
      ranked.push({i,score,hz:i*spacing})
    }
  }
  ranked.sort((a,b) => b.score-a.score)
  const found = []
  for (const p of ranked) {
    if (p.score < .30*ranked[0].score) break
    const duplicate = found.some(q => {
      const h = Math.round(p.hz/q.hz)
      if (h > 1 && Math.abs(p.hz-h*q.hz) < .63*resolution+.008*h) return true
      const distance = Math.abs(p.hz-q.hz)/resolution
      if (distance < .78 || (distance < 3.4 && q.score > 1.35*p.score)) return true
      if (distance >= 2.8) return false
      // Count only peaks with a valley between them. A vibrating
      // string can put several sidebands around the same pitch.
      for (let j = Math.min(p.i,q.i)+1; j < Math.max(p.i,q.i); ++j) {
        if ((scores.get(j) ?? 0) <= .66*p.score) return false
      }
      return true
    })
    if (!duplicate) found.push(p)
    if (found.length > 16) return []
  }
  return found
}

export function unison(peaks,power,sums,step,resolution) {
  if (peaks.length < 4) return
  const groups = roots(peaks,power,step,resolution)
  if (!groups.some(p => groups.some(q => p !== q && Math.abs(p.hz-q.hz) < Math.min(4,.018*p.hz)))) return
  const last = power.length-1
  const candidates = []
  const main = peaks.slice(0,300)
  for (const root of groups) {
    let weight = 0, moment = 0, matches = 0
    for (let h = 1; h <= 14; ++h) {
      const near = main.find(p => Math.abs(p.hz-h*root.hz) < .87*resolution+.011*h)
      if (!near) continue
      const w = Math.sqrt(near.peak)*h*h
      weight += w
      moment += w*near.hz/h
      if (h > 1 && near.peak*h*h > .012*peaks[0].peak) ++matches
    }
    if (matches < 2) continue
    const base = moment/weight
    const importance = (root.score/groups[0].score)**1.8
    for (let h = 1; h < 32; ++h) {
      const hz = h*base
      if (hz > last*step) break
      const radius = (resolution*1.8+.1*h)/step
      const a = Math.max(0,Math.floor(hz/step-radius)), b = Math.min(last,Math.ceil(hz/step+radius))
      const energy = sums[b]-sums[a]
      const relative = energy/peaks[0].peak
      if (relative*h < .003) continue
      const rank = importance*Math.min(1,relative*h*h*4)/h**1.8
      candidates.push({hz,rank,energy:energy/sums[last],distance:Infinity})
    }
  }

  // Cover distinct parts of the spectrum before spending the entire
  // oscillator budget on a few dense clusters around the fundamental.
  const picks = []
  while (picks.length < tones) {
    let best = 0, pick
    for (const p of candidates) {
      if (p.distance < .82*resolution) continue
      const score = p.rank*(1+88*Math.min(1,p.distance/16)**2)
      if (score > best) { best = score; pick = p }
    }
    if (!pick) break
    picks.push(pick)
    for (const p of candidates) p.distance = Math.min(p.distance,Math.abs(p.hz-pick.hz))
  }
  if (picks.length > 2) return {picks,pair:groups.length === 2}
}

// With two closely tuned sources the stereo measurements supply two
// equations. Estimate each direction from its principal component over
// the full example. Only constrain sources with a stable direction.
export function directions(frames,picks) {
  for (const [i,p] of picks.entries()) {
    if (!picks.some(q => p !== q && Math.abs(p.hz-q.hz) < 8)) continue
    let l = 0, r = 0, cross = 0
    for (const f of frames) {
      const m = f.slots[i]
      l += m.l
      r += m.r
      cross += Math.sqrt(m.l*m.r)*Math.cos(2*Math.PI*m.offset)
    }
    if (Math.hypot(l-r,2*cross) <= .8*(l+r)) continue
    const angle = .5*Math.atan2(2*cross,l-r)
    const direction = [Math.cos(angle),Math.sin(angle)]
    for (const f of frames) f.slots[i].direction = direction
  }
}
