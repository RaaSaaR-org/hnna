// Renders 1200x630 OpenGraph images from scripts/og.config.json with the emai design (Playwright + local fonts).
// Run: npm run og   (edit og.config.json, or pass a JSON file path as argv[2])
// Solid brand colours only (no colour gradients); the dark scrim over the photo and the alpha fade mask stay.
import { chromium } from 'playwright-core'
import { readFileSync, writeFileSync, rmSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
const site = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const cfg = JSON.parse(readFileSync(process.argv[2] || resolve(site, 'scripts/og.config.json'), 'utf8'))
const f = (p) => pathToFileURL(resolve(site, p)).href
const html = (c) => `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:SG;src:url(${f('public/fonts/SpaceGrotesk-Medium.woff2')})}
@font-face{font-family:GM;src:url(${f('public/fonts/GeistMono-Medium.woff2')})}
@font-face{font-family:G;src:url(${f('public/fonts/Geist-Regular.woff2')})}
*{margin:0;box-sizing:border-box}body{width:1200px;height:630px;background:#090c0f;color:#f1f3f3;font-family:G;overflow:hidden;position:relative}
.bg{position:absolute;inset:0 0 0 38%;background:url(${f(c.image)}) center/cover}
.bg:after{content:'';position:absolute;inset:0;background:linear-gradient(90deg,#090c0f 0%,rgba(9,12,15,.75) 30%,rgba(9,12,15,.1) 70%),linear-gradient(0deg,rgba(9,12,15,.6),transparent 40%)}
.dots{position:absolute;inset:0;background-image:radial-gradient(circle,rgba(241,243,243,.08) 1px,transparent 1px);background-size:32px 32px;mask-image:linear-gradient(90deg,#000 30%,transparent 60%)}
.c{position:absolute;left:64px;top:56px;bottom:56px;width:700px;display:flex;flex-direction:column}
.brand{display:flex;align-items:center;gap:14px;font-family:SG;font-size:28px;letter-spacing:-.02em}.brand img{width:44px;height:44px}
.brand small{font-family:GM;font-size:13px;letter-spacing:.14em;color:#89959e;display:block;text-transform:uppercase}
.eb{margin-top:auto;font-family:GM;font-size:17px;letter-spacing:.1em;text-transform:uppercase;color:#ff6700}
h1{font-family:SG;font-weight:500;font-size:76px;line-height:1.02;letter-spacing:-.055em;margin:18px 0 18px}h1 em{font-style:normal;color:#ff6700}
p{font-size:23px;line-height:1.45;color:#a9b3bb;max-width:620px}
.chips{display:flex;gap:10px;margin-top:26px}.chip{font-family:GM;font-size:14px;letter-spacing:.06em;text-transform:uppercase;color:#2dd4bf;border:1px solid rgba(45,212,191,.45);background:rgba(45,212,191,.08);padding:7px 12px;border-radius:99px}
.bar{position:absolute;left:0;bottom:0;height:6px;width:100%;background:#ff6700}
.br{position:absolute;right:28px;bottom:28px;width:44px;height:44px;border-right:3px solid #ff6700;border-bottom:3px solid #ff6700;border-bottom-right-radius:6px}
.tl{position:absolute;left:28px;top:28px;width:44px;height:44px;border-left:3px solid #ff6700;border-top:3px solid #ff6700;border-top-left-radius:6px}
.p{position:absolute;right:56px;top:48px;background:rgba(9,12,15,.78);backdrop-filter:blur(8px);padding:10px 18px;border-radius:12px;border:1px solid rgba(255,103,0,.18);font-family:GM;font-size:14px;letter-spacing:.12em;color:#f1f3f3;text-transform:uppercase;display:flex;gap:18px;align-items:center}
.p img{height:46px}
</style></head><body><div class="bg"></div><div class="dots"></div><div class="tl"></div><div class="br"></div>
<div class="p"><img src="${f('public/brand/esf-mitglied-weiss.svg')}"><span>ZeMA</span><span style="font-family:SG;font-size:22px;letter-spacing:-.02em;text-transform:none">Em<b style="color:#ff6700;font-weight:500">AI</b></span></div>
<div class="c"><div class="brand"><img src="${f('public/brand/emai-icon-v2.svg')}"><div>HNNA<small>Humans Need Not Apply</small></div></div>
<div class="eb">${c.eyebrow}</div><h1>${c.title}</h1><p>${c.sub}</p><div class="chips">${(c.chips || []).map((x) => `<span class="chip">${x}</span>`).join('')}</div></div><div class="bar"></div></body></html>`
// bundled Chromium if installed, else the system Chrome
const b = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }))
const page = await b.newPage({ viewport: { width: 1200, height: 630 } })
for (const c of cfg) {
  const tmp = resolve(site, 'scripts/.og-render.html') // file:// page so local fonts/images load
  writeFileSync(tmp, html(c))
  await page.goto(pathToFileURL(tmp).href, { waitUntil: 'load' })
  rmSync(tmp)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: resolve(site, c.out), type: 'jpeg', quality: 86 })
  console.log('wrote', c.out)
}
await b.close()
