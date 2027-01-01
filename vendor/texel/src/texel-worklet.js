// SPDX-License-Identifier: MIT
import {createProcessor} from './engine.mjs'

class TexelProcessor extends AudioWorkletProcessor {
  constructor({processorOptions}) {
    super()
    this.engine = createProcessor(processorOptions.state, sampleRate)
    this.closed = false
    this.revision = 0
    if (processorOptions.start) this.engine.on(...processorOptions.start)
    this.playing = this.engine.active()
    this.port.onmessage = ({data}) => {
      if (!data || this.closed) return
      const {type, args, revision} = data
      if (type === 'dispose') {
        this.closed = true
        this.port.close()
        return
      }
      if (['on', 'off', 'reset', 'setPatch', 'set', 'bend', 'wheel', 'pressure', 'pedal'].includes(type)) {
        if (!Array.isArray(args) || args.length > 3 || !Number.isSafeInteger(revision)) return
        // The public port may also receive messages outside the player.
        // A rejected replacement leaves the running engine untouched.
        try { this.engine[type](...args) } catch { return }
        this.revision = revision
        this.playing = this.engine.active()
        if (!this.playing && (type === 'on' || type === 'off')) {
          this.port.postMessage({type: 'idle', revision})
        }
      }
    }
  }
  process(inputs, outputs) {
    if (this.closed) return false
    if (this.playing) {
      this.engine.process(outputs[0][0], outputs[0][1])
      if (!this.engine.active()) {
        this.playing = false
        this.port.postMessage({type: 'idle', revision: this.revision})
      }
    }
    return true
  }
}
registerProcessor('texel-v2', TexelProcessor)
