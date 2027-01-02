// SPDX-License-Identifier: MIT
import {bands} from './detail.mjs'

// Retain the fine residual until track assignment is complete. Low
// frequencies need closer spacing. Share the grid between all FFT sizes.
export const cells = 384
const step = Math.log(1 + 20000 / 240) / cells
const edge = i => 240 * Math.expm1(i * step)
export const cell = hz => Math.min(cells - 1, Math.floor(Math.log1p(hz / 240) / step))

// Choose the bandpasses once per patch, after removing pitched modes. A
// low floor on the cost leaves room for a quiet contact next to a loud
// sustained sound. Filter coefficients then stay fixed while playing.
export function partition(frames) {
  const energy = new Float64Array(cells)
  for (const {residual,weight,total} of frames) {
    if (!total) continue
    const gain = weight / Math.sqrt(total)
    for (let i = 0; i < cells; ++i) energy[i] += gain * (residual[3*i] + residual[3*i+1])
  }
  const mass = energy.reduce((x,y) => x+y,0)
  const cost = energy.map(x => (x / Math.max(mass, 1e-18) + .018 / cells) ** .43)
  const target = cost.reduce((x,y) => x+y,0)/bands
  const ranges = [], split = new Uint16Array(bands+1)
  let sum = 0, start = 0
  for (let i = 0; i < bands; ++i) {
    let end = start
    do { sum += cost[end++] }
    while (end < cells - (bands-1-i) && (i === bands-1 || sum < (i+1)*target))
    split[i+1] = end
    // Center around the energy in this interval. At a steep roll-off
    // the useful part of a band can be much narrower than the interval.
    let power = 0, moment = 0, second = 0
    for (let j = start; j < end; ++j) {
      const hz = edge(j+.5), width = edge(j+1)-edge(j)
      power += energy[j]
      moment += energy[j]*hz
      second += energy[j]*(hz*hz + width*width/12)
    }
    const span = edge(end)-edge(start)
    const center = power ? moment/power : edge(start)+.5*span
    const variance = power ? Math.max(0,second/power-center*center) : span*span/12
    const half = Math.max(9,.006*center,Math.min(.73*span, 2.08*Math.sqrt(variance)))
    const lo = Math.max(16, Math.round(center-half))
    const hi = Math.min(20000,Math.max(lo+8,Math.round(center+half)))
    ranges.push([lo,hi])
    start = end
  }
  for (const frame of frames) {
    const data = frame.residual
    const r = new Float64Array(3*bands)
    for (let i = 0; i < bands; ++i) {
      for (let j = split[i]; j < split[i+1]; ++j) {
        r[3*i] += data[3*j]
        r[3*i+1] += data[3*j+1]
        r[3*i+2] += data[3*j+2]
      }
    }
    frame.residual = r
  }
  return ranges
}
