// SPDX-License-Identifier: MIT
import {bands} from './detail.mjs'
import {plan} from './fft.mjs'

const clamp = x => Math.max(0,Math.min(1,x))
const frame = () => new Float64Array(3*bands)

// Allocate the same 24 tracks differently depending on what needs
// separation. The high end stretches with the modulator's bandwidth.
// Control points below 2 kHz keep their frequencies at every rate.
const layouts = {
  bass:[16,34,44,54,64,75,87,101,117,136,159,187,220,260,313,390,480,620,800,1060,1500,2100,4250,6700,12000],
  mid:[16,62,110,170,245,309,380,461,555,658,780,915,1077,1260,1470,1700,1970,2260,2600,3000,3450,4010,5160,7660,12000],
  treble:[16,63,140,254,456,746,932,1162,1360,1610,1930,2260,2660,3140,3610,4100,4680,5340,6080,6840,7630,8580,9720,10820,12000],
  attack:[16,90,244,512,935,1350,1820,2320,2780,3210,3640,4070,4500,4960,5440,5950,6480,7040,7620,8250,8910,9610,10360,11150,12000],
}

export function layout(focus,rate) {
  const top = Math.min(20000,Math.floor(.5*rate))
  if (focus === 'full') return Array.from({length:bands+1},(_,i) =>
    i === 0 ? 16 : Math.round(54*(top/54)**((i-1)/(bands-1))))
  if (typeof focus !== 'string' || !Object.hasOwn(layouts,focus)) {
    throw new TypeError('Choose full, bass, mid, treble, or attack focus.')
  }
  return layouts[focus].map(hz=>hz <= 2000 ? hz : 2000+Math.round((hz-2000)*(top-2000)/10000))
}

// Derive the time scales from the stored band edges. Presets and
// hand-edited designs need no extra fields to select the same windows.
export function attackBands(ranges) {
  // Only the edges below 2 kHz are independent of sample rate.
  return ranges.slice(0,7).every(([low],i)=>low === layouts.attack[i])
}

function resolution(ranges) {
  if (attackBands(ranges)) return [-2,-3,1150,1300]
  const count = hz => ranges.filter(([low])=>low < hz).length
  if (count(200) >= 11) return [2,1,155,280]
  if (count(2000)-count(300) >= 11) return [1,1,650,470]
  if (count(1000) <= 7) return [0,-1,310,380]
  return [0,0,310,380]
}

// A long window separates bass notes, and a short one follows the
// edges of clicks and consonants. Both filters change the same dry
// signal. Their gains add to one across the crossover.
function bank(left,right,rate,centers,bits,treble,startHz,widthHz) {
  const {n,re,im,run,reverse} = plan(bits)
  const half = n/2, hop = n/4
  const window = Float64Array.from({length:n},(_,i) => .5-.5*Math.cos(2*Math.PI*(i+.5)/n))
  const weight = new Float64Array(half+1), index = new Uint8Array(half+1), blend = weight.slice()
  let bin = 0
  for (let k = 0; k <= half; ++k) {
    const hz = k*rate/n
    const x = clamp((hz-startHz)/widthHz)
    const high = x*x*(3-2*x)
    weight[k] = treble ? high : 1-high
    if (hz > 20000) weight[k] *= clamp((21000-hz)/1000)
    while (bin < bands-2 && hz > centers[bin+1]) ++bin
    index[k] = 3*bin
    const fraction = clamp((hz-centers[bin])/(centers[bin+1]-centers[bin]))
    blend[k] = fraction*fraction*(3-2*fraction)
  }

  function forward(start) {
    re.fill(0)
    im.fill(0)
    const end = Math.min(n,left.length-start)
    for (let i = Math.max(0,-start); i < end; ++i) {
      re[reverse[i]] = left[start+i]*window[i]
      im[reverse[i]] = right[start+i]*window[i]
    }
    run()
  }

  // Each band stores the left power, right power, and the real part
  // of the cross spectrum. Split each bin between its two neighbors.
  function measure() {
    const rows = []
    for (let j = 0; j <= Math.ceil(left.length/hop); ++j) {
      forward(j*hop-half)
      const sums = frame()
      for (let k = 0; k <= half; ++k) {
        if (!weight[k]) continue
        const mirror = k ? n-k : 0
        const a = re[k]+re[mirror], b = im[k]-im[mirror]
        const c = im[k]+im[mirror], d = re[mirror]-re[k]
        const l = a*a+b*b, r = c*c+d*d, cross = a*c+b*d
        const pos = index[k]
        const scale = weight[k]*(k && k !== half ? 2 : 1)/(1.5*n*n)
        const u = scale*(1-blend[k]), v = scale*blend[k]
        sums[pos] += l*u
        sums[pos+1] += r*u
        sums[pos+2] += cross*u
        sums[pos+3] += l*v
        sums[pos+4] += r*v
        sums[pos+5] += cross*v
      }
      rows.push(sums)
    }
    return rows
  }

  // Apply the same real, symmetric stereo matrix to both quadratures.
  // Repack the channels and conjugate for the inverse transform. Only
  // the difference from unity is added to the two output buffers.
  function add(out, matrices) {
    const real = new Float64Array(n), imaginary = new Float64Array(n)
    const row = frame()
    for (let j = -hop; j < left.length+half; j += hop) {
      const start = j-half
      const t = clamp(j/left.length)*(matrices.length-1)
      const i = Math.min(matrices.length-2,Math.floor(t))
      for (let k = 0; k < row.length; ++k) {
        row[k] = matrices[i][k]*(1-t+i) + matrices[i+1][k]*(t-i)
      }
      forward(start)
      real.fill(0)
      imaginary.fill(0)
      for (let k = 0; k <= half; ++k) {
        if (!weight[k]) continue
        const mirror = k ? n-k : 0
        const a = re[k]+re[mirror], b = im[k]-im[mirror]
        const c = im[k]+im[mirror], d = re[mirror]-re[k]
        const pos = index[k], u = 1-blend[k], v = blend[k]
        const ll = u*row[pos]+v*row[pos+3]
        const rr = u*row[pos+1]+v*row[pos+4]
        const lr = u*row[pos+2]+v*row[pos+5]
        const l = ll*a+lr*c, m = ll*b+lr*d, r = lr*a+rr*c, s = lr*b+rr*d
        const scale = .5*weight[k]
        real[k] = scale*(l-s)
        imaginary[k] = -scale*(m+r)
        real[mirror] = scale*(l+s)
        imaginary[mirror] = scale*(m-r)
      }
      for (let k = 0; k < n; ++k) {
        re[reverse[k]] = real[k]
        im[reverse[k]] = imaginary[k]
      }
      run()
      // Four overlapping squared Hann windows sum to 3/2, including
      // the start and end of the file because the input is zero padded.
      const end = Math.min(n,left.length-start)
      for (let k = Math.max(0,-start); k < end; ++k) {
        const scale = window[k]/(1.5*n)
        out[0][start+k] += re[k]*scale
        out[1][start+k] -= im[k]*scale
      }
    }
  }
  return {measure,add,hop}
}

export function filterBank(left,right,rate,ranges) {
  const centers = ranges.map(([low,high]) => Math.sqrt(low*high))
  const bits = Math.round(Math.log2(.083*rate))
  const [lo,hi,start,width] = resolution(ranges)
  const sections = [bank(left,right,rate,centers,bits+lo,false,start,width),
    bank(left,right,rate,centers,bits-2+hi,true,start,width)]
  function measure(count) {
    const frames = Array.from({length:count},frame)
    for (const section of sections) {
      const measured = section.measure()
      for (let i = 0; i < count; ++i) {
        const t = i*left.length/(section.hop*(count-1))
        const j = Math.min(measured.length-2,Math.floor(t))
        for (let k = 0; k < frames[i].length; ++k) {
          frames[i][k] += measured[j][k]*(1-t+j)+measured[j+1][k]*(t-j)
        }
      }
    }
    return frames
  }
  return {measure, add(out,matrices) { for (const section of sections) section.add(out,matrices) }}
}
