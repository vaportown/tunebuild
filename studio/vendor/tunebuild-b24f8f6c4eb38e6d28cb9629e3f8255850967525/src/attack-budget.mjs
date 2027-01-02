// SPDX-License-Identifier: MIT
import { decodePatch, maxPatchBytes } from './patch.mjs'
import { unbase64 } from './detail.mjs'
import { render } from './engine.mjs'
import { normalize, seconds, rate } from './instrument-signal.mjs'
import { plan } from './fft.mjs'

export const attacks = Object.freeze([12, 24, 48, 96])

// Spend a byte once per shared recording. Estimate the error removed by each
// prefix from the fitted note and the isolated input, without needing a whole
// song. Count only complete stereo frames and leave ties with the shorter cut.
function errors(row) {
  const patch = decodePatch(unbase64(row.state, maxPatchBytes))
  const prediction = normalize(render(patch, { sampleRate: rate, seconds, key: row.key }), row.level)
  const { n, re, im, reverse, run } = plan(9)
  const window = Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n))
  const reference = new Float64Array(n / 2)
  const benefits = attacks.map(() => 0)
  function spectrum(c, start) {
    im.fill(0)
    for (let i = 0; i < n; i++) re[reverse[i]] = ((c[start + i] ?? 0) * window[i]) / row.level
    run()
    for (let k = 0; k < n / 2; k++) re[k] = Math.log1p(Math.hypot(re[k], im[k]))
  }
  for (let t = 96; t <= 96 * 48; t += 192) {
    let error = 0
    for (let c = 0; c < 2; c++) {
      spectrum(row.audio[c], t - n / 2)
      reference.set(re.subarray(0, n / 2))
      spectrum(prediction[c], t - n / 2)
      for (let k = 0; k < n / 2; k++) error += (reference[k] - re[k]) ** 2
    }
    for (let j = 0; j < attacks.length; j++)
      benefits[j] += error * Math.min(1, Math.max(0, (attacks[j] * 48 - t) / 192))
  }
  return benefits
}
export function chooseAttacks(groups, priorities, budgetBytes) {
  // Every option costs a multiple of 12 ms at 48 kHz in PCM16 stereo.
  const unit = 12 * 48 * 4,
    cap = Math.min(8 * groups.length, Math.floor(budgetBytes / unit))
  let values = new Float64Array(cap + 1)
  const steps = []
  for (const group of groups) {
    const benefits = attacks.map(() => 0)
    for (const row of group) {
      const score = errors(row)
      for (let j = 0; j < attacks.length; j++) benefits[j] += priorities.get(row) * score[j]
    }
    const next = values.slice(),
      used = new Uint8Array(cap + 1)
    for (let j = 0; j < attacks.length; j++) {
      const cost = attacks[j] / 12
      for (let k = cost; k <= cap; k++) {
        const v = values[k - cost] + benefits[j]
        if (v > next[k]) {
          next[k] = v
          used[k] = cost
        }
      }
    }
    steps.push(used)
    values = next
  }
  let rest = cap
  const lengths = new Array(groups.length)
  for (let i = groups.length - 1; i >= 0; i--) {
    const take = steps[i][rest]
    rest -= take
    lengths[i] = take * 12 * 48
  }
  return lengths
}
