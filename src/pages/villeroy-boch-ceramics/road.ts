/**
 * "After 10 Dec" (#next .uc2-road): four steps (decide → prepare → record → measure), built only from facts on the
 * page. The steps light one after the other, joined by hard 1 px lines that fill in solid orange (the goal in teal).
 *
 *   Normal mode: once most of the block is on screen, the steps light in sequence (0.45 s apart), once.
 *   Presenter mode (?present): arriving from above lights step 1; PageDown / → / Space light the next step (the key
 *   is consumed until the last one, then the next press moves on to the next stop); PageUp / ← step back through
 *   the steps lit in this visit. Arriving from below shows all four. Same key guards as the verdict (verdict.ts).
 *   Reduced motion: all four lit, no sequence. Without JS: all four visible (the dim state needs .is-armed).
 */
import { isPresenting, prefersReducedMotion } from '../../shared'

export function initRoad(root: HTMLElement) {
  const steps = Array.from(root.querySelectorAll<HTMLElement>('[data-road-step]'))
  const keyN = root.querySelector<HTMLElement>('[data-road-n]')
  const N = steps.length
  if (!N) return
  const reduced = prefersReducedMotion()
  let lit = reduced ? N : 0
  let seqT = 0
  let backSteps = 0
  let armed = true
  /** document y when the block last left the screen: arriving lower than that = coming from above */
  let offY = 0

  const show = (n: number) => {
    lit = Math.max(0, Math.min(N, n))
    steps.forEach((el, i) => {
      el.classList.toggle('is-lit', i < lit)
      el.classList.toggle('is-current', i === lit - 1)
    })
    root.classList.toggle('is-done', lit >= N)
    if (keyN) keyN.textContent = `${Math.max(1, lit)}/${N}`
  }
  const sequence = (from: number) => {
    clearTimeout(seqT)
    show(from)
    if (lit >= N) return
    seqT = window.setTimeout(() => sequence(lit + 1), 450)
  }

  root.classList.add('is-armed')
  show(lit)
  if (reduced) return

  /** most of the list is on screen (the presenter is at this stop, not passing by) */
  const onScreen = () => {
    const r = root.getBoundingClientRect()
    return r.height > 0 && (Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) / r.height >= 0.75
  }
  new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.intersectionRatio >= 0.6 && armed) {
          armed = false
          backSteps = 0
          if (isPresenting()) {
            clearTimeout(seqT)
            show(scrollY >= offY ? 1 : N)
          } else sequence(Math.max(1, lit))
        } else if (!e.isIntersecting) {
          offY = scrollY
          // re-arm only in presenter mode (a talk may come back to this stop); on the page it plays once
          if (isPresenting()) {
            armed = true
            clearTimeout(seqT)
          }
        }
      }
    },
    { threshold: [0, 0.6] },
  ).observe(root)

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
    if (!onScreen()) return
    clearTimeout(seqT)
    if (fwd) {
      if (lit >= N) return // all lit: this press moves on to the next stop
      e.preventDefault()
      backSteps++
      show(Math.max(1, lit + 1))
    } else {
      if (backSteps <= 0 || lit <= 1) return // nothing stepped in this visit: go to the previous stop
      e.preventDefault()
      backSteps--
      show(lit - 1)
    }
    // QA (qa/final.mjs, qa/checks.mjs): a key that changed the picture without scrolling is a beat, not a stuck page
    const w = window as unknown as { __hnnaPresentBeats?: number }
    w.__hnnaPresentBeats = (w.__hnnaPresentBeats || 0) + 1
  })
  // leaving presenter mode mid-sequence: show the whole path
  document.addEventListener('hnna:presentchange', () => {
    if (!isPresenting()) show(N)
  })
}
