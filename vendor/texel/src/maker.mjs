// SPDX-License-Identifier: MIT
import { view } from './maker-view.mjs'
import { keyboard } from './maker-play.mjs'
import { face } from './maker-face.mjs'
import { listening } from './maker-trial.mjs'
import { run } from './live.mjs'
import { catalog, presets } from './presets.mjs'
import { movementCatalog } from './movement-bank.mjs'
import { decodePatch, maxPatchBytes, readPreset, validatePatch } from './patch.mjs'
import { unbase64 } from './detail.mjs'
import { validateInstrument } from './instrument-file.mjs'
import { validateMovement } from './movement.mjs'
import { matchLevels } from './audition.mjs'
import { performanceControls } from './expression.mjs'

const voices = {
  body: {
    title: 'Coupled bodies',
    knobs: ['Material', 'Ring', 'Body mix', 'Coupling'],
    first: 'Exciter',
    about: 'Strike one body and transfer vibration into a second. Move from wood toward metal with Material.',
    gesture: 'Drag across the surface to scrape it. Move up to press harder. Each note follows the path.',
  },
  phase: {
    title: 'Phase & feedback',
    knobs: ['Ratio', 'Drive', 'Phase mix', 'Feedback'],
    first: 'Modulator',
    about: 'Use the source to bend a second oscillator. Feed its modulation back for a rougher edge.',
    gesture:
      'Move right for more harmonics and up for more intensity. Hold a key to follow the path back and forth.',
  },
  grains: {
    title: 'Grain cloud',
    knobs: ['Length', 'Distance', 'Grain mix', 'Scatter'],
    first: 'First source',
    about:
      'Scatter short grains from two sounds. Lower Scatter for tuned chords, or raise it for shifting textures.',
    gesture: 'Move between the sources horizontally. Move up for denser grains. Draw up to 12 seconds.',
  },
}
const el = (name) => document.createElement(name)
const bytes = (n) => (n / 1024).toFixed(1) + ' KiB'
const nameOf = (mode) => (mode === 'keys' ? 'Keys' : mode === 'kit' ? 'Kit' : 'Movement')
const decode = (state) => decodePatch(unbase64(state, maxPatchBytes))
const random = () => crypto.getRandomValues(new Uint32Array(1))[0] || 1
function choose(select, items, value) {
  select.replaceChildren()
  for (const [key, title] of items) {
    const o = el('option')
    o.value = key
    o.textContent = title
    select.append(o)
  }
  if (value != null && items.some(([k]) => String(k) === String(value))) select.value = value
}
function download(name, data) {
  const a = el('a')
  a.href = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}
async function read(file, limit) {
  if (!file || file.size > limit * 1024 * 1024) throw new Error('Choose a file up to ' + limit + ' MiB.')
  return new Uint8Array(await file.arrayBuffer())
}
function blank(tab) {
  return {
    tab,
    mode: 'body',
    rows: [],
    example: false,
    reference: null,
    program: null,
    plan: null,
    name: tab === 'motion' ? 'Tension bridge' : tab === 'kit' ? 'My kit' : 'My keys',
    method: 'fit',
    blend: true,
    alternate: false,
    sustain: false,
    attack: 48,
    budget: 18,
    technique: 'Main',
  }
}

export function connectMaker(options = {}) {
  const host = el('texel-maker'),
    shadow = host.attachShadow({ mode: 'open' })
  shadow.innerHTML = view
  const $ = (id) => shadow.getElementById(id),
    dialog = shadow.querySelector('dialog')
  document.body.append(host)
  let task,
    destination = { controls: performanceControls() },
    destroyed = false,
    returnTo
  let drafts = new Map(),
    draft = blank('motion')
  // A VST3 carries its own starting values. JSON and new sounds inherit
  // the destination track's controls. Never put these in the editable file.
  const mixer = () => ({ ...(draft.controls ?? destination.controls) })
  const player = keyboard($, options, notify, (start) => {
    if (start) display.play(mixer().motion)
    else {
      if (draft.plan && !draft.plan.points) display.paint()
      trials.clear()
    }
  })
  const display = face($, player, (points) => {
    if (!draft.plan?.points) return
    draft.program.points = points
    draft.plan.points = points
    player.detach()
    display.attach(draft.plan)
    trials.clear()
    details()
    notify('Path saved in this instrument. Press Play to hear it.')
  })
  const trials = listening($, player, options.onEdit ? edit : undefined)
  function notify(message, bad = false) {
    $('notice').textContent = message
    $('notice').toggleAttribute('data-error', bad)
  }
  function enabled() {
    const busy = !!task,
      ready = !!draft.plan && !busy
    const mapped = draft.tab !== 'motion'
    $('map').hidden = !mapped
    $('playcard').hidden = !draft.plan
    const parent = draft.plan ? $('right') : $('before')
    if ($('map').parentElement !== parent) parent.insertBefore($('map'), parent.firstElementChild)
    if (mapped) chart()
    $('cancel').hidden = $('loading').hidden = !busy
    for (const el of $('knobs').querySelectorAll('input')) el.disabled = busy
    $('face').inert = busy
    $('name').disabled = busy
    for (const id of ['save', 'apply', 'play', 'test', 'edit', 'mix', 'output', 'flat', 'position'])
      $(id).disabled = !ready
    $('build').disabled = busy || !draft.rows.length
    $('search').disabled = busy || !draft.rows.some((r) => r.source)
    $('add').disabled = busy || (draft.rows.length >= 6 && !draft.example && !draft.loaded)
    $('clear').disabled = busy || !draft.rows.length
    $('current').hidden = !destination.patch
    $('current').disabled = busy
    $('midi').disabled = !ready
    $('edit').hidden = !options.onEdit || (draft.program?.format === 'TXI1' && draft.program.method !== 'fit')
    $('apply').hidden = !options.onApply
    $('apply').textContent = options.applyLabel ?? 'Use in Studio'
    $('mix').hidden = !options.onMix
  }
  function cancel() {
    task?.abort()
    task = undefined
    enabled()
  }
  function report(error) {
    notify(error?.message ?? String(error), true)
  }
  function attempt(action) {
    try {
      return action()
    } catch (e) {
      report(e)
    }
  }
  async function job(message, action) {
    cancel()
    player.stop()
    task = new AbortController()
    const { signal } = task
    enabled()
    notify(message)
    const exec = async (action, data = {}) => {
      const result = await run({ type: 'maker', action, ...data }, signal, options.workerURL, (stage) =>
        notify(stage)
      )
      signal.throwIfAborted()
      return result
    }
    try {
      return await action(exec, signal)
    } catch (e) {
      if (!signal.aborted) {
        if (draft.plan?.points) shape()
        report(e)
      }
      return false
    } finally {
      if (!signal.aborted) {
        task = undefined
        enabled()
      }
    }
  }
  function invalidate(message = 'Build to hear your changes.') {
    cancel()
    draft.plan = null
    player.attach(null)
    display.attach(null)
    trials.clear()
    $('stats').textContent = 'Build an instrument to see its size.'
    $('limits').textContent = ''
    notify(message)
    enabled()
  }
  function note() {
    return player.select()
  }
  function named() {
    const name = $('name').value.trim()
    const p = { ...draft.program, name }
    return p.format === 'TXM1' ? validateMovement(p) : validateInstrument(p)
  }
  function details() {
    const { program: p, plan } = draft
    if (!plan) return
    const size = bytes(new TextEncoder().encode(JSON.stringify(p)).length)
    const clips = p.clips?.reduce((s, v) => s + (v.length * 3) / 4, 0) ?? 0
    const motion = !!plan.points
    const fitted = motion || p.method === 'fit'
    $('stats').textContent = motion
      ? size +
        ' · ' +
        p.points.at(-1)[0].toFixed(2) +
        ' s path · ' +
        (p.sources.length === 1 ? 'one patch' : 'two patches')
      : size +
        ' · ' +
        plan.keys.length +
        ' mapped keys · ' +
        plan.zones.length +
        ' zones · ' +
        (clips ? bytes(clips) + ' recorded' : 'no recorded audio')
    $('limits').textContent = motion
      ? 'JSON keeps the path and movement knobs. WAV captures a performance. Freeze gesture fits it as a hit.'
      : (clips
          ? 'JSON includes ' + (p.method === 'sample' ? 'the sampled notes.' : 'the chosen attacks.')
          : 'JSON keeps the mapping and fits.') +
        ' WAV plays the selected key and velocity for 1.25 seconds.' +
        (p.method === 'fit' ? ' One layer exports the closest fit.' : '') +
        (options.onRack && p.method === 'fit'
          ? ' The Live rack uses one take and discrete velocity zones.'
          : '')
    $('limits').textContent +=
      ' Full VST3 keeps the instrument and includes rendered layers or synthesis sources. It needs Texel 0.4 or later.'
    const { color, motion: speed } = mixer()
    $('mixer').hidden = color === 0.5 && speed === 0.5
    const percent = (value) => Math.round(10000 * value) / 100 + '%'
    $('mixer').textContent =
      'Color ' +
      percent(color) +
      ' · Motion ' +
      percent(speed) +
      '. Full VST3 keeps these track settings. JSON saves the instrument alone.'
    if (!$('mixer').hidden && !motion && fitted)
      $('limits').textContent += options.onRack
        ? ' One layer and the Live rack use the fits before Color and Motion.'
        : ' One layer uses the fit before Color and Motion.'
    const formats = [
      ['json', 'Playable instrument · JSON'],
      ['performance', 'Full instrument · VST3'],
      ['wav', 'Stereo audio · WAV'],
    ]
    if (options.onSet) formats.push(['set', 'Full instrument · Live Set'])
    if (fitted) formats.push(['preset', motion ? 'Freeze gesture · VST3' : 'One layer · VST3'])
    if (options.onRack && !motion && fitted) formats.push(['rack', 'Ableton Live rack · ALS'])
    choose($('output'), formats, $('output').value)
    $('edit').hidden = !options.onEdit || !fitted
    $('edit').textContent = motion ? 'Edit frozen sound' : 'Edit one sound'
  }
  function reference() {
    $('reference').hidden = draft.tab === 'motion'
    $('reference').textContent = draft.reference ? 'Remove reference' : 'Add reference'
    $('refLabel').textContent = draft.reference
      ? 'Reference · ' + draft.reference.label
      : draft.tab === 'motion'
        ? 'The two performances use the same note and level.'
        : 'Compare at matched levels. Add a separate WAV of this note as a reference.'
  }
  function attach(sound, restoreKey) {
    const { program: p, plan } = sound
    draft.program = p
    draft.plan = plan
    draft.name = p.name
    $('name').value = p.name
    const motion = p.format === 'TXM1'
    const k = restoreKey ?? (motion ? p.root : plan.keys[Math.floor((plan.keys.length - 1) / 2)])
    player.attach(plan, k, mixer())
    trials.clear()
    display.attach(plan)
    $('faceTitle').textContent = motion ? 'Draw a path' : 'Play a note'
    $('instructions').textContent = motion
      ? voices[p.mode].gesture
      : p.kind === 'kit'
        ? plan.repeats > 1
          ? 'Repeat a note to cycle through its takes. Preview a specific take with Play.'
          : 'Play each key to hear its hit. Turn on Vary repeats and rebuild to cycle through takes.'
        : 'Click a key to select it. Change velocity to move between soft and firm layers.'
    $('roundLabel').hidden = !(plan.repeats > 1)
    choose(
      $('round'),
      Array.from({ length: plan.repeats ?? 1 }, (_, i) => [i, String(i + 1)])
    )
    $('round').onchange = () => {
      display.paint()
      trials.clear()
    }
    const comparisons = motion
      ? [
          ['fixed', 'Fixed position'],
          ['dry', 'Source only'],
        ]
      : [['nearest', p.blend ? 'Nearest layer' : 'Blended layers']]
    if (!motion) {
      if (p.method !== 'sample') comparisons.push(['single', 'Single fit'])
      if (!draft.loaded) {
        if (p.method !== 'sample') comparisons.unshift(['sample', 'Sampler'])
        if (p.method !== 'fit') comparisons.unshift(['fit', 'Detailed fit'])
        if (p.method !== 'hybrid') comparisons.push(['hybrid', '48 ms hybrid'])
      }
    }
    choose($('against'), comparisons)
    reference()
    details()
    if (motion) shape()
    notify('Ready. ' + (motion ? 'Draw on the pad, or press Play.' : 'Play a note or compare two versions.'))
    enabled()
  }
  function settings() {
    const opts = {
      name: $('name').value.trim(),
      kind: draft.tab,
      blend: $('blend').checked,
      alternate: $('alternate').checked,
      sustain: draft.tab === 'keys' && $('sustain').checked,
      technique: $('style').value,
      method: $('method').value,
    }
    if (opts.method === 'compact') {
      opts.method = 'fit'
      opts.quality = 'compact'
    }
    if (opts.method === 'hybrid') {
      if (Number($('attack').value)) opts.attackMs = Number($('attack').value)
      else opts.budgetBytes = Number($('budget').value) * 1024
    }
    return opts
  }
  const sources = () =>
    draft.rows.map((r) => ({
      ...r.source,
      key: r.key,
      velocity: r.velocity,
      technique: r.technique,
      priority: r.priority,
    }))
  function build() {
    const opts = settings()
    job('Preparing your instrument…', async (exec) => {
      const result = draft.loaded
        ? await exec('prepare', {
            program: {
              ...draft.program,
              name: opts.name,
              blend: opts.blend,
              alternate: opts.alternate,
              sustain: opts.sustain,
              technique: opts.technique,
            },
          })
        : await exec('fit', { sources: sources(), options: opts })
      attach(result)
    })
  }
  function shape() {
    const p = draft.program,
      info = voices[p.mode]
    draft.mode = p.mode
    $('mode').value = p.mode
    const index = movementCatalog.findIndex((e) => e.name === p.name && e.mode === p.mode)
    choose(
      $('library'),
      [['', 'Choose a starting sound'], ...movementCatalog.map((v, i) => [i, v.name])],
      index < 0 ? '' : index
    )
    $('about').textContent = info.about
    $('firstLabel').textContent = info.first
    $('secondLabel').hidden = p.mode !== 'grains'
    $('root').value = p.root
    $('seed').value = p.seed
    for (const [i, state] of p.sources.entries()) {
      const initial = decode(state)
      const choices = [['stored', 'Saved · ' + initial.name]]
      if (destination.patch) choices.push(['editor', 'Editor · ' + destination.patch.name])
      choices.push(...catalog.map((v, n) => [n, v.name]))
      choose($(i ? 'second' : 'first'), choices, 'stored')
    }
    const controls = $('knobs')
    controls.replaceChildren()
    for (const [i, key] of info.knobs.entries()) {
      const node = el('label'),
        line = el('span'),
        value = el('span'),
        input = el('input')
      line.className = 'between'
      value.className = 'value'
      input.type = 'range'
      input.min = 0
      input.max = 1000
      input.value = p.controls[i] * 1000
      const show = (x) => {
        value.textContent = key === 'Ratio' ? (0.5 + 6.5 * x).toFixed(2) + '×' : Math.round(100 * x) + '%'
      }
      show(p.controls[i])
      input.id = 'knob' + i
      input.setAttribute('aria-label', key)
      line.append(key, value)
      node.append(line, input)
      controls.append(node)
      input.oninput = () => {
        if (!draft.plan || task) return
        const x = Number(input.value) / 1000
        show(x)
        draft.plan.controls[i] = p.controls[i] = x
        player.send((s) => s.set(i, x))
        trials.clear()
        details()
      }
    }
  }
  function motion(fresh = false, example) {
    const mode = $('mode').value
    return job('Preparing the sound sources…', async (exec) => {
      let opts = { mode }
      const old = draft.program
      if (!fresh && old) {
        const inputs = old.sources.map((s, i) => {
          const value = $(i ? 'second' : 'first').value
          return value === 'stored'
            ? decode(s)
            : value === 'editor'
              ? destination.patch
              : presets[Number(value)]
        })
        opts = {
          mode,
          root: Number($('root').value),
          seed: Number($('seed').value),
          name: $('name').value.trim(),
          points: old.points,
          controls: old.controls,
          sources: inputs,
        }
      }
      const n = example ?? (fresh ? movementCatalog.findIndex((c) => c.mode === mode) : undefined)
      const result = await exec('movement', {
        options: opts,
        example: n,
        sampleRate: player.audio().sampleRate,
      })
      if (fresh) {
        draft.controls = undefined
        display.clear()
      }
      attach(result)
    })
  }
  function tabs() {
    for (const [id, tab] of [
      ['motion', 'motion'],
      ['keysTab', 'keys'],
      ['kitTab', 'kit'],
    ])
      $(id).setAttribute('aria-pressed', String(tab === draft.tab))
    $('shape').hidden = draft.tab !== 'motion'
    $('recordings').hidden = draft.tab === 'motion'
    $('name').value = draft.name
    $('mode').value = draft.mode
    reference()
    $('loopLabel').hidden = draft.tab !== 'keys'
    $('faceTitle').textContent = draft.tab === 'motion' ? 'Draw a path' : 'Play a note'
    $('instructions').textContent =
      draft.tab === 'motion' ? 'Draw up to 12 seconds.' : 'Choose source notes and press Build.'
    $('roundLabel').hidden = true
  }

  function chart() {
    const rows = draft.rows.filter((r) => r.technique === $('style').value)
    const c = $('chart'),
      g = c.getContext('2d'),
      w = c.width,
      h = c.height
    c.hidden = !rows.length || !!draft.plan
    if (c.hidden) return
    const keys = [...new Set(rows.map((r) => r.key).filter(Number.isFinite))].sort((a, b) => a - b)
    if (!keys.length) return
    const span = keys.at(-1) - keys[0]
    g.clearRect(0, 0, w, h)
    g.font = '22px system-ui'
    g.textAlign = 'right'
    g.textBaseline = 'middle'
    for (const v of [16, 48, 80, 112]) {
      const y = h - 51 - (v * (h - 73)) / 127
      g.fillStyle = '#b8b9c0'
      g.fillText(v, 54, y)
      g.fillStyle = '#3e3f44'
      g.fillRect(68, y, w - 80, 1)
    }
    g.textAlign = 'center'
    for (const key of keys) {
      const x = span ? 135 + ((key - keys[0]) / span) * (w - 210) : w / 2
      g.fillStyle = '#3e3f44'
      g.fillRect(x, 12, 1, h - 55)
      g.fillStyle = '#dddde3'
      g.fillText(key, x, h - 23)
      const group = rows.filter((r) => r.key === key)
      for (const r of group) {
        const same = group.filter((t) => t.velocity === r.velocity)
        const y = h - 51 - (r.velocity * (h - 73)) / 127
        const left = x + (same.indexOf(r) - 0.5 * (same.length - 1)) * 40
        if (!Number.isFinite(y)) continue
        g.fillStyle = r.velocity > 72 ? '#ff9c72' : '#88d6bb'
        g.beginPath()
        g.arc(left, y, 18, 0, Math.PI * 2)
        g.fill()
        g.fillStyle = '#141519'
        g.fillText(draft.rows.indexOf(r) + 1, left, y)
      }
    }
  }
  function privacy() {
    const method = $('method').value,
      hybrid = method === 'hybrid',
      auto = hybrid && $('attack').value === '0'
    $('attackLabel').hidden = !hybrid
    $('budgetLabel').hidden = !auto || draft.loaded
    $('privacy').textContent =
      method === 'sample'
        ? 'The saved instrument includes up to 1.25 seconds of stereo audio per take.'
        : hybrid
          ? auto
            ? 'Higher weights get priority for attack audio. Identical attacks can share space. The budget covers stereo PCM, before JSON encoding.'
            : 'The saved instrument includes the first ' + $('attack').value + ' ms of each take.'
          : 'The saved instrument contains fitted models. Your WAVs stay on this device.'
    for (const n of $('takes').querySelectorAll('.weight')) n.hidden = !auto || draft.loaded
    for (const n of $('takes').querySelectorAll('.take')) n.classList.toggle('simple', !auto || draft.loaded)
  }
  function styles() {
    const choices = [...new Set(draft.rows.map((r) => r.technique))]
    choose(
      $('style'),
      choices.map((k) => [k, k]),
      draft.technique
    )
    draft.technique = $('style').value
  }
  function rows() {
    const { tab, rows, loaded } = draft
    $('fileInfo').textContent = loaded
      ? 'Saved mappings. Change the technique and playback settings, or add WAVs to start a new instrument.'
      : (draft.example ? 'Example. Adding WAVs replaces these sounds. ' : '') +
        'Use up to six mono or stereo WAVs, four seconds each. Texel starts at the first sound and uses up to 1.25 seconds.'
    $('mapHelp').textContent =
      tab === 'keys'
        ? 'Use MIDI keys within one octave and the same velocities at each key. Give different playing styles separate technique names.'
        : 'Assign one key per drum. Use the same key and velocity for alternate strikes, then turn on Vary repeats.'
    $('takes').replaceChildren()
    for (const [i, r] of rows.entries()) {
      const row = el('div'),
        meta = el('div'),
        title = el('span'),
        warning = el('p')
      row.className = 'take'
      meta.className = 'row'
      title.textContent = i + 1 + ' · ' + r.label
      title.title = r.label
      meta.append(title)
      if (r.source) {
        const info = el('span')
        info.className = 'quiet'
        info.textContent =
          (r.found?.pitch != null && tab === 'keys' ? '≈ ' + r.found.pitch.toFixed(1) + ' · ' : '') +
          (r.found?.start ?? 0).toFixed(3) +
          ' s'
        const play = el('button')
        play.textContent = 'Hear'
        play.onclick = () =>
          job('Reading this take…', async (exec) => {
            const result = await exec('take', { sources: [r.source] })
            player.preview(result.audio, 48000)
            notify('Playing take ' + (i + 1) + '.')
          })
        meta.append(info, play)
      }
      row.append(meta)
      function warn() {
        const badPitch = tab === 'keys' && r.found?.pitch != null && Math.abs(r.key - r.found.pitch) > 0.8
        const loud = rows.some(
          (t) =>
            t.technique === r.technique &&
            t.key === r.key &&
            t.velocity > r.velocity &&
            t.found?.level <= r.found?.level
        )
        warning.textContent = badPitch
          ? 'Check the pitch. This take sounds near MIDI ' + r.found.pitch.toFixed(1) + '.'
          : loud
            ? 'This softer take is as loud as a firmer one. Check velocities.'
            : ''
        warning.hidden = !warning.textContent
      }
      for (const [key, label] of [
        ['key', 'Key'],
        ['velocity', 'Velocity'],
        ['technique', 'Technique'],
        ['priority', 'Weight'],
      ]) {
        const wrap = el('label'),
          input = el('input')
        input.type = key === 'technique' ? 'text' : 'number'
        input.autocomplete = 'off'
        if (input.type === 'number') {
          input.min = key === 'key' ? 0 : 1
          input.max = key === 'priority' ? 999 : 127
        } else input.maxLength = 31
        input.value = r[key]
        input.disabled = !!loaded
        if (key === 'priority') wrap.className = 'weight'
        input.setAttribute('aria-label', label + ' for take ' + (i + 1))
        wrap.append(label, input)
        row.append(wrap)
        input.oninput = () => {
          r[key] = input.type === 'number' ? input.valueAsNumber : input.value.trim()
          invalidate()
          if (key === 'technique') styles()
          warn()
        }
      }
      const remove = el('button')
      remove.textContent = '×'
      remove.className = 'remove'
      remove.setAttribute('aria-label', 'Remove take ' + (i + 1))
      remove.disabled = !!loaded
      remove.onclick = () => {
        rows.splice(i, 1)
        invalidate()
        refreshRows()
      }
      warning.className = 'hint'
      row.append(remove, warning)
      warn()
      $('takes').append(row)
    }
    for (const key of ['blend', 'sustain', 'alternate']) $(key).checked = draft[key]
    for (const key of ['method', 'attack', 'budget']) {
      $(key).value = draft[key]
      $(key).disabled = !!loaded
    }
    styles()
    privacy()
    enabled()
  }
  function refreshRows() {
    rows()
  }
  function replaceRows(sources, info, example = false) {
    const reset = draft.loaded || draft.example || example
    if (reset) draft.controls = undefined
    const before = reset ? [] : draft.rows
    draft.loaded = false
    draft.example = example
    const first = before[0]?.key ?? 60
    const added = sources.map((source, i) => {
      const n = before.length + i
      const pitch = info[i].pitch
      const guessed = pitch == null ? first + 4 * (n % 2) : Math.min(127, Math.max(0, Math.round(pitch)))
      const key = source.key ?? (draft.tab === 'kit' ? 36 + n : guessed)
      const velocity = source.velocity ?? (before.some((r) => r.key === key) || n >= 2 ? 36 : 112)
      return { source, found: info[i], label: source.label, key, velocity, priority: 1, technique: 'Main' }
    })
    draft.rows = before.concat(added)
    draft.program = null
    draft.reference = null
    reference()
    refreshRows()
  }
  function files(patch) {
    job('Preparing example notes…', async (exec) => {
      const sources = await exec('demo', { patch, options: { kind: draft.tab } })
      const info = await exec('inspect', { sources })
      replaceRows(sources, info, true)
      draft.name = patch?.name ?? (draft.tab === 'keys' ? 'Felt keys' : 'Pocket kit')
      $('name').value = draft.name
      invalidate('Choose Build or replace the example with your own WAVs.')
    })
  }
  function example() {
    if (draft.tab === 'motion') return motion(true)
    return files()
  }
  function keep() {
    draft.name = $('name').value
    if (draft.tab !== 'motion') {
      for (const key of ['blend', 'sustain', 'alternate']) draft[key] = $(key).checked
      draft.method = $('method').value
      draft.technique = $('style').value
      draft.attack = Number($('attack').value)
      draft.budget = Number($('budget').value)
    }
    drafts.set(draft.tab, draft)
  }
  function use(tab, fresh) {
    if (!fresh && tab === draft.tab) return
    cancel()
    keep()
    display.clear()
    draft = fresh ?? drafts.get(tab) ?? blank(tab)
    drafts.set(tab, draft)
    const cached = draft.plan
    invalidate()
    tabs()
    if (tab !== 'motion') refreshRows()
    if (draft.program && fresh) return
    if (cached) {
      attach({ program: draft.program, plan: cached })
      return
    }
    if (draft.program && tab === 'motion') {
      const program = draft.program
      job('Restoring movement…', async (exec) =>
        attach(await exec('prepare', { program, sampleRate: player.audio().sampleRate }))
      )
    } else if (!draft.rows.length) example()
  }
  function restore(result) {
    const p = result.program
    const fresh = blank(p.kind ?? 'motion')
    fresh.controls = result.controls
    fresh.program = p
    fresh.name = p.name
    if (p.format === 'TXI1') {
      Object.assign(fresh, {
        loaded: true,
        blend: p.blend,
        alternate: p.alternate,
        sustain: p.sustain,
        technique: p.technique,
        method: p.method,
        attack: p.attackMs || 0,
        rows: p.takes.map((t, i) => ({
          ...t,
          priority: 1,
          label: t.state ? decode(t.state).name : 'Sample ' + (i + 1),
        })),
      })
    }
    use(fresh.tab, fresh)
    attach(result)
  }
  function openProgram(data, next, controls) {
    return job('Opening instrument…', async (exec) => {
      const sampleRate = player.audio().sampleRate
      const result = await exec(
        data instanceof Uint8Array ? 'open' : 'prepare',
        data instanceof Uint8Array ? { bytes: data, sampleRate } : { program: data, sampleRate, controls }
      )
      // A failed or interrupted replacement must leave the previous
      // patch and mixer in step with the keyboard and the visible draft.
      destination = next
      restore(result)
      return true
    })
  }
  function buttonFile(button, input, action) {
    $(button).onclick = () => $(input).click()
    $(input).onchange = () => {
      const files = Array.from($(input).files)
      $(input).value = ''
      if (files.length) action(files)
    }
  }
  buttonFile('open', 'json', ([file]) =>
    job('Opening instrument…', async (exec, signal) => {
      const data = await read(file, /\.vstpreset$/i.test(file.name) ? 23 : 2)
      signal.throwIfAborted()
      restore(await exec('open', { bytes: data, sampleRate: player.audio().sampleRate }))
    })
  )
  buttonFile('add', 'wavs', (list) =>
    job('Reading source notes…', async (exec, signal) => {
      const max = draft.example || draft.loaded ? 6 : 6 - draft.rows.length
      if (list.length > max) throw new Error('Choose up to ' + max + ' more WAV files.')
      const sources = await Promise.all(
        list.map(async (file) => ({ wav: await read(file, 12), label: file.name }))
      )
      signal.throwIfAborted()
      const info = await exec('inspect', { sources })
      replaceRows(sources, info)
      invalidate('Check the keys and velocities, then press Build.')
      $('takes').scrollIntoView({ block: 'nearest' })
    })
  )
  buttonFile('reference', 'refFile', ([file]) =>
    job('Reading reference…', async (exec, signal) => {
      const wav = await read(file, 12)
      signal.throwIfAborted()
      await exec('inspect', { sources: [{ wav }] })
      draft.reference = { wav, label: file.name }
      reference()
      trials.clear()
      notify('Reference ready. Select the same pitch and velocity before comparing.')
    })
  )
  $('reference').onclick = () => {
    if (draft.reference) {
      draft.reference = null
      reference()
      trials.clear()
    } else $('refFile').click()
  }
  $('clear').onclick = () => {
    draft.rows = []
    draft.loaded = draft.example = false
    draft.program = null
    draft.controls = undefined
    draft.reference = null
    invalidate('Add up to six WAVs or choose Example.')
    reference()
    refreshRows()
  }
  $('current').onclick = () => files(destination.patch)
  $('example').onclick = example
  $('mode').onchange = () => motion(true)
  $('library').onchange = () => {
    if ($('library').value !== '') motion(true, Number($('library').value))
  }
  $('name').oninput = () => {
    draft.name = $('name').value
    if (draft.program) draft.program.name = draft.name.trim()
    if (draft.plan) draft.plan.name = draft.name.trim()
    if (task) cancel()
  }
  for (const [id, tab] of [
    ['motion', 'motion'],
    ['keysTab', 'keys'],
    ['kitTab', 'kit'],
  ])
    $(id).onclick = () => use(tab)
  for (const id of ['first', 'second', 'seed', 'root']) $(id).onchange = () => motion()
  $('newSeed').onclick = () => {
    $('seed').value = random()
    motion()
  }
  for (const key of ['method', 'attack', 'budget', 'alternate', 'blend', 'sustain', 'style'])
    $(key).onchange = () => {
      keep()
      privacy()
      invalidate()
    }
  $('build').onclick = build
  $('cancel').onclick = () => {
    cancel()
    if (draft.plan?.points) shape()
    notify('Canceled. You can continue editing.')
  }
  $('search').onclick = () =>
    job('Finding alternatives…', async (exec) => {
      const list = sources()
      const key = Number($('pitch').value)
      const choose = (s) => Math.abs(s.key - key) * 128 + Math.abs(s.velocity - Number($('velocity').value))
      const index = list
        .map((s, i) => i)
        .filter((i) => list[i].technique === $('style').value)
        .sort((a, b) => choose(list[a]) - choose(list[b]))[0]
      if (index == null) throw new Error('Choose a take first.')
      const result = await exec('alternatives', {
        sources: [list[index]],
        options: { name: $('name').value.trim() },
      })
      trials.show(result)
      notify('Three fits for take ' + (index + 1) + '. Listen and choose one to edit.')
    })
  $('test').onclick = () =>
    job('Matching levels…', async (exec) => {
      const against = $('against').value
      const opts = { ...settings(), method: against, fixed: against === 'fixed' }
      const result = await exec('compare', {
        plan: draft.plan,
        program: named(),
        controls: mixer(),
        sources: sources(),
        note: note(),
        reference: draft.reference,
        options: opts,
      })
      trials.show(result)
      notify('Order shuffled. Choose a version to reveal the names.')
    })

  function edit(patch) {
    options.onEdit?.(patch)
    close()
  }
  async function output(format, exec) {
    const program = named()
    const filename = program.name.replace(/[^A-Za-z0-9._ -]+/g, '_').replace(/^[. ]+/, '') || 'Texel'
    let data, ext
    if (format === 'json') {
      data = new TextEncoder().encode(JSON.stringify(program))
      ext = 'texel.json'
    } else {
      const selected = note()
      const result = await exec(format, { program, plan: draft.plan, note: selected, controls: mixer() })
      data = result
      if (format === 'set') {
        data = new Uint8Array(await options.onSet(program, result, selected))
        ext = 'als'
      } else if (format === 'rack') {
        data = new Uint8Array(await options.onRack(result))
        ext = 'als'
      } else ext = format === 'wav' ? 'wav' : 'vstpreset'
    }
    return { data, name: filename + '.' + ext }
  }
  $('save').onclick = () =>
    job('Preparing download…', async (exec, signal) => {
      const { data, name } = await output($('output').value, exec)
      signal.throwIfAborted()
      await (options.onDownload ?? download)(name, data)
      if (!signal.aborted) notify('Prepared ' + name + ' · ' + bytes(data.length) + '.')
    })
  $('edit').onclick = () =>
    job('Fitting the selected sound…', async (exec) => {
      const { data } = await output('preset', exec)
      edit(readPreset(data))
    })
  $('apply').onclick = () =>
    attempt(() => {
      const result = options.onApply(named(), notify, mixer())
      if (result === true) close()
    })
  $('mix').onclick = () =>
    job('Rendering both versions of the track…', async (_, signal) => {
      const { current, edited, sampleRate } = await options.onMix(named(), signal, mixer())
      signal.throwIfAborted()
      const [a, b] = matchLevels(current, edited)
      trials.show({
        choices: [
          { label: 'Track', audio: a },
          { label: 'With instrument', audio: b },
        ],
        sampleRate,
      })
      notify('Compare the same music at matched levels. Your track is unchanged.')
    })
  function suspend() {
    cancel()
    player.release()
    display.halt()
    trials.clear()
  }
  function close() {
    if (!dialog.open) return
    keep()
    suspend()
    dialog.close()
    returnTo?.focus?.({ preventScroll: true })
  }
  dialog.oncancel = (e) => {
    e.preventDefault()
    close()
  }
  $('close').onclick = close
  function blur() {
    if (dialog.open) player.stop()
  }
  window.addEventListener('blur', blur)
  window.addEventListener('pagehide', close)
  function open({ patch, program, controls } = {}) {
    if (destroyed) throw new Error('This instrument builder has been closed.')
    const next = { controls: performanceControls(controls), patch: patch ? validatePatch(patch) : undefined }
    if (!dialog.open) {
      returnTo = document.activeElement
      dialog.showModal()
      dialog.scrollTop = 0
    }
    if (program) return openProgram(program, next)
    if (draft.plan?.points && draft.plan.sampleRate !== player.audio().sampleRate)
      return openProgram(draft.program, next, draft.controls)
    cancel()
    destination = next
    tabs()
    if (draft.tab !== 'motion') refreshRows()
    if (draft.plan) attach(draft)
    else if (!draft.rows.length) return example()
    else invalidate()
  }
  return {
    open,
    close,
    dispose() {
      close()
      destroyed = true
      window.removeEventListener('blur', blur)
      window.removeEventListener('pagehide', close)
      drafts.clear()
      draft = blank('motion')
      host.remove()
    },
  }
}
