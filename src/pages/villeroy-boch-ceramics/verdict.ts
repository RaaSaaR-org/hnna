/**
 * "The verdict" (#verdict): a staged, self-playing 2D sequence for the big screen. Canvas 2D for the drawing,
 * HTML for every word (crisp, EN/DE inline spans), no WebGL.
 *
 *   stage 0  the job        50 × 50 mm sticker on the decor spot, tolerance: millimetres, value open
 *   stage 1  ±2 mm          zoom in: Dex3 repeatability, fingertip only (manufacturer spec)
 *   stage 2  whole chain    zoom out: arm + hand + balance not specified / not measured; illustrative attempts
 *   stage 3  6 cm           zoom out: where learned grasps are decided (HNNA apple benchmark, simulation)
 *   stage 4  BLOCKED        stamp + the three missing pieces
 *   stage 5  decision       the stamp points down to the full-width decision tree (A tool / B task → decision at the
 *                           final jour fixe, 10.12.), which draws in once it is in view and the stamp has landed.
 *
 * Honesty: only the ±2 mm (spec), the sticker size (spec) and the 6 cm finding (HNNA simulation) are numbers; the
 * spread of attempts is illustrative and labelled so; the tolerance is drawn as "open".
 * Plays once when the stage is fully in view, re-arms when it leaves; the step list seeks, the button replays. Once the
 * visitor has used a step or the button, the sequence is theirs: no autoplay and no reset until they leave the section.
 * Presenter mode (?present): no autoplay. Arriving from above draws stage 0; PageDown / → / Space play the next stage
 * (the key is consumed until the last stage, then the next press moves on to the next stop), PageUp / ← step back
 * through the stages shown in this visit. Arriving from below shows the final state.
 */
import { onLangChange, prefersReducedMotion, scrollToTarget, ScrollTrigger, isPresenting } from '../../shared'

/** stage start times (s) on the sequence clock; the last stage ends at END */
const STAGE_T = [0, 2.3, 5.0, 8.1, 10.9, 12.9]
const END = 15.2
/** where a stage "settles" (used when a step is clicked) */
const SETTLE = [1.4, 4.2, 7.6, 10.2, 12.2, END]
const MM_STICKER = 50
const MM_TIP = 2
const MM_SIX = 60
const MM_CLOUD = 8.5
/** illustrative placement attempts (mm offsets from the target centre): a spread of a few millimetres */
const TRIES: [number, number][] = [
  [3.1, -2.2], [-4.4, 1.5], [1.4, 4.9], [-2.6, -5.1], [5.8, 2.6], [-5.7, -2.4], [1.3, -1.2], [-1.1, 6.2],
]
const ORANGE = '255,103,0'
const TEAL = '45,212,191'
const RED = '248,113,113'

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const smooth = (a: number, b: number, x: number) => {
  const k = clamp((x - a) / (b - a))
  return k * k * (3 - 2 * k)
}
const inOut = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2)

export function initVerdict(root: HTMLElement) {
  const stage = root.querySelector<HTMLElement>('[data-vd-stage]')!
  const canvas = root.querySelector<HTMLCanvasElement>('[data-vd-canvas]')!
  const ctx = canvas.getContext('2d')!
  const decide = root.querySelector<HTMLElement>('[data-vd-decide]')!
  const wires = root.querySelector<SVGSVGElement>('[data-vd-wires]')!
  const steps = Array.from(root.querySelectorAll<HTMLLIElement>('[data-vd-step]'))
  const playBtn = root.querySelector<HTMLButtonElement>('[data-vd-play]')!
  const progress = root.querySelector<HTMLElement>('[data-vd-progress]')!
  const scaleTxt = root.querySelector<HTMLElement>('[data-vd-scale]')!
  const scaleBar = root.querySelector<HTMLElement>('[data-vd-scalebar]')!
  const lbl = (k: string) => root.querySelector<HTMLElement>(`[data-vd-lbl="${k}"]`)!
  const labels = { sticker: lbl('sticker'), tip: lbl('tip'), chain: lbl('chain'), try: lbl('try'), six: lbl('six') }

  // Narration: every step's text moves into one panel under the step list, all texts stacked in the same grid cell,
  // so the panel is as tall as the longest text and never changes height while the sequence plays. (The inline
  // accordion grew and shrank at every stage change and pushed the steps below it around: CLS ≈ 0.02 on desktop and
  // ≈ 0.13 on phones, without any input.) Without JS the texts stay inline under their step.
  const list = root.querySelector<HTMLElement>('[data-vd-steps]')!
  const narr = document.createElement('div')
  narr.className = 'uc2-vd__narr'
  narr.id = 'uc2-vd-narr'
  const bodies = steps.map((li, i) => {
    const b = li.querySelector<HTMLElement>('.uc2-vd__body')!
    b.dataset.vdBody = String(i)
    narr.append(b)
    li.querySelector('button')?.setAttribute('aria-controls', narr.id)
    return b
  })
  list.after(narr)

  const reduced = prefersReducedMotion()
  const end = () => END

  let vt = 0
  let playing = false
  let raf = 0
  let last = 0
  let armed = true
  /** the visitor took over (a step or the play button): no autoplay, no reset until they leave the whole section */
  let user = false
  /** paused only because the stage scrolled off screen: continue when it is back */
  let resume = false
  /** the sequence clock stops here (a presenter step plays one stage, then holds) */
  let stopAt = END
  /** presenter: the stage a step is playing towards, and how many forward steps PageUp may undo in this visit */
  let target = 0
  let backSteps = 0
  /** document y when the stage last left the screen: arriving lower than that = coming from above */
  let offY = 0
  const keyN = root.querySelector<HTMLElement>('[data-vd-keyn]')
  let W = 1
  let H = 1
  let dpr = 1
  const lblSize: Record<string, { w: number; h: number }> = {}

  // ───────── layout ─────────
  const measureLabels = () => {
    for (const [k, el] of Object.entries(labels)) lblSize[k] = { w: el.offsetWidth, h: el.offsetHeight }
  }
  const fit = () => {
    const r = stage.getBoundingClientRect()
    W = Math.max(1, r.width)
    H = Math.max(1, r.height)
    dpr = Math.min(2, devicePixelRatio || 1)
    const cw = Math.round(W * dpr)
    const ch = Math.round(H * dpr)
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw
      canvas.height = ch
    }
    measureLabels()
  }
  /** the decision tree below reveals once it is in view and the stamp has landed (or the stage is off screen) */
  let decideVisible = false
  let stageVisible = false
  const maybeReveal = () => {
    if (decide.classList.contains('is-in') || !decideVisible) return
    if (vt < STAGE_T[4] && stageVisible) return
    drawWires()
    decide.classList.add('is-in')
  }

  // ───────── the sequence ─────────
  /** px per mm at time t: log-interpolated between the stage zoom levels */
  const zoomAt = (t: number) => {
    const S = Math.min(W, H)
    const z = [(0.56 * S) / MM_STICKER, (0.22 * S) / MM_TIP, (0.84 * S) / MM_STICKER, (0.43 * S) / MM_SIX]
    const legs: [number, number, number, number][] = [
      [STAGE_T[1], STAGE_T[1] + 1.3, z[0], z[1]],
      [STAGE_T[2], STAGE_T[2] + 1.3, z[1], z[2]],
      [STAGE_T[3], STAGE_T[3] + 1.4, z[2], z[3]],
    ]
    let ppm = z[0]
    for (const [a, b, from, to] of legs) {
      if (t >= a) ppm = Math.exp(Math.log(from) + (Math.log(to) - Math.log(from)) * inOut(clamp((t - a) / (b - a))))
    }
    return ppm
  }
  const stageAt = (t: number) => {
    let s = 0
    for (let i = 0; i < STAGE_T.length; i++) if (t >= STAGE_T[i]) s = i
    return s
  }

  const NICE = [0.5, 1, 2, 5, 10, 20, 50, 100]
  const fmtMM = (mm: number) => (mm >= 10 ? `${mm / 10} cm` : `${mm} mm`)
  let lastScale = ''

  const draw = (t: number, live: boolean) => {
    const ppm = zoomAt(t)
    const cx = W / 2
    const cy = H / 2
    const c = ctx
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    c.clearRect(0, 0, W, H)

    // grid: minor every `step` mm, major every 5 steps
    const step = NICE.find((n) => n * ppm >= 22) ?? 100
    const sp = step * ppm
    const nx = Math.ceil(cx / sp) + 1
    const ny = Math.ceil(cy / sp) + 1
    c.lineWidth = 1
    for (const major of [false, true]) {
      c.strokeStyle = major ? 'rgba(241,243,243,0.10)' : 'rgba(241,243,243,0.04)'
      c.beginPath()
      for (let i = -nx; i <= nx; i++) {
        if ((i % 5 === 0) !== major) continue
        const x = Math.round(cx + i * sp) + 0.5
        c.moveTo(x, 0)
        c.lineTo(x, H)
      }
      for (let j = -ny; j <= ny; j++) {
        if ((j % 5 === 0) !== major) continue
        const y = Math.round(cy + j * sp) + 0.5
        c.moveTo(0, y)
        c.lineTo(W, y)
      }
      c.stroke()
    }
    const sc = fmtMM(step)
    if (sc !== lastScale) {
      lastScale = sc
      scaleTxt.textContent = sc
    }
    scaleBar.style.width = `${sp.toFixed(1)}px`

    // 6 cm ring (stage 3+): HNNA simulation finding
    const six = smooth(STAGE_T[3] + 0.5, STAGE_T[3] + 1.7, t)
    const r6 = MM_SIX * ppm
    if (six > 0) {
      c.fillStyle = `rgba(${RED},${0.07 * six})`
      c.beginPath()
      c.arc(cx, cy, r6, 0, Math.PI * 2)
      c.fill()
      c.strokeStyle = `rgba(${RED},0.9)`
      c.lineWidth = 2
      c.setLineDash([10, 7])
      c.beginPath()
      c.arc(cx, cy, r6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * six)
      c.stroke()
      c.setLineDash([])
    }

    // the sticker on its decor spot
    const st = smooth(0.1, 0.9, t)
    const h = (MM_STICKER / 2) * ppm
    if (st > 0) {
      c.fillStyle = `rgba(${ORANGE},${0.07 * st * (1 - smooth(0.7, 1.4, h / Math.max(W, H)))})`
      c.fillRect(cx - h, cy - h, h * 2, h * 2)
      c.strokeStyle = `rgba(${ORANGE},${0.85 * st})`
      c.lineWidth = 1.5
      c.setLineDash([7, 5])
      c.strokeRect(cx - h, cy - h, h * 2, h * 2)
      c.setLineDash([])
      // corner brackets
      const b = Math.min(18, h * 0.3)
      c.strokeStyle = `rgba(${ORANGE},${st})`
      c.lineWidth = 2.5
      c.beginPath()
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const x = cx + sx * h
        const y = cy + sy * h
        c.moveTo(x, y - sy * b)
        c.lineTo(x, y)
        c.lineTo(x - sx * b, y)
      }
      c.stroke()
    }

    // whole chain: unspecified spread (stage 2+), illustrative
    const cloud = smooth(STAGE_T[2] + 0.5, STAGE_T[2] + 1.6, t)
    const rc = MM_CLOUD * ppm * (0.6 + 0.4 * cloud) * (live ? 1 + 0.025 * Math.sin(t * 2.4) : 1)
    if (cloud > 0) {
      c.fillStyle = `rgba(${RED},${0.13 * cloud})`
      c.beginPath()
      c.arc(cx, cy, rc, 0, Math.PI * 2)
      c.fill()
      c.strokeStyle = `rgba(${RED},${0.55 * cloud})`
      c.lineWidth = 1.2
      c.setLineDash([3, 5])
      c.beginPath()
      c.arc(cx, cy, rc, 0, Math.PI * 2)
      c.stroke()
      c.setLineDash([])
    }
    // illustrative attempts: they drop in one by one; two leave a sticker outline where it would land
    // the "attempts" label sits next to attempt 4 (far right of the spread) once it has landed: before, it waited at the
    // centre and covered the ±2 mm label
    const tryFar = { x: cx + TRIES[4][0] * ppm, y: cy + TRIES[4][1] * ppm }
    const tryIn = smooth(STAGE_T[2] + 0.9 + 4 * 0.27, STAGE_T[2] + 0.9 + 4 * 0.27 + 0.25, t)
    TRIES.forEach(([dx, dy], i) => {
      const t0 = STAGE_T[2] + 0.9 + i * 0.27
      const k = smooth(t0, t0 + 0.25, t)
      if (k <= 0) return
      const x = cx + dx * ppm
      const y = cy + dy * ppm
      if (i < 2) {
        c.strokeStyle = `rgba(${RED},${0.32 * k})`
        c.lineWidth = 1
        c.save()
        c.translate(x, y)
        c.rotate((i ? -5 : 6) * (Math.PI / 180))
        c.strokeRect(-h, -h, h * 2, h * 2)
        c.restore()
      }
      // landing ripple
      const rip = clamp((t - t0) / 0.6)
      if (rip < 1 && live) {
        c.strokeStyle = `rgba(${RED},${0.6 * (1 - rip)})`
        c.lineWidth = 1.5
        c.beginPath()
        c.arc(x, y, 4 + rip * 16, 0, Math.PI * 2)
        c.stroke()
      }
      const s = 5 * k
      c.strokeStyle = `rgba(255,186,120,${0.95 * k})`
      c.lineWidth = 2
      c.beginPath()
      c.moveTo(x - s, y - s)
      c.lineTo(x + s, y + s)
      c.moveTo(x + s, y - s)
      c.lineTo(x - s, y + s)
      c.stroke()
    })

    // ±2 mm: Dex3 fingertip repeatability (spec)
    const tip = smooth(STAGE_T[1] + 0.35, STAGE_T[1] + 1.4, t)
    const r2 = MM_TIP * ppm
    if (tip > 0) {
      c.fillStyle = `rgba(${TEAL},${0.12 * tip})`
      c.beginPath()
      c.arc(cx, cy, r2, 0, Math.PI * 2)
      c.fill()
      c.strokeStyle = `rgba(${TEAL},0.95)`
      c.lineWidth = r2 > 30 ? 2.5 : 1.8
      c.beginPath()
      c.arc(cx, cy, r2, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * tip)
      c.stroke()
    }
    // target crosshair
    c.strokeStyle = 'rgba(241,243,243,0.9)'
    c.lineWidth = 1.5
    c.beginPath()
    c.moveTo(cx - 9, cy)
    c.lineTo(cx + 9, cy)
    c.moveTo(cx, cy - 9)
    c.lineTo(cx, cy + 9)
    c.stroke()

    // ── HTML labels ──
    const place = (k: keyof typeof labels, on: boolean, x: number, y: number, ax = 0, ay = 0) => {
      const el = labels[k]
      if (el.classList.contains('is-on') !== on) el.classList.toggle('is-on', on)
      if (!on) return
      const sz = lblSize[k] || { w: 120, h: 24 }
      // a 14 px inset from the plate's edges (the chain label touched the left edge)
      const px = clamp(x - sz.w * ax, 14, W - sz.w - 14)
      const py = clamp(y - sz.h * ay, 14, H - sz.h - 14)
      el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`
    }
    const s = stageAt(t)
    const stamped = s >= 4
    place('sticker', st > 0.5 && !stamped && h < Math.min(W, H) * 0.47 && h > 40, cx, cy - h - 10, 0.5, 1)
    // big ring (stage 1): centred above it; small ring: at its upper-right edge; glides between the two while zooming
    const above = smooth(50, 90, r2)
    place(
      'tip', tip > 0.6 && !stamped && r2 > 9,
      cx + (r2 * 0.72 + 12) * (1 - above), cy - (r2 * 0.72 + 6) * (1 - above) - (r2 + 14) * above, 0.5 * above, 1,
    )
    place('chain', cloud > 0.6 && !stamped && rc > 26, cx - rc * 0.7 - 10, cy + rc * 0.72 + 8, 1, 0)
    place('try', tryIn > 0.5 && s === 2, tryFar.x + 14, tryFar.y + 4, 0, 0)
    place('six', six > 0.6 && !stamped, cx, cy - r6 - 10, 0.5, 1)
  }

  // ───────── state → DOM ─────────
  let lastStage = -1
  const apply = (live: boolean) => {
    const t = vt
    draw(t, live)
    const s = stageAt(t)
    if (s !== lastStage) {
      lastStage = s
      steps.forEach((li, i) => {
        li.classList.toggle('is-active', i === s)
        li.classList.toggle('is-done', i < s)
        const b = li.querySelector('button')!
        if (i === s) b.setAttribute('aria-current', 'step')
        else b.removeAttribute('aria-current')
      })
      bodies.forEach((b, i) => b.classList.toggle('is-active', i === s))
      narr.dataset.stage = String(s)
      stage.classList.toggle('is-stamp', s >= 4)
      stage.classList.toggle('is-next', s >= 5)
      if (keyN) keyN.textContent = `${s + 1}/6`
      // the last stage: the next press leaves the verdict (to the two ways forward), the hint says so
      root.classList.toggle('is-laststage', s >= 5)
      if (s >= 4) maybeReveal()
    }
    progress.style.transform = `scaleX(${clamp(t / end())})`
  }
  const setBtn = () => {
    const done = vt >= end() - 0.01
    const label = playing ? { en: 'Pause', de: 'Pause' } : done || vt === 0 ? { en: 'Replay', de: 'Nochmal' } : { en: 'Continue', de: 'Weiter' }
    playBtn.dataset.state = playing ? 'pause' : done || vt === 0 ? 'replay' : 'play'
    playBtn.querySelector('[lang="en"]')!.textContent = label.en
    playBtn.querySelector('[lang="de"]')!.textContent = label.de
  }
  const loop = (now: number) => {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0
    last = now
    vt = Math.min(stopAt, vt + dt)
    apply(true)
    if (vt >= stopAt) {
      playing = false
      raf = 0
      stopAt = END
      apply(false)
      setBtn()
      return
    }
    raf = requestAnimationFrame(loop)
  }
  const play = (from?: number) => {
    if (from !== undefined) vt = from
    stopAt = END
    if (reduced) {
      vt = end()
      apply(false)
      setBtn()
      return
    }
    playing = true
    last = 0
    if (!raf) raf = requestAnimationFrame(loop)
    setBtn()
  }
  const pause = () => {
    playing = false
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    apply(false)
    setBtn()
  }
  const seek = (t: number) => {
    playing = false
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    vt = clamp(t, 0, end())
    lastStage = -1
    apply(false)
    setBtn()
  }
  /** play from the current time to `to`, then hold (under reduced motion: jump there) */
  const playTo = (to: number) => {
    if (reduced) return seek(to)
    stopAt = to
    playing = true
    last = 0
    if (!raf) raf = requestAnimationFrame(loop)
    setBtn()
  }

  // ───────── presenter: PageDown plays the next stage ─────────
  /** the presenter arrived at the verdict: from above, stage 0 draws in; from below, the final state */
  const arrive = (fromAbove: boolean) => {
    armed = false
    resume = false
    backSteps = 0
    root.classList.add('is-stepping')
    if (fromAbove) {
      seek(0)
      target = 0
      playTo(SETTLE[0])
    } else {
      seek(END)
      target = 5
    }
  }
  /** most of the stage is on screen (the presenter is at this stop, not passing by) */
  const stageOnScreen = () => {
    const r = stage.getBoundingClientRect()
    return r.height > 0 && (Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) / r.height >= 0.75
  }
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
    if (!stageOnScreen()) return
    const cur = playing ? target : stageAt(vt)
    if (fwd) {
      if (cur >= 5) return // last stage shown: this press moves on to the next stop
      e.preventDefault()
      armed = false
      target = cur + 1
      backSteps++
      // skip the still lead-in before a stage, so the picture answers the key at once
      if (vt < STAGE_T[target] - 0.15) {
        vt = STAGE_T[target] - 0.15
        apply(false)
      }
      playTo(SETTLE[target])
    } else {
      if (backSteps <= 0 || cur <= 0) return // nothing stepped in this visit: go to the previous stop
      e.preventDefault()
      backSteps--
      target = cur - 1
      seek(SETTLE[target])
    }
    // QA (qa/final.mjs, qa/checks.mjs): a key that changed the picture without scrolling is a beat, not a stuck page
    const w = window as unknown as { __hnnaPresentBeats?: number }
    w.__hnnaPresentBeats = (w.__hnnaPresentBeats || 0) + 1
  })
  document.addEventListener('hnna:presentchange', () => root.classList.toggle('is-stepping', isPresenting()))

  // ───────── decision wires ─────────
  const NS = 'http://www.w3.org/2000/svg'
  function drawWires() {
    const box = decide.getBoundingClientRect()
    if (box.width < 10) return
    wires.setAttribute('viewBox', `0 0 ${box.width.toFixed(0)} ${box.height.toFixed(0)}`)
    const rel = (k: string) => {
      const r = decide.querySelector<HTMLElement>(`[data-dn="${k}"]`)!.getBoundingClientRect()
      return { l: r.left - box.left, r: r.right - box.left, t: r.top - box.top, b: r.bottom - box.top, cx: r.left - box.left + r.width / 2, cy: r.top - box.top + r.height / 2 }
    }
    const B = rel('blocked')
    const A = rel('a')
    const Bt = rel('b')
    const D = rel('decision')
    const link = (p: ReturnType<typeof rel>, q: ReturnType<typeof rel>) => {
      // side by side -> horizontal S-curve, stacked -> vertical S-curve
      if (q.l > p.r - 4) {
        const x0 = p.r
        const x1 = q.l
        const mx = (x0 + x1) / 2
        return `M${x0},${p.cy} C${mx},${p.cy} ${mx},${q.cy} ${x1},${q.cy}`
      }
      const y0 = p.b
      const y1 = q.t
      const my = (y0 + y1) / 2
      return `M${p.cx},${y0} C${p.cx},${my} ${q.cx},${my} ${q.cx},${y1}`
    }
    const defs: [string, string, number][] = [
      [link(B, A), 'is-a', 0],
      [link(B, Bt), 'is-b', 1],
      [link(A, D), 'is-a', 2],
      [link(Bt, D), 'is-b', 3],
    ]
    wires.replaceChildren()
    for (const [d, cls, i] of defs) {
      const base = document.createElementNS(NS, 'path')
      base.setAttribute('d', d)
      base.setAttribute('pathLength', '1')
      base.setAttribute('class', `uc2-dn__wire ${cls}`)
      base.style.setProperty('--i', String(i))
      const flow = document.createElementNS(NS, 'path')
      flow.setAttribute('d', d)
      flow.setAttribute('pathLength', '1')
      flow.setAttribute('class', `uc2-dn__flow ${cls}`)
      flow.style.setProperty('--i', String(i))
      wires.append(base, flow)
    }
  }

  // ───────── controls ─────────
  steps.forEach((li, i) => {
    li.querySelector('button')!.addEventListener('click', () => {
      armed = false
      user = true
      resume = false
      seek(SETTLE[i])
      // presenter only: on the page a reader clicking through the steps keeps their place (the decision follows below)
      if (i === 5 && isPresenting()) scrollToTarget(decide)
    })
  })
  playBtn.addEventListener('click', () => {
    armed = false
    user = true
    resume = false
    // a replay after step 06 (which scrolled down to the decision tree) would run off screen: bring the stage back first
    if (!playing && !stageOnScreen()) {
      const r = stage.getBoundingClientRect()
      scrollToTarget(Math.max(0, r.top + scrollY - Math.max(0, (innerHeight - r.height) / 2)))
    }
    if (playing) pause()
    else if (vt >= end() - 0.01 || vt === 0) play(0)
    else play()
  })

  // autoplay once when the stage is (almost) fully in view; re-arm when it leaves the screen
  new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        stageVisible = e.intersectionRatio >= 0.5
        maybeReveal()
        if (isPresenting() && !user) {
          // the presenter paces the sequence (keydown above): no autoplay
          if (e.intersectionRatio >= 0.5 && armed) arrive(scrollY >= offY)
          else if (!e.isIntersecting) {
            offY = scrollY
            if (playing) pause()
            armed = true
          }
          continue
        }
        if (!e.isIntersecting) offY = scrollY
        if (reduced) continue
        if (e.intersectionRatio >= 0.8) {
          if (armed && !user) {
            armed = false
            resume = false
            play(0)
          } else if (resume) {
            resume = false
            play()
          }
        } else if (!e.isIntersecting) {
          if (user) {
            // the visitor's step stays put; a running replay waits off screen
            if (playing) {
              pause()
              resume = true
            }
          } else {
            if (!armed) {
              pause()
              seek(0)
            }
            armed = true
          }
        }
      }
    },
    { threshold: [0, 0.5, 0.8] },
  ).observe(stage)
  // leaving the section for good (half a screen beyond it) hands the sequence back to autoplay
  new IntersectionObserver(
    ([e]) => {
      if (e.isIntersecting || !user) return
      user = false
      resume = false
      armed = true
      if (!reduced) seek(0)
    },
    { rootMargin: '50% 0px' },
  ).observe(root)
  new IntersectionObserver(
    ([e]) => {
      decideVisible = e.isIntersecting
      maybeReveal()
    },
    { threshold: 0.3 },
  ).observe(decide)

  // the step accordion changes this section's height on narrow screens: keep the page's scroll triggers below in sync
  let lastH = 0
  let refreshT = 0
  new ResizeObserver(() => {
    const h = root.offsetHeight
    if (lastH && Math.abs(h - lastH) > 1) {
      clearTimeout(refreshT)
      refreshT = window.setTimeout(() => ScrollTrigger.refresh(), 520)
    }
    lastH = h
    fit()
    lastStage = -1
    apply(playing)
    drawWires()
  }).observe(root)
  onLangChange(() =>
    requestAnimationFrame(() => {
      measureLabels()
      apply(false)
      drawWires()
      setBtn()
    }),
  )

  fit()
  // collapse the step bodies without animating (no layout shift for the page's scroll triggers), then re-measure
  root.classList.add('is-ready', 'is-instant')
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('is-instant')))
  vt = reduced ? STAGE_T[4] + 0.6 : 0
  apply(false)
  setBtn()
  if (import.meta.env.DEV) (window as any).__uc02v = { seek, play, pause, get t() { return vt }, get user() { return user } }
}
