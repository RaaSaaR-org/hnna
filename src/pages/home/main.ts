// Landing page entry. Owner: landing-page agent.
// Site chrome, reveals and the 2D widgets run first; everything that needs three.js is loaded with import(),
// so the headline and copy never wait for the 3D chunks.
import { initSite } from '../../shared'
import { initResults } from './results'
import { initInteractions } from './interactions'
import { initUcArt } from './ucart'
import './page.css'

initSite()
initInteractions()
initResults()
initUcArt()

const hero = document.querySelector<HTMLElement>('#hero-3d')
if (hero) {
  import('./hero')
    .then((m) => m.initHero(hero))
    .catch((err) => {
      console.warn('[hnna] hero 3D failed', err)
      hero.closest('.hero')?.classList.add('is-3d-fallback')
    })
}

// The pipeline stage (second WebGL context + recording) loads only when the section gets close.
const approach = document.querySelector<HTMLElement>('#approach')
if (approach) {
  const io = new IntersectionObserver(
    ([e]) => {
      if (!e.isIntersecting) return
      io.disconnect()
      import('./pipeline').then((m) => m.initPipeline(approach)).catch((err) => console.warn('[hnna] pipeline failed', err))
    },
    { rootMargin: '120% 0px' },
  )
  io.observe(approach)
}
