/**
 * UC-02 2D interactive widgets (no WebGL): tactile explorer, leak-detection beamforming card, model diagram with
 * "plug in touch", decision flow, magnetic buttons, spotlight cards, reveal hooks. (The staged verdict is verdict.ts.)
 * Everything degrades to a static state under prefers-reduced-motion.
 */
import { t as tr, onLangChange, prefersReducedMotion, ScrollTrigger, isPresenting, type L10n } from '../../shared'
import { drawTactile, pressAt, GROUP_NAMES, SENSORS } from './tactile'

const reduced = prefersReducedMotion()
const NS = 'http://www.w3.org/2000/svg'
const svgEl = (tag: string, attrs: Record<string, string | number> = {}, parent?: Element) => {
  const e = document.createElementNS(NS, tag)
  for (const k in attrs) e.setAttribute(k, String(attrs[k]))
  parent?.append(e)
  return e
}
/** run cb every frame only while el is on screen */
function whileVisible(el: Element, cb: (dt: number, t: number) => void) {
  let raf = 0
  let last = 0
  let t = 0
  const loop = (now: number) => {
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0
    last = now
    t += dt
    cb(dt, t)
    raf = requestAnimationFrame(loop)
  }
  new IntersectionObserver(([e]) => {
    if (e.isIntersecting && !raf) {
      last = 0
      raf = requestAnimationFrame(loop)
    } else if (!e.isIntersecting && raf) {
      cancelAnimationFrame(raf)
      raf = 0
    }
  }).observe(el)
}
const fitCanvas = (c: HTMLCanvasElement) => {
  const r = c.getBoundingClientRect()
  const dpr = Math.min(2, devicePixelRatio || 1)
  const w = Math.max(1, Math.round(r.width * dpr))
  const h = Math.max(1, Math.round(r.height * dpr))
  if (c.width !== w || c.height !== h) {
    c.width = w
    c.height = h
  }
  return { w, h, dpr }
}

// ───────── magnetic buttons + spotlight cards ─────────
export function initMagnetic() {
  if (reduced || matchMedia('(pointer: coarse)').matches) return
  document.querySelectorAll<HTMLElement>('[data-magnetic]').forEach((el) => {
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect()
      const x = (e.clientX - r.left - r.width / 2) / r.width
      const y = (e.clientY - r.top - r.height / 2) / r.height
      el.style.transform = `translate(${x * 12}px, ${y * 10}px)`
    })
    el.addEventListener('pointerleave', () => (el.style.transform = ''))
  })
}
export function initSpotlight() {
  if (matchMedia('(pointer: coarse)').matches) return
  document.querySelectorAll<HTMLElement>('[data-spot]').forEach((el) => {
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect()
      el.style.setProperty('--mx', `${e.clientX - r.left}px`)
      el.style.setProperty('--my', `${e.clientY - r.top}px`)
    })
  })
}
/** add .is-in when an element enters the viewport (bars, mini animations) */
export function initInView(sel: string) {
  document.querySelectorAll<HTMLElement>(sel).forEach((el) => {
    if (reduced) return el.classList.add('is-in')
    ScrollTrigger.create({ trigger: el, start: 'top 85%', once: true, onEnter: () => el.classList.add('is-in') })
  })
}

// ───────── tactile explorer ─────────
export function initTactileExplorer(root: HTMLElement) {
  const c = root.querySelector<HTMLCanvasElement>('[data-tactile-explorer]')!
  const read = root.querySelector<HTMLElement>('[data-tactile-read]')!
  const ctx = c.getContext('2d')!
  const vals = new Float32Array(SENSORS.length)
  let px = -1
  let py = -1
  let down = false
  let hl = -1
  // the pinch demo runs from the first frame (it waited 1.2 s, and the hand looked switched off when a presenter
  // landed on it); after the visitor's own input it resumes 1.2 s after the pointer leaves
  let idle = 1.2
  const canHover = matchMedia('(hover: hover)').matches
  let lastRead = ''
  /** the idle demo tells a 6 s grip story (approach → pinch → hold → release); never all grey */
  const PHASES = [
    { t: 1.2, l: { en: 'demo: approach, fingertips first', de: 'Demo: Annähern, Fingerspitzen zuerst' } },
    { t: 2.5, l: { en: 'demo: pinch, thumb + index', de: 'Demo: Pinzettengriff, Daumen + Zeigefinger' } },
    { t: 4.6, l: { en: 'demo: hold the sticker', de: 'Demo: Aufkleber halten' } },
    { t: 6.0, l: { en: 'demo: release', de: 'Demo: Loslassen' } },
  ]
  const CYCLE = 6
  let phase = 1
  const setRead = () => {
    if (hl < 0) {
      // during the demo the readout says what is shown; the invitation is for visitors with a pointer or a finger
      const demo = !reduced && idle > 1.2
      const txt = demo
        ? tr(PHASES[phase].l) + ' · ' + tr({ en: 'relative', de: 'relativ' }) +
          (isPresenting() ? '' : canHover ? tr({ en: ' · hover or drag across the hand', de: ' · über die Hand fahren oder ziehen' }) : tr({ en: ' · tap or drag across the hand', de: ' · auf die Hand tippen oder ziehen' }))
        : isPresenting()
          ? tr({ en: 'pinch, thumb + index · relative', de: 'Pinzettengriff, Daumen + Zeigefinger · relativ' })
          : canHover
            ? tr({ en: 'hover or drag across the hand', de: 'über die Hand fahren oder ziehen' })
            : tr({ en: 'tap or drag across the hand', de: 'auf die Hand tippen oder ziehen' })
      if (txt !== lastRead) read.textContent = lastRead = txt
      return
    }
    const n = SENSORS.filter((s) => s.g === hl).length
    const peak = Math.max(...SENSORS.map((s, i) => (s.g === hl ? vals[i] : 0)))
    read.textContent = lastRead = `${tr(GROUP_NAMES[hl])} · ${n} ${tr({ en: 'sensors', de: 'Sensoren' })} · ${tr({ en: 'relative load', de: 'relative Last' })} ${Math.round(peak * 100)} %`
  }
  const frame = (dt: number, t: number) => {
    const { w, h } = fitCanvas(c)
    if (px >= 0) {
      hl = pressAt(px, py, down ? 1 : 0.55, vals)
      idle = 0
    } else {
      idle += dt
      // idle demo: a 6 s grip story on the sticker. Approach (fingertips light up), pinch (thumb + index tips ramp to
      // 90 %), hold (the pads join in), release (down to a floor, so the hand never looks switched off)
      for (let i = 0; i < vals.length; i++) vals[i] *= 0.9
      if (idle > 1.2 && !reduced) {
        const u = t % CYCLE
        phase = PHASES.findIndex((p) => u < p.t)
        if (phase < 0) phase = PHASES.length - 1
        const ease = (a: number, b: number) => {
          const k = Math.min(1, Math.max(0, (u - a) / (b - a)))
          return k * k * (3 - 2 * k)
        }
        const tips = 0.18 + 0.12 * ease(0, 1.2) + 0.6 * ease(1.2, 2.3) - 0.62 * ease(4.6, 5.6)
        const pads = 0.08 + 0.3 * ease(2.3, 3.0) - 0.3 * ease(4.6, 5.4)
        const middle = 0.12 + 0.1 * ease(0, 1.2) - 0.1 * ease(4.6, 5.4)
        const life = (i: number) => 0.9 + 0.1 * Math.sin(t * 3.1 + i * 1.7)
        SENSORS.forEach((p, i) => {
          const v = p.g === 0 || p.g === 2 ? tips : p.g === 1 || p.g === 3 ? pads : p.g === 4 ? middle : 0
          if (v > 0) vals[i] = Math.max(vals[i], v * life(i))
        })
      }
      hl = -1
    }
    drawTactile(ctx, w, h, vals, { highlight: hl })
    setRead()
  }
  const pos = (e: PointerEvent) => {
    const r = c.getBoundingClientRect()
    // drawTactile uses a 6 % pad
    const pad = 0.06 * Math.min(r.width, r.height)
    px = (e.clientX - r.left - pad) / (r.width - pad * 2)
    py = (e.clientY - r.top - pad) / (r.height - pad * 2)
  }
  c.addEventListener('pointermove', pos)
  c.addEventListener('pointerdown', (e) => {
    down = true
    pos(e)
  })
  c.addEventListener('pointerup', () => (down = false))
  c.addEventListener('pointerleave', () => {
    px = py = -1
    down = false
  })
  onLangChange(setRead)
  if (reduced) {
    pressAt(0.14, 0.3, 0.8, vals)
    const keep = Float32Array.from(vals)
    pressAt(0.52, 0.12, 0.8, vals)
    for (let i = 0; i < vals.length; i++) vals[i] = Math.max(vals[i], keep[i])
    const once = () => {
      const { w, h } = fitCanvas(c)
      drawTactile(ctx, w, h, vals)
      setRead()
    }
    new ResizeObserver(once).observe(c)
    c.addEventListener('pointermove', () => requestAnimationFrame(() => frame(0, 0)))
  } else whileVisible(c, frame)
}

// ───────── leak detection: animated acoustic beamforming over a hose (illustrative) ─────────
export function initLeak(c: HTMLCanvasElement) {
  const ctx = c.getContext('2d')!
  const draw = (t: number) => {
    const { w, h } = fitCanvas(c)
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = '#0c1216'
    ctx.fillRect(0, 0, w, h)
    // grid
    ctx.strokeStyle = 'rgba(255,103,0,0.07)'
    ctx.lineWidth = 1
    const gs = w / 16
    for (let x = 0; x < w; x += gs) {
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, h)
      ctx.stroke()
    }
    for (let y = 0; y < h; y += gs) {
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(w, y)
      ctx.stroke()
    }
    // hose
    const P = (u: number) => ({ x: w * (0.04 + u * 0.92), y: h * (0.62 + Math.sin(u * 5 + 0.6) * 0.16) })
    ctx.lineCap = 'round'
    ctx.strokeStyle = '#2b3640'
    ctx.lineWidth = h * 0.09
    ctx.beginPath()
    for (let u = 0; u <= 1; u += 0.01) {
      const p = P(u)
      u === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)
    }
    ctx.stroke()
    ctx.strokeStyle = '#3d4a55'
    ctx.lineWidth = h * 0.02
    ctx.stroke()
    // leak + heat map
    const L = P(0.63)
    const pulse = reduced ? 0.6 : 0.5 + 0.5 * Math.sin(t * 3)
    // stepped contour bands (acoustic-camera style): solid fills, no blended gradient
    const R = h * (0.32 + pulse * 0.06)
    const bands: [number, string][] = [
      [1, 'rgba(255,103,0,0.10)'],
      [0.72, 'rgba(255,103,0,0.20)'],
      [0.46, 'rgba(255,103,0,0.42)'],
      [0.24, 'rgba(255,103,0,0.85)'],
      [0.09, 'rgba(255,240,220,0.95)'],
    ]
    for (const [k, col] of bands) {
      ctx.fillStyle = col
      ctx.beginPath()
      ctx.arc(L.x, L.y, R * k, 0, Math.PI * 2)
      ctx.fill()
    }
    // ultrasound rings
    for (let i = 0; i < 3; i++) {
      const k = reduced ? (i + 1) / 4 : (t * 0.6 + i / 3) % 1
      ctx.strokeStyle = `rgba(255,170,100,${(1 - k) * 0.6})`
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(L.x, L.y, h * 0.05 + k * h * 0.5, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.globalCompositeOperation = 'source-over'
    // array reticle
    const ax = w * 0.5 + Math.sin(t * 0.7) * w * 0.04
    const ay = h * 0.22
    ctx.strokeStyle = 'rgba(241,243,243,0.65)'
    ctx.lineWidth = 1.5
    ctx.strokeRect(ax - w * 0.09, ay - h * 0.08, w * 0.18, h * 0.16)
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = 'rgba(45,212,191,0.9)'
      ctx.beginPath()
      ctx.arc(ax - w * 0.07 + (i % 4) * w * 0.047, ay - h * 0.035 + Math.floor(i / 4) * h * 0.07, h * 0.012, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.setLineDash([4, 6])
    ctx.strokeStyle = 'rgba(255,133,52,0.6)'
    ctx.beginPath()
    ctx.moveTo(ax, ay + h * 0.08)
    ctx.lineTo(L.x, L.y)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.fillStyle = 'rgba(241,243,243,0.85)'
    ctx.font = `${Math.round(h * 0.045)}px "Geist Mono", monospace`
    ctx.fillText(tr({ en: 'handheld ultrasound array', de: 'Ultraschall-Handgerät' }), ax - w * 0.09, ay - h * 0.11)
    ctx.fillStyle = '#ffba78'
    ctx.fillText(tr({ en: 'leak', de: 'Leck' }), L.x + h * 0.06, L.y - h * 0.08)
  }
  if (reduced) {
    new ResizeObserver(() => draw(0)).observe(c)
    onLangChange(() => draw(0))
  } else whileVisible(c, (_dt, t) => draw(t))
}

// ───────── model diagram: inputs -> GR00T N1.7 -> 28-dim action ─────────
export function initNet(root: HTMLElement) {
  const svg = root.querySelector<SVGSVGElement>('[data-net]')!
  const edgesG = svg.querySelector('[data-net-edges]')!
  const nodesG = svg.querySelector('[data-net-nodes]')!
  const brainG = svg.querySelector('[data-net-brain]')!
  const btn = root.querySelector<HTMLButtonElement>('[data-net-plug]')!
  // phones: the diagram is wider than the screen and scrolls sideways. A one-time nudge when it comes into view shows
  // that there is more to the right; any touch on it cancels the way back.
  const scroller = root.querySelector<HTMLElement>('.uc2-net__scroll')
  if (scroller && !reduced) {
    let touched = false
    scroller.addEventListener('pointerdown', () => (touched = true), { passive: true })
    const io = new IntersectionObserver(
      (es) => {
        if (!es[0].isIntersecting) return
        io.disconnect()
        const room = scroller.scrollWidth - scroller.clientWidth
        if (room < 8 || scroller.scrollLeft > 0 || touched) return
        scroller.scrollTo({ left: Math.min(160, room), behavior: 'smooth' })
        setTimeout(() => !touched && scroller.scrollTo({ left: 0, behavior: 'smooth' }), 1100)
      },
      { threshold: 0.75 },
    )
    io.observe(scroller)
  }
  const inputs: { label: L10n; sub: L10n; on: boolean; half?: boolean }[] = [
    { label: { en: 'Head camera · RGB', de: 'Kopfkamera · RGB' }, sub: { en: 'RealSense D435i', de: 'RealSense D435i' }, on: true },
    { label: { en: 'Instruction', de: 'Anweisung' }, sub: { en: '“place the sticker …”', de: '„Aufkleber platzieren …“' }, on: true },
    { label: { en: 'Joint state · 43', de: 'Gelenkzustand · 43' }, sub: { en: 'body + Dex3 hands', de: 'Körper + Dex3-Hände' }, on: true },
    { label: { en: 'Tactile · 2 × 33', de: 'Taktil · 2 × 33' }, sub: { en: 'live, not in the observation yet', de: 'live, noch nicht in der Beobachtung' }, on: false },
    { label: { en: 'Wrist cameras', de: 'Handgelenkkameras' }, sub: { en: 'on the G1 since 12.11. · no UC-02 data', de: 'am G1 seit 12.11. · keine UC-02-Daten' }, on: false, half: true },
  ]
  // the input boxes grow with their longest label (layout() below): fixed 230-unit boxes let the longer sub-lines run
  // out of their frames. The model node sits far enough right for the widest box plus a readable curve.
  const brain = { x: 545, y: 230, w: 230, h: 190 }
  const out = { x: 855, y: 230 }
  const IN_X = 30
  const edgeEls: SVGPathElement[] = []
  const rectEls: SVGRectElement[] = []
  const labelEls: { t: SVGTextElement; s: SVGTextElement; i: number }[] = []
  inputs.forEach((inp, i) => {
    const y = 50 + i * 90
    const x = IN_X
    const g = svgEl('g', { class: `uc2-net__in ${inp.on ? 'is-on' : 'is-off'}${inp.half ? ' is-half' : ''}`, 'data-i': i }, nodesG)
    rectEls.push(svgEl('rect', { x, y: y - 28, width: 230, height: 56, rx: 10 }, g) as SVGRectElement)
    const t = svgEl('text', { x: x + 16, y: y - 4, class: 'uc2-net__t' }, g) as SVGTextElement
    const s = svgEl('text', { x: x + 16, y: y + 16, class: 'uc2-net__s' }, g) as SVGTextElement
    labelEls.push({ t, s, i })
    const p = svgEl('path', { class: `uc2-net__edge ${inp.on ? 'is-on' : 'is-off'}${inp.half ? ' is-half' : ''}` }, edgesG) as SVGPathElement
    edgeEls.push(p)
  })
  // brain node with a flickering neuron grid
  const bg = svgEl('g', { class: 'uc2-net__brain' }, brainG)
  svgEl('rect', { x: brain.x - brain.w / 2, y: brain.y - brain.h / 2, width: brain.w, height: brain.h, rx: 18, fill: 'rgba(255,103,0,0.14)' }, bg)
  const neurons: SVGCircleElement[] = []
  for (let c = 0; c < 9; c++) for (let r = 0; r < 5; r++) {
    neurons.push(svgEl('circle', { cx: brain.x - 88 + c * 22, cy: brain.y - 40 + r * 18, r: 3.2, class: 'uc2-net__n' }, bg) as SVGCircleElement)
  }
  const bt = svgEl('text', { x: brain.x, y: brain.y + 68, 'text-anchor': 'middle', class: 'uc2-net__bt' }, bg)
  bt.textContent = 'GR00T N1.7'
  const bs = svgEl('text', { x: brain.x, y: brain.y + 112, 'text-anchor': 'middle', class: 'uc2-net__s' }, bg)
  const bs2 = svgEl('text', { x: brain.x, y: brain.y + 128, 'text-anchor': 'middle', class: 'uc2-net__s' }, bg)
  // output
  svgEl('path', { d: `M ${brain.x + brain.w / 2} ${brain.y} L ${out.x - 70} ${out.y}`, class: 'uc2-net__edge is-on' }, edgesG)
  // (the output node spans out.x - 70 … out.x + 100, inside the 1000-unit view box)
  const og = svgEl('g', { class: 'uc2-net__out' }, nodesG)
  const outR = svgEl('rect', { x: out.x - 70, y: out.y - 40, width: 170, height: 80, rx: 12 }, og) as SVGRectElement
  const ot = svgEl('text', { x: out.x + 15, y: out.y - 6, 'text-anchor': 'middle', class: 'uc2-net__t' }, og) as SVGTextElement
  const os = svgEl('text', { x: out.x + 15, y: out.y + 16, 'text-anchor': 'middle', class: 'uc2-net__s' }, og) as SVGTextElement
  // badge for the plugged state
  const badge = svgEl('g', { class: 'uc2-net__badge' }, nodesG)
  const badgeR = svgEl('rect', { x: brain.x - 95, y: brain.y - brain.h / 2 - 46, width: 190, height: 30, rx: 15 }, badge) as SVGRectElement
  const badgeT = svgEl('text', { x: brain.x, y: brain.y - brain.h / 2 - 26, 'text-anchor': 'middle' }, badge) as SVGTextElement

  /** box widths from the rendered label lengths, edges from the box edge to the model node */
  const layout = () => {
    let need = 0
    labelEls.forEach(({ t, s }) => (need = Math.max(need, t.getComputedTextLength(), s.getComputedTextLength())))
    const w = Math.round(Math.min(320, Math.max(230, need + 34)))
    const ex = brain.x - brain.w / 2
    rectEls.forEach((r) => r.setAttribute('width', String(w)))
    edgeEls.forEach((p, i) => {
      const y = 50 + i * 90
      const ey = brain.y - 60 + i * 30
      const x0 = IN_X + w
      const k = (ex - x0) * 0.55
      p.setAttribute('d', `M ${x0} ${y} C ${x0 + k} ${y}, ${ex - k} ${ey}, ${ex} ${ey}`)
    })
    const ow = Math.min(200, Math.max(170, Math.round(Math.max(ot.getComputedTextLength(), os.getComputedTextLength()) + 40)))
    outR.setAttribute('x', String(out.x + 15 - ow / 2))
    outR.setAttribute('width', String(ow))
    const bw = Math.max(190, Math.round(badgeT.getComputedTextLength() + 30))
    badgeR.setAttribute('x', String(brain.x - bw / 2))
    badgeR.setAttribute('width', String(bw))
  }

  let plugged = false
  const PLUGGED_SUB: L10n = { en: 'concept: connected', de: 'Konzept: angeschlossen' }
  const relabel = () => {
    labelEls.forEach(({ t, s, i }) => {
      t.textContent = tr(inputs[i].label)
      s.textContent = tr(inputs[i].sub)
    })
    bs.textContent = tr({ en: 'fine-tuned on Discoverer+ (EU)', de: 'nachtrainiert auf Discoverer+ (EU)' })
    bs2.textContent = tr({ en: 'inference: RTX 5090 at ZeMA', de: 'Inferenz: RTX 5090 im ZeMA' })
    ot.textContent = tr({ en: '28-dim action', de: '28-dim. Aktion' })
    os.textContent = tr({ en: '2 × 7 arm + 2 × 7 hand', de: '2 × 7 Arm + 2 × 7 Hand' })
    badgeT.textContent = tr({ en: 'concept · literature 48 % → 94 %', de: 'Konzept · Literatur 48 % → 94 %' })
    // boxes are sized for today's (longer) labels, so they keep their size when plugged in
    layout()
    // plugged in (concept): the two missing inputs say so, instead of contradicting the picture
    if (plugged) labelEls.forEach(({ s, i }) => !inputs[i].on && (s.textContent = tr(PLUGGED_SUB)))
  }
  relabel()
  onLangChange(relabel)
  document.fonts?.ready.then(layout)

  const setPlugged = (v: boolean) => {
    plugged = v
    btn.setAttribute('aria-pressed', String(plugged))
    root.classList.toggle('is-plugged', plugged)
    relabel()
    // the button label and the note swap in place (both states share one grid cell, page.css)
  }
  let auto = false
  /** plugged in by a presenter key in this visit (PageUp takes it back) */
  let keyPlug = false
  btn.addEventListener('click', () => {
    auto = false
    keyPlug = false
    setPlugged(!plugged)
  })
  // presenter mode: the cursor is hidden, so the diagram plugs itself in ~1.2 s after it is on screen, and resets once
  // it has left (so the moment replays when the presenter comes back)
  let plugTimer = 0
  new IntersectionObserver(
    ([e]) => {
      if (!isPresenting()) return
      if (e.intersectionRatio >= 0.85 && !plugged) {
        clearTimeout(plugTimer)
        plugTimer = window.setTimeout(() => {
          if (plugged || !isPresenting()) return
          auto = true
          setPlugged(true)
        }, reduced ? 0 : 1200)
      } else if (!e.isIntersecting) {
        clearTimeout(plugTimer)
        if (auto && plugged) setPlugged(false)
        auto = false
        keyPlug = false
      }
    },
    { threshold: [0, 0.85] },
  ).observe(svg)
  // presenter beat (critique r3): a presenter who presses on before the auto plug above landed no longer leaves the
  // stop on the grey "today" picture: that press plugs it in on cue (the next one moves on); PageUp takes back a
  // plug made by key in this visit. Same key guards as the verdict and the road (verdict.ts, road.ts).
  addEventListener('keydown', (e) => {
    if (!isPresenting() || e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return
    if (document.documentElement.classList.contains('is-immersive') || document.fullscreenElement) return
    const k = e.key
    const space = k === ' ' || k === 'Spacebar'
    if (!space && e.shiftKey) return
    const fwd = k === 'PageDown' || k === 'ArrowRight' || (space && !e.shiftKey)
    const back = k === 'PageUp' || k === 'ArrowLeft' || (space && e.shiftKey)
    if (!fwd && !back) return
    const a = document.activeElement as HTMLElement | null
    if (a && a !== document.body && (a.closest('input, textarea, select, [contenteditable]') || (space && a.matches('a[href], button, summary')))) return
    // the diagram must be (almost) fully on screen: the presenter is at this stop, not passing by
    const r = svg.getBoundingClientRect()
    if (!r.height || (Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) / r.height < 0.85) return
    if (fwd) {
      if (plugged) return // already plugged in: this press moves on to the next stop
      e.preventDefault()
      clearTimeout(plugTimer)
      auto = true
      keyPlug = true
      setPlugged(true)
    } else {
      if (!keyPlug || !plugged) return
      e.preventDefault()
      keyPlug = false
      auto = false
      setPlugged(false)
    }
    // QA (qa/final.mjs): a key that changed the picture without scrolling is a beat, not a stuck page
    const w = window as unknown as { __hnnaPresentBeats?: number }
    w.__hnnaPresentBeats = (w.__hnnaPresentBeats || 0) + 1
  })
  if (!reduced) {
    whileVisible(svg, (_dt, t) => {
      neurons.forEach((n, i) => {
        const v = 0.5 + 0.5 * Math.sin(t * (2 + (i % 7) * 0.4) + i * 1.3)
        n.style.opacity = String(0.15 + v * v * (plugged ? 0.95 : 0.7))
      })
    })
  }
}

// ───────── decision flow (HNNA interim report: three questions + the one before) ─────────
export function initDecide(root: HTMLElement) {
  const body = root.querySelector<HTMLElement>('[data-decide-body]')!
  type Node = { q?: L10n; hint?: L10n; yes: string; no: string } | { result: L10n; tone: string; text: L10n; uc02?: boolean }
  const N: Record<string, Node> = {
    pre: { q: { en: 'Before anything else: does it need a robot in humanoid form at all?', de: 'Vorab: Braucht es überhaupt einen Roboter in Menschengestalt?' }, hint: { en: 'High cycle rate, high precision and large series? Then a cobot or fixed automation is almost always cheaper. Robots in humanoid form pay off where environment and task are built for people.', de: 'Hoher Takt, hohe Präzision, Großserie? Dann sind Cobot oder feste Automation fast immer günstiger. Roboter in Menschengestalt lohnen sich, wo Umgebung und Aufgabe für Menschen gebaut sind.' }, yes: 'q1', no: 'cobot' },
    q1: { q: { en: 'Is the motion always exactly the same?', de: 'Ist die Bewegung immer exakt gleich?' }, yes: 'rl', no: 'q2' },
    q2: { q: { en: 'Is the task known, and only parts or positions change?', de: 'Ist die Aufgabe bekannt, ändern sich nur Teile oder Lagen?' }, yes: 'vla', no: 'q3' },
    q3: { q: { en: 'Completely new tasks, without demonstrations?', de: 'Völlig neue Aufgaben, ohne Vorführungen?' }, yes: 'wam', no: 'talk' },
    cobot: { result: { en: 'Cobot or fixed automation', de: 'Cobot oder feste Automation' }, tone: 'dark', text: { en: 'Usually the better and cheaper choice for a process that never changes. That is a good answer, too.', de: 'Für einen Ablauf, der sich nie ändert, meist die bessere und günstigere Wahl. Auch das ist eine gute Antwort.' } },
    rl: { result: { en: 'RL / fixed automation', de: 'RL / feste Automation' }, tone: 'dark', text: { en: 'Walking, balance, a fixed grasp. Reliable and cheap to run. → Usable today.', de: 'Gehen, Balance, fester Griff. Zuverlässig und günstig im Betrieb. → Heute einsetzbar.' } },
    vla: { result: { en: 'VLA (Vision-Language-Action)', de: 'VLA (Vision-Language-Action)' }, tone: 'orange', uc02: true, text: { en: 'Picking, machine loading, sorting with variants. → A pilot with a human fallback.', de: 'Kommissionieren, Beschicken, Sortieren mit Varianten. → Pilot mit Rückfallebene.' } },
    talk: { result: { en: 'Not a clean fit yet', de: 'Noch keine klare Zuordnung' }, tone: 'grey', text: { en: 'None of the three questions fits cleanly. Describe the task to us and we check it together, with the same nine questions we ask every vendor.', de: 'Keine der drei Fragen passt klar. Beschreiben Sie uns die Aufgabe, wir prüfen sie gemeinsam, mit denselben neun Fragen, die wir jedem Anbieter stellen.' } },
    wam: { result: { en: 'WAM (world-action model)', de: 'WAM (Welt-Aktions-Modell)' }, tone: 'grey', text: { en: 'Trying new things, generating data. Server GPUs, slow. → R&D, not operations.', de: 'Neues erproben, Daten erzeugen. Server-GPUs, langsam. → F&E, kein Betrieb.' } },
  }
  let path: string[] = ['pre']
  const render = () => {
    const id = path[path.length - 1]
    const n = N[id]
    const crumbs = path.map((p, i) => `<span class="${i === path.length - 1 ? 'is-cur' : ''}">${String(i + 1).padStart(2, '0')}</span>`).join('<i></i>')
    let html = `<div class="uc2-decide__crumbs mono">${crumbs}</div>`
    if ('q' in n && n.q) {
      html += `<div class="uc2-decide__q"><h4>${tr(n.q)}</h4>${n.hint ? `<p class="text-secondary small">${tr(n.hint)}</p>` : ''}
        <div class="btn-row"><button class="btn btn--primary btn--sm" type="button" data-ans="yes">${tr({ en: 'Yes', de: 'Ja' })}</button><button class="btn btn--secondary btn--sm" type="button" data-ans="no">${tr({ en: 'No', de: 'Nein' })}</button></div></div>`
    } else if ('result' in n) {
      html += `<div class="uc2-decide__res uc2-decide__res--${n.tone}"><span class="mono">→</span><h4>${tr(n.result)}</h4><p>${tr(n.text)}</p>
        ${n.uc02 ? `<p class="uc2-decide__uc02 small"><span class="chip chip--orange">UC-02</span> ${tr({ en: 'This is where ceramics decoration lands: known task, many variants, delicate material. A VLA pilot is conceivable once cycle times, variants and forces are known, and once the hand can feel.', de: 'Hier landet die Keramik-Dekoration: bekannt, viele Varianten, empfindliches Material. Ein VLA-Pilot ist denkbar, sobald Taktzeiten, Varianten und Kräfte bekannt sind, und sobald die Hand fühlen kann.' })}</p>` : ''}
        <div class="btn-row"><button class="btn btn--ghost btn--sm" type="button" data-restart>${tr({ en: '↺ Start again', de: '↺ Neu starten' })}</button><a class="btn btn--outline btn--sm" href="mailto:info@EmAI.dev?subject=HNNA%20use-case%20check">${tr({ en: 'Check my use case with EmAI', de: 'Meinen Use Case mit EmAI prüfen' })}</a></div></div>`
    }
    body.innerHTML = html
    body.querySelectorAll<HTMLButtonElement>('[data-ans]').forEach((b) =>
      b.addEventListener('click', () => {
        const nn = N[id] as { yes: string; no: string }
        path.push(b.dataset.ans === 'yes' ? nn.yes : nn.no)
        render()
        body.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
      }),
    )
    body.querySelector('[data-restart]')?.addEventListener('click', () => {
      path = ['pre']
      render()
    })
    if (!reduced) body.firstElementChild?.nextElementSibling?.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.16,1,.3,1)' })
  }
  render()
  onLangChange(render)
}
