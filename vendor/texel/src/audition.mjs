// SPDX-License-Identifier: MIT
import {render} from './engine.mjs'

// Use the same RMS target and peak headroom in the editor and listening
// tests. One gain per recording preserves the stereo balance. In the
// event of a silent render, let the listener hear the other side.
export function matchLevels(input, output) {
  const pair = [[input[0],input[1] ?? input[0]], output]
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
