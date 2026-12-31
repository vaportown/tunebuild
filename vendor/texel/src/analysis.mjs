// SPDX-License-Identifier: MIT
// A partial can move independently of the fundamental. Leave diffuse energy
// in ten stereo bands, including frames with no pitched components.
const edges = [30, 90, 180, 350, 660, 1200, 2100, 3500, 5500, 8300, 13500]
const turn = 2 * Math.PI
const clamp = (x, min, max) => Math.max(min, Math.min(max, x))

function dynamics(left, right, rate) {
  const step = Math.round(rate / 1000)
  const power = new Float64Array(Math.ceil(left.length / step))
  let total = 0, peak = 0, index = 0
  for (let i = 0; i < power.length; i++) {
    const start = i * step, end = Math.min(start + step, left.length)
    let sum = 0
    for (let j = start; j < end; j++) sum += left[j] ** 2 + right[j] ** 2
    power[i] = sum / (2 * (end - start))
    total += power[i]
    if (power[i] > peak) { peak = power[i]; index = i }
  }

  const count = left.length / step
  // Compare the beginning and end relative to the sound's onset. Leading
  // silence must not turn a decaying strike into a sustained note.
  const first = power.findIndex(value => value >= peak * 0.01)
  const quarter = (count - first) / 4
  const energy = (start, end) =>
    power.subarray(Math.floor(start), Math.ceil(end)).reduce((a, b) => a + b, 0)
  const impulse = count * peak > 12 * total
  const decays = index - first < quarter && energy(first, first + quarter) > total * 0.45 &&
    energy(first + 3 * quarter, count) < total * 0.10
  // At long durations the last warped cells span several dozen milliseconds.
  // Include the whole cell so a short pulse cannot fall between two samples.
  const envelope = Array.from({length: 257}, (_, i) => {
    const center = (i / 256) ** 2 * count
    const attack = impulse || decays ? Math.min(22, 2 + center * 0.5) : 22
    const radius = Math.max(attack, 2 * (i + 1) * count / (256 * 256))
    const start = count * (Math.max(0, i - 0.5) / 256) ** 2
    const end = count * ((i + 0.5) / 256) ** 2
    let sum = 0, weight = 0, present = false
    for (let j = Math.max(0, Math.floor(center - radius)); j < Math.min(power.length, center + radius); j++) {
      const w = Math.max(0, 1 - Math.abs(j + 0.5 - center) / radius)
      // The wider averaging window must not fill a silent cell before a hit.
      if (power[j] && j + 1 > start && j < end) present = true
      sum += power[j] * w
      weight += w
    }
    return present ? Math.sqrt(sum / weight) : 0
  })
  const max = Math.max(...envelope)
  return {envelope: envelope.map(v => 0.16 * v / max), peak, decays, impulse}
}

// Put left in the real part and right in the imaginary part of one FFT.
// Conjugate symmetry recovers both spectra, even for opposite-polarity stereo.
function spectrum(left, right, rate, length) {
  const bits = Math.ceil(Math.log2(2 * length)), n = 2 ** bits
  const re = new Float64Array(n), im = new Float64Array(n), reverse = new Uint32Array(n)
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2)
  for (let i = 1; i < n; i++) reverse[i] = (reverse[i >> 1] >> 1) | ((i & 1) << (bits - 1))
  for (let i = 0; i < n / 2; i++) {
    cos[i] = Math.cos(turn * i / n)
    sin[i] = Math.sin(turn * i / n)
  }
  const window = Float64Array.from({length}, (_, i) => 0.5 - 0.5 * Math.cos(turn * (i + 0.5) / length))
  const scale = 1 / (2 * n * length * 0.375)
  const hz = rate / n, resolution = n / length
  const last = Math.min(n / 2 - 1, Math.floor(edges.at(-1) / hz))
  const first = 1
  const band = new Uint8Array(last + 1)
  for (let i = first; i <= last; i++) {
    while (band[i] < 9 && i * hz >= edges[band[i] + 1]) band[i]++
  }
  const power = new Float64Array(last + 2), bins = new Float64Array((last + 1) * 3)
  function add(dest, i) {
    const k = band[i] * 3
    for (let j = 0; j < 3; j++) dest[k + j] += bins[i * 3 + j]
  }
  return (center, pad) => {
    const offset = Math.round(center - length / 2)
    const start = pad ? offset : clamp(offset, 0, left.length - length)
    re.fill(0)
    im.fill(0)
    for (let i = Math.max(0, -start); i < Math.min(length, left.length - start); i++) {
      re[reverse[i]] = left[start + i] * window[i]
      im[reverse[i]] = right[start + i] * window[i]
    }
    for (let half = 1; half < n; half *= 2) {
      const step = n / (2 * half)
      for (let base = 0; base < n; base += 2 * half) {
        for (let i = base, j = 0; i < base + half; i++, j += step) {
          const b = i + half
          const u = re[b] * cos[j] - im[b] * sin[j]
          const v = re[b] * sin[j] + im[b] * cos[j]
          re[b] = re[i] - u
          im[b] = im[i] - v
          re[i] += u
          im[i] += v
        }
      }
    }
    const bands = new Float64Array(30)
    let total = 0, strongest = first
    for (let k = first; k <= last; k++) {
      const a = re[k] + re[n - k], b = im[k] - im[n - k]
      const c = im[k] + im[n - k], d = re[n - k] - re[k]
      const l = (a * a + b * b) * scale, r = (c * c + d * d) * scale
      power[k] = l + r
      total += power[k]
      if (power[k] > power[strongest]) strongest = k
      bins[3 * k] = l
      bins[3 * k + 1] = r
      bins[3 * k + 2] = (a * c + b * d) * scale
      add(bands, k)
    }
    // Fit the peak of the log spectrum between bins. Compare both shoulders
    // outside the Hann main lobe so broad noise stays in the noise bands.
    const peaks = []
    for (let k = first + 1; k < last; k++) {
      const p = power[k]
      if (p < power[k - 1] || p <= power[k + 1] || p * resolution < total * 0.0001) continue
      const a = Math.log(Math.max(1e-30, power[k - 1]) / p)
      const b = Math.log(Math.max(1e-30, power[k + 1]) / p)
      const bin = k + clamp((a - b) / (2 * (a + b) || 1), -0.5, 0.5)
      let shoulders = 0, count = 0
      for (const sign of [-1, 1]) {
        for (const offset of [1.9, 2.25, 2.6, 3]) {
          const side = Math.round(bin + sign * offset * resolution)
          if (side >= first && side <= last) { shoulders += power[side]; count++ }
        }
      }
      if (bin * hz >= 23 && p * count > 24 * shoulders) peaks.push({bin, power: p})
    }
    peaks.sort((a, b) => b.power - a.power)
    const used = new Uint8Array(last + 1), partials = []
    let tonal = 0
    for (const {bin} of peaks) {
      if (partials.length === 24) break
      if (used[Math.round(bin)]) continue
      const energy = new Float64Array(30)
      let l = 0, r = 0
      for (let i = Math.max(first, Math.ceil(bin - 3 * resolution)); i <= Math.min(last, bin + 3 * resolution); i++) {
        if (used[i]) continue
        used[i] = 1
        l += bins[i * 3]
        r += bins[i * 3 + 1]
        add(energy, i)
      }
      partials.push({hz: bin * hz, l, r, energy})
      tonal += l + r
    }
    // A rapid glide can spread over many bins. A compact group of bins
    // around the maximum warrants a shorter window. Ignore distributed hiss.
    const broad = power[strongest] * resolution > 0.05 * total
    let nearby = 0
    if (strongest * hz >= 300 && tonal < 0.25 * total) {
      const radius = Math.ceil(200 / hz)
      for (let i = Math.max(first, strongest - radius); i <= Math.min(last, strongest + radius); i++) {
        nearby += power[i]
      }
    }
    return {partials, total, bands, tonal, broad, glide: nearby > 0.23 * total}
  }
}

// Keep a tone in one oscillator even if another becomes louder. After a gap,
// only reconnect a close match. Unrelated tones get independent pitch curves.
function tracksOf(frames) {
  const tracks = []
  let total = 0
  for (const [i, {partials, total: power}] of frames.entries()) {
    total += power * (i + 0.5)
    for (const p of partials) {
      let cost = 1, match
      for (const track of tracks) {
        const last = track.points.at(-1)
        if (last.i === i) continue
        const gap = i - last.i
        const prior = track.points.at(-2)
        // Extrapolate briefly when two peaks merge. Frame centers are at
        // (i + 0.5)², so the elapsed time between neighbors grows with i.
        const drift = gap <= 12 && prior && prior.i + 1 === last.i
          ? (last.hz - prior.hz) * gap * (i + last.i + 1) / (2 * last.i) : 0
        const scale = (gap > 3 ? 0.012 : 0.055) * last.hz + (gap > 3 ? 2 : 20)
        const delta = Math.abs(last.hz + drift - p.hz) / (scale + 0.5 * Math.abs(drift))
        if (delta < cost) { cost = delta; match = track }
      }
      if (!match) { match = {points: [], energy: 0, coverage: 0}; tracks.push(match) }
      match.points.push({...p, i})
      match.coverage += 2 * i + 1
      match.energy += (p.l + p.r) * (i + 0.5)
    }
  }
  // Reject brief coincidences between random peaks. A sustained overtone
  // can remain audible even if its energy is small relative to the source.
  return tracks.filter(t => t.points.length > 1 &&
      (t.energy > 0.003 * total || t.coverage > 0.35 * frames.length ** 2))
    .sort((a, b) => b.energy - a.energy).slice(0, 12)
}

function controls(frames, tracks) {
  const rows = frames.map(() => new Float64Array(56))
  for (const [slot, track] of tracks.entries()) {
    const offset = 3 * slot
    let prev = track.points[0]
    for (const p of track.points) {
      const start = Math.log2(prev.hz), end = Math.log2(p.hz)
      if (p === prev) for (let j = 0; j <= p.i; j++) rows[j][offset] = end
      for (let j = prev.i + 1; j <= p.i; j++) rows[j][offset] = start + (end - start) * (j - prev.i) / (p.i - prev.i)
      rows[p.i][offset + 1] = p.l
      rows[p.i][offset + 2] = p.r
      const bands = frames[p.i].bands
      for (let j = 0; j < 30; j++) bands[j] -= p.energy[j]
      prev = p
    }
    for (let j = prev.i + 1; j < rows.length; j++) rows[j][offset] = Math.log2(prev.hz)
  }

  let l = 0, r = 0, cross = 0, total = 0
  for (const [i, row] of rows.entries()) {
    const {bands, total: power} = frames[i]
    total += power * (i + 0.5)
    for (let b = 0; b < 10; b++) {
      const left = Math.max(0, bands[b * 3]), right = Math.max(0, bands[b * 3 + 1])
      row[36 + b * 2] = left
      row[37 + b * 2] = right
      l += left * (i + 0.5)
      r += right * (i + 0.5)
      cross += bands[b * 3 + 2] * (i + 0.5)
    }
    // Keep relative levels and let the separate envelope carry the dynamics.
    const norm = Math.max(power, 1e-30)
    for (let j = 0; j < row.length; j++) {
      if (j < 36 && j % 3 === 0) continue
      row[j] = Math.sqrt(row[j] / norm)
    }
  }
  // The envelope mutes these frames. Extend the adjacent timbre over them
  // so fitting a pause does not introduce a second, ringing amplitude curve.
  const floor = 1e-6 * Math.max(...frames.map(f => f.total))
  let last = frames.findIndex(f => f.total > floor)
  if (last >= 0) {
    for (let i = 0; i < rows.length; i++) {
      if (frames[i].total > floor) last = i
      else rows[i] = rows[last]
    }
  }
  const correlation = l * r > 0 ? clamp(cross / Math.sqrt(l * r), -1, 1) : 0
  return {rows, correlation, tonal: total > 0 ? 1 - (l + r) / total : 0}
}

function rootOf(tracks) {
  if (!tracks.length) return 60
  const tones = tracks.map(({points, energy}) => {
    const frequencies = points.map(p => p.hz).sort((a, b) => a - b)
    return {hz: frequencies[frequencies.length >> 1], energy}
  })
  let best = -1, root = tones[0].hz
  for (const candidate of tones) {
    if (candidate.energy < 0.02 * tones[0].energy) continue
    let score = 0
    for (const {hz, energy} of tones) {
      const harmonic = Math.round(hz / candidate.hz)
      if (harmonic >= 1 && harmonic < 20 && Math.abs(hz - harmonic * candidate.hz) < 0.014 * hz) {
        score += energy / (1 + 0.08 * harmonic)
      }
    }
    if (score > best) { root = candidate.hz; best = score }
  }
  return clamp(Math.round(69 + 12 * Math.log2(root / 440)), 0, 127)
}

export function analyze(left, right, rate) {
  const {envelope, peak, impulse, decays} = dynamics(left, right, rate)
  const duration = left.length / rate
  const count = clamp(Math.ceil(duration * 48), 96, 256)
  const long = spectrum(left, right, rate, Math.min(left.length, Math.round(rate * 0.07)))
  const short = spectrum(left, right, rate, Math.round(rate * 0.024))
  let fast
  const frames = Array.from({length: count}, (_, i) => {
    const time = ((i + 0.5) / count) ** 2 * left.length
    if (impulse && time < 0.03 * rate) {
      const quick = short(time, true)
      // Preserve the initial crack. A low strike can have several neighboring
      // resonances that only the full window separates from the noise.
      if (time < 0.005 * rate || !quick.broad || quick.tonal >= 0.65 * quick.total) return quick
      const body = long(time, false)
      return body.tonal > 0.65 * body.total ? body : quick
    }
    const frame = long(time, impulse)
    // Fast glides can move more than one bin within the long window.
    // Only shorten it if the shorter view resolves more energy as peaks.
    if (frame.broad && frame.tonal < 0.7 * frame.total) {
      const quick = short(time, impulse)
      // A low-frequency wash can look like a single sinusoid if fewer
      // than three cycles fit in the short window.
      if (quick.partials[0]?.hz >= 3 / 0.024 && quick.tonal * frame.total > frame.tonal * quick.total) return quick
    }
    if (frame.glide) {
      fast ??= spectrum(left, right, rate, Math.round(rate * 0.010))
      const sweep = fast(time, impulse)
      if (sweep.partials[0]?.hz >= 300 && sweep.tonal > 0.7 * sweep.total) return sweep
    }
    return frame
  })
  // Reject clips whose only energy in our bands is FFT roundoff. Otherwise
  // normalizing their near-zero spectrum makes a spurious note audible.
  if (!frames.some(frame => frame.total > 1e-8 * peak)) {
    throw new RangeError('Choose a sound with audible energy below 13.5 kHz.')
  }
  const tracks = tracksOf(frames)
  const {rows, correlation, tonal} = controls(frames, tracks)
  const mode = decays || (duration < 0.25 && tonal < 0.35) ? 'hit' : tonal > 0.4 ? 'note' : 'texture'
  return {rows, correlation, envelope, mode, root: tonal < 0.1 ? 60 : rootOf(tracks)}
}
