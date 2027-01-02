// SPDX-License-Identifier: MIT
import { fit } from './fit.mjs'
import { encodePatch, validatePatch } from './patch.mjs'
import { render } from './engine.mjs'
import { matchLevels } from './audition.mjs'
import { prepareTake, normalize, rate, seconds, readInstrumentTake } from './instrument-signal.mjs'
import { plan } from './fft.mjs'

// Compare short transients and long-lived partials at different resolutions.
// Equal stereo RMS removes the incentive for the search to turn up the gain.
function spectrum(channels) {
  const audio = normalize(
    channels.map((c) => c.slice()),
    0.09
  )
  return [8, 11].map((bits) => {
    const { n, re, im, reverse, run } = plan(bits)
    const win = Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n))
    const features = []
    for (const channel of audio)
      for (let start = -n / 2; start < channel.length; start += n / 2) {
        im.fill(0)
        for (let i = 0; i < n; i++) re[reverse[i]] = (channel[start + i] ?? 0) * win[i]
        run()
        for (let k = 1; k < n / 2; k++)
          features.push(Math.log1p((128 / Math.sqrt(n)) * Math.sqrt(re[k] ** 2 + im[k] ** 2)))
      }
    return Float32Array.from(features)
  })
}
function loss(reference, output) {
  let error = 0
  for (let i = 0; i < reference.length; i++) {
    const a = reference[i],
      b = output[i]
    let difference = 0,
      energy = 0
    for (let k = 0; k < a.length; k++) {
      difference += Math.abs(a[k] - b[k])
      energy += a[k]
    }
    error += difference / Math.max(0.000001, energy)
  }
  return error / reference.length
}

export function fitAlternatives(source, { name = 'One sound', onProgress } = {}) {
  const { audio, pitch } = source.wav
    ? readInstrumentTake(source.wav)
    : prepareTake(source.channels, source.sampleRate)
  const root = source.key ?? Math.max(0, Math.min(127, Math.round(pitch ?? 60)))
  if (!Number.isInteger(root) || root < 0 || root > 127) throw new RangeError('Choose an integer MIDI key.')
  const reference = spectrum(audio)
  function candidate(input, label) {
    const patch = validatePatch(input)
    const sound = render(patch, { key: root, sampleRate: rate, seconds })
    return {
      label,
      patch,
      audio: sound,
      bytes: encodePatch(patch).length,
      error: loss(reference, spectrum(sound)),
    }
  }
  onProgress?.('Fitting partials and noise…')
  const detailed = candidate(fit(audio, rate, { root, name, mode: 'hit', quality: 'detailed' }), 'Detailed')
  onProgress?.('Fitting a compact model…')
  const compact = candidate(fit(audio, rate, { root, name, mode: 'hit', quality: 'compact' }), 'Compact')
  onProgress?.('Comparing tone, noise, and decay…')
  let best
  // Preserve an alternative even when the neutral knobs are closest.
  // The reported distance is a measurement, never a listening verdict.
  for (const [control, values] of [
    ['color', [0.36, 0.64]],
    ['noise', [0.3, 0.7]],
    ['time', [0.48, 0.52]],
    ['motion', [0.23, 0.75]],
  ]) {
    const center = best && best.error < detailed.error ? best.patch : detailed.patch
    for (const v of values) {
      const q = candidate({ ...center, [control]: v }, 'Contour')
      if (!best || q.error < best.error) best = q
    }
  }
  const choices = [detailed, compact, best]
  const [original, ...auditions] = matchLevels(audio, ...choices.map((c) => c.audio))
  choices.forEach((c, i) => {
    c.audio = auditions[i]
  })
  return { original, choices, sampleRate: rate, root }
}
