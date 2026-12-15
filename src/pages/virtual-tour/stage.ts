/**
 * "Visit the robot online": the reconstructed ZeMA Halle 10 around the G1 station, with the real G1 + Dex3 (shared
 * 3D module) at its real spot. Cinematic entry from the hub panorama, five viewpoints, orbit, hotspots, the
 * photo-vs-reconstruction slider at the nearest capture position, idle / recorded replay, silver / hologram.
 */
import { t, getLang, onLangChange, prefersReducedMotion, scrollToTarget, asset } from '../../shared'
import {
  createRobotScene, mountLoader, POSES, THREE, EpisodePlayer, applyEpisode, loadEpisode, EPISODES,
  type RobotScene, type Episode, type Loader,
} from '../../shared/three'
import { loadHall, createStationProps, setCuts, cleanHall, CLEAN_DEFAULT, STATION_CUT, MAT_TOP, type Hall, type CleanOptions } from './hall'
import type { HallDownload } from './download'
import { createPanoSphere, panoCentre, panoDirection, type PanoSphere } from './pano'
import { ViewController, type Pose, type Mode } from './view'
import { Locator } from './locator'
import { ROBOT, ROBOT_ROT_Y, HUB, STATION_PANO, INTRO, VIEWS, HOTSPOTS, DEFAULT_VIEW, CAPTURES, type ViewId, type Hotspot } from './data'

const $ = <T extends HTMLElement = HTMLElement>(root: ParentNode, sel: string) => root.querySelector<T>(sel)!
const $$ = <T extends HTMLElement = HTMLElement>(root: ParentNode, sel: string) => [...root.querySelectorAll<T>(sel)]
const smooth = (a: number, b: number, x: number) => {
  const k = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1)
  return k * k * (3 - 2 * k)
}
const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)
/** hologram look on this page (see setHologramColor below) */
const HOLO_COLOR = '#ffb064'
const HOLO_HI = '#ffd0a0'
/** top view "blueprint": radius (m) of the photo-textured disc around the station, and the parked (off) radius */
const BP_R = 4.6
const BP_OFF = 48
/** neighbouring tour capture spots pinned on the top view (CAPTURES indices) */
const TOP_PINS = [4, 0, 3, 8]

export interface StageApi {
  locator: Locator
  locatorState(): import('./locator').LocatorState
  setView(id: ViewId): void
  scene: RobotScene
}

export async function initStage(section: HTMLElement, download: HallDownload, onReady?: (api: StageApi) => void): Promise<StageApi | null> {
  const host = $(section, '#vt-stage')
  const reduced = prefersReducedMotion()
  const loader: Loader = mountLoader(host, t({ en: 'Loading Halle 10', de: 'Halle 10 wird geladen' }))
  let pHall = 0
  let pRobot = 0
  const progress = () => loader.set(pHall * 0.74 + pRobot * 0.22)

  // the hall has been downloading since the page entry ran; the robot loads in parallel
  pHall = download.progress
  download.onProgress = (p) => {
    pHall = p
    progress()
  }
  progress()
  const hallPromise = loadHall(download.bytes)
  hallPromise.catch(() => {})

  const robotGL = new THREE.Vector3(ROBOT.w[0], 0, -ROBOT.w[1])
  let s: RobotScene
  let hall: Hall
  try {
    s = await createRobotScene(host, {
      look: 'silver',
      pose: 'stand',
      stage: { kind: 'none', background: '#0b0f13', fog: 0.026, dust: false, rim: false, exposure: 1.0 },
      post: false,
      controls: false,
      parallax: 0,
      loader: false,
      robotPosition: [robotGL.x, MAT_TOP, robotGL.z],
      robotRotationY: ROBOT_ROT_Y,
      poster: 'media/virtual-tour/poster.jpg',
      label: {
        en: 'Interactive 3D view: the Unitree G1 with Dex3 hands at its station in the reconstructed ZeMA Halle 10',
        de: 'Interaktive 3D-Ansicht: der Unitree G1 mit Dex3-Händen an seiner Station in der rekonstruierten ZeMA-Halle 10',
      },
      onProgress: (p) => {
        pRobot = p
        progress()
      },
    })
    hall = await hallPromise
  } catch (e) {
    console.warn('[virtual-tour] 3D fallback:', e)
    host.classList.add('is-fallback')
    section.classList.add('is-fallback')
    loader.el.remove()
    return null
  }

  const { scene, camera, renderer, robot } = s
  // the shared hologram colour (#ff6700 in linear light) renders deep red under this page's lighting and tone
  // mapping; a lighter input lands on the brand orange of the active "Hologram" button (hue about 24°)
  robot.setHologramColor(HOLO_COLOR, HOLO_HI)
  camera.near = 0.06
  camera.far = 160
  camera.updateProjectionMatrix()
  renderer.toneMappingExposure = 1.0

  // ── lights follow the robot (stage lights are authored around the origin) ──
  s.stage.group.position.copy(robotGL)
  s.stage.key.target = robot.root
  s.stage.fill.target = robot.root
  s.stage.key.intensity = 2.6
  s.stage.fill.intensity = 0.9
  s.stage.warm.intensity = 6
  scene.environmentIntensity = 0.8

  // ── hall + station ──
  scene.add(hall.root)
  const cleanStats = cleanHall(hall, { ...CLEAN_DEFAULT, centre: [robotGL.x, robotGL.z] })
  const props = createStationProps()
  props.position.copy(robotGL)
  props.rotation.y = ROBOT_ROT_Y
  scene.add(props)
  const cutCentre = STATION_CUT.center.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), ROBOT_ROT_Y).add(robotGL)
  setCuts(hall.uniforms, [{ center: cutCentre, half: STATION_CUT.half, rotY: ROBOT_ROT_Y }])
  hall.uniforms.uFocusC.value.set(robotGL.x, robotGL.z)
  /** top of the reconstruction (m): where the top view's cut plane starts / ends */
  const hallTop = Math.min(14, new THREE.Box3().setFromObject(hall.root).max.y + 0.2)
  const CLEAR_R = 3.4
  hall.uniforms.uClear.value.set(robotGL.x, robotGL.z, CLEAR_R, 0.9)

  // measurement floor around the station: faint 0.5 m grid and a dashed ring where the cleared zone ends
  // (scene, not props: in the photo view it stays behind the real photo)
  const floorDeco = new THREE.Mesh(
    new THREE.CircleGeometry(CLEAR_R + 0.6, 96),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      toneMapped: false,
      uniforms: { uR: { value: CLEAR_R }, uOpacity: { value: 1 } },
      vertexShader: `varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        varying vec2 vP; uniform float uR; uniform float uOpacity;
        void main() {
          float r = length(vP);
          vec2 g = abs(fract(vP * 2.0 + 0.5) - 0.5) / fwidth(vP * 2.0);
          float grid = 1.0 - min(min(g.x, g.y), 1.0);
          float gridA = grid * 0.07 * (1.0 - smoothstep(1.4, uR - 0.2, r));
          float ringD = abs(r - (uR - 0.45)) / fwidth(r);
          float ang = atan(vP.y, vP.x);
          float dash = step(0.45, fract(ang * 24.0 / 6.2831853));
          float ring = (1.0 - min(ringD / 1.2, 1.0)) * 0.32 * dash;
          vec3 teal = vec3(0.176, 0.831, 0.749);
          gl_FragColor = vec4(teal * (gridA + ring) * uOpacity, 1.0);
        }`,
    }),
  )
  floorDeco.rotation.x = -Math.PI / 2
  floorDeco.position.set(robotGL.x, 0.02, robotGL.z)
  floorDeco.renderOrder = 3
  scene.add(floorDeco)

  // soft pool of light on the floor around the station (the hall is unlit photo texture)
  const pool = (() => {
    const c = document.createElement('canvas')
    c.width = c.height = 256
    const g = c.getContext('2d')!
    const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128)
    // neutral white, alpha fade only
    grd.addColorStop(0, 'rgba(255,255,255,0.5)')
    grd.addColorStop(0.45, 'rgba(255,255,255,0.2)')
    grd.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = grd
    g.fillRect(0, 0, 256, 256)
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    const m = new THREE.Mesh(
      new THREE.CircleGeometry(3.4, 48),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.32, toneMapped: false }),
    )
    m.rotation.x = -Math.PI / 2
    m.position.set(0, 0.012, 0.2)
    m.renderOrder = 2
    return m
  })()
  props.add(pool)

  // contact shadow under the robot
  const shadowTex = (() => {
    const c = document.createElement('canvas')
    c.width = c.height = 128
    const g = c.getContext('2d')!
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64)
    grd.addColorStop(0, 'rgba(0,0,0,0.6)')
    grd.addColorStop(0.6, 'rgba(0,0,0,0.25)')
    grd.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = grd
    g.fillRect(0, 0, 128, 128)
    return new THREE.CanvasTexture(c)
  })()
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.42, 40), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }))
  shadow.rotation.x = -Math.PI / 2
  shadow.position.set(0, MAT_TOP + 0.002, 0)
  props.add(shadow)

  // ── panoramas ──
  const hub = createPanoSphere(renderer, HUB)
  const photo = createPanoSphere(renderer, STATION_PANO)
  scene.add(hub.mesh, photo.mesh)

  // real hall reflections on the silver shells: environment from the hub photo (rotated to the hall frame)
  hub.load().then(() => {
    const tex = hub.uniforms.tex.value!
    const pm = new THREE.PMREMGenerator(renderer)
    const env = pm.fromEquirectangular(tex).texture
    pm.dispose()
    scene.environment = env
    // equirect u = 0.5 looks along GL +x; the hub camera looks along its own forward axis (third column of R)
    const fwd = panoDirection(HUB, 0, 0)
    scene.environmentRotation.set(0, Math.atan2(-fwd.z, fwd.x), 0)
    s.requestRender()
  }).catch(() => {})

  // ── camera ──
  const chest = robotGL.clone().add(new THREE.Vector3(0, 0.95, 0))
  const fwd = new THREE.Vector3(Math.sin(ROBOT_ROT_Y), 0, Math.cos(ROBOT_ROT_Y))
  const left = new THREE.Vector3(Math.cos(ROBOT_ROT_Y), 0, -Math.sin(ROBOT_ROT_Y))
  const view = new ViewController(camera, chest)
  const aspect = () => host.clientWidth / Math.max(1, host.clientHeight)
  const portrait = () => aspect() < 0.8
  const d435 = robot.link('d435_link')
  const eyeQ = new THREE.Quaternion()
  const eyeOff = new THREE.Quaternion()
    .setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0)))
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), THREE.MathUtils.degToRad(-15)))
  const eyePose = (): { pos: THREE.Vector3; dir: THREE.Vector3 } => {
    robot.update()
    const pos = d435.getWorldPosition(new THREE.Vector3())
    d435.getWorldQuaternion(eyeQ).multiply(eyeOff)
    const cam = new THREE.Vector3(0, 0, -1).applyQuaternion(eyeQ)
    // the D435i itself looks steeply down at the workspace; the visit view keeps its heading and looks ahead
    const h = Math.hypot(cam.x, cam.z) || 1
    const pitch = -0.22
    const dir = new THREE.Vector3((cam.x / h) * Math.cos(pitch), Math.sin(pitch), (cam.z / h) * Math.cos(pitch))
    return { pos: pos.addScaledVector(dir, 0.07), dir }
  }
  const photoCentre = panoCentre(STATION_PANO)

  /** camera position around the robot: azimuth from its forward axis (+ = robot's left), distance, height (m) */
  const around = (azDeg: number, d: number, h: number) => {
    const a = ROBOT_ROT_Y + THREE.MathUtils.degToRad(azDeg)
    return new THREE.Vector3(robotGL.x + Math.sin(a) * d, h, robotGL.z + Math.cos(a) * d)
  }
  /** point in the robot's local frame (+Z forward, +X its left, metres) -> world */
  const loc = (x: number, y: number, z: number) => new THREE.Vector3(x, 0, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), ROBOT_ROT_Y).add(robotGL).setY(y)
  /** fly along a chain of poses: camera and target on centripetal Catmull-Rom curves (no stop at the waypoints) */
  function flyPath(pts: Pose[], mode: Mode, dur: number) {
    const pc = new THREE.CatmullRomCurve3(pts.map((p) => p.pos.clone()), false, 'centripetal')
    const tc = new THREE.CatmullRomCurve3(pts.map((p) => p.target.clone()), false, 'centripetal')
    const n = pts.length - 1
    return view.follow(
      (k) => {
        const e = easeInOut(k)
        const f = Math.min(n - 1e-6, e * n)
        const i = Math.floor(f)
        const u = f - i
        return { pos: pc.getPoint(e), target: tc.getPoint(e), fov: pts[i].fov + (pts[i + 1].fov - pts[i].fov) * u }
      },
      mode,
      dur,
    )
  }
  /**
   * Flights into / out of the robot's head never cut through it: they arc round the robot's right side (the gantry
   * stands on its left), come up behind it (an over-the-shoulder beat) and slide over the head into the camera.
   * To / from the top view they pass in front of the robot instead (the gantry arm is above and behind the head).
   */
  function eyePath(from: Pose, to: Pose, fromId: ViewId, toId: ViewId): Pose[] {
    const into = toId === 'eye'
    const eye = into ? to : from
    const other = into ? from : to
    const otherId = into ? fromId : toId
    const far = eye.pos.clone().addScaledVector(eye.target.clone().sub(eye.pos).normalize(), 5)
    const chestT = loc(0, 1.0, 0.15)
    let mid: Pose[]
    if (otherId === 'top') {
      mid = [{ pos: loc(0, 1.85, 1.2), target: loc(0, 0.6, 3.2), fov: eye.fov }]
    } else {
      mid = [
        { pos: loc(-1.95, 1.72, -0.55), target: chestT, fov: 50 },
        { pos: loc(-0.35, 1.66, -1.2), target: far, fov: eye.fov },
        { pos: loc(0, 1.5, -0.24), target: far, fov: eye.fov },
      ]
    }
    const chain = [other, ...mid, eye]
    return into ? chain : chain.reverse()
  }
  function poseFor(id: ViewId): Pose {
    const p = portrait()
    switch (id) {
      case 'arrival': {
        // walking up the aisle towards the station (the web twin's spawn is 3.6 m away, 22° to the robot's right)
        return { pos: around(-18, p ? 3.7 : 3.9, p ? 1.9 : 1.75), target: robotGL.clone().add(new THREE.Vector3(0, p ? 1.0 : 0.92, 0)), fov: p ? 60 : 44 }
      }
      case 'station': {
        // from the 360° photo's side (az -57°): the reconstruction is most faithful near its capture spots
        return { pos: around(-34, p ? 3.5 : 3.25, p ? 1.6 : 1.55), target: robotGL.clone().add(new THREE.Vector3(0, p ? 0.95 : 0.84, 0)), fov: p ? 58 : 42 }
      }
      case 'eye': {
        const e = eyePose()
        return { pos: e.pos, target: e.pos.clone().addScaledVector(e.dir, 2), fov: p ? 72 : 58 }
      }
      case 'top': {
        const pos = robotGL.clone().addScaledVector(fwd, 5.2).add(new THREE.Vector3(0, p ? 18 : 16, 0))
        return { pos, target: robotGL.clone().addScaledVector(fwd, 1.5), fov: 46 }
      }
      case 'photo': {
        return { pos: photoCentre.clone(), target: robotGL.clone().add(new THREE.Vector3(0, 0.8, 0)), fov: p ? 78 : 64 }
      }
    }
  }
  const polLimits: Record<ViewId, [number, number]> = {
    arrival: [0.62, 1.5],
    station: [0.62, 1.5],
    top: [0.04, 0.75],
    eye: [0, Math.PI],
    photo: [0, Math.PI],
  }

  // ── state ──
  let current: ViewId = DEFAULT_VIEW
  let phase: 'intro' | 'live' = 'live'
  let photoOpacity = 0
  let photoTarget = 0
  let robotInPhoto = true
  let clipY = 1000
  let clipTarget = 1000
  let introAbort: (() => void) | null = null
  let eyeArrived = false
  /** top view blueprint: current radius of the photo-textured disc (BP_OFF = off) */
  let bpR = BP_OFF
  const ui = {
    views: $$<HTMLButtonElement>(section, '[data-view]'),
    hotLayer: $(section, '[data-hotspots]'),
    card: $(section, '[data-card]'),
    photoBar: $(section, '[data-photo-bar]'),
    photoRange: $<HTMLInputElement>(section, '[data-photo-range]'),
    photoPct: $(section, '[data-photo-pct]'),
    robotToggle: $<HTMLButtonElement>(section, '[data-photo-robot]'),
    hint: $(section, '[data-view-hint]'),
    play: $<HTMLButtonElement>(section, '[data-play]'),
    modeBtns: $$<HTMLButtonElement>(section, '[data-mode]'),
    lookBtns: $$<HTMLButtonElement>(section, '[data-look]'),
    time: $(section, '[data-time]'),
    caption: $(section, '[data-robot-caption]'),
    intro: $(section, '[data-intro]'),
    introCaption: $(section, '[data-intro-caption]'),
    introSteps: $$(section, '[data-intro-step]'),
    skip: $<HTMLButtonElement>(section, '[data-skip]'),
    replayIntro: $<HTMLButtonElement>(section, '[data-replay-intro]'),
    full: $<HTMLButtonElement>(section, '[data-fullscreen]'),
    miniMap: section.querySelector<HTMLCanvasElement>('[data-minimap]'),
  }

  // ── robot over the photo: drawn after the photo sphere, depth-tested against the hall ──
  const overlaySaved = new WeakMap<THREE.Object3D, { ro: number; tr: boolean[] }>()
  let overlayOn = false
  function setOverlay(on: boolean) {
    if (on === overlayOn) return
    overlayOn = on
    const apply = (o: THREE.Object3D) => {
      if (!(o instanceof THREE.Mesh || o instanceof THREE.LineSegments)) return
      const mats = (Array.isArray(o.material) ? o.material : [o.material]) as THREE.Material[]
      if (on) {
        if (!overlaySaved.has(o)) overlaySaved.set(o, { ro: o.renderOrder, tr: mats.map((m) => m.transparent) })
        const sv = overlaySaved.get(o)!
        o.renderOrder = 1500 + sv.ro
        mats.forEach((m) => (m.transparent = true))
      } else {
        const sv = overlaySaved.get(o)
        if (!sv) return
        o.renderOrder = sv.ro
        mats.forEach((m, i) => (m.transparent = sv.tr[i] ?? m.transparent))
      }
    }
    robot.root.traverse(apply)
    props.traverse(apply)
  }

  // ── robot: idle (illustrative) / replay of a real recording ──
  const groundOnMat = () => {
    robot.ground()
    robot.root.position.y += MAT_TOP
    robot.update()
  }
  const BASE = POSES.stand
  let mode: 'idle' | 'replay' = 'idle'
  let playing = !reduced
  let episode: Episode | null = null
  let player: EpisodePlayer | null = null
  let episodeLoading: Promise<Episode> | null = null
  const loadEp = () => (episodeLoading ??= loadEpisode(EPISODES.sheetMetal.json))
  // the real head-camera recording of the same episode (D435i, 640 × 480, 15 fps): its clock drives the measured
  // joints, so robot and video stay in sync. Loaded only when the replay is first used.
  const camVideo = section.querySelector<HTMLVideoElement>('[data-headcam-video]')
  const headcam = section.querySelector<HTMLElement>('[data-headcam]')
  let stageOnScreen = true
  const videoReady = () =>
    new Promise<void>((res) => {
      if (!camVideo) return res()
      if (!camVideo.src) {
        camVideo.preload = 'auto'
        camVideo.src = asset(EPISODES.sheetMetal.video)
      }
      if (camVideo.readyState >= 2) return res()
      const done = () => {
        camVideo.removeEventListener('loadeddata', done)
        camVideo.removeEventListener('error', done)
        res()
      }
      camVideo.addEventListener('loadeddata', done)
      camVideo.addEventListener('error', done)
      setTimeout(done, 5000)
    })
  /** the mode last asked for (the replay loads asynchronously; a later "idle" wins) */
  let wantMode: 'idle' | 'replay' = 'idle'
  /** the running replay was started by the robot's-eye view itself, not by the visitor: it ends with that view */
  let autoReplay = false
  /** replay -> idle: the joints ease back to the standing pose instead of snapping */
  let blend: { from: Record<string, number>; t: number } | null = null
  function setMode(m: 'idle' | 'replay', auto = false) {
    wantMode = m
    autoReplay = m === 'replay' && auto
    if (m === 'replay') {
      ui.caption.dataset.state = 'loading'
      Promise.all([loadEp(), videoReady()])
        .then(([ep]) => {
          if (wantMode !== 'replay') return
          blend = null
          episode = ep
          player ??= new EpisodePlayer(robot, ep, { loop: true, video: camVideo && !camVideo.error ? camVideo : undefined })
          mode = 'replay'
          applyEpisode(robot, ep, player.time)
          groundOnMat()
          playing = true
          if (stageOnScreen) player.play()
          syncConsole()
          kick()
        })
        .catch((e) => {
          console.warn('[virtual-tour] episode', e)
          ui.caption.dataset.state = 'error'
        })
    } else {
      const wasReplay = mode === 'replay'
      mode = 'idle'
      player?.pause()
      if (wasReplay && !reduced && phase === 'live') blend = { from: robot.getPose(Object.keys(BASE)), t: 0 }
      else {
        blend = null
        robot.setPose(BASE)
        groundOnMat()
      }
      syncConsole()
      kick()
    }
    ui.modeBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === m)))
  }
  // "Robot's eye" plays the real recording once by itself (not under reduced motion: there it waits for a click)
  let autoReplayed = false
  function maybeAutoReplay() {
    if (autoReplayed || reduced || mode === 'replay') return
    autoReplayed = true
    setMode('replay', true)
  }
  section.querySelector('[data-headcam-play]')?.addEventListener('click', () => {
    wake()
    autoReplayed = true
    setMode('replay')
  })
  // the video is an HTML element: pause it with the stage when it scrolls away or the tab hides
  new IntersectionObserver(([e]) => {
    stageOnScreen = e.isIntersecting
    // moving on during the intro (presenter PageDown, a scroll) ends it: coming back shows the finished station
    // view, not a frozen mid-flight frame
    if (!stageOnScreen && phase === 'intro') skipIntro()
    if (!player || mode !== 'replay') return
    if (stageOnScreen && playing) player.play()
    else camVideo?.pause()
  }).observe(host)
  const fmt1 = (v: number) => v.toLocaleString(getLang() === 'de' ? 'de-DE' : 'en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  function syncConsole() {
    ui.play.classList.toggle('is-paused', !playing)
    ui.play.setAttribute('aria-label', playing ? t({ en: 'Pause', de: 'Pause' }) : t({ en: 'Play', de: 'Abspielen' }))
    ui.caption.dataset.state = mode
    section.classList.toggle('is-replay', mode === 'replay')
    syncHeadcam()
  }
  function syncHeadcam() {
    if (!headcam) return
    // in the robot's-eye view the card waits until the camera has arrived in the head
    const show = phase === 'live' && (current === 'eye' ? eyeArrived : mode === 'replay')
    headcam.hidden = !show
    headcam.classList.toggle('is-idle', mode !== 'replay')
    section.classList.toggle('is-cam', show && current === 'eye')
  }
  let look: 'silver' | 'hologram' = 'silver'
  let scanP = 0
  let scanTarget = 0
  function setLook(l: typeof look) {
    look = l
    scanTarget = l === 'silver' ? 0 : 1
    if (reduced || phase === 'intro') {
      scanP = scanTarget
      robot.setLook(l)
    }
    ui.lookBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.look === l)))
    kick()
  }

  // ── hotspots (HTML, projected) ──
  const hsEls = new Map<string, HTMLButtonElement>()
  ui.hotLayer.innerHTML = HOTSPOTS.map(
    (h) =>
      `<button class="vt-hs" type="button" data-hs="${h.id}" aria-haspopup="dialog"><span class="vt-hs__dot" aria-hidden="true"></span><span class="vt-hs__label"></span></button>`,
  ).join('')
  $$<HTMLButtonElement>(ui.hotLayer, '[data-hs]').forEach((b) => hsEls.set(b.dataset.hs!, b))
  const shortLabel: Record<string, { en: string; de: string }> = {
    camera: { en: 'Head camera', de: 'Kopfkamera' },
    lidar: { en: 'LiDAR', de: 'LiDAR' },
    hands: { en: 'Dex3 hands', de: 'Dex3-Hände' },
    body: { en: '43 joints', de: '43 Gelenke' },
    station: { en: 'Station', de: 'Station' },
    pano: { en: '360° photo', de: '360°-Foto' },
  }
  const labelHotspots = () => {
    for (const h of HOTSPOTS) {
      const b = hsEls.get(h.id)!
      b.querySelector('.vt-hs__label')!.textContent = t(shortLabel[h.id])
      b.setAttribute('aria-label', t(h.title))
    }
  }
  labelHotspots()
  // top view: neighbouring capture spots as plain labels on the blueprint (positions from the registered panoramas)
  const pins = TOP_PINS.map((i) => {
    const el = document.createElement('span')
    el.className = 'vt-pin'
    el.setAttribute('aria-hidden', 'true')
    el.innerHTML = '<i></i><span></span>'
    ui.hotLayer.append(el)
    const c = CAPTURES[i]
    return { el, label: c.label, w: new THREE.Vector3(c.t[0], 0.05, -c.t[1]), on: false }
  })
  const labelPins = () => pins.forEach((p) => (p.el.querySelector('span')!.textContent = t(p.label)))
  labelPins()
  const hsWorld = new THREE.Vector3()
  const hsTmp = new THREE.Vector3()
  const rootQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ROBOT_ROT_Y)
  const hsVisibleIn: Record<ViewId, string[]> = {
    arrival: ['camera', 'lidar', 'hands', 'body', 'station', 'pano'],
    station: ['camera', 'lidar', 'hands', 'body', 'station', 'pano'],
    top: ['station', 'pano'],
    eye: [],
    photo: [],
  }
  let openHs: Hotspot | null = null
  function anchorOf(h: Hotspot, out: THREE.Vector3) {
    if (h.link) {
      robot.link(h.link).getWorldPosition(out)
      if (h.offset) out.add(hsTmp.set(...h.offset).applyQuaternion(rootQ))
    } else if (h.local) {
      out.set(...h.local).applyQuaternion(rootQ).add(robotGL)
    } else if (h.w) {
      out.set(h.w[0], h.w[2], -h.w[1])
      if (h.offset) out.add(hsTmp.set(...h.offset))
    }
    return out
  }
  // hotspots that land on the headline block (desktop: it overlays the stage) are dimmed so the text stays readable
  const headEl = section.querySelector<HTMLElement>('.vt-head')
  let headBox: { l: number; t: number; r: number; b: number } | null = null
  /** the compact map (top right), in stage pixels: blueprint pins keep out of it */
  let miniBox: { l: number; b: number } | null = null
  const miniEl = section.querySelector<HTMLElement>('.vt-mini')
  const measureHead = () => {
    headBox = null
    miniBox = null
    if (miniEl && getComputedStyle(miniEl).display !== 'none') {
      const hr = host.getBoundingClientRect()
      const r = miniEl.getBoundingClientRect()
      miniBox = { l: r.left - hr.left - 16, b: r.bottom - hr.top + 16 }
    }
    if (!headEl || getComputedStyle(headEl).position !== 'absolute') return
    const hr = host.getBoundingClientRect()
    const r = headEl.getBoundingClientRect()
    headBox = { l: r.left - hr.left - 12, t: r.top - hr.top - 10, r: r.right - hr.left + 12, b: r.bottom - hr.top + 10 }
  }
  if (headEl) new ResizeObserver(measureHead).observe(headEl)
  new ResizeObserver(measureHead).observe(host)
  function updateHotspots() {
    const w = host.clientWidth
    const h = host.clientHeight
    const vis = phase === 'live' && !view.busy ? hsVisibleIn[current] : []
    const camDir = camera.getWorldDirection(hsTmp.clone())
    const camFromRobot = camera.position.clone().sub(robotGL).setY(0).normalize()
    const front = camFromRobot.dot(fwd)
    // during the tour the caption box (top centre) takes the headline's place: hotspots under it, or whose label
    // (to the right of the dot) would run under it, step aside
    let capBox: { l: number; t: number; r: number; b: number } | null = null
    if (tour && tourCap && !tourCap.hidden) {
      const hr = host.getBoundingClientRect()
      const r = tourCap.getBoundingClientRect()
      capBox = { l: r.left - hr.left - 140, t: r.top - hr.top - 14, r: r.right - hr.left + 12, b: r.bottom - hr.top + 14 }
    }
    for (const hs of HOTSPOTS) {
      const el = hsEls.get(hs.id)!
      let show = vis.includes(hs.id)
      if (show && (hs.id === 'camera' || hs.id === 'body') && front < -0.15) show = false
      if (show) {
        anchorOf(hs, hsWorld)
        const toP = hsWorld.clone().sub(camera.position)
        if (toP.dot(camDir) <= 0.1) show = false
        else {
          hsWorld.project(camera)
          const x = (hsWorld.x * 0.5 + 0.5) * w
          const y = (-hsWorld.y * 0.5 + 0.5) * h
          if (x < 8 || x > w - 8 || y < 8 || y > h - 8) show = false
          else {
            el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`
            // the headline is only on screen in the two orbit views (and steps aside during the tour)
            const hb = tour ? capBox : current === 'station' || current === 'arrival' ? headBox : null
            el.classList.toggle('is-under', !!hb && x > hb.l && x < hb.r && y > hb.t && y < hb.b)
          }
        }
      }
      if (el.classList.contains('is-on') !== show) {
        el.classList.toggle('is-on', show)
        el.tabIndex = show ? 0 : -1
      }
      el.classList.toggle('is-open', openHs?.id === hs.id)
    }
    // blueprint pins: only once the top view has settled, and never under the map or the bottom HUD
    const pinsOn = phase === 'live' && current === 'top' && !view.busy
    const hudTop = h - (parseFloat(frameEl.style.getPropertyValue('--hud-h')) || 0) - 24
    for (const p of pins) {
      let show = pinsOn
      if (show) {
        hsWorld.copy(p.w).project(camera)
        const x = (hsWorld.x * 0.5 + 0.5) * w
        const y = (-hsWorld.y * 0.5 + 0.5) * h
        const mb = miniBox
        show = hsWorld.z < 1 && x > 16 && x < w - 16 && y > 16 && y < hudTop && !(mb && x > mb.l - 140 && y < mb.b)
        if (show) p.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`
      }
      if (p.on !== show) {
        p.on = show
        p.el.classList.toggle('is-on', show)
      }
    }
  }
  function openCard(h: Hotspot | null) {
    openHs = h
    if (!h) {
      ui.card.hidden = true
      return
    }
    const chipCls = (k: string) => (k === 'measured' ? 'chip--measured' : k === 'illustrative' ? 'chip--illustrative' : 'chip--spec')
    ui.card.innerHTML = `
      <button class="vt-card__close" type="button" data-card-close aria-label="${t({ en: 'Close', de: 'Schließen' })}">×</button>
      <p class="vt-card__eyebrow">// ${t({ en: 'At the station', de: 'An der Station' })}</p>
      <h3 class="vt-card__title">${t(h.title)}</h3>
      <p class="vt-card__text">${t(h.text)}</p>
      <div class="vt-card__chips">${h.chips.map((c) => `<span class="chip ${chipCls(c.kind)}">${t(c.label)}</span>`).join('')}</div>
      ${h.view === 'photo' ? `<button class="btn btn--primary btn--sm vt-card__cta" type="button" data-card-photo>${t({ en: 'Open the photo slider', de: 'Foto-Regler öffnen' })}</button>` : ''}`
    ui.card.hidden = false
    ui.card.setAttribute('aria-label', t(h.title))
    $(ui.card, '[data-card-close]').addEventListener('click', () => openCard(null))
    ui.card.querySelector('[data-card-photo]')?.addEventListener('click', () => {
      openCard(null)
      setView('photo')
    })
    if (h.view && h.view !== current && h.view !== 'photo') setView(h.view, { keepCard: true })
  }
  ui.hotLayer.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-hs]')
    if (!b) return
    wake()
    const h = HOTSPOTS.find((x) => x.id === b.dataset.hs)!
    openCard(openHs?.id === h.id ? null : h)
  })

  // ── views ──
  function setView(id: ViewId, o: { instant?: boolean; keepCard?: boolean } = {}) {
    if (phase === 'intro') skipIntro()
    const prev = current
    current = id
    const def = VIEWS.find((v) => v.id === id)!
    const [pmin, pmax] = polLimits[id]
    view.polMin = pmin
    view.polMax = pmax
    // the hall behind the station is the roughest part of the reconstruction: orbit the front half (+ a bit)
    view.azCenter = ROBOT_ROT_Y
    view.azHalf = id === 'top' ? Math.PI : THREE.MathUtils.degToRad(106)
    view.lookPitchLimit = id === 'eye' ? 0.55 : 1.2
    view.lookYawLimit = id === 'eye' ? 1.1 : Math.PI
    view.autoOrbit = 0
    view.drift = 0
    // a held station / aisle frame drifts slowly (±11°, 40 s), so it never looks frozen while someone talks
    view.swayAmp = !reduced && (id === 'station' || id === 'arrival') ? 0.2 : 0
    // the replay the robot's-eye view started by itself ends with that view (one the visitor chose keeps running)
    if (prev === 'eye' && id !== 'eye' && autoReplay) setMode('idle')
    const pose = poseFor(id)
    const dist = view.pos.distanceTo(pose.pos)
    const d = o.instant || reduced ? 0 : THREE.MathUtils.clamp(1.0 + dist * 0.12, 1.2, 2.4)
    // the photo fades out before the camera leaves its centre, and in after it arrives
    photoTarget = 0
    clipTarget = id === 'top' ? 2.3 : 1000
    if (prev === 'photo' && id !== 'photo') {
      photoOpacity = Math.min(photoOpacity, 0.6)
    }
    const viaEye = d > 0 && prev !== id && (id === 'eye' || prev === 'eye') && phase === 'live'
    const flight = viaEye ? flyPath(eyePath(view.current(), pose, prev, id), def.mode, prev === 'top' || id === 'top' ? 2.3 : 2.9) : view.flyTo(pose, def.mode, d)
    flight.then(() => {
      if (current !== id) return
      if (id === 'photo') {
        photo.load().then(() => {
          if (current !== 'photo') return
          photoTarget = 1
          maybeSweep()
        })
      }
      if (id === 'eye') {
        eyeArrived = true
        syncHeadcam()
        maybeAutoReplay()
      }
    })
    ui.views.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === id)))
    section.dataset.current = id
    eyeArrived = id === 'eye' && (d === 0 || prev === 'eye')
    syncHeadcam()
    ui.photoBar.hidden = id !== 'photo'
    ui.hint.textContent = t(def.hint)
    if (!o.keepCard) openCard(null)
    if (id === 'photo') {
      photo.load().catch(() => {})
      // the first visit starts with the line at the left edge (all 3D) and sweeps it across on arrival
      if (!swept && !reduced) setWipe(0)
    }
    kick()
  }
  ui.views.forEach((b) =>
    b.addEventListener('click', () => {
      wake()
      setView(b.dataset.view as ViewId)
    }),
  )

  // photo slider: a hard-edge wipe, the real photo left of the line and the reconstruction right of it (no
  // crossfade, no blend band). The first visit sweeps the line across once by itself.
  let wipeP = Number(ui.photoRange.value) / 100
  let swept = false
  let sweep: { t: number; d: number; from: number; to: number; delay: number } | null = null
  const syncPhotoUi = () => {
    const v = Number(ui.photoRange.value)
    ui.photoPct.textContent = v + '%'
    ui.photoRange.style.setProperty('--p', v + '%')
    section.style.setProperty('--wipe', String(wipeP))
  }
  const setWipe = (v: number) => {
    v = THREE.MathUtils.clamp(v, 0, 100)
    wipeP = v / 100
    ui.photoRange.value = String(Math.round(v))
    syncPhotoUi()
    kick()
  }
  const animateWipe = (to: number, d: number, delay = 0) => {
    if (reduced) return setWipe(to)
    sweep = { t: 0, d, from: wipeP * 100, to, delay }
    kick()
  }
  function maybeSweep() {
    if (swept) return
    swept = true
    if (reduced) return
    setWipe(0)
    animateWipe(100, 2.4, 0.45)
  }
  ui.photoRange.addEventListener('input', () => {
    wake()
    swept = true
    sweep = null
    setWipe(Number(ui.photoRange.value))
  })
  $$<HTMLButtonElement>(section, '[data-photo-set]').forEach((b) =>
    b.addEventListener('click', () => {
      wake()
      swept = true
      animateWipe(Number(b.dataset.photoSet), 0.7)
    }),
  )
  // the line itself can be dragged (pointer); the range input stays the keyboard / screen-reader control
  const wipeEl = section.querySelector<HTMLElement>('[data-wipe]')
  const wipeHandle = section.querySelector<HTMLElement>('[data-wipe-handle]')
  if (wipeHandle) {
    let wid: number | null = null
    const fromX = (x: number) => {
      const r = host.getBoundingClientRect()
      setWipe(((x - r.left) / Math.max(1, r.width)) * 100)
    }
    wipeHandle.addEventListener('pointerdown', (e) => {
      wake()
      swept = true
      sweep = null
      wid = e.pointerId
      wipeHandle.setPointerCapture(e.pointerId)
      section.classList.add('is-wiping')
      e.preventDefault()
    })
    wipeHandle.addEventListener('pointermove', (e) => e.pointerId === wid && fromX(e.clientX))
    const up = (e: PointerEvent) => {
      if (e.pointerId !== wid) return
      wid = null
      section.classList.remove('is-wiping')
    }
    wipeHandle.addEventListener('pointerup', up)
    wipeHandle.addEventListener('pointercancel', up)
  }
  ui.robotToggle.addEventListener('click', () => {
    wake()
    robotInPhoto = !robotInPhoto
    ui.robotToggle.setAttribute('aria-pressed', String(robotInPhoto))
    kick()
  })
  syncPhotoUi()

  // console
  ui.play.addEventListener('click', () => {
    wake()
    playing = !playing
    if (player && mode === 'replay') playing ? player.play() : player.pause()
    syncConsole()
  })
  ui.modeBtns.forEach((b) => b.addEventListener('click', () => (wake(), setMode(b.dataset.mode as 'idle' | 'replay'))))
  ui.lookBtns.forEach((b) => b.addEventListener('click', () => (wake(), setLook(b.dataset.look as typeof look))))

  // fullscreen (presentations); iOS without element fullscreen gets a fixed overlay instead
  const toggleFull = () => {
    wake()
    const doc = document as Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void }
    const el = section as HTMLElement & { webkitRequestFullscreen?: () => void }
    const isFs = document.fullscreenElement || doc.webkitFullscreenElement
    if (isFs) {
      ;(document.exitFullscreen?.bind(document) ?? doc.webkitExitFullscreen?.bind(doc))?.()
    } else if (section.classList.contains('is-pseudo-full')) {
      section.classList.remove('is-pseudo-full')
      document.documentElement.classList.remove('is-immersive')
    } else if (el.requestFullscreen || el.webkitRequestFullscreen) {
      const r = el.requestFullscreen ? el.requestFullscreen() : (el.webkitRequestFullscreen?.(), undefined)
      r?.catch(() => {
        section.classList.add('is-pseudo-full')
        document.documentElement.classList.add('is-immersive')
      })
    } else {
      section.classList.add('is-pseudo-full')
      document.documentElement.classList.add('is-immersive')
    }
  }
  ui.full.addEventListener('click', toggleFull)
  const onFs = () => {
    const on = !!document.fullscreenElement
    section.classList.toggle('is-full', on || section.classList.contains('is-pseudo-full'))
    ui.full.setAttribute('aria-pressed', String(on))
    setTimeout(() => s.resize(), 50)
  }
  document.addEventListener('fullscreenchange', onFs)

  // ── pointer: drag to orbit / look; a tap on the canvas closes the card ──
  const canvas = s.canvas
  canvas.tabIndex = 0
  let drag: { id: number; x: number; y: number; moved: number } | null = null
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    wake()
    if (phase === 'intro') return
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 }
    canvas.setPointerCapture(e.pointerId)
    view.startDrag()
    section.classList.add('is-dragging')
  })
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return
    const dx = e.clientX - drag.x
    const dy = e.clientY - drag.y
    drag.x = e.clientX
    drag.y = e.clientY
    drag.moved += Math.abs(dx) + Math.abs(dy)
    view.drag(dx * (e.pointerType === 'touch' ? 0.8 : 1), dy, host.clientHeight)
    kick()
  })
  const endDrag = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return
    if (drag.moved < 6 && openHs) openCard(null)
    drag = null
    view.endDrag()
    section.classList.remove('is-dragging')
    section.classList.add('has-dragged')
  }
  canvas.addEventListener('pointerup', endDrag)
  canvas.addEventListener('pointercancel', endDrag)
  // ── keys. Every key used here calls preventDefault, so the site-wide presenter mode (which runs after all other
  // keydown listeners and skips used events) leaves it alone; PageUp/PageDown/Space are never taken.
  //   1–5     views, while the stage is at least 40 % on screen (or hovered / focused)
  //   arrows  orbit / look, only while the pointer is over the stage or focus is inside it
  //   Esc     skip the intro, close the card, leave the fullscreen overlay (only when there is something to close)
  const frame = host.closest<HTMLElement>('.vt-frame') ?? host
  let pointerIn = false
  frame.addEventListener('pointerenter', () => (pointerIn = true))
  frame.addEventListener('pointerleave', () => (pointerIn = false))
  let inView = false
  new IntersectionObserver(([e]) => (inView = e.intersectionRatio >= 0.4), { threshold: [0, 0.4, 0.8] }).observe(host)
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return
    const el = e.target as HTMLElement | null
    if (el?.closest?.('input, textarea, select, [contenteditable="true"]')) return
    const active = pointerIn || section.contains(document.activeElement)
    const k = e.key
    if (k === 'Escape') {
      if (!active && !inView) return
      if (phase === 'intro') skipIntro()
      else if (openHs) openCard(null)
      else if (section.classList.contains('is-pseudo-full')) toggleFull()
      else return
    } else if (/^[1-5]$/.test(k) && !e.shiftKey) {
      if (!active && !inView) return
      setView(VIEWS[Number(k) - 1].id)
    } else if (k.toLowerCase() === 't' && !reduced) {
      if (!active && !inView) return
      toggleTour()
    } else if (k.startsWith('Arrow')) {
      if (!active || phase !== 'live') return
      const step = 0.06
      if (k === 'ArrowLeft') view.nudge(step, 0)
      else if (k === 'ArrowRight') view.nudge(-step, 0)
      else if (k === 'ArrowUp') view.nudge(0, -step * 0.6)
      else if (k === 'ArrowDown') view.nudge(0, step * 0.6)
      else return
    } else return
    e.preventDefault()
    wake()
  }
  window.addEventListener('keydown', onKey)

  // reduced motion: the loop runs only after the visitor interacts
  function wake() {
    if (reduced && !s.running) s.start()
  }
  function kick() {
    s.requestRender()
  }

  // ── intro: hub photo -> reconstruction -> glide to the station ──
  const hubC = panoCentre(HUB)
  const FOCUS_LIVE = hall.uniforms.uFocus.value.clone()
  // tighter than the live falloff: while the camera is far away, the rough reconstruction around the station stays dim
  const FOCUS_INTRO = new THREE.Vector3(1.8, 6.5, 0.1)
  const introCurve = () =>
    new THREE.CatmullRomCurve3(
      [hubC.clone(), ...INTRO.via.map((w) => new THREE.Vector3(w[0], w[2], -w[1])), poseFor(DEFAULT_VIEW).pos],
      false,
      'centripetal',
    )
  function setIntroStep(i: number) {
    section.dataset.introStep = String(i)
    ui.introSteps.forEach((el, k) => {
      el.classList.toggle('is-active', k === i)
      el.classList.toggle('is-done', k < i)
    })
    const caps = [
      { en: 'The real 360° photo of Halle\u00a010, from ZeMA’s public tour.', de: 'Das echte 360°-Foto der Halle\u00a010 aus dem öffentlichen ZeMA-Rundgang.' },
      { en: 'EmAI rebuilt the hall in 3D from 11 of these panoramas.', de: 'EmAI hat die Halle aus 11 dieser Panoramen in 3D nachgebaut.' },
      { en: 'And placed the G1 where it works today.', de: 'Und den G1 dort platziert, wo er heute arbeitet.' },
    ]
    ui.introCaption.classList.remove('is-in')
    void ui.introCaption.offsetWidth
    // inner span carries the backing box; the paragraph keeps a fixed two-line height
    const capSpan = document.createElement('span')
    capSpan.textContent = t(caps[i])
    ui.introCaption.replaceChildren(capSpan)
    ui.introCaption.classList.add('is-in')
  }
  let introRobotScan = 1
  /** run counter: a superseded intro (skipped, then replayed) must not end the next one when its promises settle */
  let introRun = 0
  async function playIntro() {
    if (phase === 'intro') return
    const run = ++introRun
    const finish = () => {
      if (run === introRun) endIntro()
    }
    if (autoReplay) setMode('idle')
    phase = 'intro'
    stopTour()
    openCard(null)
    syncHeadcam()
    section.classList.add('is-intro')
    // same as the first intro: no map until the station view
    section.classList.remove('is-live')
    ui.intro.hidden = false
    let aborted = false
    introAbort = () => (aborted = true)
    const wait = (sec: number, fn?: (k: number) => void) =>
      new Promise<void>((res) => {
        let tt = 0
        const off = s.onTick((dt) => {
          if (aborted) {
            off()
            res()
            return
          }
          tt += dt
          const k = Math.min(1, tt / sec)
          fn?.(k)
          if (k >= 1) {
            off()
            res()
          }
        })
      })
    setIntroStep(0)
    try {
      await Promise.race([hub.load(), new Promise((_, rej) => setTimeout(() => rej(Error('hub timeout')), 15000))])
    } catch {
      aborted = true
    }
    if (aborted) return finish()
    // inside the hub photo
    const d0 = panoDirection(HUB, INTRO.startYaw, INTRO.startPitch)
    const toRobot = chest.clone().sub(hubC).normalize()
    const lookAlong = (k: number) => d0.clone().lerp(toRobot, k).normalize()
    view.set({ pos: hubC.clone(), target: hubC.clone().add(d0), fov: portrait() ? 82 : 64 }, 'look')
    hub.uniforms.dissolve.value = 0
    hub.setOpacity(1)
    setOverlay(true)
    robot.root.visible = false
    props.visible = false
    // the rebuild starts at the station (the modelled, cleanest part) and travels outwards; near and far field stay
    // dim during the intro, so the rough reconstruction around the hub never fills the frame
    hall.uniforms.uRevealOn.value = 1
    hall.uniforms.uReveal.value = 0
    hall.uniforms.uRevealC.value.set(robotGL.x, robotGL.z)
    hall.uniforms.uFocus.value.copy(FOCUS_INTRO)
    const fov0 = view.fov
    await wait(3.0, (k) => {
      const d = lookAlong(easeInOut(k) * 0.55)
      view.set({ pos: hubC.clone(), target: hubC.clone().add(d), fov: fov0 }, 'look')
    })
    if (aborted) return finish()
    setIntroStep(1)
    const REVEAL_1 = 13
    await wait(2.6, (k) => {
      const d = lookAlong(0.55 + easeInOut(k) * 0.45)
      view.set({ pos: hubC.clone(), target: hubC.clone().add(d), fov: fov0 }, 'look')
      hub.uniforms.dissolve.value = smooth(0, 0.92, k)
      hall.uniforms.uReveal.value = Math.pow(k, 1.35) * REVEAL_1
      if (!robot.root.visible && hall.uniforms.uReveal.value > 0.9) {
        robot.root.visible = true
        props.visible = true
        robot.setLook('hologram')
        introRobotScan = 1
      }
    })
    if (aborted) return finish()
    hub.setOpacity(0)
    setIntroStep(2)
    // the glide starts as soon as the photo is gone; the ring keeps travelling outwards and the hall brightens
    // back to its normal falloff on the way in
    const curve = introCurve()
    const end = poseFor(DEFAULT_VIEW)
    const startTarget = view.target.clone()
    await view.follow(
      (k) => {
        const e = easeInOut(k)
        const pos = curve.getPointAt(e)
        const target = startTarget.clone().lerp(end.target, smooth(0, 0.8, k))
        const r = smooth(0, 0.55, k)
        hall.uniforms.uReveal.value = REVEAL_1 + (46 - REVEAL_1) * r
        hall.uniforms.uRevealOn.value = 1 - smooth(0.5, 0.62, k)
        hall.uniforms.uFocus.value.lerpVectors(FOCUS_INTRO, FOCUS_LIVE, smooth(0.6, 1, k))
        return { pos, target, fov: fov0 + (end.fov - fov0) * smooth(0.1, 1, k) }
      },
      'orbit',
      5.2,
    )
    if (aborted) return finish()
    finish()
  }
  function endIntro() {
    // idempotent: skipIntro() already ended it when a view key / button interrupted the intro; the aborted
    // playIntro() then resolves a tick later and must not reset the view the visitor asked for
    if (phase !== 'intro') return
    introAbort = null
    view.finish()
    hub.uniforms.dissolve.value = 0
    hub.setOpacity(0)
    hall.uniforms.uRevealOn.value = 0
    bpR = BP_OFF
    hall.uniforms.uFocus.value.copy(FOCUS_LIVE)
    delete section.dataset.introStep
    robot.root.visible = true
    props.visible = true
    phase = 'live'
    section.classList.remove('is-intro')
    section.classList.add('is-live')
    ui.intro.hidden = true
    introRobotScan = 0
    scanP = scanTarget
    robot.setLook(look)
    setOverlay(false)
    current = DEFAULT_VIEW
    const arrive = poseFor(DEFAULT_VIEW)
    if (view.pos.distanceTo(arrive.pos) > 0.05) view.set(arrive, 'orbit')
    setView(DEFAULT_VIEW, { instant: true })
    kick()
  }
  function skipIntro() {
    if (phase !== 'intro') return
    introAbort?.()
    view.finish()
    endIntro()
  }
  ui.skip.addEventListener('click', skipIntro)
  ui.replayIntro.addEventListener('click', () => {
    wake()
    if (phase === 'live') {
      stopTour()
      scrollToTarget(0)
      playIntro()
    }
  })

  // ── guided tour (button / key T): about 30 s through the five views with captions, hands-free for presenting.
  // Any key, click or drag stops it; it pauses with the render loop when the stage is off screen. Not under
  // reduced motion (the button is hidden there).
  const tourBtn = section.querySelector<HTMLButtonElement>('[data-tour]')
  const tourCap = section.querySelector<HTMLElement>('[data-tour-cap]')
  const tourText = section.querySelector<HTMLElement>('[data-tour-text]')
  const tourStepEl = section.querySelector<HTMLElement>('[data-tour-step]')
  type TourStep = { view: ViewId; d: number; cap: { en: string; de: string }; before?: () => void; acts?: [number, () => void][]; cta?: boolean }
  const tourCta = section.querySelector<HTMLElement>('[data-tour-cta]')
  const hsById = (id: string) => HOTSPOTS.find((h) => h.id === id)!
  const TOUR: TourStep[] = [
    {
      view: 'station',
      d: 5.4,
      cap: { en: 'The G1 with two Dex3 hands, at its station in ZeMA Halle\u00a010.', de: 'Der G1 mit zwei Dex3-Händen, an seiner Station in der ZeMA-Halle\u00a010.' },
      acts: [
        [1.3, () => openCard(hsById('hands'))],
        [3.4, () => openCard(hsById('body'))],
      ],
    },
    { view: 'arrival', d: 3.8, cap: { en: 'From the aisle: what you see when you visit.', de: 'Vom Gang aus: So sehen Sie ihn bei einem Besuch.' } },
    {
      view: 'eye',
      d: 7.4,
      cap: { en: 'Through its eyes: the real head-camera recording of a teleoperated UC-01 demonstration.', de: 'Durch seine Augen: die echte Kopfkamera-Aufnahme einer teleoperierten UC-01-Demonstration.' },
      before: () => (autoReplayed = false),
    },
    { view: 'top', d: 5, cap: { en: 'From above, roof removed: the station within the hall.', de: 'Von oben, ohne Dach: die Station in der Halle.' } },
    {
      view: 'photo',
      d: 7.2,
      cap: { en: 'The real 360° photo against EmAI’s reconstruction, from the same spot.', de: 'Das echte 360°-Foto gegen die Rekonstruktion von EmAI, vom selben Punkt aus.' },
      before: () => (swept = false),
    },
    {
      view: 'station',
      d: 7.5,
      cap: { en: 'Come and see it in Saarbrücken.', de: 'Besuchen Sie ihn in Saarbrücken.' },
      cta: true,
      // a slow orbit (about 25°) towards the robot's front once the camera is back at the station
      acts: [[0, () => (view.drift = 0.085)]],
    },
  ]
  let tour: { i: number; t: number; done: number } | null = null
  let tourSelf = false
  const tourCaption = () => {
    if (!tour || !tourText || !tourStepEl) return
    tourStepEl.textContent = `${tour.i + 1} / ${TOUR.length}`
    tourText.textContent = t(TOUR[tour.i].cap)
  }
  function nextTourStep() {
    if (!tour) return
    tour.i++
    tour.t = 0
    tour.done = 0
    if (tour.i >= TOUR.length) return stopTour()
    const st = TOUR[tour.i]
    st.before?.()
    tourSelf = true
    setView(st.view)
    tourSelf = false
    if (tourCta) tourCta.hidden = !st.cta
    if (tourText) {
      tourText.classList.remove('is-in')
      void tourText.offsetWidth
      tourText.classList.add('is-in')
    }
    tourCaption()
  }
  function startTour() {
    if (reduced || phase !== 'live') return
    wake()
    tour = { i: -1, t: 0, done: 0 }
    section.classList.add('is-touring')
    tourBtn?.setAttribute('aria-pressed', 'true')
    if (tourCap) tourCap.hidden = false
    nextTourStep()
  }
  function stopTour() {
    if (!tour) return
    tour = null
    section.classList.remove('is-touring')
    tourBtn?.setAttribute('aria-pressed', 'false')
    if (tourCap) tourCap.hidden = true
    if (tourCta) tourCta.hidden = true
    view.drift = 0
  }
  const toggleTour = () => (tour ? stopTour() : startTour())
  tourBtn?.addEventListener('click', (e) => {
    e.stopPropagation()
    toggleTour()
  })
  section.querySelector('[data-tour-stop]')?.addEventListener('click', (e) => {
    e.stopPropagation()
    stopTour()
  })
  // any other input stops it (capture phase: before the controls act)
  section.addEventListener(
    'pointerdown',
    (e) => {
      if (!tour || tourSelf) return
      const tg = e.target as HTMLElement
      if (tg.closest('[data-tour], [data-tour-stop], [data-tour-cta]')) return
      stopTour()
    },
    true,
  )
  window.addEventListener(
    'keydown',
    (e) => {
      if (!tour || e.key.toLowerCase() === 't') return
      stopTour()
      if (e.key === 'Escape') e.preventDefault()
    },
    true,
  )
  if (reduced && tourBtn) tourBtn.hidden = true

  // ── per-frame ──
  const camPos = new THREE.Vector3()
  const camDir = new THREE.Vector3()
  let lastHint = 0
  const off = s.onTick((dt, time) => {
    // camera
    if (current === 'eye' && phase === 'live' && !view.busy) {
      const e = eyePose()
      view.setAnchor(e.pos, e.dir)
    }
    view.update(dt)
    // photo blend (fades in only while the camera sits at the capture point)
    const atPhoto = current === 'photo' && !view.busy && view.pos.distanceTo(photoCentre) < 0.05
    const want = atPhoto ? photoTarget : 0
    const kk = 1 - Math.exp(-dt * (want > photoOpacity ? 5 : 9))
    photoOpacity += (want - photoOpacity) * kk
    if (Math.abs(want - photoOpacity) < 0.002) photoOpacity = want
    if (sweep) {
      sweep.t += dt
      const k = THREE.MathUtils.clamp((sweep.t - sweep.delay) / sweep.d, 0, 1)
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2
      setWipe(sweep.from + (sweep.to - sweep.from) * e)
      if (k >= 1) sweep = null
    }
    photo.uniforms.wipe.value = wipeP >= 0.999 ? 1e6 : wipeP * renderer.domElement.width
    const showWipe = current === 'photo' && photoOpacity > 0.6 && wipeP > 0.001 && wipeP < 0.999
    if (wipeEl && wipeEl.classList.contains('is-on') !== showWipe) wipeEl.classList.toggle('is-on', showWipe)
    if (phase === 'live') {
      photo.setOpacity(photoOpacity)
      setOverlay(photoOpacity > 0.002)
      robot.root.visible = !(photoOpacity > 0.002 && !robotInPhoto)
      props.visible = robot.root.visible
    }
    // roof clip for the top view. Entering: the cut plane drops from just above the camera to 2.3 m. Leaving: the
    // roof stays cut while the camera is still high or flying (no roof shards between camera and station), then the
    // cut plane rises and the upper hall builds back up from the bottom
    if (clipTarget < 100) {
      if (clipY > 60) clipY = Math.max(clipTarget, hallTop)
      clipY += (clipTarget - clipY) * (1 - Math.exp(-dt * 2.8))
    } else if (clipY < 60) {
      if (!(view.busy || camera.position.y > 2.6)) clipY += dt * (4 + clipY * 1.6)
      if (clipY > hallTop + 0.5) clipY = 1000
    }
    hall.uniforms.uClipY.value = clipY
    // top view as a blueprint (the intro's reveal shader): entering, the ring closes in from the far hall onto the
    // station and everything outside it turns into the dark 1 m grid; leaving, it opens out again and switches off
    if (phase === 'live') {
      const bu = hall.uniforms
      if (current === 'top') {
        if (bu.uRevealOn.value === 0) {
          bu.uRevealOn.value = 1
          bu.uRevealC.value.set(robotGL.x, robotGL.z)
          bpR = reduced ? BP_R : 40
        }
        bpR += (BP_R - bpR) * (1 - Math.exp(-dt * 1.7))
        if (bpR - BP_R < 0.01) bpR = BP_R
        bu.uReveal.value = bpR
      } else if (bu.uRevealOn.value > 0) {
        bpR = reduced ? BP_OFF : bpR + (BP_OFF - bpR) * (1 - Math.exp(-dt * 1.3))
        bu.uReveal.value = bpR
        if (bpR > BP_OFF - 4) {
          bu.uRevealOn.value = 0
          bpR = BP_OFF
        }
      }
    }
    // robot motion
    if (phase === 'intro' && robot.root.visible && introRobotScan > 0) {
      introRobotScan = Math.max(0, introRobotScan - dt * 0.45)
      robot.setScan(introRobotScan, 'down')
      if (introRobotScan === 0) robot.setLook(look)
    } else if (phase === 'live') {
      if (scanP !== scanTarget) {
        scanP = scanTarget > scanP ? Math.min(scanTarget, scanP + dt * 0.9) : Math.max(scanTarget, scanP - dt * 0.9)
        robot.setScan(scanP * scanP * (3 - 2 * scanP), 'up')
        if (scanP === 0) robot.setLook('silver')
        if (scanP === 1) robot.setLook('hologram')
      }
    }
    if (blend) {
      // replay -> idle: 0.9 s ease back to the standing pose, then the idle motion takes over
      blend.t += dt
      const k = smooth(0, 0.9, blend.t)
      for (const n in blend.from) robot.setJoint(n, blend.from[n] + (BASE[n] - blend.from[n]) * k)
      robot.update()
      if (k >= 1) {
        blend = null
        robot.setPose(BASE)
        groundOnMat()
      }
    } else if (mode === 'replay' && player && episode) {
      if (playing) player.tick(dt)
      ui.time.textContent = `${fmt1(player.time)} / ${fmt1(episode.duration)} s`
    } else if (playing && !reduced) {
      // idle (illustrative): breathing, a slight turn towards the visitor, fingers flex
      camPos.copy(camera.position).sub(robotGL)
      const local = camPos.applyQuaternion(rootQ.clone().invert())
      const yawTo = current === 'eye' || current === 'top' ? 0 : THREE.MathUtils.clamp(Math.atan2(local.x, local.z), -0.6, 0.6) * 0.45
      const cur = robot.getJoint('waist_yaw_joint')
      robot.setJoint('waist_yaw_joint', cur + (yawTo - cur) * (1 - Math.exp(-dt * 1.5)))
      robot.setJoint('waist_pitch_joint', 0.015 * Math.sin(time * 1.1))
      robot.setJoint('waist_roll_joint', 0.01 * Math.sin(time * 0.7))
      const sway = Math.sin(time * 0.9) * 0.03
      robot.setJoint('left_shoulder_pitch_joint', BASE.left_shoulder_pitch_joint + sway)
      robot.setJoint('right_shoulder_pitch_joint', BASE.right_shoulder_pitch_joint - sway)
      robot.setJoint('left_elbow_joint', BASE.left_elbow_joint + Math.sin(time * 0.9 + 1) * 0.04)
      robot.setJoint('right_elbow_joint', BASE.right_elbow_joint + Math.sin(time * 0.9 + 2) * 0.04)
      robot.grip('left', 0.06 + 0.35 * Math.pow(Math.max(0, Math.sin(time * 0.6)), 4))
      robot.grip('right', 0.06 + 0.35 * Math.pow(Math.max(0, Math.sin(time * 0.6 + 2)), 4))
      robot.update()
    }
    if (tour && phase === 'live') {
      tour.t += dt
      const st = TOUR[tour.i]
      while (st.acts && tour.done < st.acts.length && tour.t >= st.acts[tour.done][0]) st.acts[tour.done++][1]()
      if (tour.t >= st.d) nextTourStep()
    }
    updateHotspots()
    // HUD locator
    if (ui.miniMap && locator.bg && (time - lastHint > 1 / 30 || !s.running)) {
      lastHint = time
      locator.draw(ui.miniMap, locatorState(time), { compact: true })
    }
  })

  // ── locator ──
  const locator = new Locator()
  /** neighbouring stations named on the big map: LLM demonstrator, HRI with speech (UR10), HRC (RICAIP), pre-assembly (H2) */
  const LOCATOR_CAPS = [4, 0, 5, 10]
  const locatorState = (time = s.time) => {
    camera.getWorldDirection(camDir)
    return {
      cam: { x: camera.position.x, y: -camera.position.z, dx: camDir.x, dz: camDir.z, fov: camera.fov * aspect() },
      time,
      labels: { g1: t({ en: 'G1 · today', de: 'G1 · heute' }), photo: t({ en: '360° photo', de: '360°-Foto' }) },
      caps: LOCATOR_CAPS.map((i) => ({ i, text: t(CAPTURES[i].label) })),
    }
  }

  onLangChange(() => {
    tourCaption()
    labelHotspots()
    labelPins()
    const def = VIEWS.find((v) => v.id === current)!
    ui.hint.textContent = t(def.hint)
    if (openHs) openCard(openHs)
    syncConsole()
    kick()
  })

  // the HUD's real height positions the chips, credit and photo bar above it
  const hudEl = section.querySelector<HTMLElement>('.vt-hud')!
  const frameEl = section.querySelector<HTMLElement>('.vt-frame')!
  new ResizeObserver(() => {
    if (getComputedStyle(hudEl).position === 'absolute') frameEl.style.setProperty('--hud-h', hudEl.offsetHeight + 'px')
    else frameEl.style.removeProperty('--hud-h')
  }).observe(hudEl)

  // ── go ──
  hub.mesh.visible = photo.mesh.visible = true
  try {
    await renderer.compileAsync(scene, camera)
  } catch {}
  hub.mesh.visible = photo.mesh.visible = false
  locator.render(renderer, scene, [hall.root], hall.uniforms.uHeightMode)
  loader.done()
  section.classList.add('is-ready')
  const autoplay = !reduced && !new URLSearchParams(location.search).has('nointro')
  if (autoplay) playIntro()
  else {
    phase = 'live'
    section.classList.add('is-live')
    view.set(poseFor(DEFAULT_VIEW), 'orbit')
    setView(DEFAULT_VIEW, { instant: true })
    kick()
  }
  setLook('silver')
  syncConsole()
  // resize: keep the current viewpoint framed for the new aspect
  let lastPortrait = portrait()
  new ResizeObserver(() => {
    if (portrait() !== lastPortrait && phase === 'live') {
      lastPortrait = portrait()
      setView(current, { instant: true })
    }
  }).observe(host)

  const api: StageApi = { locator, locatorState, setView, scene: s }
  const clean = (o: Partial<CleanOptions>) => {
    const r = cleanHall(hall, { ...CLEAN_DEFAULT, centre: [robotGL.x, robotGL.z], ...o })
    s.requestRender()
    return r
  }
  ;(window as unknown as { __vt?: unknown }).__vt = { s, view, hall, setView, skipIntro, playIntro, get phase() { return phase }, get current() { return current }, get mode() { return mode }, get autoReplay() { return autoReplay }, robot, photo, hub, setMode, setLook, off, clean, cleanStats, THREE }
  onReady?.(api)
  return api
}
