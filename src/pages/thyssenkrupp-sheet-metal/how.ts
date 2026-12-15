/**
 * "How it works": a second, lazily created robot scene pinned beside the steps.
 * Scroll position -> recording time (per step window) + camera path + step-specific overlays.
 */
import * as THREE from 'three'
import { t as tr, getLang, onScrollProgress, onLangChange, isMobile } from '../../shared'
import { createRobotScene, lerpShot, ease, type Episode, type RobotScene } from '../../shared/three'
import { createCell } from './cell'
import { Replay, calibrateCell } from './replay'
import { createOverlays } from './fx'
import { CAMS, fitShot } from './data'

const CALLOUTS: Record<string, { en: string; de: string }> = {
  frustum: { en: 'ALL THE MODEL SEES · 640×480 · 15 FPS', de: 'ALLES, WAS DAS MODELL SIEHT · 640×480 · 15 FPS' },
  zone: { en: '6 CM ZONE · lift 43 % inside vs 2 % outside (apple, sim)', de: '6-CM-ZONE · Heben 43 % innen vs. 2 % außen (Apfel, Sim)' },
  pinch: { en: 'EDGE PINCH · thumb vs index + middle', de: 'KANTENGRIFF · Daumen gegen Zeige + Mittel' },
  trail: { en: 'MEASURED PALM PATH', de: 'GEMESSENER HANDWEG' },
  blind: { en: 'HEAD CAM (ORANGE): CRATE OUT OF VIEW IN 30 / 44 · WRIST CAM (TEAL) SINCE NOV, MOUNT ILLUSTRATIVE', de: 'KOPFKAMERA (ORANGE): KISTE IN 30 / 44 NICHT IM BILD · HANDKAMERA (TÜRKIS) SEIT NOV., POSITION ILLUSTRATIV' },
  repeat: { en: 'PLATES PLACED 2 / 2 · 43.6 S', de: 'BLECHE ABGELEGT 2 / 2 · 43,6 S' },
}

export function initHow(section: HTMLElement, ep: Episode) {
  const stageEl = section.querySelector<HTMLElement>('#tk-how-stage')!
  const steps = Array.from(section.querySelectorAll<HTMLElement>('.tk-step'))
  const stepLabel = section.querySelector<HTMLElement>('[data-how-step]')!
  const timeLabel = section.querySelector<HTMLElement>('[data-how-time]')!
  const callout = section.querySelector<HTMLElement>('[data-how-callout]')!
  const closureBar = section.querySelector<HTMLElement>('[data-how-closure]')!
  const dots = section.querySelector<HTMLElement>('[data-how-dots]')!
  dots.innerHTML = steps.map(() => '<i></i>').join('')
  const dotEls = Array.from(dots.children) as HTMLElement[]
  const shots = steps.map((st) => CAMS[(st.dataset.cam as keyof typeof CAMS) || 'hero'])
  const windows = steps.map((st) => [Number(st.dataset.t0), Number(st.dataset.t1)] as const)

  const mobile = isMobile()
  let s: RobotScene | null = null
  let replay: Replay | null = null
  let fx: ReturnType<typeof createOverlays> | null = null
  let progress = 0
  let current = -1
  /**
   * Idle play: scrolling scrubs the recording, but a presenter stop (or a reader who stops scrolling) used to
   * freeze it on one frame, so "watch the closure bar jump" or "the orange trail is the palm path" showed
   * nothing. When the scroll rests, the step's own time window plays (and loops, with a short hold at the end)
   * from wherever the scroll left it. Any scroll hands the clock back to the scroll position.
   */
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  let scrollT = 0
  let playT = -1
  let hold = 0
  let lastScroll = performance.now()
  let camStep = 0
  let camTarget = 1
  let camBlend = 1
  function placeCamera() {
    if (!s) return
    const shot = lerpShot(shots[Math.max(0, camStep - 1)], shots[camStep], camBlend)
    s.rig.set(mobile ? fitShot(shot, (stageEl.clientWidth || 1) / (stageEl.clientHeight || 1)) : shot)
  }

  function apply() {
    const n = steps.length
    const x = THREE.MathUtils.clamp(progress, 0, 0.9999) * n
    const i = Math.floor(x)
    const local = x - i
    const [t0, t1] = windows[i]
    // hold briefly at the start/end of each window so text and motion line up
    const k = THREE.MathUtils.clamp((local - 0.08) / 0.84, 0, 1)
    scrollT = t0 + (t1 - t0) * k
    const t = playT >= 0 ? playT : scrollT
    if (i !== current) {
      // continuity: blend 0 of the new step is the previous step's own shot
      if (current >= 0 && Math.abs(i - current) === 1 && i > current) camBlend = 0
      else if (current >= 0) camBlend = 1
      current = i
      steps.forEach((st, j) => st.classList.toggle('is-active', j === i))
      dotEls.forEach((d, j) => d.classList.toggle('is-on', j <= i))
      stepLabel.textContent = `${String(i + 1).padStart(2, '0')} / ${String(n).padStart(2, '0')}`
      const key = steps[i].dataset.fx
      const c = key ? CALLOUTS[key] : null
      callout.hidden = !c
      if (c) callout.textContent = tr(c)
      fx?.trail.reset()
    }
    const tv = t.toFixed(1)
    timeLabel.textContent = `t = ${getLang() === 'de' ? tv.replace('.', ',') : tv} s` // DE: decimal comma, like the lab HUD
    if (!s || !replay || !fx) return
    replay.seek(t)
    closureBar.style.transform = `scaleX(${replay.closureAt(t).toFixed(3)})`
    // camera: ease from the previous step's shot into this one during the first 40 % of the step. A stop that
    // rests early in a step (presenter jumps land ~20 % in) would freeze the camera half way between two
    // shots, so at rest the move completes (camBlend eases to 1 in tick()).
    camStep = i
    camTarget = i === 0 || playT >= 0 ? 1 : ease.smoother(THREE.MathUtils.clamp(local / 0.4, 0, 1))
    if (reduced || !s.running) camBlend = camTarget
    placeCamera()
    const key = steps[i].dataset.fx || ''
    fx.state.frustum = key === 'frustum' || key === 'blind'
    fx.state.wrist = key === 'blind'
    fx.state.zone = key === 'zone'
    fx.state.ghost = key === 'zone' || key === 'pinch'
    fx.state.masks = key === 'frustum' || key === 'zone'
    fx.state.labels = key === 'frustum'
    fx.state.trail = key === 'trail' || key === 'repeat'
    s.requestRender()
  }

  onScrollProgress(section.querySelector('[data-steps]')!, (p) => {
    if (Math.abs(p - progress) > 1e-5) {
      lastScroll = performance.now()
      if (playT >= 0) fx?.trail.reset()
      playT = -1
      hold = 0
    }
    progress = p
    apply()
  }, { start: 'top 60%', end: 'bottom 60%' })
  /** per frame while the scene renders: advance the idle play inside the current step's window */
  function idle(dt: number) {
    if (reduced || current < 0 || performance.now() - lastScroll < 450) return
    const [t0, t1] = windows[current]
    const span = t1 - t0
    // short windows (the 1.4 s pinch) play slower, the 26 s "repeat" step faster
    const rate = THREE.MathUtils.clamp(span / 3.2, 0.55, 2.2)
    if (playT < 0) playT = THREE.MathUtils.clamp(scrollT, t0, t1)
    if (hold > 0) {
      hold -= dt
      if (hold > 0) return
      playT = t0
      fx?.trail.reset()
    } else {
      playT = Math.min(t1, playT + dt * rate)
      if (playT >= t1) hold = 1.6
    }
    apply()
  }
  onLangChange(() => {
    current = -1
    apply()
    fx?.relabel()
  })

  // build the scene only when the section approaches
  const io = new IntersectionObserver(
    async ([e]) => {
      if (!e.isIntersecting || s) return
      io.disconnect()
      try {
        s = await createRobotScene(stageEl, {
          stage: { kind: 'lab', fog: 0.06, dust: false, exposure: 0.92 },
          shot: mobile ? fitShot(CAMS.hero, (stageEl.clientWidth || 1) / (stageEl.clientHeight || 1)) : CAMS.hero,
          parallax: 0,
          poster: 'media/uc01/contact-sheet.jpg',
          post: { bloom: false, vignette: 0.5 }, // bloom turned the plate speculars into a flare over the grip
          label: { en: 'Scroll-synced 3D replay of one pick-place', de: 'Scroll-synchrones 3D-Replay eines Pick-Place' },
        })
        s.stage.warm.intensity = 2.5
        calibrateCell(s.robot, ep)
        const cell = createCell(s.scene)
        replay = new Replay(s.robot, ep, cell)
        fx = createOverlays(s, cell, replay)
        s.onTick((dt, time) => {
          idle(dt)
          if (Math.abs(camTarget - camBlend) > 1e-4) {
            camBlend += (camTarget - camBlend) * (1 - Math.exp(-dt * (playT >= 0 ? 2.6 : 9)))
            placeCamera()
          }
          fx!.update(replay!.t, time)
        })
        current = -1
        apply()
      } catch (err) {
        console.warn('[uc01] how-it-works 3D fallback', err)
      }
    },
    { rootMargin: '600px 0px' },
  )
  io.observe(section)
}
