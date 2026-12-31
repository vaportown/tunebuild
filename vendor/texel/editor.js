// SPDX-License-Identifier: MIT
// One control surface for WebKit in a plug-in and for an ordinary web page.
// No requests, file access, or evaluation of preset text.
(() => {
  if (customElements.get('texel-editor')) return
  const defaults = [.7, .5, .5, .5, .5, .5, .5, 0]
  const names = ['Level', 'Tune', 'Color', 'Motion', 'Time', 'Width', 'Noise']
  const bank = ['Porcelain', 'Copper plate', 'Reed', 'Glass organ', 'Shoreline', 'Static rain']
  const keyNames = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
  const shortcuts = 'AWSEDFTGYHUJKOLP;'
  const midi = n => keyNames[n % 12] + (Math.floor(n / 12) - 1)
  const clamp = (x, min, max) => Math.max(min, Math.min(max, x))
  const signed = n => (n > 0 ? '+' : '') + Number(n.toFixed(1))
  function units(i, v) {
    if (i === 0) return v === 0 ? 'Mute' : signed(20 * Math.log10(v <= .7 ? v / .7 : 1 + (v - .7) / .3)) + ' dB'
    if (i === 1) return signed((v - .5) * 48) + ' st'
    if (i === 2) return signed((v - .5) * 24) + ' dB'
    if (i === 4) return Number((2 ** (v * 4 - 2)).toFixed(2)) + '×'
    return Math.round(200 * v) + '%'
  }
  // Mirror dsp::Sustain in the shared renderer for the Note playhead.
  function sustain(shape) {
    const limit = Math.fround(Math.fround(.08) * Math.max(...shape))
    let lo = 0, width = -1
    for (let i = 0; i < shape.length;) {
      if (shape[i] < limit) { ++i; continue }
      const a = i * i
      do { ++i } while (i < shape.length && shape[i] >= limit)
      const d = (i - 1) ** 2 - a
      if (d > width) { lo = a; width = d }
    }
    return [.37, .74].map(t => (lo + t * width) / (shape.length - 1) ** 2)
  }

  const style = `
    :host{--accent:#ff844b;--panel:#242527;--edge:#47484b;--sub:#babbbd;--r:6px;
      display:block;container-type:inline-size;color-scheme:dark;background:var(--panel);color:#faf9f5;
      font:500 14px/1.15 var(--font-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif);
      letter-spacing:normal;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
    *{box-sizing:border-box}
    button,input,select{font:inherit;color:inherit;margin:0;cursor:pointer}
    button,select{border:0;background:none;border-radius:4px;padding:0}
    button:disabled{opacity:.38;cursor:default}
    button:focus-visible,select:focus-visible,.knob:has(input:focus-visible){outline:2px solid white;outline-offset:3px}
    button:hover:enabled{color:white;background-color:#404043}
    .unit{height:490px;padding:17px 21px 19px;background:linear-gradient(165deg,#303135,#212224 70%);
      display:grid;grid-template-rows:36px minmax(0,1fr) 110px 98px;gap:16px;border:1px solid #434449;box-shadow:inset 0 1px #ffffff12,inset 0 -2px #141517}
    header,.badge,.modes,.bank,.info,.keyrow,.octaves{display:flex;align-items:center}
    header{gap:16px;justify-content:space-between}
    .badge{gap:8px;letter-spacing:-.055em;font-size:23px;font-weight:660;line-height:1}
    .badge svg{width:26px;height:26px;fill:var(--accent)}
    .bank,.modes,.octaves{border-radius:var(--r);padding:3px;box-shadow:0 1px #ffffff16,inset 0 1px 2px #0008;background:#161719;height:36px}
    .bank{flex:1;max-width:291px;min-width:145px}
    .bank button,.octaves button{display:grid;place-items:center;height:30px;width:30px;color:#d4d4d3}
    .bank select{appearance:none;-webkit-appearance:none;min-width:0;flex:1;height:30px;padding:0 18px 0 9px;text-overflow:ellipsis;text-align:center;letter-spacing:.01em}
    .choose{display:flex;position:relative;flex:1;min-width:0}
    .choose svg{pointer-events:none;position:absolute;right:4px;top:7px;width:14px;color:#999}
    svg{display:block;width:16px;height:16px}
    .modes button{height:30px;padding:0 16px;color:#bfc0c4;font-size:13px}
    .modes button[aria-pressed=true]{background:#46474a;color:#fff;box-shadow:inset 0 1px #ffffff25,0 1px 3px #0005}
    .modes button[aria-pressed=true]:before{content:'';display:inline-block;background:var(--accent);width:5px;height:5px;border-radius:50%;vertical-align:2px;margin-right:7px}
    .display{position:relative;overflow:hidden;isolation:isolate;border-radius:var(--r);background:linear-gradient(112deg,#161719,#0f1012);box-shadow:inset 0 3px 9px #0007,0 1px #ffffff26,inset 0 0 0 1px #0008}
    canvas{position:absolute;inset:0;width:100%;height:100%}
    .cursor{position:absolute;top:34px;bottom:15px;left:0;width:1px;background:#ffeece;pointer-events:none}
    .info,.meter,.octaves,output,.key{font:11px/1 ui-monospace,"SFMono-Regular",Menlo,Consolas,monospace;font-variant-numeric:tabular-nums}
    .info{position:absolute;top:13px;left:15px;right:15px;color:#a8aaa9;gap:14px}
    .info b{font-weight:500;color:#f3f0e9}
    .info .light{width:6px;height:6px;border-radius:50%;margin-right:-6px;background:#68696a}
    .info .light.on{background:var(--accent);box-shadow:0 0 8px #ff7946}
    .info .status{flex:1;color:#e1e2de;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .rack{display:grid;align-items:center;grid-template-columns:repeat(7,1fr);margin:0 -10px}
    .control{display:flex;align-items:center;flex-direction:column;gap:6px;min-width:0;font-size:13px;color:#e7e6e3}
    .control + .control{border-left:1px solid #ffffff0c}
    .control output{color:#bbbcc0;white-space:nowrap;text-align:center;font-size:11px}
    .knob{position:relative;display:grid;place-items:center;width:70px;height:68px;border-radius:50%;touch-action:none}
    .knob svg{width:100%;height:100%;overflow:visible;position:absolute;inset:0}
    .disc{position:relative;width:70%;aspect-ratio:1;border-radius:50%;
      background:linear-gradient(155deg,#525456 0,#343638 45%,#27282b);
      border:1px solid #141516;box-shadow:inset 0 1.5px 1px #ffffff40,0 2px 2px #0e0e10,0 5px 6px #0007,0 0 0 2px #18191c}
    .pointer{position:absolute;inset:0;transform:rotate(var(--degrees))}
    .pointer:after{content:'';position:absolute;width:3px;height:30%;top:7%;left:calc(50% - 1.5px);background:#fff6ed;border-radius:3px}
    input[type=range]{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:ns-resize;touch-action:none}
    .control:focus-within output,.control:hover output{color:var(--accent)}
    .keyrow{gap:14px;min-width:0}
    .transpose{text-align:center;flex:0 0 71px;color:#c3c5c8;font-size:12px}
    .octaves{margin-top:8px;justify-content:space-between}
    .octaves button{font-size:18px}
    .keys{position:relative;display:flex;flex:1;height:100%;gap:2px;min-width:0;touch-action:none;background:#121315;
      border:3px solid #141517;border-radius:5px;overflow:hidden;box-shadow:0 1px #fff3}
    .key{position:relative;display:flex;align-items:flex-end;justify-content:center;flex:1;border-radius:0 0 3px 3px;touch-action:none;padding-bottom:9px;
      color:#777671;font-size:11px;background:linear-gradient(#cecec8,#f1efe6 16%,#eeede6 88%,#fffef9);box-shadow:inset 0 -4px 0 #b0aea6}
    .key:hover:enabled{color:#313132;background:linear-gradient(#d7d1c6,#fffdf5)}
    .key.black{position:absolute;top:0;transform:translateX(-50%);width:calc(61% / var(--whites));height:61%;z-index:1;box-shadow:0 2px 3px #0006,inset 0 -5px #111214,inset 0 -6px #ffffff30;
      border:1px solid #101114;background:linear-gradient(#1b1b1e,#313235 86%,#454549);color:#bdbec0;padding-bottom:11px;font-size:10px}
    .key.black:hover{background:#363639;color:white}
    .key.down,.key.down:hover,.key.black.down{color:#421600;background:linear-gradient(#e5652f,#ff9b64);box-shadow:inset 0 -3px #b9440e}
    .key:focus-visible{outline:2px solid #c55c20;outline-offset:-3px}
    .key:before{content:'';position:absolute;inset:0}
    @container (max-width:680px){
      .unit{height:auto;padding:14px;grid-template-rows:auto 141px auto 91px;gap:14px}
      header{flex-wrap:wrap;gap:10px}
      .badge{font-size:21px}.badge svg{width:23px}
      .modes{width:100%}.modes button{flex:1}
      .bank{max-width:270px}
      .rack{margin:0;grid-template-columns:repeat(8,1fr);row-gap:15px}
      .control{grid-column:span 2;gap:5px;font-size:12px}
      .control:nth-child(5){grid-column:2/4;border:0}
      .control .knob{width:60px;height:58px}
      .keyrow{gap:9px}.transpose{flex-basis:37px;font-size:0}
      .octaves{height:80px;flex-direction:column-reverse;margin:0;font-size:11px}.octaves button{width:30px}
      .keys{gap:1px}
      .info{left:10px;right:10px;gap:10px;font-size:10px}
    }
    @container (max-width:370px){
      .unit{padding:11px;gap:11px;grid-template-rows:auto 120px auto 85px}
      .bank select{font-size:12px;padding-left:1px}
      .bank button{width:24px}
      .badge{font-size:18px;gap:5px}
      .badge svg{width:18px}
      .control .knob{width:52px;height:50px}
      .control output{font-size:10px}
      .key,.key.black{font-size:0}
    }
  `
  const icon = path => `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`
  const mark = '<svg viewBox="0 0 30 30" aria-hidden="true"><path d="M1 1h8v8H1zm10 0h8v8h-8zm10 0h8v8h-8zM1 11h8v8H1zm10 0h8v8h-8zm0 10h8v8h-8z"/><path opacity=".34" d="M21 11h8v8h-8zM1 21h8v8H1z"/></svg>'
  const dial = (name, i) => `<label class="control"><span>${name}</span>
    <span class="knob"><svg viewBox="0 0 70 70" aria-hidden="true" fill="none">
    <path d="M13.08 56.92 A31 31 0 1 1 56.92 56.92" stroke="#121315" stroke-width="3.5" stroke-linecap="round"/>
    <path d="M13.08 56.92 A31 31 0 1 1 56.92 56.92" stroke="var(--accent)" pathLength="100" stroke-width="2.8" stroke-linecap="round" class="arc"/>
    </svg><span class="disc"><span class="pointer"></span></span>
    <input type="range" aria-label="${name}" data-id="${i}" min="0" max="1" step="0.001" value="${defaults[i]}">
    </span><output></output></label>`
  const html = `<style>${style}</style><div class="unit">
    <header><div class="badge">${mark}Texel</div>
      <div class="bank">
        <button type="button" data-step="-1" aria-label="Previous patch">${icon('M12.5 5 7.5 10l5 5')}</button>
        <div class="choose"><select aria-label="Patch">${bank.map((name, i) => `<option value="${i}">${name}</option>`).join('')}</select>
        ${icon('M6 8l4 4 4-4')}</div>
        <button type="button" data-step="1" aria-label="Next patch">${icon('M7.5 5l5 5-5 5')}</button>
      </div>
      <div class="modes" role="group" aria-label="Play mode">
        ${['Hit', 'Note', 'Texture'].map((m, i) => `<button type="button" data-mode="${i / 2}">${m}</button>`).join('')}
      </div>
    </header>
    <div class="display"><canvas aria-hidden="true"></canvas><i class="cursor" hidden></i>
      <div class="info"><span class="light"></span><span class="status"></span>
      <span>Root <b class="root"></b></span><span>Length <b class="time"></b></span></div>
    </div>
    <div class="rack">${names.map(dial).join('')}</div>
    <div class="keyrow"><div class="transpose">Octave<div class="octaves">
      <button type="button" data-octave="-1" aria-label="Lower octave">−</button>
      <button type="button" data-octave="1" aria-label="Higher octave">+</button>
    </div></div><div class="keys" role="group" aria-label="Play keys"></div></div>
  </div>`

  class Editor extends HTMLElement {
    constructor() {
      super()
      const shadow = this.attachShadow({mode: 'open'})
      shadow.innerHTML = html
      this.get = selector => shadow.querySelector(selector)
      this.all = selector => [...shadow.querySelectorAll(selector)]
      this.bank = this.get('select')
      this.values = defaults.slice()
      this.held = new Map()
      this.base = 60
      this.playing = -1
      this.duration = 1
      this.factory = 0
      this.compact = false
      this.resize = new ResizeObserver(() => {
        const small = this.clientWidth <= 680
        if (this.compact !== small) {
          this.stopKeys()
          this.compact = small
          this.base = Math.min(this.base, small ? 108 : 96)
          this.keyboard()
        }
        this.draw()
      })
      this.onBlur = () => this.stopKeys()
      this.onKey = e => {
        // Release the physical key even if modifiers changed its glyph.
        if (e.type === 'keyup') {
          if (this.held.has(e.code)) {
            this.up(e.code)
            e.preventDefault()
          }
          return
        }
        const target = e.composedPath()[0]
        if (e.ctrlKey || e.altKey || e.metaKey || e.repeat ||
          target.isContentEditable || target.matches?.('textarea,select') ||
          (target.matches?.('input') && !this.shadowRoot.contains(target))) return
        const i = shortcuts.indexOf(e.key.toUpperCase())
        if (i < 0 || e.key.length !== 1 || i + this.base > 127) return
        this.down(e.code, this.base + i)
        e.preventDefault()
      }
      this.bank.onchange = () => this.choose(Number(this.bank.value))
      for (const b of this.all('[data-step]')) b.onclick = () => {
        const step = Number(b.dataset.step)
        const i = this.factory < 0 && step < 0 ? 0 : this.factory
        this.choose((i + step + bank.length) % bank.length)
      }
      for (const b of this.all('[data-mode]')) b.onclick = () => this.set(7, Number(b.dataset.mode))
      for (const b of this.all('[data-octave]')) b.onclick = () => {
        this.stopKeys()
        this.base += Number(b.dataset.octave) * 12
        this.keyboard()
      }
      this.all('input').forEach((input, id) => {
        let drag
        input.onpointerdown = e => {
          if (drag || e.button !== 0) return
          e.preventDefault()
          input.focus({preventScroll: true})
          input.setPointerCapture(e.pointerId)
          drag = {x: e.clientX, y: e.clientY, start: this.values[id], id: e.pointerId}
          this.send(id, this.values[id], 0)
        }
        input.onpointermove = e => {
          if (drag?.id !== e.pointerId) return
          const delta = (drag.y - e.clientY + e.clientX - drag.x) / (e.shiftKey ? 1000 : 155)
          let value = clamp(drag.start + delta, 0, 1)
          if (id === 1 && !e.shiftKey) value = Math.round(48 * value) / 48
          this.set(id, value)
        }
        const finish = e => {
          if (drag?.id !== e.pointerId) return
          drag = null
          this.send(id, this.values[id], 2)
        }
        input.onlostpointercapture = input.onpointercancel = input.onpointerup = finish
        input.oninput = () => this.set(id, Number(input.value))
        input.ondblclick = () => this.set(id, defaults[id])
        input.onkeydown = e => {
          if (e.key === 'Home' || e.key === 'End') return
          const direction = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: 1, ArrowDown: -1}[e.key]
          if (!direction) return
          e.preventDefault()
          const step = id === 1 ? 1 / 48 : .01
          this.set(id, clamp(this.values[id] + direction * (e.shiftKey ? .001 : step), 0, 1))
        }
      })
      this.keyboard()
      this.paint()
    }

    connectedCallback() {
      this.resize.observe(this)
      window.addEventListener('blur', this.onBlur)
      window.addEventListener('keydown', this.onKey)
      window.addEventListener('keyup', this.onKey)
    }
    disconnectedCallback() {
      this.stopKeys()
      this.resize.disconnect()
      window.removeEventListener('blur', this.onBlur)
      window.removeEventListener('keydown', this.onKey)
      window.removeEventListener('keyup', this.onKey)
      cancelAnimationFrame(this.frame)
    }
    send(id, value, phase = 1) {
      const detail = [id, value, phase]
      const port = window.webkit?.messageHandlers?.texel
      if (port) port.postMessage(detail)
      else this.dispatchEvent(new CustomEvent('texel-change', {detail, bubbles: true}))
    }
    set(id, value) {
      this.values[id] = value
      this.paint()
      this.send(id, value)
    }
    choose(i) {
      if (i < 0) return
      this.stopKeys()
      this.send(8, i)
    }
    update({name, values, root, duration, factory, playing = -1, envelope}) {
      if (factory < 0) {
        if (!this.imported) {
          this.imported = new Option('', '-1')
          this.imported.disabled = true
          this.bank.add(this.imported)
        }
        this.imported.textContent = name
      } else {
        this.imported?.remove()
        this.imported = null
      }
      if (this.playing !== playing && playing >= 0) this.started = performance.now()
      this.playing = playing
      this.get('.root').textContent = midi(Math.round(root))
      this.duration = duration
      this.factory = factory
      this.bank.value = String(factory)
      this.values = values.slice()
      if (envelope) this.envelope = envelope
      this.paint()
    }

    paint() {
      this.all('input').forEach((input, i) => {
        const dial = input.parentElement, v = this.values[i]
        const unit = units(i, v)
        input.value = String(v)
        input.setAttribute('aria-valuetext', unit)
        dial.style.setProperty('--degrees', v * 270 - 135 + 'deg')
        dial.querySelector('.arc').setAttribute('stroke-dasharray', v * 100 + ' 100')
        dial.nextElementSibling.textContent = unit
      })
      this.all('[data-mode]').forEach(b => {
        b.setAttribute('aria-pressed', String(this.values[7] === Number(b.dataset.mode)))
      })
      this.lengthSeconds = this.duration * 2 ** (4 * this.values[4] - 2)
      this.get('.time').textContent = this.lengthSeconds.toFixed(2) + ' s'
      this.lights()
    }

    keyboard() {
      const n = this.compact ? 12 : 24
      for (const b of this.all('[data-octave]')) {
        b.disabled = b.dataset.octave === '-1' ? this.base === 0 : this.base + n + 12 > 127
      }
      const keys = this.get('.keys')
      keys.replaceChildren()
      const count = n === 12 ? 8 : 15
      keys.style.setProperty('--whites', count)
      let whites = 0
      for (let i = 0; i <= n; i++) {
        const key = this.base + i
        const b = document.createElement('button')
        b.type = 'button'
        b.dataset.key = key
        b.className = 'key'
        if (keyNames[i % 12].length > 1) {
          b.classList.add('black')
          b.style.left = whites / count * 100 + '%'
        } else whites++
        b.setAttribute('aria-label', 'Play ' + midi(key))
        b.textContent = shortcuts[i] ?? ''
        b.onpointerdown = e => {
          if (e.button !== 0) return
          e.preventDefault()
          b.setPointerCapture(e.pointerId)
          this.down(e.pointerId, key)
        }
        b.onpointermove = e => {
          if (!this.held.has(e.pointerId)) return
          const target = this.shadowRoot.elementFromPoint(e.clientX, e.clientY)?.closest('[data-key]')
          if (target) this.down(e.pointerId, Number(target.dataset.key))
        }
        b.onpointerup = b.onpointercancel = b.onlostpointercapture = e => this.up(e.pointerId)
        b.onkeydown = e => {
          if (e.key !== ' ' && e.key !== 'Enter') return
          e.preventDefault()
          if (!e.repeat) this.down('focus', key)
        }
        b.onblur = b.onkeyup = () => this.up('focus')
        b.onclick = e => {
          if (e.detail) return
          this.down('assist', key)
          clearTimeout(this.assist)
          this.assist = setTimeout(() => this.up('assist'), 480)
        }
        keys.append(b)
      }
    }
    down(id, key) {
      if (this.held.get(id) === key) return
      this.up(id)
      const previous = [...this.held.values()].includes(key)
      this.held.set(id, key)
      if (!previous) {
        this.started = performance.now()
        this.send(9, key)
        this.lights()
      }
    }
    up(id) {
      const key = this.held.get(id)
      if (!this.held.delete(id)) return
      if (![...this.held.values()].includes(key)) this.send(10, key)
      this.lights()
    }
    stopKeys() {
      for (const id of this.held.keys()) this.up(id)
    }
    lights() {
      const keys = new Set(this.held.values())
      if (this.playing >= 0) keys.add(this.playing)
      this.all('[data-key]').forEach(k => k.classList.toggle('down', keys.has(Number(k.dataset.key))))
      this.get('.light').classList.toggle('on', keys.size > 0)
      this.get('.status').textContent = keys.size ? [...keys].map(midi).slice(-4).join(' · ') : 'Ready'
      this.draw()
    }

    draw() {
      cancelAnimationFrame(this.frame)
      const canvas = this.get('canvas'), w = canvas.clientWidth, h = canvas.clientHeight
      if (!this.envelope || w < 35 || h < 52) return
      const scale = Math.min(2, window.devicePixelRatio || 1)
      if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
        canvas.width = Math.round(w * scale)
        canvas.height = Math.round(h * scale)
      }
      const ctx = canvas.getContext('2d')
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      ctx.clearRect(0, 0, w, h)
      const edge = w < 380 ? 11 : 16
      const left = edge, right = w - edge, bottom = h - 18, top = 34
      const width = right - left
      ctx.lineWidth = 1
      ctx.strokeStyle = '#ffffff0f'
      ctx.beginPath()
      for (let i = 0; i < 25; i++) {
        const x = Math.floor(left + i * width / 24) + .5
        ctx.moveTo(x, top)
        ctx.lineTo(x, bottom)
        ctx.moveTo(x, bottom + 3)
        ctx.lineTo(x, bottom + (i % 3 ? 6 : 10))
      }
      for (let i = 0; i < 5; i++) {
        const y = Math.floor(top + i * (bottom - top) / 4) + .5
        ctx.moveTo(left, y)
        ctx.lineTo(right, y)
      }
      ctx.stroke()
      // A stack of contours of the fitted RMS envelope. Source time on
      // the horizontal axis, fractional level along the depth of the stack.
      const shape = this.envelope
      const peak = Math.max(.00001, ...shape)
      const count = Math.min(550, Math.round(width)), levels = new Float32Array(count + 1)
      for (let i = 0; i <= count; ++i) {
        const x = Math.sqrt(i / count) * (shape.length - 1)
        const a = Math.min(shape.length - 2, Math.floor(x))
        levels[i] = Math.sqrt((shape[a] + (shape[a + 1] - shape[a]) * (x - a)) / peak)
      }
      const rows = this.compact ? 16 : 22
      const depth = (bottom - top) * .31
      const rise = (bottom - top) - depth
      const skew = width * .095 * this.values[5]
      for (let r = 0; r <= rows; ++r) {
        const t = r / rows
        ctx.beginPath()
        const x = left + skew * (1 - t)
        const y = bottom - (1 - t) * depth
        for (let j = 0; j <= count; ++j) {
          const k = j / count
          const amp = levels[j] * (.61 + .39 * Math.sin(t * Math.PI))
          const curve = Math.sin(t * 6.28 - 6.28 * k * (1 + this.values[3])) * .13 * this.values[3]
          ctx.lineTo(x + (width - skew) * k, y - (amp + curve * amp) * rise * .91)
        }
        ctx.strokeStyle = `hsl(${6 + 21 * (1 - t) + 11 * this.values[2]} 100% ${69 - t * 17}%)`
        ctx.globalAlpha = .93 - .41 * t
        ctx.stroke()
        ctx.lineTo(x + width - skew, y + 1)
        ctx.lineTo(x, y + 1)
        ctx.closePath()
        ctx.fillStyle = '#2d1712'
        ctx.globalAlpha = .33
        ctx.fill()
      }
      ctx.globalAlpha = 1
      // Move only the playhead during a held note. Redrawing the contours
      // on every display refresh competes with a host's other plug-ins.
      const cursor = this.get('.cursor')
      cursor.hidden = true
      if (this.playing < 0 && !this.held.size) return
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const [start, leg] = this.values[7] === .5 ? sustain(shape) : [.025, 1]
      const span = leg - start
      const tick = () => {
        const pos = (performance.now() - this.started) / (1000 * this.lengthSeconds)
        if (this.values[7] === 0 && pos > 1) {
          cursor.hidden = true
          return
        }
        const t = pos <= leg ? pos : !span ? start : start + Math.abs(span - ((pos - leg) % (2 * span)))
        cursor.hidden = false
        cursor.style.transform = 'translateX(' + (left + width * t) + 'px)'
        this.frame = requestAnimationFrame(tick)
      }
      tick()
    }
  }
  customElements.define('texel-editor', Editor)
})()
