/**
 * "How it works": a second 3D stage pinned next to the step cards. Scroll position = sequence time.
 * Step 0 adds a draggable before/after divider (unfired greenware | fired glaze, screen-space split in the shader).
 * Step 2 shows a VLA "action chunk" ghost path from the hand to the decor spot.
 * Step 6 (verdict) flies to a 3/4 shot of the robot, the basin and the misplaced sticker and shows the red stamp overlay.
 */
import * as THREE from 'three'
import { ScrollTrigger, isMobile } from '../../shared'
import { createRobotScene, createGhostPath, lerpShot, type Shot } from '../../shared/three'
import { buildStudio, TARGET } from './studio'
import { buildTouchTest } from './touchtest'
import { STAGE_OPTS, POST_OPTS, tuneStage } from './player'

const RANGES: [number, number][] = [
  [1.2, 3.6], [4.2, 8.0], [8.0, 8.55], [8.6, 16.8], [16.8, 20.6], [20.6, 27.8], [28.0, 31.8], [32.0, 40.4],
]
const VERDICT_STEP = 6
const WORKPIECE_SHOT: Shot = { position: [-0.62, 1.36, 1.3], target: [0.06, 0.88, 0.47], fov: 30 }
// verdict: the whole robot (head in frame), the basin and the misplaced sticker, from front-left and above; the sticker
// stays clear of the stamp in the lower third. (It followed the hand: by step 06 the hand had dropped to the hip, and
// the shot showed the faceted pelvis from close by, critique r3.)
const VERDICT_SHOT: Shot = { position: [-0.7, 1.66, 1.45], target: [-0.1, 0.93, 0.35], fov: 36.5 }

export async function mountScrolly(section: HTMLElement) {
  const mount = section.querySelector<HTMLElement>('#uc2-scrolly3d')!
  const visual = section.querySelector<HTMLElement>('.uc2-scrolly__visual')!
  const steps = Array.from(section.querySelectorAll<HTMLElement>('.uc2-step'))
  const stepLabel = section.querySelector<HTMLElement>('[data-s-step]')!
  const timeLabel = section.querySelector<HTMLElement>('[data-s-time]')!
  const bar = section.querySelector<HTMLElement>('[data-s-bar]')!
  const handle = section.querySelector<HTMLElement>('[data-split-handle]')!
  const verdict = section.querySelector<HTMLElement>('[data-s-verdict]')
  const miss = section.querySelector<HTMLElement>('[data-s-miss]')
  const shot = section.querySelector<HTMLElement>('[data-s-shot]')
  const mobile = isMobile()

  let s
  try {
    s = await createRobotScene(mount, {
      look: 'silver',
      pose: 'ready',
      stage: STAGE_OPTS,
      parallax: mobile ? 0 : 0.03,
      post: POST_OPTS,
      poster: 'media/villeroy-boch-ceramics/touch-test-render.jpg',
      label: { en: 'Scroll-driven 3D walkthrough of the UC-02 target scenario (illustrative motion)', de: 'Scroll-gesteuerter 3D-Durchgang durch das UC-02-Zielszenario (illustrative Bewegung)' },
    })
  } catch (e) {
    visual.classList.add('is-fallback')
    console.warn('[hnna] UC-02 scrolly 3D fallback:', e)
    return null
  }
  tuneStage(s)
  const st = buildStudio(s.scene, s.renderer, s.robot, { mobile })
  const tt = buildTouchTest(s, st)

  // ghost path for the "plan" step
  tt.seek(8.0)
  const from = s.robot.palm('right').getWorldPosition(new THREE.Vector3())
  const ghost = createGhostPath(from, TARGET.clone().add(new THREE.Vector3(0, 0.06, 0)), { lift: 0.12, steps: 18 })
  ghost.reveal(0)
  ghost.object.visible = false
  s.scene.add(ghost.object)

  let step = 0
  let time = RANGES[0][0]
  let split = 0.5
  const desired: Shot = { ...WORKPIECE_SHOT }
  let camShot: Shot = { ...WORKPIECE_SHOT }

  const apply = () => {
    tt.setAiView(step === 2)
    tt.seek(time)
    ghost.object.visible = step === 2
    st.split.value = step === 0 ? split : -1
    handle.classList.toggle('is-on', step === 0)
    const state = tt.state(time)
    const d = state.desat
    // step 05: once the sticker has landed, the miss is shown as a picture: the sticker slides off the target (illustrative)
    miss?.classList.toggle('is-on', step === 5 && state.error > 0.2)
    // steps 03–04 frame the hands (the head is cut on purpose): the HUD says so
    shot?.classList.toggle('is-on', step === 3 || step === 4)
    mount.style.filter = d > 0.02 ? `saturate(${1 - 0.8 * d}) brightness(${1 - 0.18 * d})` : ''
    stepLabel.textContent = `${String(step).padStart(2, '0')} / 07`
    timeLabel.textContent = `t = ${time.toFixed(1)} s`
    bar.style.transform = `scaleX(${time / tt.duration})`
    verdict?.classList.toggle('is-on', step === VERDICT_STEP)
    const target = step === 0 ? WORKPIECE_SHOT : step === VERDICT_STEP ? VERDICT_SHOT : tt.shotAt(time)
    Object.assign(desired, target)
    s.requestRender()
  }

  steps.forEach((el, i) => {
    ScrollTrigger.create({
      trigger: el,
      start: 'top 62%',
      end: 'bottom 62%',
      onUpdate: (self) => {
        step = i
        const [a, b] = RANGES[i]
        time = a + (b - a) * self.progress
        if (i === 2) ghost.reveal(self.progress * 1.4)
        apply()
      },
      onToggle: (self) => {
        el.classList.toggle('is-active', self.isActive)
        if (self.isActive) {
          step = i
          apply()
        }
      },
    })
  })

  s.onTick((dt) => {
    const k = s.reducedMotion || dt === 0 ? 1 : 1 - Math.exp(-dt * 5)
    camShot = lerpShot(camShot, desired, k)
    s.rig.set(camShot)
    st.tick(s.time, s.renderer.domElement.width, s.renderer.domElement.height)
  })

  // before/after divider
  let dragging = false
  const setSplit = (clientX: number) => {
    const r = mount.getBoundingClientRect()
    split = THREE.MathUtils.clamp((clientX - r.left) / r.width, 0.04, 0.96)
    handle.style.setProperty('--x', `${split * 100}%`)
    apply()
  }
  handle.style.setProperty('--x', '50%')
  handle.addEventListener('pointerdown', (e) => {
    dragging = true
    handle.setPointerCapture(e.pointerId)
    setSplit(e.clientX)
  })
  handle.addEventListener('pointermove', (e) => dragging && setSplit(e.clientX))
  handle.addEventListener('pointerup', () => (dragging = false))
  handle.addEventListener('pointercancel', () => (dragging = false))

  apply()
  return { s, st, tt }
}
