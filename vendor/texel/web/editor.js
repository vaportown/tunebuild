// SPDX-License-Identifier: MIT
import {defaults as advanced,parameters} from '../src/patch.mjs'
import {plot} from '../src/plot.mjs'
import {strikeDetail,strikeStart} from '../src/strike.mjs'

// One control surface for WebKit in a plug-in and for an ordinary web page.
// No requests, file access, or evaluation of preset text.
(() => {
  if (customElements.get('texel-editor')) return
  const defaults = [.7, .5, .5, .5, .5, .5, .5, 0, ...parameters.slice(8).map(k=>advanced[k])]
  const labels = {autopan:'Auto pan',sensitivity:'Velocity',keyTime:'Key speed',keyPan:'Key pan'}
  const names = parameters.map(k => labels[k] ?? k[0].toUpperCase()+k.slice(1))
  const pages = ['Sound','Shape','Modulation','Space','Keys']
  const loop = parameters.indexOf('loop')
  const help = [
    'Adjust the voice level before effects. At zero, tails ring out.', 'Shift the pitch up or down two octaves.', 'Tilt the balance toward bass or treble.',
    'Vary the levels and tuning of the partials.', 'Stretch the source without changing pitch.',
    'Adjust the stereo field. Zero folds to mono.', 'Adjust the noise layer.', '',
    'Fade in each new key.', 'Set the time from peak to sustain.', 'Set the level after decay.',
    'Scale the release after you lift a key in Note or Texture mode.', 'Low-pass filter frequency.',
    'Emphasize frequencies near the cutoff.', 'Push the signal into saturation.',
    'Set the modulation frequency.', 'Set the depth of pitch modulation.',
    'Modulate the volume.', 'Move the sound left and right.', 'Sweep the low-pass cutoff.',
    'Slide between overlapping keys in Note mode.', 'Crossfade from the detailed layer to the compact neural model.',
    'Mix in short, modulated copies.', 'Set the interval between echoes.', 'Feed echoes back into the delay.',
    'Mix in alternating stereo echoes.', 'Set the reverb decay time.', 'Absorb high frequencies in the reverb.',
    'Mix in the room sound.',
    'Set the velocity exponent. Zero gives full level. One responds linearly. Hold Shift to play softly.',
    'Reduce treble on softer keystrokes.',
    'Shorten higher notes and lengthen lower notes. At full strength an octave doubles the speed.',
    'Move low keys left and high keys right.',
    'Repeat held notes. Switch off to let them decay to the end of the sound.',
    'Make the first part of the release drop faster.',
    'Vary the tuning slightly with each new strike.',
  ]
  const keyNames = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
  const shortcuts = 'AWSEDFTGYHUJKOLP;'
  const midi = n => keyNames[n % 12] + (Math.floor(n / 12) - 1)
  const clamp = (x, min, max) => Math.max(min, Math.min(max, x))
  const signed = n => (n > 0 ? '+' : '') + Number(n.toFixed(1))
  const duration = s => s < 1 ? Math.round(s*1000)+' ms' : Number(s.toFixed(2))+' s'
  function units(i, v, mode) {
    if (i === 0) return v === 0 ? 'Mute' : signed(20 * Math.log10(v <= .7 ? v / .7 : 1 + (v - .7) / .3)) + ' dB'
    if (i === 1) return signed((v - .5) * 48) + ' st'
    if (i === 2) return signed((v - .5) * 24) + ' dB'
    if (i === 4) return Number((2 ** (v * 4 - 2)).toFixed(2)) + '×'
    if (i < 8) return Math.round(200 * v) + '%'
    if (i === 8 || i === 9) return duration(12*v**3+(i===9 ? .004 : 0))
    if (i === 11) return mode === 0 ? 'Hit' : duration((mode === 1 ? .096 : .24)*2**(12*v-6))
    if (i === 12) {
      const hz = 20*2**(10*v)
      return hz < 1000 ? Math.round(hz)+' Hz' : Number((hz/1000).toFixed(2))+' kHz'
    }
    if (i === 14) return Number((20*Math.log10(8)*v).toFixed(1))+' dB'
    if (i === 15) return Number((.025*2**(10*v)).toFixed(3))+' Hz'
    if (i === 16) return Number((200*v*v).toFixed(1))+' ct'
    if (i === 19) return Number((6*v).toFixed(2))+' oct'
    if (i === 20) return duration(2*v*v)
    if (i === 23) return Math.round(15*2**(6*v))+' ms'
    if (i === 26) return duration(.4*2**(5*v))
    if (i === 29) return v === 0 ? 'Flat' : v === .5 ? 'Linear' : Number((4*v*v).toFixed(2))+'×'
    if (i === loop) return mode === 0 ? 'Hit' : v ? 'On' : 'Off'
    if (i === 35) return '±'+Number((25*v).toFixed(2))+' ct'
    return Math.round(100*v)+'%'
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
      display:grid;grid-template-rows:36px minmax(0,1fr) 31px 108px 91px;gap:12px;border:1px solid #434449;box-shadow:inset 0 1px #ffffff12,inset 0 -2px #141517}
    [hidden]{display:none!important}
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
    .info .layers{color:#d9d3cb}
    .pages{display:flex;align-items:stretch;gap:22px;border-bottom:1px solid #ffffff20}
    .pages [role=tablist]{display:flex;gap:22px}
    .pages button{height:31px;font-size:13px;color:#c4c4c7;padding:0 6px;border-radius:3px 3px 0 0;border-bottom:2px solid transparent}
    .pages button[aria-selected=true]{color:var(--accent);border-bottom-color:var(--accent)}
    .pages .group{margin-left:auto;align-self:center;font-size:12px;color:#babbbd}
    .rack{display:grid;align-items:center;grid-template-columns:repeat(7,1fr);margin:0 -10px}
    .strike{display:grid;align-items:center;grid-template-columns:1.3fr 1fr auto;gap:26px;padding:0 8px}
    .strike label{display:block;font-size:13px}
    .strike output{float:right;color:var(--accent)}
    .strike input{display:block;width:100%;height:28px;accent-color:var(--accent)}
    .strike button{padding:6px 9px;background:#161719;color:#e8e6de;font-size:12px}
    .strike .tips{display:flex;justify-content:space-between;color:var(--sub);font-size:12px}
    .tips button{padding:5px 7px;background:#1b1c1e}
    .tips button[aria-pressed=true]{background:var(--accent);color:#181718}
    .control{display:flex;align-items:center;flex-direction:column;gap:6px;min-width:0;font-size:13px;color:#e7e6e3}
    .control + .control{border-left:1px solid #ffffff0c}
    .control output{color:#bbbcc0;white-space:nowrap;text-align:center;font-size:11px}
    .control:has(input:disabled){opacity:.45}
    input[type=range]:disabled{cursor:default}
    .knob{position:relative;display:grid;place-items:center;width:70px;height:68px;border-radius:50%;touch-action:none}
    .knob svg{width:100%;height:100%;overflow:visible;position:absolute;inset:0}
    .disc{position:relative;width:70%;aspect-ratio:1;border-radius:50%;
      background:linear-gradient(155deg,#525456 0,#343638 45%,#27282b);
      border:1px solid #141516;box-shadow:inset 0 1.5px 1px #ffffff40,0 2px 2px #0e0e10,0 5px 6px #0007,0 0 0 2px #18191c}
    .pointer{position:absolute;inset:0;transform:rotate(var(--degrees))}
    .pointer:after{content:'';position:absolute;width:3px;height:30%;top:7%;left:calc(50% - 1.5px);background:#fff6ed;border-radius:3px}
    .knob input[type=range]{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:ns-resize;touch-action:none}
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
    .key[data-root]:after{content:'';position:absolute;width:5px;height:5px;bottom:26px;background:#c54a12;border-radius:50%}
    .key.black[data-root]:after{background:#ff955e}
    .key.down[data-root]:after{background:#501b07}
    @container (max-width:680px){
      .unit{height:auto;padding:14px;grid-template-rows:auto 141px 34px auto 91px;gap:13px}
      .pages [role=tablist]{flex:1;justify-content:space-between;gap:4px}
      .pages button{font-size:12px;height:34px;padding:0 5px}
      .pages .group{display:none}
      header{flex-wrap:wrap;gap:10px}
      .badge{font-size:21px}.badge svg{width:23px}
      .modes{width:100%}.modes button{flex:1}
      .bank{max-width:270px}
      .strike{grid-template-columns:1fr auto;gap:14px;padding:0}
      .strike>div:first-child{grid-column:1 / -1}
      .rack{margin:0;grid-template-columns:repeat(8,1fr);row-gap:15px}
      .control{grid-column:span 2;gap:5px;font-size:12px}
      .control:nth-child(5){grid-column:2/4;border:0}
      .control .knob{width:60px;height:58px}
      .keyrow{gap:9px}.transpose{flex-basis:37px;font-size:0}
      .octaves{height:80px;flex-direction:column-reverse;margin:0;font-size:11px}.octaves button{width:30px}
      .keys{gap:1px}
      .info{left:10px;right:10px;gap:10px;font-size:10px}
    }
    @container (max-width:505px){.info .layers{display:none}}
    @container (max-width:415px){.pages button{padding:0 2px;font-size:11px}.pages [role=tablist]{gap:1px}}
    @container (max-width:370px){
      .unit{padding:11px;gap:11px;grid-template-rows:auto 120px 34px auto 85px}
      .pages button{padding:0 2px;font-size:11px}
      .bank select{font-size:12px;padding-left:1px}
      .bank button{width:24px}
      .badge{font-size:18px;gap:5px}
      .badge svg{width:18px}
      .control .knob{width:52px;height:50px}
      .control output{font-size:10px}
      .control{font-size:11px}
      .key,.key.black{font-size:0}
    }
  `
  const icon = path => `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`
  const mark = '<svg viewBox="0 0 30 30" aria-hidden="true"><path d="M1 1h8v8H1zm10 0h8v8h-8zm10 0h8v8h-8zM1 11h8v8H1zm10 0h8v8h-8zm0 10h8v8h-8z"/><path opacity=".34" d="M21 11h8v8h-8zM1 21h8v8H1z"/></svg>'
  const dial = i => `<label class="control" title="${help[i]}"><span>${names[i]}</span>
    <span class="knob"><svg viewBox="0 0 70 70" aria-hidden="true" fill="none">
    <path d="M13.08 56.92 A31 31 0 1 1 56.92 56.92" stroke="#121315" stroke-width="3.5" stroke-linecap="round"/>
    <path d="M13.08 56.92 A31 31 0 1 1 56.92 56.92" stroke="var(--accent)" pathLength="100" stroke-width="2.8" stroke-linecap="round" class="arc"/>
    </svg><span class="disc"><span class="pointer"></span></span>
    <input type="range" aria-label="${names[i]}" aria-description="${help[i]}" data-id="${i}" min="0" max="1" step="${i === loop ? 1 : .001}" value="${defaults[i]}">
    </span><output></output></label>`
  const html = `<style>${style}</style><div class="unit">
    <header><div class="badge">${mark}Texel</div>
      <div class="bank">
        <button type="button" data-step="-1" aria-label="Previous patch">${icon('M12.5 5 7.5 10l5 5')}</button>
        <div class="choose"><select aria-label="Patch"></select>
        ${icon('M6 8l4 4 4-4')}</div>
        <button type="button" data-step="1" aria-label="Next patch">${icon('M7.5 5l5 5-5 5')}</button>
      </div>
      <div class="modes" role="group" aria-label="Play mode">
        ${['Hit', 'Note', 'Texture'].map((m, i) => `<button type="button" data-mode="${i / 2}">${m}</button>`).join('')}
      </div>
    </header>
    <div class="display"><canvas aria-hidden="true"></canvas><i class="cursor" hidden></i>
      <div class="info"><span class="light"></span><span class="status"></span>
      <span class="layers"></span><span>Root <b class="root"></b></span><span>Length <b class="time"></b></span></div>
    </div>
    <div class="pages">
      <div role="tablist" aria-label="Controls">${pages.concat('Strike').map((name,i) =>
        `<button role="tab" type="button" id="page-${i}" aria-controls="rack-${i}" data-page="${i}">${name}</button>`).join('')}</div>
      <span class="group"></span>
    </div>
    ${pages.map((_,i) => `<div class="rack" role="tabpanel" id="rack-${i}" aria-labelledby="page-${i}" ${i?'hidden':''}>
      ${Array.from({length:7},(_,j)=>dial((i ? 1+7*i : 0)+j)).join('')}</div>`).join('')}
    <div class="strike" role="tabpanel" id="rack-5" aria-labelledby="page-5" hidden>
      <div><label for="hardness">Contact hardness <output></output></label>
        <input type="range" id="hardness" aria-label="Contact hardness" min="0" max="100" value="50">
        <div class="tips">
          <button type="button" data-hardness="0">Soft mallet</button>
          <button type="button" data-hardness="50">Captured</button>
          <button type="button" data-hardness="100">Hard stick</button>
        </div>
      </div>
      <div><label for="loss">Body damping <output></output></label>
        <input type="range" id="loss" aria-label="Body damping" min="0" max="100" value="0">
        <div class="tips"><span>Ring out</span><span>Damped</span></div>
      </div>
      <button type="button" class="restore">Reset strike</button>
    </div>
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
      this.catalog = []
      this.values = defaults.slice()
      this.held = new Map()
      this.drags = new Map()
      this.tabs = this.all('[data-page]')
      this.tabs.forEach((tab, i) => {
        tab.onclick = () => this.page(i)
        tab.onkeydown = e => {
          const n = this.tabs.length - Number(this.tabs.at(-1).hidden)
          const index = {ArrowLeft:(i+n-1)%n, ArrowRight:(i+1)%n, Home:0, End:n-1}[e.key]
          if (!Number.isInteger(index)) return
          e.preventDefault()
          this.page(index)
          this.tabs[index].focus()
        }
      })
      this.tabs.at(-1).hidden = true
      this.page(0)
      this.hardness = this.get('#hardness')
      this.loss = this.get('#loss')
      for (const input of [this.hardness,this.loss]) {
        input.oninput = () => this.strikeLabels()
        input.onchange = () => this.strike()
      }
      for (const b of this.all('[data-hardness]')) b.onclick = () => {
        this.hardness.value = b.dataset.hardness
        this.strike()
      }
      this.get('.restore').onclick = () => {
        this.hardness.value = '50'
        this.loss.value = '0'
        this.strike()
      }
      this.root = 60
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
          if (small && this.root > this.base + 12 && this.root <= this.base + 24) this.base += 12
          this.base = Math.min(this.base, this.highest())
          this.keyboard()
        }
        this.draw()
      })
      this.onBlur = () => {
        this.stopKeys()
        this.finishDrags()
      }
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
        this.down(e.code, this.base + i, e.shiftKey ? .4 : 1)
        e.preventDefault()
      }
      this.bank.onchange = () => this.choose(Number(this.bank.value))
      for (const b of this.all('[data-step]')) b.onclick = () => {
        const step = Number(b.dataset.step)
        const i = this.factory < 0 && step < 0 ? 0 : this.factory
        const n = this.catalog.length
        if (n) this.choose((i + step + n) % n)
      }
      for (const b of this.all('[data-mode]')) b.onclick = () => this.set(7, Number(b.dataset.mode))
      for (const b of this.all('[data-octave]')) b.onclick = () => {
        this.stopKeys()
        this.base += Number(b.dataset.octave) * 12
        this.keyboard()
      }
      this.all('.knob input').forEach(input => {
        const id = Number(input.dataset.id)
        let drag
        input.onpointerdown = e => {
          if (drag || input.disabled || e.button !== 0) return
          e.preventDefault()
          input.focus({preventScroll: true})
          input.setPointerCapture(e.pointerId)
          drag = {x: e.clientX, y: e.clientY, start: this.values[id], id: e.pointerId}
          this.drags.set(id, finish)
          this.parameter(id, this.values[id], 0)
          if (id === loop) this.set(id, this.dials?.turn(id, drag.start, 0, false) ?? 1-drag.start)
          else this.dials?.draw(input, id, drag.start, true)
        }
        input.onpointermove = e => {
          if (drag?.id !== e.pointerId || id === loop) return
          const delta = drag.y - e.clientY + e.clientX - drag.x
          if (this.dials) return this.set(id, this.dials.turn(id, drag.start, delta, e.shiftKey))
          let value = clamp(drag.start + delta / (e.shiftKey ? 1000 : 155), 0, 1)
          if (id === 1 && !e.shiftKey) value = Math.round(48 * value) / 48
          this.set(id, value)
        }
        const finish = e => {
          if (!drag || (e && drag.id !== e.pointerId)) return
          this.drags.delete(id)
          const pointer = drag.id
          drag = null
          if (input.hasPointerCapture(pointer)) input.releasePointerCapture(pointer)
          this.parameter(id, this.values[id], 2)
          this.dials?.draw(input, id, this.values[id], false)
        }
        input.onlostpointercapture = input.onpointercancel = input.onpointerup = finish
        input.oninput = () => this.set(id, Number(input.value))
        input.ondblclick = () => { if (id !== loop) this.set(id, defaults[id]) }
        input.onkeydown = e => {
          if (e.key === 'Home' || e.key === 'End') return
          const direction = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: 1, ArrowDown: -1}[e.key]
          if (!direction) return
          e.preventDefault()
          if (id === loop) return this.set(id, Number(direction > 0))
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
      this.onBlur()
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
    strikeLabels() {
      for (const input of [this.hardness,this.loss])
        input.previousElementSibling.querySelector('output').textContent = input.value+'%'
      for (const b of this.all('[data-hardness]'))
        b.setAttribute('aria-pressed',String(b.dataset.hardness === this.hardness.value))
      this.get('.restore').disabled = this.hardness.value === '50' && this.loss.value === '0'
    }
    strike() {
      if (this.tabs.at(-1).hidden) return
      this.strikeLabels()
      this.stopKeys()
      const hardness = Number(this.hardness.value)/100, damping = Number(this.loss.value)/100
      const detail = [11,hardness,1,damping,this.source]
      const port = window.webkit?.messageHandlers?.texel
      if (port) {
        // The WebKit panel can run the same transform as connectEditor.
        // Send bounded TXL2 curves to the native controller on commit only.
        detail.push(strikeDetail(this.captured,this.duration,{hardness,damping}))
        port.postMessage(detail)
      } else this.dispatchEvent(new CustomEvent('texel-change',{detail,bubbles:true}))
    }
    // The host protocol reserves 8 through 11 for program, keys and strike.
    parameter(id, value, phase) {
      this.send(id < 8 ? id : id + 8, value, phase)
    }
    finishDrags() {
      for (const finish of this.drags.values()) finish()
    }
    page(index) {
      if (this.tabs[index].hidden) return
      this.finishDrags()
      this.tabs.forEach((tab, i) => {
        tab.tabIndex = index === i ? 0 : -1
        tab.setAttribute('aria-selected', String(index === i))
        this.get('#rack-' + i).hidden = index !== i
      })
      if (this.dials) this.paint()
    }
    set(id, value) {
      this.values[id] = value
      this.paint()
      this.parameter(id, value)
    }
    choose(i) {
      if (i < 0) return
      this.onBlur()
      this.send(8, i)
    }
    update({name, values, root, duration, factory, playing = -1, envelope, catalog, detail, programKind = 0,
            source, captured, hardness, damping}) {
      if (source !== undefined && (source !== this.source || this.currentHardness !== hardness ||
          this.currentDamping !== damping)) {
        if (source !== this.source) {
          this.source = source
          this.captured = captured || detail
          this.supportsStrike = strikeStart(this.captured,duration) !== undefined
        }
        this.currentHardness = hardness
        this.currentDamping = damping
        this.hardness.value = String(hardness*100)
        this.loss.value = String(damping*100)
        this.strikeLabels()
      }
      if (catalog && this.catalog !== catalog) {
        this.catalog = catalog
        this.bank.replaceChildren()
        this.imported = null
        let group
        catalog.forEach((program, i) => {
          if (group?.label !== program.group) {
            group = document.createElement('optgroup')
            group.label = program.group
            this.bank.append(group)
          }
          group.append(new Option(program.name, String(i)))
        })
      }
      if (detail !== undefined && (this.detail !== detail || this.programKind !== programKind)) {
        this.programKind = programKind
        this.detail = detail
        this.map = detail ? plot(detail) : null
        const count = (n,label) => n+' '+label+(n === 1 ? '' : 's')
        this.get('.layers').textContent = this.map ? [
          this.map.tones && count(this.map.tones, 'tone'), this.map.bands && count(this.map.bands, 'band'),
        ].filter(Boolean).join(' · ') : ['Neural','Keys','Kit','Coupled bodies','Phase','Grain cloud'][programKind]
        const movement = programKind >= 3
        this.get('input[data-id="21"]').disabled = !this.map && !movement
        const notes = movement ? {
          2: 'Adjust material, frequency ratio, or grain length.',
          3: 'Adjust the rate of the recorded path.',
          4: 'Stretch the path without changing pitch.',
          6: 'Adjust coupling, feedback, or scatter.',
          21: 'Blend toward the source sound.',
          30: 'Lower Color on softer keystrokes.',
          33: 'Follow the path back and forth. Switch off to hold its last position.',
        } : programKind ? {
          3: 'Lower for tremolo, or raise for vibrato.',
          4: 'Change length and pitch together, like tape speed.',
          6: 'Adjust the brightness of each layer.',
          31: 'Change speed and pitch together by key.',
        } : {}
        for (const i of [2,3,4,6,21,30,31,33]) {
          const input = this.get('input[data-id="'+i+'"]')
          const label = input.closest('label')
          const name = i===21 && movement ? 'Source' : names[i]
          label.firstElementChild.textContent = name
          input.setAttribute('aria-label', name)
          label.title = notes[i] ?? help[i]
          input.setAttribute('aria-description', label.title)
        }
      }
      this.get('.group').textContent = this.catalog[factory]?.group ?? 'Custom'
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
      this.pitch = root
      if (this.root !== Math.round(root) || this.factory !== factory || this.patchName !== name) {
        this.patchName = name
        this.root = Math.round(root)
        this.base = Math.min(this.highest(), 12 * Math.floor(this.root / 12))
        this.keyboard()
      }
      this.get('.root').textContent = midi(this.root)
      this.duration = duration
      this.factory = factory
      this.bank.value = String(factory)
      // A host recall ends the old gesture. Ordinary automation can move
      // every dial except the one being dragged until the host refreshes it.
      if (this.dials && envelope) this.finishDrags()
      this.values = defaults.map((v,i) => this.dials && this.drags.has(i) ? this.values[i] : values[i] ?? v)
      if (envelope) this.envelope = envelope
      this.paint()
    }

    paint() {
      this.all('.knob input').forEach(input => {
        const i = Number(input.dataset.id)
        const dial = input.parentElement, v = this.values[i]
        let unit = units(i, v, this.values[7])
        if (this.programKind && i === 11 && this.values[7] !== 0) {
          unit = this.programKind < 3 ? duration(.085*2**(8*v-4)) :
            duration((this.programKind === 4 ? .82 : 1.6)*2**(4*v-2))
        }
        if (this.programKind >= 3 && i === 2) unit = signed((v-.5)*100)+'%'
        if (this.programKind >= 3 && i === 3) unit = Number((2 ** (2*v-1)).toFixed(2))+'×'
        if (i === 11 || i === loop || i === 34) input.disabled = this.values[7] === 0
        if (i === 20) input.disabled = this.values[7] !== .5
        if (i === 31) input.disabled = this.values[7] === 1
        input.value = String(v)
        input.setAttribute('aria-valuetext', unit)
        if (this.dials) {
          if (input.disabled) this.drags.get(i)?.()
          this.dials.draw(input, i, v, this.drags.has(i))
        } else {
          dial.style.setProperty('--degrees', v * 270 - 135 + 'deg')
          dial.querySelector('.arc').setAttribute('stroke-dasharray', v * 100 + ' 100')
        }
        dial.nextElementSibling.textContent = unit
      })
      this.all('[data-mode]').forEach(b => {
        b.setAttribute('aria-pressed', String(this.values[7] === Number(b.dataset.mode)))
      })
      const strike = this.tabs.at(-1)
      strike.hidden = !this.supportsStrike || this.values[7] !== 0
      if (strike.hidden && strike.tabIndex === 0) this.page(0)
      this.lengthSeconds = this.duration * 2 ** (4 * this.values[4] - 2)
      this.get('.time').textContent = this.lengthSeconds.toFixed(2) + ' s'
      this.lights()
    }

    highest() {
      return this.compact ? 120 : 108
    }
    keyboard() {
      const n = Math.min(this.compact ? 12 : 24,127-this.base)
      for (const b of this.all('[data-octave]')) {
        b.disabled = b.dataset.octave === '-1' ? this.base === 0 : this.base === this.highest()
      }
      const keys = this.get('.keys')
      keys.replaceChildren()
      const count = Math.floor(n/12)*7 + [1,1,2,2,3,4,4,5,5,6,6,7][n%12]
      keys.style.setProperty('--whites', count)
      let whites = 0
      for (let i = 0; i <= n; i++) {
        const key = this.base + i
        const b = document.createElement('button')
        b.type = 'button'
        b.dataset.key = key
        b.toggleAttribute('data-root', key === this.root)
        b.className = 'key'
        if (keyNames[i % 12].length > 1) {
          b.classList.add('black')
          b.style.left = whites / count * 100 + '%'
        } else whites++
        b.setAttribute('aria-label', 'Play ' + midi(key))
        b.title = 'Press nearer the front edge for a stronger strike. Hold Shift to play softly.'
        b.textContent = shortcuts[i] ?? ''
        const velocity = (e, target) => {
          const rect = target.getBoundingClientRect()
          return e.shiftKey ? .4 : .25+.75*clamp((e.clientY-rect.top)/rect.height,0,1)
        }
        b.onpointerdown = e => {
          if (e.button !== 0) return
          e.preventDefault()
          b.setPointerCapture(e.pointerId)
          this.down(e.pointerId, key, velocity(e,b))
        }
        b.onpointermove = e => {
          if (!this.held.has(e.pointerId)) return
          const target = this.shadowRoot.elementFromPoint(e.clientX, e.clientY)?.closest('[data-key]')
          if (target) this.down(e.pointerId, Number(target.dataset.key), velocity(e,target))
        }
        b.onpointerup = b.onpointercancel = b.onlostpointercapture = e => this.up(e.pointerId)
        b.onkeydown = e => {
          if (e.key !== ' ' && e.key !== 'Enter') return
          e.preventDefault()
          if (!e.repeat) this.down('focus', key, e.shiftKey ? .4 : 1)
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
    down(id, key, velocity = 1) {
      if (this.held.get(id) === key) return
      this.up(id)
      const previous = [...this.held.values()].includes(key)
      this.held.set(id, key)
      if (!previous) {
        this.started = performance.now()
        this.send(9, key, velocity)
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
      clearTimeout(this.assist)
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
      const edge = w < 380 ? 11 : 16
      const left = edge, right = w - edge, bottom = h - 18, top = 34
      const width = right - left
      const key = [w,h,scale,this.map ?? this.envelope,...this.values.slice(2,7)]
      if (!this.drawing || key.some((v,i) => v !== this.drawing[i])) {
        this.drawing = key
        const ctx = canvas.getContext('2d')
        ctx.setTransform(scale, 0, 0, scale, 0, 0)
        ctx.clearRect(0, 0, w, h)
        this.contours(ctx, left, width, top, bottom)
      }
      this.playhead(left,width)
    }

    contours(ctx, left, width, top, bottom) {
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
        ctx.lineTo(left+width, y)
      }
      ctx.stroke()
      if (this.map) return this.spectrum(ctx, left, width, top, bottom)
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
    }

    spectrum(ctx, left, width, top, bottom) {
      const {pitched,diffuse,peak} = this.map
      const rows = pitched.length-1, count = pitched[0].length-1
      const skew = width*.09*this.values[5], depth = (bottom-top)*.52
      const noise = (2*this.values[6])**2, tilt = this.values[2]-.5
      const levels = new Float32Array(count+1)
      for (let i = rows; i >= 0; --i) {
        const t = i/rows
        const gain = 2**((2*t-1)*tilt*3)/peak
        const x = left+skew*t, y = bottom-depth*t
        const power = (r,j) => pitched[r][j]+noise*diffuse[r][j]
        for (let j = 0; j <= count; ++j) {
          const v = power(i,j)+.18*((i ? power(i-1,j) : 0)+(i<rows ? power(i+1,j) : 0))
          levels[j] = Math.min(1,(v*gain)**.28)
        }
        ctx.beginPath()
        for (let j = 0; j <= count; ++j) {
          const a = levels[j]
          const amp = .72*a + .14*((levels[j-1] ?? a)+(levels[j+1] ?? a))
          ctx.lineTo(x+(width-skew)*j/count, y-amp*(bottom-top-depth))
        }
        ctx.strokeStyle = `hsl(${12+24*t+6*tilt} 100% ${55+16*t}%)`
        ctx.globalAlpha = .79+.2*t
        ctx.stroke()
        ctx.lineTo(x+width-skew, y+.5)
        ctx.lineTo(x, y+.5)
        ctx.closePath()
        ctx.fillStyle = '#291812'
        ctx.globalAlpha = .55
        ctx.fill()
      }
      ctx.globalAlpha = 1
    }

    playhead(left, width) {
      // Move only the playhead during a held note. Redrawing the contours
      // on every display refresh competes with a host's other plug-ins.
      const cursor = this.get('.cursor')
      cursor.hidden = true
      if (this.playing < 0 && !this.held.size) return
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const once = this.values[7] === 0 || !this.values[loop]
      const [start, leg] = !once && this.values[7] === .5 ? (this.map?.sustain ?? sustain(this.envelope)) : [.025, 1]
      const key = [...this.held.values()].at(-1) ?? this.playing
      const track = this.values[7] === 1 ? 0 : this.values[31]*(key-this.pitch)/12
      const seconds = this.duration * 2**clamp(4*this.values[4]-2-track,-2,2)
      const span = leg - start
      const tick = () => {
        const pos = (performance.now() - this.started) / (1000 * seconds)
        if (once && pos > 1) {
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
