/**
 * Home use-case card art: short silent loops rendered offline from the site's own G1 + Dex3 scenes
 * (src/pages/home/rec/record.mjs), with a crisp SVG + HTML overlay that follows the video clock.
 *   UC-01  real ZeMA episode 236 (joints measured, plate reconstructed) + the real head-camera video in the inset:
 *          the drop into the crate happens outside the head camera's view (30 of 44 audited episodes).
 *   UC-02  the UC-02 touch test (concept, IK-posed, failure illustrative): the sticker lands off target, the
 *          33 tactile sensors per hand register the pinch, 0 of them reach the model.
 * The videos load only near the viewport, play only while visible, pause in hidden tabs, and never play under
 * reduced motion (poster + the overlay's end state instead). No WebGL on the landing page for this.
 */
import { asset, prefersReducedMotion, isPresenting } from '../../shared'
import { INSET, UC01, UC02 } from './ucart-tracks'

const W = 1280
const H = 704
const DIP = 0.3 // s, the loop seam dips to the card background (baked into the video)
const HOLD = 1.5 // s, the punchline callout stays up through the seam and this long into the next loop
const ix = (fx: number) => INSET.x * W + fx * INSET.w * W
const iy = (fy: number) => INSET.y * H + fy * INSET.h * H
const pct = (v: number) => `${(v * 100).toFixed(3)}%`

interface Art {
  update(v: number): void
  /** static end state for reduced motion (matches the poster frame) */
  summary(): void
  poster: number
}

/** linear sample of an interleaved track ([x0, y0, x1, y1, …] per sample, `stride` numbers each) at time v (s) */
function sample(track: number[], fps: number, v: number, stride = 2): number[] {
  const n = track.length / stride
  const f = Math.min(n - 1, Math.max(0, v * fps))
  const i = Math.floor(f)
  const j = Math.min(n - 1, i + 1)
  const k = f - i
  const out: number[] = []
  for (let c = 0; c < stride; c++) out.push(track[i * stride + c] + (track[j * stride + c] - track[i * stride + c]) * k)
  return out
}
const xy = (x: number, y: number) => `${(x * W).toFixed(1)} ${(y * H).toFixed(1)}`
const seamFade = (v: number, dur: number) => Math.max(0, Math.min(1, v / DIP, (dur - v) / DIP))
/** true once the clock has jumped back (loop seam): the start of the next loop still shows the last punchline */
function wrapWatch() {
  let last = -1
  let wrapped = false
  return (v: number) => {
    if (last >= 0 && v < last - 1) wrapped = true
    last = v
    return wrapped && v < HOLD
  }
}

function uc01(art: HTMLElement): Art {
  const T = UC01
  const q = <E extends Element>(k: string) => art.querySelector<E>(`[data-uc="${k}"]`)
  const blind = q<SVGPathElement>('blind')
  const ray = q<SVGPathElement>('ray')
  const cam = q<SVGCircleElement>('cam')
  const tag = q<HTMLElement>('camtag')
  const blindTag = q<HTMLElement>('blindtag')
  // where the plate comes to rest (drop marker)
  q<SVGGElement>('drop')?.setAttribute('transform', `translate(${xy(T.drop[0], T.drop[1])})`)
  let state = ''
  const held = wrapWatch()
  const update = (v: number) => {
    const [ax, ay] = sample(T.apex, T.fps, v)
    const [rx, ry] = sample(T.rim, T.fps, v)
    const o = sample(T.open, T.fps, v, 8)
    // line of sight: head camera -> the near rim of the crate; the interior below it is the blind spot
    ray?.setAttribute('d', `M${xy(ax, ay)}L${xy(rx, ry)}`)
    blind?.setAttribute('d', `M${xy(o[0], o[1])}L${xy(o[2], o[3])}L${xy(o[4], o[5])}L${xy(o[6], o[7])}Z`)
    cam?.setAttribute('cx', (ax * W).toFixed(1))
    cam?.setAttribute('cy', (ay * H).toFixed(1))
    if (tag) {
      tag.style.left = pct(ax)
      tag.style.top = pct(ay)
    }
    if (blindTag) {
      // label in the far half of the opening, clear of the falling plate
      blindTag.style.left = pct((o[2] + o[4]) / 2 * 0.62 + (o[0] + o[6]) / 2 * 0.38)
      blindTag.style.top = pct((o[3] + o[5]) / 2 * 0.62 + (o[1] + o[7]) / 2 * 0.38)
    }
    const fade = seamFade(v, T.duration)
    art.style.setProperty('--uc-fade', fade.toFixed(3))
    art.classList.toggle('is-dip', fade < 1)
    art.classList.toggle('is-hold', held(v))
    // the hand opens at `release`; the plate is down in the crate ~0.6 s later
    const next = v >= T.release + 0.65 ? 'landed' : v >= T.release - 0.15 ? 'drop' : ''
    if (next !== state) {
      state = next
      art.classList.toggle('is-drop', next !== '')
      art.classList.toggle('is-landed', next === 'landed')
    }
  }
  return {
    update,
    poster: T.poster,
    summary() {
      update(T.poster)
      art.style.setProperty('--uc-fade', '1')
    },
  }
}

function uc02(art: HTMLElement): Art {
  const T = UC02
  const q = <E extends Element>(k: string) => art.querySelector<E>(`[data-uc="${k}"]`)
  const pts = (a: number[][], map: (p: number[]) => [number, number]) => a.map((p) => map(p).map((n) => n.toFixed(1)).join(',')).join(' ')
  const main = (p: number[]): [number, number] => [p[0] * W, p[1] * H]
  const loupe = (p: number[]): [number, number] => [ix(p[0]), iy(p[1])]
  q<SVGPolygonElement>('target')?.setAttribute('points', pts(T.targetMain, main))
  q<SVGPolygonElement>('ltarget')?.setAttribute('points', pts(T.targetLoupe, loupe))
  q<SVGPolygonElement>('placed')?.setAttribute('points', pts(T.placedLoupe, loupe))
  const tag = q<HTMLElement>('targettag')
  if (tag) {
    // label sits just right of the target's right-most corner
    const right = T.targetMain.reduce((m, p) => (p[0] > m[0] ? p : m), T.targetMain[0])
    tag.style.left = pct(right[0])
    tag.style.top = pct(right[1])
  }
  const dots = [...art.querySelectorAll<HTMLElement>('[data-uc="dots"] i')]
  const frames = T.tactile.length / 33
  let lastFrame = -1
  let state = ''
  const held = wrapWatch()
  const setDots = (f: number) => {
    if (f === lastFrame) return
    lastFrame = f
    for (let i = 0; i < dots.length; i++) {
      const lvl = Number(T.tactile[f * 33 + i] || 0)
      dots[i].style.setProperty('--lvl', (lvl / 9).toFixed(2))
      dots[i].classList.toggle('is-on', lvl >= 2)
    }
  }
  const update = (v: number) => {
    setDots(Math.min(frames - 1, Math.max(0, Math.round(v * T.fps))))
    const fade = seamFade(v, T.duration)
    art.style.setProperty('--uc-fade', fade.toFixed(3))
    art.classList.toggle('is-dip', fade < 1)
    art.classList.toggle('is-hold', held(v))
    const next = v >= T.land + 0.12 ? 'miss' : v >= T.pinch[0] && v <= T.pinch[1] ? 'pinch' : ''
    if (next !== state) {
      state = next
      art.classList.toggle('is-pinch', next === 'pinch')
      art.classList.toggle('is-miss', next === 'miss')
    }
  }
  return {
    update,
    poster: T.poster,
    summary() {
      update(T.poster)
      // the end state still shows what the hand felt: the frame with the firmest pinch
      let best = 0
      let bestSum = -1
      for (let f = 0; f < frames; f++) {
        let sum = 0
        for (let i = 0; i < 33; i++) sum += Number(T.tactile[f * 33 + i])
        if (sum > bestSum) [best, bestSum] = [f, sum]
      }
      lastFrame = -1
      setDots(best)
      art.classList.add('is-felt')
      art.style.setProperty('--uc-fade', '1')
    },
  }
}

/** Presenter mode: the two cards tell their beats in reading order (UC-01, then UC-02) and never decode at the same
 *  time (two videos at once also halve Chrome's idle frame rate). Scroll mode is unchanged. */
interface Card { video: HTMLVideoElement; art: HTMLElement; first: boolean; held: boolean }
const cards: Card[] = []
/** at least a quarter of the art on screen, measured now (IntersectionObserver callbacks of the two cards run in no fixed order) */
const onScreen = (el: HTMLElement) => {
  const r = el.getBoundingClientRect()
  return r.height > 0 && (Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) / r.height >= 0.25
}

export function initUcArt() {
  const reduced = prefersReducedMotion()
  document.querySelectorAll<HTMLElement>('[data-ucart]').forEach((art) => {
    const video = art.querySelector<HTMLVideoElement>('video')
    const ctl = art.dataset.ucart === 'uc02' ? uc02(art) : uc01(art)
    if (!video || reduced) {
      // poster stays, no download; the overlay shows the end state of the story
      ctl.summary()
      art.classList.add('is-static')
      return
    }
    ctl.update(ctl.poster)
    video.muted = true
    video.playsInline = true
    const src = asset(`media/home/${art.dataset.ucart}-loop.mp4`)
    const me: Card = { video, art, first: art.dataset.ucart !== 'uc02', held: false }
    cards.push(me)
    let inView = false
    let started = false
    let raf = 0
    let vfc = 0
    // Presenter mode: the card plays its key beat once (it starts ~2.5 s before the punchline, see `cue`) and stops
    // on the punchline frame (the poster moment, callout up) the first time the clock crosses it, so the loop seam
    // (a short dip) never shows while the presenter talks. It replays the beat once it has left the screen and
    // comes back, and loops normally again when presenter mode ends.
    let held = false
    let lastT = -1
    const watch = (v: number) => {
      const crossed = lastT >= 0 && lastT < ctl.poster && v >= ctl.poster && v - lastT < 1
      lastT = v
      if (held || !crossed || !isPresenting()) return
      held = me.held = true
      video.pause()
      try {
        video.currentTime = ctl.poster
      } catch {}
      ctl.summary()
    }
    const release = () => {
      held = me.held = false
      lastT = -1
      art.classList.remove('is-felt')
      // next entry plays the key beat again instead of resuming on the held punchline
      try {
        video.currentTime = cue
      } catch {}
    }
    const hasVfc = 'requestVideoFrameCallback' in HTMLVideoElement.prototype
    const tick = () => {
      ctl.update(video.currentTime)
      watch(video.currentTime)
      if (!held) raf = requestAnimationFrame(tick)
    }
    const onFrame = (_now: number, meta: { mediaTime: number }) => {
      ctl.update(meta.mediaTime)
      watch(meta.mediaTime)
      if (!held) vfc = video.requestVideoFrameCallback(onFrame)
    }
    const startSync = () => {
      stopSync()
      if (hasVfc) vfc = video.requestVideoFrameCallback(onFrame)
      else raf = requestAnimationFrame(tick)
    }
    const stopSync = () => {
      if (vfc) video.cancelVideoFrameCallback(vfc)
      if (raf) cancelAnimationFrame(raf)
      vfc = raf = 0
    }
    // First start ~2.5 s before the poster moment: the card arrives (scroll or presenter jump) and the key beat
    // (drop out of view / sticker off target) plays out right after it; ~1.5 s after landing the card shows the
    // full story, the same state as the poster. The video is cued there while still off screen.
    const cue = Math.max(0, ctl.poster - 2.5)
    let cued = false
    const seekCue = () => {
      if (cued) return
      cued = true
      try {
        video.currentTime = cue
      } catch {}
    }
    const load = () => {
      if (video.getAttribute('src')) return
      video.preload = 'auto'
      video.addEventListener('loadedmetadata', () => !started && seekCue(), { once: true })
      video.src = src
    }
    // presenter: wait while the other card plays; UC-02 also waits for UC-01's punchline while UC-01 is on screen
    let waiting = false
    const resume = () => {
      waiting = false
      play()
    }
    const wait = () => {
      const other = cards.find((c) => c !== me)
      if (!other || !isPresenting()) return false
      if (other.video.paused && (me.first || other.held || !onScreen(other.art))) return false
      if (!waiting) {
        waiting = true
        other.video.addEventListener('pause', resume, { once: true })
      }
      return true
    }
    const play = () => {
      if (!inView || document.hidden || held) return
      load()
      if (wait()) return
      if (!started) {
        started = true
        const go = () => {
          seekCue()
          video.play().catch(() => {})
        }
        if (video.readyState >= 1) go()
        else video.addEventListener('loadedmetadata', go, { once: true })
        return
      }
      video.play().catch(() => {})
    }
    video.addEventListener('playing', startSync)
    const settle = () => (held ? ctl.summary() : ctl.update(video.currentTime))
    video.addEventListener('pause', () => {
      stopSync()
      settle()
    })
    video.addEventListener('seeked', settle)
    // fetch early (two screens ahead), play only while a good part of the art is on screen
    new IntersectionObserver(([e]) => e.isIntersecting && load(), { rootMargin: '200% 0px' }).observe(art)
    new IntersectionObserver(
      ([e]) => {
        inView = e.isIntersecting && e.intersectionRatio >= 0.25
        if (inView) play()
        else {
          if (held) release()
          if (!video.paused) video.pause()
        }
      },
      { threshold: [0, 0.25, 0.5] },
    ).observe(art)
    document.addEventListener('visibilitychange', () => (document.hidden ? video.pause() : play()))
    document.addEventListener('hnna:presentchange', () => {
      if (isPresenting()) return
      if (held) release()
      play()
    })
  })
}
