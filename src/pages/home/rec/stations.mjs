/**
 * DEV-ONLY generator for the three demonstrator-station thumbnails on the home page (not a build input).
 * Same scenes, light and background as the use-case card loops, robot hidden: only the objects of each task
 * (illustrative 3D, reconstructed props), with the move drawn in (orange dashed arc) and the goal (teal).
 *
 *   cd site && npx vite --port 5191 --strictPort   (other terminal)
 *   node src/pages/home/rec/stations.mjs [apple|uc01|uc02|all]
 *
 * Writes public/media/home/station-<id>.jpg (920 x 258, shown at ~460 CSS px on a 1920 screen).
 */
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SITE = join(dirname(fileURLToPath(import.meta.url)), '../../../..')
const { chromium } = createRequire(join(SITE, 'package.json'))('playwright-core')
const BASE = process.env.REC_BASE || 'http://localhost:5191'
const TMP = process.env.REC_TMP || join(process.env.TMPDIR || '/tmp', 'hnna-ucart-frames')
const FFMPEG = process.env.FFMPEG || '/opt/homebrew/bin/ffmpeg'
const W = 920
const H = 258
const SS = 1.5
const which = process.argv[2] ?? 'all'

const STATIONS = {
  apple: {
    harness: 'uc01',
    t: 0,
    shot: { position: [-0.78, 0.93, 0.44], target: [0.02, 0.81, 0.44], fov: 23 },
  },
  uc01: {
    harness: 'uc01',
    t: 0,
    shot: { position: [-1.08, 1.3, 0.42], target: [0.0, 0.79, 0.46], fov: 33 },
  },
  uc02: {
    harness: 'uc02',
    t: 0,
    shot: { position: [-0.58, 1.3, 0.86], target: [-0.08, 0.88, 0.41], fov: 27 },
  },
}

const HMR_STUB =
  'export const createHotContext=()=>({accept(){},dispose(){},prune(){},invalidate(){},on(){},off(){},send(){},data:{}});export const updateStyle=()=>{};export const removeStyle=()=>{};export const injectQuery=u=>u;export class ErrorOverlay{}'

mkdirSync(TMP, { recursive: true })
const args = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']
let browser
for (const o of [{ channel: 'chrome' }, { channel: 'chromium' }]) {
  try {
    browser = await chromium.launch({ ...o, headless: true, args })
    break
  } catch {}
}
if (!browser) throw Error('no chrome')
for (const [id, cfg] of Object.entries(STATIONS)) {
  if (which !== 'all' && which !== id) continue
  const p = await browser.newPage({ viewport: { width: 1900, height: 600 } })
  await p.route('**/@vite/client', (r) => r.fulfill({ contentType: 'application/javascript', body: HMR_STUB }))
  p.on('pageerror', (e) => console.error(id, e.message))
  await p.goto(`${BASE}/src/pages/home/rec/${cfg.harness}.html?w=${W * SS}&h=${H * SS}`)
  await p.waitForFunction(() => window.rec?.ready, null, { timeout: 90000 })
  const url = await p.evaluate(
    async ([id, cfg, SS]) => {
      const { s, THREE } = window.rec
      window.rec.seek(cfg.t)
      s.robot.root.visible = false
      const V = (a) => new THREE.Vector3(...a)
      const ring = (c, r) =>
        Array.from({ length: 65 }, (_, i) => {
          const a = (i / 64) * Math.PI * 2
          return V([c.x + Math.cos(a) * r, c.y, c.z + Math.sin(a) * r])
        })
      let src, goal, outline
      if (cfg.harness === 'uc01') {
        const { cell } = window.rec
        window.rec.hide(['hall', 'fixture'])
        const { CELL } = await import('/src/pages/thyssenkrupp-sheet-metal/data.ts')
        const k = CELL.crate
        const rimY = CELL.tableY + k.h
        if (id === 'apple') {
          // reference task: the home page's apple + plate props on the same table, crate and plates away
          window.rec.hide(['crate', 'plates', 'spot', 'metal'])
          cell.plates.forEach((pl) => (pl.group.visible = false))
          const { createApple, createPlate, APPLE_HH } = await import('/src/pages/home/props.ts')
          // table top under the props (ray from above)
          const ray = new THREE.Raycaster(new THREE.Vector3(0, 2, 0.4), new THREE.Vector3(0, -1, 0))
          const hit = ray.intersectObject(cell.table.group ?? cell.table, true)[0]
          const top = hit ? hit.point.y : CELL.tableY
          const apple = createApple()
          apple.position.set(0.02, top + APPLE_HH, 0.3)
          const plate = createPlate()
          plate.position.set(0.02, top, 0.58)
          s.scene.add(apple, plate)
          src = V([0.02, top + APPLE_HH * 2 + 0.022, 0.3])
          goal = V([0.02, top + 0.014, 0.58])
          outline = ring(goal, 0.06)
        } else {
          // top plate of the stack on the table, into the crate (its real mesh bounds)
          const box = new THREE.Box3().setFromObject(cell.plates[1].group)
          const c = box.getCenter(new THREE.Vector3())
          src = V([c.x, box.max.y + 0.012, c.z])
          const cb = new THREE.Box3().setFromObject(cell.crate.group ?? cell.crate)
          const t = 0.02
          const y = cb.max.y
          goal = V([(cb.min.x + cb.max.x) / 2, y - 0.06, (cb.min.z + cb.max.z) / 2])
          outline = [
            [cb.min.x + t, y, cb.min.z + t],
            [cb.max.x - t, y, cb.min.z + t],
            [cb.max.x - t, y, cb.max.z - t],
            [cb.min.x + t, y, cb.max.z - t],
            [cb.min.x + t, y, cb.min.z + t],
          ].map(V)
        }
      } else {
        const c = window.rec.stickerCenter()
        src = V([c[0], c[1] + 0.012, c[2]])
        goal = V(window.rec.target)
        outline = ring(goal.clone().add(V([0, 0.002, 0])), 0.042)
      }
      window.rec.shot(cfg.shot)
      s.renderer.render(s.scene, s.camera)
      const cw = s.canvas.width
      const ch = s.canvas.height
      const cv = document.createElement('canvas')
      cv.width = cw
      cv.height = ch
      const g = cv.getContext('2d')
      g.drawImage(s.canvas, 0, 0)
      const P = (v) => {
        const p = v.clone().project(s.camera)
        return [((p.x + 1) / 2) * cw, ((1 - p.y) / 2) * ch]
      }
      g.lineCap = 'round'
      g.lineJoin = 'round'
      if (outline) {
        g.strokeStyle = '#2dd4bf'
        g.lineWidth = 3 * SS
        g.setLineDash([8 * SS, 7 * SS])
        g.beginPath()
        outline.map(P).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
        g.stroke()
      }
      // the move: dashed arc from the part to the goal, lifted by a third of its length
      const [ax, ay] = P(src)
      const [bx, by] = P(goal)
      const len = Math.hypot(bx - ax, by - ay)
      const mx = (ax + bx) / 2
      const my = Math.min(ay, by) - len * 0.3
      g.strokeStyle = '#ff6700'
      g.lineWidth = 3.6 * SS
      g.setLineDash([10 * SS, 9 * SS])
      g.beginPath()
      g.moveTo(ax, ay)
      g.quadraticCurveTo(mx, my, bx, by)
      g.stroke()
      g.setLineDash([])
      // arrow head along the end tangent
      const tx = bx - mx
      const ty = by - my
      const tl = Math.hypot(tx, ty)
      const ux = tx / tl
      const uy = ty / tl
      const hl = 15 * SS
      const hw = 8 * SS
      g.fillStyle = '#ff6700'
      g.beginPath()
      g.moveTo(bx + ux * 2, by + uy * 2)
      g.lineTo(bx - ux * hl - uy * hw, by - uy * hl + ux * hw)
      g.lineTo(bx - ux * hl + uy * hw, by - uy * hl - ux * hw)
      g.closePath()
      g.fill()
      g.fillStyle = '#ff6700'
      g.strokeStyle = '#090c0f'
      g.lineWidth = 2.5 * SS
      g.beginPath()
      g.arc(ax, ay, 6.5 * SS, 0, Math.PI * 2)
      g.fill()
      g.stroke()
      return cv.toDataURL('image/png')
    },
    [id, cfg, SS],
  )
  const png = join(TMP, `station-${id}.png`)
  writeFileSync(png, Buffer.from(url.split(',')[1], 'base64'))
  const out = join(SITE, `public/media/home/station-${id}.jpg`)
  execFileSync(FFMPEG, ['-loglevel', 'error', '-y', '-i', png, '-vf', `scale=${W}:${H}:flags=lanczos`, '-q:v', '4', out])
  console.log('station', id, '→', out)
  await p.close()
}
await browser.close()
