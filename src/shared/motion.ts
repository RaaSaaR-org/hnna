/**
 * Smooth scroll (Lenis) + scroll-triggered reveals (GSAP ScrollTrigger), declarative via data-attributes:
 *
 *   data-reveal="up|fade|blur|left|right|scale"  (default up)  data-reveal-delay="0.15"
 *   data-reveal-stagger="0.08"     -> children reveal one after another
 *   data-split                     -> headline split into chars, blur-rise reveal (emai text-reveal)
 *   data-count-to="87"             -> number counts up when visible (1 s; data-count-duration="1.8" to change)
 *        data-count-decimals="1" data-count-prefix="" data-count-suffix="%" data-count-from="0"
 *   data-parallax="0.15"           -> element drifts at a different speed while scrolling
 *
 * Imperative helpers: onScrollProgress(el, cb), scrubTimeline(trigger, opts), scrollToTarget(target).
 * All of it degrades to static content under prefers-reduced-motion.
 */
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'
import { prefersReducedMotion } from './asset'

gsap.registerPlugin(ScrollTrigger)

export { gsap, ScrollTrigger }
export let lenis: Lenis | null = null

const headerOffset = () => -(parseInt(getComputedStyle(document.documentElement).getPropertyValue('--header-h')) || 68) - 8

/** motion.css shows hidden reveal content after this long if motion.ts has not run (CSS failsafe). */
const FAILSAFE_MS = 2500
type Skip = (el: Element) => boolean

export function initMotion(root: ParentNode = document) {
  const reduced = prefersReducedMotion()
  // Switches the CSS failsafe off. If we start after it may have fired, content on screen is already visible:
  // leave it as is instead of hiding it again for a reveal (below-the-fold content still animates).
  const late = performance.now() > FAILSAFE_MS - 100
  document.documentElement.classList.add('motion-ready')
  const skip: Skip = late ? (el) => el.getBoundingClientRect().top < innerHeight : () => false
  if (!reduced && !lenis) {
    lenis = new Lenis({
      duration: 1.15, easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)), smoothWheel: true,
      // Immersive mode (html.is-immersive, e.g. UC-02 theatre) locks the page: Lenis ignores wheel/touch and the
      // native scroll is blocked by body{overflow:hidden}. Programmatic scrollTo() keeps working.
      prevent: () => document.documentElement.classList.contains('is-immersive'),
    })
    lenis.on('scroll', ScrollTrigger.update)
    gsap.ticker.add((time) => lenis?.raf(time * 1000))
    gsap.ticker.lagSmoothing(0)
  }
  initAnchors()
  initOffscreen()
  if (reduced) {
    root.querySelectorAll('[data-reveal],[data-reveal-stagger],[data-split]').forEach((el) => el.classList.add('is-revealed'))
    root.querySelectorAll<HTMLElement>('[data-count-to]').forEach((el) => (el.textContent = formatCount(el, Number(el.dataset.countTo))))
    return { gsap, ScrollTrigger, lenis, reduced }
  }
  initSplit(root, skip)
  initReveals(root, skip)
  initCounters(root, skip)
  initParallax(root)
  // fonts/images change layout: refresh triggers once everything is in
  document.fonts?.ready.then(() => ScrollTrigger.refresh())
  addEventListener('load', () => ScrollTrigger.refresh(), { once: true })
  return { gsap, ScrollTrigger, lenis, reduced }
}

const from: Record<string, gsap.TweenVars> = {
  up: { y: 40, opacity: 0 },
  fade: { opacity: 0 },
  blur: { y: 24, opacity: 0, filter: 'blur(10px)' },
  left: { x: -48, opacity: 0 },
  right: { x: 48, opacity: 0 },
  scale: { scale: 0.94, opacity: 0 },
}

function initReveals(root: ParentNode, skip: Skip) {
  root.querySelectorAll<HTMLElement>('[data-reveal]').forEach((el) => {
    if (skip(el)) return void el.classList.add('is-revealed')
    const v = from[el.dataset.reveal || 'up'] ?? from.up
    gsap.fromTo(el, v, {
      x: 0, y: 0, scale: 1, opacity: 1, filter: 'blur(0px)', duration: 1, ease: 'expo.out',
      delay: Number(el.dataset.revealDelay || 0),
      scrollTrigger: { trigger: el, start: 'top 95%', once: true },
      onStart: () => el.classList.add('is-revealed'),
      clearProps: 'filter,transform',
    })
  })
  root.querySelectorAll<HTMLElement>('[data-reveal-stagger]').forEach((el) => {
    if (skip(el)) return void el.classList.add('is-revealed')
    const kids = Array.from(el.children) as HTMLElement[]
    gsap.fromTo(kids, { y: 32, opacity: 0 }, {
      y: 0, opacity: 1, duration: 0.9, ease: 'expo.out', stagger: Number(el.dataset.revealStagger || 0.08),
      scrollTrigger: { trigger: el, start: 'top 92%', once: true },
      onStart: () => el.classList.add('is-revealed'),
      clearProps: 'transform',
    })
  })
}

function initSplit(root: ParentNode, skip: Skip) {
  root.querySelectorAll<HTMLElement>('[data-split]').forEach((el) => {
    if (skip(el)) return void el.classList.add('is-revealed')
    // split each text node into words -> chars, keep inline elements (e.g. <span class="text-orange">)
    const chars: HTMLElement[] = []
    const walk = (node: Node) => {
      for (const child of Array.from(node.childNodes)) {
        if (child.nodeType === Node.TEXT_NODE) {
          const frag = document.createDocumentFragment()
          for (const part of (child.textContent || '').split(/(\s+)/)) {
            if (!part) continue
            if (/^\s+$/.test(part)) { frag.append(document.createTextNode(' ')); continue }
            const w = document.createElement('span')
            w.className = 'split-word'
            for (const ch of part) {
              const c = document.createElement('span')
              c.className = 'split-char'
              c.textContent = ch
              w.append(c)
              chars.push(c)
            }
            frag.append(w)
          }
          child.replaceWith(frag)
        } else if (child.nodeType === Node.ELEMENT_NODE && !(child as HTMLElement).matches('br')) walk(child)
      }
    }
    if (!el.getAttribute('aria-label')) {
      // EN/DE heading: label with the active language only; i18n applyAria() swaps it on setLang()
      const text = (n: Element) => n.textContent?.replace(/\s+/g, ' ').trim() || ''
      const without = (drop: string) => {
        const c = el.cloneNode(true) as HTMLElement
        c.querySelectorAll(`[lang="${drop}"]`).forEach((n) => n.remove())
        return text(c)
      }
      const bilingual = el.querySelector('[lang="en"]') && el.querySelector('[lang="de"]')
      const en = bilingual ? without('de') : ''
      const de = bilingual ? without('en') : ''
      if (en && de) {
        el.dataset.ariaEn = en
        el.dataset.ariaDe = de
        el.setAttribute('aria-label', document.documentElement.dataset.lang === 'de' ? de : en)
      } else el.setAttribute('aria-label', text(el))
    }
    walk(el)
    el.querySelectorAll('.split-word').forEach((w) => w.setAttribute('aria-hidden', 'true'))
    gsap.set(el, { opacity: 1 })
    el.classList.add('is-revealed')
    gsap.fromTo(chars, { opacity: 0, y: '0.5em', filter: 'blur(8px)' }, {
      // long headlines: cap the total stagger at ~0.45 s, so a heading is readable when a presenter jump lands
      opacity: 1, y: 0, filter: 'blur(0px)', duration: 0.9, ease: 'expo.out', stagger: { each: Math.min(0.018, 0.45 / Math.max(1, chars.length)) },
      scrollTrigger: { trigger: el, start: 'top 90%', once: true },
    })
  })
}

function formatCount(el: HTMLElement, v: number) {
  const d = Number(el.dataset.countDecimals || 0)
  const n = v.toLocaleString(document.documentElement.lang === 'de' ? 'de-DE' : 'en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
  return `${el.dataset.countPrefix || ''}${n}${el.dataset.countSuffix || ''}`
}

function initCounters(root: ParentNode, skip: Skip) {
  root.querySelectorAll<HTMLElement>('[data-count-to]').forEach((el) => {
    const target = Number(el.dataset.countTo)
    if (skip(el)) return void (el.textContent = formatCount(el, target))
    const obj = { v: Number(el.dataset.countFrom || 0) }
    el.textContent = formatCount(el, obj.v)
    // 1 s, starting as soon as the number enters the bottom tenth of the screen: by the time it reaches reading
    // height (or a presenter jump lands) it already shows the final value (data-count-duration overrides)
    gsap.to(obj, {
      v: target, duration: Number(el.dataset.countDuration || 1), ease: 'power3.out',
      scrollTrigger: { trigger: el, start: 'clamp(top 90%)', once: true }, // clamp: numbers near the page end still fire
      onUpdate: () => (el.textContent = formatCount(el, obj.v)),
      // presenter mode: the audience sees the number right after a 1.1 s jump, so count faster
      onStart() {
        if (document.documentElement.classList.contains('is-presenting')) this.timeScale(1.8)
      },
    })
  })
}

function initParallax(root: ParentNode) {
  root.querySelectorAll<HTMLElement>('[data-parallax]').forEach((el) => {
    const speed = Number(el.dataset.parallax || 0.15)
    gsap.fromTo(el, { yPercent: -speed * 50 }, {
      yPercent: speed * 50, ease: 'none',
      scrollTrigger: { trigger: el.parentElement || el, start: 'top bottom', end: 'bottom top', scrub: true },
    })
  })
}

/** Pause infinite CSS animations in sections far off screen (.is-offscreen, see motion.css). */
let offscreenIO: IntersectionObserver | null = null
function initOffscreen() {
  if (offscreenIO || typeof IntersectionObserver === 'undefined') return
  offscreenIO = new IntersectionObserver(
    (entries) => entries.forEach((e) => e.target.classList.toggle('is-offscreen', !e.isIntersecting)),
    { rootMargin: '200px 0px' },
  )
  document.querySelectorAll('main > section, main > .pin-spacer > section').forEach((s) => offscreenIO!.observe(s))
}

/** Move keyboard focus to an in-page target (what native fragment navigation would do), without scrolling. */
function focusTarget(el: HTMLElement) {
  if (!el.matches('a[href],button,input,select,textarea,[tabindex]')) el.setAttribute('tabindex', '-1')
  el.focus({ preventScroll: true })
}

function initAnchors() {
  document.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href*="#"]')
    if (!a) return
    const url = new URL(a.href, location.href)
    if (url.pathname !== location.pathname || !url.hash || url.hash === '#') return
    const target = document.querySelector(decodeURIComponent(url.hash))
    if (!target) return
    e.preventDefault()
    scrollToTarget(target as HTMLElement)
    history.pushState(null, '', url.hash)
    focusTarget(target as HTMLElement)
  })
}

export function scrollToTarget(target: HTMLElement | number) {
  if (lenis) lenis.scrollTo(target, { offset: typeof target === 'number' ? 0 : headerOffset() })
  else if (typeof target === 'number') scrollTo({ top: target })
  else target.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
}

/**
 * Scroll progress 0..1 of an element through the viewport, e.g. to drive a 3D camera or a pose timeline.
 * Default range: element top hits viewport bottom -> element bottom hits viewport top.
 * Returns the ScrollTrigger (call .kill() to remove).
 */
export function onScrollProgress(
  trigger: Element,
  cb: (progress: number, self: ScrollTrigger) => void,
  opts: { start?: string; end?: string; pin?: boolean | Element; scrub?: boolean | number } = {},
) {
  return ScrollTrigger.create({
    trigger,
    start: opts.start ?? 'top bottom',
    end: opts.end ?? 'bottom top',
    pin: opts.pin,
    scrub: opts.scrub ?? true,
    onUpdate: (self) => cb(self.progress, self),
    onRefresh: (self) => cb(self.progress, self),
  })
}

/** A GSAP timeline scrubbed by scroll. Example: scrubTimeline(section, { pin: true, end: '+=200%' }).to(...) */
export function scrubTimeline(trigger: Element, opts: ScrollTrigger.Vars = {}) {
  return gsap.timeline({ scrollTrigger: { trigger, start: 'top top', end: 'bottom bottom', scrub: 0.6, ...opts } })
}
