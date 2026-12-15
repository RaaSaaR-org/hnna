/**
 * Hero "Body-in-White Cell" lab: interactive replay of the real ZeMA episode 236 on the G1 + Dex3.
 * Play / pause / scrub / speed, camera presets (director, robot eye with real-vs-twin split, side, top, orbit),
 * AI-view HUD (frustum, segmentation masks, 6 cm zone, action-chunk ghost), live telemetry, 43-joint waterfall.
 * Two presentation views on the same clock and scrubber: "side by side" (real head-camera video and the 3D twin
 * as two equal frames) and "cinema" (full-bleed auto-camera loop with large beat captions). Keys: T, C, Esc.
 */
import * as THREE from 'three'
import { t as tr, getLang, onLangChange, onScrollProgress, scrollToTarget, isMobile, isPresenting } from '../../shared'
import { createRobotScene, lerpShot, type Episode, type RobotScene, type Shot } from '../../shared/three'
import { createCell } from './cell'
import { Replay, calibrateCell } from './replay'
import { createOverlays } from './fx'
import { BEATS, CAMS, CINE, beatAt, cineAt, fitShot } from './data'

type CamMode = 'director' | 'eye' | 'side' | 'top' | 'orbit'
type ViewMode = 'normal' | 'theatre' | 'cinema'
// Robot-eye camera, matched by eye against the real ego_view frames of ep 236 (hands at the image edges,
// crate wall in the upper half): ~50° vertical FOV and ~15° more downward pitch than the URDF d435_link.
const EYE_VFOV = 50
const EYE_PITCH = THREE.MathUtils.degToRad(-15)
const TASK = 'put the metal plates into the gray box'

/**
 * `episode` may be pending (a promise, or a function that starts the fetch): the robot scene (GLB download)
 * is started first, so the GLB and the episode JSON load in parallel.
 */
export async function initLab(root: HTMLElement, episode: Episode | Promise<Episode> | (() => Promise<Episode>)) {
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel)!
  const $$ = <T extends Element = HTMLElement>(sel: string) => Array.from(root.querySelectorAll<T>(sel))
  const stageEl = $('#tk-stage')
  const video = $<HTMLVideoElement>('#tk-ego')
  const mobile = isMobile()

  // ── scroll choreography: intro scrolls away over the sticky 3D, then the console/HUD fade in ──
  let labIn = 0
  let labLive = false
  let view: ViewMode = 'normal'
  let exitView: (() => void) | null = null
  let lastShift = -1
  const consoleEl = $('.tk-console')
  const setIn = (p: number) => {
    const k = THREE.MathUtils.clamp((p - 0.08) / 0.32, 0, 1)
    labIn = k
    root.style.setProperty('--lab-in', k.toFixed(3))
    // runs before the scene exists: only set flags/DOM here
    labLive = k > 0.55
    root.classList.toggle('is-live', labLive)
    if (!labLive && view !== 'normal') exitView?.()
    // the console is invisible (opacity 0) until the intro has scrolled away: keep it out of the tab order
    if (consoleEl.inert === labLive) consoleEl.inert = !labLive
  }
  onScrollProgress(root, setIn, { start: 'top top', end: 'bottom bottom' })
  $('[data-take-control]').addEventListener('click', (e) => {
    e.preventDefault()
    const top = root.getBoundingClientRect().top + scrollY
    scrollToTarget(top + (root.offsetHeight - innerHeight) * 0.5)
  })

  // mobile portrait canvases: widen every shot so the horizontal framing survives (see fitShot)
  const aspect = () => (stageEl.clientWidth || 1) / (stageEl.clientHeight || 1)
  const fit = (sh: Shot): Shot => {
    if (mobile) return sh !== CAMS.coldPortrait ? fitShot(sh, aspect()) : sh
    // desktop: the side-by-side 4:3 frame (or a narrow window) keeps the horizontal span of the 16:10 framing
    return aspect() < 1.55 ? fitShot(sh, aspect(), 1.6, 58) : sh
  }
  const portrait = () => mobile && aspect() < 1
  const beatShot = (i: number): Shot => (i <= 0 && portrait() ? CAMS.coldPortrait : CAMS[BEATS[Math.max(0, i)].shot])
  /**
   * Intro track: while the headline is on screen the director does not cut through the beat close-ups behind
   * the text (a pinch macro or the white top view behind the headline read as noise). It holds one composed
   * view and drifts slowly around it; the beat cuts start once the console is live.
   */
  const introShot = (c: number): Shot => {
    const base: Shot = portrait() ? CAMS.introPortrait : CAMS.intro
    const [px, py, pz] = base.position
    const [tx, ty, tz] = base.target
    // yaw around the target, -2°..+7° (~33 s period): positive swings further to the side, never round to where
    // the crate would hide the plates
    const a = portrait() ? 0.1 * Math.sin(c * 0.19) : 0.045 + 0.075 * Math.sin(c * 0.19)
    const ca = Math.cos(a)
    const sa = Math.sin(a)
    const dx = px - tx
    const dz = pz - tz
    return { position: [tx + dx * ca - dz * sa, py + 0.05 * Math.sin(c * 0.13), tz + dx * sa + dz * ca], target: [tx, ty, tz], fov: base.fov }
  }
  const scenePromise = createRobotScene(stageEl, {
    stage: { kind: 'lab', fog: 0.05, dust: true, exposure: 0.92 }, // QA: 1.05 clipped the table + shell on real GPUs
    shot: beatShot(0),
    parallax: 0.035,
    poster: 'media/uc01/strip-ep156.jpg',
    // no bloom: the plate speculars sit far above any sane threshold and bloomed into a white flare over the grip
    post: { bloom: false, vignette: 0.62, grain: 0.02 },
    label: { en: 'Interactive 3D replay: Unitree G1 with Dex3 hands puts two sheet-metal plates into a crate (real recording, ZeMA)', de: 'Interaktives 3D-Replay: Unitree G1 mit Dex3-Händen legt zwei Bleche in eine Kiste (echte Aufnahme, ZeMA)' },
  })
  const [s, ep]: [RobotScene, Episode] = await Promise.all([scenePromise, typeof episode === 'function' ? episode() : episode])
  s.stage.warm.intensity = 2.5
  calibrateCell(s.robot, ep)
  const cell = createCell(s.scene)
  const replay = new Replay(s.robot, ep, cell)
  const fx = createOverlays(s, cell, replay)
  fx.state.labels = !mobile
  onLangChange(() => {
    fx.relabel()
    beatIdx = -1
    syncPlayBtn()
    s.requestRender()
  })

  // ── playback state ──
  const scrub = $<HTMLInputElement>('[data-scrub]')
  scrub.max = String(replay.duration)
  // screen readers: "17.4 s · Edge pinch" instead of a bare "17.4" (only rewritten when the 0.1 s text changes)
  let scrubText = ''
  let time = 0
  let speed = 1
  let playing = !s.reducedMotion
  let scrubbing = false
  let lastT = -1
  let camMode: CamMode = 'director'
  let userOverride = false
  let beatIdx = -1
  let clock = 0
  let orbitHintUntil = -1
  let trailOn = true // the Trail toggle (aria-pressed true by default)
  let split = 50
  let introOn = false
  let introK = 1
  let introFrom: Shot | null = null
  /**
   * Presenter auto-cinema opens on a title card: the recording holds at t = 0 for HOLD s before it plays, so beat 01
   * ("Shown, not programmed.") is on screen for ~5.4 s instead of 3 s, while the opening camera keeps drifting.
   * Recording time and beats are untouched (the hold is a pause, not a retiming).
   */
  const HOLD = 2.4
  let holdLeft = 0
  let holdUsed = false

  // ── HUD refs ──
  const el = {
    beatNo: $('[data-beat-no]'),
    beatTitle: $('[data-beat-title]'),
    beatText: $('[data-beat-text]'),
    prompt: $('[data-prompt]'),
    thNo: $('[data-th-no]'),
    thTitle: $('[data-th-title]'),
    thText: $('[data-th-text]'),
    thReal: $('[data-th-real]'),
    thTwin: $('[data-th-twin]'),
    cine: $('.tk-cine'),
    cineNo: $('[data-cine-no]'),
    cineTitle: $('[data-cine-title]'),
    cineText: $('[data-cine-text]'),
    t: $('[data-tele="t"]'),
    frame: $('[data-tele="frame"]'),
    closure: $('[data-tele="closure"]'),
    speed: $('[data-tele="speed"]'),
    dist: $('[data-tele="dist"]'),
    placed: $('[data-tele="placed"]'),
    zone: $('[data-zone]'),
    zoneFill: $('[data-zone-fill]'),
    time: $('[data-time]'),
    head: $('[data-head]'),
    play: $<HTMLButtonElement>('[data-play]'),
  }
  $$('[data-beat-count]').forEach((e) => (e.textContent = String(BEATS.length)))
  const cache = new Map<Element, string>()
  const set = (e: Element, v: string) => {
    if (cache.get(e) !== v) {
      cache.set(e, v)
      e.textContent = v
    }
  }

  // ── traces ──
  const trace = $<HTMLCanvasElement>('[data-trace]')
  const tctx = trace.getContext('2d')!
  const maxSpeed = Math.max(...replay.speed) || 1
  function drawTrace(t: number) {
    const W = trace.width
    const H = trace.height
    tctx.clearRect(0, 0, W, H)
    tctx.strokeStyle = 'rgba(255,255,255,0.06)'
    tctx.lineWidth = 1
    for (let i = 1; i < 4; i++) {
      tctx.beginPath()
      tctx.moveTo(0, (H * i) / 4)
      tctx.lineTo(W, (H * i) / 4)
      tctx.stroke()
    }
    const win = 8
    const f0 = Math.floor((t - win) * replay.fps)
    const f1 = Math.floor(t * replay.fps)
    const n = f1 - f0
    const series = (arr: number[], color: string, norm: number, fill: boolean) => {
      tctx.beginPath()
      for (let i = 0; i <= n; i++) {
        const f = f0 + i
        const v = f < 0 ? arr[0] : arr[Math.min(arr.length - 1, f)]
        const x = (i / n) * W
        const y = H - 6 - (v / norm) * (H - 14)
        if (i === 0) tctx.moveTo(x, y)
        else tctx.lineTo(x, y)
      }
      tctx.strokeStyle = color
      tctx.lineWidth = 2.2
      tctx.stroke()
      if (fill) {
        tctx.lineTo(W, H)
        tctx.lineTo(0, H)
        tctx.closePath()
        tctx.fillStyle = 'rgba(255,103,0,0.14)'
        tctx.fill()
      }
    }
    series(replay.closure, '#ff8a3d', 1.05, true)
    series(replay.speed, '#89959e', maxSpeed * 1.05, false)
    tctx.fillStyle = '#ff6700'
    tctx.fillRect(W - 2, 0, 2, H)
  }

  const wf = $<HTMLCanvasElement>('[data-waterfall]')
  const wctx = wf.getContext('2d')!
  const COLS = 150
  const img = new ImageData(COLS, ep.jointNames.length)
  const off = document.createElement('canvas')
  off.width = COLS
  off.height = ep.jointNames.length
  const octx = off.getContext('2d')!
  const lim = ep.jointNames.map((n) => s.robot.limits(n) ?? { lower: -Math.PI, upper: Math.PI })
  const cmap = (k: number): [number, number, number] => {
    // deep blue -> teal -> orange (emai palette)
    if (k < 0.5) {
      const a = k / 0.5
      return [9 + a * (45 - 9), 20 + a * (212 - 20), 40 + a * (191 - 40)]
    }
    const a = (k - 0.5) / 0.5
    return [45 + a * (255 - 45), 212 + a * (103 - 212), 191 + a * (0 - 191)]
  }
  let lastWfFrame = -1
  function drawWaterfall(t: number) {
    const fNow = replay.frameIndex(t)
    if (fNow === lastWfFrame) return
    lastWfFrame = fNow
    const d = img.data
    for (let c = 0; c < COLS; c++) {
      const f = fNow - (COLS - 1 - c)
      for (let j = 0; j < ep.jointNames.length; j++) {
        const o = (j * COLS + c) * 4
        if (f < 0) {
          d[o] = 12
          d[o + 1] = 16
          d[o + 2] = 20
          d[o + 3] = 255
          continue
        }
        const v = ep.frames[f].q[j]
        const L = lim[j]
        const k = THREE.MathUtils.clamp((v - L.lower) / (L.upper - L.lower || 1), 0, 1)
        const [r, g, b] = cmap(k)
        d[o] = r
        d[o + 1] = g
        d[o + 2] = b
        d[o + 3] = 255
      }
    }
    octx.putImageData(img, 0, 0)
    wctx.imageSmoothingEnabled = false
    wctx.clearRect(0, 0, wf.width, wf.height)
    wctx.drawImage(off, 0, 0, wf.width, wf.height)
    wctx.fillStyle = '#ff6700'
    wctx.fillRect(wf.width - 2, 0, 2, wf.height)
  }

  // minimap under the scrubber (full episode: closure + speed + beats)
  const map = $<HTMLCanvasElement>('[data-minimap]')
  {
    const c = map.getContext('2d')!
    const W = map.width
    const H = map.height
    const n = replay.closure.length
    c.beginPath()
    replay.closure.forEach((v, i) => {
      const x = (i / (n - 1)) * W
      const y = H - 4 - v * (H - 10)
      if (i) c.lineTo(x, y)
      else c.moveTo(x, y)
    })
    c.lineTo(W, H)
    c.lineTo(0, H)
    c.closePath()
    c.fillStyle = 'rgba(255,103,0,0.28)'
    c.fill()
    c.strokeStyle = 'rgba(255,138,61,0.9)'
    c.lineWidth = 2
    c.stroke()
    c.beginPath()
    replay.speed.forEach((v, i) => {
      const x = (i / (n - 1)) * W
      const y = H - 4 - (v / maxSpeed) * (H - 10)
      if (i) c.lineTo(x, y)
      else c.moveTo(x, y)
    })
    c.strokeStyle = 'rgba(137,149,158,0.75)'
    c.lineWidth = 1.5
    c.stroke()
    const marks = $('[data-marks]')
    marks.innerHTML = BEATS.map((b, i) => `<button class="tk-mark" style="left:${(b.t / replay.duration) * 100}%" data-mark="${i}" aria-label="${tr(b.title)}" title="${tr(b.title)}"></button>`).join('')
    marks.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-mark]')
      if (b) seek(BEATS[Number(b.dataset.mark)].t + 0.01, true)
    })
  }

  // ── camera ──
  const linkQ = new THREE.Quaternion()
  const linkP = new THREE.Vector3()
  const camOff = new THREE.Quaternion()
    .setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0)))
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), EYE_PITCH))
  const d435 = s.robot.link('d435_link')
  let eyeFovNow = 50
  // is the 3D camera inside the head-camera cone (fx.ts: 0.75 m long, 42° vertical, 4:3, +X forward in d435_link)?
  const coneInv = new THREE.Matrix4()
  const camLocal = new THREE.Vector3()
  const CONE_TAN = Math.tan(THREE.MathUtils.degToRad(21))
  let coneK = 1
  let coneSnap = false
  function camInCone() {
    coneInv.copy(d435.matrixWorld).invert()
    camLocal.copy(s.camera.position).applyMatrix4(coneInv)
    const x = camLocal.x
    if (x <= 0 || x > 0.8) return false
    // a little margin: right outside a face the near fill still tints the whole frame
    const h = CONE_TAN * x * 1.15 + 0.04
    return Math.abs(camLocal.z) < h && Math.abs(camLocal.y) < h * (4 / 3)
  }
  function eyeFov() {
    if (view === 'theatre') return EYE_VFOV
    const fr = $('.tk-pip__media').getBoundingClientRect()
    const h = stageEl.clientHeight || 1
    const frac = THREE.MathUtils.clamp(fr.height / h, 0.2, 1)
    return THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(EYE_VFOV / 2)) / frac))
  }
  function fly(shot: Shot, d = 2.2) {
    s.rig.flyTo(fit(shot), s.reducedMotion ? 0.001 : d)
    s.requestRender()
  }
  function setCam(mode: CamMode, user = true) {
    if (view === 'cinema' && user) setView('normal')
    camMode = mode
    if (user) userOverride = mode !== 'director'
    $$('[data-cam]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cam === mode)))
    root.classList.toggle('is-eye', mode === 'eye')
    root.classList.toggle('is-orbit', mode === 'orbit')
    if (mode === 'orbit') orbitHintUntil = clock + 2.6 // the 'Drag to orbit' pill (CSS tk-hint, 2.6 s)
    if (mode === 'orbit') {
      const c = s.rig.enableControls({ minDistance: 0.6, maxDistance: 4.5 })
      c.enabled = true
      c.target.set(...CAMS.orbit.target)
      fly(CAMS.orbit, 1.4)
    } else if (s.rig.controls) s.rig.controls.enabled = false
    s.rig.parallax = mode === 'director' ? 0.035 : 0
    if (mode === 'side') fly(CAMS.side, 1.4)
    if (mode === 'top') fly(CAMS.topLab, 1.4)
    if (mode === 'director') fly(beatShot(beatIdx), 1.6)
    if (mode === 'eye') {
      s.rig.flyTo(s.rig.current(), 0.001) // cancel any running fly-to
      eyeFovNow = eyeFov()
    }
    fx.frustum.setVisible(mode !== 'eye')
    s.requestRender()
  }
  $$<HTMLButtonElement>('[data-cam]').forEach((b) => b.addEventListener('click', () => setCam(b.dataset.cam as CamMode)))
  $('.tk-pip').addEventListener('dblclick', () => setCam(camMode === 'eye' ? 'director' : 'eye'))

  // real-vs-twin split handle (robot eye)
  const handle = $('[data-split-handle]')
  const setSplit = (v: number) => {
    split = THREE.MathUtils.clamp(v, 0, 100)
    root.style.setProperty('--split', split + '%')
    handle.setAttribute('aria-valuenow', String(Math.round(split)))
  }
  setSplit(50)
  handle.addEventListener('pointerdown', (e) => {
    handle.setPointerCapture(e.pointerId)
    const media = $('.tk-pip__media')
    const move = (ev: PointerEvent) => {
      const r = media.getBoundingClientRect()
      setSplit(((ev.clientX - r.left) / r.width) * 100)
    }
    const up = () => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', up)
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', up)
  })
  handle.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') setSplit(split - 5)
    if (e.key === 'ArrowRight') setSplit(split + 5)
  })

  // ── toggles ──
  $$<HTMLButtonElement>('[data-toggle]').forEach((b) =>
    b.addEventListener('click', () => {
      const on = b.getAttribute('aria-pressed') !== 'true'
      b.setAttribute('aria-pressed', String(on))
      const k = b.dataset.toggle
      if (k === 'ai') {
        fx.state.ai = on
        root.classList.toggle('is-ai', on)
      }
      if (k === 'trail') {
        trailOn = on
        fx.trail.reset()
      }
      if (k === 'xray') s.robot.setLook(on ? 'xray' : 'silver')
      s.requestRender()
    }),
  )
  root.classList.add('is-ai')

  // ── transport ──
  function syncPlayBtn() {
    el.play.classList.toggle('is-paused', !playing)
    el.play.setAttribute('aria-label', playing ? tr({ en: 'Pause', de: 'Pause' }) : tr({ en: 'Play', de: 'Abspielen' }))
  }
  function seek(t: number, user = false) {
    if (user) holdLeft = 0 // a scrub or beat mark ends the cinema title hold
    time = THREE.MathUtils.clamp(t, 0, replay.duration)
    if (Math.abs(video.currentTime - time) > 0.2 && video.readyState >= 1) video.currentTime = time
    if (user && Math.abs(time - lastT) > 0.4) fx.trail.reset()
    s.requestRender()
  }
  function play() {
    playing = true
    s.start()
    video.playbackRate = speed
    if (inView) video.play().catch(() => {})
    syncPlayBtn()
  }
  function pause() {
    playing = false
    holdLeft = 0
    video.pause()
    syncPlayBtn()
    if (s.reducedMotion) s.stop() // reduced motion: the loop only runs while the user plays
    s.requestRender()
  }
  el.play.addEventListener('click', () => (playing ? pause() : play()))
  let wasPlaying = false
  scrub.addEventListener('pointerdown', () => {
    scrubbing = true
    wasPlaying = playing
    if (playing) pause()
  })
  scrub.addEventListener('input', () => seek(Number(scrub.value), true))
  const endScrub = () => {
    if (!scrubbing) return
    scrubbing = false
    if (wasPlaying) play()
  }
  scrub.addEventListener('pointerup', endScrub)
  scrub.addEventListener('change', endScrub)
  $$<HTMLButtonElement>('[data-speed]').forEach((b) =>
    b.addEventListener('click', () => {
      speed = Number(b.dataset.speed)
      video.playbackRate = speed
      $$('[data-speed]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)))
    }),
  )
  root.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement).matches('input, textarea')) return
    if (e.key === ' ' && root.classList.contains('is-live')) {
      e.preventDefault()
      if (playing) pause()
      else play()
    }
  })

  // video only plays while the lab is on screen
  let inView = true
  new IntersectionObserver(([e]) => {
    inView = e.isIntersecting
    if (!inView) video.pause()
    else if (playing) video.play().catch(() => {})
  }).observe(root)
  // The shared scene pauses exactly off screen too; this local observer also keeps the reduced-motion / play
  // state: stop as soon as no pixel of the stage is visible, restart only if the replay should run.
  new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) s.stop()
    else if (!s.reducedMotion || playing) s.start()
  }).observe(stageEl)
  video.addEventListener('loadedmetadata', () => {
    if (Math.abs(video.currentTime - time) > 0.2) video.currentTime = time
  })

  // ── cold open: twin materialises into the real robot, spot fades up ──
  let intro = s.reducedMotion ? 1 : 0
  if (!s.reducedMotion) s.robot.setScan(1, 'up')
  const spotFull = cell.spot.intensity

  // ── presentation views: side by side (theatre) and cinema, same clock and scrubber ──
  let cineIdx = -1
  let cutFade = 1
  const html = document.documentElement
  const viewBtns = $$<HTMLButtonElement>('[data-view]')
  const cineTitle = (bi: number) =>
    bi === 0 ? tr({ en: 'Shown, not programmed.', de: 'Gezeigt, nicht programmiert.' }) : tr(BEATS[bi].title)
  const cineText = (bi: number) =>
    bi === 0
      ? tr({ en: 'A real teleoperated demonstration from ZeMA, replayed from 43 measured joints. Episode 236, 43.6 s.', de: 'Eine echte teleoperierte Demonstration aus dem ZeMA, nachgespielt aus 43 gemessenen Gelenken. Episode 236, 43,6 s.' })
      : tr(BEATS[bi].text)
  function setCineCaption(bi: number) {
    set(el.cineNo, String(bi + 1).padStart(2, '0'))
    set(el.cineTitle, cineTitle(bi))
    set(el.cineText, cineText(bi))
    if (view === 'cinema' && !s.reducedMotion)
      el.cine.animate([{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 700, easing: 'cubic-bezier(.2,.8,.2,1)' })
  }
  let idleTimer = 0
  // presenter auto-cinema starts idle: no console fading out over the title, the first pointer move brings it back
  let autoIdle = false
  const wake = () => {
    root.classList.remove('is-idle')
    clearTimeout(idleTimer)
    if (view === 'cinema') idleTimer = window.setTimeout(() => root.classList.add('is-idle'), 2600)
  }
  root.addEventListener('pointermove', wake)
  root.addEventListener('pointerdown', wake)
  function applyView(next: ViewMode) {
    view = next
    if (view !== 'cinema') {
      holdLeft = 0
      holdUsed = false
    }
    root.classList.toggle('is-theatre', view === 'theatre')
    root.classList.toggle('is-cinema', view === 'cinema')
    html.classList.toggle('is-immersive', view !== 'normal') // shared: header out of the way, page scroll locked
    viewBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === view)))
    lastShift = -1
    cineIdx = -1
    cutFade = 1
    if (s.post) s.post.finish.uniforms.uFade.value = 1
    if (view === 'cinema') {
      s.rig.flyTo(s.rig.current(), 0.001) // cancel any running fly-to; the cinema track drives the camera
      if (s.rig.controls) s.rig.controls.enabled = false
      s.rig.parallax = 0
      if (camMode === 'eye') {
        camMode = 'director'
        root.classList.remove('is-eye')
        $$('[data-cam]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cam === 'director')))
      }
      fx.frustum.setVisible(true)
      setCineCaption(beatAt(time))
    } else {
      // restore the chosen camera (the theatre frame has another aspect, so re-frame it)
      requestAnimationFrame(() => setCam(camMode, false))
    }
    wake()
    if (autoIdle && view === 'cinema') {
      clearTimeout(idleTimer)
      root.classList.add('is-idle')
    }
    autoIdle = false
    if (view !== 'normal' && !playing) play()
    s.requestRender()
  }
  function setView(next: ViewMode) {
    if (next === view) next = 'normal'
    const vt = (document as Document & { startViewTransition?: (cb: () => void) => unknown }).startViewTransition
    if (vt && !s.reducedMotion) vt.call(document, () => applyView(next))
    else applyView(next)
  }
  exitView = () => applyView('normal')
  /** from anywhere on the page: scroll the lab into its live position first, then switch */
  function enterView(next: ViewMode) {
    if (labLive) return setView(next)
    const top = root.getBoundingClientRect().top + scrollY
    scrollToTarget(top + (root.offsetHeight - innerHeight) * 0.5)
    const t0 = performance.now()
    const wait = () => {
      if (labLive) setView(next)
      else if (performance.now() - t0 < 2500) requestAnimationFrame(wait)
    }
    requestAnimationFrame(wait)
  }
  viewBtns.forEach((b) => b.addEventListener('click', () => setView(b.dataset.view as ViewMode)))
  $$<HTMLElement>('[data-view-exit]').forEach((b) => b.addEventListener('click', () => setView('normal')))
  document.querySelectorAll<HTMLElement>('[data-enter-view]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.preventDefault()
      enterView(b.dataset.enterView as ViewMode)
    }),
  )
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
    // presenter clicker: a full-screen view never swallows the talk. The first PageDown / PageUp (or arrow)
    // leaves the view, the presenter's next press moves on (present.ts ignores keys while html.is-immersive)
    if (view !== 'normal' && isPresenting() && ['PageDown', 'PageUp', 'ArrowRight', 'ArrowLeft'].includes(e.key)) {
      e.preventDefault()
      setView('normal')
      // QA (qa/final.mjs, qa/checks.mjs): a key that changed the picture without scrolling is a beat, not a stuck page
      const w = window as unknown as { __hnnaPresentBeats?: number }
      w.__hnnaPresentBeats = (w.__hnnaPresentBeats || 0) + 1
      return
    }
    const tgt = e.target as HTMLElement
    if (tgt.closest('input, textarea, select, [contenteditable="true"]')) return
    if (e.key === 'Escape' && view !== 'normal') {
      setView('normal')
      return
    }
    if (!inView) return
    const k = e.key.toLowerCase()
    if (k === 'c') enterView(view === 'cinema' ? 'normal' : 'cinema')
    if (k === 't') enterView(view === 'theatre' ? 'normal' : 'theatre')
  })

  // ── presenter: the second lab stop (0.5) plays the recorded episode once in cinema, from t = 0 at 1× ──
  // Only when that stop is reached going forward and the page has settled there (not while passing through);
  // the clicker's next press leaves cinema (above), the one after moves on. Re-armed once the page leaves the
  // stop. Never under reduced motion.
  // Only a presenter "next" key arms it: "Take control", a view / camera button, the scrubber or a wheel scroll
  // that settles on the same spot leaves live control alone (it used to throw the presenter into cinema at t = 0).
  let cineArmed = true
  let moving = false
  let moveFrom = scrollY
  let settleTimer = 0
  let keyArm = -1e9
  addEventListener(
    'keydown',
    (e) => {
      const next = !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && ['PageDown', 'ArrowRight', ' '].includes(e.key)
      keyArm = next ? performance.now() : -1e9
    },
    true,
  )
  const disarm = () => (keyArm = -1e9)
  addEventListener('pointerdown', disarm, true)
  addEventListener('wheel', disarm, { capture: true, passive: true })
  addEventListener('touchstart', disarm, { capture: true, passive: true })
  const cineStopY = () => root.getBoundingClientRect().top + scrollY + (root.offsetHeight - innerHeight) * 0.5
  addEventListener(
    'scroll',
    () => {
      if (!moving) {
        moving = true
        moveFrom = scrollY
      }
      clearTimeout(settleTimer)
      settleTimer = window.setTimeout(() => {
        moving = false
        const y = cineStopY()
        if (Math.abs(scrollY - y) > 40) {
          cineArmed = true
          return
        }
        if (!cineArmed || moveFrom > y - 40 || !isPresenting() || view !== 'normal' || !labLive || s.reducedMotion) return
        // the presenter's jump is 1.1 s + this 260 ms settle; anything older (or a click / wheel since) is not a jump
        if (performance.now() - keyArm > 2600) return
        cineArmed = false
        speed = 1
        video.playbackRate = 1
        $$<HTMLButtonElement>('[data-speed]').forEach((x) => x.setAttribute('aria-pressed', String(Number(x.dataset.speed) === 1)))
        seek(0, true)
        holdLeft = HOLD
        holdUsed = true
        autoIdle = true
        video.pause()
        setView('cinema')
      }, 260)
    },
    { passive: true },
  )

  // ── per-frame ──
  s.onTick((dt) => {
    clock += dt
    if (intro < 1) {
      intro = Math.min(1, intro + dt / 2.4)
      s.robot.setScan(1 - THREE.MathUtils.smootherstep(intro, 0, 1), 'up')
      cell.spot.intensity = spotFull * THREE.MathUtils.smoothstep(intro, 0.1, 0.8)
      if (intro >= 1) s.robot.setLook(s.robot.look)
    }
    if (holdLeft > 0 && view === 'cinema') {
      // title hold: the recording waits at t = 0, then the video (master clock) starts from there
      holdLeft -= dt
      time = 0
      if (!video.paused) video.pause()
      if (video.readyState >= 1 && video.currentTime > 0.05) video.currentTime = 0
      if (holdLeft <= 0 && playing && inView) {
        video.playbackRate = speed
        video.play().catch(() => {})
      }
    } else if (playing && !scrubbing) {
      if (!video.paused && video.readyState >= 2) {
        // the real head-camera video is the master clock; resync it if it drifted (e.g. after being off screen)
        const vt = video.currentTime
        if (Math.abs(vt - time) < 0.6 || vt < 0.5) time = vt
        else video.currentTime = time
      } else {
        time += dt * speed
        if (time >= replay.duration) {
          time = 0
          fx.trail.reset()
          if (video.readyState >= 1) video.currentTime = 0
        }
      }
      if (time < lastT - 1) fx.trail.reset()
    }
    replay.seek(time)
    lastT = time
    // camera: the intro track while the headline is up, then the director's beat shots
    const wantIntro = view === 'normal' && camMode === 'director' && !userOverride && labIn < 0.5
    if (wantIntro !== introOn) {
      introOn = wantIntro
      if (introOn) {
        introFrom = s.rig.current()
        introK = 0
      } else if (camMode === 'director' && !userOverride && view === 'normal') fly(beatShot(beatAt(time)), 1.8)
    }
    if (introOn) {
      introK = Math.min(1, introK + dt / 1.6)
      // the portrait intro is framed for the phone already (fitShot would widen it until the robot is a speck)
      const sh = portrait() ? introShot(clock) : fit(introShot(clock))
      s.rig.set(introK < 1 && introFrom ? lerpShot(introFrom, sh, THREE.MathUtils.smootherstep(introK, 0, 1)) : sh)
    }
    const bi = beatAt(time)
    if (bi !== beatIdx) {
      beatIdx = bi
      const b = BEATS[bi]
      set(el.beatNo, String(bi + 1).padStart(2, '0'))
      set(el.beatTitle, tr(b.title))
      set(el.beatText, tr(b.text))
      set(el.thNo, String(bi + 1).padStart(2, '0'))
      set(el.thTitle, tr(b.title))
      set(el.thText, tr(b.text))
      setCineCaption(bi)
      if (camMode === 'director' && !userOverride && view !== 'cinema' && !introOn) fly(beatShot(bi), bi === 0 ? 3 : 2.4)
    }
    if (view === 'cinema') {
      const ci = cineAt(time)
      const seg = CINE[ci]
      const t1 = CINE[ci + 1]?.t ?? replay.duration
      if (ci !== 0) holdUsed = false
      // the opening move also spans the title hold, so the camera drifts while the recording waits
      const k = ci === 0 && holdUsed
        ? THREE.MathUtils.clamp((time + HOLD - Math.max(0, holdLeft)) / (t1 + HOLD), 0, 1)
        : THREE.MathUtils.clamp((time - seg.t) / Math.max(0.01, t1 - seg.t), 0, 1)
      s.rig.set(fit(lerpShot(seg.from, seg.to, 0.5 - 0.5 * Math.cos(Math.PI * k))))
      if (ci !== cineIdx) {
        if (cineIdx !== -1 && !s.reducedMotion) cutFade = 0 // a short dip on every cut, like an edit
        cineIdx = ci
        coneSnap = true
      }
    }
    if (s.post && cutFade < 1) {
      cutFade = Math.min(1, cutFade + dt / 0.32)
      s.post.finish.uniforms.uFade.value = view === 'cinema' ? 0.15 + 0.85 * THREE.MathUtils.smoothstep(cutFade, 0, 1) : 1
    }
    if (camMode === 'eye') {
      if (s.camera.fov !== eyeFovNow) {
        s.camera.fov = eyeFovNow
        s.camera.updateProjectionMatrix()
      }
      d435.getWorldPosition(linkP)
      d435.getWorldQuaternion(linkQ)
      s.camera.position.copy(linkP)
      s.camera.quaternion.copy(linkQ).multiply(camOff)
      s.camera.updateMatrixWorld()
    }
    // intro composition: push the subject to the right while the headline is on screen (desktop)
    const shift = camMode === 'eye' || mobile || view !== 'normal' ? 0 : 0.17 * (1 - labIn)
    if (Math.abs(shift - lastShift) > 0.001) {
      lastShift = shift
      const w = stageEl.clientWidth || 1
      const h = stageEl.clientHeight || 1
      if (shift > 0) s.camera.setViewOffset(w, h, -w * shift, 0, w, h)
      else s.camera.clearViewOffset()
    }
    // plate tags only once the lab is live (over the intro headline they were stray captions); never in cinema,
    // where they sat on the big caption and on each other (its chips already say "objects reconstructed")
    // and not while the centred 'Drag to orbit' pill is up (a tag overprinted it)
    fx.state.labels = !mobile && view !== 'cinema' && (view === 'theatre' || labIn >= 0.5) && !(camMode === 'orbit' && clock < orbitHintUntil)
    // the measured palm path: not under the intro headline either (a stray orange squiggle at the resting hand)
    fx.state.trail = trailOn && (view !== 'normal' || labIn >= 0.5)
    // head-camera cone: fades out when the camera is inside it (the whole frame turned orange) and in the cinema
    // macro beats (hand close-ups)
    // and in the side lines of sight (Side camera, director's approach and grip beats), which look along the cone:
    // its stacked faces filled the upper third of the frame with a dark-red wedge
    const sideShot = BEATS[bi].shot === 'side' || BEATS[bi].shot === 'macro'
    const sideLook = view !== 'cinema' && (camMode === 'side' || (camMode === 'director' && !userOverride && !introOn && sideShot))
    const coneWant = (view === 'cinema' && CINE[cineAt(time)].noCone) || sideLook || (camMode !== 'eye' && camInCone()) ? 0 : 1
    coneK += (coneWant - coneK) * Math.min(1, dt * 7)
    if (coneSnap || Math.abs(coneWant - coneK) < 0.01) coneK = coneWant // a cinema cut is hard, so is the cone
    coneSnap = false
    fx.fadeFrustum(coneK)
    fx.update(time, clock)
    hud(time)
  })

  // DE: decimal comma in the HUD numbers
  const num = (v: string) => (getLang() === 'de' ? v.replace('.', ',') : v)
  function hud(t: number) {
    set(el.t, num(t.toFixed(1)) + ' s')
    set(el.time, num(t.toFixed(1).padStart(4, '0')))
    set(el.frame, String(replay.frameIndex(t)).padStart(3, '0') + ' / ' + ep.frames.length)
    set(el.closure, Math.round(replay.closureAt(t) * 100) + ' %')
    set(el.speed, num(replay.speedAt(t).toFixed(2)) + ' m/s')
    const d = replay.graspDistance(t)
    set(el.dist, d === null ? (replay.placedAt(t) >= 2 ? '—' : tr({ en: 'holding', de: 'gegriffen' })) : num((d * 100).toFixed(1)) + ' cm')
    el.zone.classList.toggle('is-in', d !== null && d < 0.06)
    el.zone.classList.toggle('is-off', d === null)
    el.zoneFill.style.transform = `scaleX(${d === null ? 0 : THREE.MathUtils.clamp(1 - d / 0.15, 0, 1).toFixed(3)})`
    set(el.placed, replay.placedAt(t) + ' / 2')
    if (view === 'theatre') {
      set(el.thReal, `${tr({ en: 'frame', de: 'Frame' })} ${String(replay.frameIndex(t)).padStart(3, '0')} / ${ep.frames.length} · ${num(t.toFixed(1))} s`)
      set(el.thTwin, `${tr({ en: 'closure', de: 'Schluss' })} ${Math.round(replay.closureAt(t) * 100)} % · ${tr({ en: 'plates', de: 'Bleche' })} ${replay.placedAt(t)} / 2`)
    }
    const nChars = Math.round(THREE.MathUtils.clamp((t - 3) / 2.2, 0, 1) * TASK.length)
    set(el.prompt, t < 3 ? '' : '“' + TASK.slice(0, nChars) + (nChars === TASK.length ? '”' : ''))
    el.head.style.transform = `translateX(${(t / replay.duration) * 100}%)`
    if (!scrubbing) scrub.value = t.toFixed(2)
    const vt = `${num(t.toFixed(1))} s · ${tr(BEATS[beatAt(t)].title)}`
    if (vt !== scrubText) {
      scrubText = vt
      scrub.setAttribute('aria-valuetext', vt)
    }
    if (!mobile || root.classList.contains('is-live')) {
      drawTrace(t)
      drawWaterfall(t)
    }
  }

  // keep the robot-eye fov right on resize
  const ro = new ResizeObserver(() => {
    lastShift = -1
    if (camMode === 'eye') eyeFovNow = eyeFov()
  })
  ro.observe(stageEl)
  ro.observe($('.tk-pip__media'))

  // reduced motion: show a meaningful still (plate lifted), start only on Play
  if (s.reducedMotion) {
    time = 14.2
    // the same framing as the animated intro (the crane view put the robot behind the headline)
    s.rig.set(portrait() ? CAMS.introPortrait : fit(CAMS.intro))
    replay.seek(time)
  } else {
    video.play().catch(() => {})
  }
  syncPlayBtn()
  setCineCaption(0)
  s.requestRender()
  setCam('director', false)
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).tkLab = { s, replay, cell, fx, seek, setCam, pause, play, setView }
  return { s, replay, cell, fx, seek, play, pause }
}
