/** 2D interactive widgets for the UC-01 page (DOM / SVG / canvas). Numbers: see data.ts. */
import { gsap, ScrollTrigger, t as tr, onLangChange, prefersReducedMotion, asset, getLang, isPresenting } from '../../shared'
import { APPLE, AUDIT44, DATASET, protocolOf } from './data'

const reduced = prefersReducedMotion()
const fmt = (n: number, d = 0) => n.toLocaleString(getLang() === 'de' ? 'de-DE' : 'en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
const NS = 'http://www.w3.org/2000/svg'
const svgEl = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element) => {
  const e = document.createElementNS(NS, tag)
  for (const k in attrs) e.setAttribute(k, String(attrs[k]))
  parent?.append(e)
  return e
}
/** run cb while el is on screen (rAF loop), never under reduced motion */
function whileVisible(el: Element, cb: (dt: number, t: number) => void) {
  if (reduced) return
  let raf = 0
  let last = 0
  let t = 0
  const loop = (now: number) => {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0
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

// ───────────────────────── count gates ─────────────────────────
/** [data-tk-gate] blocks hold count-ups: they stay invisible until the numbers start (same 90 % line as the
 *  shared counters), so the bottom edge of a presenter frame never shows a row of zeros */
export function initGates() {
  document.querySelectorAll<HTMLElement>('[data-tk-gate]').forEach((el) => {
    if (reduced) return void el.classList.add('is-open')
    ScrollTrigger.create({ trigger: el, start: 'clamp(top 90%)', once: true, onEnter: () => el.classList.add('is-open') })
  })
}

// ───────────────────────── magnetic buttons ─────────────────────────
export function initMagnetic(root: ParentNode = document) {
  if (reduced || matchMedia('(pointer: coarse)').matches) return
  root.querySelectorAll<HTMLElement>('.tk-magnetic').forEach((b) => {
    const xTo = gsap.quickTo(b, 'x', { duration: 0.5, ease: 'power3.out' })
    const yTo = gsap.quickTo(b, 'y', { duration: 0.5, ease: 'power3.out' })
    b.addEventListener('pointermove', (e) => {
      const r = b.getBoundingClientRect()
      xTo((e.clientX - r.left - r.width / 2) * 0.28)
      yTo((e.clientY - r.top - r.height / 2) * 0.38)
    })
    b.addEventListener('pointerleave', () => {
      xTo(0)
      yTo(0)
    })
  })
}

// ───────────────────────── target vs recorded toggle ─────────────────────────
export function initTargetToggle() {
  const grid = document.querySelector<HTMLElement>('[data-target-grid]')
  if (!grid) return
  document.querySelectorAll<HTMLButtonElement>('[data-target-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      grid.dataset.view = b.dataset.targetTab!
      document.querySelectorAll('[data-target-tab]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)))
    }),
  )
}

// ───────────────────────── pipeline packets ─────────────────────────
export function initPipeline() {
  const pipe = document.querySelector<HTMLElement>('[data-pipe]')
  if (!pipe) return
  ScrollTrigger.create({ trigger: pipe, start: 'top 80%', once: true, onEnter: () => pipe.classList.add('is-on') })
}

// ───────────────────────── dataset wall: staged clean-up ─────────────────────────
type L = { en: string; de: string }
const CLEAN_CAPS: L[] = [
  { en: 'Each tile is one real recording: 250 teleoperated episodes, 105,443 frames, one task sentence.', de: 'Jede Kachel ist eine echte Aufnahme: 250 teleoperierte Episoden, 105.443 Frames, ein Aufgabensatz.' },
  { en: 'The audit finds a dead block: in episodes 200–234 the robot stands still, the commanded right-hand range is exactly 0.0000. 35 episodes out.', de: 'Das Audit findet einen toten Block: In Episode 200–234 steht der Roboter still, die kommandierte Spanne der rechten Hand ist exakt 0,0000. 35 Episoden raus.' },
  { en: 'Protocol C (both plates placed, two grasp cycles) is held out for testing: 15 episodes. Left: 200 clean episodes, 95.8 minutes.', de: 'Protokoll C (beide Bleche, zwei Greifzyklen) bleibt für Tests zurück: 15 Episoden. Übrig: 200 saubere Episoden, 95,8 Minuten.' },
  { en: 'The 200 clean episodes train GR00T N1.7 on the EU supercomputer Discoverer+: 4,000 steps in 42:43 min. Run B, a warm start from the apple model, followed on 16.09.', de: 'Die 200 sauberen Episoden trainieren GR00T N1.7 auf dem EU-Supercomputer Discoverer+: 4.000 Schritte in 42:43 min. Run B, ein Warmstart vom Apfel-Modell, folgte am 16.09.' },
]
export function initDatasetWall() {
  const root = document.querySelector<HTMLElement>('[data-clean]')
  if (!root) return
  const wall = root.querySelector<HTMLElement>('[data-wall]')!
  const tip = root.querySelector<HTMLElement>('[data-wall-tip]')!
  const cap = root.querySelector<HTMLElement>('[data-clean-cap]')!
  const eps = root.querySelector<HTMLElement>('[data-wall-eps]')!
  const frames = root.querySelector<HTMLElement>('[data-wall-frames]')!
  const mins = root.querySelector<HTMLElement>('[data-wall-min]')!
  const stepsEl = root.querySelector<HTMLElement>('[data-train-steps]')!
  const timeEl = root.querySelector<HTMLElement>('[data-train-time]')!
  const fill = root.querySelector<HTMLElement>('[data-train-fill]')!
  const track = root.querySelector<HTMLElement>('.tk-clean__track')!
  const tagDead = root.querySelector<HTMLElement>('[data-tag-dead]')!
  const tagC = root.querySelector<HTMLElement>('[data-tag-c]')!
  const btns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-clean-step]'))
  // all four captions share one grid cell, so the box is as tall as the longest one: no layout shift per step
  const caps = CLEAN_CAPS.map(() => cap.appendChild(document.createElement('span')))
  const renderCaps = () => caps.forEach((c, i) => (c.textContent = tr(CLEAN_CAPS[i])))
  renderCaps()
  const frag = document.createDocumentFragment()
  const tiles: HTMLElement[] = []
  for (let i = 0; i < DATASET.raw.episodes; i++) {
    const d = document.createElement('span')
    d.className = `tk-tile tk-tile--${protocolOf(i).key.toLowerCase()}`
    d.dataset.ep = String(i)
    frag.append(d)
    tiles.push(d)
  }
  wall.append(frag)
  const dead = tiles.filter((_, i) => protocolOf(i).key === 'dead')
  const held = tiles.filter((_, i) => protocolOf(i).key === 'C')
  const clean = tiles.filter((_, i) => /A/.test(protocolOf(i).key))

  // hover read-out (re-rendered on a live language switch)
  let hover = -1
  const renderTip = () => {
    if (hover < 0) {
      tip.innerHTML = tr({ en: 'Hover a tile', de: 'Kachel anfahren' })
      return
    }
    const p = protocolOf(hover)
    const trained = p.key === 'A1' || p.key === 'A2'
    tip.innerHTML = `<b>EP ${String(hover).padStart(3, '0')}</b> · ${tr(p.label)} · <span class="${trained ? 'text-teal' : 'text-orange'}">${tr(trained ? { en: 'trained on', de: 'trainiert' } : p.key === 'dead' ? { en: 'dropped', de: 'verworfen' } : { en: 'held out', de: 'zurückgehalten' })}</span>`
  }
  wall.addEventListener('pointerover', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('.tk-tile')
    if (!t) return
    hover = Number(t.dataset.ep)
    renderTip()
  })

  // tags sit under the blocks they describe (dead 200–234, protocol C 235–249); stacked when they would collide
  const placeTags = () => {
    const a = tiles[200]
    const c = tiles[235]
    const y = tiles[249].offsetTop + tiles[249].offsetHeight + 8
    const deadW = tagDead.offsetWidth
    const cx = Math.min(c.offsetLeft, wall.clientWidth - tagC.offsetWidth)
    const stack = a.offsetLeft + deadW + 10 > cx
    tagDead.style.transform = `translate(${a.offsetLeft}px, ${y}px)`
    tagC.style.transform = `translate(${stack ? 0 : cx}px, ${stack ? y + tagDead.offsetHeight + 6 : y}px)`
    const h = stack ? tagDead.offsetHeight + 6 + tagC.offsetHeight : Math.max(tagDead.offsetHeight, tagC.offsetHeight)
    wall.parentElement!.style.setProperty('--tags-h', `${h + 20}px`)
  }
  onLangChange(() => requestAnimationFrame(placeTags))
  // next frame: placeTags changes the stage height, which must not feed back into this observer's own pass
  // (that caused one "ResizeObserver loop completed with undelivered notifications" error per load)
  let tagRaf = 0
  new ResizeObserver(() => {
    cancelAnimationFrame(tagRaf)
    tagRaf = requestAnimationFrame(placeTags)
  }).observe(wall)

  let step = -1
  let tl: gsap.core.Timeline | null = null
  const auto: gsap.core.Tween[] = []
  const counter = { e: 0, f: 0, m: 0, s: 0, t: 0 }
  const fmtTime = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`
  const renderStats = () => {
    eps.textContent = fmt(Math.round(counter.e))
    frames.textContent = fmt(Math.round(counter.f))
    mins.textContent = counter.m ? fmt(counter.m, 1) : '—'
    stepsEl.textContent = fmt(Math.round(counter.s))
    timeEl.textContent = fmtTime(counter.t)
  }
  const STATS = [
    { e: 250, f: DATASET.raw.frames, m: 0 },
    { e: 215, f: DATASET.usable.frames, m: 0 },
    { e: 200, f: DATASET.clean.frames, m: DATASET.clean.minutes },
    { e: 200, f: DATASET.clean.frames, m: DATASET.clean.minutes },
  ]
  /** the finished state of step n, without animation */
  const settle = (n: number) => {
    gsap.killTweensOf([...tiles, fill, counter])
    gsap.set(tiles, { clearProps: 'transform,opacity' })
    if (n >= 1) gsap.set(dead, { opacity: 0 })
    gsap.set(fill, { scaleX: n >= 3 ? 1 : 0 })
    Object.assign(counter, STATS[Math.max(0, n)], { s: n >= 3 ? 4000 : 0, t: n >= 3 ? 2563 : 0 })
    if (n < 0) Object.assign(counter, { e: 0, f: 0 })
    renderStats()
  }
  const go = (n: number, animate = !reduced) => {
    tl?.kill()
    step = n
    root.dataset.step = String(n)
    btns.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.cleanStep) === n)))
    caps.forEach((c, i) => c.classList.toggle('is-on', i === n))
    if (!animate) return settle(n)
    settle(n - 1)
    tl = gsap.timeline()
    const to = STATS[n]
    if (n === 0) {
      tl.fromTo(tiles, { opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1, duration: 0.45, ease: 'back.out(2)', stagger: { each: 0.0035 } })
      tl.to(counter, { ...to, duration: 1.2, ease: 'power2.out', onUpdate: renderStats }, 0)
    } else if (n === 1) {
      tl.to(dead, { scale: 1.25, duration: 0.18, yoyo: true, repeat: 1, stagger: { each: 0.004 } }, 0.15)
      tl.to(dead, { y: () => 120 + Math.random() * 200, x: () => (Math.random() - 0.5) * 140, rotation: () => (Math.random() - 0.5) * 180, opacity: 0, duration: 1.1, ease: 'power2.in', stagger: { each: 0.012, from: 'random' } }, 0.9)
      tl.to(counter, { ...to, duration: 1.4, ease: 'power3.out', onUpdate: renderStats }, 1.1)
    } else if (n === 2) {
      tl.to(held, { y: -5, duration: 0.25, ease: 'power2.out', stagger: { each: 0.025 } }, 0.1)
      tl.to(held, { y: 0, duration: 0.4, ease: 'power2.inOut', stagger: { each: 0.025 } }, 0.5)
      tl.to(counter, { ...to, duration: 1.2, ease: 'power3.out', onUpdate: renderStats }, 0.3)
    } else {
      // the clean tiles fly into the training bar
      const tr0 = track.getBoundingClientRect()
      const pts = clean.map((t, i) => {
        const r = t.getBoundingClientRect()
        return { x: tr0.left + ((i + 0.5) / clean.length) * tr0.width - (r.left + r.width / 2), y: tr0.top + tr0.height / 2 - (r.top + r.height / 2) }
      })
      tl.to(clean, { x: (i) => pts[i].x, y: (i) => pts[i].y, scale: 0.3, duration: 0.9, ease: 'power3.in', stagger: { each: 0.004, from: 'end' } }, 0.2)
      tl.to(clean, { opacity: 0, duration: 0.25, stagger: { each: 0.004, from: 'end' } }, 0.95)
      // they come back as solid teal, row by row: these are the episodes the model learned from
      tl.set(clean, { x: 0, y: 0, scale: 0.4 }, 2.4)
      tl.to(clean, { opacity: 1, scale: 1, duration: 0.45, ease: 'back.out(2)', stagger: { each: 0.004 } }, 2.45)
      tl.to(fill, { scaleX: 1, duration: 1.9, ease: 'power1.inOut' }, 0.7)
      tl.to(counter, { s: 4000, t: 2563, duration: 1.9, ease: 'power1.inOut', onUpdate: renderStats }, 0.7)
    }
  }
  const stopAuto = () => auto.splice(0).forEach((d) => d.kill())
  const run = () => {
    stopAuto()
    go(0)
    if (reduced) return
    // presenter mode: a tighter cadence, the room has seen the wall before the talk moves on
    const at = isPresenting() ? [1.8, 4.6, 6.6] : [2.6, 6.4, 9.6]
    auto.push(gsap.delayedCall(at[0], () => go(1)), gsap.delayedCall(at[1], () => go(2)), gsap.delayedCall(at[2], () => go(3)))
  }
  btns.forEach((b) =>
    b.addEventListener('click', () => {
      stopAuto()
      go(Number(b.dataset.cleanStep))
    }),
  )
  root.querySelector('[data-clean-replay]')?.addEventListener('click', run)
  onLangChange(() => {
    renderCaps()
    renderTip()
    renderStats()
  })
  renderTip()
  if (reduced) go(2, false) // the most informative still: dead block removed, protocol C held out
  else {
    settle(-1)
    gsap.set(tiles, { opacity: 0 })
    // starts once the wall is the thing on screen (a presenter stop on the section top above used to fire it,
    // so the audit had already begun when the wall itself landed)
    ScrollTrigger.create({ trigger: wall, start: 'top 55%', once: true, onEnter: run })
  }
}

// ───────────────────────── the blind spot: 44 audited frames + line of sight ─────────────────────────
export function initBlind() {
  const wall = document.querySelector<HTMLElement>('[data-blind]')
  if (!wall) return
  const tip = document.querySelector<HTMLElement>('[data-blind-tip]')!
  const count = document.querySelector<HTMLElement>('[data-blind-count]')!
  wall.style.setProperty('--sprite', `url("${asset('media/uc01/audit-44.jpg')}")`)
  const COLS = 11
  const ROWS = 4
  const tiles = AUDIT44.map((a, i) => {
    const t = document.createElement('span')
    t.className = 'tk-btile' + (a.occ ? ' is-occ' : '') + (a.dead ? ' is-dead' : '')
    t.style.backgroundPosition = `${((i % COLS) / (COLS - 1)) * 100}% ${(Math.floor(i / COLS) / (ROWS - 1)) * 100}%`
    t.dataset.i = String(i)
    t.innerHTML = `<span class="tk-btile__ep mono">EP ${String(a.ep).padStart(3, '0')}</span><i class="tk-btile__mark" aria-hidden="true"></i>`
    wall.append(t)
    return t
  })
  let hover = -1
  const renderTip = () => {
    if (hover < 0) return (tip.textContent = tr({ en: 'Hover a frame', de: 'Bild anfahren' }))
    const a = AUDIT44[hover]
    const what = a.occ
      ? { en: 'occlusion tagged: crate interior not visible', de: 'Verdeckung markiert: Kisteninneres nicht sichtbar' }
      : a.dead
        ? { en: 'dead block: the robot stands still', de: 'toter Block: Roboter steht still' }
        : { en: 'no occlusion tagged', de: 'keine Verdeckung markiert' }
    tip.innerHTML = `<b>EP ${String(a.ep).padStart(3, '0')}</b> · ${tr(what)}`
  }
  wall.addEventListener('pointerover', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('.tk-btile')
    if (!t) return
    hover = Number(t.dataset.i)
    renderTip()
  })
  wall.addEventListener('pointerleave', () => {
    hover = -1
    renderTip()
  })
  onLangChange(renderTip)
  renderTip()
  const occ = tiles.filter((t) => t.classList.contains('is-occ'))
  const reveal = () => {
    wall.classList.add('is-on')
    if (reduced) {
      occ.forEach((t) => t.classList.add('is-marked'))
      count.textContent = '30'
      return
    }
    gsap.to(count, { opacity: 1, duration: 0.4 })
    gsap.fromTo(tiles, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.5, ease: 'power2.out', stagger: { each: 0.018 } })
    const c = { v: 0 }
    // ~1.8 s in all, starting while the section scrolls in: done by the time a presenter jump lands
    occ.forEach((t, k) => gsap.delayedCall(0.5 + k * 0.045, () => t.classList.add('is-marked')))
    gsap.to(c, { v: occ.length, duration: 0.045 * occ.length, delay: 0.5, ease: 'none', onUpdate: () => (count.textContent = String(Math.round(c.v))) })
  }
  if (reduced) reveal()
  else {
    count.textContent = '0'
    gsap.set(count, { opacity: 0 })
    gsap.set(tiles, { opacity: 0 })
    // start with the headline (not the wall), so the big counter never sits at a lonely 0 / 44
    ScrollTrigger.create({ trigger: wall.closest('section') ?? wall, start: 'top 70%', once: true, onEnter: reveal })
  }

  // line-of-sight schematic (side view, robot facing right)
  const svg = document.querySelector<SVGSVGElement>('[data-los]')
  if (!svg) return
  const g = (cls: string) => svgEl('g', { class: cls }, svg)
  // hard-edged teal hatch for the zone the wrist camera brings into view (no gradients)
  const defs = svgEl('defs', {}, svg)
  const hatch = svgEl('pattern', { id: 'tk-los-hatch', width: 7, height: 7, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs)
  svgEl('rect', { width: 7, height: 7, fill: 'rgba(45,212,191,0.12)' }, hatch)
  svgEl('line', { x1: 0, y1: 0, x2: 0, y2: 7, stroke: '#2dd4bf', 'stroke-width': 2.2 }, hatch)
  svgEl('line', { x1: 0, x2: 560, y1: 304, y2: 304, class: 'tk-los__floor' }, svg)
  const table = g('tk-los__table')
  svgEl('rect', { x: 150, y: 200, width: 380, height: 9, rx: 2 }, table)
  svgEl('rect', { x: 166, y: 209, width: 7, height: 95 }, table)
  svgEl('rect', { x: 508, y: 209, width: 7, height: 95 }, table)
  // robot (schematic)
  const bot = g('tk-los__bot')
  svgEl('rect', { x: 46, y: 122, width: 58, height: 104, rx: 18 }, bot)
  svgEl('circle', { cx: 80, cy: 92, r: 25 }, bot)
  svgEl('rect', { x: 54, y: 226, width: 16, height: 78, rx: 7 }, bot)
  svgEl('rect', { x: 80, y: 226, width: 16, height: 78, rx: 7 }, bot)
  // blind zone inside the crate (below the grazing ray)
  svgEl('path', { d: 'M366,129 L496,140 L496,196 L366,196 Z', class: 'tk-los__blind' }, svg)
  svgEl('path', { d: 'M368,131 L494,142 L494,195 L368,195 Z', class: 'tk-los__blind2' }, svg)
  // head camera cone: from the camera, grazing the near wall's top edge, down to the table front
  const head = g('tk-los__head')
  svgEl('path', { d: 'M100,96 L366,121 L176,200 Z', class: 'tk-los__cone' }, head)
  svgEl('path', { d: 'M366,121 L496,133', class: 'tk-los__graze' }, head)
  svgEl('circle', { cx: 100, cy: 96, r: 5, class: 'tk-los__cam' }, head)
  // crate (near wall drawn last so it occludes)
  const crate = g('tk-los__crate')
  svgEl('path', { d: 'M366,120 L366,198 L496,198 L496,120', class: 'tk-los__box' }, crate)
  svgEl('rect', { x: 404, y: 189, width: 66, height: 6, rx: 1, class: 'tk-los__plate' }, crate)
  // the near wall flashes when the head camera's ray grazes it; the plate gets a teal "seen" frame once the
  // wrist camera looks in
  svgEl('line', { x1: 366, y1: 121, x2: 366, y2: 197, class: 'tk-los__wall' }, crate)
  svgEl('rect', { x: 399, y: 184, width: 76, height: 16, rx: 3, class: 'tk-los__seen' }, crate)
  // arm + wrist camera looking into the crate
  const arm = g('tk-los__arm')
  svgEl('path', { d: 'M96,140 L232,116 L388,84', class: 'tk-los__limb' }, arm)
  svgEl('path', { d: 'M388,84 l26,8 l-4,9 l-24,-5 Z', class: 'tk-los__hand' }, arm)
  const wrist = g('tk-los__wrist')
  svgEl('path', { d: 'M392,92 L376,196 L486,196 Z', class: 'tk-los__wcone' }, wrist)
  svgEl('rect', { x: 382, y: 76, width: 16, height: 10, rx: 2, class: 'tk-los__wcam' }, wrist)
  const label = (x: number, y: number, cls: string, l: L, anchor = 'start', parent: Element = svg) => {
    const t = svgEl('text', { x, y, class: `tk-los__label ${cls}`, 'text-anchor': anchor }, parent)
    const set = () => (t.textContent = tr(l))
    set()
    onLangChange(set)
  }
  label(64, 52, 'is-orange', { en: 'head camera', de: 'Kopfkamera' })
  label(352, 230, 'is-muted', { en: 'near wall', de: 'vordere Kistenwand' }, 'end')
  label(431, 172, 'is-red', { en: 'blind zone', de: 'toter Winkel' }, 'middle')
  label(404, 60, 'is-teal', { en: 'wrist camera · since Nov', de: 'Handgelenkkamera · seit Nov.' }, 'middle')
  svgEl('line', { x1: 352, y1: 222, x2: 364, y2: 196, class: 'tk-los__lead' }, svg)
  // the payoff: once the wrist cone is in, the dead zone reads "now in view", labelled clear of the cone
  const swap = g('tk-los__swap')
  svgEl('line', { x1: 440, y1: 224, x2: 440, y2: 197, class: 'tk-los__lead tk-los__lead--teal' }, swap)
  label(440, 240, 'is-teal', { en: 'now in view', de: 'jetzt im Blick' }, 'middle', swap)
  if (reduced) svg.classList.add('is-on')
  // the staged sequence (page.css, ~2.6 s) starts once the drawing is well in view, not while it peeks in
  // under the previous presenter stop
  else ScrollTrigger.create({ trigger: svg, start: 'top 62%', once: true, onEnter: () => svg.classList.add('is-on') })
}

// ───────────────────────── VLA concept network (canvas) ─────────────────────────
export function initVla() {
  const canvas = document.querySelector<HTMLCanvasElement>('[data-vla]')
  if (!canvas) return
  const ctx = canvas.getContext('2d')!
  const W = canvas.width
  const H = canvas.height
  const frame = new Image()
  frame.src = asset('data/uc01-episode-000236.jpg')
  const words = ['put', 'the', 'metal', 'plates', 'into', 'the', 'gray', 'box']
  const layers = [6, 8, 8, 8, 6]
  const nodes = layers.map((n, li) => Array.from({ length: n }, (_, i) => ({ x: 300 + li * 62, y: 90 + ((i + 0.5) / n) * 300 })))
  const pulses: { l: number; a: number; b: number; k: number }[] = []
  const chunk = Array.from({ length: 16 * 28 }, () => Math.random())
  let lastT = 0.6
  const draw = (t: number) => {
    lastT = t
    ctx.clearRect(0, 0, W, H)
    ctx.fillStyle = '#070a0d'
    ctx.fillRect(0, 0, W, H)
    // camera image -> patch grid
    const ix = 24
    const iy = 70
    const iw = 192
    const ih = 144
    if (frame.complete && frame.naturalWidth) ctx.drawImage(frame, ix, iy, iw, ih)
    ctx.strokeStyle = 'rgba(255,103,0,0.55)'
    ctx.lineWidth = 1
    for (let gx = 0; gx <= 8; gx++) {
      ctx.beginPath()
      ctx.moveTo(ix + (gx * iw) / 8, iy)
      ctx.lineTo(ix + (gx * iw) / 8, iy + ih)
      ctx.stroke()
    }
    for (let gy = 0; gy <= 6; gy++) {
      ctx.beginPath()
      ctx.moveTo(ix, iy + (gy * ih) / 6)
      ctx.lineTo(ix + iw, iy + (gy * ih) / 6)
      ctx.stroke()
    }
    // a patch lights up and flies to the network
    const pi = Math.floor(t * 6) % 48
    const px = ix + (pi % 8) * (iw / 8)
    const py = iy + Math.floor(pi / 8) * (ih / 6)
    ctx.fillStyle = 'rgba(255,103,0,0.35)'
    ctx.fillRect(px, py, iw / 8, ih / 6)
    ctx.font = '500 13px "Geist Mono", monospace'
    ctx.fillStyle = '#89959e'
    ctx.fillText('ego_view · 640×480', ix, iy - 12)
    // words
    ctx.fillText(tr({ en: 'language', de: 'Sprache' }), ix, 262)
    let wx = ix
    let wy = 290
    const shown = Math.floor((t * 3) % (words.length + 4))
    words.forEach((w, i) => {
      ctx.font = '500 14px "Geist Mono", monospace'
      const ww = ctx.measureText(w).width + 14
      if (wx + ww > ix + iw + 10) {
        wx = ix
        wy += 30
      }
      ctx.fillStyle = i < shown ? 'rgba(45,212,191,0.16)' : 'rgba(255,255,255,0.04)'
      ctx.strokeStyle = i < shown ? 'rgba(45,212,191,0.7)' : 'rgba(255,255,255,0.12)'
      ctx.beginPath()
      ctx.roundRect(wx, wy - 17, ww, 24, 5)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = i < shown ? '#5eead4' : '#56636d'
      ctx.fillText(w, wx + 7, wy)
      wx += ww + 6
    })
    // network edges
    ctx.lineWidth = 1
    for (let l = 0; l < nodes.length - 1; l++)
      for (const a of nodes[l])
        for (const b of nodes[l + 1]) {
          ctx.strokeStyle = 'rgba(169,179,187,0.07)'
          ctx.beginPath()
          ctx.moveTo(a.x, a.y)
          ctx.lineTo(b.x, b.y)
          ctx.stroke()
        }
    // input links
    ctx.strokeStyle = 'rgba(255,103,0,0.25)'
    ctx.beginPath()
    ctx.moveTo(px + iw / 16, py + ih / 12)
    ctx.lineTo(nodes[0][Math.floor(t * 6) % 6].x, nodes[0][Math.floor(t * 6) % 6].y)
    ctx.stroke()
    // pulses
    if (pulses.length < 40 && Math.random() < 0.6) pulses.push({ l: 0, a: Math.floor(Math.random() * layers[0]), b: Math.floor(Math.random() * layers[1]), k: 0 })
    for (let i = pulses.length - 1; i >= 0; i--) {
      const p = pulses[i]
      p.k += 0.045
      if (p.k >= 1) {
        if (p.l < layers.length - 2) {
          p.l++
          p.a = p.b
          p.b = Math.floor(Math.random() * layers[p.l + 1])
          p.k = 0
        } else {
          pulses.splice(i, 1)
          continue
        }
      }
      const A = nodes[p.l][p.a]
      const B = nodes[p.l + 1][p.b]
      const x = A.x + (B.x - A.x) * p.k
      const y = A.y + (B.y - A.y) * p.k
      ctx.strokeStyle = 'rgba(255,138,61,0.55)'
      ctx.beginPath()
      ctx.moveTo(A.x, A.y)
      ctx.lineTo(x, y)
      ctx.stroke()
      ctx.fillStyle = '#ffba78'
      ctx.beginPath()
      ctx.arc(x, y, 2.2, 0, Math.PI * 2)
      ctx.fill()
    }
    for (const layer of nodes)
      for (const n of layer) {
        ctx.fillStyle = '#10161b'
        ctx.strokeStyle = 'rgba(255,103,0,0.6)'
        ctx.beginPath()
        ctx.arc(n.x, n.y, 5, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
      }
    ctx.fillStyle = '#a9b3bb'
    ctx.font = '500 13px "Geist Mono", monospace'
    ctx.fillText(tr({ en: 'GR00T N1.7 · 3.5B', de: 'GR00T N1.7 · 3,5 Mrd.' }), 300, 62)
    // action chunk heat map 16 × 28
    const cx = 590
    const cy = 90
    const cw = 104
    const ch = 300
    for (let r = 0; r < 28; r++)
      for (let c = 0; c < 16; c++) {
        const v = 0.5 + 0.5 * Math.sin(t * 2 + c * 0.45 + r * 0.7 + chunk[r * 16 + c] * 3)
        const g = Math.round(40 + v * 180)
        ctx.fillStyle = r < 14 ? `rgba(255,${Math.round(103 + v * 60)},0,${0.15 + v * 0.75})` : `rgba(45,${g},191,${0.15 + v * 0.7})`
        ctx.fillRect(cx + (c * cw) / 16, cy + (r * ch) / 28, cw / 16 - 1, ch / 28 - 1)
      }
    ctx.fillStyle = '#89959e'
    ctx.fillText(tr({ en: 'action chunk', de: 'Aktions-Chunk' }), cx - 4, cy - 28)
    ctx.fillText('16 × 28', cx - 4, cy - 12)
    ctx.fillStyle = '#ff8a3d'
    ctx.fillText(tr({ en: 'arms 2×7', de: 'Arme 2×7' }), cx - 4, cy + ch + 22)
    ctx.fillStyle = '#5eead4'
    ctx.fillText('Dex3 2×7', cx - 4, cy + ch + 40)
    ctx.fillStyle = '#fbbf24'
    ctx.textAlign = 'right'
    ctx.fillText(tr({ en: 'CONCEPT', de: 'KONZEPT' }), W - 14, H - 14)
    ctx.textAlign = 'left'
  }
  frame.onload = () => draw(lastT)
  draw(0.6)
  onLangChange(() => draw(lastT))
  whileVisible(canvas, (_dt, t) => draw(t))
}

// ───────────────────────── training map + loss ─────────────────────────
export function initTraining() {
  const svg = document.querySelector<SVGSVGElement>('[data-map]')
  if (svg) {
    // equirectangular-ish crop of Europe: lon -10..32, lat 35..60
    const proj = (lon: number, lat: number) => [((lon + 10) / 42) * 640, ((60 - lat) / 25) * 400] as const
    // rough Europe land outline (lon, lat), only to make the dot grid read as a map
    const LAND: [number, number][][] = [
      [[-9.5, 37], [-9, 43], [-8, 43.7], [-2, 43.4], [-1.5, 46], [-4.5, 48.3], [-1.5, 48.7], [1.5, 50.9], [4, 51.5], [5, 53.3], [8.5, 53.6], [8.5, 55.5], [8.2, 57], [10.5, 57.7], [10.5, 54.5], [14, 54], [18, 54.8], [21, 55.5], [21, 57], [24, 57.5], [24, 59.4], [28, 59.5], [33, 60], [33, 46.5], [30, 45], [28.6, 43.5], [28, 41.5], [26, 40.8], [23.5, 40], [24, 38], [22, 36.5], [21, 38], [19.5, 40.5], [19.5, 42], [15.5, 44.5], [13.5, 45.6], [12.3, 45.3], [12.4, 44.2], [14, 42], [16, 41], [18.5, 40.2], [16.5, 38.5], [15.6, 38], [16, 39.5], [15.6, 40.1], [12, 41.8], [10.5, 43], [8.8, 44.4], [6.5, 43.1], [3.2, 43.2], [3, 42], [0.8, 41], [-0.3, 39.5], [0.2, 38.7], [-2, 36.7], [-5.6, 36], [-7.4, 37.2]],
      [[-5.5, 50], [1.5, 51.2], [1.7, 52.7], [0, 53.5], [-1.6, 55.6], [-2, 57.6], [-3.2, 58.6], [-5, 58.6], [-6.2, 56.8], [-5, 55], [-3, 54], [-4.5, 53.3], [-4.7, 52]],
      [[-10, 51.6], [-6, 52.2], [-6, 54], [-7.3, 55.3], [-10, 54.2]],
      [[5.5, 58], [7, 58], [8.2, 58.1], [10.5, 59.2], [11.2, 58.9], [12, 56.2], [12.9, 55.4], [14.3, 55.6], [16, 56.5], [16.6, 57.8], [18, 59.3], [19, 60.5], [5, 60.5]],
      [[12.4, 38], [15.6, 38.2], [15.1, 36.7]],
      [[8.4, 41], [9.8, 41], [9.6, 39], [8.4, 39]],
      [[-10, 34], [-6, 35.8], [-2, 35.1], [3, 36.8], [10, 37.3], [11.1, 34]],
      [[26, 40], [26.5, 41.2], [29, 41.2], [33, 41.8], [33, 36.2], [28, 36.6], [26.5, 38.5]],
    ]
    const inside = (x: number, y: number, poly: [number, number][]) => {
      let c = false
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i]
        const [xj, yj] = poly[j]
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c
      }
      return c
    }
    const g = svgEl('g', {}, svg)
    for (let lon = -10; lon <= 32; lon += 0.9)
      for (let lat = 35; lat <= 60; lat += 0.9) {
        const [x, y] = proj(lon, lat)
        const land = LAND.some((poly) => inside(lon, lat, poly))
        svgEl('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: land ? 1.6 : 0.7, class: land ? 'tk-map__dot tk-map__dot--land' : 'tk-map__dot' }, g)
      }
    const zema = proj(6.997, 49.234)
    const sofia = proj(23.322, 42.698)
    const mid = [(zema[0] + sofia[0]) / 2, Math.min(zema[1], sofia[1]) - 90]
    const d = `M${zema[0]},${zema[1]} Q${mid[0]},${mid[1]} ${sofia[0]},${sofia[1]}`
    svgEl('path', { d, class: 'tk-map__arc' }, svg)
    const up = svgEl('path', { d, class: 'tk-map__flow' }, svg)
    up.setAttribute('pathLength', '100')
    const down = svgEl('path', { d: `M${sofia[0]},${sofia[1]} Q${mid[0]},${mid[1] + 40} ${zema[0]},${zema[1]}`, class: 'tk-map__flow tk-map__flow--down' }, svg)
    down.setAttribute('pathLength', '100')
    const subs: SVGTextElement[] = []
    for (const [p, name, sub] of [[zema, 'ZeMA · Saarbrücken', { en: 'record · run', de: 'aufnehmen · ausführen' }], [sofia, 'Discoverer+ · Sofia', { en: 'EuroHPC AI Factory', de: 'EuroHPC AI Factory' }]] as const) {
      svgEl('circle', { cx: p[0], cy: p[1], r: 18, class: 'tk-map__ring' }, svg)
      svgEl('circle', { cx: p[0], cy: p[1], r: 5, class: 'tk-map__node' }, svg)
      const tx = svgEl('text', { x: p[0] + (p === zema ? -10 : 12), y: p[1] + 34, class: 'tk-map__label', 'text-anchor': p === zema ? 'start' : 'end' }, svg)
      tx.textContent = name
      const ts = svgEl('text', { x: p[0] + (p === zema ? -10 : 12), y: p[1] + 50, class: 'tk-map__sub', 'text-anchor': p === zema ? 'start' : 'end' }, svg)
      ts.textContent = tr(sub)
      subs.push(ts)
    }
    // great-circle distance (haversine)
    const R = 6371
    const rad = Math.PI / 180
    const dLat = (42.698 - 49.234) * rad
    const dLon = (23.322 - 6.997) * rad
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(49.234 * rad) * Math.cos(42.698 * rad) * Math.sin(dLon / 2) ** 2
    const km = Math.round((2 * R * Math.asin(Math.sqrt(a))) / 10) * 10
    const kt = svgEl('text', { x: mid[0], y: mid[1] + 36, class: 'tk-map__km', 'text-anchor': 'middle' }, svg)
    kt.textContent = `≈ ${fmt(km)} km`
    const pk1 = svgEl('text', { x: mid[0] - 70, y: mid[1] + 6, class: 'tk-map__pkt' }, svg)
    const pkText = () => {
      pk1.textContent = tr({ en: '↗ 200 eps · 479 MB', de: '↗ 200 Ep. · 479 MB' })
      pk2.textContent = tr({ en: '↙ checkpoint 34 GB', de: '↙ Checkpoint 34 GB' })
    }
    const pk2 = svgEl('text', { x: mid[0] - 40, y: mid[1] + 92, class: 'tk-map__pkt tk-map__pkt--down' }, svg)
    pkText()
    onLangChange(() => {
      kt.textContent = `≈ ${fmt(km)} km`
      pkText()
      subs[0].textContent = tr({ en: 'record · run', de: 'aufnehmen · ausführen' })
    })
  }
  const loss = document.querySelector<SVGSVGElement>('[data-loss]')
  if (loss) {
    const W = 400
    const H = 150
    for (let i = 0; i <= 4; i++) svgEl('line', { x1: 30, x2: W - 6, y1: 12 + i * 30, y2: 12 + i * 30, class: 'tk-loss__grid' }, loss)
    // illustrative decay between the measured endpoints 1.188 (step 0) and ≈0.040 (step 4,000)
    const pts: string[] = []
    for (let i = 0; i <= 80; i++) {
      const s = i / 80
      const v = 0.04 + (1.188 - 0.04) * Math.exp(-s * 7.5) + (i > 0 && i < 80 ? Math.sin(i * 2.7) * 0.012 * (1 - s) : 0)
      pts.push(`${(30 + s * (W - 40)).toFixed(1)},${(132 - (v / 1.2) * 120).toFixed(1)}`)
    }
    const path = svgEl('polyline', { points: pts.join(' '), class: 'tk-loss__line' }, loss)
    path.setAttribute('pathLength', '100')
    const ax = svgEl('text', { x: 30, y: H - 2, class: 'tk-loss__ax' }, loss)
    ax.textContent = tr({ en: 'step 0', de: 'Schritt 0' })
    const ax2 = svgEl('text', { x: W - 6, y: H - 2, class: 'tk-loss__ax', 'text-anchor': 'end' }, loss)
    ax2.textContent = fmt(4000)
    onLangChange(() => {
      ax.textContent = tr({ en: 'step 0', de: 'Schritt 0' })
      ax2.textContent = fmt(4000)
    })
    svgEl('circle', { cx: 30, cy: (132 - (1.188 / 1.2) * 120).toFixed(1), r: 4, class: 'tk-loss__pt' }, loss)
    svgEl('circle', { cx: W - 10, cy: (132 - (0.04 / 1.2) * 120).toFixed(1), r: 4, class: 'tk-loss__pt' }, loss)
    ScrollTrigger.create({ trigger: loss, start: 'top 85%', once: true, onEnter: () => loss.classList.add('is-on') })
    if (reduced) loss.classList.add('is-on')
  }
}

// ───────────────────────── model bars, v2d bars, gauge ─────────────────────────
export function initBars() {
  document.querySelectorAll<HTMLElement>('[data-models] .tk-model').forEach((m) => {
    m.style.setProperty('--v', Number(m.dataset.val) + '%')
    const own = m.querySelector<HTMLElement>('[data-own]')
    if (own) own.style.setProperty('--o', Number(own.dataset.own) + '%')
  })
  const groups = ['[data-models]', '.tk-v2d__bars', '.tk-var__bars']
  for (const sel of groups) {
    const el = document.querySelector(sel)
    if (!el) continue
    if (reduced) el.classList.add('is-on')
    else ScrollTrigger.create({ trigger: el, start: 'top 85%', once: true, onEnter: () => el.classList.add('is-on') })
  }
  const gauge = document.querySelector<SVGSVGElement>('[data-gauge]')
  if (gauge) {
    const bar = gauge.querySelector<SVGCircleElement>('[data-gauge-bar]')!
    const C = 2 * Math.PI * 84
    bar.style.strokeDasharray = `${C}`
    bar.style.strokeDashoffset = `${C}`
    const fill = () => (bar.style.strokeDashoffset = `${C * (1 - 0.76)}`)
    if (reduced) fill()
    else ScrollTrigger.create({ trigger: gauge, start: 'top 85%', once: true, onEnter: fill })
  }
  // payback toggle (assumed economics from the quick check)
  const pay = document.querySelector<HTMLElement>('[data-payback]')
  document.querySelectorAll<HTMLButtonElement>('[data-fte]').forEach((b) =>
    b.addEventListener('click', () => {
      document.querySelectorAll('[data-fte]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)))
      const target = b.dataset.fte === '1.5' ? 15.5 : 24.8
      const o = { v: Number(pay!.dataset.v || 24.8) }
      gsap.to(o, { v: target, duration: reduced ? 0 : 0.8, ease: 'power3.out', onUpdate: () => (pay!.textContent = fmt(o.v, 1)) })
      pay!.dataset.v = String(target)
      pay!.closest('.tk-biz__pay')?.classList.toggle('is-good', target < 20)
    }),
  )
  if (pay) {
    const renderPay = () => (pay.textContent = fmt(Number(pay.dataset.v || 24.8), 1)) // DE: 24,8
    renderPay()
    onLangChange(renderPay)
  }
}

// ───────────────────────── before / after + filmstrip ─────────────────────────
export function initBeforeAfter() {
  document.querySelectorAll<HTMLElement>('[data-ba]').forEach((ba) => {
    const r = ba.querySelector<HTMLInputElement>('[data-ba-range]')!
    const set = () => {
      ba.style.setProperty('--ba', r.value + '%')
      ba.style.setProperty('--ba-n', r.value) // the handle's transform (page.css)
      r.setAttribute('aria-valuetext', `${Math.round(Number(r.value))} %`) // "50 %" instead of a bare number
    }
    r.addEventListener('input', set)
    set()
    if (!reduced)
      ScrollTrigger.create({
        trigger: ba, start: 'top 75%', once: true,
        onEnter: () => {
          const o = { v: 85 }
          gsap.to(o, { v: 50, duration: 1.6, ease: 'power3.inOut', onUpdate: () => ((r.value = String(o.v)), set()) })
        },
      })
  })
  const strip = document.querySelector<HTMLElement>('[data-strip]')
  if (strip) {
    let down = false
    let sx = 0
    let sl = 0
    strip.addEventListener('pointerdown', (e) => {
      down = true
      sx = e.clientX
      sl = strip.scrollLeft
      strip.setPointerCapture(e.pointerId)
      strip.classList.add('is-drag')
    })
    strip.addEventListener('pointermove', (e) => {
      if (down) strip.scrollLeft = sl - (e.clientX - sx)
    })
    const up = () => {
      down = false
      strip.classList.remove('is-drag')
    }
    strip.addEventListener('pointerup', up)
    strip.addEventListener('pointercancel', up)
    // "drag to scrub" only where there is something to scrub (on a wide screen the strip fits)
    const box = strip.closest<HTMLElement>('.tk-strip')
    const fits = () => box?.classList.toggle('is-static', strip.scrollWidth <= strip.clientWidth + 2)
    new ResizeObserver(fits).observe(strip)
    strip.querySelector('img')?.addEventListener('load', fits)
  }
}

// ───────────────────────── variance demo (side view) ─────────────────────────
export function initVariance() {
  const svg = document.querySelector<SVGSVGElement>('[data-var-svg]')
  if (!svg) return
  const refBar = document.querySelector<HTMLElement>('[data-var-ref]')!
  const ownBar = document.querySelector<HTMLElement>('[data-var-own]')!
  const refV = document.querySelector<HTMLElement>('[data-var-ref-v]')!
  const ownV = document.querySelector<HTMLElement>('[data-var-own-v]')!
  const verdict = document.querySelector<HTMLElement>('[data-var-verdict]')!
  const wrap = svg.closest('.tk-var')!
  // static scene
  svgEl('line', { x1: 0, x2: 520, y1: 300, y2: 300, class: 'tk-var__floor' }, svg)
  const table = svgEl('g', { class: 'tk-var__table' }, svg)
  svgEl('rect', { x: 200, y: 200, width: 300, height: 10, rx: 2, class: 'tk-var__top' }, table)
  svgEl('rect', { x: 215, y: 210, width: 8, height: 90, class: 'tk-var__leg' }, table)
  svgEl('rect', { x: 477, y: 210, width: 8, height: 90, class: 'tk-var__leg' }, table)
  svgEl('rect', { x: 250, y: 194, width: 90, height: 6, rx: 1, class: 'tk-var__plate' }, table)
  svgEl('rect', { x: 370, y: 140, width: 110, height: 60, rx: 3, class: 'tk-var__crate' }, table)
  // robot silhouette (schematic)
  const bot = svgEl('g', { class: 'tk-var__bot' }, svg)
  svgEl('rect', { x: 92, y: 96, width: 54, height: 92, rx: 16 }, bot)
  svgEl('circle', { cx: 119, cy: 72, r: 20 }, bot)
  svgEl('rect', { x: 100, y: 188, width: 14, height: 112, rx: 6 }, bot)
  svgEl('rect', { x: 124, y: 188, width: 14, height: 112, rx: 6 }, bot)
  // camera ray
  svgEl('path', { d: 'M132,70 L300,190 L240,196 Z', class: 'tk-var__ray' }, svg)
  // learned path (fixed in robot space) and target marker
  const pathD = 'M146,130 C190,110 240,150 268,191'
  svgEl('path', { d: pathD, class: 'tk-var__path' }, svg)
  const hand = svgEl('circle', { cx: 268, cy: 191, r: 7, class: 'tk-var__hand' }, svg)
  const lamp = svgEl('g', { class: 'tk-var__lamp' }, svg)
  svgEl('line', { x1: 330, y1: 0, x2: 330, y2: 40 }, lamp)
  svgEl('path', { d: 'M310,40 L350,40 L340,54 L320,54 Z' }, lamp)
  svgEl('path', { d: 'M320,54 L260,190 L400,190 L340,54 Z', class: 'tk-var__glow' }, lamp)
  // under the raised table top, between the legs (at x 282 / y 164 it ran across the crate outline)
  const miss = svgEl('text', { x: 240, y: 234, class: 'tk-var__miss', 'text-anchor': 'start' }, svg)
  const renderMiss = () => (miss.textContent = tr({ en: 'MISS · 4 cm', de: 'VERFEHLT · 4 cm' }))
  renderMiss()
  onLangChange(renderMiss)
  // the dimension rides with the table, under its top, left of the far leg
  const dim = svgEl('text', { x: 470, y: 228, class: 'tk-var__dim', 'text-anchor': 'end' }, table)
  dim.textContent = '↑ +4 cm'
  const set = (scene: 'v16' | 's01') => {
    const v = APPLE[scene]
    wrap.classList.toggle('is-s01', scene === 's01')
    refBar.style.setProperty('--v', v.ref + '%')
    ownBar.style.setProperty('--v', v.own + '%')
    refV.textContent = v.ref + ' %'
    ownV.textContent = v.own + ' %'
    gsap.to(table, { y: scene === 's01' ? -14 : 0, duration: reduced ? 0 : 0.8, ease: 'power3.inOut' })
    hand.setAttribute('class', 'tk-var__hand' + (scene === 's01' ? ' is-miss' : ''))
    verdict.classList.toggle('is-on', scene === 's01')
    document.querySelectorAll('[data-scene]').forEach((x) => x.setAttribute('aria-pressed', String((x as HTMLElement).dataset.scene === scene)))
  }
  let touched = false
  document.querySelectorAll<HTMLButtonElement>('[data-scene]').forEach((b) =>
    b.addEventListener('click', () => {
      touched = true
      set(b.dataset.scene as 'v16' | 's01')
    }),
  )
  set('v16')
  // one unprompted demo once the figure is in view: the calibrated scene reads first, then the table rises and
  // the lamp comes on, so the drop is seen without a click (a presenter stop otherwise showed a still)
  if (!reduced) ScrollTrigger.create({ trigger: wrap, start: 'top 45%', once: true, onEnter: () => gsap.delayedCall(2.2, () => !touched && set('s01')) })
}

// ───────────────────────── reliability clock ─────────────────────────
export function initReliability() {
  const svg = document.querySelector<SVGSVGElement>('[data-clock]')
  if (!svg) return
  const range = document.querySelector<HTMLInputElement>('[data-rel-range]')!
  const count = document.querySelector<HTMLElement>('[data-rel-count]')!
  const rateEl = document.querySelector<HTMLElement>('[data-rel-rate]')!
  const every = document.querySelector<HTMLElement>('[data-rel-every]')!
  const RATES = [0.6, 0.9, 0.99, 0.999]
  const PICKS = 400 // per 8 h shift (interim report: 90 % → 40 interventions)
  const cx = 150
  const cy = 150
  svgEl('circle', { cx, cy, r: 128, class: 'tk-clock__face' }, svg)
  for (let h = 0; h < 8; h++) {
    const a = (h / 8) * Math.PI * 2 - Math.PI / 2
    svgEl('line', { x1: cx + Math.cos(a) * 118, y1: cy + Math.sin(a) * 118, x2: cx + Math.cos(a) * 132, y2: cy + Math.sin(a) * 132, class: 'tk-clock__tick' }, svg)
    const tx = svgEl('text', { x: cx + Math.cos(a) * 104, y: cy + Math.sin(a) * 104 + 4, class: 'tk-clock__h', 'text-anchor': 'middle' }, svg)
    tx.textContent = `${h}h`
  }
  const flags = svgEl('g', {}, svg)
  // the sweep hand is an outer segment (r 72 → 120): from the centre it crossed the big number ('160', '< 1')
  const hand = svgEl('line', { x1: cx, y1: cy - 72, x2: cx, y2: cy - 120, class: 'tk-clock__hand' }, svg)
  let n = 40
  const render = () => {
    flags.innerHTML = ''
    const shown = Math.max(n, 0)
    const k = Math.min(shown, 160)
    for (let i = 0; i < Math.ceil(k); i++) {
      const a = ((i + 0.5) / Math.max(1, k)) * Math.PI * 2 - Math.PI / 2
      const r1 = 132
      const r2 = 132 + 10 + (i % 2) * 5
      svgEl('line', { x1: cx + Math.cos(a) * r1, y1: cy + Math.sin(a) * r1, x2: cx + Math.cos(a) * r2, y2: cy + Math.sin(a) * r2, class: 'tk-clock__flag' + (shown < 1 ? ' is-faint' : '') }, flags)
    }
  }
  const set = () => {
    const p = RATES[Number(range.value)]
    n = PICKS * (1 - p)
    count.textContent = n < 1 ? '< 1' : fmt(Math.round(n))
    rateEl.textContent = (p * 100).toLocaleString(getLang() === 'de' ? 'de-DE' : 'en-US', { maximumFractionDigits: 1 }) + ' %'
    const mins = 480 / n
    every.textContent = n < 1
      ? tr({ en: 'less than one per shift', de: 'weniger als einer pro Schicht' })
      : tr({ en: `one every ${fmt(mins, mins < 10 ? 0 : 0)} min`, de: `einer alle ${fmt(mins, 0)} min` })
    svg.classList.toggle('is-good', p >= 0.99)
    // the payoff (less than one intervention per shift) lands in teal: number, line and clock face
    svg.closest('.tk-rel')?.classList.toggle('is-best', n < 1)
    range.setAttribute('aria-valuetext', `${rateEl.textContent} · ${every.textContent}`)
    render()
  }
  range.addEventListener('input', set)
  onLangChange(set)
  // animated: the clock waits on 60 % (a full ring of red flags) for its sweep; reduced motion keeps the 90 % still
  if (!reduced) range.value = '0'
  set()
  // One unprompted sweep 60 → 90 → 99 → 99.9 %, owned by the reliability stop: it starts only once the clock is
  // (almost) fully on screen, not when its top peeks in at the bottom of the variance stop (the presenter then
  // landed on a finished "< 1"). It holds on the red ring, then on the 40 interventions at 90 %, then the flags thin
  // out to less than one teal mark. Any touch on the slider stops it for good; never under reduced motion.
  let touched = false
  const stop = () => {
    touched = true
    sweep.forEach((d) => d.kill())
  }
  const sweep: gsap.core.Tween[] = []
  ;(['pointerdown', 'keydown', 'input'] as const).forEach((ev) => range.addEventListener(ev, stop))
  if (!reduced) {
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting || e.intersectionRatio < 0.85) return
        io.disconnect()
        if (touched) return
        // [rate index, at s]: 60 % holds 1.2 s, 90 % (40 flags) 1.5 s, 99 % 1.2 s, then 99.9 %
        ;([[1, 1.2], [2, 2.7], [3, 3.9]] as const).forEach(([i, at]) =>
          sweep.push(
            gsap.delayedCall(at, () => {
              if (touched) return
              range.value = String(i)
              set()
            }),
          ),
        )
      },
      { threshold: [0.85, 1] },
    )
    io.observe(svg) // the clock itself (on phones it sits below the copy)
  }
  whileVisible(svg, (_dt, t) => {
    const a = ((t % 12) / 12) * Math.PI * 2 - Math.PI / 2
    hand.setAttribute('x1', String(cx + Math.cos(a) * 72))
    hand.setAttribute('y1', String(cy + Math.sin(a) * 72))
    hand.setAttribute('x2', String(cx + Math.cos(a) * 120))
    hand.setAttribute('y2', String(cy + Math.sin(a) * 120))
  })
}

// ───────────────────────── status timeline: draw the step to come ─────────────────────────
/** once the 'next' item is fully on screen, the orange segment to it draws and its ring pulses once (page.css) */
export function initStatus() {
  const list = document.querySelector<HTMLElement>('.tk-status')
  const next = list?.querySelector<HTMLElement>('.tk-status__item.is-next')
  if (!list || !next) return
  const io = new IntersectionObserver(
    ([e]) => {
      if (!e.isIntersecting) return
      io.disconnect()
      list.classList.add('is-drawn')
    },
    { rootMargin: '0px 0px -12% 0px', threshold: 1 },
  )
  io.observe(next)
}
