// DEV-ONLY: renders the two home use-case card loops (public/media/home/uc0{1,2}-loop.{mp4,jpg}) and their
// overlay tracks (src/pages/home/ucart-tracks.ts) from the site's own three.js G1 + Dex3 scenes.
//   1. npx vite --port 5191 --strictPort      (dev server, any free port; pass it as REC_BASE)
//   2. node src/pages/home/rec/record.mjs [uc01|uc02|all|tracks]   (tracks: only re-emit ucart-tracks.ts)
// UC-01: real ZeMA episode 236 (43 joints measured, plate pose reconstructed) + the real head-camera video
//        composited into the inset (partner approval pending, like the UC-01 page).
// UC-02: the UC-02 page's touch test (concept: IK-posed motion, failure illustrative), 1.25x time-lapse.
import { createRequire } from 'node:module'
import { mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const SITE = join(HERE, '../../../..')
const require = createRequire(join(SITE, 'package.json'))
const { chromium } = require('playwright-core')
const BASE = process.env.REC_BASE || 'http://localhost:5191'
const FFMPEG = process.env.FFMPEG || '/opt/homebrew/bin/ffmpeg'
const TMP = process.env.REC_TMP || join(process.env.TMPDIR || '/tmp', 'hnna-ucart-frames')
const OUT = join(SITE, 'public/media/home')
const TRACKS = join(HERE, '../ucart-tracks.ts')

// final frame 1280×704 (= the card art's 400:220), rendered 1.5× and downsampled with lanczos
const W = 1280
const H = 704
const SS = 1.5
const FPS = 30
const INSET = { x: 860, y: 380, w: 384, h: 288 } // right-hand inset, same box on both cards
const BG = '0x0e161c'
const DIP = 0.3 // s, dip to the card background at the loop seam

const lerp = (a, b, k) => a + (b - a) * k
const lerpShot = (a, b, k) => ({
  position: a.position.map((v, i) => lerp(v, b.position[i], k)),
  target: a.target.map((v, i) => lerp(v, b.target[i], k)),
  fov: lerp(a.fov, b.fov, k),
})
const ease = (k) => k * k * (3 - 2 * k)
const r4 = (v) => Math.round(v * 1e4) / 1e4

async function launch() {
  const args = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding']
  for (const o of [{ channel: 'chrome' }, { channel: 'chromium' }]) {
    try {
      return await chromium.launch({ ...o, headless: true, args })
    } catch {}
  }
  throw Error('no chrome')
}

async function page(browser, file) {
  const RW = Math.round(W * SS)
  const RH = Math.round(H * SS)
  const p = await browser.newPage({ viewport: { width: RW, height: RH } })
  p.on('pageerror', (e) => console.log('PAGEERR', e.message))
  // no HMR while recording: other edits in the repo must not reload the harness mid-take
  const stub = 'const h={accept(){},acceptExports(){},dispose(){},prune(){},invalidate(){},on(){},off(){},send(){},data:{}};export const createHotContext=()=>h;export const updateStyle=()=>{};export const removeStyle=()=>{};export const injectQuery=(u)=>u;export const ErrorOverlay=class{}'
  await p.route('**/@vite/client', (r) => r.fulfill({ contentType: 'application/javascript', body: stub }))
  await p.goto(`${BASE}/src/pages/home/rec/${file}?w=${RW}&h=${RH}`)
  await p.waitForFunction(() => window.rec?.ready, null, { timeout: 120000 })
  return p
}

async function frames(p, dir, n, perFrame) {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  for (let i = 0; i < n; i++) {
    const url = await perFrame(i)
    writeFileSync(join(dir, String(i).padStart(4, '0') + '.png'), Buffer.from(url.split(',')[1], 'base64'))
    if (i % 30 === 0) process.stdout.write(`  frame ${i}/${n}\n`)
  }
}

function encode(name, filterIn, inputs, dur, posterAt) {
  const mp4 = join(OUT, `${name}.mp4`)
  const fade = `fade=t=in:st=0:d=${DIP}:color=${BG},fade=t=out:st=${(dur - DIP).toFixed(3)}:d=${DIP}:color=${BG}`
  const graph = `${filterIn}[c];[c]${fade},format=yuv420p[v]`
  execFileSync(FFMPEG, ['-loglevel', 'error', '-y', ...inputs, '-filter_complex', graph, '-map', '[v]', '-t', dur.toFixed(3), '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '23', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', mp4])
  // poster (reduced motion, before the first frame decodes): the composited frame without the dip
  execFileSync(FFMPEG, ['-loglevel', 'error', '-y', ...inputs, '-filter_complex', `${filterIn}[c];[c]trim=start=${posterAt},setpts=PTS-STARTPTS[v]`, '-map', '[v]', '-frames:v', '1', '-q:v', '3', join(OUT, `${name}.jpg`)])
  const kb = (f) => Math.round(readFileSync(f).length / 1024)
  console.log(`  ${name}.mp4 ${kb(mp4)} KB · ${name}.jpg ${kb(join(OUT, `${name}.jpg`))} KB`)
}

// ───────────────────────── UC-01 ─────────────────────────
const UC01 = {
  t0: 10.7, // real episode time at loop start (hand at the plate, edge pinch at 10.8)
  dur: 8.0, // to 18.7: lift, transport, release (16.3), plate rests in the crate, arm back down near the table
  release: 16.3,
  poster: 6.5, // s into the loop: the plate rests in the crate, the hand is open above it
  shotA: { position: [-1.35, 1.62, 0.95], target: [-0.04, 0.98, 0.62], fov: 34 },
  shotB: { position: [-1.3, 1.6, 0.93], target: [-0.04, 0.98, 0.62], fov: 32.6 },
}
async function recUC01(browser) {
  console.log('UC-01 · real episode 236')
  const p = await page(browser, 'uc01.html')
  await p.evaluate(() => window.rec.hide(['hall', 'fixture']))
  const n = Math.round(UC01.dur * FPS)
  const track = { apex: [], rim: [], far: [], open: [] }
  const tracksOnly = process.argv.includes('--tracks-only')
  const dir = join(TMP, 'uc01')
  const each = tracksOnly
    ? async (n, fn) => {
        for (let i = 0; i < n; i++) await fn(i)
      }
    : (n, fn) => frames(p, dir, n, fn)
  await each(n, async (i) => {
    const v = i / FPS
    const shot = lerpShot(UC01.shotA, UC01.shotB, ease(v / UC01.dur))
    return p.evaluate(
      ([t, shot, sample, tracksOnly]) => {
        window.rec.shot(shot)
        window.rec.seek(t)
        const url = tracksOnly ? '' : window.rec.snap('image/png')
        if (sample) window.__fov = window.rec.fov()
        return url
      },
      [UC01.t0 + v, shot, i % 2 === 0, tracksOnly],
    ).then(async (url) => {
      if (i % 2 === 0) {
        const f = await p.evaluate(() => window.__fov)
        for (const key of Object.keys(track)) track[key].push(...f[key].map(r4))
      }
      return url
    })
  })
  // where the plate comes to rest (final frame), for the "drop" marker
  const drop = (await p.evaluate(() => window.rec.plate(0))).map(r4)
  await p.close()
  const ego = join(SITE, 'public/data/uc01-episode-000236.mp4')
  if (!tracksOnly) encode(
    'uc01-loop',
    `[0:v]scale=${W}:${H}:flags=lanczos[m];[1:v]fps=${FPS},scale=${INSET.w}:${INSET.h}:flags=lanczos[e];[m][e]overlay=${INSET.x}:${INSET.y}`,
    ['-framerate', String(FPS), '-i', join(dir, '%04d.png'), '-ss', String(UC01.t0), '-t', String(UC01.dur), '-i', ego],
    UC01.dur,
    UC01.poster,
  )
  return { fps: FPS / 2, duration: UC01.dur, t0: UC01.t0, poster: UC01.poster, release: r4(UC01.release - UC01.t0), drop, ...track }
}

// ───────────────────────── UC-02 ─────────────────────────
const UC02 = {
  t0: 18.3, // touch-test time: the hand reaches the sticker tray (pinch 18.8)
  speed: 1.25,
  dur: 7.0, // to touch-test 27.05: transport, release 23.9, land 24.5, the miss stays in view for 2 s
  shot: { position: [-0.5, 1.42, 0.98], target: [-0.02, 0.88, 0.47], fov: 30 },
  loupe: { height: 0.17, near: 0.14, dx: 0.012, dz: 0.0017, back: 0.035 },
  poster: 6.0, // s into the loop: the sticker has landed off target, the hand lifts away
}
async function recUC02(browser) {
  console.log('UC-02 · touch test (concept)')
  const p = await page(browser, 'uc02.html')
  await p.evaluate(
    ([shot, lo, ins, ss]) => {
      window.rec.shot(shot)
      window.rec.loupe({ ...lo, x: ins.x * ss, y: ins.y * ss, w: ins.w * ss, h: ins.h * ss })
    },
    [UC02.shot, UC02.loupe, INSET, SS],
  )
  const n = Math.round(UC02.dur * FPS)
  const tact = []
  const dir = join(TMP, 'uc02')
  await frames(p, dir, n, async (i) => {
    const t = UC02.t0 + (i / FPS) * UC02.speed
    const [url, tv] = await p.evaluate(([t, sample]) => {
      window.rec.seek(t)
      return [window.rec.snap('image/png'), sample ? window.rec.tactile(t) : null]
    }, [t, i % 2 === 0])
    if (tv) tact.push(tv.map((x) => Math.min(9, Math.round(x * 9))).join(''))
    return url
  })
  // static geometry (camera and loupe do not move): target square + the landed sticker, in both views
  const geo = await p.evaluate(() => {
    const R = window.rec
    const [tx, ty, tz] = R.target
    const h = 0.025
    const sq = [[tx - h, ty, tz - h], [tx + h, ty, tz - h], [tx + h, ty, tz + h], [tx - h, ty, tz + h]]
    R.seek(27)
    const placed = R.stickerCorners()
    return {
      targetMain: sq.map((q) => R.project(q)),
      targetLoupe: sq.map((q) => R.projectLoupe(q)),
      placedMain: placed.map((q) => R.project(q)),
      placedLoupe: placed.map((q) => R.projectLoupe(q)),
    }
  })
  await p.close()
  encode('uc02-loop', `[0:v]scale=${W}:${H}:flags=lanczos`, ['-framerate', String(FPS), '-i', join(dir, '%04d.png')], UC02.dur, UC02.poster)
  const v = (tt) => r4((tt - UC02.t0) / UC02.speed)
  const map = (a) => a.map((q) => q.map(r4))
  return {
    fps: FPS / 2, duration: UC02.dur, speed: UC02.speed, poster: UC02.poster, pinch: [v(18.8), v(23.9)], release: v(23.9), land: v(24.5),
    tactile: tact.join(''),
    targetMain: map(geo.targetMain), targetLoupe: map(geo.targetLoupe), placedMain: map(geo.placedMain), placedLoupe: map(geo.placedLoupe),
  }
}

// ───────────────────────── main ─────────────────────────
const which = process.argv[2] || 'all'
mkdirSync(OUT, { recursive: true })
const browser = which === 'tracks' ? null : await launch()
const prev = existsSync(join(HERE, 'tracks.json')) ? JSON.parse(readFileSync(join(HERE, 'tracks.json'), 'utf8')) : {}
const data = { ...prev }
if (which === 'uc01' || which === 'all') data.UC01 = await recUC01(browser)
if (which === 'uc02' || which === 'all') data.UC02 = await recUC02(browser)
await browser?.close()
if (which === 'tracks') {
  // re-emit the TS module from tracks.json (after editing derived fields by hand)
  if (data.UC01) data.UC01.poster = UC01.poster
  if (data.UC02) data.UC02.poster = UC02.poster
}
writeFileSync(join(HERE, 'tracks.json'), JSON.stringify(data))
const ts = `// GENERATED by src/pages/home/rec/record.mjs: overlay tracks for the home use-case card loops. Do not edit.
// Coordinates are fractions of the 1280×704 frame (x, y); tracks are sampled at \`fps\` and match the video clock.
/* eslint-disable */
export const INSET = ${JSON.stringify({ x: INSET.x / W, y: INSET.y / H, w: INSET.w / W, h: INSET.h / H })}
export const UC01 = ${JSON.stringify(data.UC01 ?? null)}
export const UC02 = ${JSON.stringify(data.UC02 ?? null)}
`
writeFileSync(TRACKS, ts)
console.log('tracks →', TRACKS)
