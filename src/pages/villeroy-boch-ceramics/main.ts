// UC-02 entry. Owner: UC-02 page agent.
// "The Touch Test": interactive 3D demonstrator with the real G1 + Dex3 (illustrative motion), scroll-synced walkthrough,
// the staged verdict (mm vs cm → BLOCKED → decision), and 2D widgets (tactile explorer, model diagram, decision flow,
// leak-detection card).
import { initSite, getLang, onLangChange, gsap, ScrollTrigger, isPresenting } from '../../shared'
import type { HeroPlayer } from './player'
import { initMagnetic, initSpotlight, initInView, initTactileExplorer, initLeak, initNet, initDecide } from './widgets'
import { initVerdict } from './verdict'
import { initPrompt } from './prompt'
import { initRoad } from './road'
import './page.css'

// site chrome (nav, language, reveals) first; three.js and the 3D player load afterwards as a separate chunk
initSite()

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)

// Scroll reveals: the shared tween ends with clearProps dropping the transform. When the page scrolled during the
// reveal, Chrome reports that as a layout shift of the revealed text (nothing moves on screen): ≈ 0.02–0.08 per
// section on phones in German, CLS 0.28 for one pass through the page. Same motion here, ending on an identity
// transform instead (none of these blocks has a hover transform that an inline transform could override).
// Shared fix (motion.ts initReveals): drop 'transform' from clearProps. Not yet started tweens only.
const REVEAL_FROM: Record<string, gsap.TweenVars> = {
  up: { y: 40, opacity: 0 },
  fade: { opacity: 0 },
  blur: { y: 24, opacity: 0, filter: 'blur(10px)' },
  left: { x: -48, opacity: 0 },
  right: { x: 48, opacity: 0 },
  scale: { scale: 0.94, opacity: 0 },
}
document.querySelectorAll<HTMLElement>('[data-reveal]').forEach((el) => {
  const tws = gsap.getTweensOf(el)
  if (!tws.length || tws.some((tw) => tw.progress() > 0 || tw.isActive())) return // reduced motion / already running
  tws.forEach((tw) => {
    tw.scrollTrigger?.kill()
    tw.kill()
  })
  const kind = el.dataset.reveal || 'up'
  gsap.fromTo(el, REVEAL_FROM[kind] ?? REVEAL_FROM.up, {
    x: 0, y: 0, scale: 1, opacity: 1, ...(kind === 'blur' ? { filter: 'blur(0px)', clearProps: 'filter' } : {}),
    duration: 1, ease: 'expo.out', delay: Number(el.dataset.revealDelay || 0),
    scrollTrigger: { trigger: el, start: 'top 95%', once: true },
    onStart: () => el.classList.add('is-revealed'),
  })
})

// count-ups: reserve the final width, so a unit next to a counting number does not slide (layout shift)
const countBoxes = () =>
  document.querySelectorAll<HTMLElement>('[data-count-to]').forEach((el) => {
    const d = Number(el.dataset.countDecimals || 0)
    const n = Number(el.dataset.countTo).toLocaleString(getLang() === 'de' ? 'de-DE' : 'en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
    const now = el.textContent
    el.style.minWidth = ''
    el.textContent = `${el.dataset.countPrefix || ''}${n}${el.dataset.countSuffix || ''}`
    const w = el.getBoundingClientRect().width
    el.textContent = now
    if (w) el.style.minWidth = `${Math.ceil(w)}px`
  })
countBoxes()
document.fonts?.ready.then(countBoxes)
onLangChange(countBoxes)
// ... and start counting as soon as a number enters the screen (the shared trigger waits for the bottom tenth), so a
// presenter jump never lands on a row of "0" at the bottom edge
for (const st of ScrollTrigger.getAll()) {
  const el = st.trigger as HTMLElement | undefined
  if (!el?.matches?.('[data-count-to]') || !st.animation || st.animation.progress() > 0) continue
  ScrollTrigger.create({ trigger: el, start: 'top bottom', once: true, onEnter: () => st.animation?.play() })
}

// Presenter mode (PageDown): the big interactive blocks get a stop of their own, centred in the screen below the
// presenter pill. A block taller than the screen gets two stops (its top, then its bottom), so nothing important is
// cut at the bottom edge (the 10.12. card of the timeline was). Offsets are fractions of the viewport height
// (present.ts), recomputed on every resize.
/** [block, last block that belongs to the same picture (default: the block itself)] */
const CENTRED: [block: string, through?: string][] = [
  ['.uc2-kpis'], ['.uc2-evolution'], ['.uc2-leak'], ['[data-vd-decide]'], ['.uc2-tactile'], ['.uc2-facts'], ['.uc2-net'],
  // the simulation note belongs to the evidence cards; the share row closes the quote
  // the compare row shares the results head's picture when both fit (GROUPS), else it gets its own
  ['.uc2-compare'], ['.uc2-evidence', '.uc2-evidence__note'], ['.uc2-verdictq', '.uc2-share-row'], ['[data-decide]'], ['.uc2-cta'],
  // the facts strip and the target KPIs: one picture of their own after the model diagram (PageDown jumped over them)
  ['.uc2-strip', '.uc2-targets'],
]
/** a section whose own stop frames its first blocks as one picture when they fit (the statement with its KPI row,
 *  the hardware head with its facts); the block that then shares the picture gives up its own stop */
const GROUPS: [section: string, first: string, last: string, merge?: boolean][] = [
  ['#intro', '.uc2-statement__grid', '.uc2-kpis'],
  ['#problem', '.section__head', '.grid--3'],
  ['#blocked', '.section__head', '.uc2-facts'],
  // the model diagram fills a screen on its own: when the head does not fit with it, the section's stop is the
  // diagram's stop (merge), instead of a headline alone on a half-empty screen
  ['#data', '.section__head', '.uc2-net', true],
  ['#results', '.section__head', '.uc2-compare'],
  // the outlook: head, the four steps after 10.12. and the follow-up note as one picture
  ['#next', '.section__head', '.uc2-follow'],
]
/** top band kept free for the presenter pill, as a fraction of the viewport height */
const PILL = 0.065
const docY = (el: Element, edge: 'top' | 'bottom') => el.getBoundingClientRect()[edge] + scrollY
/** where the screen's top edge goes (document y) to centre [top, bottom] below the pill */
const centredView = (top: number, bottom: number) => {
  const vh = innerHeight
  const free = vh * (1 - PILL)
  const h = bottom - top
  return h <= free ? top - vh * PILL - (free - h) / 2 : top - (vh - h) / 2
}
const setStop = (el: HTMLElement, offset: number | null, stops?: string) => {
  if (stops) {
    el.dataset.presentStops = stops
    delete el.dataset.presentOffset
  } else {
    delete el.dataset.presentStops
    if (offset === null) delete el.dataset.presentOffset
    else el.dataset.presentOffset = offset.toFixed(3)
  }
}
const centreStops = () => {
  const vh = innerHeight
  const shared = new Set<Element>()
  const merges: [section: HTMLElement, block: HTMLElement][] = []
  for (const [sec, a, b, merge] of GROUPS) {
    const s = document.querySelector<HTMLElement>(sec)
    const first = s?.querySelector(a)
    const last = s?.querySelector(b)
    if (!s || !first || !last) continue
    const top = docY(s, 'top')
    const fits = docY(last, 'bottom') - docY(first, 'top') <= vh * (1 - PILL) * 0.98
    // centre both blocks when they fit, else the first one; never above the section's own top (the hero's player bar,
    // or the verdict's last row, would peek in)
    const view = Math.max(top, centredView(docY(first, 'top'), docY(fits ? last : first, 'bottom')))
    setStop(s, (view - top) / vh)
    if (fits) shared.add(last)
    else if (merge) merges.push([s, last as HTMLElement])
  }
  CENTRED.forEach(([sel, thru]) =>
    document.querySelectorAll<HTMLElement>(sel).forEach((el) => {
      const end = (thru && el.parentElement?.querySelector<HTMLElement>(`:scope > ${thru}`)) || el
      const was = `${el.style.marginTop}|${end.style.marginBottom}`
      el.style.marginTop = end.style.marginBottom = ''
      // a margin that is dropped (presenter mode left) moves the page as well
      queueMicrotask(() => { if (`${el.style.marginTop}|${end.style.marginBottom}` !== was) moved = true })
      if (shared.has(el)) {
        delete el.dataset.presentStop
        setStop(el, null)
        return
      }
      el.dataset.presentStop = ''
      // layout height from the block's top to the end of its picture (offsets ignore reveal transforms)
      const h = end === el ? el.offsetHeight : layoutY(end) + end.offsetHeight - layoutY(el)
      const span = el.offsetHeight - vh
      if (end === el && span > vh * 0.12) {
        // taller than the screen: its top (a slim margin below the pill), then its bottom (a small margin above the edge)
        setStop(el, null, `${(-(vh * PILL) / span).toFixed(3)},${(1 + (vh * 0.05) / span).toFixed(3)}`)
      } else {
        const top = docY(el, 'top')
        const view = centredView(top, top + h)
        setStop(el, (view - top) / vh)
        clearAbove(el, top - view)
        clearBelow(end, view + vh - (top + h))
        clearSectionStop(el)
      }
    }),
  )
  // merged sections land on their block's stop (presentStops drops the duplicate); the block's margins are final here
  for (const [s, el] of merges) {
    const off = Number(el.dataset.presentOffset)
    if (!Number.isFinite(off) || el.dataset.presentStops) continue
    setStop(s, (docY(el, 'top') + off * vh - docY(s, 'top')) / vh)
  }
  stepStops(vh)
  howStop(vh)
  queueMicrotask(() => {
    if (!moved) return
    moved = false
    clearTimeout(refreshT)
    refreshT = window.setTimeout(() => ScrollTrigger.refresh(), 150)
  })
}
/**
 * Scrolly steps 01–07, presenter mode: the previous step's card peeked in at the top edge (step 07, whose stop sits
 * lower to frame the stage). Each step's stop moves down until the card above is off screen. Step 00: howStop.
 */
const stepStops = (vh: number) => {
  const steps = Array.from(document.querySelectorAll<HTMLElement>('#how .uc2-step'))
  steps.forEach((el, i) => {
    el.dataset.offset0 ??= el.dataset.presentOffset ?? '0'
    if (i === 0) return
    let off = Number(el.dataset.offset0)
    const prev = steps[i - 1].querySelector<HTMLElement>('.uc2-step__card')
    if (isPresenting() && prev) {
      const top = layoutY(el)
      const below = layoutY(prev) + prev.offsetHeight + 12
      if (below > top + off * vh) off = (below - top) / vh
    }
    el.dataset.presentOffset = off.toFixed(3)
  })
}
/**
 * "How it works": the section's own stop showed the head with the 3D stage cut in half at the bottom edge, and the
 * next stop (step 00) sliced the lead's last line at the top. Both are one stop now: the stage right below the
 * presenter pill, the head fully above the screen (the stage and the head do not fit on one screen together).
 */
const howStop = (vh: number) => {
  const how = document.querySelector<HTMLElement>('#how')
  const head = how?.querySelector<HTMLElement>(':scope > .container > .section__head')
  const step0 = how?.querySelector<HTMLElement>('.uc2-step')
  const vis = how?.querySelector<HTMLElement>('.uc2-scrolly__visual')
  if (!how || !head || !step0 || !vis) return
  if (!isPresenting()) {
    delete how.dataset.presentOffset
    step0.dataset.presentOffset = '-0.1'
    return
  }
  // the stage starts where step 00 starts (same grid row); measured on the step, the stage may be stuck (sticky)
  const top0 = docY(step0, 'top')
  // layout box of the head (its lead may still carry the reveal offset)
  let view = Math.max(layoutY(head) + head.offsetHeight + 2, top0 - vh * PILL - 4)
  if (top0 + vis.offsetHeight > view + vh) view = Math.max(top0 - vh * PILL, top0 + vis.offsetHeight - vh + 2)
  step0.dataset.presentOffset = ((view - top0) / vh).toFixed(3)
  how.dataset.presentOffset = ((view - docY(how, 'top')) / vh).toFixed(3)
}
/**
 * Presenter mode only: a centred block keeps its neighbours off screen at its stop. The margin above (below) grows to
 * at least the distance from the block to the screen's top (bottom) edge, so no cut lines of the previous or next block
 * show (the facts above the tactile hand, the compare row above the evidence cards, the partner head below the
 * invitation). The extra space only shows while the page travels between two stops.
 */
let moved = false
let refreshT = 0
/** document y of the layout box (offsets ignore the reveal transforms) */
const layoutY = (el: HTMLElement) => {
  let y = 0
  for (let e: HTMLElement | null = el; e; e = e.offsetParent as HTMLElement | null) y += e.offsetTop
  return y
}
/** grow one margin of `el` until `gap()` is at least `need` (sibling margins collapse, so the second try sets it whole) */
const grow = (el: HTMLElement, side: 'marginTop' | 'marginBottom', need: number, gap: () => number) => {
  const g = gap()
  if (need <= g + 4) return
  const own = parseFloat(getComputedStyle(el)[side]) || 0
  el.style[side] = `${Math.ceil(own + need - g + 8)}px`
  if (gap() < need) el.style[side] = `${Math.ceil(need + 8)}px`
  moved = true
}
const clearAbove = (el: HTMLElement, need: number) => {
  const prev = el.previousElementSibling as HTMLElement | null
  if (!isPresenting() || !prev || need <= 0) return
  grow(el, 'marginTop', need, () => layoutY(el) - (layoutY(prev) + prev.offsetHeight))
}
/** a block that the picture of its section's own stop would cut at the bottom edge moves fully below it (the EN
 *  "What's next" head is a line shorter, and the decision card's top peeked in under it) */
const clearSectionStop = (el: HTMLElement) => {
  const sec = el.closest<HTMLElement>('main > section')
  if (!isPresenting() || !sec) return
  const edge = docY(sec, 'top') + (Number(sec.dataset.presentOffset) || 0) * innerHeight + innerHeight
  const top = docY(el, 'top')
  if (top < edge && top + el.offsetHeight > edge) grow(el, 'marginTop', 0, () => docY(el, 'top') - edge)
}
const clearBelow = (el: HTMLElement, need: number) => {
  if (!isPresenting() || need <= 0) return
  // the next content: the next sibling, or the next section's content (its top padding is empty background)
  let n: HTMLElement = el
  while (!n.nextElementSibling && n.parentElement && n.parentElement.tagName !== 'MAIN') n = n.parentElement
  const next = n.nextElementSibling as HTMLElement | null
  if (!next) return
  const pad = n === el ? 0 : parseFloat(getComputedStyle(next).paddingTop) || 0
  grow(el, 'marginBottom', need, () => layoutY(next) + pad - (layoutY(el) + el.offsetHeight))
}
centreStops()
document.addEventListener('hnna:presentchange', () => requestAnimationFrame(centreStops))
// one pass per frame, and only when an observed block really changed height: centreStops changes margins, and
// re-running it inside the observer's own callback fired "ResizeObserver loop completed with undelivered notifications"
const roH = new WeakMap<Element, number>()
let roRaf = 0
const stopRO = new ResizeObserver((entries) => {
  let changed = false
  for (const e of entries) {
    const h = Math.round((e.target as HTMLElement).offsetHeight)
    if (roH.get(e.target) !== h) changed = true
    roH.set(e.target, h)
  }
  if (!changed || roRaf) return
  roRaf = requestAnimationFrame(() => {
    roRaf = 0
    centreStops()
  })
})
CENTRED.forEach(([sel]) => document.querySelectorAll(sel).forEach((el) => stopRO.observe(el)))
GROUPS.forEach(([sec]) => document.querySelectorAll(sec).forEach((el) => stopRO.observe(el)))
addEventListener('resize', centreStops)
document.fonts?.ready.then(centreStops)

// widgets first (cheap, no WebGL)
initMagnetic()
initSpotlight()
initInView('.uc2-compare, .uc2-bars, .uc2-steps')
const verdict = $('[data-verdict]')
if (verdict) initVerdict(verdict)
const tactile = $('.uc2-tactile')
if (tactile) initTactileExplorer(tactile)
const leak = $<HTMLCanvasElement>('[data-leak]')
if (leak) initLeak(leak)
const net = $('.uc2-net')
if (net) initNet(net)
const decide = $('[data-decide]')
if (decide) initDecide(decide)
const road = $('[data-road]')
if (road) initRoad(road)
const prompt = $('[data-typewriter]')
const promptStep = prompt?.closest<HTMLElement>('.uc2-step')
if (prompt && promptStep) initPrompt(prompt, promptStep)

// hero player
let hero: HeroPlayer | null = null
const heroEl = $('#demo')
const loadPlayer = () => import('./player')
const heroReady: Promise<HeroPlayer | null> = heroEl
  ? loadPlayer()
      .then((m) => m.mountHeroPlayer(heroEl))
      .then((p) => (hero = p))
      .catch((e) => {
        console.warn('[hnna] UC-02 hero player failed to load:', e)
        heroEl.classList.add('is-fallback')
        document.documentElement.classList.add('uc2-no3d')
        return null
      })
  : Promise.resolve(null)
document.querySelectorAll('[data-watch-future]').forEach((b) =>
  b.addEventListener('click', () => heroReady.then((p) => loadPlayer().then((m) => m.watchFuture(p ?? hero)))),
)

// scroll-synced walkthrough: second stage, mounted once the hero is ready and the section is near
const how = $('#how')
if (how) {
  const io = new IntersectionObserver(
    ([e]) => {
      if (!e.isIntersecting) return
      io.disconnect()
      heroReady.finally(() => import('./scrolly').then((m) => m.mountScrolly(how)))
    },
    { rootMargin: '900px 0px' },
  )
  io.observe(how)
}
