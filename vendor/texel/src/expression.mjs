// SPDX-License-Identifier: MIT

// Keep host parameters separate from the editable instrument and its
// four movement knobs. Never spread a caller's object into render options.
export function performanceControls({color = 0.5, motion = 0.5} = {}) {
  if (![color, motion].every(v => Number.isFinite(v) && v >= 0 && v <= 1))
    throw new TypeError('Use Color and Motion between 0 and 1.')
  return {color, motion}
}

// Mirror dsp::protect after summing the voices and any stolen-note tails.
export function protect(channel) {
  for (let i = 0; i < channel.length; i++) {
    const x = channel[i]
    if (x < -.8 || x > .8) channel[i] = Math.sign(x) * (1 - .04 / (Math.abs(x) - .6))
  }
}

// Validate before posting to an AudioWorklet as well as at the synchronous
// API. Malformed events must never stop the audio rendering thread.
export function expression(send) {
  function voice(id) {
    if (!Number.isInteger(id) || id < -1 || id > 0x7fffffff) throw new RangeError('Invalid note ID.')
    return id
  }
  function unit(value) {
    if (!Number.isFinite(value) || value < 0 || value > 1) throw new RangeError('Use a value from 0 to 1.')
    return value
  }
  return {
    bend(semitones, id = -1) {
      if (!Number.isFinite(semitones) || Math.abs(semitones) > 48) {
        throw new RangeError('Bend the pitch by up to 48 semitones in either direction.')
      }
      send('bend', semitones, voice(id))
    },
    pressure(value, id = -1) { send('pressure', unit(value), voice(id)) },
    wheel(value) { send('wheel', unit(value)) },
    pedal(down) {
      if (typeof down !== 'boolean') throw new RangeError('Set the pedal to true or false.')
      send('pedal', down)
    },
  }
}
