// SPDX-License-Identifier: MIT
import {knobs, modes, validatePatch} from './patch.mjs'
import {presets} from './presets.mjs'
import {createTexel} from './live.mjs'

/** Bind a texel-editor to a lazy Web Audio instrument. The host owns its
 * AudioContext. stop() cancels any key waiting for audio permission too. */
export function connectEditor(editor, {context, destination, workletURL, onChange, onError} = {}) {
  if (!editor?.update) throw new TypeError('Load the Texel editor script first.')
  let current = {...presets[0]}, selected = 0, playing = -1, preview = -1
  let audio = context, player, pending, generation = 0, detached = false
  function display() {
    editor.update({
      name: current.name, root: current.root, duration: current.duration, factory: selected,
      playing, envelope: current.model.envelope, values: [...knobs.map(k => current[k]), modes.indexOf(current.mode) / 2],
    })
    onChange?.({patch: {...current}, playing, factory: selected})
  }
  function idle() {
    playing = preview = -1
    display()
  }
  function stop() {
    generation++
    player?.stop()
    editor.stopKeys()
    idle()
  }
  function fail(error) {
    pending = undefined
    player?.dispose()
    player = undefined
    stop()
    onError?.(error)
  }
  function load(patch, index = -1) {
    const validated = validatePatch(patch)
    // Editor callbacks can retain a snapshot without mutating the active model.
    for (const v of Object.values(validated.model)) if (Array.isArray(v)) Object.freeze(v)
    Object.freeze(validated.model)
    stop()
    current = validated
    selected = index
    player?.setPatch(current)
    display()
  }
  async function ready() {
    if (detached) throw new Error('The instrument has been disconnected.')
    audio ??= new AudioContext({latencyHint: 'interactive'})
    const resumed = audio.resume()
    pending ??= createTexel(audio, {patch: current, destination, workletURL, onIdle: idle}).then(instrument => {
      if (detached) { instrument.dispose(); return }
      player = instrument
      player.node.onprocessorerror = () => fail(new Error('The audio processor stopped. Try playing again.'))
      player.setPatch(current)
      return player
    })
    const [, instrument] = await Promise.all([resumed, pending])
    return instrument
  }
  async function play(key = Math.round(current.root), id = 128) {
    if (preview >= 0) {
      // Supersede a click even if the first module load is still in flight.
      generation++
      player?.off(preview, 128)
    }
    preview = id === 128 ? key : -1
    const token = generation
    playing = key
    display()
    try {
      const instrument = await ready()
      if (token === generation) instrument.on(key, 1, id)
    } catch (error) {
      if (token === generation) fail(error)
    }
  }
  function handle({detail: [id, v, phase]}) {
    if (phase !== 1) return
    if (id === 8) return load(presets[v], v)
    if (id === 9) {
      return void play(v, v)
    }
    if (id === 10) {
      const token = generation
      // A short tap can end before the first module has finished loading.
      // Queue its key-up after key-down, including on a suspended context.
      if (pending && audio?.state !== 'closed') ready().then(instrument => {
        if (token === generation) instrument?.off(v, v)
      }).catch(() => {})
      return
    }
    if (id === 7) {
      stop()
      current.mode = modes[v * 2]
    } else current[knobs[id]] = v
    player?.set(id, v)
    display()
  }
  editor.addEventListener('texel-change', handle)
  window.addEventListener('pagehide', stop)
  display()
  return {
    get patch() { return validatePatch(current) },
    get playing() { return playing },
    play, stop, load: p => load(p),
    async dispose() {
      if (detached) return
      detached = true
      editor.removeEventListener('texel-change', handle)
      window.removeEventListener('pagehide', stop)
      stop()
      player?.dispose()
      if (!context && audio && audio.state !== 'closed') await audio.close()
    },
  }
}
