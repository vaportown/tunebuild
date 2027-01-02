// SPDX-License-Identifier: MIT
import { presets } from './presets.mjs'
import { movement } from './movement.mjs'

// The controls and path stay editable after a preset is opened. An almost
// stationary pad can leave more room for a pitched line than a wide sweep.
const entries = [
  ['Metal pulse', 'body', [30], [0.78, 0.65, 0.89, 0.57], 3137],
  ['Bow scrape', 'body', [41], [0.48, 0.9, 0.86, 0.86], 3138],
  ['Glass bridge', 'body', [0], [0.82, 0.85, 0.78, 0.67], 3139],
  ['Wood and glass', 'body', [31], [0.12, 0.41, 0.94, 0.19], 3148],
  ['Bending reed', 'phase', [2], [3 / 13, 0.38, 0.78, 0.39], 3140],
  ['Organ pressure', 'phase', [17], [1 / 13, 0.48, 0.56, 0.6], 3141],
  ['Tine lead', 'phase', [13], [5 / 13, 0.36, 0.71, 0], 3142],
  ['Unstable wood', 'phase', [15], [4 / 13, 0.31, 0.61, 0.36], 3146],
  ['Distant ice', 'grains', [26, 25], [0.52, 0.48, 0.9, 0.48], 3143],
  ['Glass pad', 'grains', [6, 9], [0.77, 0.35, 0.88, 0.01], 3144, true],
  ['Orbit swell', 'grains', [11, 7], [0.76, 0.42, 0.79, 0], 3145],
  ['Slow chamber', 'grains', [8, 10], [0.52, 0.61, 0.92, 0.036], 3147, true],
]
export const movementCatalog = Object.freeze(entries.map(([name, mode]) => Object.freeze({ name, mode })))
export function movementExample(index) {
  if (!Number.isInteger(index) || index < 0 || index >= entries.length)
    throw new RangeError('Choose a movement from the catalog.')
  const [name, mode, ids, controls, seed, hold] = entries[index]
  return movement({
    name,
    mode,
    seed,
    controls,
    sources: ids.map((i) => presets[i]),
    points: hold
      ? [
          [0, 0.43, 0.65],
          [3.52, 0.43, 0.65],
        ]
      : undefined,
  })
}
