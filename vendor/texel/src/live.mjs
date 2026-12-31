// SPDX-License-Identifier: MIT
import {validatePatch} from './patch.mjs'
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
  patch = presets[0], destination = context.destination, note,
  workletURL = new URL('./texel-worklet.js', import.meta.url), onIdle,
} = {}) {
  function trigger(key, velocity = 1, id = -1) {
    keyId(key, id)
    if (!Number.isFinite(velocity) || velocity < 0 || velocity > 1) throw new RangeError('Use velocity from 0 to 1.')
    return [key, velocity, id]
  }
  const initial = validatePatch(patch)
  // Offline rendering can finish before a MessagePort delivers the first
  // key. A note supplied at construction always starts at frame zero.
  const start = note === undefined ? undefined : trigger(note.key, note.velocity, note.id)
  await worklet(context, workletURL)
  const node = new AudioWorkletNode(context, 'texel-v1', {
    numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: {patch: initial, start},
  })
  let closed = false, revision = 0
  function send(type, ...args) {
    if (closed) throw new Error('Texel has been closed.')
    if (type !== 'set') ++revision
    node.port.postMessage({type, args, revision})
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
  } catch (error) {
    dispose()
    throw error
  }
  node.port.onmessage = ({data}) => {
    if (!closed && data.type === 'idle' && data.revision === revision) onIdle?.()
  }
  return {
    node,
    on(key, velocity, id) { send('on', ...trigger(key, velocity, id)) },
    off(key, id = -1) { keyId(key, id); send('off', key, id) },
    set(index, value) {
      if (!Number.isInteger(index) || index < 0 || index > 7 || !Number.isFinite(value) || value < 0 || value > 1) {
        throw new RangeError('Use a parameter from 0 to 7 and a value from 0 to 1.')
      }
      send('set', index, value)
    },
    setPatch(value) { send('setPatch', validatePatch(value)) },
    stop() { send('reset') },
    dispose,
  }
}

/** Run one fit in a dedicated module worker. Abort terminates the fit. */
export function fitAsync(channels, sampleRate, {signal,
  workerURL = new URL('./texel-worker.js', import.meta.url), ...options} = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const url = new URL(workerURL, import.meta.url)
    // A module worker must start on the page's origin. When a site imports
    // Texel from a CDN, let its own module import the CORS-enabled worker.
    const remote = (url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== globalThis.location?.origin
    const entry = remote ? URL.createObjectURL(new Blob(['import ', JSON.stringify(url.href)],
      {type: 'text/javascript'})) : url
    let worker
    try { worker = new Worker(entry, {type: 'module'}) }
    finally { if (remote) URL.revokeObjectURL(entry) }
    function finish(callback, value) {
      signal?.removeEventListener('abort', abort)
      worker.terminate()
      callback(value)
    }
    const abort = () => finish(reject, signal.reason)
    signal?.addEventListener('abort', abort, {once: true})
    worker.onerror = () => finish(reject, new Error('Could not run the Texel fitting worker.'))
    worker.onmessage = ({data}) => data.patch ? finish(resolve, data.patch) : finish(reject, new Error(data.error))
    try { worker.postMessage({channels, sampleRate, options}) }
    catch (error) { finish(reject, error) }
  })
}
