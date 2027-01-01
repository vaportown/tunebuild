// SPDX-License-Identifier: MIT
// Drag to select an excerpt. The paired time fields in the host provide
// keyboard editing and fine adjustments below one screen pixel.
const clamp = (x, low, high) => Math.max(low, Math.min(high, x))

class Waveform extends HTMLElement {
  constructor() {
    super()
    this.canvas = document.createElement('canvas')
    this.cursor = document.createElement('i')
    this.cursor.hidden = true
    this.cursor.style.cssText = 'position:absolute;top:0;bottom:0;width:1px;background:white;pointer-events:none'
    const style = document.createElement('style')
    style.textContent = ':host{position:relative}'
    this.attachShadow({mode:'open'}).append(style,this.canvas,this.cursor)
    this.canvas.style.cssText = 'display:block;width:100%;height:100%;cursor:crosshair;touch-action:none'
    this.resize = new ResizeObserver(() => this.draw())
    this.canvas.onpointerdown = e => {
      if (e.button !== 0 || this.drag || !this.duration) return
      const rect = this.canvas.getBoundingClientRect()
      const time = this.time(e,rect), end = this.start + this.length
      const a = Math.abs(time-this.start), b = Math.abs(time-end)
      const edge = Math.min(a,b)*rect.width <= 10*this.duration
      this.canvas.setPointerCapture(e.pointerId)
      this.drag = {id:e.pointerId, rect, anchor:edge ? (a < b ? end : this.start) : time,
        side:edge ? (a < b ? -1 : 1) : 0, start:this.start, length:this.length, x:e.clientX}
    }
    this.canvas.onpointermove = e => {
      const d = this.drag
      if (d?.id !== e.pointerId) return
      if (!d.moved && Math.abs(d.x-e.clientX) < 2) return
      d.moved = true
      const time = this.time(e,d.rect)
      const min = Math.min(.04,this.duration)
      const side = d.side || (time < d.anchor ? -1 : 1)
      const length = clamp((time-d.anchor)*side,min,this.limit)
      const start = side < 0 ? Math.max(0,d.anchor-length) : Math.min(this.duration-min,d.anchor)
      const end = side > 0 ? Math.min(this.duration,d.anchor+length) : Math.max(min,d.anchor)
      this.change(start, end-start)
    }
    this.canvas.onpointerup = e => {
      const d = this.drag
      if (d?.id !== e.pointerId) return
      this.drag = null
      if (!d.moved && !d.side) this.change(Math.min(d.anchor,this.duration-.04),this.length)
    }
    this.canvas.onpointercancel = this.canvas.onlostpointercapture = e => {
      const d = this.drag
      if (d?.id !== e.pointerId) return
      this.drag = null
      if (d.moved) this.change(d.start,d.length)
    }
    this.canvas.ondblclick = () => this.change(0,this.limit)
  }
  connectedCallback() { this.resize.observe(this) }
  disconnectedCallback() {
    this.resize.disconnect()
    this.drag = null
  }
  time(e,rect) { return clamp((e.clientX-rect.left)/rect.width,0,1)*this.duration }
  change(start,length) {
    this.dispatchEvent(new CustomEvent('texel-select',{detail:{start,length}}))
  }
  select(start,length,limit) {
    this.start = start
    this.length = length
    this.limit = limit
    this.draw()
  }
  position(t) {
    this.cursor.hidden = t === null || !this.duration
    if (!this.cursor.hidden) this.cursor.style.left = 100*(this.start+this.length*t)/this.duration+'%'
  }
  clear() {
    this.drag = null
    this.bins = null
    this.position(null)
    this.duration = 0
    this.draw()
  }
  // Scan every sample, including very short high-frequency contacts and
  // inverted stereo. Yield between groups of frames for large recordings.
  async load({frames,count,sample,sampleRate}) {
    this.clear()
    this.duration = frames/sampleRate
    this.start = 0
    this.limit = this.length = Math.min(30,this.duration)
    const n = Math.min(2048,frames)
    const bins = this.bins = Array.from({length:count},()=>new Float32Array(n))
    this.peak = 1e-8
    let first = 0, next = 524288
    for (let i = 0; i < n; ++i) {
      const end = Math.floor((i+1)*frames/n)
      for (let ch = 0; ch < count; ++ch) {
        let a = 0
        for (let j = first; j < end; ++j) a = Math.max(a,Math.abs(sample(j,ch)))
        bins[ch][i] = a
        this.peak = Math.max(this.peak,a)
      }
      first = end
      if (end >= next && end < frames) {
        next = end+524288
        await new Promise(resolve=>setTimeout(resolve,0))
        if (this.bins !== bins) return
      }
    }
    this.draw()
  }
  draw() {
    const canvas = this.canvas
    const scale = Math.min(2,devicePixelRatio||1)
    const width = Math.round(canvas.clientWidth*scale), height = Math.round(canvas.clientHeight*scale)
    if (!width || !height) return
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    const ctx = canvas.getContext('2d')
    ctx.clearRect(0,0,width,height)
    if (!this.bins) return
    const a = Math.round(this.start/this.duration*width)
    const b = Math.max(a+1,Math.round((this.start+this.length)/this.duration*width))
    const color = getComputedStyle(this).getPropertyValue('--accent').trim() || '#ff864b'
    ctx.fillStyle = color
    ctx.globalAlpha = .12
    ctx.fillRect(a,0,b-a,height)
    ctx.globalAlpha = 1
    const lane = height/this.bins.length
    this.bins.forEach((data,ch) => {
      const y = lane*(ch+.5)
      for (let x = 0; x < width; ++x) {
        const start = Math.floor(x*data.length/width), end = Math.floor((x+1)*data.length/width)
        let peak = data[start]
        for (let j = start+1; j < end; ++j) peak = Math.max(peak,data[j])
        ctx.fillStyle = x >= a && x < b ? color : '#81848d'
        const h = Math.max(.5,.42*lane*Math.sqrt(peak/this.peak))
        ctx.fillRect(x,Math.floor(y-h),1,Math.ceil(2*h))
      }
    })
    ctx.fillStyle = color
    ctx.fillRect(a,0,2*scale,height)
    ctx.fillRect(b-2*scale,0,2*scale,height)
  }
}

if (!customElements.get('texel-waveform')) customElements.define('texel-waveform',Waveform)
