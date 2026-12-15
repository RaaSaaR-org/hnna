/**
 * "The approach" scrollytelling: one pinned 3D stage, five steps
 * (demonstrate -> record -> learn -> digital twin -> real robot), driven by scroll.
 * The robot replays a REAL teleoperated G1 recording (NVIDIA GR00T-N1.7-AppleToPlate ep 0, CC BY 4.0)
 * synced to its head-camera video. Props are reconstructed; the point cloud is illustrative.
 */
import { ScrollTrigger, t, getLang, onLangChange, asset, prefersReducedMotion } from '../../shared'
import {
  createRobotScene, loadEpisode, applyEpisode, handClosure, EpisodePlayer, EPISODES, lerpShot,
  createTrail, createLidarPulse, createCameraFrustum, createGhostPath, createLabel, THREE,
  type RobotScene, type Shot, type Episode,
} from '../../shared/three'
import { createApple, createPlate, createTable, createPointRoom, roundDust, APPLE_HH } from './props'
import { Waterfall, NetViz, ranges } from './viz'

const GRIP = 6.6
const RELEASE = 10.4
const PALM_OFFSET = new THREE.Vector3(0.0995, -0.0925, 0.009) // apple centre in left-palm frame (apple-pnp demo)

const LABELS = [
  { en: 'DEMONSTRATE', de: 'VORMACHEN' },
  { en: 'RECORD', de: 'AUFZEICHNEN' },
  { en: 'LEARN', de: 'LERNEN' },
  { en: 'DIGITAL TWIN', de: 'DIGITALER ZWILLING' },
  { en: 'REAL ROBOT', de: 'ECHTER ROBOTER' },
]
/** Camera per step; robot at origin facing +Z, its left hand (the working hand) is at +X. */
const SHOTS: Shot[] = [
  { position: [1.75, 1.45, 2.35], target: [0.12, 0.92, 0.22], fov: 32 },
  { position: [0.95, 1.22, 1.05], target: [0.2, 0.86, 0.32], fov: 34 },
  { position: [0.25, 1.75, 2.3], target: [0.12, 1.05, 0.25], fov: 36 },
  { position: [-2.3, 2.1, 3.1], target: [0.1, 0.9, 0.1], fov: 38 },
  { position: [-0.62, 1.62, -0.75], target: [0.18, 0.86, 0.42], fov: 42 },
]
/** Reduced motion: a still pose per step (episode time in seconds). */
const STILL_T = [4, 6.6, 6.6, 9, 10.4]

export async function initPipeline(section: HTMLElement) {
  const stageEl = section.querySelector<HTMLElement>('#pipe-3d')!
  const stepsEl = section.querySelector<HTMLElement>('.home-steps')!
  const steps = [...section.querySelectorAll<HTMLElement>('[data-step]')]
  const navLinks = [...section.querySelectorAll<HTMLElement>('[data-pipe-nav]')]
  const video = stageEl.querySelector<HTMLVideoElement>('[data-pipe-video]')!
  const hud = {
    step: stageEl.querySelector<HTMLElement>('[data-pipe-step]')!,
    label: stageEl.querySelector<HTMLElement>('[data-pipe-label]')!,
    t: stageEl.querySelector<HTMLElement>('[data-pipe-t]')!,
    phase: stageEl.querySelector<HTMLElement>('[data-pipe-phase]')!,
    grip: stageEl.querySelector<HTMLElement>('[data-pipe-grip]')!,
    play: stageEl.querySelector<HTMLButtonElement>('[data-pipe-play]')!,
  }
  const reduced = prefersReducedMotion()

  let s: RobotScene
  let ep: Episode
  try {
    ;[s, ep] = await Promise.all([
      createRobotScene(stageEl, {
        look: 'silver',
        pose: 'appleStart',
        stage: { kind: 'lab', fog: 0.045, dust: true },
        shot: SHOTS[0],
        parallax: 0.03,
        post: { bloom: { strength: 0.32, radius: 0.42, threshold: 1.12 }, vignette: 0.5 },
        poster: 'media/img/digital-twin-apple.jpg',
        label: {
          en: '3D replay of a real teleoperated G1 recording: the left Dex3 hand moves an apple to a plate.',
          de: '3D-Replay einer echten teleoperierten G1-Aufnahme: Die linke Dex3-Hand legt einen Apfel auf einen Teller.',
        },
      }),
      loadEpisode(EPISODES.apple.json),
    ])
  } catch (e) {
    console.warn('[hnna] pipeline 3D fallback:', e)
    stageEl.classList.add('is-fallback')
    return
  }
  const { robot, scene } = s
  roundDust(scene)
  section.classList.add('is-3d')

  // ── reconstruct table, apple, plate from the recorded hand positions ──
  const palmPoint = (out: THREE.Vector3) => robot.palm('left').localToWorld(out.copy(PALM_OFFSET))
  applyEpisode(robot, ep, 0)
  const start = palmPoint(new THREE.Vector3())
  applyEpisode(robot, ep, GRIP)
  const pickup = palmPoint(new THREE.Vector3())
  applyEpisode(robot, ep, RELEASE)
  const dest = palmPoint(new THREE.Vector3())
  const top = pickup.y - APPLE_HH
  dest.y = top + 0.006 + APPLE_HH
  const table = createTable(top, (pickup.x + dest.x) / 2 + 0.05, Math.max(pickup.z, dest.z) + 0.08, 1.0, 0.56)
  const apple = createApple()
  const plate = createPlate()
  plate.position.set(dest.x, top + 0.001, dest.z)
  scene.add(table, apple, plate)

  const trail = createTrail(robot, 'left_hand_palm_link', { length: 110 })
  scene.add(trail.object)
  const lidar = createLidarPulse(robot, { maxRadius: 5, period: 2 })
  scene.add(lidar.object)
  const frustum = createCameraFrustum(robot, { length: 0.95 })
  frustum.setVisible(false)
  const room = createPointRoom(innerWidth < 760 ? 9000 : 16000, Math.min(devicePixelRatio || 1, 1.75))
  scene.add(room.object)

  // VLA "action chunk" ghosts (concept): to the apple, apple to plate, and one miss
  const above = (v: THREE.Vector3, y = 0.05) => v.clone().setY(v.y + y)
  const ghosts = [
    createGhostPath(start, above(pickup, 0.01), { lift: 0.06 }),
    createGhostPath(above(pickup, 0.03), above(dest, 0.04), { lift: 0.14 }),
    createGhostPath(start, pickup.clone().add(new THREE.Vector3(0.06, 0.02, 0.05)), { lift: 0.08, ok: false }),
  ]
  for (const g of ghosts) scene.add(g.object)
  const lblModel = createLabel(t({ en: 'ACTION CHUNK · PREDICTED', de: 'AKTIONSBLOCK · VORHERSAGE' }), { width: 0.5, size: 26 })
  lblModel.object.position.copy(above(pickup, 0.22))
  scene.add(lblModel.object)
  // short label left of the head: it must end before the HEAD CAM inset (top right of the stage)
  const CAM_LABEL = { en: "D435i · THE MODEL'S VIEW", de: 'D435i · BILD FÜRS MODELL' }
  const lblCam = createLabel(t(CAM_LABEL), { width: 0.46, size: 30 })
  scene.add(lblCam.object)
  onLangChange(() => {
    lblModel.setText(t({ en: 'ACTION CHUNK · PREDICTED', de: 'AKTIONSBLOCK · VORHERSAGE' }))
    lblCam.setText(t(CAM_LABEL))
    setStep(active, true)
    // HUD clock in the new language's decimal format, also while the stage is still (reduced motion)
    // (until the first tick it still holds the EN/DE markup, which switches by itself)
    if (!hud.t.firstElementChild) hud.t.textContent = getLang() === 'de' ? hud.t.textContent!.replace('.', ',') : hud.t.textContent!.replace(',', '.')
  })

  // ── recording player, head-camera video is the master clock ──
  video.src = asset(EPISODES.apple.video)
  video.poster = asset(EPISODES.apple.poster)
  const player = new EpisodePlayer(robot, ep, { video, loop: true })
  const qr = ranges(ep, 'q')
  const ar = ranges(ep, 'a')
  const actIdx = ep.actionJointNames.map((n, i) => (/shoulder|elbow|wrist|hand_/.test(n) ? i : -1)).filter((i) => i >= 0)
  const order = robot.jointNames.map((n) => ep.jointNames.indexOf(n)).filter((i) => i >= 0)
  const waterfall = new Waterfall(stageEl.querySelector<HTMLCanvasElement>('.home-pipe__waterfall')!, order.length)
  const net = new NetViz(stageEl.querySelector<HTMLCanvasElement>('.home-pipe__net')!)
  let lastT = -1

  const placeApple = (tt: number) => {
    if (tt < GRIP) apple.position.copy(pickup)
    else if (tt < RELEASE) {
      palmPoint(apple.position)
      apple.position.y = Math.max(apple.position.y, top + APPLE_HH)
    } else if (tt < RELEASE + 0.25) {
      const k = (tt - RELEASE) / 0.25
      apple.position.copy(palmPoint(new THREE.Vector3())).lerp(dest, k)
    } else apple.position.copy(dest)
  }
  const phaseOf = (tt: number) =>
    tt < 4 ? t({ en: 'reach', de: 'greifen' }) : tt < GRIP ? t({ en: 'approach', de: 'annähern' }) : tt < RELEASE ? t({ en: 'grasp · carry', de: 'greifen · tragen' }) : tt < RELEASE + 0.6 ? t({ en: 'release', de: 'loslassen' }) : t({ en: 'retract', de: 'zurück' })

  // ── step state ──
  let active = -1
  let progress = 0
  let shownProgress = 0
  let scan = 0
  let roomR = 0
  let netA = 0
  let ghostP = 0

  function setStep(i: number, force = false) {
    if (i === active && !force) return
    active = i
    hud.step.textContent = `0${i + 1} / 05`
    hud.label.textContent = t(LABELS[i])
    stageEl.dataset.step = String(i)
    steps.forEach((el, k) => el.classList.toggle('is-active', k === i))
    navLinks.forEach((el, k) => {
      el.classList.toggle('is-active', k === i)
      if (k === i) el.setAttribute('aria-current', 'step')
      else el.removeAttribute('aria-current')
    })
    if (i === 1 && !(reduced && !s.running)) {
      // prefill the waterfall with the recording so far, then it keeps rolling live
      waterfall.clear()
      for (const fr of ep.frames) if (fr.t <= player.time) waterfall.push(order.map((qi) => qr.norm(qi, fr.q[qi])))
      lastT = player.time
    }
    if (reduced && !s.running) {
      // still frame per step
      player.seek(STILL_T[i])
      placeApple(player.time)
      s.rig.set(adjust(SHOTS[i]))
      scan = i === 3 ? 1 : 0
      roomR = i === 3 ? 7 : 0
      netA = i === 2 ? 1 : 0
      ghostP = i === 2 ? 1 : 0
      applyVisuals(0)
      if (i === 1) {
        waterfall.clear()
        for (const fr of ep.frames) if (fr.t <= player.time) waterfall.push(order.map((qi) => qr.norm(qi, fr.q[qi])))
      }
      if (i === 2) {
        const fr = ep.frames[Math.min(ep.frames.length - 1, Math.round(player.time * ep.fps))]
        net.draw(0, actIdx.map((ai) => ar.norm(ai, fr.a[ai])), video)
      } else net.draw(0, [], null)
      s.requestRender()
      requestAnimationFrame(() => s.requestRender())
    }
  }

  // portrait / narrow stages: pull the camera back so the scene fits
  const adjust = (sh: Shot): Shot => {
    const a = stageEl.clientWidth / Math.max(1, stageEl.clientHeight)
    if (a >= 1.05) return sh
    const k = Math.min(1.9, Math.pow(1.05 / a, 0.85))
    const p = sh.position.map((v, j) => sh.target[j] + (v - sh.target[j]) * k) as Shot['position']
    return { ...sh, position: p }
  }

  function applyVisuals(dt: number) {
    const i = active
    robot.setScan(scan, 'up')
    trail.object.visible = i <= 1
    const pcVisible = roomR > 0.05
    room.object.visible = pcVisible
    room.uniforms.uRadius.value = roomR
    room.uniforms.uOpacity.value = Math.min(1, roomR / 1.5) * (i === 3 ? 1 : 0.35)
    robot.link('mid360_link').getWorldPosition(room.uniforms.uOrigin.value)
    lidar.object.visible = i === 3
    if (i === 3) lidar.update(dt)
    frustum.setVisible(i === 4)
    lblCam.object.visible = i === 4
    if (i === 4) {
      const p = robot.link('d435_link').getWorldPosition(new THREE.Vector3())
      lblCam.object.position.set(p.x - 0.06, p.y + 0.2, p.z + 0.35)
    }
    ghosts.forEach((g, k) => {
      g.object.visible = ghostP > 0.01
      g.reveal(Math.min(1, Math.max(0, ghostP * 1.6 - k * 0.25)))
    })
    lblModel.object.visible = ghostP > 0.5
    net.alpha = netA
    stageEl.classList.toggle('show-wf', i === 1)
    stageEl.classList.toggle('show-cam', i === 1 || i === 4)
  }

  // ── per-frame ──
  s.onTick((dt) => {
    const prevT = player.time
    player.tick(dt)
    const tt = player.time
    if (tt < prevT) trail.reset()
    placeApple(tt)
    // camera follows scroll (smoothed)
    shownProgress += (progress - shownProgress) * (1 - Math.exp(-dt * 4))
    const n = SHOTS.length - 1
    const x = Math.min(0.9999, Math.max(0, shownProgress)) * n
    const k = Math.floor(x)
    const f = x - k
    const smooth = f * f * (3 - 2 * f)
    s.rig.set(adjust(lerpShot(SHOTS[k], SHOTS[Math.min(n, k + 1)], smooth)))

    const ease = 1 - Math.exp(-dt * 3)
    scan += ((active === 3 ? 1 : 0) - scan) * ease
    roomR += ((active === 3 ? 7.5 : active === 4 ? 7.5 : 0) - roomR) * (1 - Math.exp(-dt * (active >= 3 ? 0.9 : 3)))
    netA += ((active === 2 ? 1 : 0) - netA) * ease
    ghostP = active === 2 ? Math.min(1, ghostP + dt * 0.6) : Math.max(0, ghostP - dt * 2)
    applyVisuals(dt)
    if (trail.object.visible) trail.update()

    // HUD + data viz from the measured recording
    const ts = tt.toFixed(2)
    hud.t.textContent = getLang() === 'de' ? ts.replace('.', ',') : ts
    hud.phase.textContent = phaseOf(tt)
    hud.grip.style.transform = `scaleX(${handClosure(ep, 'left', tt).toFixed(3)})`
    if (active === 1 && Math.abs(tt - lastT) >= 1 / 30) {
      const wrapped = tt < lastT
      const vals = order.map((qi) => {
        const name = ep.jointNames[qi]
        return qr.norm(qi, robot.getJoint(name))
      })
      waterfall.push(vals, wrapped)
      lastT = tt
    }
    if (netA > 0.01) {
      const fr = ep.frames[Math.min(ep.frames.length - 1, Math.round(tt * ep.fps))]
      net.draw(dt, actIdx.map((ai) => ar.norm(ai, fr.a[ai])), video)
    } else if (net.alpha === 0) net.draw(dt, [], null)
  })

  // ── scroll wiring ──
  ScrollTrigger.create({
    trigger: stepsEl,
    start: 'top 60%',
    end: 'bottom 40%',
    onUpdate: (self) => {
      progress = self.progress
    },
    onRefresh: (self) => {
      progress = self.progress
    },
  })
  setStep(0, true)
  const stepTriggers = steps.map((el, i) =>
    ScrollTrigger.create({
      trigger: el,
      start: 'top 55%',
      end: 'bottom 55%',
      onToggle: (self) => self.isActive && setStep(i),
    }),
  )
  // entering mid-way (deep link / fast scroll): start on the step that is already active
  const already = stepTriggers.findIndex((st) => st.isActive)
  if (already > 0) setStep(already)
  else if (stepTriggers.length && stepTriggers[stepTriggers.length - 1].progress >= 1) setStep(steps.length - 1)

  // ── video only plays while the stage is on screen and the player runs ──
  let onScreen = false
  const syncVideo = () => {
    if (onScreen && player.playing && (s.running || !s.reducedMotion)) video.play().catch(() => {})
    else video.pause()
  }
  new IntersectionObserver(([e]) => {
    onScreen = e.isIntersecting
    syncVideo()
  }, { rootMargin: '80px' }).observe(stageEl)

  const setPlayUi = (playing: boolean) => {
    hud.play.setAttribute('aria-pressed', String(playing))
    hud.play.classList.toggle('is-paused', !playing)
    hud.play.innerHTML = playing
      ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg><span>${t({ en: 'Pause', de: 'Pause' })}</span>`
      : `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg><span>${t({ en: 'Play replay', de: 'Replay abspielen' })}</span>`
  }
  if (reduced) {
    player.pause()
    setPlayUi(false)
  }
  hud.play.addEventListener('click', () => {
    if (player.playing) {
      player.pause()
      setPlayUi(false)
    } else {
      s.start()
      player.play()
      setPlayUi(true)
    }
    syncVideo()
  })
  onLangChange(() => setPlayUi(player.playing))
}
