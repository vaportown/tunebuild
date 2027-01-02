// SPDX-License-Identifier: MIT
import { createTexel } from './live.mjs'

const letters = 'asdfghjkl'
const note = (k) =>
  ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][k % 12] + (Math.floor(k / 12) - 1)
const unit = (v) => Math.min(1, Math.max(0, v))
export function keyboard($, options, notify, change) {
  const contacts = new Map()
  let nextTouch = 2000
  let context = options.context,
    player,
    pending,
    playing,
    timer,
    buffer,
    token = 0,
    plan,
    controls
  let midi,
    keys = [],
    held = new Map(),
    midiToken = 0
  const buttons = () => $('keys').querySelectorAll('button')
  const velocity = () => Number($('velocity').value) / 127
  function audio() {
    if (!context || context.state === 'closed') context = new AudioContext({ latencyHint: 'interactive' })
    return context
  }
  function mark() {
    for (const b of buttons()) {
      const key = Number(b.dataset.key)
      b.toggleAttribute('data-playing', [...held.values()].includes(key))
      b.classList.toggle('chosen', Number($('pitch').value) === key)
    }
  }
  function stop() {
    ++token
    clearTimeout(timer)
    if (buffer) {
      buffer.onended = null
      buffer.stop()
      buffer.disconnect()
      buffer = undefined
    }
    held.clear()
    contacts.clear()
    player?.stop()
    playing = undefined
    mark()
    $('play').setAttribute('aria-pressed', 'false')
    for (const b of $('players').querySelectorAll('button')) b.setAttribute('aria-pressed', 'false')
  }
  function detach() {
    stop()
    player?.dispose()
    player = pending = undefined
  }
  function fail(e) {
    detach()
    notify(e?.message ?? 'The audio processor stopped. Try again.', true)
  }
  function ensure() {
    if (!plan) throw new Error('Build an instrument first.')
    const ctx = audio()
    const resume = ctx.resume()
    if (!pending) {
      const p = createTexel(ctx, {
        plan,
        controls,
        workletURL: options.workletURL,
        destination: options.destination,
      }).then((inst) => {
        if (pending !== p) {
          inst.dispose()
          return
        }
        player = inst
        player.node.onprocessorerror = () => {
          if (player === inst) fail()
        }
        return player
      })
      pending = p
    }
    return Promise.all([resume, pending]).then(([, p]) => p)
  }
  function send(action) {
    const revision = token
    try {
      if (player && context.state === 'running') action(player)
      else
        ensure()
          .then((p) => {
            if (revision === token && p) action(p)
          })
          .catch((e) => {
            if (revision === token) fail(e)
          })
    } catch (e) {
      fail(e)
    }
  }
  function down(key, id, force = velocity(), pose) {
    if (!plan || held.has(id)) return
    if (playing || buffer) stop()
    held.set(id, key)
    $('pitch').value = key
    mark()
    if (!pose) change()
    send((p) => {
      if (pose) p.move(...pose)
      p.on(key, force, id)
    })
  }
  function up(id) {
    const key = held.get(id)
    if (key == null) return
    held.delete(id)
    mark()
    send((p) => p.off(key, id))
  }
  function showKeys(notes = keys) {
    keys = notes
    $('keys').replaceChildren()
    for (const [i, k] of keys.entries()) {
      const b = document.createElement('button')
      b.dataset.key = k
      b.setAttribute('aria-label', 'Play ' + note(k) + ', MIDI ' + k)
      b.textContent = note(k)
      const hint = document.createElement('small')
      hint.textContent = letters[i]?.toUpperCase() ?? k
      b.append(hint)
      if (plan?.kind === 'kit') b.className = 'pad'
      else if ([1, 3, 6, 8, 10].includes(k % 12)) b.className = 'accidental'
      b.onpointerdown = (e) => {
        if (e.button !== 0 || !plan || contacts.has(e.pointerId)) return
        e.preventDefault()
        b.setPointerCapture(e.pointerId)
        if (nextTouch >= 2999999) nextTouch = 2000
        const id = ++nextTouch
        down(k, id)
        contacts.set(e.pointerId, { id, startX: e.clientX, startY: e.clientY })
      }
      b.onpointermove = (event) => {
        const finger = contacts.get(event.pointerId)
        if (!finger || !held.has(finger.id)) return
        const { id, startX, startY } = finger
        const bend = Math.min(2, Math.max(-2, (event.clientX - startX) / 36))
        const touch = unit((startY - event.clientY) / 72)
        send((p) => {
          p.bend(bend, id)
          p.pressure(touch, id)
        })
      }
      b.onpointerup =
        b.onpointercancel =
        b.onlostpointercapture =
          (event) => {
            const finger = contacts.get(event.pointerId)
            if (!finger) return
            contacts.delete(event.pointerId)
            up(finger.id)
          }
      b.onkeydown = (e) => {
        if (!e.repeat && (e.key === ' ' || e.key === 'Enter')) {
          e.preventDefault()
          down(k, 520 + k)
        }
      }
      b.onkeyup = (e) => {
        if (e.key === ' ' || e.key === 'Enter') up(520 + k)
      }
      b.onblur = () => up(520 + k)
      b.onclick = (e) => {
        if (!e.detail && !held.has(520 + k)) {
          down(k, 520 + k)
          setTimeout(() => up(520 + k), 420)
        }
      }
      $('keys').append(b)
    }
    mark()
  }
  function select() {
    const key = Number($('pitch').value)
    if (!Number.isInteger(key) || key < 0 || key > 127 || !$('pitch').value)
      throw new Error('Choose a MIDI key from 0 to 127.')
    return { key, velocity: Math.round(velocity() * 127), repeat: Number($('round').value || 0) }
  }
  function play() {
    if (playing) {
      stop()
      return
    }
    try {
      const { key, velocity, repeat } = select()
      stop()
      const seconds = plan?.points?.at(-1)[0] ?? (plan?.sustain ? 3 : 1.25)
      held.set(511, key)
      mark()
      $('play').setAttribute('aria-pressed', 'true')
      playing = true
      send((p) => {
        if (plan.points) p.follow()
        p.on(key, velocity / 127, 511, repeat)
        change(true)
        timer = setTimeout(() => {
          up(511)
          playing = false
          $('play').setAttribute('aria-pressed', 'false')
        }, seconds * 1000)
      })
    } catch (e) {
      fail(e)
    }
  }
  function preview(channels, sampleRate, button) {
    stop()
    const t = token
    try {
      const ctx = audio()
      const source = ctx.createBufferSource()
      const b = ctx.createBuffer(2, channels[0].length, sampleRate)
      b.copyToChannel(channels[0], 0)
      b.copyToChannel(channels[1] ?? channels[0], 1)
      source.buffer = b
      source.connect(options.destination ?? ctx.destination)
      source.onended = () => {
        source.disconnect()
        if (buffer === source) {
          buffer = undefined
          button?.setAttribute('aria-pressed', 'false')
        }
      }
      buffer = source
      button?.setAttribute('aria-pressed', 'true')
      source.start()
      ctx.resume().catch((e) => {
        if (token === t) fail(e)
      })
    } catch (e) {
      fail(e)
    }
  }
  $('play').onclick = play
  $('stop').onclick = stop
  $('velocity').oninput = () => {
    $('v').textContent = $('velocity').value
    change()
  }
  $('pitch').onchange = () => {
    try {
      const { key } = select()
      if (!keys.includes(key) && plan?.kind !== 'kit') {
        stop()
        showKeys(range(key))
      }
      mark()
      change()
    } catch (e) {
      notify(e.message, true)
    }
  }
  const modal = $('play').closest('dialog')
  modal.onkeydown = modal.onkeyup = (e) => {
    e.stopPropagation()
    const index = letters.indexOf(e.key.toLowerCase())
    if (!plan || index < 0 || index >= keys.length) return
    const id = 300 + index
    if (e.type === 'keyup') {
      up(id)
      return
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input,select,textarea,[contenteditable]'))
      return
    e.preventDefault()
    if (!e.repeat) down(keys[index], id)
  }
  function range(key) {
    const start = Math.max(0, Math.min(key - 4, 119))
    return Array.from({ length: 9 }, (_, i) => start + i)
  }
  function attach(next, key, mixer) {
    detach()
    plan = next
    controls = mixer
    if (!next) {
      showKeys([])
      return
    }
    $('pitch').value = key
    $('v').textContent = $('velocity').value
    const mapped = next.keys
    showKeys(mapped && (mapped.length >= 2 || next.kind === 'kit') ? mapped : range(key))
  }
  function received({ data }) {
    if (!plan || !midi || data.length < 2 || !modal.open) return
    const [s, k, v] = data,
      cmd = s & 240,
      id = 3000000 + (s & 15) * 128 + k
    if (cmd === 0x90 && v) {
      up(id)
      down(k, id, v / 127)
    } else if (cmd === 0x80 || cmd === 0x90) up(id)
    else if (cmd === 0xb0 && k === 64) send((p) => p.pedal(v >= 64))
    else if (cmd === 0xb0 && k === 1) send((p) => p.wheel(v / 127))
    else if (cmd === 0xb0 && (k === 120 || k === 123)) stop()
    else if (cmd === 0xe0) send((p) => p.bend(((v << 7) + k - 8192) / 4096))
    else if (cmd === 0xd0) send((p) => p.pressure(k / 127))
    else if (cmd === 0xa0) send((p) => p.pressure(v / 127, id))
  }
  function listen(on) {
    if (midi)
      for (const input of midi.inputs.values()) {
        if (on) input.addEventListener('midimessage', received)
        else input.removeEventListener('midimessage', received)
      }
  }
  function unplug() {
    midiToken++
    if (midi) {
      listen(false)
      midi.onstatechange = null
      midi = undefined
      stop()
    }
    $('midi').setAttribute('aria-pressed', 'false')
  }
  $('midi').hidden = !navigator.requestMIDIAccess
  $('midi').onclick = async () => {
    if (midi) {
      unplug()
      notify('MIDI off.')
      return
    }
    const id = ++midiToken
    try {
      const access = await navigator.requestMIDIAccess({ sysex: false })
      if (id !== midiToken) return
      midi = access
      midi.onstatechange = ({ port }) => {
        if (port.type !== 'input') return
        if (port.state === 'disconnected') {
          port.removeEventListener('midimessage', received)
          stop()
        } else listen(true)
      }
      listen(true)
      $('midi').setAttribute('aria-pressed', 'true')
      notify(midi.inputs.size ? 'MIDI on. Play your controller.' : 'MIDI on. Connect a controller.')
    } catch {
      if (id === midiToken) notify('The browser could not open MIDI. Use the keys instead.', true)
    }
  }
  function release() {
    unplug()
    detach()
    if (context && !options.context && context.state !== 'closed') {
      context.close().catch(() => {})
      context = undefined
    }
  }
  return {
    attach,
    play,
    stop,
    preview,
    send,
    down,
    up,
    select,
    detach,
    release,
    audio,
    playing: () => playing,
  }
}
