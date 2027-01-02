// SPDX-License-Identifier: MIT
import {defaults, modes, parameters, validatePatch} from './patch.mjs'
import {catalog, presets} from './presets.mjs'
import {createTexel} from './live.mjs'
import {strikeDetail} from './strike.mjs'

/** Bind a texel-editor to a lazy Web Audio instrument. The host owns its
 * AudioContext. stop() cancels any key waiting for audio permission too. */
export function connectEditor(editor, {context, destination, workletURL, onChange, onError} = {}) {
  if (!editor?.update) throw new TypeError('Load the Texel editor script first.')
  let current = {...presets[0]}, selected = 0, playing = -1, preview = -1
  let audio = context, player, pending, opening, generation = 0, detached = false
  let source = 0, captured = '', hardness = .5, damping = 0
  function display() {
    editor.update({
      name: current.name, root: current.root, duration: current.duration, factory: selected,
      playing:preview, catalog, envelope: current.model.envelope, detail: current.detail ?? '',
      source, captured, hardness, damping,
      values: parameters.map(k => k === 'mode' ? modes.indexOf(current.mode) / 2 : current[k] ?? defaults[k]),
    })
    onChange?.({patch: {...current}, playing, factory: selected})
  }
  function idle() {
    playing = preview = -1
    display()
  }
  function stop() {
    generation++
    opening = undefined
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
    source++
    captured = validated.detail ?? ''
    hardness = .5
    damping = 0
    current = validated
    selected = index
    player?.setPatch(current)
    display()
  }
  function ready() {
    if (detached) throw new Error('The instrument has been disconnected.')
    // A page can receive several key events while the permission sheet
    // is up. Use the same promise for every event, including key-up.
    if (opening) return opening
    audio ??= new AudioContext({latencyHint: 'interactive'})
    const resumed = audio.resume()
    if (!pending) {
      const request = createTexel(audio, {patch: current, destination, workletURL, onIdle: idle}).then(instrument => {
        if (detached || request !== pending) { instrument.dispose(); return }
        player = instrument
        player.node.onprocessorerror = () => {
          if (!detached && player === instrument) fail(new Error('The audio processor stopped. Try playing again.'))
        }
        player.setPatch(current)
        return player
      },error => {
        if (pending === request) pending = undefined
        throw error
      })
      pending = request
    }
    const wait = Promise.all([resumed,pending]).then(([,p])=>p).finally(() => {
      if (opening === wait) opening = undefined
    })
    return opening = wait
  }
  async function play(key = Math.round(current.root), id = 128, velocity = 1) {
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
      if (token === generation) instrument.on(key, velocity, id)
    } catch (error) {
      if (token === generation) fail(error)
    }
  }
  function handle({detail: [code, v, phase, loss, origin]}) {
    // A key press carries velocity in the gesture slot.
    if (code === 9 ? !Number.isFinite(phase) || phase <= 0 || phase > 1 : phase !== 1) return
    if (!Number.isInteger(code) || code < 0 || !Number.isFinite(v)) return
    if (code === 11) {
      if (origin !== source || current.mode !== 'hit' || !captured ||
          !Number.isFinite(loss) || loss < 0 || loss > 1 || v < 0 || v > 1) return
      // Derive each edit from the saved curves, never a quantized prior edit.
      let detail
      try { detail = strikeDetail(captured,current.duration,{hardness:v,damping:loss}) }
      catch { return }
      stop()
      hardness = v
      damping = loss
      current = {...current,detail}
      player?.setPatch(current)
      return display()
    }
    // Keep the original editor messages separate from automation.
    const id = code >= 16 ? code - 8 : code
    if (code >= 8 && code < 16) {
      if (!Number.isInteger(v) || v < 0 || v > 127 || code > 10 ||
          (code === 8 && v >= presets.length)) return
      if (id === 8) return load(presets[v], v)
      if (id === 9) {
        return void play(v, v, phase)
      }
      if (id === 10) {
        const token = generation
        // A short tap can end before the first module has finished loading.
        // Queue its key-up after key-down, including on a suspended context.
        if (pending && audio?.state !== 'closed') (opening ?? pending).then(instrument => {
          if (token === generation) instrument?.off(v, v)
        }).catch(() => {})
        return
      }
    }
    if (id >= parameters.length || v < 0 || v > 1 || (id === 7 && !Number.isInteger(v*2))) return
    if (parameters[id] === 'loop' && !Number.isInteger(v)) return
    if (id >= 8 && current.version === 1) current = {...defaults, ...current, version: 2, detail: null}
    if (id === 7) {
      stop()
      current.mode = modes[v * 2]
    } else current[parameters[id]] = v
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
