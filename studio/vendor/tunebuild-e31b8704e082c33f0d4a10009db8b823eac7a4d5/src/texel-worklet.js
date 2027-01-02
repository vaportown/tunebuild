// SPDX-License-Identifier: MIT
import {createProcessor} from './engine.mjs'
import {createInstrumentEngine} from './instrument-engine.mjs'
import {createMovementEngine} from './movement-engine.mjs'

class TexelProcessor extends AudioWorkletProcessor {
  constructor({processorOptions}) {
    super()
    const {plan,controls}=processorOptions
    this.engine = plan?.format==='Texel motion 1' ? createMovementEngine(plan,sampleRate,controls) :
      plan ? createInstrumentEngine(plan,sampleRate,controls) : createProcessor(processorOptions.state, sampleRate)
    this.closed = false
    this.revision = 0
    if (processorOptions.start) this.engine.on(...processorOptions.start)
    this.playing = this.engine.active()
    if (processorOptions.offline) this.port.postMessage({type:'ready'})
    this.port.onmessage = ({data}) => {
      if (!data || this.closed) return
      const {type, args, revision} = data
      if (type === 'dispose') {
        this.closed = true
        this.port.close()
        return
      }
      if (['on', 'off', 'reset', 'setPatch', 'set', 'bend', 'wheel', 'pressure', 'pedal', 'move', 'follow'].includes(type)) {
        const limit=type==='on'&&plan?.format==='Texel plan 1'?4:3
        if (!Array.isArray(args) || args.length > limit || !Number.isSafeInteger(revision)) return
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
