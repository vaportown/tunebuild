// SPDX-License-Identifier: MIT

// The strongest peak can be several octaves above the key on a
// high-pass sound. Vote by amplitude over the whole recording so one
// resonant partial does not outweigh its quieter neighbors.
export function estimateRoot(tracks) {
  if (!tracks.length) return 60
  const strongest = tracks[0].energy
  const peaks = tracks.slice(0,48).filter(t=>t.energy>.0007*strongest).map(({points,energy}) => {
    const frequencies = points.map(p=>p.hz).sort((a,b)=>a-b)
    return {hz:frequencies[frequencies.length>>1], amplitude:Math.sqrt(energy)}
  })
  let best = 0, frequency = 261.63
  const orders = new Set()
  for (const peak of peaks.slice(0,16)) {
    const limit = peak.amplitude**2 > .1*strongest ? 10 : 1
    for (let divisor = 1; divisor <= limit; ++divisor) {
      const base = peak.hz/divisor
      if (divisor > 1 && base < 20) break
      orders.clear()
      let score = 0, weight = 0, sum = 0
      for (const {hz,amplitude} of peaks) {
        const n = Math.round(hz/base)
        if (!n || n > 32 || Math.abs(hz-n*base) > Math.min(.23*base,.014*hz+.21)) continue
        if (n <= 10) orders.add(n)
        const vote = amplitude/(1+.095*n)
        score += vote
        // Give upper partials less say over fine tuning. Stiff strings
        // and bars have stretched overtones.
        weight += vote/Math.sqrt(n)
        sum += vote/Math.sqrt(n)*hz/n
      }
      // A missing fundamental needs three distinct low orders. A lone
      // sine, a fifth, or widely spaced bell modes cannot establish it.
      if (!orders.has(1) && orders.size < 3) continue
      if (score > best) { best = score; frequency = sum/weight }
    }
  }
  return Math.max(0,Math.min(127,Math.round(69+12*Math.log2(frequency/440))))
}
