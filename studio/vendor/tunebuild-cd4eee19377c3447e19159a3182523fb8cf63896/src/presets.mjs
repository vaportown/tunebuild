// SPDX-License-Identifier: MIT
import {bank} from './bank/index.mjs'
import {validatePatch} from './patch.mjs'

// The six factory sounds are authored directly in the same sine basis the
// fitter learns. Each row sets a bias and a few moving spectral components.
const range = n => Array.from({length: n}, (_, i) => i)
const wave = (n, depth) => [n, depth]
function build(name, mode, root, duration, correlation, seed, envelope, describe) {
  const frequency = range(48).map(i => [0.5, 1, 1.5, 2, 3, 4, 5, 7, 9, 11, 13, 17][i % 12])
  const phase = range(48).map(i => Math.floor(i / 12) * 0.25)
  const weights = Array(56 * 49).fill(0)
  function row(channel, base, waves) {
    const offset = channel * 49
    weights[offset] = base
    for (const [i, level] of waves) weights[offset + 1 + i] += level
  }
  function pair(channel, level, pan, waves) {
    for (let i = 0; i < 2; ++i) {
      const scale = Math.sqrt(1 + (i ? pan : -pan))
      row(channel + i, scale * level, waves.map(([k, v]) => [k, v * scale]))
    }
  }
  const hz = 440 * 2 ** ((root - 69) / 12)
  describe({
    tone(i, ratio, level, pan = 0, waves = [], slide = []) {
      row(i * 3, Math.log2(hz * ratio), slide)
      pair(i * 3 + 1, level, pan, waves)
    },
    air(i, level, pan = 0, waves = []) { pair(36 + i * 2, level, pan, waves) },
  })
  const model = {frequency, phase, weights, correlation, envelope: range(257).map(i => envelope((i / 256) ** 2))}
  const patch = validatePatch({version: 1, name, root, duration, seed, mode,
    level: .7, tune: .5, color: .5, motion: .5, time: .5, width: .5, noise: .5, model})
  for (const x of Object.values(patch.model)) if (Array.isArray(x)) Object.freeze(x)
  Object.freeze(patch.model)
  return Object.freeze(patch)
}
const pi = Math.PI
const fall = (t, speed) => Math.exp(-t * speed)
const swell = (t, speed) => 1 - fall(t, speed)
export const {presets, catalog} = bank([
  build('Porcelain', 'hit', 60, 1.35, .74, 143721,
    t => .20 * fall(t, 6.8) + .038 * fall(t, 4.2), ({tone, air}) => {
      for (const [i, ratio] of [1, 2.713, 4.12, 6.52, 9.1, 13.53, 17.33, 21.76].entries()) {
        const a = [1, .39, .25, .18, .12, .06, .05, .04][i]
        tone(i, ratio, a, Math.sin(1.5 * i) * .38, i ? [wave(12, a * .73)] : [], [wave(12, .007)])
      }
      for (let i = 4; i < 10; i++) air(i, -.08, 0, [wave(12, .13), wave(13, .09)])
    }),
  build('Copper plate', 'hit', 48, 3.8, .41, 514714,
    t => .19 * fall(t, 4.9) * (.9 + .1 * Math.cos(14 * pi * t)), ({tone, air}) => {
      const ratios = [1, 1.41, 1.433, 2.14, 2.92, 3.052, 3.06, 4.92, 6.73, 7.12, 10.1, 14.12]
      ratios.forEach((r, i) => {
        const a = .76 / (1 + .18 * i)
        tone(i, r, a, .55 * Math.sin(2 * i), [wave(1 + i % 7, .07), wave(12, i * .017)],
          [wave(12, .04 / (i + 1))])
      })
      for (let i = 3; i < 10; i++) air(i, .03, 0, [wave(12, .105), wave(13, .05)])
    }),
  build('Reed', 'note', 60, 1.7, .6, 88551,
    t => .145 * swell(t, 100) * (1 + .048 * Math.sin(14 * pi * t)), ({tone, air}) => {
      const amplitudes = [1, .11, .65, .08, .27, .045, .14, .036, .085, .02, .04, .02]
      amplitudes.forEach((a, i) => tone(i, i + 1, a, .09 * Math.sin(i),
        [wave(1 + i % 3, a * .1)], [wave(8, .003), wave(12, -.004)]))
      for (let i = 2; i < 9; i++) air(i, .025, 0, [wave(12, .035), wave(13, .022)])
    }),
  build('Glass organ', 'note', 60, 3.6, .16, 74985,
    t => .119 * swell(t, 28) * (.94 + .06 * Math.cos(3 * pi * t)), ({tone, air}) => {
      for (let i = 0; i < 12; i++) {
        const pair = i >> 1, sign = i % 2 ? 1 : -1
        const a = [.91, .51, .36, .17, .19, .11][pair]
        tone(i, [1, 2, 3, 4, 6, 8][pair] * (1 + .0019 * sign),
          a, sign * .58, [wave(pair + 1, a * .35 * sign), wave(12, -.06)], [wave(3, .002 * sign)])
      }
      for (let i = 2; i < 8; i++) air(i, .022)
    }),
  build('Shoreline', 'texture', 60, 7.2, .23, 237113,
    t => .069 + .039 * Math.sin(4 * pi * t - .8) + .02 * Math.sin(10 * pi * t), ({tone, air}) => {
      for (let i = 0; i < 10; i++) {
        const a = [.18, .42, .54, .38, .27, .19, .15, .14, .08, .04][i]
        air(i, a, .22 * Math.sin(i), [wave(3, i > 4 ? a * .69 : -a * .43), wave(5 + i % 6, a * .31)])
      }
      tone(0, .56, .045, .07, [wave(2, .052)], [wave(0, .067)])
      tone(1, .843, .025, -.18, [wave(3, .035)], [wave(1, -.061)])
    }),
  build('Static rain', 'texture', 60, 5.5, .04, 301321,
    t => .081 + .023 * Math.sin(4 * pi * t) + .013 * Math.sin(46 * pi * t), ({tone, air}) => {
      for (let i = 0; i < 10; i++) air(i, .07 + i * .036, .21 * Math.cos(i),
        [wave(2 + i % 6, .066), wave(11, .08)])
      for (let i = 0; i < 12; i++) tone(i, 1.8 + i * .83, -.093, Math.sin(2.1 * i) * .76,
        [wave(2 + i % 6, .069), wave(8 + i % 4, .087)], [wave(i % 4, .039)])
    }),
])
