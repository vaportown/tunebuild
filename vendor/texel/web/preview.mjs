// SPDX-License-Identifier: MIT
// Play synchronized excerpts. Switch the gains at the same
// point in the audio clock so the comparison never restarts one side.
export function comparison({onChange,onPosition,onError}) {
  let context, voices, begin, span, frame, ticket = 0, side = -1
  function state(next) {
    side = next
    onChange(side)
  }
  function stop() {
    ticket++
    if (voices) {
      for (const {node,level,started} of voices) {
        node.onended = null
        // Starting either side may fail after the other was scheduled.
        // Web Audio rejects stop() on a source that has never started.
        if (started) node.stop()
        node.disconnect()
        level.disconnect()
      }
      voices = null
    }
    cancelAnimationFrame(frame)
    onPosition(null)
    if (side >= 0) state(-1)
  }
  function progress() {
    onPosition(Math.max(0,Math.min(1,(context.currentTime-begin)/span)))
    frame = requestAnimationFrame(progress)
  }
  function voice(channels,rate,volume) {
    const buffer = context.createBuffer(channels.length,channels[0].length,rate)
    // The original can be a hot float WAV before a fit is available.
    let peak = 1
    for (const x of channels) for (let i = 0; i < x.length; ++i) peak = Math.max(peak,Math.abs(x[i]))
    channels.forEach((x,ch) => {
      if (peak === 1) buffer.copyToChannel(x,ch)
      else {
        const out = buffer.getChannelData(ch)
        for (let i = 0; i < x.length; ++i) out[i] = x[i]/peak
      }
    })
    const node = context.createBufferSource(), level = context.createGain()
    node.buffer = buffer
    level.gain.value = volume
    node.connect(level)
    return {node,level,started:false}
  }
  async function toggle(next,getClip) {
    if (next === side) return stop()
    if (voices) {
      if (!voices[next]) return
      const now = context.currentTime
      voices.forEach(({level:{gain}},i) => {
        const value = gain.value
        gain.cancelScheduledValues(now)
        gain.setValueAtTime(value,now)
        gain.linearRampToValueAtTime(i === next ? 1 : 0,now+.008)
      })
      return state(next)
    }
    const token = ++ticket
    state(next)
    try {
      context ??= new AudioContext()
      await context.resume()
      if (ticket !== token) return
      const {original,fitted,edited,sampleRate} = getClip()
      const pair = fitted ? [original,fitted] : [original]
      if (fitted && edited) pair.push(edited)
      if (!pair[next]) return stop()
      voices = []
      for (const [i,channels] of pair.entries()) voices.push(voice(channels,sampleRate,i === next ? 1 : 0))
      span = voices[0].node.buffer.duration
      voices[0].node.onended = () => { if (ticket === token) stop() }
      begin = context.currentTime+.01
      for (const part of voices) {
        part.level.connect(context.destination)
        part.node.start(begin)
        part.started = true
      }
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) progress()
    } catch (error) {
      if (token !== ticket) return
      stop()
      onError(error)
    }
  }
  return {stop,toggle}
}
