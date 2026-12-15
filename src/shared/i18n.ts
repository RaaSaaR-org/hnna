/**
 * Cheap EN/DE switch (EN default). Markup pattern, anywhere in a page:
 *   <span lang="en">Hello</span><span lang="de">Hallo</span>
 * CSS hides the inactive language (base.css). For JS strings use t({ en, de }).
 * Language is set before first paint by the head partial (?lang= > localStorage > browser language > en);
 * a ?lang= link is stored, so it survives navigation.
 *
 * Declarative extras, applied at boot and on every setLang():
 *   <meta name="hnna:title-de" content="…">        document.title in DE (EN = the page <title>)
 *   <meta name="hnna:description-de" content="…">  meta description in DE
 *   <button aria-label="Play" data-aria-de="Abspielen">  aria-label in DE (EN kept in data-aria-en)
 */
export type Lang = 'en' | 'de'
export type L10n = { en: string; de: string }
const listeners = new Set<(l: Lang) => void>()

export function getLang(): Lang {
  return document.documentElement.dataset.lang === 'de' ? 'de' : 'en'
}
export function t(s: L10n | string): string {
  return typeof s === 'string' ? s : s[getLang()]
}

let head: { title: L10n; desc: L10n | null; descEl: HTMLMetaElement | null } | null = null
const metaContent = (name: string) => document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content || ''

/** Swap document.title and the meta description. EN values are cached on first run. */
function applyHead(l: Lang) {
  if (!head) {
    const descEl = document.querySelector<HTMLMetaElement>('meta[name="description"]')
    // The head bootstrap may already have switched the title to DE; it keeps the EN one in data-title-en.
    const titleEn = document.documentElement.dataset.titleEn || document.title
    const titleDe = metaContent('hnna:title-de')
    const descDe = metaContent('hnna:description-de')
    head = {
      title: { en: titleEn, de: titleDe || titleEn },
      desc: descEl ? { en: descEl.content, de: descDe || descEl.content } : null,
      descEl,
    }
  }
  if (document.title !== head.title[l]) document.title = head.title[l]
  if (head.descEl && head.desc) head.descEl.content = head.desc[l]
}

/** Swap aria-label on every [data-aria-de] element inside root. Call again for elements added later. */
export function applyAria(root: ParentNode = document, l: Lang = getLang()) {
  root.querySelectorAll<HTMLElement>('[data-aria-de]').forEach((el) => {
    if (el.dataset.ariaEn === undefined) el.dataset.ariaEn = el.getAttribute('aria-label') ?? ''
    const v = l === 'de' ? el.dataset.ariaDe : el.dataset.ariaEn
    if (v) el.setAttribute('aria-label', v)
  })
}

let anchorTimer = 0
export function setLang(l: Lang) {
  const d = document.documentElement
  // The text reflows, and pages re-measure (ScrollTrigger refresh) on the change: the browser's scroll anchoring must
  // not "keep" a node in place meanwhile. It can pick a node inside a pinned section and jump the page by thousands
  // of px (seen mid-talk on the home results stage). Off for the switch and the re-measuring right after it.
  d.style.overflowAnchor = 'none'
  clearTimeout(anchorTimer)
  anchorTimer = window.setTimeout(() => d.style.removeProperty('overflow-anchor'), 1500)
  d.lang = l
  d.dataset.lang = l
  try {
    localStorage.setItem('hnna-lang', l)
  } catch {}
  const url = new URL(location.href)
  if (url.searchParams.has('lang')) {
    url.searchParams.set('lang', l)
    history.replaceState(history.state, '', url)
  }
  applyHead(l)
  applyAria(document, l)
  listeners.forEach((fn) => fn(l))
}
/** Subscribe to language changes (e.g. to redraw canvas labels). Returns unsubscribe. */
export function onLangChange(fn: (l: Lang) => void) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
/** Boot: apply DE title/description/aria labels for the language chosen by the head bootstrap. */
export function initI18n() {
  const l = getLang()
  applyHead(l)
  applyAria(document, l)
}
export function initLangSwitch(root: ParentNode = document) {
  root.querySelectorAll<HTMLButtonElement>('[data-set-lang]').forEach((b) =>
    b.addEventListener('click', () => setLang(b.dataset.setLang === 'de' ? 'de' : 'en')),
  )
}
