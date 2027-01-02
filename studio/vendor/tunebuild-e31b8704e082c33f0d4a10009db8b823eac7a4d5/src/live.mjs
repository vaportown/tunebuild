// SPDX-License-Identifier: MIT
import {expression, performanceControls} from './expression.mjs'
import {encodePatch, parameters} from './patch.mjs'
import {presets} from './presets.mjs'

const loading = new WeakMap()
function worklet(context, url) {
  if (!context.audioWorklet) throw new Error('Texel needs AudioWorklet over HTTPS or localhost.')
  let pending = loading.get(context)
  if (!pending) {
    pending = context.audioWorklet.addModule(url).catch(error => {
      loading.delete(context)
      throw error
    })
    loading.set(context, pending)
  }
  return pending
}

/** Call from a user gesture after resuming the audio context. */
export async function createTexel(context, {
  patch = presets[0], destination = context.destination, note, plan, controls,
  workletURL = new URL('./texel-worklet.js', import.meta.url), onIdle,
} = {}) {
  function trigger(key, velocity = 1, id = -1) {
    keyId(key, id)
    if (!Number.isFinite(velocity) || velocity < 0 || velocity > 1) throw new RangeError('Use velocity from 0 to 1.')
    return [key, velocity, id]
  }
  const motion = plan?.format === 'Texel motion 1'
  if (plan !== undefined && (motion ? plan.sampleRate !== context.sampleRate : plan?.format !== 'Texel plan 1')) {
    throw new TypeError('Prepare an instrument for this audio context.')
  }
  const state = plan ? undefined : encodePatch(patch)
  const mixer = plan ? performanceControls(controls) : undefined
  // Offline rendering can finish before the first port message. Supply
  // the note at construction and wait for the processor before frame zero.
  const start = note === undefined ? undefined : trigger(note.key, note.velocity, note.id)
  await worklet(context, workletURL)
  const offline = typeof context.startRendering === 'function'
  const node = new AudioWorkletNode(context, 'texel-v2', {
    numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2],
    processorOptions: {state, plan, start, controls: mixer, offline},
  })
  let closed = false, revision = 0
  function send(type, ...args) {
    if (closed) throw new Error('Texel has been closed.')
    if (['on', 'off', 'setPatch', 'reset'].includes(type)) ++revision
    const message = {type, args, revision}
    if (type === 'setPatch') node.port.postMessage(message, [args[0].buffer])
    else node.port.postMessage(message)
  }
  function dispose() {
    if (closed) return
    send('dispose')
    closed = true
    node.port.close()
    node.disconnect()
  }
  function keyId(key, id) {
    if (!Number.isInteger(key) || key < 0 || key > 127 || !Number.isInteger(id) || id < -1 || id > 0x7fffffff) {
      throw new RangeError('Use a MIDI key and a note ID of -1 or a nonnegative 32-bit integer.')
    }
  }
  try {
    node.connect(destination)
    if (offline) await new Promise((resolve, reject) => {
      const fail = () => finish(new Error('The Texel audio processor could not start.'))
      const timer = setTimeout(fail, 15000)
      function finish(error) {
        clearTimeout(timer)
        node.onprocessorerror = null
        node.port.onmessage = null
        if (error) reject(error)
        else resolve()
      }
      node.onprocessorerror = fail
      node.port.onmessage = ({data}) => {
        if (data?.type === 'ready') finish()
      }
    })
  } catch (error) {
    dispose()
    throw error
  }
  node.port.onmessage = ({data}) => {
    if (!closed && data.type === 'idle' && data.revision === revision) onIdle?.()
  }
  return {
    node,
    ...expression(send),
    on(key, velocity, id, repeat) {
      const values=trigger(key,velocity,id)
      if (repeat!==undefined && plan?.format==='Texel plan 1') {
        if (!Number.isSafeInteger(repeat)||repeat<0) throw new RangeError('Choose a repeat.')
        values.push(repeat)
      }
      send('on', ...values)
    },
    off(key, id = -1) { keyId(key, id); send('off', key, id) },
    set(index, value) {
      if (plan && (!motion || index >= 4)) throw new RangeError('Choose a movement control from 0 to 3.')
      if (!Number.isInteger(index) || index < 0 || index >= parameters.length || !Number.isFinite(value) || value < 0 || value > 1) {
        throw new RangeError('Use a parameter from 0 to ' + (parameters.length-1) + ' and a value from 0 to 1.')
      }
      send('set', index, value)
    },
    setPatch(value) {
      if (plan) throw new TypeError('Open a new player to change instruments.')
      send('setPatch', encodePatch(value))
    },
    move(x,y) {
      if (!motion || ![x,y].every(v => Number.isFinite(v) && v >= 0 && v <= 1)) throw new RangeError('Choose a movement position from 0 to 1.')
      send('move',x,y)
    },
    follow() {
      if (!motion) throw new TypeError('Choose a movement to follow its path.')
      send('follow')
    },
    stop() { send('reset') },
    dispose,
  }
}

// One module worker per task. Termination cancels costly transforms
// even inside their synchronous inner loops.
export function run(message, signal, workerURL = new URL('./texel-worker.js', import.meta.url), onProgress) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    if (onProgress !== undefined && typeof onProgress !== 'function') throw new TypeError('Use a function for onProgress.')
    const url = new URL(workerURL, import.meta.url)
    // A module worker must start on the page's origin. When a site imports
    // Texel from a CDN, let its own module import the CORS-enabled worker.
    const remote = (url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== globalThis.location?.origin
    const entry = remote ? URL.createObjectURL(new Blob(['import ', JSON.stringify(url.href)],
      {type: 'text/javascript'})) : url
    let worker, finished = false
    try { worker = new Worker(entry, {type: 'module'}) }
    catch (error) {
      if (remote) URL.revokeObjectURL(entry)
      throw error
    }
    function finish(callback, value) {
      if (finished) return
      finished = true
      signal?.removeEventListener('abort', abort)
      worker.terminate()
      if (remote) URL.revokeObjectURL(entry)
      callback(value)
    }
    const abort = () => finish(reject, signal.reason)
    worker.onmessageerror = worker.onerror = () => finish(reject, new Error('Could not run the Texel audio worker.'))
    worker.onmessage = ({data}) => {
      if (finished) return
      if (data.stage) {
        try { onProgress?.(data.stage) }
        catch (error) { finish(reject,error) }
      } else if (data.result !== undefined) finish(resolve,data.result)
      else if (data.patch || data.wav || data.preview) finish(resolve,data.patch ?? data.wav ?? data.preview)
      else finish(reject,new Error(data.error))
    }
    try {
      signal?.addEventListener('abort', abort, {once: true})
      worker.postMessage(message)
    } catch (error) { finish(reject, error) }
  })
}

export function fitAsync(channels, sampleRate, {signal, workerURL, onProgress, ...options} = {}) {
  return run({channels,sampleRate,options,progress:Boolean(onProgress)},signal,workerURL,onProgress)
}

export function fitWithPreview(channels, sampleRate, {signal, workerURL, onProgress, ...options} = {}) {
  return run({type:'preview',channels,sampleRate,options,progress:Boolean(onProgress)},signal,workerURL,onProgress)
}

export function exportWav(patch, {signal, workerURL, ...options} = {}) {
  return run({type:'export',patch,options},signal,workerURL)
}
