/**
 * Presenter mode: the site as a slide deck for a big screen / projector.
 *
 *   Toggle:  key P (no modifier), or ?present in the URL (?present=0 switches it off). The choice is kept for the
 *            browser tab (sessionStorage), so links to the other pages stay in presenter mode.
 *   Effect:  html.is-presenting -> bigger type (present.css), the header hides once you leave the top, scroll cue,
 *            floating share and [data-present-hide] elements are hidden, [data-present-only] elements show, a thin
 *            segmented progress rail runs along the top edge (one segment per stop), the "Presenter mode · 3/9 · P"
 *            pill shows for 3 s after switching on, the mouse cursor hides after 2.5 s without movement.
 *   Keys:    PageDown / Space / ArrowRight -> next stop, PageUp / Shift+Space / ArrowLeft -> previous stop
 *            (presentation clickers send PageDown/PageUp or the arrows). Smooth Lenis scroll, instant under reduced motion.
 *   Stops:   every `main > section` (also inside a GSAP .pin-spacer), plus any [data-present-stop] element, minus
 *            anything inside [data-present-skip]. Optional on a stop:
 *              data-present-offset="0.5"        land 0.5 viewport heights below its top
 *              data-present-stops="0,0.5,1"     several stops along a tall / pinned element (fractions of its scroll span)
 *            The top of the page is always reachable; the end of <main> (its bottom at the bottom of the screen) is
 *            the last stop unless the previous stop is less than 15 % of a viewport above it (same picture twice).
 *            The footer is never a stop (wheel / End still reach it).
 *   Language: key L (presenter mode only) switches DE <-> EN mid-talk and keeps the current stop on screen (the
 *            header with its language switch is hidden below the top of the page while presenting).
 *
 * The keys are left alone when another handler already used the event (defaultPrevented: the presenter handler runs
 * after every other keydown listener), in form fields, sliders, tabs, menus, focused videos / canvases / scrollers,
 * while html.is-immersive or fullscreen is on (UC-02 theatre, virtual-tour fullscreen), and the arrows also while the
 * pointer rests on a keyboard-driven 3D canvas (canvas[tabindex], e.g. the virtual tour) or inside [data-present-keys="off"].
 */
import { t, onLangChange, getLang, setLang } from './i18n'
import { lenis, ScrollTrigger } from './motion'
import { prefersReducedMotion } from './asset'

const KEY = 'hnna-present'
const root = document.documentElement
let indicator: HTMLElement | null = null
let pending: { y: number; timer: number } | null = null
let pointer: { x: number; y: number } | null = null

export const isPresenting = () => root.classList.contains('is-presenting')

/** Stop positions (document y, px), sorted, de-duplicated, the page end last. */
export function presentStops(): number[] {
  const max = Math.max(0, document.documentElement.scrollHeight - innerHeight)
  const els = new Set<HTMLElement>()
  document
    .querySelectorAll<HTMLElement>('main > section, main > .pin-spacer > section, [data-present-stop], [data-present-stops]')
    .forEach((el) => {
      if (!el.closest('[data-present-skip]') && el.getClientRects().length) els.add(el)
    })
  const ys: number[] = []
  for (const el of els) {
    // a pinned section is position:fixed while pinned: measure its spacer, which stays in the flow
    const box = el.parentElement?.classList.contains('pin-spacer') ? el.parentElement : el
    // a pending reveal (data-reveal="up" lowers a block by 40 px, stagger children by 32 px, until revealed) must not
    // move the stop: measure the settled position, so the screen does not land 40 px off once the block rises
    const tf = getComputedStyle(box).transform
    const top = box.getBoundingClientRect().top + scrollY - (tf && tf !== 'none' ? new DOMMatrixReadOnly(tf).m42 : 0)
    const fractions = el.dataset.presentStops
    if (fractions) {
      const span = Math.max(0, box.offsetHeight - innerHeight)
      for (const f of fractions.split(',').map(Number)) if (Number.isFinite(f)) ys.push(top + f * span)
    } else ys.push(top + (Number(el.dataset.presentOffset) || 0) * innerHeight)
  }
  const out: number[] = []
  for (const y of ys.map((v) => Math.round(Math.min(max, Math.max(0, v)))).sort((a, b) => a - b))
    if (!out.length || y - out[out.length - 1] > 24) out.push(y)
  // the top of the page is always reachable (pages without a `main > section`, e.g. 404, start lower)
  if (!out.length || out[0] > innerHeight * 0.25) out.unshift(0)
  // The talk ends on the page's own closing content, never on the footer's small print: the last stop is where
  // the bottom of <main> meets the bottom of the screen, whenever that is more than 15 % of a viewport below the
  // previous stop. (A bigger threshold dropped it when the closing block sat 200-500 px below the last section's
  // top, and the talk ended on cards cut by the bottom edge; below 15 % the two frames would look the same.)
  // The footer stays reachable by wheel, End or touch. A page with a single stop (404) still gets a second one.
  const last = out[out.length - 1]
  const main = document.querySelector('main')
  const end = main ? Math.round(Math.min(max, Math.max(0, main.getBoundingClientRect().bottom + scrollY - innerHeight))) : max
  if (end - last > innerHeight * 0.15) out.push(end)
  else if (out.length === 1 && max - last > 24) out.push(max)
  return out
}

const current = () => (pending ? pending.y : scrollY)

function go(dir: 1 | -1) {
  const stops = presentStops()
  const y0 = current()
  const target = dir > 0 ? stops.find((y) => y > y0 + 12) : [...stops].reverse().find((y) => y < y0 - 12)
  if (target === undefined) return false
  jump(target)
  return true
}

function jump(y: number, instant = false) {
  if (pending) clearTimeout(pending.timer)
  const reduced = prefersReducedMotion()
  const duration = 1.1
  pending = { y, timer: window.setTimeout(() => (pending = null), instant || reduced ? 50 : duration * 1000 + 150) }
  if (lenis && !reduced) lenis.scrollTo(y, { duration: instant ? 0 : duration, immediate: instant, easing: (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2), force: true })
  else window.scrollTo({ top: y, behavior: 'auto' })
}

// ───────── indicator: progress rail + intro pill ─────────
// The audience sees a thin segmented rail along the top edge (one hard-stop segment per stop, filled while the
// page travels to it). The text pill ("Presenter mode · 3/9 · P to exit") only shows for 3 s after the mode is
// switched on (P or ?present); after that it stays in the accessibility tree (role=status) but is invisible.
const L = {
  mode: { en: 'Presenter mode', de: 'Präsentationsmodus' },
  exit: { en: 'to exit', de: 'zum Beenden' },
  /** the language key L switches to */
  other: { en: 'Deutsch', de: 'English' },
}
let introTimer = 0
let rail: HTMLElement | null = null
let lastHtml = ''
let cache: { at: number; stops: number[] } | null = null
function renderIndicator() {
  if (!indicator) return
  // runs on scroll frames: reuse the stop positions for half a second instead of re-measuring every frame
  const now = performance.now()
  if (!cache || now - cache.at > 500) cache = { at: now, stops: presentStops() }
  const stops = cache.stops
  const y = current()
  let i = 0
  stops.forEach((s, k) => y >= s - 12 && (i = k))
  const html = `<span>${t(L.mode)}</span><span aria-hidden="true">·</span><span class="present-indicator__n">${i + 1}/${stops.length}</span><span aria-hidden="true">·</span><span><kbd>P</kbd> ${t(L.exit)}</span><span aria-hidden="true">·</span><span><kbd>L</kbd> ${t(L.other)}</span>`
  // only touch the live region when its text changes (scroll frames must not make screen readers repeat it)
  if (html !== lastHtml) indicator.innerHTML = lastHtml = html
  renderRail(stops)
}
/** Segment k fills while the page travels from stop k-1 to stop k (from the real scroll position, so it follows
 *  the Lenis jump; instant under reduced motion because the jump is). The segment in progress is the bright one. */
function renderRail(stops: number[]) {
  if (!rail) return
  if (rail.childElementCount !== stops.length) rail.innerHTML = '<i></i>'.repeat(stops.length)
  const y = scrollY
  let on = 0
  const fills = stops.map((b, k) => {
    if (k === 0) return 1
    const a = stops[k - 1]
    const f = Math.min(1, Math.max(0, (y - a) / Math.max(1, b - a - 8)))
    if (f > 0.02) on = k
    return f
  })
  fills.forEach((f, k) => {
    const seg = rail!.children[k] as HTMLElement
    seg.style.setProperty('--f', String(Math.round(f * 1000) / 1000))
    seg.classList.toggle('is-on', k === on)
  })
}
/** Show the full pill for 3 s (mode just switched on, or the language changed), then fade it out. */
function intro(ms = 3000) {
  if (!indicator) return
  indicator.classList.remove('is-compact')
  clearTimeout(introTimer)
  introTimer = window.setTimeout(() => indicator?.classList.add('is-compact'), ms)
}

/** Key L while presenting: DE <-> EN without leaving the slide. The text reflows (and page scripts re-centre their
 *  slides on the language change), so the stops move: land on the same stop again once the layout has settled. */
let langToken = 0
function switchLang() {
  const before = presentStops()
  const y0 = current()
  let idx = 0
  before.forEach((s, k) => y0 >= s - 12 && (idx = k))
  // between two stops (wheel): keep the distance to the stop above; on a stop: land exactly on it
  const offset = Math.abs(y0 - (before[idx] ?? 0)) > 24 ? y0 - (before[idx] ?? 0) : 0
  const token = ++langToken
  setLang(getLang() === 'de' ? 'en' : 'de')
  intro(1800)
  let landed = -1
  const settle = () => {
    // a newer switch, a key press or a wheel scroll since the first pass wins
    if (token !== langToken || pending || (landed >= 0 && Math.abs(scrollY - landed) > 2)) return
    cache = null
    const after = presentStops()
    if (after[idx] === undefined) return
    const y = Math.round(Math.min(Math.max(0, document.documentElement.scrollHeight - innerHeight), after[idx] + offset))
    if (Math.abs(y - scrollY) > 2) jump(y, true)
    landed = y
    renderIndicator()
  }
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      ScrollTrigger.refresh()
      lenis?.resize()
      settle()
      // late re-centring (fonts, ScrollTrigger refreshes triggered by the page): check once more
      window.setTimeout(settle, 400)
    }),
  )
}
let raf = 0
const onScroll = () => {
  if (!indicator || raf) return
  raf = requestAnimationFrame(() => {
    raf = 0
    renderIndicator()
  })
}

// ───────── idle cursor (projector) ─────────
let cursorTimer = 0
const onPointerMove = (e: PointerEvent) => {
  pointer = { x: e.clientX, y: e.clientY }
  if (!isPresenting()) return
  root.classList.remove('is-pointer-idle')
  clearTimeout(cursorTimer)
  if (e.pointerType === 'mouse') cursorTimer = window.setTimeout(() => isPresenting() && root.classList.add('is-pointer-idle'), 2500)
}

// ───────── on / off ─────────
export function setPresenting(on: boolean) {
  const was = isPresenting()
  try {
    on ? sessionStorage.setItem(KEY, '1') : sessionStorage.removeItem(KEY)
  } catch {}
  // drop ?present from the address bar when leaving, so a reload does not switch it back on
  const url = new URL(location.href)
  if (!on && url.searchParams.has('present')) {
    url.searchParams.delete('present')
    history.replaceState(history.state, '', url)
  }
  if (on === was) return apply()
  // keep the audience on the same stop while the type size (and so every position) changes
  const before = presentStops()
  let idx = 0
  before.forEach((s, k) => scrollY >= s - 12 && (idx = k))
  const offset = scrollY - (before[idx] ?? 0)
  root.classList.toggle('is-presenting', on)
  apply()
  if (on) intro()
  requestAnimationFrame(() => {
    ScrollTrigger.refresh()
    lenis?.resize()
    const after = presentStops()
    if (scrollY > 0 && after[idx] !== undefined) jump(after[idx] + (on ? 0 : offset), true)
  })
}

// The pointer rests on a keyboard-driven 3D stage: look through the whole stack under the pointer, because
// overlays (hotspots, labels, HUD) sit on top of the canvas.
const STAGE = 'canvas[tabindex], [data-present-keys="off"]'
function pointerOnWidget() {
  if (!pointer) return false
  return document.elementsFromPoint(pointer.x, pointer.y).some((el) => el.matches(STAGE) || !!el.closest(STAGE))
}

function apply() {
  const on = isPresenting()
  if (on && !indicator) {
    rail = document.createElement('div')
    rail.className = 'present-rail'
    rail.setAttribute('aria-hidden', 'true')
    indicator = document.createElement('div')
    indicator.className = 'present-indicator is-compact'
    indicator.setAttribute('role', 'status')
    document.body.append(rail, indicator)
    lastHtml = ''
    cache = null
    renderIndicator()
  } else if (!on && indicator) {
    clearTimeout(introTimer)
    indicator.remove()
    rail?.remove()
    indicator = rail = null
    root.classList.remove('is-pointer-idle')
  }
  document.dispatchEvent(new CustomEvent('hnna:presentchange', { detail: { on } }))
}

// ───────── keys ─────────
const FIELD = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]'
const WIDGET = '[role="slider"], [role="spinbutton"], [role="textbox"], [role="combobox"], [role="listbox"], [role="option"], [role="tab"], [role="tablist"], [role="menu"], [role="menuitem"], [role="radio"], [role="radiogroup"], [role="grid"], [role="tree"], [role="dialog"] *'

function focusBlocks(kind: 'page' | 'arrow' | 'space'): boolean {
  const a = document.activeElement as HTMLElement | null
  if (!a || a === document.body || a === root) return false
  if (a.closest(FIELD) || a.closest(WIDGET)) return true
  if (kind === 'page') return false
  if (a.closest('[data-present-keys="off"], video, audio, canvas')) return true
  // custom keyboard widgets: focusable non-link/button elements (reels, film strips, sliders) own their keys
  if (a.tabIndex >= 0 && !a.matches('a[href], button, summary')) return true
  // Space activates a focused link / button
  return kind === 'space' && a.matches('a[href], button, summary')
}

function onKey(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return
  const k = e.key
  if ((k === 'p' || k === 'P') && !e.shiftKey && !e.repeat) {
    if (focusBlocks('page')) return
    e.preventDefault()
    setPresenting(!isPresenting())
    return
  }
  if (!isPresenting()) return
  if ((k === 'l' || k === 'L') && !e.shiftKey && !e.repeat) {
    if (focusBlocks('page')) return
    e.preventDefault()
    switchLang()
    return
  }
  if (root.classList.contains('is-immersive') || document.fullscreenElement) return
  const space = k === ' ' || k === 'Spacebar'
  const arrow = k === 'ArrowRight' || k === 'ArrowLeft'
  const page = k === 'PageDown' || k === 'PageUp'
  if (!space && !arrow && !page) return
  if (e.shiftKey && !space) return
  if (focusBlocks(space ? 'space' : arrow ? 'arrow' : 'page')) return
  if (arrow && pointerOnWidget()) return
  const dir: 1 | -1 = k === 'PageUp' || k === 'ArrowLeft' || (space && e.shiftKey) ? -1 : 1
  e.preventDefault()
  go(dir)
}

let started = false
export function initPresenter() {
  if (started) return
  started = true
  // The head bootstrap already set html.is-presenting from ?present / sessionStorage (no layout jump on load).
  // Run after every other keydown listener: a capture listener on window queues a one-off bubble listener on window,
  // which is appended behind the page's own listeners, so `defaultPrevented` reflects what they did with the key.
  let late: ((e: KeyboardEvent) => void) | null = null
  addEventListener(
    'keydown',
    (e) => {
      if (late) removeEventListener('keydown', late)
      const handler = (ev: KeyboardEvent) => {
        removeEventListener('keydown', handler)
        if (late === handler) late = null
        if (ev === e) onKey(ev)
      }
      late = handler
      addEventListener('keydown', handler)
    },
    true,
  )
  addEventListener('pointermove', onPointerMove, { passive: true, capture: true })
  root.addEventListener('mouseleave', () => (pointer = null)) // pointer left the window
  addEventListener('scroll', onScroll, { passive: true })
  // a wheel / touch scroll ends a pending jump: the next key counts from where the page really is
  const cancel = () => {
    if (pending) clearTimeout(pending.timer)
    pending = null
  }
  addEventListener('wheel', cancel, { passive: true })
  addEventListener('touchstart', cancel, { passive: true })
  onLangChange(renderIndicator)
  // layout changes (resize, pins / lazy content measured by ScrollTrigger) move the stops: re-measure the rail
  const remeasure = () => {
    cache = null
    onScroll()
  }
  addEventListener('resize', remeasure)
  ScrollTrigger.addEventListener('refresh', remeasure)
  apply()
  // switched on by this very URL (?present): confirm it with the pill; mode carried over from the previous page: rail only
  if (isPresenting() && new URLSearchParams(location.search).has('present')) intro()
  // handle for QA scripts (qa/checks.mjs) and the console
  ;(window as any).__hnnaPresent = { stops: presentStops, next: () => go(1), prev: () => go(-1), set: setPresenting, lang: switchLang }
}
