/**
 * Shared site bootstrap. Every page entry starts with:
 *
 *   import { initSite } from '../../shared'
 *   const site = initSite()          // CSS, header, share, videos, Lenis + reveals
 *
 * 3D lives in a separate entry so pages without WebGL stay light:
 *   import { createRobotScene } from '../../shared/three'
 */
import './styles/index.css'
import { initHeader } from './chrome'
import { initShare } from './share'
import { initI18n } from './i18n'
import { initVideos } from './media'
import { initMotion } from './motion'
import { initPresenter } from './present'

export function initSite() {
  initI18n()
  initHeader()
  initShare()
  initVideos()
  const motion = initMotion()
  initPresenter() // after initMotion: uses its Lenis instance for the smooth jumps
  return motion
}

export { asset, siteRoot, prefersReducedMotion, isMobile } from './asset'
export { t, getLang, setLang, onLangChange, applyAria, type Lang, type L10n } from './i18n'
export { renderShare, shareUrl } from './share'
export { isPresenting, setPresenting, presentStops } from './present'
export { gsap, ScrollTrigger, lenis, onScrollProgress, scrubTimeline, scrollToTarget } from './motion'
export { initVideos } from './media'
export { SITE, USE_CASES, PAGES, useCasePath, pagePath } from './site'
