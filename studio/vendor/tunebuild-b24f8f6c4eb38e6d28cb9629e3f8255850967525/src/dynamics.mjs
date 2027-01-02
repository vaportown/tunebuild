// SPDX-License-Identifier: MIT
import {envelopeLimit} from './detail.mjs'

// Spend each additional point on the largest interpolation error left in
// the curve. Bounded even for adversarial alternating full scale and silence.
export function refinement(points, error) {
  const result = [points[0], points.at(-1)]
  const pending = []
  function split(a, b) {
    let worst = 1, index = -1
    const left = points[a], right = points[b]
    const scale = 1 / (right[0] - left[0])
    for (let i = a + 1; i < b; ++i) {
      const value = error(points[i], left, right, (points[i][0] - left[0]) * scale)
      if (value > worst) { worst = value; index = i }
    }
    if (index !== -1) pending.push({a, b, worst, index})
  }
  split(0, points.length - 1)
  function best() {
    let j = 0
    for (let i = 1; i < pending.length; ++i) if (pending[i].worst > pending[j].worst) j = i
    return j
  }
  let top = best()
  return {
    get size() { return result.length },
    get error() { return pending[top]?.worst ?? 0 },
    next() {
      const {a, b, index} = pending[top]
      pending[top] = pending[pending.length - 1]
      pending.pop()
      result.push(points[index])
      split(a, index)
      split(index, b)
      top = best()
    },
    finish: () => result.sort((a, b) => a[0] - b[0]),
  }
}

export function simplify(points, limit, error) {
  const curve = refinement(points,error)
  while (curve.size < limit && curve.error) curve.next()
  return curve.finish()
}

export function profile(left, right, rate, steady = false) {
  const length = left.length, duration = length / rate
  const n = Math.ceil(duration * 1000)
  const energy = new Float64Array(n), sums = new Float64Array(n+1), bass = new Float64Array(n+1)
  let peak = 0, loudest = 0, active = 0
  for (let i = 0; i < n; ++i) {
    const a = Math.round(i * length / n), b = Math.round((i + 1) * length / n)
    let power = 0, l = 0, r = 0
    for (let j = a; j < b; ++j) {
      power += left[j] ** 2 + right[j] ** 2
      l += left[j]
      r += right[j]
    }
    bass[i+1] = bass[i] + (l*l+r*r)/(2*(b-a)**2)
    energy[i] = power / (2 * (b-a))
    sums[i+1] = sums[i] + energy[i]
    if (energy[i] > peak) { peak = energy[i]; loudest = i }
  }
  const mean = (start, end) => {
    const a = Math.max(0, start), b = Math.min(n, end)
    return a < b ? Math.max(0, sums[b] - sums[a]) / (b-a) : 0
  }
  const first = energy.findIndex(x => x > peak * .01)
  const last = energy.findLastIndex(x => x > peak * .01)
  const quarter = Math.max(1, Math.round((n - first) / 4))
  const decays = loudest - first < quarter && mean(first, first + quarter) * quarter > .46 * sums[n] &&
    mean(first + 3 * quarter, n) * quarter < .10 * sums[n]
  const impulse = peak > 12 * sums[n] / n
  // Separate an attack from a low tone's recurring zero crossings by
  // comparing power before and after it over more than a few samples.
  const hits = []
  for (let i = 0; i < n; ++i) {
    if (energy[i] > peak * .005) ++active
    const floor = mean(i - 18, i)
    if (energy[i] < peak * .00006 || energy[i] < 3 * floor) continue
    const onset = mean(i, i + 3)
    if (onset < 4 * floor || energy[i] < .11 * onset) continue
    const score = (onset + .25 * energy[i]) / (.0008 * peak + floor)
    const prev = hits.at(-1)
    if (prev && i - prev.i < 12) {
      if (score > prev.score) { prev.i = i; prev.score = score }
    } else hits.push({i, score})
  }
  const maxHits = Math.max(96, Math.round(6 * duration))
  if (hits.length > maxHits) {
    hits.sort((a,b) => b.score - a.score)
    hits.length = maxHits
    hits.sort((a,b) => a.i-b.i)
  }
  for (const h of hits) {
    const initial = mean(h.i, h.i + 4)
    h.fast = initial > 4 * mean(h.i + 9, h.i + 25) || initial > 3 * mean(h.i + 25, h.i + 52)
  }
  const events = steady ? [] : hits.filter(h => h.fast || (h.i > 3 && h.score > 8) || decays || impulse)
  const sparse = impulse && active < .17 * n && hits.length < 20

  // A uniform grid supplies the body. Additional measurement times straddle
  // each contact. Quantize before fitting, so adjacent times stay distinct.
  const count = Math.max(8, Math.min(1450, Math.ceil(duration / Math.max(.004, Math.min(.016, duration / 120)))))
  const times = new Set()
  for (let i = 0; i <= count; ++i) times.add(Math.round(65535 * i / count))
  for (const {i} of events) {
    for (const dt of [-2, .5, 4, 11, 24, 45]) {
      if (i+dt > 0 && i+dt < n) times.add(Math.round(65535 * (i+dt) / n))
    }
  }
  let index = -1
  const grid = [...times].sort((a,b) => a-b).map(key => {
    const t = key / 65535, tick = t*n
    while (events[index+1]?.i <= tick) ++index
    const hit = events[index]
    const elapsed = hit ? tick - hit.i : Infinity
    return {t, elapsed, fast: hit?.fast && elapsed < 26, power: mean(Math.floor(tick)-3,Math.floor(tick)+4)}
  })

  // Average over a few periods of the bass in sustained sounds. Near a
  // contact, narrow the window and keep actual zeroes between events.
  index = -1
  const levels = new Float64Array(n)
  let peakLevel = 0
  for (let i = 0; i < n; ++i) {
    if (!energy[i]) continue
    while (events[index+1]?.i <= i) ++index
    const event = events[index]
    const age = event ? i - event.i : Infinity
    const l = Math.max(0,i-8), r = Math.min(n,i+9)
    const low = (bass[r]-bass[l])/Math.max(1e-14,sums[r]-sums[l])
    const window = low < .09 ? 1 : low < .45 ? 2 : low < .8 ? 4 : low < .94 ? 8 : 23
    const width = steady ? 48 : Math.min(window, event?.fast ? Math.min(20, Math.floor(age * .19)) : Math.min(23, 1 + Math.floor(age * .48)))
    const a = Math.max(i - width, event?.i ?? 0)
    const b = Math.min(i + width + 1, events[index+1]?.i ?? n)
    const value = Math.sqrt(mean(a, b))
    levels[i] = value
    peakLevel = Math.max(peakLevel, value)
  }
  const points = []
  function add(t, value) {
    const time = Math.round(t * 65535 / n) / 65535
    if (points.at(-1)?.[0] !== time) points.push([time, .16 * value / peakLevel])
  }
  add(0, levels[0])
  for (let i = 0; i < n; ++i) {
    // An impulse in the very last bin must start before the player's
    // end fade, even at 8 kHz and a quarter of its original duration.
    if (i && i < n-1 && levels[i] && !levels[i-1]) add(i, 0)
    add(i+.5, levels[i])
    if (i+1 < n && levels[i] && !levels[i+1]) add(i+1, 0)
  }
  add(n, levels[n-1])
  const envelope = levelEnvelope(points)
  const compact = compactEnvelope(points,duration)
  const rests = []
  for (let i = 0; i < n;) {
    if (energy[i]) { ++i; continue }
    const start = i
    while (i < n && !energy[i]) ++i
    rests.push([start/n,i/n])
  }
  return {grid, envelope, compact, decays, sparse, impulse, first, last, peak, rests}
}

// Fit the measured level over the whole interval between each pair of
// TXL1 knots. Taking the peak in each cell would hold a tiny impact for
// tens of milliseconds. Sampling just the knot could miss it altogether.
export function compactEnvelope(points,duration = 0) {
  const diagonal = new Float64Array(257), off = diagonal.slice(), rhs = diagonal.slice()
  const gain = diagonal.slice()
  // The compact player reaches each target one control interval after
  // reading it. Compensate most of this lag for measurements. Preserve
  // the endpoints and the unshifted times in an authored design.
  const step = Math.max(.0005,Math.min(.004,.006*duration))
  function clock(t) {
    if (!duration) return t
    const ramp = Math.min(1,Math.max(0,t*duration/.03-1))
    const offset = .8*Math.min(step,.001+.003*ramp)/duration
    return t-Math.min(offset,t*.5,(1-t)*.5)
  }
  for (let j = 1; j < points.length; ++j) {
    const a = points[j-1], b = points[j]
    const span = b[0]-a[0]
    // Integrate in the decoder's square-root coordinate. On a uniform
    // time grid the first observation can skip several control points.
    const from = Math.sqrt(a[0]), width = Math.sqrt(b[0])-from
    const cells = Math.max(1,Math.ceil(512*width))
    // Two-point Gaussian quadrature. Use a compromise between fitting
    // amplitude and fitting power so short contacts keep their weight.
    for (let k = 0; k < cells; ++k) {
      for (const side of [-1,1]) {
        const s = from+width*(k+.5+side/Math.sqrt(12))/cells
        const u = (s*s-a[0])/span
        const target = Math.max(0, a[1]+u*(b[1]-a[1]))**1.5
        const p = 256*Math.sqrt(clock(s*s))
        const i = Math.min(255,Math.floor(p))
        const y = p-i, x = 1-y, dt = s*width/cells
        diagonal[i] += dt*x*x
        diagonal[i+1] += dt*y*y
        off[i] += dt*x*y
        rhs[i] += dt*x*target
        rhs[i+1] += dt*y*target
      }
    }
  }
  // A sample touches only two neighbors. Project the tridiagonal
  // least-squares solution onto nonnegative levels one knot at a time.
  for (let pass = 0; pass < 16; ++pass) {
    for (let i = 0; i <= 256; ++i) {
      const l = i ? off[i-1]*gain[i-1] : 0, r = i < 256 ? off[i]*gain[i+1] : 0
      if (diagonal[i]) gain[i] = Math.max(0,(rhs[i]-l-r)/diagonal[i])
    }
  }
  return Array.from(gain,v=>Math.min(1,v**(2/3)))
}

function levelEnvelope(points, limit = envelopeLimit) {
  return simplify(points, limit, (p,a,b,t) => {
    // Preserve the edges of a rest even when the preceding tail sits
    // below the error budget. Never interpolate a faint ramp across it.
    let worst = 0
    for (let i = 1; i < p.length; ++i) {
      const error = Math.abs(p[i] - (a[i] + t * (b[i] - a[i])))
      worst = Math.max(worst, !p[i] && error > 0 ? 2 + error*65535 : error / (.00008 + .026 * p[i]))
    }
    return worst
  })
}

// A frequency window can straddle an entire rest. Put its edges back
// after making the level curve and before quantizing the patch.
export function gate(levels, rests, duration, limit = envelopeLimit) {
  if (!rests.length) return levels
  const output = new Map()
  const silent = Array(levels[0].length-1).fill(0)
  const key = t => Math.round(t*65535)
  let j = 0
  for (const [time,...value] of levels) {
    while (j < rests.length && rests[j][1] < time) ++j
    if (j === rests.length || time < rests[j][0]) output.set(key(time),value)
  }
  let cursor = 0
  function keep(t) {
    while (cursor+2 < levels.length && levels[cursor+1][0] < t) ++cursor
    const a = levels[cursor], b = levels[cursor+1]
    const f = (t-a[0])/(b[0]-a[0])
    output.set(key(t),a.slice(1).map((v,i) => v + (b[i+1]-v)*f))
  }
  const ramp = .00045/duration
  for (const [a,b] of rests) {
    if (a > 0) keep(Math.max(0,a-ramp))
    output.set(key(a),silent)
    output.set(key(b),silent)
    if (b < 1) keep(Math.min(1,b+ramp))
  }
  const points = Array.from(output, ([t,value]) => [t/65535,...value]).sort((a,b) => a[0]-b[0])
  return points.length > limit ? levelEnvelope(points,limit) : points
}

// Zero-delay smoothing of an energy series measured in 1 ms bins.
function smooth(series, ms) {
  const next = series.slice()
  const k = 1 - Math.exp(-Math.SQRT2/ms)
  for (let i = 1; i < next.length; ++i) next[i] = next[i-1] + k*(next[i]-next[i-1])
  for (let i = next.length-2; i >= 0; --i) next[i] = next[i+1] + k*(next[i]-next[i+1])
  return next
}

function energy(left, right, rate, high = false) {
  const count = Math.ceil(left.length*1000/rate)
  const values = new Float64Array(count)
  let l = 0, r = 0
  const k = 1 - Math.exp(-2*Math.PI*2600/rate)
  for (let i = 0, at = 0; i < count; ++i) {
    const end = Math.round((i+1)*left.length/count)
    let power = 0
    for (; at < end; ++at) {
      if (high) {
        l += k*(left[at]-l)
        r += k*(right[at]-r)
      }
      power += (left[at]-l)**2 + (right[at]-r)**2
    }
    values[i] = power
  }
  return values
}

function reduceLevels(levels, tolerance) {
  const points = [[0,levels[0]]]
  for (let i = 0; i < levels.length; ++i) points.push([(i+.5)/levels.length,levels[i]])
  points.push([1,levels.at(-1)])
  return simplify(points,envelopeLimit,(p,a,b,t) =>
    Math.abs(p[1]-a[1]-t*(b[1]-a[1])) / (tolerance*(p[1]+.025)))
}

// Put the short crackles back into the residual layer alone. The larger
// windows used to separate nearby frequencies smooth them out.
export function transients(left, right, rate) {
  const high = energy(left,right,rate,true)
  const fast = smooth(high,.75), slow = smooth(high,16)
  const floor = .008 * high.reduce((s,v)=>s+v,0)/high.length + 1e-15
  const gains = fast.map((v,i) => Math.min(6,Math.sqrt((v+floor)/(slow[i]+floor))))
  return reduceLevels(gains,.085)
}

// Interference and diffuse attacks affect measured levels on the two
// sides differently. Fit their remaining gain error on a common grid.
// Limit boosts in the quietest regions and leave digital rests intact.
export function balance(left, right, rate, out, envelope, limit = envelopeLimit, options = {}) {
  const sum = a => a.reduce((s,v)=>s+v,0)
  const narrow = limit > envelopeLimit
  // Wider bands in a wash contain more diffuse energy. Average over
  // a longer window to avoid chasing peaks of one noise realization.
  const fast = narrow && !options.average
  // For a series of contacts, retain the gaps between neighboring peaks.
  // A slightly longer window on the output damps noise in the divisor.
  const referenceMs = options.series ? 1.2 : fast ? 1.4 : 2.5
  const outputMs = options.series ? 1.35 : fast ? 1.6 : 2.5
  const exponent = options.series ? .48 : narrow ? .47 : .42
  const reference = [left,right].map(x => smooth(energy(x,x,rate),referenceMs))
  const rendered = out.map(x => smooth(energy(x,x,rate),outputMs))
  const total = sum(reference[0]) + sum(reference[1])
  const power = Math.max(1e-20, sum(rendered[0])+sum(rendered[1]))
  const scale = total / power
  const n = reference[0].length, floor = .002*total/n + 1e-15
  let j = 0, peak = 0
  const levels = []
  for (let i = 0; i < n; ++i) {
    const t = (i+.5)/n
    while (envelope[j+1][0] < t) ++j
    const a = envelope[j], b = envelope[j+1]
    const mix = (t-a[0])/(b[0]-a[0])
    const point = [t,0,0]
    for (let k = 0; k < 2; ++k) {
      const from = a[k+1] ?? a[1], to = b[k+1] ?? b[1]
      const level = from+(to-from)*mix
      const ratio = (reference[k][i]+floor)/(scale*rendered[k][i]+floor)
      const correction = ratio**exponent
      const gain = narrow ? Math.min(5,Math.max(.02,correction)) : Math.min(2.8,Math.max(.16,correction))
      point[k+1] = level*gain
      peak = Math.max(peak,point[k+1])
      if (narrow) {
        const weight = Math.sqrt(.00001+rendered[k][i]*n/power)/Math.max(.0001,level)
        point[k+3] = weight**.2/(.002+point[k+1])**.3
      }
    }
    levels.push(point)
  }
  levels.unshift([0,...levels[0].slice(1)])
  levels.push([1,...levels.at(-1).slice(1)])
  if (!narrow) return levelEnvelope(levels)
  // Spend more points on level changes that also move the output.
  // A large correction during near-cancellation can be nearly inaudible.
  const factor = Math.min(1,.2/peak)
  return simplify(levels,limit,(p,a,b,t) => 1e4*Math.max(
    p[3]*Math.abs(p[1]-a[1]-t*(b[1]-a[1])),
    p[4]*Math.abs(p[2]-a[2]-t*(b[2]-a[2]))
  )).map(([t,l,r]) => [t,l*factor,r*factor])
}
