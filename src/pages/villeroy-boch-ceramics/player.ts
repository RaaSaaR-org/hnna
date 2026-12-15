/**
 * Hero "Touch Test" player: 3D scene + director camera + HUD + controls (play/pause, scrub, camera presets,
 * AI view, glaze, future kit), theatre mode, robot-POV inset (scissor render after post-processing).
 */
import * as THREE from 'three'
import { t as tr, onLangChange, isMobile, lenis, isPresenting } from '../../shared'
import { createRobotScene, lerpShot, ease, type RobotScene, type Shot } from '../../shared/three'
import { buildStudio, TARGET, BASIN, DECK_Y, type Studio } from './studio'
import { buildTouchTest, BEATS, DURATION, type TouchTest } from './touchtest'
import { BEAT_COPY, CAMERA_COPY, TAG_COPY } from './copy'
import { drawTactile } from './tactile'

type CamMode = 'director' | 'overview' | 'hands' | 'top' | 'head' | 'free'

/**
 * Hero framing while the intro text is visible (desktop, director camera): the director frame is shown at 1/zoom
 * with its top-left corner at (x·width, y·height), i.e. pulled back into the right/lower part of the hero so the
 * robot clears the header nav and the raised hand stays off the eyebrow and headline. Done with setViewOffset only,
 * so the director shots themselves are untouched; theatre mode eases back to the full frame.
 */
const HERO_FRAME = { zoom: 1.35, x: 0.37, y: 0.22 }
/** very wide screens (2560 projector / monitor): the robot stood small and low in the right half, with an empty band
 *  next to the text column; less pull-back (the frame is shown at 1/zoom), a little further left and higher */
const HERO_FRAME_XL = { zoom: 1.15, x: 0.3, y: 0.15 }
/** where the theatre holds when it was opened for the concept ("Watch the concept", the future-kit toggle): the kit
 *  has placed the sticker (✓ on target · concept), before the robot turns back to silver and the loop starts over */
const KIT_HOLD = 39.7

export const STAGE_OPTS = { kind: 'none' as const, background: '#0b1014', fog: 0.028, dust: true, rim: true, exposure: 1.15 }
/** post-processing for both UC-02 stages: no bloom (it turned the emissive accents and the coloured light on the
 *  glossy ceramic into coloured halos; design rule 12/2026), a neutral vignette and fine grain only */
export const POST_OPTS = { bloom: false as const, vignette: 0.6, grain: 0.012 }

const sstep = (a: number, b: number, x: number) => {
  const k = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1)
  return k * k * (3 - 2 * k)
}

let disc: THREE.Texture | null = null
/** hard-edged white disc (no soft falloff) for round dust motes */
const discTexture = () => {
  if (disc) return disc
  const c = document.createElement('canvas')
  c.width = c.height = 32
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'
  g.beginPath()
  g.arc(16, 16, 14, 0, Math.PI * 2)
  g.fill()
  return (disc = new THREE.CanvasTexture(c))
}

/**
 * UC-02 look on top of the shared stage: neutral light only. The shared orange back light and blue head rim painted
 * coloured light pools and halos on the glossy basin and the silver shell; here they are a warm-white and a
 * cool-white accent. The floating dust becomes small, round, neutral motes (square orange points near the camera
 * read as rendering artefacts on a projector).
 */
export function tuneStage(s: RobotScene) {
  s.stage.key.intensity = 1.2
  s.stage.warm.color.set('#fff1e4')
  s.stage.warm.intensity = 2.6
  s.stage.rim.color.set('#e9eff5')
  s.stage.rim.intensity = Math.min(s.stage.rim.intensity, 4)
  s.stage.group.traverse((o) => {
    const p = o as THREE.Points
    if (!p.isPoints) return
    const m = p.material as THREE.PointsMaterial
    m.color.set('#b7c0c7')
    m.map = discTexture()
    m.alphaTest = 0.5
    m.opacity = 0.32
    m.size = 0.007
    m.blending = THREE.NormalBlending
    m.needsUpdate = true
  })
}

/**
 * Hero shot while the intro text is visible: one calm wide shot that slowly sways, leans in a little while the hand
 * works and looks down on the basin for the placement. It always frames the whole robot and the basin (the cutting
 * director close-ups played under the headline and cropped the robot); theatre mode eases over to the director.
 */
const HERO_T = new THREE.Vector3(-0.05, 0.97, 0.36)
export function heroShot(t: number): Shot {
  const work = sstep(8.4, 10.8, t) * (1 - sstep(26.4, 28.4, t))
  const place = sstep(19.6, 21.6, t) * (1 - sstep(26.4, 28.4, t))
  const pull = sstep(28.2, 29.8, t) * (1 - sstep(30.4, 32, t))
  const kit = sstep(33, 35, t) * (1 - sstep(39.4, 40.8, t))
  const az = THREE.MathUtils.degToRad(-29 + 8 * Math.sin((t / DURATION) * Math.PI * 2))
  const el = THREE.MathUtils.degToRad(14.5 + 8 * place + 4 * kit)
  const r = 2.42 - 0.22 * work + 0.18 * pull - 0.14 * kit
  return {
    position: [HERO_T.x + r * Math.sin(az) * Math.cos(el), HERO_T.y + r * Math.sin(el), HERO_T.z + r * Math.cos(az) * Math.cos(el)],
    target: [HERO_T.x, HERO_T.y - 0.03 * place, HERO_T.z],
    fov: 32,
  }
}
/** "Fire glaze": a three-quarter view of the basin, so the glaze sweep is actually on screen */
const GLAZE_SHOT: Shot = { position: [-0.6, 1.38, 1.3], target: [0.06, 0.88, 0.47], fov: 30 }
const GLAZE_HOLD = 3.6

export interface HeroPlayer {
  s: RobotScene
  st: Studio
  tt: TouchTest
  seek(t: number): void
  play(): void
  pause(): void
  enterTheatre(): void
  /** where leaving the theatre returns to (document y), set by watchFuture; null = stay at the hero */
  setReturn(y: number | null): void
  /** stop the clock at this time (theatre only) and hold the frame until the visitor plays on or leaves */
  hold(t: number | null): void
}

/** a short cut to the page colour hides a jump (watchFuture and its way back) */
function veilJump(go: () => void) {
  const veil = document.createElement('div')
  veil.className = 'uc2-veil'
  document.body.append(veil)
  veil.getBoundingClientRect()
  veil.classList.add('is-on')
  window.setTimeout(() => {
    go()
    requestAnimationFrame(() => requestAnimationFrame(() => veil.classList.remove('is-on')))
    window.setTimeout(() => veil.remove(), 700)
  }, 260)
}
const jumpTo = (y: number) => {
  if (lenis) lenis.scrollTo(y, { immediate: true, force: true })
  else window.scrollTo({ top: y, behavior: 'instant' as ScrollBehavior })
}

export async function mountHeroPlayer(hero: HTMLElement): Promise<HeroPlayer | null> {
  const mount = hero.querySelector<HTMLElement>('#uc2-hero3d')!
  const mobile = isMobile()
  let s: RobotScene
  try {
    s = await createRobotScene(mount, {
      look: 'silver',
      pose: 'ready',
      stage: STAGE_OPTS,
      controls: !mobile,
      parallax: 0,
      post: POST_OPTS,
      poster: 'media/villeroy-boch-ceramics/touch-test-render.jpg',
      label: {
        en: 'Interactive 3D touch test: an exact 3D model of the Unitree G1 with Dex3 hands tries to coat a decor spot on a washbasin and place a sticker (illustrative motion)',
        de: 'Interaktiver 3D-Touch-Test: ein exaktes 3D-Modell des Unitree G1 mit Dex3-Händen bestreicht eine Dekorstelle und setzt einen Aufkleber (illustrative Bewegung)',
      },
    })
  } catch (e) {
    hero.classList.add('is-fallback')
    document.documentElement.classList.add('uc2-no3d')
    console.warn('[hnna] UC-02 hero 3D fallback:', e)
    return null
  }
  tuneStage(s)
  const st = buildStudio(s.scene, s.renderer, s.robot, { mobile })
  const tt = buildTouchTest(s, st)
  const reduced = s.reducedMotion

  // ── DOM ──
  const q = <T extends Element = HTMLElement>(sel: string) => hero.querySelector(sel) as T
  const playBtn = q<HTMLButtonElement>('[data-play]')
  const scrub = q<HTMLInputElement>('[data-scrub]')
  const timeEl = q('[data-time]')
  const beatEl = q('[data-beat-label]')
  const camSel = q<HTMLSelectElement>('[data-camera]')
  const ticks = q('[data-ticks]')
  const beatsList = q('[data-hud-beats] ol')
  const forceEl = q('[data-hud-force]')
  const forceBar = q('.uc2-gauge__bar')
  const tactEl = q('[data-hud-tactile]')
  const tactCanvas = tactEl.querySelector('canvas')!
  const tactCtx = tactCanvas.getContext('2d')!
  const headEl = q('[data-hud-headcam]')
  const headFrame = q('.uc2-headcam__frame')
  const errEl = q('[data-hud-error]')
  const verdictEl = q('[data-hud-verdict]')
  const futureEl = q('[data-hud-future]')
  const cleanEl = q('[data-hud-clean]')
  const captionEl = q('[data-hud-caption]')
  const tagsEl = q('[data-hud-tags]')
  const toggles = {
    ai: q<HTMLButtonElement>('[data-toggle="ai"]'),
    glaze: q<HTMLButtonElement>('[data-toggle="glaze"]'),
    future: q<HTMLButtonElement>('[data-toggle="future"]'),
  }
  if (mobile) camSel.querySelector('option[value="free"]')?.remove()
  // player bar height (wraps to two rows on phones): the theatre caption sits above it (page.css)
  const playerBar = q('.uc2-player')
  new ResizeObserver(() => hero.style.setProperty('--player-h', `${playerBar.offsetHeight}px`)).observe(playerBar)
  // the HUD tactile canvas follows its CSS size (rem panel) at device resolution: it was a fixed 240 × 170 bitmap,
  // upscaled and soft on a projector
  new ResizeObserver(() => {
    const w = tactCanvas.clientWidth
    if (!w) return
    const dpr = Math.min(2, devicePixelRatio || 1)
    tactCanvas.width = Math.round(w * dpr)
    tactCanvas.height = Math.round(((w * 170) / 240) * dpr)
    drawTactile(tactCtx, tactCanvas.width, tactCanvas.height, tt.tactile(time))
  }).observe(tactCanvas)

  // beat list + scrub ticks
  const beatLis = BEATS.map((b) => {
    const li = document.createElement('li')
    li.innerHTML = `<span class="uc2-beats__name"></span><span class="uc2-beats__bar"><i></i></span>`
    beatsList.append(li)
    const tick = document.createElement('button')
    tick.type = 'button'
    tick.className = 'uc2-tick'
    tick.style.left = `${(b.t0 / DURATION) * 100}%`
    tick.addEventListener('click', () => {
      holdAt = null
      enterTheatre()
      setTime(b.t0 + 0.01)
    })
    ticks.append(tick)
    return { li, bar: li.querySelector('i') as HTMLElement, name: li.querySelector('.uc2-beats__name') as HTMLElement, tick, b }
  })
  const relabel = () => {
    beatLis.forEach(({ name, tick, b }) => {
      name.textContent = tr(BEAT_COPY[b.id].label)
      tick.title = tick.ariaLabel = tr(BEAT_COPY[b.id].label)
    })
    camSel.querySelectorAll('option').forEach((o) => (o.textContent = tr(CAMERA_COPY[o.value])))
    tags.forEach((tg) => {
      tg.label.textContent = tr(TAG_COPY[tg.key])
      tg.size = null
    })
    lastBeat = ''
    lastValueText = ''
    s.requestRender()
  }

  // world-space tags (DOM, projected)
  const tagDefs: { key: keyof typeof TAG_COPY; pos: () => THREE.Vector3; on: () => boolean; left?: boolean }[] = []
  const tags = (['basin', 'spot', 'brush', 'sticker', 'vla', 'cam'] as const).map((key) => {
    const el = document.createElement('div')
    el.className = key === 'vla' ? 'uc2-tag uc2-tag--left' : 'uc2-tag'
    el.innerHTML = '<i></i><span></span>'
    tagsEl.append(el)
    return { key, el, label: el.querySelector('span') as HTMLElement, shown: false, size: null as null | { w: number; h: number }, off: '' }
  })
  const basinTop = new THREE.Vector3(BASIN.x + 0.04, DECK_Y + 0.02, BASIN.z + 0.06)
  const tmp = new THREE.Vector3()
  tagDefs.push(
    { key: 'basin', pos: () => basinTop, on: () => tt.aiView || cur.perceive > 0.5 },
    { key: 'spot', pos: () => TARGET, on: () => tt.aiView || cur.perceive > 0.6 || (cur.t > 20.6 && cur.t < 23) },
    { key: 'brush', pos: () => tmp.setFromMatrixPosition(st.brush.matrix).add(new THREE.Vector3(0, 0.07, 0)), on: () => tt.aiView || (cur.t > 8.6 && cur.t < 11.5) },
    { key: 'sticker', pos: () => new THREE.Vector3().setFromMatrixPosition(st.sticker.mesh.matrix), on: () => tt.aiView || (cur.t > 17 && cur.t < 20.4) },
    // the model node floats at the top right of the frame: its label hangs below-left of it (above it, the tag was off
    // screen and the node read as a decoration on the projector)
    { key: 'vla', pos: () => st.vla.position.clone().add(new THREE.Vector3(0, -0.075, 0)), on: () => cur.future > 0.5, left: true },
    // the wrist-camera tag only in the theatre (in the hero it crowded the concept beat next to the model tag)
    { key: 'cam', pos: () => st.camR.getWorldPosition(new THREE.Vector3()), on: () => theatre && cur.future > 0.5 && cur.t < 34.5 },
  )

  // ── state ──
  let time = reduced ? 24.9 : 0
  let playing = !reduced
  let mode: CamMode = 'director'
  let theatre = false
  let returnY: number | null = null
  /** theatre clock stop (KIT_HOLD) while the concept beat was asked for; held = the clock stopped there */
  let holdAt: number | null = null
  let held = false
  let glazeTarget = 0
  let shift = reduced ? 1 : 0 // 0..1 blend of the hero framing offset
  let heroMix = 1 // 0..1 blend: director shot (theatre) <-> calm hero shot (intro)
  let glazeAt = -1e9 // s.time when "Fire glaze" was pressed (the camera visits the basin)
  let lastBeat = ''
  let lastValueText = ''
  let cur = tt.state(time)
  let tactAcc = 0
  const headCam = new THREE.PerspectiveCamera(58, 4 / 3, 0.07, 20)
  let insetOn = false

  const setTime = (x: number) => {
    time = THREE.MathUtils.clamp(x, 0, DURATION)
    s.requestRender()
  }
  const setPlaying = (p: boolean) => {
    playing = p
    if (p) held = false
    playBtn.classList.toggle('is-paused', !p)
    playBtn.setAttribute('aria-label', p ? tr({ en: 'Pause', de: 'Pause' }) : tr({ en: 'Play', de: 'Abspielen' }))
    if (p) s.start()
    s.requestRender()
  }
  setPlaying(playing)

  // theatre = immersive full-bleed mode: html.is-immersive hides the site header and locks page scroll (shared CSS + Lenis)
  const setImmersive = (on: boolean) => document.documentElement.classList.toggle('is-immersive', on)
  // the orbit/keyboard hint shows for a few seconds after entering theatre mode, never on top of the caption for long
  let hintTimer = 0
  const hideHint = () => {
    clearTimeout(hintTimer)
    hero.classList.remove('is-hint')
  }
  const enterTheatre = () => {
    if (theatre) return
    theatre = true
    // the theatre is exactly one screen (page.css) and the page is locked while immersed: bring the hero to the top
    // first, or its player bar could sit below the fold with no way to scroll to it
    const top = hero.getBoundingClientRect().top + scrollY
    if (Math.abs(scrollY - top) > 1) {
      if (lenis && !reduced) lenis.scrollTo(top, { duration: 0.7, force: true })
      else window.scrollTo({ top, behavior: 'instant' as ScrollBehavior })
    }
    hero.classList.add('is-theatre', 'is-hint')
    clearTimeout(hintTimer)
    hintTimer = window.setTimeout(hideHint, 5000)
    setImmersive(true)
    s.start()
  }
  const exitTheatre = () => {
    if (!theatre || leaving) return
    const back = returnY
    returnY = null
    // opened from further down the page ("Watch the concept in 3D"): go back there behind the veil, so a presenter
    // lands on the stop they came from instead of the hero
    if (back !== null && !reduced) {
      leaving = true
      return veilJump(() => {
        leaving = false
        leave(back)
      })
    }
    leave(back)
  }
  let leaving = false
  const leave = (back: number | null) => {
    theatre = false
    hero.classList.remove('is-theatre')
    hideHint()
    glazeAt = -1e9
    setImmersive(false)
    if (back !== null) {
      requestAnimationFrame(() => jumpTo(back))
      // presenter: the "watch the concept" button kept the focus, and after Esc its focus ring sat next to the
      // decision tree on the projector (critique r3). Keyboard visitors off the presenter keep their focus.
      const a = document.activeElement as HTMLElement | null
      if (isPresenting() && a && a !== document.body && !hero.contains(a)) a.blur()
    }
    // back to the intro poster: calm hero camera, no AI overlay, and the loop ends on the verdict (the concept beat
    // would sit under the intro text)
    if (tt.aiView) {
      tt.setAiView(false)
      toggles.ai.setAttribute('aria-pressed', 'false')
      hero.classList.remove('is-ai')
    }
    if (mode !== 'director') setMode('director')
    // the hero loop plays on (it runs through the concept beat too); a frame held for the concept plays on as well
    holdAt = null
    if (held && !reduced) setPlaying(true)
    held = false
    s.requestRender()
  }

  // ── camera ──
  const SHOT_OVERVIEW: Shot = { position: [-1.35, 1.55, 2.25], target: [-0.05, 0.98, 0.36], fov: 32 }
  const SHOT_TOP: Shot = { position: [-0.14, 1.42, 0.66], target: [-0.06, 0.9, 0.41], fov: 34 }
  const setMode = (m: CamMode) => {
    mode = m
    camSel.value = m
    hero.classList.toggle('is-free', m === 'free')
    if (m === 'overview') s.rig.flyTo(SHOT_OVERVIEW, 1.2)
    if (m === 'top') s.rig.flyTo(SHOT_TOP, 1.2)
    s.requestRender()
  }
  // a real orbit drag (not a plain click on the scene) switches to free orbit + theatre; a click must not lock the page
  if (s.rig.controls) {
    let down: { x: number; y: number } | null = null
    s.canvas.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }))
    s.canvas.addEventListener('pointermove', (e) => {
      if (!down || !e.buttons || Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6) return
      down = null
      if (mode !== 'free') setMode('free')
      enterTheatre()
      hideHint()
    })
    addEventListener('pointerup', () => (down = null))
  }
  const palmPos = new THREE.Vector3()
  const headPose = (cam: THREE.PerspectiveCamera) => {
    const link = s.robot.link('d435_link')
    link.updateWorldMatrix(true, false)
    const p = link.getWorldPosition(new THREE.Vector3())
    const fwd = new THREE.Vector3(1, 0, 0).transformDirection(link.matrixWorld)
    const up = new THREE.Vector3(0, 0, 1).transformDirection(link.matrixWorld)
    cam.position.copy(p).addScaledVector(fwd, 0.02)
    cam.up.copy(up)
    cam.lookAt(p.add(fwd))
  }
  const updateCamera = (dt: number) => {
    // "Robot POV" tilts camera.up to the head link; every other view needs world-up again (QA 12/2026: after the
    // head view, all later shots were rolled by the head's tilt)
    if (mode !== 'head' && (s.camera.up.x !== 0 || s.camera.up.y !== 1 || s.camera.up.z !== 0)) s.camera.up.set(0, 1, 0)
    if (s.rig.isFlying) return
    // intro: calm hero shot; theatre: the cutting director shots. Eased both ways (~1 s), so entering or leaving the
    // theatre is one continuous camera move instead of a cut
    const k = reduced || dt === 0 ? 1 : 1 - Math.exp(-dt * 3)
    heroMix += ((theatre ? 0 : 1) - heroMix) * k
    if (mode === 'director') {
      let shot = tt.shotAt(time)
      if (heroMix > 0.001) shot = lerpShot(shot, heroShot(time), ease.inOutCubic(heroMix))
      // "Fire glaze": glide to the basin for the glaze sweep, then back to the story. Theatre only: leaving the theatre
      // mid-glide must end on the calm hero shot, not on the basin close-up behind the headline.
      const g = sstep(0, 0.9, s.time - glazeAt) * (1 - sstep(GLAZE_HOLD, GLAZE_HOLD + 1, s.time - glazeAt)) * (1 - heroMix)
      if (g > 0.001) shot = lerpShot(shot, GLAZE_SHOT, ease.inOutCubic(g))
      s.rig.set(shot)
    } else if (mode === 'hands') {
      s.robot.palm('right').getWorldPosition(palmPos)
      s.rig.set({ position: [palmPos.x - 0.46, palmPos.y + 0.26, palmPos.z + 0.54], target: [palmPos.x + 0.02, palmPos.y - 0.04, palmPos.z + 0.05], fov: 32 })
    } else if (mode === 'head') {
      headPose(s.camera)
      s.camera.fov = 52
    }
    // hero composition (desktop, intro visible): frame every director shot in the right part of the hero and a bit lower,
    // so the robot clears the header nav and the raised hand stays off the eyebrow/headline. Eased out in theatre mode.
    const w = mount.clientWidth
    const h = mount.clientHeight
    const want = !theatre && w > 900 && mode === 'director' ? 1 : 0
    shift += (want - shift) * k
    if (shift > 0.002) {
      const F = w >= 2200 ? HERO_FRAME_XL : HERO_FRAME
      const z = 1 + (F.zoom - 1) * shift
      s.camera.setViewOffset(w, h, -w * F.x * shift * z, -h * F.y * shift * z, w * z, h * z)
    }
    else if (s.camera.view) s.camera.clearViewOffset()
    s.camera.updateProjectionMatrix()
  }

  // ── robot-POV inset: rendered after post-processing into the HUD frame rect ──
  if (s.post) {
    const orig = s.post.render
    s.post.render = (tm: number) => {
      orig(tm)
      if (!insetOn || mode === 'head') return
      const cr = s.canvas.getBoundingClientRect()
      const fr = headFrame.getBoundingClientRect()
      if (fr.width < 10) return
      const x = fr.left - cr.left
      const y = cr.bottom - fr.bottom
      headCam.aspect = fr.width / fr.height
      headCam.updateProjectionMatrix()
      headPose(headCam)
      const r = s.renderer
      r.setScissorTest(true)
      r.setScissor(x, y, fr.width, fr.height)
      r.setViewport(x, y, fr.width, fr.height)
      r.render(s.scene, headCam)
      r.setScissorTest(false)
      r.setViewport(0, 0, cr.width, cr.height)
    }
  }

  // ── HUD ──
  const show = (el: HTMLElement, on: boolean) => {
    if (el.classList.contains('is-on') !== on) el.classList.toggle('is-on', on)
  }
  let lastDesat = -1
  // what a 3D tag must not cover: the HUD panels, the verdict, the concept pill, the caption, the player bar; in the
  // hero also the intro text
  const hudObstacles = Array.from(hero.querySelectorAll('.uc2-hud .hud-panel, .uc2-headcam, .uc2-verdict__stamp, .uc2-verdict__list, .uc2-verdict__yet, .uc2-future, .uc2-caption, .uc2-player'))
  const introObstacles = Array.from(hero.querySelectorAll('.uc2-hero__content > *'))
  const updateHud = (dt: number) => {
    cur = tt.state(time)
    const b = cur.beat
    if (b.id !== lastBeat) {
      lastBeat = b.id
      beatEl.textContent = tr(BEAT_COPY[b.id].label)
      captionEl.textContent = tr(BEAT_COPY[b.id].caption)
      beatLis.forEach((x) => x.li.classList.toggle('is-active', x.b === b))
      toggles.future.setAttribute('aria-pressed', String(b.id === 'future'))
    }
    beatLis.forEach((x) => (x.bar.style.transform = `scaleX(${THREE.MathUtils.clamp((time - x.b.t0) / (x.b.t1 - x.b.t0), 0, 1)})`))
    scrub.value = time.toFixed(2)
    const vt = `${Math.round(time)} s · ${tr(BEAT_COPY[b.id].label)}`
    if (vt !== lastValueText) scrub.setAttribute('aria-valuetext', (lastValueText = vt))
    scrub.style.setProperty('--p', `${(time / DURATION) * 100}%`)
    timeEl.textContent = `${time.toFixed(1)} s`
    show(forceEl, cur.contact > 0.05)
    if (cur.contact > 0.05) {
      forceBar.style.transform = `scaleX(${Math.min(1, cur.force / 0.8)})`
      forceEl.classList.toggle('is-over', cur.force > 0.55)
    }
    const touching = Math.max(cur.gripBrush, cur.pinch, cur.kitPinch)
    show(tactEl, touching > 0.05)
    tactAcc += dt
    if (touching > 0.05 && (tactAcc > 0.06 || dt === 0)) {
      tactAcc = 0
      drawTactile(tactCtx, tactCanvas.width, tactCanvas.height, tt.tactile(time))
    }
    insetOn = cur.occluded > 0.3 || (tt.aiView && cur.t > 17 && cur.t < 28)
    show(headEl, insetOn)
    show(errEl, cur.error > 0.2)
    show(verdictEl, cur.verdict > 0.15)
    // the hero verdict takes the beat list's slot (page.css)
    if (hero.classList.contains('is-verdict') !== cur.verdict > 0.15) hero.classList.toggle('is-verdict', cur.verdict > 0.15)
    show(futureEl, cur.future > 0.3)
    // hero (desktop): the concept pill takes the verdict's slot at the top right (page.css)
    if (hero.classList.contains('is-future') !== cur.future > 0.3) hero.classList.toggle('is-future', cur.future > 0.3)
    show(cleanEl, cur.clean > 0)
    const d = Math.round(cur.desat * 20) / 20
    if (d !== lastDesat) {
      lastDesat = d
      mount.style.filter = d > 0 ? `saturate(${1 - 0.8 * d}) brightness(${1 - 0.18 * d})` : ''
    }
    // tags: a label that would overlap a HUD panel, the verdict, the concept pill, the caption, the intro text or a
    // label placed before it moves below that obstacle (the dot stays on its 3D point); 6 px between boxes; labels stay
    // inside the frame; a label with no free slot fades out instead of overlapping. In the wide hero shot "basin" and
    // "decor spot" are only a few pixels apart.
    const w = mount.clientWidth
    const h = mount.clientHeight
    const anyOn = tagDefs.some((d) => d.on())
    const placed: { x: number; y: number; w: number; h: number }[] = []
    if (anyOn) {
      const mr = mount.getBoundingClientRect()
      const range = document.createRange()
      const add = (el: Element | null, text = false) => {
        if (!el) return
        // intro text: the box of its lines (a block paragraph spans the whole container width)
        if (text) range.selectNodeContents(el)
        const r = text ? range.getBoundingClientRect() : el.getBoundingClientRect()
        if (r.width < 2 || r.height < 2) return
        const cs = getComputedStyle(el)
        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.15) return
        placed.push({ x: r.left - mr.left, y: r.top - mr.top, w: r.width, h: r.height })
      }
      hudObstacles.forEach((el) => add(el))
      if (!theatre) introObstacles.forEach((el) => add(el, true))
    }
    const GAP = 6
    const EDGE = 12
    tags.forEach((tg, i) => {
      const def = tagDefs[i]
      const on = def.on()
      let vis = false
      if (on) {
        const p = def.pos().clone().project(s.camera)
        vis = p.z < 1 && Math.abs(p.x) < 0.95 && Math.abs(p.y) < 0.92
        if (vis) {
          const x = ((p.x + 1) / 2) * w
          const y = ((1 - p.y) / 2) * h
          tg.el.style.transform = `translate(${x}px, ${y}px)`
          const sz = (tg.size ??= { w: tg.label.offsetWidth, h: tg.label.offsetHeight })
          if (!sz.w) tg.size = null // not laid out yet: measure again next frame
          // label above-right of its dot (the model tag: left of it), kept inside the frame
          let lx = def.left ? x - 10 - sz.w : x + 12
          lx = Math.min(Math.max(lx, EDGE), w - sz.w - EDGE)
          let ly = Math.max(EDGE, y - 14 - sz.h / 2)
          let free = false
          for (let pass = 0; pass < 4; pass++) {
            const hit = placed.find((r) => lx < r.x + r.w + GAP && lx + sz.w + GAP > r.x && ly < r.y + r.h + GAP && ly + sz.h + GAP > r.y)
            if (!hit) {
              free = true
              break
            }
            ly = hit.y + hit.h + GAP
          }
          if (ly + sz.h > h - EDGE) free = false
          if (free && sz.w) {
            placed.push({ x: lx, y: ly, w: sz.w, h: sz.h })
            const off = `${Math.round(lx - x)}px ${Math.round(ly - y)}px`
            if (off !== tg.off) tg.label.style.translate = tg.off = off
          } else vis = false
        }
      }
      if (tg.shown !== vis) {
        tg.shown = vis
        tg.el.classList.toggle('is-on', vis)
      }
    })
  }

  // ── loop ──
  s.onTick((dt) => {
    if (playing) {
      const prev = time
      time = (time + dt) % DURATION
      // the hero loop runs through the concept beat ("Not yet." → next: touch + close-range view + the right tool).
      // Opened for the concept, the theatre stops on its end frame instead of wrapping back to the intro.
      if (holdAt !== null && theatre && prev <= holdAt && (time >= holdAt || time < prev)) {
        time = holdAt
        holdAt = null
        setPlaying(false)
        held = true
      }
    }
    tt.seek(time)
    if (glazeTarget !== st.glaze.value) {
      const k = reduced ? 1 : dt * 0.42
      st.glaze.value = glazeTarget > st.glaze.value ? Math.min(glazeTarget, st.glaze.value + k) : Math.max(glazeTarget, st.glaze.value - k)
      if (reduced) s.requestRender()
    }
    updateCamera(dt)
    st.tick(s.time, s.renderer.domElement.width, s.renderer.domElement.height)
    updateHud(dt)
  })

  // ── controls ──
  playBtn.addEventListener('click', () => {
    holdAt = null
    setPlaying(!playing)
  })
  let wasPlaying = false
  scrub.addEventListener('pointerdown', () => {
    holdAt = null
    wasPlaying = playing
    setPlaying(false)
    enterTheatre()
  })
  scrub.addEventListener('input', () => {
    holdAt = null
    if (playing) setPlaying(false)
    setTime(Number(scrub.value))
  })
  scrub.addEventListener('change', () => {
    if (wasPlaying && !reduced) setPlaying(true)
    wasPlaying = false
  })
  // keyboard scrubbing: the range step is 0.01 s for a smooth drag, so the arrow keys move one second instead
  // (Shift: five); PageUp / PageDown stay with the browser and the presenter
  scrub.addEventListener('keydown', (e) => {
    const k = e.key
    const d = k === 'ArrowRight' || k === 'ArrowUp' ? 1 : k === 'ArrowLeft' || k === 'ArrowDown' ? -1 : 0
    if (!d || e.altKey || e.ctrlKey || e.metaKey) return
    e.preventDefault()
    holdAt = null
    if (playing) setPlaying(false)
    setTime(time + d * (e.shiftKey ? 5 : 1))
  })
  camSel.addEventListener('change', () => {
    setMode(camSel.value as CamMode)
    enterTheatre()
  })
  toggles.ai.addEventListener('click', () => {
    const v = !tt.aiView
    tt.setAiView(v)
    toggles.ai.setAttribute('aria-pressed', String(v))
    hero.classList.toggle('is-ai', v)
    enterTheatre()
    s.requestRender()
  })
  toggles.glaze.addEventListener('click', () => {
    glazeTarget = glazeTarget ? 0 : 1
    toggles.glaze.setAttribute('aria-pressed', String(!!glazeTarget))
    if (!reduced) glazeAt = s.time
    enterTheatre()
    if (!playing) s.start()
    s.requestRender()
  })
  // idempotent: always (re)plays the future-kit beat; aria-pressed follows the beat (updateHud)
  toggles.future.addEventListener('click', () => {
    enterTheatre()
    setTime(32.02)
    holdAt = KIT_HOLD
    toggles.future.setAttribute('aria-pressed', 'true')
    if (!reduced) setPlaying(true)
  })
  q('[data-exit]').addEventListener('click', exitTheatre)
  // "Enter the touch test" tells the story from the start (the intro loop may be anywhere in it)
  hero.querySelector('[data-theatre]')?.addEventListener('click', () => {
    holdAt = null
    enterTheatre()
    setMode('director')
    setTime(0)
    setPlaying(true)
  })
  addEventListener('keydown', (e) => {
    // only while immersed or when focus is inside the player: Space must keep scrolling the page otherwise
    if (!theatre && !hero.contains(document.activeElement)) return
    const r = hero.getBoundingClientRect()
    if (r.bottom < 80 || r.top > innerHeight * 0.5) return
    // Esc leaves the theatre from any control, the scrubber and the camera menu too (after a drag the focus stays on
    // the scrubber, and Esc did nothing)
    if (e.key === 'Escape' && theatre) return exitTheatre()
    const tag = (e.target as HTMLElement).tagName
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
    if (e.code === 'Space' && tag !== 'BUTTON' && tag !== 'A') {
      e.preventDefault()
      setPlaying(!playing)
    } else if (theatre && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      holdAt = null
      setTime(time + (e.key === 'ArrowRight' ? 1 : -1))
    }
  })
  onLangChange(relabel)
  relabel()
  if (import.meta.env.DEV) (window as any).__uc02 = { s, st, tt, go: (x: number) => { setPlaying(false); setTime(x) }, setMode, enterTheatre, exitTheatre, HERO_FRAME }

  return {
    s, st, tt,
    seek: setTime,
    play: () => setPlaying(true),
    pause: () => setPlaying(false),
    enterTheatre,
    setReturn: (y) => (returnY = y),
    hold: (x) => (holdAt = x),
  }
}

/**
 * Jump into the future-kit beat in the theatre (used by "Watch the concept" buttons). A short fade to the page
 * colour hides the jump to the hero; the old smooth scroll ran through the whole page for over a second.
 */
export function watchFuture(p: HeroPlayer | null) {
  const hero = document.querySelector<HTMLElement>('#demo')
  if (!hero) return
  // Esc / × brings the visitor back here (a presenter keeps their stop)
  const origin = scrollY
  const go = () => {
    jumpTo(hero.getBoundingClientRect().top + scrollY)
    if (!p) return
    p.setReturn(origin)
    p.seek(32.02)
    // hold the concept's end frame (orange concept robot, "✓ on target · concept") until Esc, no wrap to the intro
    p.hold(KIT_HOLD)
    p.enterTheatre()
    if (!p.s.reducedMotion) p.play()
  }
  if (!p || p.s.reducedMotion) return go()
  veilJump(go)
}
