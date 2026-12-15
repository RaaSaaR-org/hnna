# HNNA Demonstrator Site: Architecture

This is a Vite multi-page app (vanilla TypeScript, three 0.186.1, GSAP 3.15 with ScrollTrigger, Lenis 1.3, Vite 8.3.1). It uses relative `base: './'`, so the build runs on any static host or subpath.

```
npm install
npm run dev        # http://localhost:5180  (all pages + dev/robot-lab.html)
npm run build      # tsc --noEmit && vite build -> dist/
npm run preview    # serve dist/ on :4173
npm run og         # re-render OpenGraph images from scripts/og.config.json (Playwright)
npm run prepare:media   # re-copy/compress media into public/media (ffmpeg)
npm run prepare:uc01    # re-export ZeMA sheet-metal episode 236 -> public/data (uv + pyarrow)
node scripts/prepare-robot-hd.mjs   # rebuild public/models/g1-dex3-hd.glb from URDF/STL, then meshopt-pack it
node scripts/prepare-robot-hd.mjs --pack <raw.glb> [out.glb]   # pack a raw (unpacked) GLB only; the standard g1-dex3.glb can only be repacked from its raw original, a packed file is refused
node scripts/measure-grips.mjs [uc01|uc02|home|pinch|all] [--mobile]   # grip/contact measurements (needs npm run dev)
node scripts/build-touchtest-cache.mjs   # re-precompute the UC-02 Touch Test IK cache (needs npm run dev)
```

Copy `.env.example` to `.env` and set `VITE_SITE_URL` to the deployed origin. Canonical URLs and og:image tags use absolute URLs, and social previews do not work without them. The default is `https://hnna.emai.dev` (not live as of 09.12.2026). Share buttons fall back to the open address when the page is served from another origin (section 3, Share).

QA scripts (nav wrap, presenter mode, big-screen scale, full audit) live in `../qa/`, see `../qa/README.md`.

---

## 1. File layout and ownership

```
site/
├── index.html                                  PAGE  landing page (owner: landing agent)
├── use-cases/<slug>/index.html                 PAGE  one per use case (owner: that use-case agent)
├── virtual-tour/index.html                     PAGE  "Visit the robot online", standalone page from PAGES (owner: tour agent)
├── 404.html                                    SHARED branded not-found page (cards for USE_CASES + PAGES)
├── src/pages/home/{main.ts,page.css,…}         PAGE  landing JS/CSS (owner: landing agent)
├── src/pages/<slug>/{main.ts,page.css,…}       PAGE  use-case / tour JS/CSS (owner: that agent)
├── src/shared/                                 SHARED (owner: scaffold/orchestrator, read-only for page agents)
│   ├── index.ts        initSite() + re-exports (i18n, motion, share, presenter, asset, site registry)
│   ├── site.ts         registry: SITE links, USE_CASES (nav/footer/404), PAGES (standalone pages), HOME_SECTIONS
│   ├── present.ts      presenter mode (key P / ?present): stops, clicker keys, indicator (section 3)
│   ├── asset.ts        asset(path) resolves public/ files from any page depth; prefersReducedMotion(), isMobile()
│   ├── i18n.ts         EN/DE: getLang/setLang/onLangChange/t({en,de})
│   ├── motion.ts       Lenis + ScrollTrigger; data-reveal/split/count/parallax; onScrollProgress; scrubTimeline
│   ├── chrome.ts       header behaviour (burger, dropdown, hide-on-scroll, progress bar, lang switch)
│   ├── share.ts        LinkedIn / X / copy link / native share; auto-mounts on [data-share]
│   ├── media.ts        <video data-autoplay> plays only on screen, never under reduced motion; data-src resolved via asset()
│   ├── styles/         tokens.css · base.css · components.css · layout.css · motion.css · present.css (index.css imports all)
│   └── three/          the 3D module (section 4)
├── src/partials/{head,header,footer}.html      SHARED HTML partials, injected by the vite plugin
├── vite.config.ts                              SHARED (auto-discovers use-cases/*/index.html, adds PAGES + 404 as inputs; strips HTML comments from the build)
├── public/                                     SHARED assets (add page-specific media under public/media/<slug>/)
│   ├── models/g1-dex3.glb (1.05 MB, 91k tris) · g1-dex3-hd.glb (1.8 MB, 176k tris), meshopt-compressed, normals baked · g1-rig.json
│   ├── data/episode-000000.{json,mp4,jpg}       NVIDIA AppleToPlate ep 0 (CC BY 4.0), 30 Hz, 19.6 s
│   ├── data/uc01-episode-000236.{json,mp4,jpg}  REAL ZeMA sheet-metal teleop ep 236, 15 Hz, 43.6 s  ⚠ partner approval
│   ├── data/joint-layout.json
│   ├── media/img/*  media/video/*  media/uc01/*  (see section 6)
│   ├── og/{home,thyssenkrupp-sheet-metal,villeroy-boch-ceramics}.jpg   1200×630
│   ├── brand/  emai-icon-v2.svg, emai-icon-32-v2.png, emai-apple-touch-v2.png, esf-mitglied-weiss.svg (unused brand/media files were moved to ../site-unused-media/ on 09.12.2026)
│   ├── fonts/  Space Grotesk 400/500/700, Geist 400/500/600, Geist Mono 400/500 (woff2)
│   ├── licenses/ unitree-g1.txt (BSD-3, must ship), dataset-CC-BY-4.0.txt, fonts.txt (plain text, so they open in the browser)
│   └── _headers  cache/content-type headers for Cloudflare Pages / Netlify (see README.md, Deploying)
├── dev/robot-lab.html + robot-lab.ts           DEV TOOL (not built): pose sliders, looks, shots, copy pose JSON
└── scripts/                                    media/episode/robot/OG generators
```

**Ownership rules for page agents:**
1. Edit only your page HTML and the files in `src/pages/<your-slug>/`. You may add more files there (`scene.ts`, `hud.ts`, `data.ts`, …).
2. Put new media in `public/media/<your-slug>/`. Keep each video under about 2 MB (H.264, `-crf 28`, no audio, `+faststart`).
3. Do **not** edit `src/shared/**`, `src/partials/**`, `vite.config.ts`, `package.json` or other pages. If you need a shared change, ask the orchestrator. Until then, wrap or extend the shared API locally in your page folder (for example a subclass, a custom material or your own FX).
4. Scope all page CSS under `body[data-page='<slug>']`, or under classes prefixed with your slug, so nothing leaks into shared styles.
5. Your OG image is `public/og/<slug>.jpg`. To restyle it, edit your entry in `scripts/og.config.json` and run `npm run og`. That is the only shared file you may touch, and only your own entry.

---

## 2. Page skeleton (contract)

```html
<!doctype html>
<html lang="en">
  <head>
    <title>UC-01 Sheet-metal pick &amp; place · HNNA</title>              <!-- -> og:title / twitter:title -->
    <meta name="description" content="…" />                              <!-- -> og:description -->
    <meta name="hnna:og-image" content="og/thyssenkrupp-sheet-metal.jpg" /> <!-- public path -->
    <meta name="hnna:og-alt" content="…" />
    <!-- hnna:head -->            <!-- charset, viewport, favicons, font preload, robot model prefetch, canonical, OG/Twitter, lang bootstrap -->
  </head>
  <body data-page="thyssenkrupp-sheet-metal">   <!-- marks the active nav item -->
    <!-- hnna:header -->
    <main id="main"> … your sections … </main>
    <!-- hnna:footer -->         <!-- partners (ESF, ZeMA, EmAI), credits, share buttons -->
    <script type="module" src="/src/pages/thyssenkrupp-sheet-metal/main.ts"></script>
  </body>
</html>
```

- **Public files in HTML:** write them as absolute paths, for example `src="/media/img/x.jpg"` or `poster="/data/…"`. Vite rewrites these to correct relative paths for each page depth at build time. Vite does not rewrite `data-*` attributes: `<video data-autoplay data-src="/media/…">` is resolved by `media.ts` through `asset()`, so it works under a sub-path too.
- **HTML comments** stay in the source but are removed from the built pages (`stripHtmlComments` in `vite.config.ts`), so notes such as approval reminders never reach view-source. Use `<!--! … -->` for a comment that must ship.
- **Robot model download:** the head partial starts `fetch()` for the GLB (HD on desktop, standard on phones, same test as `isMobile()`) and `g1-rig.json` before any module runs; `robot.ts` takes those responses over (`takePrefetch`). Do not add `<link rel="preload" as="fetch">` for them: WebKit never reuses such a preload for `fetch()` and downloads the model twice.
- **Public files in JS:** always use `asset('media/img/x.jpg')`. This reads `<meta name="site-root">`, which the head partial injects, so it works on nested pages and subpaths. Never use `import.meta.env.BASE_URL` (it is `./`).
- **Landing anchors used by the nav:** the landing page must keep sections with ids `project`, `results`, `learnings`, `future` and `partners` (`HOME_SECTIONS` in `site.ts`). `use-cases` is also used.
- **Standalone pages** (not under `/use-cases/`): add `{ slug, label, code, sub, status }` to `PAGES` in `site.ts` and create `<slug>/index.html` with the same skeleton. The build input, sitemap entry, footer "Explore" link and 404 card follow automatically; the header nav entry is written by hand in `src/partials/header.html` (it is part of the nav-width budget, see section 3, Header). `virtual-tour` is the first one.
- **Footer partner cards:** if the page has its own partners section (an element with an id starting `partners` inside `main` that shows the ESF badge `esf-mitglied*.svg`), the footer hides its duplicate ESF / ZeMA / EmAI cards and keeps the application-partners line.
- **Presenter stops:** every `main > section` is a presenter-mode stop. Opt in finer stops with `data-present-stop` (any element), `data-present-offset="0.5"` (land half a viewport lower) or `data-present-stops="0,0.5,1"` (several stops along a tall or pinned element); exclude with `data-present-skip`; hide chrome in presenter mode with `data-present-hide`; mark a widget that owns the arrow keys with `data-present-keys="off"`. `data-present-only` shows an element only in presenter mode (e.g. a closing frame; it is not rendered, and so is no stop, on the public page).
- **Next cards:** `<!-- hnna:next -->` (three cards in a row, wrapped in `<div class="next-wrap">`) or `<!-- hnna:next:stack -->` (stacked, the 404) inserts the shared where-next cards (project, UC-01, UC-02, robot visit, minus the current page) with the home loops as media and their honesty chips, plus the registry status chip and note (`vite.config.ts` `nextCards`, `USE_CASES[].status/note` in `site.ts`).

### Page entry (`src/pages/<slug>/main.ts`)
```ts
import { initSite, t, onScrollProgress, gsap, ScrollTrigger } from '../../shared'
import { createRobotScene, POSES, dex3Grip, PoseTimeline, SHOTS } from '../../shared/three'
import './page.css'

initSite()   // shared CSS, header, share buttons, autoplay videos, Lenis + reveals. Call exactly once.
```

---

## 3. Design system (CSS)

**Big-screen scale (rem rule).** The root font size is a token, `--root-fs`: 16 px (100 %) up to 1440×900 and on every phone and laptop, then it grows with the viewport to 24 px at 2560×1440 (19.2 px at 1920×1080), capped by the viewport height (`1.7778vh`, 16 px at 900 px) so wide-but-short screens keep pinned and `100svh` sections intact. Everything sized in **rem** scales with it: type, spacing, `--container` (77.5rem = 1240 px at 16 px, 1488 px at 1920, 1860 px at 2560), the header (`max-width: 90rem`), cards and HUD panels. **Use rem for anything that should grow on a projector; px stays px** (fine for hairlines, borders, canvas sizes; avoid it for text boxes such as fixed-width HUD panels, whose labels then wrap at 2560). `--header-h` is `calc(44px + 1.5rem)` (68 px at 16 px, 80 px at 24 px) and registered with `@property` as a `<length>`, so `getComputedStyle(…).getPropertyValue('--header-h')` returns px for JS. Media queries stay in px and are unaffected. Check with `node ../qa/checks.mjs <base> scale`.

**No colour gradients** (December 2026 decision). Use solid brand colours (orange `#FF6700`, teal `#2DD4BF`) or solid neutrals. Allowed: neutral dark scrims (base colour → transparent, for legibility over images/3D, e.g. `.hero__bg::after`) and pure alpha fade masks (e.g. `.marquee`). For compatibility, `--grad-brand`, `--grad-border` and `--grad-hairline` still exist but paint one solid orange (they are one-colour `linear-gradient()`s, so `background`, `background-image`, masks and `background-clip: text` keep working); `.text-gradient` is solid orange text; `--dot-grid` / `.bg-dots` and `.bg-scanlines` are neutral; `.orb` renders nothing; `.stage3d` and the footer have solid backgrounds; `.scan-sweep` is a thin solid line. The OG renderer (`scripts/render-og.mjs`) follows the same rule.

The tokens in `styles/tokens.css` match the **live emai.dev blue-black palette**: `--base #090C0F`, `--surface #10161B`, `--surface-elevated #192128`, borders `#354149`/`#263038`, text `#F1F3F3`/`#A9B3BB`/`#89959E`, orange `#FF6700` (`--orange-400` for hover, `--orange-600` for pressed), teal `#2DD4BF`. Fonts: `--font-display` (Space Grotesk), `--font-body` (Geist), `--font-mono` (Geist Mono).

| Need | Use |
|---|---|
| Layout | `.container`, `.section` (`--tight`, `--surface`), `.section__head(--center)`, `.grid.grid--2/3/4`, `.split(--wide-left)`, `.scrolly` > `.scrolly__visual` (sticky) + `.scrolly__steps`, `.timeline > .timeline__item`, `.marquee > .marquee__track` |
| Hero | `.hero` (100svh, isolated) > `.hero__bg` (3D canvas / image layer with gradient overlay) + `.container.hero__content`, `.hero__meta`, `.scroll-cue` |
| Type | `.display` (hero headline), `h1–h3`, `.lead`, `.eyebrow` (mono, orange, uppercase, prefixed `// `), `.readout`, `.hl` (orange highlight), `.text-gradient`, `.text-orange/.text-teal/.text-muted/.text-secondary`, `.mono`, `.small` |
| Buttons | `.btn.btn--primary / --secondary / --outline / --ghost`, `.btn--sm`, `.btn__label-mono`, `.btn-row`. Primary = emai.dev `.button-primary`: **dark text `--on-orange` (#101214) on `#ff7a24`**, semibold, light top edge (7.2:1, AA; white on #FF6700 was 2.9:1). Use `color: var(--on-orange)` for any text on an orange fill. |
| Cards | `.card`, `.card--elevated`, `.glow-card` (solid 1px orange border plus lift on hover), `.brackets` + `<span class="brackets__tl"></span>` (orange corner brackets, the brand signature) |
| Stats | `.stat > .stat__value (+ <small>unit</small>) + .stat__label` |
| Honesty chips | `.chip.chip--measured` (teal), `.chip--concept` / `--illustrative` (amber), `.chip--blocked` (red), `.chip--orange` (open next step, e.g. the UC-02 status). **HNNA thesis: every illustrative visual gets a "concept/illustrative" chip and every real value gets "measured".** |
| Media | `.media-frame` (+ `figcaption`), `.media-frame--phone` (9:16 explainer films), `.caption` |
| 3D overlays | `.stage3d` (container), `.stage3d__hud` (pointer-events passthrough layer), `.hud-panel`, `.hud-line`, `.loader` (auto) |
| Decoration | `.bg-dots` (neutral), `.bg-scanlines` (neutral), `.hairline` (solid orange), `.glass`, `.scan-sweep` (thin line), `.anim-breath`, `.anim-pulse`. `.orb` is retired (renders nothing). |
| Share | `<div data-share></div>` (auto-filled; `data-share-text="…"` sets the X text; `data-share-compact` shows icons only), `.share--float` for a fixed corner bar (hidden in presenter mode). The footer hides its share column when `main` has its own `[data-share]`. `shareUrl()` returns the canonical URL when the page is served from the canonical origin, otherwise the open address without query or hash (localhost, preview hosts, a not-yet-live domain), plus `?lang=de` in German. Canonical/og tags are never changed at runtime. |

**Motion attributes** (handled by `motion.ts`; all become static under reduced motion):
`data-reveal="up|fade|blur|left|right|scale"` (+ `data-reveal-delay`), `data-reveal-stagger="0.08"` (applies to children), `data-split` (per-character blur reveal for headlines), `data-count-to="87" data-count-suffix="%" data-count-decimals="0" data-count-prefix data-count-from data-count-duration` (1 s by default, starts as soon as the number enters the bottom 10 % of the viewport, clamped so numbers near the page end still fire), `data-parallax="0.15"`.

**JS helpers:**
- `onScrollProgress(el, (p) => …, { start, end, pin, scrub })` returns a ScrollTrigger and drives 3D from scroll.
- `scrubTimeline(el, { pin: true, end: '+=200%' })` returns a scrubbed GSAP timeline.
- `scrollToTarget(el)`, plus `gsap`, `ScrollTrigger` and `lenis`, are re-exported.

**Header.** Seven nav items (Project, Use cases ▾, Visit the robot, Results, Learnings, What's next, Partners) need about 1140 px (EN) / 1155 px (DE) with the "Talk to us" CTA and about 1060 px without it. So the CTA shows from 1280 px, the links are a little tighter from 1101 to 1279 px, and the burger menu takes over at 1100 px and below. Labels never wrap (`white-space: nowrap`). Adding a nav item means re-checking these breakpoints: `node ../qa/checks.mjs <base> nav` (900–1300 px in 10 px steps, EN and DE, plus presenter widths). When the header slides away on scroll, its 2 px progress line stays at the top edge. While it floats over a hero (not yet `.is-scrolled`), a neutral base-colour → transparent scrim (`.site-header::before`) keeps the nav legible over bright 3D content. Use-case pages mark the Use cases toggle (`.is-current`); home highlights the nav entry of the section in view (`.is-active`, `chrome.ts`).

**Presenter mode** (`present.ts`, `styles/present.css`). Toggle with **P** (no modifier, not in form fields) or `?present` (`?present=0` turns it off); the state lives in `sessionStorage` (`hnna-present`), so it survives navigation within the tab, and the head partial sets `html.is-presenting` before first paint (no layout jump). Effects, all scoped to `html.is-presenting`: root font `max(--root-fs, min(--root-fs × 1.15, 2.05vh))` (18.4 px at 1440×900, 22.1 px at 1920×1080, 27.6 px at 2560×1440; unchanged below 1280 px wide), tighter `--section-y`, header shown only within 80 px of the top, scroll cue / `.share--float` / `[data-present-hide]` hidden, CTA hidden below 1440 px, cursor hidden after 2.5 s idle, a segmented progress rail along the top edge (`.present-rail`, one hard-stop segment per stop; done = dark orange, current = orange and filling during the jump, rest neutral; replaces the header progress line), and the status pill (`.present-indicator`, "Presenter mode · 3/9 · P to exit") for 3 s after switching on via P or `?present` (then invisible, still `role=status`). Key **L** switches DE/EN mid-talk and keeps the current stop. Keys: **PageDown / Space / →** next stop, **PageUp / Shift+Space / ←** previous stop, smooth via Lenis (`lenis.scrollTo`, 1.1 s ease-in-out; instant under reduced motion). Stops: `main > section` (pinned sections are measured on their `.pin-spacer`), `[data-present-stop]`, `[data-present-stops]` fractions, minus `[data-present-skip]`, plus the page top (if the first stop is lower) and the end of `<main>` (its bottom at the bottom of the screen; dropped when the previous stop is less than 15 % of a viewport above it). The footer is never a stop. A stop is measured at its settled position: a pending reveal offset (`translateY` of `data-reveal` / stagger children) is subtracted. Count-ups run 1.8× faster in presenter mode. Toggling keeps the audience on the same stop and calls `ScrollTrigger.refresh()`.
Key safety: the presenter listener runs **after every other keydown listener** (a capture listener on `window` queues a one-off bubble listener on `window`), so `e.defaultPrevented` reflects what page code did. It ignores keys with Alt/Ctrl/Meta, keys in inputs/selects/textareas/contenteditable and ARIA widgets (slider, tab, tablist, listbox, menu, radio, grid, dialog …), arrows and Space on focused videos, canvases and custom focusable widgets (`tabindex ≥ 0` reels, film strips), Space on focused links/buttons, everything while `html.is-immersive` or fullscreen is on (UC-02 theatre, virtual-tour fullscreen), and arrows while the pointer rests on a keyboard-driven canvas (`canvas[tabindex]`, the virtual tour) or inside `[data-present-keys="off"]`, also when an overlay (hotspot, label, HUD) sits between the pointer and the canvas (it tests the whole element stack under the pointer). JS: `isPresenting()`, `setPresenting(on)`, `presentStops()` from `src/shared`, and `window.__hnnaPresent` for QA. Regression: `node ../qa/checks.mjs <base> present` and `… conflicts`.
**In-place presenter beats.** Some page widgets consume a presenter key to change the picture without scrolling (`preventDefault`, so present.ts skips that key); each such key increments `window.__hnnaPresentBeats`, so the QA walkers (`qa/final.mjs present`, `qa/checks.mjs present`) can tell a beat from "end of page". Home hero x-ray (`src/pages/home/hero.ts`): at the hero (scrollY < 20 % vh, no orbit, not immersive) the first forward key (PageDown / → / Space) switches the AI x-ray on instead of scrolling, and PageUp / ← / Shift+Space at the hero switches it off; focus-guarded like other widgets. UC-01 lab (`lab.ts`): in cinema / theatre view the first PageDown / PageUp / arrow leaves the view. UC-02 steppers (`road.ts`, `verdict.ts`): PageDown lights the next step until the last one, then moves on. Home UC cards (`ucart.ts`) pause on their punchline frame after one loop while presenting, and release on leaving view or on `hnna:presentchange`.

**Shared behaviour notes (December 2026):**
- `three/post.ts`: bloom is switched off on every page (no-glow rule); the bloom options are kept only for API compatibility.
- `partials/head.html`: cross-page view transitions (`@view-transition`, type `hnna-page`; header and presenter rail stay in place; off under reduced motion; page elements' own `view-transition-name` is set to none during page changes).
- `i18n.ts`: `overflow-anchor` is off for 1.5 s after a language change (pinned sections otherwise jump).
- `styles/components.css`: `.next-wrap` wraps `<!-- hnna:next -->`; `.present-close` + `[data-present-only]` make the presenter closing slide (home `#questions`: "Questions?", partners, the open UC-02 item).
- `site.ts`: `UseCaseEntry.note` is a short status note shown next to the partner (nav, next cards, 404).

**i18n:** EN is the default and DE is optional. Write inline pairs: `<span lang="en">…</span><span lang="de">…</span>`. The inactive language is hidden by CSS. The setting persists in localStorage, and `?lang=de` forces it. In JS, use `t({ en, de })`, and `onLangChange(fn)` to redraw canvas text.

**Brand voice:** say "cognitive robot in humanoid form" or "full-body robot", never "humanoid robot" as a noun. Avoid "game-changer", "revolutionary", "AI-powered" and "replaces workers". Use numbers and name the model and the task. The tagline is "Measurement, not marketing." The wordmark is always "Em" in the text colour plus "AI" in orange.

---

## 4. 3D module: `src/shared/three` (real Unitree G1 + Dex3)

```ts
const s = await createRobotScene(containerOrCanvas, {
  look: 'silver' | 'hologram' | 'xray',       // default 'silver'
  pose: 'stand' | 'ready' | … | Pose,          // default 'stand'
  stage: 'plinth' | 'lab' | 'void' | 'none' | { kind, background, fog, dust, rim, exposure },
  shot: SHOTS.hero,                            // or { position:[x,y,z], target:[x,y,z], fov }
  controls: false,       // orbit drag (zoom off so page scroll keeps working)
  autoOrbit: 0,          // rad/s idle orbit
  parallax: 0.06,        // pointer parallax (m)
  post: { bloom: { strength, radius, threshold }, grain, aberration, vignette } | false,
  quality: 'auto' | 'hd' | 'standard',   // auto = HD GLB on desktop
  robotPosition: [x, yOffset, z], robotRotationY: 0,
  maxPixelRatio: 1.75,   // 1.5 on mobile
  transparent: false,    // alpha canvas over page background
  poster: 'media/img/hero-g1-apple-zema.jpg',  // shown if WebGL2 is missing or the model fails
  loader: true, pauseOffscreen: true, adaptiveQuality: true, onProgress: (p) => {}, label: '…',
})
```
The container gets the `.stage3d` class. Give it a size (for example `position:absolute; inset:0` inside `.hero__bg`, or a fixed height). The promise **rejects** when it falls back to the poster, so always use `.catch()`.

**Returned `RobotScene`:**
- `renderer`, `scene`, `camera`, `robot`, `rig`, `stage`, `post`, `container`, `canvas`.
- `onTick((dt, time) => …)` returns `off()`.
- `requestRender()`, `start()`, `stop()`, `resize()`, `dispose()`.
- `reducedMotion`, `running`, `time`.

**Performance guards built in:**
- Pixel-ratio cap.
- Rendering pauses when the canvas is off screen (IntersectionObserver) or the tab is hidden.
- Adaptive quality: slow frames lower the pixel ratio.
- Bloom is off everywhere (no-glow rule, `post.ts`), and mobile gets the standard GLB.
- WebGL2 detection with a poster fallback, and handling for a lost context.

Under **prefers-reduced-motion**, the loop does not auto-run. Pose the robot, then call `s.requestRender()`. Call `s.start()` only on an explicit user action such as a Play button.

**`G1` (`s.robot`):**
- Position the robot with `root`, a Group that is Y-up, in metres, facing +Z, with feet on y=0.
- `setJoint(name, rad)` clamps to URDF limits. `getJoint(name)` reads a value.
- `setPose(partialPose)` sets joints and updates matrices. `getPose(names?)` reads them.
- `grip('left' | 'right' | 'both', 0..1, thumb?)` closes the Dex3 hands. 1 equals the measured ZeMA power grasp.
- `link('right_hand_palm_link' | 'left_hand_palm_link' | 'd435_link' | 'mid360_link' | 'head_link' | …)`, `palm(side)`, `worldPosition(link)`.
- `setLook(look)`. `setScan(0..1, 'up' | 'down')` is a real-to-digital-twin scan with a glowing seam, ideal on scroll. `setHologramColor(c, hi)`.
- `jointNames` (43), `limits(name)`, `bounds()`, `ground()`, `uniforms`, `shells` / `holos` / `edges` meshes, `dispose()`.

**Poses (`poses.ts`):**
- `POSES.stand`, `ready` and `wave` are illustrative.
- `appleStart`, `appleReach`, `appleGrasp`, `appleCarry` and `appleRelease` are **measured** (NVIDIA ep 0, left hand).
- `sheetReach` and `sheetLift` are **measured** (ZeMA ep 236, right hand, upper body only).
- Helpers: `dex3Grip(side, g, thumb?, { pinch, thumbRotate })`, `mirrorPose(pose)` (left↔right with correct sign flips), `pickSide`, `mergePoses`, `armJoints(side)`, `handJoints(side)`, `legJoints(side)`.
  - `dex3Grip(side, 1)` is the measured ZeMA power grasp. `{ pinch: true }` is a tip pinch: the thumb pad closes onto the index pad (gap about 1 mm at `g = thumb = 1`, 41 mm at 0.75, 82 mm at 0.5, on both hands), with the middle finger half curled. Use it for thin parts and stickers, and put the held object halfway between the two pads. `thumbRotate` overrides the thumb rotation (default −0.2 for pinch, 0.25 for the power grasp).
  - A held object should touch the finger surfaces, not sit inside them. Check this with `node scripts/measure-grips.mjs`.
- Joint conventions, verified visually:
  - Elbow 0 means the forearm points forward horizontally, +1.5 means the arm hangs straight down, and negative values raise the forearm.
  - Negative shoulder_pitch moves the arm forward or up.
  - shoulder_roll is + on the left and − on the right to move the arm sideways.
  - Left fingers close negative and right fingers close positive. `dex3Grip` and `mirrorPose` handle this.
  - **Always address joints by name.** Dataset column order differs from URDF order.

**Keyframes (`timeline.ts`):**
```ts
const tl = new PoseTimeline(s.robot, [
  { t: 0,   pose: POSES.ready },
  { t: 1.4, pose: mirrorPose(POSES.appleReach), label: 'reach' },
  { t: 2.0, pose: dex3Grip('right', 1), label: 'grasp' },   // partial keys inherit the previous pose
  { t: 3.2, pose: POSES.sheetLift, ease: 'outExpo', label: 'lift' },
], { loop: true })
s.onTick((dt) => tl.tick(dt))                  // autoplay
// or: onScrollProgress(section, (p) => { tl.progress(p); s.requestRender() })
tl.onLabel = (l) => hud.textContent = l
```
Also available: `blendPoses(a, b, t, ease)`, `animatePose(s, robot, target, seconds)` (returns a Promise), `ease.*`.

**Real recordings (`episode.ts`):**
```ts
const ep = await loadEpisode(EPISODES.sheetMetal.json)       // or EPISODES.apple
const player = new EpisodePlayer(s.robot, ep, { video: headCamVideoEl, loop: true })  // video clock is master
s.onTick((dt) => player.tick(dt)); player.play(); player.seek(12.5); player.onTime = (t) => …
jointAt(ep, 'right_hand_index_0_joint', t)   handClosure(ep, 'right', t)   applyEpisode(robot, ep, t, { only })
```

**Camera (`s.rig`, `camera.ts`):**
- Shots: `SHOTS.hero`, `front`, `side`, `threeQuarterLow`, `overShoulder`, `topDown`, `handsLeft`, `handsRight`, `head`, `wide`.
- `rig.flyTo(shot, 1.6)` returns a Promise. `rig.set(shot)`. `rig.along([shotA, shotB, shotC], p)` gives a scroll-scrubbed camera path. `rig.current()`.
- `rig.enableControls({ enableZoom })`, `rig.autoOrbit`, `rig.parallax`.
- The robot faces +Z, so its left hand is at +X.

**FX (`fx.ts`, add `.object` to `s.scene`):**
- `createTrail(robot, 'right_hand_palm_link')` returns `.update()` for a motion trail.
- `createLidarPulse(robot)` returns `.update(dt)` for Mid-360 rings.
- `createCameraFrustum(robot)` attaches to the head camera itself and shows "all the model sees".
- `createLabel(text)` returns `.setText()` for a world-space HUD tag.
- `createGhostPath(from, to, { ok })` returns `.reveal(p)` for a VLA action-chunk ghost.

**Stage and post:**
- `s.stage.key`, `fill`, `rim` (blue head rim), `warm`, `hemi` and `group` are tweakable.
- `s.post.bloom.strength` and `s.post.finish.uniforms.uFade` (fade to black) are adjustable.
- The stage options also include `line()`, `ring()` and `radialTexture()`.

**Materials:**
- `createShellMaterial`, `createHologramMaterial`, `createEdgeMaterial` and `glowMaterial` (emissive props that bloom). Use them for your own props so they match the robot.

**Building scene props:** build procedural geometry in your page folder (sheet panels, a KLT crate, a washbasin and so on, as described in the research briefs' 3D demo scripts). Add it to `s.scene`. Robot units are metres; a table top is about 0.78 m. The robot is a fixed-root replay with no physics or IK. Attach objects to `robot.palm(side)` while gripped, and label the object poses "reconstructed".

**Dev tool:** open `http://localhost:5180/dev/robot-lab.html` to pose any joint with sliders, switch look, shot and scan, and copy the pose or shot JSON for keyframes. URL parameters: `?pose=ready&look=hologram&shot=front&post=0&grip=1&scan=.5&j=r.elbow:0.3,l.shoulder_roll:0.4`. `window.hnna` exposes the scene.

---

## 5. Honesty and approval flags (shared constraints)

- All success rates (87 %, 62 %, 34/39 and so on) come from **simulation**. First autonomous trials on the real G1 are running; **no real-robot success rate is published yet.** Never imply a real-robot rate; publish one only with task, model, number of trials and date.
- `data/uc01-episode-000236.*` and `media/uc01/*` are **real ZeMA and thyssenkrupp footage. Partner approval is required before public release.** Keep a visible "pending approval" note in the UC-01 page source and tell the orchestrator.
- `data/episode-000000.*` is NVIDIA's public recording (CC BY 4.0), not ZeMA's. Credit it wherever it is shown.
- There are no ZeMA, thyssenkrupp or V&B logos in the repo, so use text names only. The ESF member badge is in `brand/`.
- The technical final report is an advance draft (25.09.2026; benchmark data as of 09.09.2026). The ESF project report is a draft of 07.12.2026. Later numbers (33/39 on 19.10., 26/50 in November) carry their own date. The project period is "June – December 2026".
- GR00T is released under the NVIDIA Open Model License. Call it "open weights", not "open source".

## 6. Media inventory (`public/media`)

`img/`: `hero-g1-apple-zema.jpg` (2000w, best hero), `team-esf.jpg` (credit East Side Fab), `vr-teleoperation-zema.jpg`, `digital-twin-apple.jpg`

`video/` (H.264, silent, with a matching `.jpg` poster for each):
- `explainer-0{1..5}-*.mp4` (540×960 vertical "MEASURED" films, 25–33 s)
- `sim-scene-sweep.mp4`, `agent-mode-scan-navigate.mp4` (30 s)
- `cosmos-var-banana-distractor.mp4` (world-model variant, "not blind, not scored")

`home/`: compare frames (`real-/sim-start.jpg`, `real-/sim-grasp.jpg`), the use-case card loops `uc01-loop.mp4` / `uc02-loop.mp4` (+ `.jpg`, loaded by `ucart.ts` as `media/home/${id}-loop.mp4`), `station-{apple,uc01,uc02}.jpg`, `twin-station.mp4`, `v2d-handpose.mp4`.

`uc01/` ⚠ approval: `strip-ep156.jpg` (8-frame pick-place strip), `start-grid.jpg`, `end-grid.jpg`, `contact-sheet.jpg`, `audit-44.jpg`, `handpose.jpg`, `two-endings.mp4`.

`villeroy-boch-ceramics/`: `touch-test-render.jpg`. `virtual-tour/`: `hall-10.glb`, panoramas, posters.

Files that were shipped but not referenced (older image strips, real-vs-sim frames, three Cosmos variants, `sim-realscene-v2`, `crate-compare.jpg`, four brand files) were moved to `../site-unused-media/` (same relative paths) on 09.12.2026. Copy one back into `public/` if a page needs it again.

Infographics from the final report have German labels and are **not** copied. Rebuild them as HTML/SVG/3D. The sources are listed in `../research/project.md` §12.3.

Total `public/` is about 20 MB (09.12.2026), of which the models are 2.7 MB and media 14 MB.
