/**
 * Landing hero: the real Unitree G1 + Dex3 (shared 3D module), cinematic intro (digital twin -> real),
 * pointer tracking, live joint telemetry, "AI view" as a staged x-ray (head-camera frustum, LiDAR pulse,
 * crisp HTML labels with leader lines from xray.ts; key X toggles it, Esc leaves), drag-to-orbit and a wave.
 * Scroll turns the robot back into its digital twin.
 */
import { onScrollProgress, gsap, prefersReducedMotion, isPresenting, getLang, onLangChange } from '../../shared'
import {
  createRobotScene, POSES, createCameraFrustum, createLidarPulse, animatePose, ease,
  THREE, type RobotScene, type Shot,
} from '../../shared/three'
import { createXray } from './xray'
import { roundDust } from './props'

const BASE = POSES.ready

/** Shots depend on the container aspect: robot right of the headline on wide screens, above it on portrait. */
function shotsFor(aspect: number): { main: Shot; intro: Shot } {
  if (aspect < 0.85) {
    return {
      main: { position: [0.6, 0.85, 4.3], target: [0.1, 0.2, 0], fov: 34 },
      intro: { position: [1.6, 2.4, 6.6], target: [0, 0.8, 0], fov: 34 },
    }
  }
  if (aspect < 1.35) {
    return {
      main: { position: [1.0, 1.25, 3.7], target: [-0.35, 0.9, 0], fov: 32 },
      intro: { position: [2.6, 2.2, 6.2], target: [-0.2, 0.9, 0], fov: 32 },
    }
  }
  return {
    main: { position: [0.43, 1.15, 3.1], target: [-0.53, 0.8, 0], fov: 30 }, // QA: nudged right so the head clears the headline
    intro: { position: [3.2, 2.4, 6.4], target: [-0.4, 0.95, 0], fov: 30 },
  }
}

export async function initHero(el: HTMLElement) {
  const hero = el.closest<HTMLElement>('.hero')!
  const reduced = prefersReducedMotion()
  const aspect = () => (el.clientWidth || innerWidth) / (el.clientHeight || innerHeight)
  let shots = shotsFor(aspect())

  let s: RobotScene
  try {
    s = await createRobotScene(el, {
      look: 'silver',
      pose: BASE,
      stage: { kind: 'plinth', fog: 0.07, dust: true, exposure: 0.74 }, // QA: 0.82 blew out the silver shell on real GPUs
      shot: reduced ? shots.main : shots.intro,
      parallax: 0.07,
      post: { bloom: { strength: 0.3, radius: 0.42, threshold: 1.15 }, vignette: 0.6 },
      poster: 'media/img/hero-g1-apple-zema.jpg',
      label: {
        en: 'Interactive 3D model of the real Unitree G1 with Dex3 hands. Move the pointer and it turns towards you.',
        de: 'Interaktives 3D-Modell des echten Unitree G1 mit Dex3-Händen. Bewegen Sie den Zeiger, und er dreht sich zu Ihnen.',
      },
    })
  } catch (e) {
    console.warn('[hnna] hero 3D fallback:', e)
    hero.classList.add('is-3d-fallback')
    return
  }
  const { robot, rig, scene } = s
  roundDust(scene)
  hero.classList.add('is-3d')
  // body bounds before any AI-view props are attached (the frustum would inflate them)
  const body = robot.bounds().clone()

  // ── AI view props ──
  const frustum = createCameraFrustum(robot, { length: 1.35 })
  frustum.setVisible(false)
  const lidar = createLidarPulse(robot, { maxRadius: 2.6 })
  lidar.object.visible = false
  scene.add(lidar.object)
  // crisp HTML labels + leader lines (replaces the world-space sprite labels)
  const xray = createXray(hero, s, { instant: reduced })
  // telemetry scan ring around the plinth (solid orange, kept below the bloom threshold: no colored glow)
  const scanRing = new THREE.Mesh(
    new THREE.RingGeometry(0.98, 1.0, 128),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff6700'), transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
  )
  scanRing.rotation.x = -Math.PI / 2
  scene.add(scanRing)

  // ── state ──
  let introScan = reduced ? 0 : 1
  let scrollScan = 0
  let ai = 0 // 0..1 eased
  let aiOn = false
  let waving = false
  let orbit = false
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 }
  const grips = { l: 0, r: 0 }
  let yawNow = 0.12

  addEventListener('pointermove', (e) => {
    pointer.x = (e.clientX / innerWidth) * 2 - 1
    pointer.y = (e.clientY / innerHeight) * 2 - 1
  }, { passive: true })

  const applyScan = () => robot.setScan(Math.max(introScan, scrollScan, ai), 'up')

  // ── idle motion (illustrative): breathing, gaze follows the pointer, Dex3 fingers flex ──
  s.onTick((dt, time) => {
    const k = 1 - Math.exp(-dt * 2.5)
    pointer.sx += (pointer.x - pointer.sx) * k
    pointer.sy += (pointer.y - pointer.sy) * k
    // robot faces +Z (towards the camera); positive yaw turns it to its left (= screen right)
    // AI view holds a steady three-quarter pose so the labels stay put while the presenter talks
    const yawTarget = orbit ? 0 : aiOn ? 0.3 : THREE.MathUtils.clamp(pointer.sx * 0.42 + 0.12, -0.5, 0.6)
    yawNow += (yawTarget - yawNow) * (aiOn ? 1 - Math.exp(-dt * 3) : 1)
    robot.setJoint('waist_yaw_joint', yawNow)
    robot.setJoint('waist_pitch_joint', 0.02 * Math.sin(time * 1.1) + pointer.sy * 0.05)
    robot.setJoint('waist_roll_joint', 0.012 * Math.sin(time * 0.7))
    if (!waving) {
      const sway = Math.sin(time * 0.9) * 0.035
      robot.setJoint('left_shoulder_pitch_joint', BASE.left_shoulder_pitch_joint + sway)
      robot.setJoint('right_shoulder_pitch_joint', BASE.right_shoulder_pitch_joint - sway)
      robot.setJoint('left_elbow_joint', BASE.left_elbow_joint + Math.sin(time * 0.9 + 1) * 0.05)
      robot.setJoint('right_elbow_joint', BASE.right_elbow_joint + Math.sin(time * 0.9 + 2) * 0.05)
      grips.l = 0.08 + 0.8 * Math.pow(Math.max(0, Math.sin(time * 0.75)), 3)
      grips.r = 0.08 + 0.8 * Math.pow(Math.max(0, Math.sin(time * 0.75 + 1.9)), 3)
      robot.grip('left', grips.l)
      robot.grip('right', grips.r)
    }
    robot.update()

    // AI view easing
    const target = aiOn ? 1 : 0
    ai += (target - ai) * (1 - Math.exp(-dt * 3.2))
    if (Math.abs(target - ai) < 0.001) ai = target
    applyScan()
    const show = ai > 0.02
    frustum.setVisible(show)
    lidar.object.visible = show
    if (show) lidar.update(dt)
    applyView(dt)
    xray?.update(ai, aiOn, dt)

    // scan ring sweeps up with the intro / AI seam
    const seam = Math.max(introScan, ai)
    ;(scanRing.material as THREE.MeshBasicMaterial).opacity = seam > 0.01 && seam < 0.99 ? 0.9 : ai * 0.25
    scanRing.position.y = robot.uniforms.uCut.value
    scanRing.scale.setScalar(0.32 + 0.06 * Math.sin(time * 3))
  })

  // ── live telemetry readout (values come from the robot's joints) ──
  const tele = (k: string) => hero.querySelector<HTMLElement>(`[data-tele="${k}"]`)
  // German page: decimal comma (the readout is rewritten every tick, so key L switches it too)
  const fmt = (v: number) => {
    const s = (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(3)
    return getLang() === 'de' ? s.replace('.', ',') : s
  }
  const elW = tele('waist'), elS = tele('rsp'), elE = tele('rel'), elL = tele('lg'), elR = tele('rg')
  const readout = () => {
    if (elW) elW.textContent = fmt(robot.getJoint('waist_yaw_joint'))
    if (elS) elS.textContent = fmt(robot.getJoint('right_shoulder_pitch_joint'))
    if (elE) elE.textContent = fmt(robot.getJoint('right_elbow_joint'))
    if (elL) elL.style.transform = `scaleX(${grips.l.toFixed(3)})`
    if (elR) elR.style.transform = `scaleX(${grips.r.toFixed(3)})`
  }
  let teleAcc = 0
  s.onTick((dt) => {
    teleAcc += dt
    if (teleAcc > 0.1) {
      teleAcc = 0
      readout()
    }
  })
  readout()
  onLangChange(readout)

  // ── intro: the digital twin materialises into the real robot ──
  if (!reduced) {
    rig.flyTo(shots.main, 2.6, ease.inOutCubic)
    const o = { v: 1 }
    gsap.to(o, { v: 0, duration: 2.4, delay: 0.35, ease: 'power2.inOut', onUpdate: () => (introScan = o.v) })
  } else {
    applyScan()
    s.requestRender()
  }

  // ── scroll: real -> digital twin as the hero leaves ──
  onScrollProgress(hero, (p) => {
    scrollScan = THREE.MathUtils.clamp((p - 0.12) * 1.7, 0, 1)
    if (s.reducedMotion) {
      applyScan()
      s.requestRender()
    }
  }, { start: 'top top', end: 'bottom top' })

  // ── framing: shift the projection (not the camera) so the robot never sits on the headline ──
  // Wide screens: centre the robot in the gap between the text column and the HUD.
  // Portrait: scale and lift the robot into the band between the header and the eyebrow.
  // AI view (x-ray): the copy fades out, so the robot moves into the open space and grows a little.
  // The offset is eased every frame (applyView), so entering or leaving the x-ray never jumps.
  const probe = new THREE.PerspectiveCamera()
  const corner = new THREE.Vector3()
  const title = hero.querySelector<HTMLElement>('.home-hero__title')
  const lead = hero.querySelector<HTMLElement>('.home-hero__lead')
  const eyebrow = hero.querySelector<HTMLElement>('.eyebrow')
  const telePanel = hero.querySelector<HTMLElement>('.home-hud__tele')
  const xrayShot = (): Shot => {
    const m = shots.main
    const k = 1.0 // same distance: the whole robot stays in frame, labels get the room around it
    return { ...m, position: m.position.map((p, i) => m.target[i] + (p - m.target[i]) * k) as Shot['position'] }
  }
  const activeShot = () => (aiOn ? xrayShot() : shots.main)
  /** Robot box in canvas pixels for the active shot, without view offset or zoom. */
  const projectMain = (w: number, h: number) => {
    const m = activeShot()
    probe.fov = m.fov ?? 32
    probe.aspect = w / h
    probe.position.set(...m.position)
    probe.lookAt(corner.set(...m.target))
    probe.updateMatrixWorld()
    probe.updateProjectionMatrix()
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? body.max.x : body.min.x, i & 2 ? body.max.y : body.min.y, i & 4 ? body.max.z : body.min.z).project(probe)
      const x = ((corner.x + 1) / 2) * w, y = ((1 - corner.y) / 2) * h
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
    }
    return { x0, x1, y0, y1 }
  }
  const textRight = () => {
    let r = 0
    if (title) {
      const range = document.createRange()
      range.selectNodeContents(title)
      for (const q of range.getClientRects()) r = Math.max(r, q.right)
    }
    if (lead) r = Math.max(r, lead.getBoundingClientRect().right)
    return r
  }
  const view = { x: 0, y: 0, z: 1, tx: 0, ty: 0, tz: 1, snap: true }
  const frame = () => {
    const w = el.clientWidth, h = el.clientHeight
    if (!w || !h) return
    const a = w / h
    const box = el.getBoundingClientRect()
    const header = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-h')) || 64
    let offX = 0, offY = 0, zoom = 1
    if (!orbit && a >= 1.35) {
      const hudLeft = telePanel && telePanel.offsetParent ? telePanel.getBoundingClientRect().left : box.right - w * 0.04
      // x-ray: telemetry hides, the robot sits slightly right of centre so both label columns fit
      const want = aiOn ? w * 0.56 : (textRight() + hudLeft) / 2 - box.left
      const p = projectMain(w, h)
      offX = THREE.MathUtils.clamp(want - (p.x0 + p.x1) / 2, -w * 0.18, w * 0.18)
    } else if (!orbit && a < 0.85 && eyebrow) {
      const top = header + 12 - box.top
      const bottom = aiOn ? h - 120 : eyebrow.getBoundingClientRect().top - 14 - box.top
      const p = projectMain(w, h)
      if (bottom > top) {
        const fit = (bottom - top) / (p.y1 - p.y0)
        zoom = THREE.MathUtils.clamp(fit, 0.5, aiOn ? 0.92 : 1)
        // zoom scales around the canvas centre; then centre the robot in the band,
        // or, if it cannot shrink enough (short phones), keep its head clear of the header
        const cy = h / 2
        const y0 = cy + (p.y0 - cy) * zoom, y1 = cy + (p.y1 - cy) * zoom
        offY = fit >= 0.5 ? (y0 + y1) / 2 - (top + bottom) / 2 : y0 - top
      }
    }
    view.tx = offX
    view.ty = offY
    view.tz = zoom
    if (view.snap || !s.running) {
      view.snap = false
      applyView(0, true)
    }
    s.requestRender()
  }
  function applyView(dt: number, force = false) {
    const k = force ? 1 : 1 - Math.exp(-dt * 3.2)
    view.x += (view.tx - view.x) * k
    view.y += (view.ty - view.y) * k
    view.z += (view.tz - view.z) * k
    if (Math.abs(view.tx - view.x) < 0.05) view.x = view.tx
    if (Math.abs(view.ty - view.y) < 0.05) view.y = view.ty
    if (Math.abs(view.tz - view.z) < 0.0005) view.z = view.tz
    const cam = s.camera
    const w = el.clientWidth, h = el.clientHeight
    if (!w || !h) return
    if (cam.zoom !== view.z) cam.zoom = view.z
    if (view.x || view.y) cam.setViewOffset(w, h, -view.x, view.y, w, h)
    else if (cam.view?.enabled) cam.clearViewOffset()
    else cam.updateProjectionMatrix()
  }
  frame()
  document.fonts?.ready.then(frame)

  // ── responsive shots ──
  let lastBucket = aspect() < 0.85 ? 0 : aspect() < 1.35 ? 1 : 2
  new ResizeObserver(() => {
    const a = aspect()
    const b = a < 0.85 ? 0 : a < 1.35 ? 1 : 2
    if (b !== lastBucket) {
      lastBucket = b
      shots = shotsFor(a)
      if (!orbit) rig.set(activeShot())
    }
    view.snap = true
    frame()
  }).observe(el)

  // ── tools ──
  const btn = (k: string) => hero.querySelector<HTMLButtonElement>(`[data-hero="${k}"]`)
  const aiBtn = btn('ai'), orbitBtn = btn('orbit'), waveBtn = btn('wave')
  const userMotion = () => s.reducedMotion && s.start()

  const setAi = (on: boolean) => {
    if (on === aiOn) return
    if (on && orbit) orbitBtn?.click()
    aiOn = on
    aiBtn?.setAttribute('aria-pressed', String(aiOn))
    hero.classList.toggle('is-ai', aiOn)
    if (s.reducedMotion && !s.running) {
      // no animation: jump straight to the end state and draw one frame (labels appear at once)
      ai = aiOn ? 1 : 0
      yawNow = aiOn ? 0.3 : 0.12
      if (!orbit) rig.set(activeShot())
      view.snap = true
      frame()
      applyScan()
      s.requestRender()
      requestAnimationFrame(() => s.requestRender())
      return
    }
    frame()
    if (!orbit) rig.flyTo(activeShot(), aiOn ? 1.4 : 1.1, ease.inOutCubic)
  }
  aiBtn?.addEventListener('click', () => setAi(!aiOn))
  // presenter shortcut: X toggles the x-ray while the hero is on screen; Esc leaves it.
  // Presenter mode: the x-ray is its own beat. At the hero, the first "next" key (PageDown / Space / →) switches it on
  // instead of scrolling; the next one goes on to the update band (present.ts skips keys whose default was prevented).
  // "Previous" (PageUp / Shift+Space / ←) in the x-ray switches it off again.
  addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
    const tgt = e.target as HTMLElement | null
    if (tgt && (tgt.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tgt.tagName))) return
    const inView = hero.getBoundingClientRect().bottom > innerHeight * 0.5
    if ((e.key === 'x' || e.key === 'X') && inView) setAi(!aiOn)
    else if (e.key === 'Escape' && aiOn) setAi(false)
    else if (isPresenting() && !orbit && scrollY < innerHeight * 0.2 && !document.documentElement.classList.contains('is-immersive')) {
      const space = e.key === ' ' || e.key === 'Spacebar'
      const next = e.key === 'PageDown' || e.key === 'ArrowRight' || (space && !e.shiftKey)
      const prev = e.key === 'PageUp' || e.key === 'ArrowLeft' || (space && e.shiftKey)
      if (!next && !prev) return
      // same focus rules as the presenter: widgets, focused links / buttons (Space) and custom key widgets keep their keys
      const a = document.activeElement as HTMLElement | null
      if (a && a !== document.body && a !== document.documentElement) {
        if (a.closest('[role="slider"], [role="tab"], [role="tablist"], [role="listbox"], [role="menu"], [role="radio"], [role="dialog"], [data-present-keys="off"], video, canvas')) return
        if (space && a.matches('a[href], button, summary')) return
      }
      if ((next && !aiOn) || (prev && aiOn)) {
        e.preventDefault()
        setAi(next)
        // QA (qa/final.mjs, qa/checks.mjs): a key that changed the picture without scrolling is a beat, not a stuck page
        const w = window as unknown as { __hnnaPresentBeats?: number }
        w.__hnnaPresentBeats = (w.__hnnaPresentBeats || 0) + 1
      }
    }
  })
  // leaving the hero ends the x-ray, so the page below never starts in it
  new IntersectionObserver(([e]) => !e.isIntersecting && setAi(false), { threshold: 0.2 }).observe(hero)

  orbitBtn?.addEventListener('click', () => {
    if (!orbit && aiOn) setAi(false)
    orbit = !orbit
    orbitBtn.setAttribute('aria-pressed', String(orbit))
    hero.classList.toggle('is-orbit', orbit)
    const c = rig.enableControls({ enableZoom: false, minDistance: 2, maxDistance: 6.5 })
    c.enabled = orbit
    frame()
    if (orbit) {
      rig.autoOrbit = 0
      c.target.set(0, 0.85, 0)
      rig.flyTo({ position: [0.4, 1.3, 3.6], target: [0, 0.85, 0], fov: 32 }, 1)
      userMotion()
    } else {
      s.canvas.style.touchAction = 'pan-y'
      rig.flyTo(shots.main, 1.2)
    }
  })

  waveBtn?.addEventListener('click', async () => {
    if (waving) return
    waving = true
    waveBtn.disabled = true
    userMotion()
    const right = (p: Record<string, number>) => Object.fromEntries(Object.entries(p).filter(([k]) => k.startsWith('right_')))
    await animatePose(s, robot, right(POSES.wave), 0.7)
    // wave the forearm a few times (illustrative)
    await new Promise<void>((done) => {
      let tt = 0
      const off = s.onTick((dt) => {
        tt += dt
        robot.setJoint('right_elbow_joint', -0.15 + Math.sin(tt * 9) * 0.32)
        robot.grip('right', 0.05)
        if (tt > 2) {
          off()
          done()
        }
      })
    })
    await animatePose(s, robot, right(BASE), 0.8)
    waving = false
    waveBtn.disabled = false
  })

  // keyboard-friendly: Escape leaves orbit mode
  hero.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && orbit) orbitBtn?.click()
  })
}
