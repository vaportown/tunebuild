// SPDX-License-Identifier: MIT
import {unpackDetail} from './detail.mjs'

// Match Sustain::locate for the detailed player's playhead. The neural
// projection has its own, coarser time grid.
function sustain(curve) {
  const level = p => p[1]+p[2]
  const limit = .08*curve.reduce((m,p)=>Math.max(m,level(p)),0)
  let begin = 0, length = -1, start = 0
  for (let i = 1; i < curve.length; ++i) {
    const a = curve[i-1], b = curve[i]
    const from = level(a), to = level(b)
    const crossing = () => a[0]+(b[0]-a[0])*(limit-from)/(to-from)
    if (from < limit && to >= limit) begin = crossing()
    const end = from >= limit && to < limit
    if (end || (i+1 === curve.length && to >= limit)) {
      const width = (end ? crossing() : b[0])-begin
      if (width > length) { start = begin; length = width }
    }
  }
  return [start+.37*length,start+.74*length]
}

function reader(curve) {
  let i = 0
  const point = []
  return t => {
    while (i+2 < curve.length && curve[i+1][0] < t) ++i
    const a = curve[i], b = curve[i+1]
    const x = (t-a[0])/(b[0]-a[0])
    for (let k = 1; k < a.length; ++k) point[k] = a[k]+x*(b[k]-a[k])
    return point
  }
}

const rows = 23, columns = 384
const position = hz => Math.max(0,Math.min(rows-1,2*Math.log2(hz/16)))
const plane = () => Array.from({length:rows},()=>new Float32Array(columns+1))

// Sample the stored weights once per selection, before performance and
// effects. Half-octave rows are ordered from bass to treble. In a short
// attack use the strongest point in each pixel's span so a contact that
// falls between two display columns remains visible.
export function plot(detail) {
  const {envelope,partials,orders,carriers,noise,transients,ranges} = unpackDetail(detail)
  const pitched = plane(), diffuse = plane()
  const tones = partials.map((track,i) => track.length && {read:reader(track),i}).filter(Boolean)
  const pitch = new Float64Array(partials.length)
  const bands = []
  for (const [i,track] of noise.entries()) {
    if (!track.length) continue
    const first = position(ranges[i][0]), last = position(ranges[i][1])
    bands.push({read:reader(track), first, last})
  }
  const body = reader(envelope)
  const contact = transients.length ? reader(transients) : null
  let j = 0, peak = 0
  for (let column = 0; column <= columns; ++column) {
    let t = column/columns
    let [,left,right] = body(t)
    while (j < envelope.length && envelope[j][0]*columns < column+.5) {
      const p = envelope[j++]
      if (p[1]+p[2] > left+right) { t = p[0]; left = p[1]; right = p[2] }
    }
    const burst = contact ? contact(t)[1] : 1
    let sum = 0
    function power(a,b) {
      sum += a*a+b*b
      return (a*left)**2+(b*right)**2
    }
    for (const {read,i} of tones) {
      const [,hz,a,b] = read(t)
      pitch[i] = orders[i] ? pitch[carriers[i]]*orders[i] : hz
      const x = position(pitch[i])
      const low = Math.min(rows-2,Math.floor(x)), fraction = x-low
      const value = power(a,b)
      pitched[low][column] += value*(1-fraction)
      pitched[low+1][column] += value*fraction
    }
    for (const {read,first,last} of bands) {
      const [,a,b] = read(t)
      const value = power(a,b)*burst*burst/(last-first+1)
      for (let k = Math.floor(first); k <= Math.ceil(last); ++k) {
        const width = Math.min(k+1,last+1)-Math.max(k,first)
        diffuse[k][column] += value*width
      }
    }
    const gain = 1/Math.max(sum,1e-8)
    for (let i = 0; i < rows; ++i) {
      pitched[i][column] *= gain
      diffuse[i][column] *= gain
      peak = Math.max(peak,pitched[i][column]+diffuse[i][column])
    }
  }
  return {pitched,diffuse,peak:peak || 1,tones:tones.length,bands:bands.length,sustain:sustain(envelope)}
}
