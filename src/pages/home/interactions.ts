/**
 * Landing micro-interactions: magnetic buttons, 3D tilt + cursor spotlight, real-vs-sim compare slider,
 * four-phase timeline, draggable film reel, flip cards, nine-questions checklist (+ copy),
 * four-stage selector, layered-brain stack, section rail. Everything degrades under reduced motion.
 */
import { gsap, ScrollTrigger, t, getLang, onLangChange, prefersReducedMotion, isPresenting } from '../../shared'

const fine = () => matchMedia('(hover: hover) and (pointer: fine)').matches

export function initInteractions() {
  const reduced = prefersReducedMotion()
  splitLabels()
  if (!reduced && fine()) {
    magnetic()
    tilt()
  }
  spotlight()
  stepMore()
  compare()
  timeline(reduced)
  reel()
  flips()
  nine(reduced)
  stages()
  stack(reduced)
  rail()
  initImageMotion()
  presentSlides()
}

/**
 * Presenter "slides" (presenter mode only; the web page is untouched). Each stop frame should show whole blocks,
 * never a heading or card cut by the screen edge:
 *   data-present-center[="sel"]  centre the element (or its descendant `sel`) in its frame; with
 *                                data-present-span="sel" the box runs down to that later element's bottom, and
 *                                data-present-pad="1.5" (rem) adds room above (e.g. a label sitting above a bar).
 *                                The block also gets margins of at least half the free frame height above and below,
 *                                so its neighbours stay out of this frame and it stays out of theirs.
 *   data-present-top="sel"       put `sel` 2.9rem below the frame top, clear of the progress-rail scrim.
 * Both write data-present-offset (present.ts reads it on every stop lookup); the original offsets come back when
 * presenter mode ends.
 */
function presentSlides() {
  const els = [...document.querySelectorAll<HTMLElement>('[data-present-center], [data-present-top]')]
  if (!els.length) return
  const orig = new Map(els.map((el) => [el, el.dataset.presentOffset]))
  const pushed = new Set<HTMLElement>()
  const box = (el: HTMLElement) => {
    const sel = el.dataset.presentCenter ?? el.dataset.presentTop
    return (sel && el.querySelector<HTMLElement>(sel)) || el
  }
  const spanEnd = (el: HTMLElement) => (el.dataset.presentSpan && document.querySelector<HTMLElement>(el.dataset.presentSpan)) || box(el)
  let sig = ''
  // Reduced motion forces a 0.01 ms transition on every property (motion.css), margins included: a margin set here
  // would still read as its old value in the same frame. Measure and write with transitions off on the blocks
  // involved; they come back a frame later, when nothing changes any more.
  const involved = [...new Set(els.flatMap((el) => [el, box(el), spanEnd(el)]))]
  let thaw = 0
  const freeze = () => {
    cancelAnimationFrame(thaw)
    involved.forEach((n) => n.style.setProperty('transition', 'none', 'important'))
    thaw = requestAnimationFrame(() => requestAnimationFrame(() => involved.forEach((n) => n.style.removeProperty('transition'))))
  }
  const update = () => {
    const on = isPresenting() && innerWidth >= 1100
    const vh = innerHeight
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
    if (on || pushed.size) freeze()
    // 1) spacing: reset, then push the neighbours of each centred block out of its frame
    pushed.forEach((n) => (n.style.marginTop = n.style.marginBottom = ''))
    pushed.clear()
    const pad = (el: HTMLElement) => (Number(el.dataset.presentPad) || 0) * rem
    if (on)
      for (const el of els) {
        if (!el.hasAttribute('data-present-center')) continue
        const a = box(el)
        const b = spanEnd(el)
        const h = b.getBoundingClientRect().bottom - a.getBoundingClientRect().top + pad(el)
        // (margins of neighbouring slides collapse into one: the buffer also covers a neighbour's label above its box)
        const gap = Math.max(0, (vh - h) / 2) + 2.5 * rem
        const mt = parseFloat(getComputedStyle(a).marginTop) || 0
        const mb = parseFloat(getComputedStyle(b).marginBottom) || 0
        if (gap + pad(el) > mt) a.style.marginTop = `${Math.round(gap + pad(el))}px`
        if (gap > mb) b.style.marginBottom = `${Math.round(gap)}px`
        pushed.add(a).add(b)
      }
    // 2) offsets from the settled layout
    for (const el of els) {
      if (!on) {
        const o = orig.get(el)
        if (o === undefined) delete el.dataset.presentOffset
        else el.dataset.presentOffset = o
        continue
      }
      const top = el.getBoundingClientRect().top
      const a = box(el).getBoundingClientRect()
      let y: number
      if (el.hasAttribute('data-present-center')) {
        const h = spanEnd(el).getBoundingClientRect().bottom - a.top + pad(el)
        y = a.top - pad(el) - top - Math.max(2.9 * rem, (vh - h) / 2)
      } else y = a.top - top - 2.9 * rem
      el.dataset.presentOffset = (y / vh).toFixed(4)
    }
    // the spacing moved things: let ScrollTrigger (results stage, timeline, reveals) re-measure once
    const now = [...pushed].map((n) => n.style.marginTop + '|' + n.style.marginBottom).join(',') + vh
    if (now !== sig) {
      sig = now
      ScrollTrigger.refresh()
    }
  }
  let raf = 0
  const later = () => {
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(update)
  }
  document.addEventListener('hnna:presentchange', () => {
    update()
    setTimeout(later, 150) // type sizes may still be settling (reduced-motion transitions)
  })
  onLangChange(later)
  addEventListener('resize', later)
  document.fonts?.ready.then(later)
  addEventListener('load', later)
  // late layout changes (web fonts, images, the stage panels) re-measure; our own margins settle after one pass
  const ro = new ResizeObserver(() => isPresenting() && later())
  document.querySelectorAll('main > section').forEach((sec) => ro.observe(sec))
  // first pass after the other widgets (results dot fields, card art) have built their markup in this task
  later()
}

/** Phones: pipeline card bodies are clamped to three lines (page.css) so the card stays below the pinned 3D; "More" opens one. */
function stepMore() {
  const mq = matchMedia('(max-width: 760px)')
  const cards = [...document.querySelectorAll<HTMLElement>('.home-step__card')]
  const sync = () =>
    cards.forEach((card) => {
      const body = card.querySelector<HTMLElement>('.home-step__body')
      const btn = card.querySelector<HTMLButtonElement>('.home-step__more')
      if (!body || !btn) return
      btn.hidden = !mq.matches || card.classList.contains('is-open') || body.scrollHeight <= body.clientHeight + 1
    })
  for (const card of cards) {
    card.querySelector<HTMLButtonElement>('.home-step__more')?.addEventListener('click', (e) => {
      const btn = e.currentTarget as HTMLButtonElement
      card.classList.add('is-open')
      btn.setAttribute('aria-expanded', 'true')
      btn.hidden = true
      card.querySelector<HTMLElement>('.home-step__body')?.focus({ preventScroll: true })
      ScrollTrigger.refresh()
    })
  }
  sync()
  mq.addEventListener('change', sync)
  onLangChange(sync)
  document.fonts?.ready.then(sync)
}

/** data-split headings contain EN + DE spans; keep the accessible name in the active language. */
function splitLabels() {
  const set = () =>
    document.querySelectorAll<HTMLElement>('[data-split]').forEach((el) => {
      const active = el.querySelector<HTMLElement>(`[lang="${getLang()}"]`)
      if (active) el.setAttribute('aria-label', active.textContent?.replace(/\s+/g, ' ').trim() || '')
    })
  // initSplit runs synchronously in initSite(); fix labels after it
  set()
  onLangChange(set)
}

function magnetic() {
  document.querySelectorAll<HTMLElement>('[data-magnetic]').forEach((el) => {
    const xTo = gsap.quickTo(el, 'x', { duration: 0.5, ease: 'power3.out' })
    const yTo = gsap.quickTo(el, 'y', { duration: 0.5, ease: 'power3.out' })
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect()
      xTo((e.clientX - (r.left + r.width / 2)) * 0.28)
      yTo((e.clientY - (r.top + r.height / 2)) * 0.38)
    })
    el.addEventListener('pointerleave', () => {
      xTo(0)
      yTo(0)
    })
  })
}

function tilt() {
  document.querySelectorAll<HTMLElement>('[data-tilt]').forEach((el) => {
    const rx = gsap.quickTo(el, 'rotationX', { duration: 0.6, ease: 'power3.out' })
    const ry = gsap.quickTo(el, 'rotationY', { duration: 0.6, ease: 'power3.out' })
    gsap.set(el, { transformPerspective: 900 })
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect()
      const px = (e.clientX - r.left) / r.width - 0.5
      const py = (e.clientY - r.top) / r.height - 0.5
      ry(px * 7)
      rx(-py * 6)
    })
    el.addEventListener('pointerleave', () => {
      rx(0)
      ry(0)
    })
  })
}

function spotlight() {
  document.querySelectorAll<HTMLElement>('.home-spot').forEach((el) => {
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect()
      el.style.setProperty('--mx', `${e.clientX - r.left}px`)
      el.style.setProperty('--my', `${e.clientY - r.top}px`)
    })
  })
}

function compare() {
  const stage = document.querySelector<HTMLElement>('[data-compare-stage]')
  if (!stage) return
  const range = stage.querySelector<HTMLInputElement>('[data-compare-range]')!
  const real = stage.querySelector<HTMLImageElement>('[data-compare-real]')!
  const sim = stage.querySelector<HTMLImageElement>('[data-compare-sim]')!
  const hidden = [...stage.querySelectorAll<HTMLImageElement>('img[hidden]')]
  // Vite-resolved URLs from the markup (works on any page depth / subpath)
  const urls = { start: [real.src, sim.src], grasp: [hidden[0].src, hidden[1].src] }
  const set = (v: number) => stage.style.setProperty('--pos', `${v}%`)
  range.addEventListener('input', () => set(Number(range.value)))
  // drag anywhere on the image
  let drag = false
  const move = (e: PointerEvent) => {
    const r = stage.getBoundingClientRect()
    const v = Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100))
    range.value = String(v)
    set(v)
  }
  stage.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('.home-compare__range')) return
    drag = true
    stage.setPointerCapture(e.pointerId)
    move(e)
  })
  stage.addEventListener('pointermove', (e) => drag && move(e))
  stage.addEventListener('pointerup', () => (drag = false))
  stage.addEventListener('pointercancel', () => (drag = false))
  document.querySelectorAll<HTMLButtonElement>('[data-compare]').forEach((b) =>
    b.addEventListener('click', () => {
      const k = b.dataset.compare as 'start' | 'grasp'
      real.src = urls[k][0]
      sim.src = urls[k][1]
      document.querySelectorAll('[data-compare]').forEach((x) => x.setAttribute('aria-selected', String(x === b)))
    }),
  )
  // intro sweep: once when it comes into view; in presenter mode every time the stop lands (the whole stage on
  // screen), 50 -> 15 -> 85 -> 50 % in about 2.4 s, so the audience sees both images match. Static under reduced motion.
  if (!prefersReducedMotion()) {
    let tl: gsap.core.Timeline | null = null
    let done = false
    let inside = false
    const sweep = (pres: boolean) => {
      tl?.kill()
      const o = { v: 50 }
      set(50)
      const step = (v: number, duration: number, ease = 'power2.inOut') => ({ v, duration, ease, onUpdate: () => set(o.v) })
      tl = gsap.timeline({ delay: pres ? 0.25 : 0, onComplete: () => (range.value = '50') })
      if (pres) tl.to(o, step(15, 0.7)).to(o, step(85, 1.0)).to(o, step(50, 0.7, 'power2.out'))
      else tl.to(o, step(82, 0.9)).to(o, step(22, 1.1)).to(o, step(50, 0.8, 'power2.out'))
    }
    stage.addEventListener('pointerdown', () => tl?.kill())
    range.addEventListener('input', () => tl?.kill())
    new IntersectionObserver(
      ([e]) => {
        const pres = isPresenting()
        const r = e.intersectionRatio
        if (r < 0.2) inside = false
        if (inside || r < (pres ? 0.97 : 0.6)) return
        inside = true
        if (done && !pres) return
        done = true
        sweep(pres)
      },
      { threshold: [0, 0.2, 0.6, 0.97] },
    ).observe(stage)
  }
}

/**
 * Timeline: four phase columns, no pin and no horizontal scroll (audit P1-8: the pinned track caused CLS 1.99,
 * 10-11 px text and a stuck feeling). The milestones light up in order once the block is in view.
 */
function timeline(reduced: boolean) {
  const list = document.querySelector<HTMLElement>('[data-time]')
  const sec = list?.closest<HTMLElement>('.home-time')
  if (!list || !sec) return
  list.querySelectorAll<HTMLElement>('.home-ms').forEach((el, i) => el.style.setProperty('--i', String(i)))
  if (reduced) return void sec.classList.add('is-on')
  new IntersectionObserver(
    ([e], io) => {
      if (!e.isIntersecting) return
      sec.classList.add('is-on')
      io.disconnect()
    },
    { threshold: 0.2 },
  ).observe(list)
}

function reel() {
  const r = document.querySelector<HTMLElement>('[data-reel]')
  if (!r) return
  let down = false
  let sx = 0
  let sl = 0
  let moved = false
  r.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') return
    down = true
    moved = false
    sx = e.clientX
    sl = r.scrollLeft
    r.classList.add('is-drag')
  })
  addEventListener('pointermove', (e) => {
    if (!down) return
    const dx = e.clientX - sx
    if (Math.abs(dx) > 4) moved = true
    r.scrollLeft = sl - dx
  })
  addEventListener('pointerup', () => {
    down = false
    r.classList.remove('is-drag')
  })
  r.addEventListener('click', (e) => moved && e.preventDefault(), true)
  // vertical wheel over the reel scrolls it sideways only while it can
  r.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') r.scrollBy({ left: 280, behavior: 'smooth' })
    if (e.key === 'ArrowLeft') r.scrollBy({ left: -280, behavior: 'smooth' })
  })
}

function flips() {
  document.querySelectorAll<HTMLButtonElement>('.home-flip').forEach((b) =>
    b.addEventListener('click', () => {
      const on = b.getAttribute('aria-pressed') !== 'true'
      b.setAttribute('aria-pressed', String(on))
    }),
  )
}

function nine(reduced: boolean) {
  const list = document.querySelector<HTMLElement>('[data-nine]')
  if (!list) return
  const items = [...list.children] as HTMLElement[]
  const tick = (p: number) => items.forEach((li, i) => li.classList.toggle('is-checked', p * items.length > i + 0.2))
  if (reduced) tick(1)
  else {
    items.forEach((li, i) => li.style.setProperty('--n', String(i)))
    // scroll-scrubbed, and complete while the whole list is still on screen (it ends well above the bottom edge)
    ScrollTrigger.create({
      trigger: list,
      start: 'top 82%',
      end: 'bottom 88%',
      scrub: true,
      onUpdate: (self) => !isPresenting() && tick(self.progress),
    })
    // presenter mode: all nine tick in a quick cascade once the list is on screen, and stay ticked
    new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting || !isPresenting()) return
        list.classList.add('is-cascade')
        tick(1)
      },
      { threshold: 0.75 },
    ).observe(list)
  }
  const btn = document.querySelector<HTMLButtonElement>('[data-copy-nine]')
  btn?.addEventListener('click', async () => {
    const lang = getLang()
    const lines = items.map((li, i) => `${i + 1}. ${li.querySelector<HTMLElement>(`[lang="${lang}"]`)?.textContent?.trim()}`)
    const head = t({ en: 'Nine questions to ask any robot vendor (HNNA · EmAI, East Side Fab, ZeMA)', de: 'Neun Fragen an jeden Roboterhersteller (HNNA · EmAI, East Side Fab, ZeMA)' })
    const text = `${head}\n\n${lines.join('\n')}\n\n${location.href.split('#')[0]}`
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const ta = Object.assign(document.createElement('textarea'), { value: text })
      document.body.append(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    }
    const lbl = btn.querySelector<HTMLElement>('[data-copy-label]')!
    const prev = lbl.innerHTML
    lbl.textContent = t({ en: 'Copied. Paste it anywhere.', de: 'Kopiert. Überall einfügen.' })
    btn.classList.add('is-done')
    setTimeout(() => {
      lbl.innerHTML = prev
      btn.classList.remove('is-done')
    }, 2200)
  })
}

function stages() {
  const root = document.querySelector<HTMLElement>('[data-stages]')
  if (!root) return
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[data-stage]')]
  const panels = [...root.querySelectorAll<HTMLElement>('[data-panel]')]
  const glow = root.querySelector<HTMLElement>('.home-stages__glow')!
  const select = (i: number, focus = false) => {
    tabs.forEach((b, k) => {
      b.setAttribute('aria-selected', String(k === i))
      b.tabIndex = k === i ? 0 : -1
    })
    panels.forEach((p, k) => (p.hidden = k !== i))
    const b = tabs[i]
    glow.style.setProperty('--x', `${b.offsetLeft}px`)
    glow.style.setProperty('--w', `${b.offsetWidth}px`)
    glow.style.setProperty('--y', `${b.offsetTop}px`)
    glow.style.setProperty('--h', `${b.offsetHeight}px`)
    root.style.setProperty('--stage', String(i))
    if (focus) b.focus()
    const p = panels[i]
    if (!prefersReducedMotion()) gsap.fromTo(p, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.5, ease: 'expo.out' })
  }
  tabs.forEach((b, i) => {
    b.addEventListener('click', () => select(i))
    b.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); select((i + 1) % tabs.length, true) }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); select((i + tabs.length - 1) % tabs.length, true) }
    })
  })
  const initial = tabs.findIndex((b) => b.getAttribute('aria-selected') === 'true')
  requestAnimationFrame(() => select(initial < 0 ? 0 : initial))
  addEventListener('resize', () => select(tabs.findIndex((b) => b.getAttribute('aria-selected') === 'true')))
}

function stack(reduced: boolean) {
  const el = document.querySelector<HTMLElement>('[data-stack]')
  if (!el || reduced) {
    el?.classList.add('is-open')
    return
  }
  ScrollTrigger.create({
    trigger: el,
    start: 'top 85%',
    end: 'bottom 25%',
    scrub: true,
    onUpdate: (self) => el.style.setProperty('--open', String(Math.sin(Math.min(1, self.progress * 1.4) * Math.PI * 0.5))),
  })
}

function rail() {
  const links = [...document.querySelectorAll<HTMLAnchorElement>('[data-rail]')]
  const map = new Map(links.map((a) => [a.dataset.rail!, a]))
  const sections = [...map.keys()].map((id) => document.getElementById(id)).filter(Boolean) as HTMLElement[]
  const io = new IntersectionObserver(
    (es) => {
      for (const e of es) {
        if (!e.isIntersecting) continue
        links.forEach((a) => a.classList.toggle('is-active', a.dataset.rail === e.target.id))
      }
    },
    { rootMargin: '-45% 0px -50% 0px' },
  )
  sections.forEach((s) => io.observe(s))
  const railEl = document.querySelector<HTMLElement>('.home-rail')
  const hero = document.getElementById('top')
  if (railEl && hero)
    new IntersectionObserver(([e]) => railEl.classList.toggle('is-visible', !e.isIntersecting), { threshold: 0.15 }).observe(hero)
}

/** Team photo drifts inside its frame (static under reduced motion). The use-case card art lives in ucart.ts. */
export function initImageMotion() {
  if (prefersReducedMotion()) return
  document.querySelectorAll<HTMLElement>('[data-parallax-img]').forEach((img) => {
    const frame = img.parentElement!
    ScrollTrigger.create({
      trigger: frame,
      start: 'top bottom',
      end: 'bottom top',
      scrub: true,
      onUpdate: (self) => img.style.setProperty('--py', `${(-self.progress * 10).toFixed(2)}%`),
    })
  })
}
