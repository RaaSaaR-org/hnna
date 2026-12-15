import { defineConfig, loadEnv, type Plugin } from 'vite'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { resolve, relative, dirname, posix } from 'node:path'
import { SITE, USE_CASES, PAGES, useCasePath, pagePath as standalonePath } from './src/shared/site.ts'

const root = import.meta.dirname
const partial = (name: string) => readFileSync(resolve(root, 'src/partials', name + '.html'), 'utf8')

/** All pages: index.html + use-cases/<slug>/index.html (auto-discovered) + standalone PAGES + the branded 404. */
function pageInputs() {
  const input: Record<string, string> = { home: resolve(root, 'index.html') }
  const dir = resolve(root, 'use-cases')
  if (existsSync(dir))
    for (const slug of readdirSync(dir)) {
      const file = resolve(dir, slug, 'index.html')
      if (existsSync(file)) input[slug] = file
    }
  for (const p of PAGES) {
    const file = resolve(root, p.slug, 'index.html')
    if (existsSync(file)) input[p.slug] = file
  }
  const notFound = resolve(root, '404.html')
  if (existsSync(notFound)) input['404'] = notFound
  return input
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
/** Attribute values come HTML-escaped from the page source; JSON/JS strings need the plain text. */
const unesc = (s: string) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
/** JSON that is safe inside an inline <script>. */
const scriptJson = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c')
const meta = (html: string, name: string) =>
  new RegExp(`<meta\\s+name="${name}"\\s+content="([^"]*)"`).exec(html)?.[1]

/** Absolute URL for a site-relative path. abs('') -> 'https://host/' (never 'https://host/.'). */
function absUrl(siteUrl: string, p: string) {
  const n = posix
    .normalize(p || './')
    .replace(/^\.(\/|$)/, '')
    .replace(/^\//, '')
  return siteUrl.replace(/\/$/, '') + '/' + n
}

/** Path part of the site URL with a trailing slash ('/', '/hnna/'), for pages served from any depth (404). */
function sitePath(siteUrl: string) {
  try {
    return new URL(siteUrl).pathname.replace(/\/?$/, '/')
  } catch {
    return '/'
  }
}

/** Indexable pages: home + use cases + standalone pages. Used for sitemap.xml. */
function sitemap(siteUrl: string) {
  const urls = ['', ...USE_CASES.map((u) => useCasePath(u.slug)), ...PAGES.map((p) => standalonePath(p.slug))].map((p) => absUrl(siteUrl, p))
  const x = (s: string) => s.replace(/&/g, '&amp;')
  const entries = urls
    .map(
      (u) =>
        `  <url>\n    <loc>${x(u)}</loc>\n` +
        `    <xhtml:link rel="alternate" hreflang="en" href="${x(u)}"/>\n` +
        `    <xhtml:link rel="alternate" hreflang="de" href="${x(u + '?lang=de')}"/>\n` +
        `    <xhtml:link rel="alternate" hreflang="x-default" href="${x(u)}"/>\n  </url>`,
    )
    .join('\n')
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${entries}\n</urlset>\n`
  )
}
const robotsTxt = (siteUrl: string) => `User-agent: *\nAllow: /\n\nSitemap: ${absUrl(siteUrl, 'sitemap.xml')}\n`

type Tx = { en: string; de: string }
const tx = (s: Tx | string) => (typeof s === 'string' ? s : `<span lang="en">${s.en}</span><span lang="de">${s.de}</span>`)
/**
 * "Where next" cards, one pattern for every page end: <!-- hnna:next --> (three cards in a row) or
 * <!-- hnna:next:stack --> (stacked, media left; the 404 page). Order: project, UC-01, UC-02, robot visit, minus the
 * page itself (and minus the project on the 404, which has its own button). Card media are the home page's loops
 * with the same honesty chips they carry there; <video data-autoplay> plays only on screen, never under reduced motion.
 * ⚠ The UC-01 loop contains real ZeMA/thyssenkrupp head-camera footage: partner approval pending (as on home/UC-01).
 */
function nextCards(page: string, rootPrefix: string, stack: boolean) {
  type Card = { key: string; href: string; code: string; title: Tx; sub: Tx | string; img?: string; video?: string; poster: string; chip?: { tone: string } & Tx; status?: { tone: string } & Tx }
  const uc = (slug: string) => USE_CASES.find((u) => u.slug === slug)!
  const tour = PAGES.find((p) => p.slug === 'virtual-tour')!
  const cards: Card[] = [
    { key: 'home', href: rootPrefix, code: SITE.name, title: { en: 'The whole project', de: 'Das ganze Projekt' }, sub: { en: `${SITE.longName} · ${SITE.period.en}`, de: `${SITE.longName} · ${SITE.period.de}` }, img: 'media/img/hero-g1-apple-zema.jpg', poster: '' },
    ...['thyssenkrupp-sheet-metal', 'villeroy-boch-ceramics'].map((slug): Card => {
      const u = uc(slug)
      const media =
        slug === 'thyssenkrupp-sheet-metal'
          ? { video: 'media/home/uc01-loop.mp4', poster: 'media/home/uc01-loop.jpg', chip: { tone: 'measured', en: '3D replay · real episode', de: '3D-Replay · echte Episode' } }
          : { video: 'media/home/uc02-loop.mp4', poster: 'media/home/uc02-loop.jpg', chip: { tone: 'concept', en: 'concept · 3D illustration', de: 'Konzept · 3D-Illustration' } }
      const sub = u.note ? { en: `${u.partner} · ${u.note.en}`, de: `${u.partner} · ${u.note.de}` } : u.partner
      return { key: slug, href: rootPrefix + useCasePath(slug), code: u.code, title: u.label, sub, status: u.status, ...media }
    }),
    { key: tour.slug, href: rootPrefix + standalonePath(tour.slug), code: tour.code, title: tour.label, sub: tour.sub, video: 'media/home/twin-station.mp4', poster: 'media/home/twin-station.jpg', chip: { tone: 'illustrative', en: 'reconstruction', de: 'Rekonstruktion' } },
  ]
  const list = cards.filter((c) => c.key !== page && !(page === '404' && c.key === 'home'))
  const card = (c: Card) => {
    const media = c.video
      ? `<video data-autoplay muted playsinline loop preload="none" disablepictureinpicture tabindex="-1" aria-hidden="true" width="1280" height="704" poster="${rootPrefix}${c.poster}" data-src="/${c.video}"></video>`
      : `<img src="${rootPrefix}${c.img}" width="2000" height="1334" alt="" loading="lazy" decoding="async" />`
    const chip = c.chip ? `<span class="chip chip--${c.chip.tone} next-card__chip">${tx(c.chip)}</span>` : ''
    const status = c.status ? `<span class="chip chip--${c.status.tone}">${tx(c.status)}</span>` : ''
    const arrow = c.key === 'home' ? '<span aria-hidden="true">←</span> ' : ''
    const arrowR = c.key === 'home' ? '' : ' <span aria-hidden="true">→</span>'
    return (
      `<a class="next-card glow-card" href="${c.href}"><span class="next-card__media">${media}${chip}</span>` +
      `<span class="next-card__body"><span class="next-card__code">${arrow}${c.code}${arrowR}</span>` +
      `<strong class="next-card__title">${tx(c.title)}</strong><span class="next-card__sub">${tx(c.sub)}</span>${status}</span></a>`
    )
  }
  return (
    `<nav class="next-cards${stack ? ' next-cards--stack' : ''}" aria-label="More from HNNA" data-aria-de="Mehr von HNNA" data-reveal-stagger="0.08">` +
    list.map(card).join('') +
    `</nav>`
  )
}

/**
 * HTML partials + SEO. In any page:
 *   <!-- hnna:head -->    -> charset/viewport/favicons/fonts/canonical/hreflang/OpenGraph/Twitter/JSON-LD + lang bootstrap
 *   <!-- hnna:header -->  -> shared header nav
 *   <!-- hnna:footer -->  -> shared footer (partners, credits, share buttons)
 *   <!-- hnna:next -->    -> shared "where next" cards with video media (nextCards; :stack variant for the 404)
 * Inputs read from the page itself: <title>, <meta name="description">,
 * <meta name="hnna:og-image" content="og/xyz.jpg">, <meta name="hnna:og-alt" content="...">,
 * optional <meta name="hnna:og-title"> (social title, else <title>),
 * optional <meta name="hnna:title-de"> / <meta name="hnna:description-de"> (swapped in at runtime for ?lang=de),
 * <body data-page="...">. data-page="404" marks the not-found page (noindex, no canonical, root-absolute URLs).
 * Partial variables: {{root}} {{navUseCases}} {{footerUseCases}} {{footerPages}} {{useCaseCards}} {{pageCards}} {{year}} …
 * {{root}} becomes the relative path to the site root ('./' or '../../'), so the build works on any host/subpath.
 * Build also emits sitemap.xml (EN + ?lang=de alternates) and robots.txt from SITE/USE_CASES.
 */
function hnnaHtml(siteUrl: string): Plugin {
  return {
    name: 'hnna-html',
    configureServer(server) {
      // dev convenience: same generated files as the build
      server.middlewares.use((req, res, next) => {
        const path = (req.url || '').split('?')[0]
        if (path === '/sitemap.xml' || path === '/robots.txt') {
          res.setHeader('Content-Type', path.endsWith('.xml') ? 'application/xml' : 'text/plain')
          res.end(path.endsWith('.xml') ? sitemap(siteUrl) : robotsTxt(siteUrl))
          return
        }
        next()
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemap(siteUrl) })
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robotsTxt(siteUrl) })
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        const page = /<body[^>]*data-page="([^"]+)"/.exec(html)?.[1] ?? 'home'
        const notFound = page === '404'
        const rel = relative(root, dirname(ctx.filename)).split('\\').join('/')
        const depth = rel ? rel.split('/').length : 0
        // The 404 page is served for any missing path, so it needs root-absolute URLs.
        const rootPrefix = notFound ? sitePath(siteUrl) : depth ? '../'.repeat(depth) : './'
        const pagePath = rel ? rel + '/' : ''
        const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? SITE.longName
        const description = meta(html, 'description') ?? ''
        const ogTitle = meta(html, 'hnna:og-title') ?? title
        const og = meta(html, 'hnna:og-image') ?? 'og/home.jpg'
        const ogAlt = meta(html, 'hnna:og-alt') ?? title
        const titleDe = meta(html, 'hnna:title-de')
        const abs = (p: string) => absUrl(siteUrl, p)
        const url = abs(pagePath)
        // partner name + optional note ("Partner · note"; USE_CASES[].note, e.g. the UC-02 decision date)
        const partnerLine = (u: (typeof USE_CASES)[number]) =>
          u.note ? `${u.partner} · <span lang="en">${u.note.en}</span><span lang="de">${u.note.de}</span>` : u.partner
        const navUseCases = USE_CASES.map(
          (u) =>
            `<li><a class="site-nav__item" href="${rootPrefix}${useCasePath(u.slug)}" data-nav="${u.slug}">` +
            `<span class="site-nav__code">${u.code}</span><span class="site-nav__label"><span lang="en">${u.label.en}</span><span lang="de">${u.label.de}</span>` +
            `<small>${partnerLine(u)}</small></span><span class="chip chip--${u.status.tone}"><span lang="en">${u.status.en}</span><span lang="de">${u.status.de}</span></span></a></li>`,
        ).join('')
        const footerUseCases = USE_CASES.map(
          (u) =>
            `<li><a href="${rootPrefix}${useCasePath(u.slug)}">${u.code} · <span lang="en">${u.label.en}</span><span lang="de">${u.label.de}</span></a></li>`,
        ).join('')
        const footerPages = PAGES.map(
          (p) => `<li><a href="${rootPrefix}${standalonePath(p.slug)}"><span lang="en">${p.label.en}</span><span lang="de">${p.label.de}</span></a></li>`,
        ).join('')
        const pageCards = PAGES.map(
          (p) =>
            `<a class="card glow-card nf-card" href="${rootPrefix}${standalonePath(p.slug)}">` +
            `<span class="nf-card__code">${p.code} · ${p.sub}</span>` +
            `<strong class="nf-card__title"><span lang="en">${p.label.en}</span><span lang="de">${p.label.de}</span></strong>` +
            `<span class="chip chip--${p.status.tone}"><span lang="en">${p.status.en}</span><span lang="de">${p.status.de}</span></span></a>`,
        ).join('')
        const useCaseCards = USE_CASES.map(
          (u) =>
            `<a class="card glow-card nf-card" href="${rootPrefix}${useCasePath(u.slug)}">` +
            `<span class="nf-card__code">${u.code} · ${partnerLine(u)}</span>` +
            `<strong class="nf-card__title"><span lang="en">${u.label.en}</span><span lang="de">${u.label.de}</span></strong>` +
            `<span class="chip chip--${u.status.tone}"><span lang="en">${u.status.en}</span><span lang="de">${u.status.de}</span></span></a>`,
        ).join('')
        const jsonLd = {
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'Organization',
              '@id': 'https://www.emai.dev/#org',
              name: 'EmAI',
              url: SITE.links.emai,
              logo: abs('brand/emai-apple-touch-v2.png'),
              email: SITE.contactMail,
            },
            {
              '@type': 'WebPage',
              '@id': url + '#page',
              url,
              name: unesc(title),
              description: unesc(description),
              inLanguage: ['en', 'de'],
              image: abs(og),
              isPartOf: { '@type': 'WebSite', name: `${SITE.name} · ${SITE.longName}`, url: abs('') },
              publisher: { '@id': 'https://www.emai.dev/#org' },
              about: {
                '@type': 'Project',
                name: `${SITE.name} · ${SITE.longName}`,
                url: SITE.links.esfProject,
                sponsor: { '@type': 'Organization', name: 'East Side Fab e.V.', url: SITE.links.esf },
                contributor: [
                  { '@type': 'Organization', name: 'ZeMA gGmbH', url: SITE.links.zema },
                  { '@id': 'https://www.emai.dev/#org' },
                ],
              },
            },
          ],
        }
        const vars: Record<string, string> = {
          root: rootPrefix,
          url,
          urlDe: url + '?lang=de',
          siteUrl,
          title,
          ogTitle,
          description,
          image: abs(og),
          imageAlt: esc(ogAlt),
          titleDe: scriptJson(titleDe ? unesc(titleDe) : ''),
          jsonLd: scriptJson(jsonLd),
          navUseCases,
          footerUseCases,
          footerPages,
          useCaseCards,
          pageCards,
          year: String(new Date().getFullYear()),
        }
        const fill = (s: string) => s.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '')
        let head = fill(partial('head'))
        if (notFound)
          head = head
            .split('\n')
            .filter((l) => !/rel="canonical"|hreflang=|models\/|property="og:url"|application\/ld\+json|<!-- Robot model/.test(l))
            .join('\n')
            .replace(/<meta name="viewport"/, '<meta name="robots" content="noindex" />\n<meta name="viewport"')
        // The 404 page body may use {{root}} / {{useCaseCards}} too.
        let out = (notFound ? fill(html) : html)
          .replace('<!-- hnna:head -->', head)
          .replace('<!-- hnna:header -->', fill(partial('header')))
          .replace('<!-- hnna:footer -->', fill(partial('footer')))
          .replace(/<!-- hnna:next(:stack)? -->/g, (_m, stack?: string) => nextCards(page, rootPrefix, !!stack))
        // Mark the active nav entry. Home: no static mark on "Project" (it is an in-page anchor); chrome.ts highlights
        // the home section in view instead. A use-case page also marks the "Use cases" toggle, so the visible top
        // level of the nav shows where the audience is.
        if (page !== 'home') out = out.replace(new RegExp(`data-nav="${page}"`, 'g'), `data-nav="${page}" aria-current="page"`)
        if (USE_CASES.some((u) => u.slug === page))
          out = out.replace('class="site-nav__link site-nav__toggle"', 'class="site-nav__link site-nav__toggle is-current"')
        return out
      },
    },
  }
}

/**
 * Build only: drop HTML comments (section dividers, notes for page agents, approval reminders), so view-source
 * of the published pages shows none of them. They stay in the source. Kept: conditional comments (<!--[if …]>)
 * and comments written as <!--! … --> (for a licence banner that must ship). The contents of <script>, <style>,
 * <textarea> and <title> are not touched. A comment on a line of its own is removed with its line.
 * HNNA_KEEP_COMMENTS=1 npm run build keeps them (debugging).
 */
function stripHtmlComments(): Plugin {
  const re = /(<(script|style|textarea|title)\b[^>]*>[\s\S]*?<\/\2\s*>)|(^[ \t]*)?<!--(?!\[if|!)[\s\S]*?-->([ \t]*\r?\n)?/gim
  return {
    name: 'hnna-strip-html-comments',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        if (process.env.HNNA_KEEP_COMMENTS) return html
        return html.replace(re, (_m, raw?: string, _tag?: string, lead?: string, trail?: string) =>
          raw ?? (lead !== undefined && trail !== undefined ? '' : (lead ?? '') + (trail ?? '')),
        )
      },
    },
  }
}

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, root, 'VITE_')
  const siteUrl = env.VITE_SITE_URL || SITE.defaultUrl
  if (command === 'build' && !env.VITE_SITE_URL) {
    const bar = '!'.repeat(78)
    console.warn(
      `\n\x1b[1;33m${bar}\n` +
        `  HNNA: VITE_SITE_URL is not set. Canonical, og:image, hreflang and sitemap URLs\n` +
        `  fall back to ${SITE.defaultUrl}. Social previews break if the site is deployed\n` +
        `  anywhere else. Set it for release builds, e.g.\n` +
        `    VITE_SITE_URL=https://your.host/path npm run build\n` +
        `${bar}\x1b[0m\n`,
    )
  }
  const basePath = sitePath(siteUrl)
  return {
    base: './',
    // Unknown paths return 404 in dev/preview instead of silently serving the home page.
    appType: 'mpa',
    plugins: [hnnaHtml(siteUrl), stripHtmlComments()],
    server: { port: 5180 },
    experimental: {
      // 404.html is served for arbitrary missing paths: give it root-absolute asset URLs.
      renderBuiltUrl(filename, { hostId, hostType }) {
        if (hostType === 'html' && hostId === '404.html') return basePath + filename
        return { relative: true }
      },
    },
    build: {
      target: 'es2022',
      assetsInlineLimit: 0,
      // three.js core + addons stays one isolated ~960 kB chunk (285 kB gzip).
      chunkSizeWarningLimit: 1000,
      rolldownOptions: {
        input: pageInputs(),
        output: {
          // Keep three.js out of the shared bootstrap chunk: shared -> no three dependency.
          codeSplitting: {
            includeDependenciesRecursively: false,
            groups: [
              { name: 'three', test: /node_modules[\\/]three[\\/]/, priority: 40 },
              { name: 'motion', test: /node_modules[\\/](gsap|lenis)[\\/]/, priority: 30 },
              { name: 'robot', test: /src[\\/]shared[\\/]three[\\/]/, priority: 20 },
              { name: 'shared', test: /src[\\/]shared[\\/]/, priority: 10 },
            ],
          },
        },
      },
    },
  }
})
