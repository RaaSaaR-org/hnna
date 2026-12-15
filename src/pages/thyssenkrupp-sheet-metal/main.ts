// UC-01 · Sheet-metal pick & place (thyssenkrupp Automotive Body Solutions · ZeMA · East Side Fab).
// ⚠ Uses real ZeMA/thyssenkrupp recordings (data/uc01-episode-000236.*, media/uc01/*): partner approval pending.
import { initSite, asset } from '../../shared'
import type { Episode } from '../../shared/three'
import { initMagnetic, initTargetToggle, initPipeline, initDatasetWall, initBlind, initVla, initTraining, initBars, initBeforeAfter, initVariance, initReliability, initGates, initStatus } from './widgets'
import './page.css'

// nav, language toggle and reveals first: none of this waits for three.js
initSite()

initMagnetic()
initTargetToggle()
initPipeline()
initDatasetWall()
initBlind()
initVla()
initTraining()
initBars()
initBeforeAfter()
initVariance()
initReliability()
initGates()
initStatus()

const lab = document.querySelector<HTMLElement>('#lab')!
const how = document.querySelector<HTMLElement>('#how')!

// initLab starts the robot scene (GLB download) first and then asks for the episode JSON, so the two load in
// parallel instead of one after the other. The episode is fetched here rather than via loadEpisode() so this
// entry has no static import of three.js (same file as EPISODES.sheetMetal.json).
let episodeP: Promise<Episode> | null = null
const episode = () =>
  (episodeP ??= fetch(asset('data/uc01-episode-000236.json')).then((r) => {
    if (!r.ok) throw Error('Episode failed to load: ' + r.status)
    return r.json()
  }))
const labModule = import('./lab')
labModule
  .then(({ initLab }) => initLab(lab, episode))
  .catch((e) => {
    lab.classList.add('is-fallback')
    console.warn('[uc01] 3D fallback:', e)
  })
// "How it works" builds its own scene only when the section approaches (IntersectionObserver in initHow)
Promise.all([labModule, import('./how')])
  .then(([, { initHow }]) => episode().then((ep) => initHow(how, ep)))
  .catch((e) => console.warn('[uc01] how-it-works unavailable:', e))
