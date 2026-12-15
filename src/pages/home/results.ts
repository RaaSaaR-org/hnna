/**
 * Results section: scene switch (v16 calibrated vs s01 shifted) with 39-trial waffles and the reliability gap,
 * the "last 6 cm" dot fields (500 trials) and the 10 -> 3 model funnel. All numbers: apple benchmark, simulation.
 */
import { t, onLangChange, prefersReducedMotion, ScrollTrigger, scrollToTarget } from '../../shared'

const DATA = {
  v16: { ref: 34, own: 24 },
  s01: { ref: 22, own: 8 },
} as const
type Scene = keyof typeof DATA
const N = 39

const pct = (k: number) => Math.round((k / N) * 100)
const fmtPct = (v: number) => `${v} %`

export function initResults() {
  const root = document.querySelector<HTMLElement>('#results')
  if (!root) return
  const reduced = prefersReducedMotion()
  initMoment(root, reduced)

  // ── waffles ──
  const rows = [...root.querySelectorAll<HTMLElement>('.home-bench__row')]
  for (const row of rows) {
    const w = row.querySelector<HTMLElement>('[data-waffle]')!
    w.innerHTML = Array.from({ length: N }, (_, i) => `<i style="--d:${(i * 0.018).toFixed(3)}s"></i>`).join('')
  }
  const bar = root.querySelector<HTMLElement>('[data-gap-bar]')!
  const note = root.querySelector<HTMLElement>('[data-gap-note]')!
  const btns = [...root.querySelectorAll<HTMLButtonElement>('[data-scene]')]
  let scene: Scene = 'v16'
  let revealed = reduced

  const render = () => {
    const d = DATA[scene]
    for (const row of rows) {
      const key = row.dataset.model as 'ref' | 'own'
      const hits = revealed ? d[key] : 0
      row.querySelectorAll('i').forEach((dot, i) => {
        dot.classList.toggle('on', i < hits)
        dot.classList.toggle('lost', scene === 's01' && i >= d[key] && i < DATA.v16[key])
      })
      row.querySelector<HTMLElement>('[data-score]')!.textContent = `${d[key]}/${N}`
      row.querySelector<HTMLElement>('[data-pct]')!.textContent = fmtPct(pct(d[key]))
    }
    bar.style.setProperty('--w', (revealed ? pct(d.ref) : 0) + '%')
    bar.dataset.label = fmtPct(pct(d.ref))
    note.textContent =
      scene === 'v16'
        ? t({
            en: 'The best open model reaches 87 % (95 % CI 73 – 94 %) in the calibrated scene. Industry expects more than 99 %.',
            de: 'Das beste offene Modell erreicht 87 % (95 %-KI 73 – 94 %) in der kalibrierten Szene. Die Industrie erwartet über 99 %.',
          })
        : t({
            en: 'Raise the table by 4 cm and add one lamp: the reference drops to 56 % (−35 %), our own model to 21 % (−67 %).',
            de: 'Tisch 4 cm höher, eine Lampe mehr: Die Referenz fällt auf 56 % (−35 %), unser eigenes Modell auf 21 % (−67 %).',
          })
    btns.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.scene === scene)))
    root.querySelector('.home-bench')?.setAttribute('data-scene', scene)
  }
  btns.forEach((b) =>
    b.addEventListener('click', () => {
      scene = b.dataset.scene as Scene
      render()
    }),
  )
  onLangChange(render)
  render()

  const bench = root.querySelector<HTMLElement>('.home-bench')!
  new IntersectionObserver(
    ([e], io) => {
      if (!e.isIntersecting) return
      revealed = true
      render()
      io.disconnect()
    },
    { threshold: 0.35 },
  ).observe(bench)

  // ── 6 cm dot fields ──
  root.querySelectorAll<HTMLElement>('[data-field]').forEach((field) => {
    const total = Number(field.dataset.field)
    const hits = Number(field.dataset.hits)
    const box = field.querySelector<HTMLElement>('.home-field__dots')!
    // deterministic shuffle so the lit dots are scattered
    const idx = Array.from({ length: total }, (_, i) => i)
    let seed = total * 7 + hits
    for (let i = idx.length - 1; i > 0; i--) {
      seed = (seed * 9301 + 49297) % 233280
      const j = Math.floor((seed / 233280) * (i + 1))
      ;[idx[i], idx[j]] = [idx[j], idx[i]]
    }
    const lit = new Set(idx.slice(0, hits))
    box.innerHTML = Array.from({ length: total }, (_, i) =>
      `<i${lit.has(i) ? ` class="hit" style="--d:${((idx.indexOf(i) / Math.max(1, hits)) * 1.4).toFixed(2)}s"` : ''}></i>`,
    ).join('')
    const go = () => field.classList.add('is-on')
    if (reduced) go()
    else
      new IntersectionObserver(([e], io) => {
        if (e.isIntersecting) {
          go()
          io.disconnect()
        }
      }, { threshold: 0.4 }).observe(field)
  })

  // ── funnel ──
  const funnel = root.querySelector<HTMLElement>('[data-funnel]')
  if (funnel) {
    if (reduced) funnel.classList.add('is-on')
    else
      new IntersectionObserver(([e], io) => {
        if (e.isIntersecting) {
          setTimeout(() => funnel.classList.add('is-on'), 500)
          io.disconnect()
        }
      }, { threshold: 0.5 }).observe(funnel)
  }
}

// ───────────────────────── the results moment ─────────────────────────
type L = { en: string; de: string }
interface Beat {
  /** trials shown (39 or 50); 0 = no dots (the gap beat) */
  n: number
  on: number
  /** dots that were grasps before and are lost now (red outline) */
  lost?: number
  /** dots that are new compared with the previous state (bright) */
  gain?: number
  tone: 'teal' | 'orange'
  legend: L
}
/** All numbers: apple benchmark, simulation (research/update-2026-12.md §2, §6 P0 #3). */
const BEATS: Beat[] = [
  { n: 39, on: 34, tone: 'teal', legend: { en: 'Each dot is one trial · 34 of 39 grasped', de: 'Jeder Punkt ist ein Versuch · 34 von 39 gegriffen' } },
  { n: 39, on: 22, lost: 12, tone: 'orange', legend: { en: '12 grasps lost to a 4 cm change', de: '12 Griffe weniger nach 4 cm Änderung' } },
  { n: 39, on: 33, gain: 9, tone: 'teal', legend: { en: 'Own fine-tune · 24 in September, 33 in October', de: 'Eigenes Fine-Tuning · 24 im September, 33 im Oktober' } },
  { n: 50, on: 26, tone: 'teal', legend: { en: '50 trials over nine apple positions · 26 grasped', de: '50 Versuche über neun Apfelpositionen · 26 gegriffen' } },
  { n: 0, on: 0, tone: 'orange', legend: { en: 'Each cell is 1 % · teal: best open model, 87 % in simulation · hatched: still to go to the factory target of >99 % · empty cell: under 1 % misses allowed', de: 'Jedes Feld ist 1 % · türkis: bestes offenes Modell, 87 % in der Simulation · schraffiert: der Weg bis zum Fabrik-Ziel von >99 % · leeres Feld: unter 1 % Fehlgriffe erlaubt' } },
]

/** Beat 05: 100 cells = 100 %. 87 solid (best open model, simulation, data as of 09.09.), 88-99 hatched (to the >99 % target). */
const MODEL_PCT = 87
const TARGET_PCT = 99
function hundredHtml() {
  return Array.from({ length: 100 }, (_, i) => {
    const cls = i < MODEL_PCT ? 'is-model' : i < TARGET_PCT ? 'is-gap' : ''
    return `<i class="${cls}" style="--i:${i};--k:${Math.max(0, i - MODEL_PCT)}"></i>`
  }).join('')
}

function dotsHtml(max: number) {
  return Array.from({ length: max }, (_, i) => `<i style="--i:${i}"></i>`).join('')
}
function paintDots(box: HTMLElement, b: Beat) {
  box.dataset.n = String(b.n)
  box.dataset.tone = b.tone
  box.querySelectorAll<HTMLElement>('i').forEach((d, i) => {
    const lostFrom = b.on, lostTo = b.on + (b.lost ?? 0)
    const gainFrom = b.on - (b.gain ?? 0)
    d.classList.toggle('is-out', i >= b.n)
    d.classList.toggle('on', i < b.on)
    d.classList.toggle('lost', i >= lostFrom && i < lostTo)
    d.classList.toggle('gain', !!b.gain && i >= gainFrom && i < b.on)
  })
}

function initMoment(results: HTMLElement, reduced: boolean) {
  const root = results.querySelector<HTMLElement>('[data-moment]')
  if (!root) return
  const beats = [...root.querySelectorAll<HTMLElement>('.home-beat')]
  const box = root.querySelector<HTMLElement>('[data-moment-dots]')!
  const legend = root.querySelector<HTMLElement>('[data-moment-legend]')!
  const pips = [...root.querySelectorAll<HTMLElement>('.home-moment__pips li')]
  box.innerHTML = dotsHtml(50)
  const hundred = root.querySelector<HTMLElement>('[data-moment-hundred]')
  if (hundred) hundred.innerHTML = hundredHtml()

  // reduced motion (and no-JS-style reading): every beat as a static block with its own small waffle
  if (reduced) {
    root.classList.add('is-static')
    // presenter stops follow the static layout (one per beat; beats side by side share a stop) instead of the
    // scroll fractions of the animated stage
    root.removeAttribute('data-present-stops')
    beats.forEach((el) => {
      el.setAttribute('data-present-stop', '')
      el.setAttribute('data-present-offset', '-0.08')
    })
    beats.forEach((el, i) => {
      const b = BEATS[i]
      if (!b) return
      const mini = document.createElement('div')
      mini.setAttribute('aria-hidden', 'true')
      if (!b.n) {
        // the goal beat: the 100-cell grid in its end state
        mini.className = 'home-moment__hundred home-moment__hundred--mini'
        mini.innerHTML = hundredHtml()
      } else {
        mini.className = 'home-moment__dots home-moment__dots--mini'
        mini.innerHTML = dotsHtml(50)
        paintDots(mini, b)
      }
      el.append(mini)
    })
    return
  }

  // two fixed waffles (39 and 50 trials) cross-fade instead of one grid re-flowing: no layout shift at the 39 → 50 beat
  const box50 = box.cloneNode(false) as HTMLElement
  box50.removeAttribute('data-moment-dots')
  box50.innerHTML = dotsHtml(50)
  box.after(box50)
  paintDots(box50, { ...BEATS[3], on: 0 })
  box50.classList.add('is-hidden')

  let cur = -1
  const set = (i: number) => {
    if (i === cur) return
    cur = i
    root.dataset.beat = String(i)
    beats.forEach((el, k) => {
      el.classList.toggle('is-active', k === i)
      el.classList.toggle('is-past', k < i)
    })
    pips.forEach((p, k) => p.classList.toggle('is-active', k === i))
    const b = BEATS[i]
    if (b.n) {
      const big = b.n > 39
      paintDots(big ? box50 : box, b)
      box.classList.toggle('is-hidden', big)
      box50.classList.toggle('is-hidden', !big)
    }
    legend.textContent = t(b.legend)
  }
  onLangChange(() => cur >= 0 && (legend.textContent = t(BEATS[cur].legend)))
  const fromProgress = (p: number) => set(Math.min(BEATS.length - 1, Math.max(0, Math.floor(p * BEATS.length * 0.9999))))
  ScrollTrigger.create({
    trigger: root,
    start: 'top top',
    end: 'bottom bottom',
    onUpdate: (self) => fromProgress(self.progress),
    onRefresh: (self) => fromProgress(self.progress),
  })
  set(0)
  // pips jump to a beat (handy for a presenter with a mouse)
  pips.forEach((p, k) =>
    p.addEventListener('click', () => {
      const range = root.offsetHeight - innerHeight
      const top = root.getBoundingClientRect().top + scrollY
      scrollToTarget(top + range * ((k + 0.5) / BEATS.length))
    }),
  )
}
