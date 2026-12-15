/**
 * Video helpers. <video data-autoplay muted playsinline loop preload="none" poster="…" src="…">
 * plays only while on screen (saves CPU/battery) and never auto-plays under reduced motion (poster stays,
 * native controls let people start it themselves). Otherwise a click / Enter / Space toggles play-pause and
 * the choice sticks. The accessible name comes from the nearest <figcaption> (current language).
 * data-src instead of src defers the download until the video first scrolls near the viewport. Vite does not
 * rewrite data-src, so it is resolved with asset(): write it like a public path ("/media/x.mp4" or "media/x.mp4",
 * both from the site root), and it works at a domain root and under a sub-path.
 */
import { asset, prefersReducedMotion } from './asset'
import { getLang, onLangChange, type Lang } from './i18n'

/** Caption text in one language: drops the inactive <span lang> twins before reading textContent. */
function captionText(cap: Element, lang: Lang) {
  const c = cap.cloneNode(true) as Element
  c.querySelectorAll(`[lang]:not([lang='${lang}'])`).forEach((n) => n.remove())
  return (c.textContent || '').replace(/\s+/g, ' ').trim()
}

export function initVideos(root: ParentNode = document) {
  const videos = root.querySelectorAll<HTMLVideoElement>('video[data-autoplay]')
  if (!videos.length) return
  const reduced = prefersReducedMotion()
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const v = e.target as HTMLVideoElement
        if (e.isIntersecting) {
          if (v.dataset.src && !v.src) v.src = asset(v.dataset.src)
          if (!reduced && !v.dataset.userPaused) v.play().catch(() => {})
        } else v.pause()
      }
    },
    { rootMargin: '200px 0px' },
  )
  const labelled: [HTMLVideoElement, Element][] = []
  videos.forEach((v) => {
    v.muted = true
    v.playsInline = true
    const cap = v.closest('figure')?.querySelector('figcaption')
    if (cap && !v.hasAttribute('aria-label')) labelled.push([v, cap])
    // decorative loops inside link cards (aria-hidden) keep their poster under reduced motion, without controls
    if (reduced) v.controls = v.getAttribute('aria-hidden') !== 'true'
    else {
      if (!v.hasAttribute('tabindex')) v.tabIndex = 0
      // a decorative loop inside a link card: the click is the link's, the loop keeps playing
      if (v.getAttribute('aria-hidden') === 'true' && v.closest('a[href]')) return io.observe(v)
      v.style.cursor = 'pointer'
      const toggle = () => {
        if (v.dataset.src && !v.src) v.src = asset(v.dataset.src)
        if (v.paused) {
          delete v.dataset.userPaused
          v.play().catch(() => {})
        } else {
          v.dataset.userPaused = '1'
          v.pause()
        }
      }
      // defaultPrevented: a drag-scroll container (home film reel) cancels the click that ends a drag
      v.addEventListener('click', (e) => !e.defaultPrevented && toggle())
      v.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return
        e.preventDefault()
        toggle()
      })
    }
    io.observe(v)
  })
  if (labelled.length) {
    const label = (l: Lang) => labelled.forEach(([v, cap]) => v.setAttribute('aria-label', captionText(cap, l)))
    label(getLang())
    onLangChange(label)
  }
}
