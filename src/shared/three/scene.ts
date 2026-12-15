import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { asset, prefersReducedMotion, isMobile } from '../asset'
import { G1, type Look } from './robot'
import { createStage, type Stage, type StageKind, type StageOptions } from './stage'
import { createPost, type Post, type PostOptions } from './post'
import { CameraRig, SHOTS, type Shot } from './camera'
import { mountLoader } from './loader'
import { POSES, type Pose, type PoseName } from './poses'
import { t, type L10n } from '../i18n'

export interface RobotSceneOptions {
  /** robot material look. default 'silver' */
  look?: Look
  /** initial pose (name from POSES or a pose object). default 'stand' */
  pose?: PoseName | Pose
  /** stage preset or options. default { kind: 'plinth' } */
  stage?: StageKind | StageOptions
  /** initial camera shot. default SHOTS.hero */
  shot?: Shot
  /** orbit controls (drag to rotate; zoom off so page scroll keeps working). default false */
  controls?: boolean
  /** idle auto-orbit in rad/s. default 0 */
  autoOrbit?: number
  /** pointer parallax in metres. default 0.06 (0 when controls are on) */
  parallax?: number
  /** postprocessing (bloom + lens finish). false = plain render. default on (bloom off on mobile) */
  post?: PostOptions | false
  /** robot placement */
  robotPosition?: [number, number, number]
  robotRotationY?: number
  /** pixel-ratio cap. default 1.75 desktop / 1.5 mobile */
  maxPixelRatio?: number
  /** show the built-in loading overlay. default true */
  loader?: boolean
  /** fallback image (public path) shown if WebGL is unavailable, e.g. 'media/img/hero-g1-apple-zema.jpg' */
  poster?: string
  /** transparent canvas (no scene background, page shows through) */
  transparent?: boolean
  /** pause rendering when the canvas is off screen. default true */
  pauseOffscreen?: boolean
  /** lower pixel ratio / disable bloom when frames are slow. default true */
  adaptiveQuality?: boolean
  /** download progress callback 0..1 */
  onProgress?: (p: number) => void
  /** model detail: 'auto' (default) = hd on desktop, standard on mobile/coarse pointers */
  quality?: 'auto' | 'hd' | 'standard'
  /** accessible description of the canvas; pass { en, de } so it follows language switches */
  label?: string | L10n
}

export type TickFn = (dt: number, time: number) => void

export interface RobotScene {
  container: HTMLElement
  canvas: HTMLCanvasElement
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  robot: G1
  rig: CameraRig
  stage: Stage
  post: Post | null
  /** true under prefers-reduced-motion: loop does not auto-run; call requestRender() after changes or start() on user action */
  reducedMotion: boolean
  /** seconds since start (only advances while running) */
  readonly time: number
  readonly running: boolean
  /** per-frame callback (dt seconds, clamped to 0.1). Returns an unsubscribe function. */
  onTick(fn: TickFn): () => void
  /** render one frame now-ish (use when the loop is paused, e.g. reduced motion) */
  requestRender(): void
  /** user-initiated: run the loop even under reduced motion */
  start(): void
  /** stop the loop until start()/visibility resumes it */
  stop(): void
  resize(): void
  dispose(): void
}

let webgl2Support: boolean | undefined
/** WebGL2 probe, memoised: the throwaway context is released right away instead of lingering until GC. */
export function hasWebGL2() {
  if (webgl2Support !== undefined) return webgl2Support
  try {
    const gl = document.createElement('canvas').getContext('webgl2')
    webgl2Support = !!gl
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  } catch {
    webgl2Support = false
  }
  return webgl2Support
}

/**
 * Create a full robot stage in a container (preferred) or an existing canvas.
 *
 *   const s = await createRobotScene(document.querySelector('#hero3d')!, { look: 'silver', controls: true })
 *   s.robot.setJoint('right_elbow_joint', 1.2)
 *   s.robot.grip('right', 1)
 *   s.onTick((dt, t) => s.robot.setJoint('waist_yaw_joint', Math.sin(t) * 0.2))
 *
 * Rejects (and shows the poster) if WebGL2 is unavailable or the model fails to load.
 */
export async function createRobotScene(target: HTMLElement | HTMLCanvasElement, opts: RobotSceneOptions = {}): Promise<RobotScene> {
  const isCanvas = target instanceof HTMLCanvasElement
  const container = (isCanvas ? target.parentElement : target) as HTMLElement
  container.classList.add('stage3d')
  const mobile = isMobile()
  const reducedMotion = prefersReducedMotion()

  // The fallback poster is only inserted once the stage actually falls back: an <img> in the DOM is fetched
  // even at opacity 0, which cost every visit a 100-300 KB image nobody saw. Pages may also add .is-fallback
  // to the container themselves (e.g. home pipeline when its episode fails), so watch for that too.
  let posterWatch: MutationObserver | null = null
  const showPoster = () => {
    posterWatch?.disconnect()
    posterWatch = null
    if (!opts.poster || container.querySelector('.stage3d__poster')) return
    const img = document.createElement('img')
    img.className = 'stage3d__poster'
    img.alt = ''
    img.decoding = 'async'
    img.src = asset(opts.poster)
    container.prepend(img)
  }
  if (opts.poster) {
    posterWatch = new MutationObserver(() => {
      if (container.classList.contains('is-fallback')) showPoster()
    })
    posterWatch.observe(container, { attributes: true, attributeFilter: ['class'] })
  }
  const fail = (msg: string) => {
    container.classList.add('is-fallback')
    showPoster()
    return new Error(msg)
  }
  if (!hasWebGL2()) throw fail('WebGL2 unavailable')

  const canvas = isCanvas ? target : document.createElement('canvas')
  if (!isCanvas) container.append(canvas)
  canvas.setAttribute('role', 'img')
  const label = opts.label ?? { en: 'Interactive 3D model of the Unitree G1 with Dex3 hands', de: 'Interaktives 3D-Modell des Unitree G1 mit Dex3-Händen' }
  if (typeof label !== 'string') {
    // i18n applyAria() swaps [data-aria-de] labels on every setLang()
    canvas.dataset.ariaEn = label.en
    canvas.dataset.ariaDe = label.de
  }
  canvas.setAttribute('aria-label', t(label))

  const loader = opts.loader === false ? null : mountLoader(container)
  let renderer: THREE.WebGLRenderer
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: opts.post === false, alpha: !!opts.transparent, powerPreference: 'high-performance' })
  } catch {
    loader?.error('WebGL unavailable')
    throw fail('WebGL renderer failed')
  }
  const maxPR = opts.maxPixelRatio ?? (mobile ? 1.5 : 1.75)
  let pixelRatio = Math.min(devicePixelRatio || 1, maxPR)
  renderer.setPixelRatio(pixelRatio)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  if (opts.transparent) renderer.setClearColor(0x000000, 0)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(32, 1, 0.02, 80)
  const stageOpts: StageOptions = typeof opts.stage === 'string' ? { kind: opts.stage } : { ...(opts.stage || {}) }
  if (opts.transparent) stageOpts.background = null
  const stage = createStage(renderer, scene, stageOpts)
  const rig = new CameraRig(camera, canvas, {
    controls: opts.controls,
    shot: opts.shot ?? SHOTS.hero,
    parallax: opts.parallax ?? (opts.controls ? 0 : 0.06),
    autoOrbit: reducedMotion ? 0 : opts.autoOrbit,
  })

  let post: Post | null = null
  if (opts.post !== false) {
    const p = opts.post || {}
    // Bloom is off on phones/coarse pointers unless a page opts in: every call site passes post.bloom, so a
    // `p.bloom ?? …` fallback never applied. The 1.9 threshold floor already limits bloom to emissive accents.
    post = createPost(renderer, scene, camera, { ...p, bloom: mobile && !p.bloomOnMobile ? false : p.bloom })
  }

  let robot: G1
  try {
    robot = await G1.load({
      look: opts.look,
      quality: (opts.quality ?? 'auto') === 'auto' ? (mobile ? 'standard' : 'hd') : (opts.quality as 'hd' | 'standard'),
      onProgress: (p) => {
        loader?.set(p * 0.95)
        opts.onProgress?.(p)
      },
    })
  } catch (e) {
    loader?.error(t({ en: '3D model failed to load', de: '3D-Modell konnte nicht geladen werden' }))
    renderer.dispose()
    throw fail(String(e))
  }
  const initial = opts.pose ?? 'stand'
  robot.setPose(typeof initial === 'string' ? POSES[initial] : initial)
  robot.ground()
  if (opts.robotPosition) {
    const [x, y, z] = opts.robotPosition
    robot.root.position.set(x, robot.root.position.y + y, z) // y is an offset on top of grounding
  }
  if (opts.robotRotationY) robot.root.rotation.y = opts.robotRotationY
  robot.update()
  scene.add(robot.root)

  // ── loop ──
  const ticks = new Set<TickFn>()
  let time = 0
  let last = 0
  let onScreen = true
  let pageVisible = !document.hidden
  let userStarted = false
  let manualStop = false
  let running = false
  let renderQueued = false
  let slowFrames = 0
  let frameCount = 0
  let ready = false // false while shaders precompile: observers must not start drawing yet
  let contextLost = false
  let envTex = stage.envTex

  const size = () => {
    const w = container.clientWidth
    const h = container.clientHeight
    if (!w || !h) return
    renderer.setSize(w, h, false)
    post?.setSize(w, h, pixelRatio)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  const draw = () => {
    robot.uniforms.uTime.value = time
    if (post) post.render(time)
    else renderer.render(scene, camera)
  }
  const step = (dt: number) => {
    time += dt
    rig.update(dt)
    stage.tick(time)
    for (const fn of ticks) fn(dt, time)
    draw()
  }
  const frame = (now: number) => {
    const dt = last ? Math.min((now - last) / 1000, 0.1) : 0
    last = now
    step(dt)
    if (opts.adaptiveQuality !== false && dt > 0) adapt(dt)
  }
  const adapt = (dt: number) => {
    frameCount++
    if (frameCount < 30) return // ignore warm-up
    slowFrames = dt > 1 / 38 ? slowFrames + 1 : Math.max(0, slowFrames - 1)
    if (slowFrames > 45) {
      slowFrames = 0
      if (pixelRatio > 0.85) {
        pixelRatio = Math.max(0.75, pixelRatio - 0.25)
        renderer.setPixelRatio(pixelRatio)
        size()
        draw() // resizing cleared the drawing buffer after this frame was drawn: repaint, or one black frame shows
      } else if (post?.bloom.enabled) post.bloom.enabled = false
    }
  }
  const shouldRun = () => ready && !contextLost && onScreen && pageVisible && !manualStop && (!reducedMotion || userStarted)
  const sync = () => {
    const want = shouldRun()
    if (want === running) return
    running = want
    last = 0
    renderer.setAnimationLoop(want ? frame : null)
  }
  const requestRender = () => {
    if (!ready || contextLost || running || renderQueued) return
    renderQueued = true
    requestAnimationFrame(() => {
      renderQueued = false
      step(0)
    })
  }

  const ro = new ResizeObserver(() => {
    size()
    // the resize cleared the canvas and the observer runs right before paint: repaint the current state at once
    // (no blank frame), then a full step if the loop is not running
    if (ready && !contextLost) draw()
    requestRender()
  })
  ro.observe(container)
  const io = new IntersectionObserver(
    ([e]) => {
      onScreen = opts.pauseOffscreen === false ? true : e.isIntersecting
      sync()
    },
    // exact: stop as soon as no pixel of the stage is visible (a 100 px margin kept scenes drawing while scrolling
    // away). The canvas keeps its last frame, so a scene coming back shows that frame for one tick, never a blank.
    { rootMargin: '0px' },
  )
  io.observe(container)
  const onVis = () => {
    pageVisible = !document.hidden
    sync()
  }
  document.addEventListener('visibilitychange', onVis)
  rig.controls?.addEventListener('change', requestRender)
  const onLost = (e: Event) => {
    e.preventDefault() // allows the browser to restore the context later
    contextLost = true
    renderer.setAnimationLoop(null)
    running = false
    container.classList.add('is-fallback')
    showPoster()
  }
  const onRestored = () => {
    // three.js re-creates its GL state on restore and re-uploads buffers/textures on the next render, but GPU-
    // generated textures come back empty: rebuild the stage's PMREM environment if the scene still uses it.
    if (scene.environment === envTex) {
      const pmrem = new THREE.PMREMGenerator(renderer)
      const fresh = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
      pmrem.dispose()
      if (envTex !== stage.envTex) envTex.dispose()
      scene.environment = envTex = fresh
    }
    contextLost = false
    container.classList.remove('is-fallback')
    size()
    sync()
    requestRender()
  }
  canvas.addEventListener('webglcontextlost', onLost)
  canvas.addEventListener('webglcontextrestored', onRestored)

  size()
  // Compile every scene shader before the first frame, off the critical path where the GPU driver supports
  // KHR_parallel_shader_compile. Programs depend on the render target (tone mapping and output colour space
  // are applied by OutputPass when post is on), so compile against the composer's MSAA target in that case.
  try {
    renderer.setRenderTarget(post ? post.composer.renderTarget1 : null)
    await renderer.compileAsync(scene, camera)
  } catch (e) {
    console.warn('[hnna] shader precompile skipped:', e)
  } finally {
    renderer.setRenderTarget(null)
  }
  ready = true
  step(0)
  loader?.done()
  sync()

  const api: RobotScene = {
    container, canvas, renderer, scene, camera, robot, rig, stage, post, reducedMotion,
    get time() {
      return time
    },
    get running() {
      return running
    },
    onTick(fn) {
      ticks.add(fn)
      return () => ticks.delete(fn)
    },
    requestRender,
    start() {
      userStarted = true
      manualStop = false
      sync()
    },
    stop() {
      manualStop = true
      sync()
    },
    resize: size,
    dispose() {
      renderer.setAnimationLoop(null)
      ro.disconnect()
      io.disconnect()
      posterWatch?.disconnect()
      document.removeEventListener('visibilitychange', onVis)
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onRestored)
      rig.dispose()
      robot.dispose()
      stage.dispose()
      if (envTex !== stage.envTex) envTex.dispose()
      post?.dispose()
      renderer.dispose()
      ticks.clear()
    },
  }
  // QA/debug handle: every live scene, inspectable from the console or Playwright.
  ;((window as unknown as { __hnnaScenes?: RobotScene[] }).__hnnaScenes ??= []).push(api)
  return api
}
