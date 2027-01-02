// SPDX-License-Identifier: MIT
import { routes } from './instrument-engine.mjs'

const unit = (x) => Math.min(1, Math.max(0, x))
export function face($, player, replace) {
  const canvas = $('face'),
    g = canvas.getContext('2d')
  const w = canvas.width,
    h = canvas.height,
    pad = 24
  let plan, frame, drawing, last, start
  function paint(points = plan?.points, lastPoint) {
    g.clearRect(0, 0, w, h)
    g.lineWidth = 1
    g.strokeStyle = '#33343a'
    for (let i = 1; i <= 8; i++) {
      g.beginPath()
      g.moveTo((w * i) / 9, 0)
      g.lineTo((w * i) / 9, h)
      if (i <= 3) {
        g.moveTo(0, (h * i) / 4)
        g.lineTo(w, (h * i) / 4)
      }
      g.stroke()
    }
    if (!points) {
      if (!plan?.zones) return
      let note
      try {
        note = player.select()
      } catch {
        return
      }
      const { left, right, lo, hi } = routes(plan)(note.key, note.velocity, note.repeat)
      const a = left.audio,
        b = right.audio
      const n = a[0].length
      let max = 0.00001
      for (let s = 0; s < 2; s++)
        for (let j = 0; j < n; j++) max = Math.max(max, Math.abs(a[s][j] * lo + b[s][j] * hi))
      for (let s = 0; s < 2; s++) {
        g.fillStyle = s ? '#94ceb5' : '#ff976b'
        const center = (0.25 + 0.5 * s) * h
        for (let x = 0; x < w; x += 3) {
          let peak = 0
          for (let i = Math.floor((n * x) / w); i < Math.floor((n * (x + 3)) / w); i++)
            peak = Math.max(peak, Math.abs(a[s][i] * lo + b[s][i] * hi))
          const amplitude = Math.max(1, (peak / max) * 0.225 * h)
          g.fillRect(x, center - amplitude, 2, 2 * amplitude)
        }
      }
      return
    }
    const px = (x) => pad + x * (w - pad * 2),
      py = (y) => h - pad - y * (h - pad * 2)
    const gradient = g.createLinearGradient(0, h, w, 0)
    gradient.addColorStop(0, '#86c8b8')
    gradient.addColorStop(0.58, '#ffd19e')
    gradient.addColorStop(1, '#ff845e')
    g.lineJoin = g.lineCap = 'round'
    g.strokeStyle = gradient
    g.lineWidth = 5
    g.beginPath()
    for (const [, x, y] of points) g.lineTo(px(x), py(y))
    g.stroke()
    const dot = ([, x, y], r, color) => {
      g.beginPath()
      g.arc(px(x), py(y), r, 0, 2 * Math.PI)
      g.fillStyle = color
      g.fill()
    }
    for (const p of points) dot(p, 3, '#fdf5dd55')
    dot(points[0], 10, '#94debe')
    dot(points.at(-1), 9, '#ff946b')
    const head = lastPoint ?? points[0]
    dot(head, 22, '#ff936955')
    dot(head, 11, '#fff8e9')
    $('time').textContent = points.at(-1)[0].toFixed(2) + ' s'
  }
  function halt() {
    cancelAnimationFrame(frame)
    drawing = undefined
  }
  function attach(next) {
    halt()
    plan = next
    const motion = !!next?.points
    canvas.classList.toggle('draw', motion)
    canvas.setAttribute('aria-label', motion ? 'Draw a path for each note' : 'Stereo waveforms at mapped pitch')
    $('pathLine').hidden = !motion
    $('undo').disabled = !last
    paint()
  }
  function play() {
    cancelAnimationFrame(frame)
    if (!plan?.points) {
      paint()
      return
    }
    const points = plan.points,
      t = performance.now()
    let i = 1
    function tick() {
      if (!player.playing() || drawing) {
        if (!drawing) paint()
        return
      }
      const elapsed = (performance.now() - t) / 1000
      while (i < points.length - 1 && points[i][0] < elapsed) i++
      const a = points[i - 1],
        b = points[i],
        m = unit((elapsed - a[0]) / (b[0] - a[0]))
      paint(points, [0, a[1] + m * (b[1] - a[1]), a[2] + m * (b[2] - a[2])])
      if (elapsed <= points.at(-1)[0]) frame = requestAnimationFrame(tick)
    }
    tick()
  }
  function commit(points) {
    if (!plan?.points) return
    last = plan.points
    $('undo').disabled = false
    replace(points)
  }
  function point(e) {
    const rect = canvas.getBoundingClientRect()
    return [
      unit((((e.clientX - rect.x) * w) / rect.width - pad) / (w - 2 * pad)),
      1 - unit((((e.clientY - rect.y) * h) / rect.height - pad) / (h - 2 * pad)),
    ]
  }
  function finish(e, save) {
    if (!drawing || drawing.id !== e.pointerId) return
    const { id, points } = drawing
    drawing = undefined
    player.up(601)
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
    if (!save) {
      player.send((p) => p.follow())
      paint()
      return
    }
    const t = Math.max(0.04, Math.min(12, (performance.now() - start) / 1000)),
      p = points.at(-1)
    if (p[0] < t) points.push([t, ...p.slice(1)])
    commit(points)
  }
  canvas.onpointerdown = (e) => {
    if (!plan?.points || drawing || e.button !== 0) return
    let note
    try {
      note = player.select()
    } catch {
      return
    }
    e.preventDefault()
    canvas.setPointerCapture(e.pointerId)
    player.stop()
    const pose = point(e)
    drawing = { id: e.pointerId, points: [[0, ...pose]] }
    start = performance.now()
    player.down(note.key, 601, note.velocity / 127, pose)
    paint(drawing.points)
  }
  canvas.onpointermove = (e) => {
    if (!drawing || drawing.id !== e.pointerId) return
    const pose = point(e),
      t = (performance.now() - start) / 1000
    if (t >= 12) {
      finish(e, true)
      return
    }
    const { points } = drawing
    if (t - points.at(-1)[0] < 0.012) return
    points.push([t, ...pose])
    player.send((p) => p.move(...pose))
    paint(points, points.at(-1))
  }
  canvas.onpointerup = (e) => finish(e, true)
  canvas.onpointercancel = canvas.onlostpointercapture = (e) => finish(e, false)
  $('undo').onclick = () => {
    if (last) commit(last)
  }
  $('flat').onclick = () => {
    const p = plan?.points
    if (!p) return
    const [, x, y] = p[Math.floor(p.length / 2)]
    commit([
      [0, x, y],
      [p.at(-1)[0], x, y],
    ])
  }
  $('position').onclick = () => {
    const x = Number($('x').value) / 100,
      y = Number($('y').value) / 100
    commit([
      [0, x, y],
      [plan?.points?.at(-1)[0] ?? 3, x, y],
    ])
  }
  return {
    attach,
    play,
    paint,
    halt,
    clear() {
      last = undefined
      $('undo').disabled = true
    },
  }
}
