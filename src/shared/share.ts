/**
 * Share buttons: LinkedIn, X, copy link, copy LinkedIn post (+ native share sheet on mobile).
 * Auto-mounted into every [data-share] element by initSite() and re-rendered when the language changes.
 * Shares the canonical URL (or the open address when served from another origin, see shareUrl), with ?lang=de
 * when the page is shown in German.
 *
 * Markup (all attributes optional):
 *   <div data-share
 *        data-share-text="Short text for X"            data-share-text-de="Kurztext für X"
 *        data-share-post="LinkedIn post (hook, facts)" data-share-post-de="LinkedIn-Post"></div>
 *   data-share-compact -> icon-only buttons.
 * Elements without their own texts (e.g. the footer) use the first [data-share-post]/[data-share-text] on the page.
 * The URL is appended to the LinkedIn post automatically.
 *
 *   renderShare(el, { text: 'Custom post text', url })
 */
import { t, getLang, onLangChange } from './i18n'

const icons = {
  linkedin: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.86 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.66l-5.21-6.82-5.97 6.82H1.67l7.73-8.84L1.25 2.25h6.83l4.71 6.23 5.45-6.23zm-1.16 17.52h1.83L7.08 4.13H5.12l11.96 15.64z"/></svg>',
  link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
  post: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16V5a2 2 0 0 1 2-2h11"/><path d="M12 13h5M12 16.5h3"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/></svg>',
}

const L = {
  linkedin: { en: 'Share on LinkedIn', de: 'Auf LinkedIn teilen' },
  x: { en: 'Share on X', de: 'Auf X teilen' },
  copy: { en: 'Copy link', de: 'Link kopieren' },
  copied: { en: 'Copied', de: 'Kopiert' },
  post: { en: 'Copy LinkedIn post', de: 'LinkedIn-Post kopieren' },
  postDone: { en: 'Copied, paste into LinkedIn', de: 'Kopiert, in LinkedIn einfügen' },
  native: { en: 'Share', de: 'Teilen' },
}

/**
 * URL to share / copy; carries ?lang=de when the visitor reads German.
 * The canonical URL (VITE_SITE_URL at build time) when the page is served from that origin. Served from anywhere
 * else (localhost, a preview host, a build made without VITE_SITE_URL whose default host is not live), the canonical
 * would point somewhere that may not exist, so the address the visitor actually has open is shared instead,
 * without query noise (?present, ?nointro, …) and hash. Canonical / og tags in the HTML are not touched.
 */
export function shareUrl(): string {
  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href
  let u: URL
  try {
    const c = canonical ? new URL(canonical) : null
    if (c && c.origin === location.origin) u = c
    else {
      u = new URL(location.href)
      u.search = ''
    }
    u.hash = ''
  } catch {
    return location.href
  }
  if (getLang() === 'de') u.searchParams.set('lang', 'de')
  else u.searchParams.delete('lang')
  return u.href
}

/** Language-aware attribute: data-<key>-de in DE (falls back to EN), else data-<key>. */
function localized(el: Element | null, key: string): string {
  if (!el) return ''
  const en = el.getAttribute(`data-${key}`) || ''
  return (getLang() === 'de' && el.getAttribute(`data-${key}-de`)) || en
}
const pageSource = (key: string) => document.querySelector(`[data-share][data-${key}], [data-share][data-${key}-de]`)

async function copyText(s: string) {
  try {
    await navigator.clipboard.writeText(s)
  } catch {
    const ta = Object.assign(document.createElement('textarea'), { value: s })
    ta.setAttribute('readonly', '')
    ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none'
    document.body.append(ta)
    ta.select()
    document.execCommand('copy')
    ta.remove()
  }
}

/** Brief "done" state on a copy button: swaps the visible label (if any) and the aria-label. */
function flash(b: HTMLButtonElement, done: string) {
  const span = b.querySelector('span')
  const prevText = span?.textContent ?? null
  const prevAria = b.getAttribute('aria-label')
  b.classList.add('is-done')
  if (span) span.textContent = done
  b.setAttribute('aria-label', done)
  window.setTimeout(() => {
    if (!b.isConnected) return
    b.classList.remove('is-done')
    if (span && prevText !== null) span.textContent = prevText
    if (prevAria) b.setAttribute('aria-label', prevAria)
  }, 2200)
}

type ShareOpts = { url?: string; text?: string; post?: string; compact?: boolean }
const rendered = new Map<HTMLElement, ShareOpts>()

export function renderShare(el: HTMLElement, opts: ShareOpts = {}) {
  rendered.set(el, opts)
  const url = opts.url || shareUrl()
  const text = opts.text || localized(el, 'share-text') || localized(pageSource('share-text'), 'share-text') || document.title
  const post =
    opts.post ||
    localized(el, 'share-post') ||
    localized(pageSource('share-post'), 'share-post') ||
    text
  const enc = encodeURIComponent
  const label = (s: string) => (opts.compact ? '' : `<span>${s}</span>`)
  // icon-only buttons get a hover tooltip with the same name as their aria-label
  const tip = (s: string) => (opts.compact ? ` title="${s}"` : '')
  const native = 'share' in navigator && matchMedia('(pointer: coarse)').matches
  el.classList.add('share')
  el.innerHTML = `
    <a class="share__btn" href="https://www.linkedin.com/sharing/share-offsite/?url=${enc(url)}" target="_blank" rel="noopener" aria-label="${t(L.linkedin)}"${tip(t(L.linkedin))}>${icons.linkedin}${label('LinkedIn')}</a>
    <a class="share__btn" href="https://twitter.com/intent/tweet?url=${enc(url)}&text=${enc(text)}" target="_blank" rel="noopener" aria-label="${t(L.x)}"${tip(t(L.x))}>${icons.x}${label('X')}</a>
    <button class="share__btn" type="button" data-copy aria-label="${t(L.copy)}"${tip(t(L.copy))}>${icons.link}${label(t(L.copy))}</button>
    <button class="share__btn" type="button" data-copy-post aria-label="${t(L.post)}"${tip(t(L.post))}>${icons.post}${label(t(L.post))}</button>
    ${native ? `<button class="share__btn" type="button" data-native aria-label="${t(L.native)}"${tip(t(L.native))}>${icons.share}</button>` : ''}`
  el.querySelector<HTMLButtonElement>('[data-copy]')!.addEventListener('click', async (e) => {
    const b = e.currentTarget as HTMLButtonElement
    await copyText(url)
    flash(b, t(L.copied))
  })
  el.querySelector<HTMLButtonElement>('[data-copy-post]')!.addEventListener('click', async (e) => {
    const b = e.currentTarget as HTMLButtonElement
    await copyText(`${post.trim()}\n\n${url}`)
    flash(b, t(L.postDone))
  })
  el.querySelector<HTMLButtonElement>('[data-native]')?.addEventListener('click', () =>
    navigator.share({ title: document.title, text, url }).catch(() => {}),
  )
}

let subscribed = false
export function initShare(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>('[data-share]').forEach((el) =>
    renderShare(el, { compact: el.hasAttribute('data-share-compact') }),
  )
  if (subscribed) return
  subscribed = true
  // Labels, URL (?lang=de) and texts follow the language.
  onLangChange(() =>
    rendered.forEach((opts, el) => {
      if (el.isConnected) renderShare(el, opts)
      else rendered.delete(el)
    }),
  )
}
