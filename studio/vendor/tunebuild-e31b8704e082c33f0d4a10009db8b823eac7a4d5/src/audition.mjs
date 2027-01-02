// SPDX-License-Identifier: MIT
import {render} from './engine.mjs'
import {canEditStrike} from './strike.mjs'
import {validatePatch} from './patch.mjs'

// Use the same RMS target and peak headroom in the editor and listening
// tests. One gain per recording preserves the stereo balance. In the
// event of a silent render, let the listener hear the other side.
export function matchLevels(input, output, ...others) {
  const pair = [[input[0],input[1] ?? input[0]], output, ...others]
  const levels = pair.map(channels => {
    let power = 0, peak = 0
    for (const x of channels) {
      for (let j = 0; j < x.length; ++j) {
        power += x[j]*x[j]
        peak = Math.max(peak,Math.abs(x[j]))
      }
    }
    return {rms:Math.sqrt(power/(2*channels[0].length)),peak}
  })
  const target = Math.min(.09,...levels.map(({rms,peak})=>peak ? .85*rms/peak : Infinity))
  return pair.map((channels,i) => {
    const scale = levels[i].rms ? target/levels[i].rms : 1
    return channels.map(x => {
      const y = new Float32Array(x.length)
      for (let j = 0; j < x.length; ++j) y[j] = x[j]*scale
      return y
    })
  })
}

export function audition(patch,channels,sampleRate) {
  // Use one pass through the recorded shape even when the player will
  // sustain a note or reverse a texture. An integral key and matching
  // root avoid retuning the preview of a patch mapped between keys.
  const sound = render({...patch,mode:'hit',root:60},{sampleRate,seconds:channels[0].length/sampleRate})
  const [original,fitted] = matchLevels(channels,sound)
  return {patch,sampleRate,original,fitted}
}

// Compare the strike alone. Time, pitch, gain and effects on the keyboard
// must not change this one-pass comparison or shift it against the source.
export function strikePreview(preview,input) {
  const {patch,sampleRate} = preview, editedPatch = validatePatch(input)
  const n = preview.original?.[0]?.length
  const hit = {...patch,mode:'hit'}
  if (!canEditStrike(hit) || editedPatch.mode !== 'hit' || !editedPatch.detail ||
      patch.seed !== editedPatch.seed || patch.duration !== editedPatch.duration ||
      !Number.isFinite(sampleRate) || !n || Math.abs(patch.duration*sampleRate-n) > 1 ||
      ![preview.original,preview.fitted].every(channels => Array.isArray(channels) && channels.length === 2 &&
        channels.every(x=>x instanceof Float32Array && x.length === n)))
    throw new TypeError('Use the preview from the same detailed Hit.')
  const sound = render({...hit,root:60,detail:editedPatch.detail},{sampleRate,seconds:n/sampleRate})
  const [original,fitted,edited] = matchLevels(preview.original,preview.fitted,sound)
  return {patch,sampleRate,original,fitted,edited}
}
