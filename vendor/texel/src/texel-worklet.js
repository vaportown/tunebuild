// SPDX-License-Identifier: MIT
import {createEngine} from './engine.mjs'

class TexelProcessor extends AudioWorkletProcessor {
  constructor({processorOptions}) {
    super()
    this.engine = createEngine(processorOptions.patch, sampleRate)
    this.closed = false
    this.revision = 0
    if (processorOptions.start) this.engine.on(...processorOptions.start)
    this.playing = this.engine.active()
    this.port.onmessage = ({data: {type, args, revision}}) => {
      if (type === 'dispose') {
        this.closed = true
        this.port.close()
        return
      }
      if (['on', 'off', 'reset', 'setPatch', 'set'].includes(type)) {
        this.revision = revision
        this.engine[type](...args)
        this.playing = this.engine.active()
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
registerProcessor('texel-v1', TexelProcessor)
