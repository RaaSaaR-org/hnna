// Visit the robot online: the G1 at its station in ZeMA Halle 10 (3D reconstruction from ZeMA's 360° tour).
// ⚠ Uses ZeMA imagery (panoramas © ZeMA gGmbH, hall model reconstructed from them) and the UC-01 recording:
//   partner approval pending.
import { initSite, prefersReducedMotion, onLangChange, scrollToTarget, asset } from '../../shared'
import type { StageApi } from './stage'
import { hasWebGL2, startHallDownload } from './download'
import { initCompare } from './compare'
import './page.css'

// nav, language toggle and reveals first: none of this waits for three.js
initSite()

// Only devices that can draw the 3D view download the 4 MB hall; it starts now, before three.js has loaded.
const webgl2 = hasWebGL2()
const download = startHallDownload(webgl2)
initCompare()

const hero = document.querySelector<HTMLElement>('#visit')!
const locCanvas = document.querySelector<HTMLCanvasElement>('[data-locator]')!
const locFig = locCanvas.closest<HTMLElement>('.vt-locator')!
const reduced = prefersReducedMotion()
let api: StageApi | null = null

// "Step into the photo" below the stage: back up to the stage, then switch the view
document.querySelectorAll<HTMLButtonElement>('[data-goto-view]').forEach((b) =>
  b.addEventListener('click', () => {
    scrollToTarget(0)
    const view = b.dataset.gotoView as Parameters<StageApi['setView']>[0]
    if (api) setTimeout(() => api?.setView(view), reduced ? 0 : 450)
  }),
)

function fallback() {
  hero.classList.add('is-fallback')
  const st = hero.querySelector<HTMLElement>('#vt-stage')!
  st.classList.add('stage3d', 'is-fallback')
  st.querySelector('.loader')?.remove()
  if (!st.querySelector('.stage3d__poster')) {
    const img = document.createElement('img')
    img.className = 'stage3d__poster'
    img.alt = ''
    img.src = asset('media/virtual-tour/poster.jpg')
    st.prepend(img)
  }
  locFig.classList.add('is-fallback')
  const still = locFig.querySelector<HTMLImageElement>('img')!
  still.src = asset(still.dataset.src!)
  still.hidden = false
  document.querySelectorAll<HTMLButtonElement>('[data-goto-view]').forEach((b) => (b.hidden = true))
}

// big locator: redrawn while visible (pulse + live camera cone); static under reduced motion
function runLocator(a: StageApi) {
  let visible = false
  let raf = 0
  const draw = () => a.locator.draw(locCanvas, a.locatorState())
  const loop = () => {
    raf = 0
    if (!visible) return
    draw()
    if (!reduced) raf = requestAnimationFrame(loop)
  }
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting
    if (visible && !raf) loop()
  }).observe(locCanvas)
  new ResizeObserver(() => visible && draw()).observe(locCanvas)
  onLangChange(() => visible && draw())
  locFig.classList.add('is-ready')
}

const stage = webgl2 ? import('./stage') : Promise.reject(Error('WebGL2 unavailable'))
stage
  .then(({ initStage }) => initStage(hero, download))
  .then((a) => {
    if (!a) return fallback()
    api = a
    runLocator(a)
  })
  .catch((e) => {
    console.warn('[virtual-tour] 3D fallback:', e)
    fallback()
  })
