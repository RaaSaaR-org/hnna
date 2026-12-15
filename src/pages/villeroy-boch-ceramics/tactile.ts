/**
 * Schematic Dex3 tactile layout: 9 groups / 33 sensors per hand (manufacturer spec).
 * Positions are a SCHEMATIC (not to scale): thumb left, index + middle right, palm below.
 * Values are relative 0..1 (the real sensors deliver raw, uncalibrated numbers; see measurement M-4).
 */
export interface Sensor {
  x: number
  y: number
  g: number
}
export const GROUP_NAMES = [
  { en: 'thumb tip', de: 'Daumenspitze' },
  { en: 'thumb pad', de: 'Daumenballen' },
  { en: 'index tip', de: 'Zeigefingerspitze' },
  { en: 'index pad', de: 'Zeigefinger-Glied' },
  { en: 'middle tip', de: 'Mittelfingerspitze' },
  { en: 'middle pad', de: 'Mittelfinger-Glied' },
  { en: 'palm left', de: 'Handfläche links' },
  { en: 'palm centre', de: 'Handfläche Mitte' },
  { en: 'palm right', de: 'Handfläche rechts' },
]
const GROUP_N = [4, 3, 4, 3, 4, 3, 4, 4, 4]
const CENTERS: [number, number][] = [
  [0.14, 0.3], [0.24, 0.5], [0.52, 0.12], [0.52, 0.33], [0.78, 0.12], [0.78, 0.33], [0.4, 0.74], [0.6, 0.74], [0.8, 0.74],
]

export const SENSORS: Sensor[] = (() => {
  const out: Sensor[] = []
  GROUP_N.forEach((n, g) => {
    const [cx, cy] = CENTERS[g]
    const cols = n === 4 ? 2 : 3
    const rows = n === 4 ? 2 : 1
    for (let i = 0; i < n; i++) {
      const c = i % cols
      const r = Math.floor(i / cols)
      out.push({ x: cx + (c - (cols - 1) / 2) * 0.05, y: cy + (r - (rows - 1) / 2) * 0.05, g })
    }
  })
  return out
})()

/** heat colour: dark -> orange -> warm white */
function heat(v: number) {
  const k = Math.max(0, Math.min(1, v))
  const r = Math.round(40 + 215 * Math.min(1, k * 1.6))
  const g = Math.round(48 + 150 * Math.max(0, k - 0.35) * 1.4 + 40 * k)
  const b = Math.round(56 + 140 * Math.max(0, k - 0.75) * 4)
  return `rgb(${r},${Math.min(255, g)},${Math.min(255, b)})`
}

export function drawTactile(ctx: CanvasRenderingContext2D, w: number, h: number, values: ArrayLike<number>, opts: { highlight?: number } = {}) {
  ctx.clearRect(0, 0, w, h)
  const pad = Math.min(w, h) * 0.06
  const X = (x: number) => pad + x * (w - pad * 2)
  const Y = (y: number) => pad + y * (h - pad * 2)
  const s = Math.min(w, h)
  ctx.lineWidth = Math.max(1, s * 0.006)
  ctx.strokeStyle = 'rgba(255,133,52,0.35)'
  ctx.fillStyle = 'rgba(25,33,40,0.65)'
  const capsule = (x0: number, y0: number, x1: number, y1: number, r: number) => {
    ctx.beginPath()
    const a = Math.atan2(y1 - y0, x1 - x0)
    ctx.arc(X(x0), Y(y0), r, a + Math.PI / 2, a - Math.PI / 2)
    ctx.arc(X(x1), Y(y1), r, a - Math.PI / 2, a + Math.PI / 2)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }
  // palm + fingers (schematic)
  ctx.beginPath()
  ctx.roundRect(X(0.28), Y(0.56), X(0.94) - X(0.28), Y(0.95) - Y(0.56), s * 0.05)
  ctx.fill()
  ctx.stroke()
  const fr = s * 0.07
  capsule(0.1, 0.24, 0.3, 0.6, fr)
  capsule(0.52, 0.06, 0.52, 0.56, fr)
  capsule(0.78, 0.06, 0.78, 0.56, fr)
  // sensors
  const r = s * 0.026
  SENSORS.forEach((p, i) => {
    const v = values[i] ?? 0
    const hl = opts.highlight === p.g
    if (v > 0.05) {
      // pressure halo: a solid disc whose size and alpha encode the reading (no blended gradient)
      ctx.fillStyle = `rgba(255,103,0,${0.22 * v})`
      ctx.beginPath()
      ctx.arc(X(p.x), Y(p.y), r * (2 + v * 3), 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.fillStyle = heat(v)
    ctx.beginPath()
    ctx.arc(X(p.x), Y(p.y), r, 0, Math.PI * 2)
    ctx.fill()
    if (hl) {
      ctx.strokeStyle = 'rgba(45,212,191,0.9)'
      ctx.beginPath()
      ctx.arc(X(p.x), Y(p.y), r * 1.5, 0, Math.PI * 2)
      ctx.stroke()
      ctx.strokeStyle = 'rgba(255,133,52,0.35)'
    }
  })
}

/** map a canvas point (0..1) to sensor pressures (soft falloff), returns values + nearest group */
export function pressAt(x: number, y: number, strength: number, out: Float32Array) {
  let best = -1
  let bd = 1e9
  SENSORS.forEach((p, i) => {
    const d = Math.hypot(p.x - x, p.y - y)
    const v = Math.max(0, 1 - d / 0.13) * strength
    out[i] = Math.max(out[i] * 0.86, v)
    if (d < bd) {
      bd = d
      best = p.g
    }
  })
  return bd < 0.12 ? best : -1
}
