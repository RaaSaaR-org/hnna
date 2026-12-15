// Grip / contact measurements for the HNNA 3D scenes, run headless against the dev server.
//
//   npm run dev                                   # in another terminal (http://localhost:5180)
//   node scripts/measure-grips.mjs [what] [--mobile] [--url http://localhost:5180]
//
//   what = uc01 | uc02 | home | pinch | all (default all)
//   --mobile   390×844 viewport (standard robot mesh) instead of 1440×900 (HD mesh)
//
// All distances are measured on the actual meshes (plate-space signed distance for the sheet-metal parts,
// analytic shapes for brush / applicator / apple, raycasts for the washbasin). Penetration ("pierce") of a
// link = how far it would have to move to clear the object (both sides crossed), or its depth inside it.
import { chromium } from 'playwright-core'

const args = process.argv.slice(2)
const what = args.find((a) => !a.startsWith('--')) || 'all'
const mobile = args.includes('--mobile')
const base = args.includes('--url') ? args[args.indexOf('--url') + 1] : 'http://localhost:5180'
const [W, H] = mobile ? [390, 844] : [1440, 900]
// Playwright's headless shell if installed, otherwise the system Chrome (same fallback as render-og.mjs)
const launchArgs = { args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] }
const browser = await chromium.launch(launchArgs).catch(() => chromium.launch({ ...launchArgs, channel: 'chrome' }))

async function open(path, wait = 7000) {
  const page = await browser.newPage({ viewport: { width: W, height: H } })
  const errors = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(base + path, { waitUntil: 'load' })
  await page.waitForTimeout(wait)
  page.setDefaultTimeout(1800000)
  return { page, errors }
}
const mm = (x) => (x * 1000).toFixed(1) + ' mm'

// ───────────── UC-01: sheet-metal replay ─────────────
async function uc01() {
  const { page, errors } = await open('/use-cases/thyssenkrupp-sheet-metal/', 6000)
  const r = await page.evaluate(async () => {
    const C = await import('/src/pages/thyssenkrupp-sheet-metal/cell.ts')
    const { CELL } = await import('/src/pages/thyssenkrupp-sheet-metal/data.ts')
    const { s, replay, cell, pause } = window.tkLab
    pause()
    const specs = [C.PLATE_A, C.PLATE_B], T = C.SHEET_T
    const V = s.camera.position.constructor
    const right = [], both = []
    s.robot.model.traverse((o) => { if (o.isMesh && /_hand_.*_visual$/.test(o.name)) { both.push(o); if (o.name.startsWith('right')) right.push(o) } })
    const v = new V()
    // per link: pierce + distance of thumb (above) / fingers (below) to the sheet
    const linkStats = (m, inv, spec) => {
      const pos = m.geometry.attributes.position
      let ab = 0, be = 0, ins = 0, gA = Infinity, gB = Infinity, n = 0
      for (let i = 0; i < pos.count; i += 2) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).applyMatrix4(inv)
        C.toPlateSpace(spec, v.x, v.y, v.z, v)
        if (!C.insideOutline(spec, v.x, v.y)) continue
        const h = v.z - C.heightAt(spec, v.x, v.y)
        if (Math.abs(h) > 0.08) continue
        n++
        if (h > 0) { ab = Math.max(ab, h); gA = Math.min(gA, h) } else if (h < -T) { be = Math.max(be, -T - h); gB = Math.min(gB, -T - h) } else ins = Math.max(ins, Math.min(-h, h + T))
      }
      return { n, pierce: ab > 0 && be > 0 ? Math.min(ab, be) : ins, gA, gB }
    }
    const out = { grip: [], gaps: [] }
    for (const c of replay.cycles) {
      let worst = 0, at = 0, who = '', worstHold = 0
      const hold = { thumb_2: 0, index_1: 0, middle_1: 0 }
      for (let t = c.attach - 6; t < c.detach + 0.5; t += 0.1) {
        replay.seek(t); s.scene.updateMatrixWorld(true)
        const inv = cell.plates[c.plate].group.matrixWorld.clone().invert()
        const firm = t > c.attach + 0.5 && t < c.detach - 0.6 && replay.closureAt(t) >= 0.8
        for (const m of right) {
          const st = linkStats(m, inv, specs[c.plate])
          const nm = m.name.slice(11, -12)
          if (st.pierce > worst) { worst = st.pierce; at = t; who = nm }
          if (firm) {
            worstHold = Math.max(worstHold, st.pierce)
            if (nm in hold) { const g = nm === 'thumb_2' ? st.gA : st.gB; hold[nm] = Math.max(hold[nm], g === Infinity ? 0.05 : g) }
          }
        }
      }
      out.grip.push({ plate: 'AB'[c.plate], worst, at, who, worstHold, hold })
    }
    // hands vs plates (not held) + hands vs table over the whole recording
    const inTable = (p) => Math.abs(p.x) < CELL.tableWidth / 2 && p.z > CELL.tableFront && p.z < CELL.tableFront + CELL.tableDepth
    const other = { left: [0, 0], right: [0, 0] }
    let below = [0, 0]
    for (let t = 0; t < replay.duration; t += 0.2) {
      replay.seek(t); s.scene.updateMatrixWorld(true)
      for (const m of both) { const pos = m.geometry.attributes.position; for (let i = 0; i < pos.count; i += 4) { v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); if (inTable(v) && CELL.tableY - v.y > below[0]) below = [CELL.tableY - v.y, t, m.name.slice(0, -12)] } }
      for (let k = 0; k < 2; k++) {
        const c = replay.cycles[k]
        const inv = cell.plates[k].group.matrixWorld.clone().invert()
        for (const m of both) {
          const side = m.name.startsWith('left') ? 'left' : 'right'
          if (side === 'right' && t >= c.attach - 0.6 && t < c.detach + 0.5) continue // the grip itself is measured above
          const st = linkStats(m, inv, specs[k])
          if (st.pierce > other[side][0]) other[side] = [st.pierce, t]
        }
      }
    }
    // rest stability
    const stab = []
    for (const k of [0, 1]) {
      const M = replay.rest[k]
      const under = k === 0 ? (() => { const m = replay.rest[1].clone(); m.elements[12] += 0.1; return m })() : null
      const invU = under && under.clone().invert()
      const { pts, com } = replay.supportOf(k)
      const onTable = (p) => Math.abs(p.x) < CELL.tableWidth / 2 && p.z > CELL.tableFront && p.z < CELL.tableFront + CELL.tableDepth
      const sup = (p) => { let y = onTable(p) ? CELL.tableY : -Infinity; if (invU) { const q = p.clone().applyMatrix4(invU); C.toPlateSpace(C.PLATE_B, q.x, q.y, q.z, q); if (C.insideOutline(C.PLATE_B, q.x, q.y)) y = Math.max(y, C.deform(C.PLATE_B, q.x, q.y, C.heightAt(C.PLATE_B, q.x, q.y), q).applyMatrix4(under).y) } return y }
      const Wp = pts.map((p) => p.clone().applyMatrix4(M))
      const gaps = Wp.map((w) => w.y - sup(w))
      const low = Math.min(...gaps)
      const P = Wp.filter((_, i) => gaps[i] - low < 0.001).map((p) => [p.x, p.z]).sort((a, b) => a[0] - b[0] || a[1] - b[1])
      const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
      const lo = [], up = []
      for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p) }
      for (const p of P.slice().reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p) }
      const Hh = lo.slice(0, -1).concat(up.slice(0, -1))
      const c = com.clone().applyMatrix4(M)
      let margin = Infinity
      for (let i = 0; i < Hh.length; i++) { const a = Hh[i], b = Hh[(i + 1) % Hh.length]; const ex = b[0] - a[0], ez = b[1] - a[1]; margin = Math.min(margin, (ex * (c.z - a[1]) - ez * (c.x - a[0])) / Math.hypot(ex, ez)) }
      const tilt = Math.acos(new V(0, 1, 0).transformDirection(M).y) * 57.3
      const off = Wp.filter((p) => !onTable(p)).length / Wp.length
      stab.push({ plate: 'AB'[k], low, supports: P.length, margin: Hh.length >= 3 ? margin : -1, tilt, off })
    }
    return { ...out, other, below, stab }
  })
  console.log(`UC-01 (${W}px)`)
  for (const g of r.grip) console.log(`  plate ${g.plate}: worst right-hand penetration ${mm(g.worst)} (${g.who}, t=${g.at.toFixed(2)} s), during the firm hold ${mm(g.worstHold)}; distal gaps while held: thumb ${mm(g.hold.thumb_2)}, index ${mm(g.hold.index_1)}, middle ${mm(g.hold.middle_1)}`)
  console.log(`  left hand vs plates ${mm(r.other.left[0])} (t=${r.other.left[1].toFixed(1)} s), right hand vs plates outside the grip ${mm(r.other.right[0])} (t=${r.other.right[1].toFixed(1)} s)`)
  console.log(`  hands below the table top: ${mm(r.below[0])}${r.below[0] > 0 ? ` (${r.below[2]}, t=${r.below[1].toFixed(1)} s)` : ''}`)
  for (const st of r.stab) console.log(`  plate ${st.plate} at rest: ${st.supports} support points, lowest gap ${mm(st.low)}, centre of mass ${st.margin < 0 ? 'NOT supported' : mm(st.margin) + ' inside the support polygon'}, tilt ${st.tilt.toFixed(1)}°, ${(st.off * 100).toFixed(0)} % of it beyond the table edge`)
  if (errors.length) console.log('  console errors:', errors)
  await page.close()
}

// ───────────── UC-02: Touch Test ─────────────
async function uc02() {
  const { page, errors } = await open('/use-cases/villeroy-boch-ceramics/')
  const r = await page.evaluate(async () => {
    const { s, st, tt } = window.__uc02
    const V = s.camera.position.constructor
    const Ray = s.scene.constructor.prototype ? (await import('/node_modules/.vite/deps/three.js')).Raycaster : null
    const meshes = []
    s.robot.palm('right').traverse((o) => { if (o.isMesh && /_visual$/.test(o.name)) meshes.push(o) })
    const v = new V()
    const T = tt.T
    const prof = [[0.0001, 0.055], [0.0042, 0.052], [0.0052, 0.04], [0.0058, 0.0], [0.0062, -0.05], [0.0066, -0.075]]
    const rAt = (y) => { if (y > 0.055 || y < -0.097) return -1; if (y < -0.075) return 0.0068; for (let i = 0; i < prof.length - 1; i++) { const [r0, y0] = prof[i], [r1, y1] = prof[i + 1]; if (y <= y0 && y >= y1) return r0 + ((r1 - r0) * (y0 - y)) / (y0 - y1) } return -1 }
    const res = { brush: [0, 1], sticker: [0, 0], applicator: [0, 1] }
    for (let t = T.brushGrip + 0.1; t < T.brushRelease; t += 0.25) {
      tt.seek(t); s.scene.updateMatrixWorld(true)
      const inv = st.brush.matrixWorld.clone().invert()
      for (const m of meshes) { const pos = m.geometry.attributes.position; for (let i = 0; i < pos.count; i += 2) { v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).applyMatrix4(inv); const r = rAt(v.y); if (r < 0) continue; const d = Math.hypot(v.x, v.z); res.brush[0] = Math.max(res.brush[0], r - d); res.brush[1] = Math.min(res.brush[1], d - r) } }
    }
    for (let t = T.pinch + 0.1; t < T.release - 0.4; t += 0.25) { // (the pinch opens from 0.5 s before release)
      tt.seek(t); s.scene.updateMatrixWorld(true)
      const inv = st.sticker.mesh.matrixWorld.clone().invert()
      for (const m of meshes) {
        const pos = m.geometry.attributes.position
        let ab = 0, be = 0, g = 1
        for (let i = 0; i < pos.count; i += 2) { v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).applyMatrix4(inv); if (Math.abs(v.x) > 0.025 || Math.abs(v.z) > 0.025 || Math.abs(v.y) > 0.05) continue; if (v.y > 0) ab = Math.max(ab, v.y); else be = Math.max(be, -v.y); if (/thumb_2|index_1/.test(m.name)) g = Math.min(g, Math.abs(v.y)) }
        res.sticker[0] = Math.max(res.sticker[0], ab > 0 && be > 0 ? Math.min(ab, be) : 0)
        if (/thumb_2|index_1/.test(m.name)) res.sticker[1] = Math.max(res.sticker[1], g)
      }
    }
    for (let t = T.kitPick + 0.1; t < T.kitRelease; t += 0.25) {
      tt.seek(t); s.scene.updateMatrixWorld(true)
      const inv = st.applicator.matrixWorld.clone().invert()
      for (const m of meshes) { const pos = m.geometry.attributes.position; for (let i = 0; i < pos.count; i += 2) { v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).applyMatrix4(inv); if (Math.abs(v.y) > 0.025) continue; const d = Math.hypot(v.x, v.z); res.applicator[0] = Math.max(res.applicator[0], 0.008 - d); res.applicator[1] = Math.min(res.applicator[1], d - 0.008) } }
    }
    // stickers vs basin surface (shader curl/crease included), whole placement windows
    const basin = []; st.basin.traverse((o) => o.isMesh && basin.push(o))
    const rc = new Ray()
    let sClear = Infinity, sAt = 0
    for (const [a, b2, which] of [[T.pinch, T.verdict, 'sticker'], [T.kitPick, 41, 'sticker2']]) for (let t = a; t < b2; t += 0.1) {
      tt.seek(t); s.scene.updateMatrixWorld(true)
      const sk = st[which]; if (!sk.mesh.visible) continue
      const pos = sk.mesh.geometry.attributes.position
      for (let i = 0; i < pos.count; i += 3) {
        v.fromBufferAttribute(pos, i)
        const cc = Math.max(0, (v.x + v.z) / 0.05 - 0.15)
        v.y += sk.curl.value * cc * cc * 0.02 + sk.crease.value * 0.0022 * Math.exp(-Math.pow((v.x * 0.8 - v.z * 0.6 + 0.004) / 0.0032, 2))
        v.applyMatrix4(sk.mesh.matrixWorld)
        rc.set(new V(v.x, v.y + 0.2, v.z), new V(0, -1, 0))
        const hit = rc.intersectObjects(basin, false)[0]
        if (hit && v.y - hit.point.y < sClear) { sClear = v.y - hit.point.y; sAt = t }
      }
    }
    // hand vs bench / sticker stand / basin deck over the sequence
    let clear = Infinity, cAt = 0, cWho = ''
    for (let t = 8; t < 40; t += 0.1) {
      tt.seek(t); s.scene.updateMatrixWorld(true)
      const invT = st.tray.matrixWorld.clone().invert()
      for (const m of meshes) { const pos = m.geometry.attributes.position; for (let i = 0; i < pos.count; i += 3) { v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); const sy = st.supportY(v.x, v.z); let c = v.y - sy; if (c < -0.04) c = Infinity /* under the 4 cm bench top: not touching it */; const q = v.clone().applyMatrix4(invT); if (Math.abs(q.x) < 0.05 && Math.abs(q.z) < 0.05 && q.y > 0) c = Math.min(c, q.y - st.tray.children[0].geometry.parameters.height); if (c < clear) { clear = c; cAt = t; cWho = m.name.slice(11, -12) } } }
    }
    // bristle tip vs the glue tin floor while in the pot
    let tin = Infinity
    for (let t = 8.5; t < 17.5; t += 0.05) { tt.seek(t); s.scene.updateMatrixWorld(true); const tip = new V(0, -0.127, 0).applyMatrix4(st.brush.matrixWorld); const pot = new V().setFromMatrixPosition(st.pot.matrixWorld); if (Math.hypot(tip.x - pot.x, tip.z - pot.z) < 0.04) tin = Math.min(tin, tip.y - (pot.y + 0.001)) }
    return { ...res, sClear, sAt, clear, cAt, cWho, tin, ikErr: tt.ikErr }
  })
  console.log(`UC-02 (${W}px)`)
  console.log(`  brush: penetration ${mm(r.brush[0])}, nearest finger ${mm(r.brush[1])}`)
  console.log(`  sticker pinch: penetration ${mm(r.sticker[0])}, largest thumb/index pad gap ${mm(r.sticker[1])}`)
  console.log(`  applicator: penetration ${mm(r.applicator[0])}, nearest finger ${mm(r.applicator[1])}`)
  console.log(`  stickers vs washbasin surface: lowest ${mm(r.sClear)} above it (t=${r.sAt.toFixed(1)} s)`)
  console.log(`  hand vs bench / stand / deck: lowest clearance ${mm(r.clear)} (${r.cWho}, t=${r.cAt.toFixed(1)} s)`)
  console.log(`  bristle tip above the glue tin floor: ${mm(r.tin)}`)
  if (errors.length) console.log('  console errors:', errors)
  await page.close()
}

// ───────────── home: AppleToPlate replay ─────────────
async function home() {
  const { page, errors } = await open('/', 6000)
  await page.evaluate(() => document.querySelector('#pipe-3d')?.scrollIntoView())
  await page.waitForTimeout(4000)
  const r = await page.evaluate(async () => {
    const { applyEpisode, loadEpisode, EPISODES } = await import('/src/shared/three/episode.ts')
    const s = window.__hnnaScenes.find((x) => { let f = false; x.scene.traverse((o) => { if (o.isMesh && o.geometry?.parameters?.radius === 0.0345) f = true }); return f })
    if (!s) return null
    const ep = await loadEpisode(EPISODES.apple.json)
    const V = s.camera.position.constructor
    const palm = s.robot.palm('left'), OFF = new V(0.0995, -0.0925, 0.009)
    const meshes = []; s.robot.model.traverse((o) => { if (o.isMesh && /^left_hand_.*_visual$/.test(o.name)) meshes.push(o) })
    let worst = 0, tips = 0
    for (let t = 7.4; t < 10.4; t += 0.2) {
      applyEpisode(s.robot, ep, t)
      const c = palm.localToWorld(OFF.clone())
      for (const m of meshes) { const pos = m.geometry.attributes.position; let g = 1; for (let i = 0; i < pos.count; i += 2) { const p = new V().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).sub(c); p.y /= 0.94; g = Math.min(g, p.length() - 0.0345) } worst = Math.max(worst, -g); if (/thumb_2|index_1|middle_1/.test(m.name)) tips = Math.max(tips, g) }
    }
    return { worst, tips }
  })
  console.log(`home (${W}px)`)
  console.log(r ? `  apple: penetration ${mm(r.worst)}, largest fingertip gap while carried ${mm(r.tips)}` : '  pipeline scene not found')
  if (errors.length) console.log('  console errors:', errors)
  await page.close()
}

// ───────────── shared dex3Grip pinch ─────────────
async function pinch() {
  const { page } = await open('/', 5000)
  const r = await page.evaluate(async () => {
    const { dex3Grip } = await import('/src/shared/three/poses.ts')
    const s = window.__hnnaScenes[0], R = s.robot, V = s.camera.position.constructor
    const saved = R.getPose()
    const pts = (side, f) => { const m = R.link(`${side}_hand_${f}_link`).children.find((c) => c.isMesh); const pos = m.geometry.attributes.position; const o = []; for (let i = 0; i < pos.count; i += 3) o.push(new V().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld)); return o }
    const out = []
    for (const side of ['right', 'left']) for (const g of [1, 0.75, 0.5]) {
      R.setPose(dex3Grip(side, g, g, { pinch: true }))
      const A = pts(side, 'thumb_2'), B = pts(side, 'index_1')
      let d = Infinity; for (const a of A) for (const q of B) d = Math.min(d, a.distanceToSquared(q))
      out.push([side, g, Math.sqrt(d)])
    }
    R.setPose(saved)
    return out
  })
  console.log(`dex3Grip pinch (${W}px): ` + r.map(([sd, g, d]) => `${sd} g=${g} ${mm(d)}`).join(', '))
  await page.close()
}

for (const [name, fn] of Object.entries({ uc01, uc02, home, pinch })) if (what === 'all' || what === name) await fn()
await browser.close()
