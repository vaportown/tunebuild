// SPDX-License-Identifier: MIT
import {analyze} from './analysis.mjs'
import {analyzeDetail, selectDetail} from './tracks.mjs'
import {train} from './train.mjs'
import {defaults, modes, selectionLimit, validatePatch} from './patch.mjs'

function prepare(channels) {
  // Take a snapshot. Fitting must never change the caller's PCM.
  let swing = 0, peak = 0
  const offsets = []
  const data = channels.map(input => {
    const samples = new Float32Array(input)
    let min = Infinity, max = -Infinity, sum = 0
    for (let i = 0; i < samples.length; i++) {
      const v = samples[i]
      if (!Number.isFinite(v)) throw new TypeError('Use finite audio samples.')
      min = Math.min(min, v)
      max = Math.max(max, v)
      sum += v
    }
    swing = Math.max(swing, max - min)
    const dc = sum / samples.length
    const offset = Math.abs(dc) > 0.01 * (max - min) ? dc : 0
    offsets.push(offset)
    peak = Math.max(peak, Math.abs(min - offset), Math.abs(max - offset))
    return samples
  })
  if (swing < 0.00001) throw new RangeError('Choose an audible sound with more than silence or DC.')
  for (const [index, channel] of data.entries()) {
    const offset = offsets[index]
    // A one-sided attack can bias the estimated mean. Preserve digital
    // silence even when that mean is nonzero.
    for (let i = 0; i < channel.length; i++) {
      if (channel[i] !== 0) channel[i] = (channel[i] - offset) / peak
    }
  }
  return data
}

/** Fit a playable patch to one mono or stereo example, entirely on this device. */
export function fit(channels, sampleRate, options = {}) {
  if (!Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 192000) {
    throw new RangeError('Use a sample rate from 8000 to 192000 Hz.')
  }
  if (!Array.isArray(channels) || channels.length < 1 || channels.length > 2 ||
      !(channels[0] instanceof Float32Array) || (channels.length === 2 &&
      (!(channels[1] instanceof Float32Array) || channels[1].length !== channels[0].length))) {
    throw new TypeError('Provide one or two Float32Array channels of equal length.')
  }
  if (!options || typeof options !== 'object' || Array.isArray(options) ||
      Object.keys(options).some(k => !['name', 'mode', 'root', 'seed', 'quality', 'keyTime', 'onProgress'].includes(k))) {
    throw new TypeError('Choose name, mode, root, seed, quality, keyTime, or onProgress for a Texel fit.')
  }
  const {name = 'Fitted sound', mode, root, seed = 1, quality = 'compact', keyTime = 0, onProgress} = options
  if (!Number.isFinite(keyTime) || keyTime < 0 || keyTime > 1 || (keyTime && quality !== 'detailed')) {
    throw new RangeError('Use keyTime from 0 to 1 with detailed fitting.')
  }
  if (onProgress !== undefined && typeof onProgress !== 'function') throw new TypeError('Use a function for onProgress.')
  const length = channels[0].length, limit = selectionLimit(quality)
  if (length < Math.round(sampleRate * 0.04) || length > sampleRate * limit) {
    throw new RangeError('Choose a sound between 40 ms and ' + limit + ' seconds.')
  }
  if (typeof name !== 'string' || !/^[ -~]{1,31}$/.test(name) || !name.trim()) {
    throw new TypeError('Use 1 to 31 printable ASCII characters for the name.')
  }
  if (mode !== undefined && !modes.includes(mode)) throw new TypeError('Choose hit, note, or texture mode.')
  if (root !== undefined && !(Number.isFinite(root) && root >= 0 && root <= 127)) {
    throw new RangeError('Use a root pitch from 0 to 127.')
  }
  if (!Number.isInteger(seed) || seed < 1 || seed > 0xffffffff) throw new RangeError('Use a nonzero 32-bit seed.')

  const [left, right = left] = prepare(channels)
  onProgress?.('analysis')
  const source = (quality === 'detailed' ? analyzeDetail : analyze)(left, right, sampleRate)
  onProgress?.('training')
  const patch = validatePatch({
    ...(source.detail ? {version: 2, ...defaults, keyTime, detail: source.detail} : {version: 1}),
    name, root: root ?? source.root, duration: Math.max(0.04, length / sampleRate),
    mode: mode ?? source.mode, seed, level: 0.7, tune: 0.5, color: 0.5, motion: 0.5, time: 0.5, width: 0.5, noise: 0.5,
    model: {...train(source.rows), envelope: source.envelope, correlation: source.correlation}
  })
  if (!source.analysis) return patch
  onProgress?.('comparison')
  return selectDetail(patch,source.analysis)
}
