// SPDX-License-Identifier: MIT
// One input (square root of elapsed fraction), 48 sine units and 56 outputs.
// Each pass fits the output layer for the current hidden units, then uses the
// reconstruction error to move their frequencies and phases. No shared weights.
const hidden = 48, stride = hidden + 1, outputs = 56, turn = 2 * Math.PI
const matrix = (m, n) => Array.from({length: m}, () => new Float64Array(n))

// Solve (HᵀH + regularizer)W = HᵀY. All controls share the Cholesky factor.
// A small penalty on rapid changes keeps quiet partials from ringing at edges.
function readout(h, rows) {
  const lower = matrix(stride, stride), weights = matrix(outputs, stride)
  for (let t = 0; t < h.length; t++) {
    const sample = h[t]
    for (let i = 0; i < stride; i++) {
      const row = lower[i], v = sample[i]
      for (let j = 0; j <= i; j++) row[j] += sample[j] * v
    }
    for (let k = 0; k < outputs; k++) {
      const row = weights[k], v = rows[t][k]
      for (let j = 0; j < stride; j++) row[j] += sample[j] * v
    }
  }
  for (let i = 0; i < stride; i++) {
    const row = lower[i]
    if (i) row[i] += rows.length * (1e-6 + 0.015 * (i / hidden) ** 4)
    for (let j = 0; j <= i; j++) {
      let a = row[j]
      for (let k = 0; k < j; k++) a -= row[k] * lower[j][k]
      row[j] = i === j ? Math.sqrt(a) : a / lower[j][j]
    }
  }
  for (const w of weights) {
    for (let i = 0; i < stride; i++) {
      for (let j = 0; j < i; j++) w[i] -= w[j] * lower[i][j]
      w[i] /= lower[i][i]
    }
    for (let i = hidden; i >= 0; i--) {
      for (let j = i + 1; j < stride; j++) w[i] -= w[j] * lower[j][i]
      w[i] /= lower[i][i]
    }
  }
  return weights
}

export function train(rows) {
  const n = rows.length
  // Start from orthogonal cosines on the midpoint grid.
  const frequency = Array.from({length: hidden}, (_, i) => (i + 1) / 2)
  const phase = Array(hidden).fill(0.25)
  const h = matrix(n, stride), gradient = new Float64Array(stride)
  let best, loss = Infinity
  for (let step = 0; step < 6; step++) {
    for (let t = 0; t < n; t++) {
      const x = (t + 0.5) / n
      h[t][0] = 1
      for (let i = 0; i < hidden; i++) h[t][i + 1] = Math.sin(turn * (x * frequency[i] + phase[i]))
    }
    const weights = readout(h, rows)
    const df = new Float64Array(hidden), dp = new Float64Array(hidden)
    let error = 0
    for (let t = 0; t < n; t++) {
      gradient.fill(0)
      const sample = h[t], x = (t + 0.5) / n
      for (let k = 0; k < outputs; k++) {
        const w = weights[k]
        let r = -rows[t][k]
        for (let j = 0; j < stride; j++) r += sample[j] * w[j]
        error += r * r
        for (let j = 1; j < stride; j++) gradient[j] += r * w[j]
      }
      for (let i = 0; i < hidden; i++) {
        const d = gradient[i + 1] * turn * Math.cos(turn * (x * frequency[i] + phase[i]))
        dp[i] += d
        df[i] += d * (x - 0.5)
      }
    }
    if (error >= loss) break
    best = {frequency: [...frequency], phase: [...phase], weights: weights.flatMap(w => Array.from(w))}
    loss = error
    if (loss < n * 1e-12) break
    // Diagonal curvature estimate. Center phase updates on the middle of the
    // clip so changing frequency can improve both ends at once.
    for (let i = 0; i < hidden; i++) {
      let energy = 1e-5
      for (const w of weights) energy += w[i + 1] ** 2
      const scale = 1 / (n * turn * turn * energy)
      const shift = Math.max(-0.04, Math.min(0.04, 12 * df[i] * scale))
      frequency[i] -= shift
      phase[i] += shift * 0.5 - Math.max(-0.022, Math.min(0.022, dp[i] * scale))
    }
  }
  // The silent side of a stereo FFT can leave tiny coefficients.
  // Flush subnormal weights before rounding to float32 so a weight
  // cannot turn into negative zero and lose its sign in JSON.
  const minNormal = 2 ** -126
  best.weights = best.weights.map(x => Math.abs(x) < minNormal ? 0 : x)
  return best
}
