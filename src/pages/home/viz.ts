/**
 * 2D canvas visualisations for the landing pipeline:
 *  - Waterfall: rolling heatmap of all 43 measured joint channels of the replay (real data).
 *  - NetViz: VLA sketch (concept) whose input patches are sampled from the real head-camera video
 *    and whose 28 output bars are the real commanded action targets of the recording.
 */
import type { Episode } from '../../shared/three'
import { t } from '../../shared'

// Heatmap scale: one brand color in six solid steps (no hue blend): dark base -> solid orange.
const STEPS = 6
const LUT: string[] = Array.from({ length: 256 }, (_, i) => {
  const k = Math.min(STEPS - 1, Math.floor((i / 256) * STEPS)) / (STEPS - 1)
  const base = [12, 18, 23]
  const top = [255, 103, 0]
  const c = base.map((x, j) => Math.round(x + (top[j] - x) * k))
  return `rgb(${c[0]},${c[1]},${c[2]})`
})
export const colorFor = (v: number) => LUT[Math.max(0, Math.min(255, Math.round(v * 255)))]

/** Per-joint min/max over an episode field, for contrast-stretched normalisation. */
export function ranges(ep: Episode, field: 'q' | 'a') {
  const n = ep.frames[0][field].length
  const lo = new Array(n).fill(Infinity)
  const hi = new Array(n).fill(-Infinity)
  for (const f of ep.frames)
    for (let i = 0; i < n; i++) {
      const v = f[field][i]
      if (v < lo[i]) lo[i] = v
      if (v > hi[i]) hi[i] = v
    }
  return { lo, hi, norm: (i: number, v: number) => (hi[i] - lo[i] > 1e-4 ? (v - lo[i]) / (hi[i] - lo[i]) : 0.5) }
}

function fit(canvas: HTMLCanvasElement, maxDpr = 2) {
  const dpr = Math.min(devicePixelRatio || 1, maxDpr)
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr))
  const h = Math.max(1, Math.round(canvas.clientHeight * dpr))
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
    return true
  }
  return false
}

export class Waterfall {
  private ctx: CanvasRenderingContext2D
  private col = 2
  constructor(private canvas: HTMLCanvasElement, private channels: number) {
    this.ctx = canvas.getContext('2d')!
    new ResizeObserver(() => {
      if (fit(canvas)) this.clear()
    }).observe(canvas)
    fit(canvas)
    this.clear()
  }
  clear() {
    this.ctx.fillStyle = '#0a0f13'
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height)
  }
  /** values: 0..1 per channel. marker = draw a loop separator. */
  push(values: number[], marker = false) {
    const { ctx, canvas } = this
    const w = canvas.width
    const h = canvas.height
    const dx = Math.max(1, Math.round(this.col * (devicePixelRatio > 1 ? 1.5 : 1)))
    ctx.drawImage(canvas, -dx, 0)
    const rh = h / this.channels
    for (let i = 0; i < this.channels; i++) {
      ctx.fillStyle = colorFor(values[i] ?? 0)
      ctx.fillRect(w - dx, Math.floor(i * rh), dx, Math.ceil(rh))
    }
    if (marker) {
      ctx.fillStyle = 'rgba(241,243,243,0.8)'
      ctx.fillRect(w - 1, 0, 1, h)
    }
  }
}

interface Pulse { path: number[]; p: number; speed: number }

export class NetViz {
  private ctx: CanvasRenderingContext2D
  private patch = document.createElement('canvas')
  private pctx: CanvasRenderingContext2D
  private pulses: Pulse[] = []
  private layers = [6, 7, 7, 6]
  alpha = 0
  task = 'move the apple to the plate'
  /** root-font factor (presenter mode / big screens grow the HTML pills and the HUD box) and the canvas y (CSS px)
   *  below which the labels are clear of those HTML overlays; re-measured twice a second */
  private rs = 1
  private clear = 0
  private measuredAt = -1e9
  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!
    this.patch.width = 6
    this.patch.height = 4
    this.pctx = this.patch.getContext('2d', { willReadFrequently: false })!
    new ResizeObserver(() => fit(canvas)).observe(canvas)
    fit(canvas)
    for (let i = 0; i < 26; i++) this.pulses.push(this.newPulse(Math.random()))
  }
  private measure() {
    const now = performance.now()
    if (now - this.measuredAt < 500) return
    this.measuredAt = now
    this.rs = Math.max(1, (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16)
    const c = this.canvas.getBoundingClientRect()
    let b = 0
    this.canvas.parentElement?.querySelectorAll<HTMLElement>('.home-pipe-nav, .home-pipe__time').forEach((el) => {
      const r = el.getBoundingClientRect()
      if (r.height && r.top < c.top + c.height * 0.3) b = Math.max(b, r.bottom - c.top)
    })
    this.clear = b
  }
  private newPulse(p = 0): Pulse {
    return { path: this.layers.map((n) => Math.floor(Math.random() * n)), p, speed: 0.25 + Math.random() * 0.35 }
  }

  /** actions: 28 values 0..1 (2×7 arm + 2×7 hand), video: head camera for the input patches. */
  draw(dt: number, actions: number[], video: HTMLVideoElement | null) {
    const { ctx, canvas } = this
    const W = canvas.width
    const H = canvas.height
    ctx.clearRect(0, 0, W, H)
    if (this.alpha < 0.01) return
    const dpr = W / Math.max(1, canvas.clientWidth)
    const narrow = canvas.clientWidth < 560
    this.measure()
    const rs = this.rs
    const band = H * (narrow ? 0.5 : 0.56)
    ctx.globalAlpha = this.alpha

    const g = ctx.createLinearGradient(0, 0, 0, band * 1.15)
    g.addColorStop(0, 'rgba(5,7,10,0.92)')
    g.addColorStop(0.75, 'rgba(5,7,10,0.7)')
    g.addColorStop(1, 'rgba(5,7,10,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, band * 1.15)

    // the labels sit one line above `top` and must start below the step pills and the t = … s box
    const top = Math.max((narrow ? 78 : 92) * rs, this.clear + 30 * rs) * dpr
    const bottom = band - 10 * dpr
    const x0 = W * (narrow ? 0.05 : 0.06)
    const xIn = x0 + (narrow ? 64 : 92) * rs * dpr
    const xOut = W * (narrow ? 0.8 : 0.84)
    const cols = this.layers.map((_, i) => xIn + ((xOut - xIn) * (i + 0.5)) / this.layers.length)
    const nodeY = (li: number, ni: number) => {
      const n = this.layers[li]
      return top + ((bottom - top) * (ni + 0.5)) / n
    }
    const mono = (px: number, w = 500) => `${w} ${px * dpr}px "Geist Mono", ui-monospace, monospace`

    // labels
    const ly = top - 22 * rs * dpr
    ctx.font = mono((narrow ? 9 : 10) * rs)
    ctx.fillStyle = 'rgba(255,133,52,0.95)'
    ctx.textBaseline = 'top'
    ctx.fillText(t({ en: 'VISION + LANGUAGE', de: 'BILD + SPRACHE' }), x0, ly)
    ctx.textAlign = 'center'
    ctx.fillText(narrow ? 'VLA' : 'VLA · OPEN WEIGHTS', (cols[0] + cols[cols.length - 1]) / 2, ly)
    ctx.textAlign = 'left'
    ctx.fillText(t({ en: 'ACTION · 28', de: 'AKTION · 28' }), xOut + 6 * dpr, ly)

    // input: real head-camera pixels as 6x4 "patch tokens"
    const pw = (narrow ? 54 : 78) * rs * dpr
    const ph = pw * 0.66
    if (video && video.readyState >= 2) {
      try {
        this.pctx.drawImage(video, 0, 0, 6, 4)
      } catch {}
    }
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(this.patch, x0, top, pw, ph)
    ctx.strokeStyle = 'rgba(9,12,15,0.9)'
    ctx.lineWidth = 1 * dpr
    for (let i = 1; i < 6; i++) {
      ctx.beginPath(); ctx.moveTo(x0 + (pw * i) / 6, top); ctx.lineTo(x0 + (pw * i) / 6, top + ph); ctx.stroke()
    }
    for (let i = 1; i < 4; i++) {
      ctx.beginPath(); ctx.moveTo(x0, top + (ph * i) / 4); ctx.lineTo(x0 + pw, top + (ph * i) / 4); ctx.stroke()
    }
    ctx.strokeStyle = 'rgba(255,103,0,0.6)'
    ctx.strokeRect(x0, top, pw, ph)
    // text tokens
    ctx.font = mono((narrow ? 8 : 9.5) * rs, 400)
    let ty = top + ph + 10 * rs * dpr
    let tx = x0
    for (const word of this.task.split(' ')) {
      const w = ctx.measureText(word).width + 8 * rs * dpr
      if (tx + w > x0 + pw + 18 * rs * dpr) {
        tx = x0
        ty += 16 * rs * dpr
      }
      ctx.fillStyle = 'rgba(45,212,191,0.14)'
      ctx.fillRect(tx, ty, w - 3 * rs * dpr, 13 * rs * dpr)
      ctx.fillStyle = '#9ff3e6'
      ctx.fillText(word, tx + 3 * rs * dpr, ty + 2 * rs * dpr)
      tx += w
    }

    // edges
    ctx.lineWidth = 1 * dpr
    ctx.strokeStyle = 'rgba(169,179,187,0.08)'
    for (let li = 0; li < this.layers.length - 1; li++)
      for (let a = 0; a < this.layers[li]; a++)
        for (let b = 0; b < this.layers[li + 1]; b++) {
          ctx.beginPath()
          ctx.moveTo(cols[li], nodeY(li, a))
          ctx.lineTo(cols[li + 1], nodeY(li + 1, b))
          ctx.stroke()
        }
    // input fan-in + output fan-out
    ctx.strokeStyle = 'rgba(255,103,0,0.12)'
    for (let a = 0; a < this.layers[0]; a++) {
      ctx.beginPath(); ctx.moveTo(x0 + pw, top + ph / 2); ctx.lineTo(cols[0], nodeY(0, a)); ctx.stroke()
    }
    const last = this.layers.length - 1
    const barTop = top
    const barH = bottom - top
    for (let a = 0; a < this.layers[last]; a++) {
      ctx.beginPath(); ctx.moveTo(cols[last], nodeY(last, a)); ctx.lineTo(xOut, barTop + barH / 2); ctx.stroke()
    }

    // pulses
    for (const p of this.pulses) {
      p.p += dt * p.speed
      if (p.p >= 1) Object.assign(p, this.newPulse(0))
      const seg = p.p * (this.layers.length - 1)
      const i = Math.min(this.layers.length - 2, Math.floor(seg))
      const f = seg - i
      const x = cols[i] + (cols[i + 1] - cols[i]) * f
      const y = nodeY(i, p.path[i]) + (nodeY(i + 1, p.path[i + 1]) - nodeY(i, p.path[i])) * f
      const r = 2.2 * dpr
      ctx.fillStyle = '#ff6700'
      ctx.beginPath(); ctx.arc(x, y, r * 1.2, 0, Math.PI * 2); ctx.fill()
    }

    // nodes
    for (let li = 0; li < this.layers.length; li++)
      for (let ni = 0; ni < this.layers[li]; ni++) {
        ctx.fillStyle = '#10161b'
        ctx.strokeStyle = li === 0 || li === last ? 'rgba(255,103,0,0.8)' : 'rgba(169,179,187,0.55)'
        ctx.lineWidth = 1.2 * dpr
        ctx.beginPath(); ctx.arc(cols[li], nodeY(li, ni), 4.2 * dpr, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
      }

    // outputs: 28 real action targets
    const n = actions.length || 28
    const rowH = barH / n
    const maxW = W - xOut - 14 * dpr
    for (let i = 0; i < n; i++) {
      const v = actions[i] ?? 0
      const y = barTop + i * rowH
      ctx.fillStyle = 'rgba(38,48,56,0.9)'
      ctx.fillRect(xOut + 6 * dpr, y + rowH * 0.2, maxW, Math.max(1, rowH * 0.6))
      ctx.fillStyle = colorFor(0.35 + v * 0.65)
      ctx.fillRect(xOut + 6 * dpr, y + rowH * 0.2, Math.max(1.5 * dpr, maxW * v), Math.max(1, rowH * 0.6))
      if (i % 7 === 0 && i) {
        ctx.fillStyle = 'rgba(255,103,0,0.5)'
        ctx.fillRect(xOut + 2 * dpr, y, 3 * dpr, 1 * dpr)
      }
    }
    ctx.globalAlpha = 1
  }
}
