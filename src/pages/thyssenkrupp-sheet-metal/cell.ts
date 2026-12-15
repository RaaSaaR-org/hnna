/**
 * "The Body-in-White Cell": procedural props for UC-01 (no external models).
 * Table with aluminium slot profiles, KLT crate, two stamped sheet-metal panels, fixture stand, hall.
 * All object geometry is ILLUSTRATIVE (modelled after the ZeMA head-camera frames), the robot motion is MEASURED.
 */
import * as THREE from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js'
import { glowMaterial } from '../../shared/three'
import { CELL } from './data'

// ───────────────────────── textures ─────────────────────────
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}
/** brushed / galvanised roughness streaks */
function brushedTex() {
  const t = canvasTex(256, 256, (g) => {
    g.fillStyle = '#7a7a7a'
    g.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 1400; i++) {
      const y = Math.random() * 256
      const v = 100 + Math.random() * 80
      g.strokeStyle = `rgba(${v},${v},${v},0.35)`
      g.lineWidth = Math.random() * 1.4
      g.beginPath()
      g.moveTo(Math.random() * 256 - 60, y)
      g.lineTo(Math.random() * 256 + 60, y + Math.random() * 2 - 1)
      g.stroke()
    }
    // spangle (galvanised crystals)
    for (let i = 0; i < 260; i++) {
      const v = 90 + Math.random() * 90
      g.fillStyle = `rgba(${v},${v},${v},0.25)`
      g.beginPath()
      g.arc(Math.random() * 256, Math.random() * 256, 4 + Math.random() * 10, 0, Math.PI * 2)
      g.fill()
    }
  }, false)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(3, 3)
  return t
}
function hatchTex() {
  const t = canvasTex(256, 32, (g) => {
    g.fillStyle = '#111'
    g.fillRect(0, 0, 256, 32)
    g.fillStyle = '#fbbf24'
    for (let x = -32; x < 256 + 32; x += 32) {
      g.beginPath()
      g.moveTo(x, 32)
      g.lineTo(x + 16, 32)
      g.lineTo(x + 32, 0)
      g.lineTo(x + 16, 0)
      g.fill()
    }
  })
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}
function laminateTex() {
  return canvasTex(512, 512, (g) => {
    g.fillStyle = '#cdc6bb'
    g.fillRect(0, 0, 512, 512)
    for (let i = 0; i < 9000; i++) {
      const v = 180 + Math.random() * 40
      g.fillStyle = `rgba(${v},${v - 6},${v - 14},0.18)`
      g.fillRect(Math.random() * 512, Math.random() * 512, 1.5, 1.5)
    }
  })
}

// ───────────────────────── sheet-metal panels ─────────────────────────
export interface PlateSpec {
  /** outline in plate space (x = away from the grasp edge, y = along the edge), metres */
  outline: [number, number][]
  holes: { x: number; y: number; r?: number; slot?: [number, number] }[]
  bosses: { x: number; y: number; r: number; h: number }[]
  /** raised stiffening channel between x0..x1 */
  channel?: { x0: number; x1: number; h: number }
  /** cylindrical bend radius about the y axis (0 = flat) */
  bend?: number
  flange?: { x0: number; x1: number; y: number; h: number }
}

/** Large curved panel with a notch, a raised channel and circular embossings (after the ZeMA frames). */
export const PLATE_A: PlateSpec = {
  outline: [[0, -0.12], [0.06, -0.135], [0.2, -0.14], [0.31, -0.11], [0.33, -0.02], [0.32, 0.08], [0.27, 0.13], [0.16, 0.135], [0.14, 0.1], [0.11, 0.1], [0.09, 0.135], [0.02, 0.13], [0, 0.06]],
  holes: [{ x: 0.045, y: 0.09, r: 0.006 }, { x: 0.05, y: -0.02, slot: [0.012, 0.005] }],
  bosses: [{ x: 0.05, y: 0.035, r: 0.028, h: 0.005 }, { x: 0.055, y: -0.075, r: 0.026, h: 0.005 }],
  channel: { x0: 0.12, x1: 0.24, h: 0.018 },
  bend: 0.42,
}
/** Flatter angular plate with chamfers, a folded flange, three embossings and an oblong hole. */
export const PLATE_B: PlateSpec = {
  outline: [[0, -0.09], [0.03, -0.11], [0.2, -0.11], [0.24, -0.07], [0.24, 0.05], [0.2, 0.1], [0.17, 0.1], [0.15, 0.075], [0.12, 0.075], [0.1, 0.1], [0.03, 0.1], [0, 0.07]],
  holes: [{ x: 0.13, y: -0.02, slot: [0.016, 0.006] }, { x: 0.03, y: 0.075, r: 0.005 }],
  bosses: [{ x: 0.06, y: -0.05, r: 0.024, h: 0.0045 }, { x: 0.06, y: 0.03, r: 0.022, h: 0.0045 }, { x: 0.185, y: -0.06, r: 0.02, h: 0.004 }],
  flange: { x0: 0.035, x1: 0.2, y: -0.11, h: 0.022 },
}

const T = 0.0016 // sheet thickness (slightly exaggerated so the edge catches light)
export const SHEET_T = T

export function heightAt(spec: PlateSpec, x: number, y: number) {
  let h = 0
  for (const b of spec.bosses) {
    const d = Math.hypot(x - b.x, y - b.y)
    h += b.h * (1 - THREE.MathUtils.smoothstep(d, b.r - 0.005, b.r + 0.003))
  }
  if (spec.channel) {
    const c = spec.channel
    const k = THREE.MathUtils.smoothstep(x, c.x0 - 0.012, c.x0 + 0.01) * (1 - THREE.MathUtils.smoothstep(x, c.x1 - 0.01, c.x1 + 0.012))
    h += c.h * k
  }
  return h
}
/** plate space (x, y, height) -> local 3D (x, up, z), with an optional cylindrical bend about local z. */
export function deform(spec: PlateSpec, x: number, y: number, up: number, out: THREE.Vector3) {
  const R = spec.bend ?? 0
  if (!R) return out.set(x, up, y)
  const xc = 0.17
  const a = (x - xc) / R
  return out.set(xc + (R + up) * Math.sin(a), (R + up) * Math.cos(a) - R, y)
}

/** Inverse of deform(): plate-group local 3D -> plate space (x, y, height above the unbent top surface). */
export function toPlateSpace(spec: PlateSpec, X: number, Y: number, Z: number, out: THREE.Vector3) {
  const R = spec.bend ?? 0
  if (!R) return out.set(X, Z, Y)
  const xc = 0.17
  return out.set(xc + Math.atan2(X - xc, Y + R) * R, Z, Math.hypot(X - xc, Y + R) - R)
}
/** Point-in-outline test in plate space (holes ignored: they are far from the grasp edge). */
export function insideOutline(spec: PlateSpec, x: number, y: number) {
  const o = spec.outline
  let c = false
  for (let i = 0, j = o.length - 1; i < o.length; j = i++) {
    const [xi, yi] = o[i]
    const [xj, yj] = o[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}

function toShape(spec: PlateSpec) {
  const s = new THREE.Shape(spec.outline.map(([x, y]) => new THREE.Vector2(x, y)))
  for (const h of spec.holes) {
    const p = new THREE.Path()
    if (h.slot) {
      const [w, r] = h.slot
      p.absarc(h.x - w / 2, h.y, r, Math.PI / 2, (Math.PI * 3) / 2, false)
      p.absarc(h.x + w / 2, h.y, r, -Math.PI / 2, Math.PI / 2, false)
    } else p.absarc(h.x, h.y, h.r ?? 0.005, 0, Math.PI * 2, true)
    s.holes.push(p)
  }
  return s
}

/** Build a stamped panel. The local origin is the middle of the grasp edge (x = 0). */
export function createPlate(spec: PlateSpec, material: THREE.Material) {
  const group = new THREE.Group()
  const shape = toShape(spec)
  // top surface: triangulate, tessellate (interior vertices for embossings), displace, bend
  let g: THREE.BufferGeometry = new THREE.ShapeGeometry(shape, 10)
  g.deleteAttribute('normal')
  g = new TessellateModifier(0.0075, 7).modify(g)
  g.deleteAttribute('normal')
  g.deleteAttribute('uv')
  g = mergeVertices(g, 1e-7)
  const pos = g.attributes.position as THREE.BufferAttribute
  const v = new THREE.Vector3()
  const uv = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    deform(spec, x, y, heightAt(spec, x, y), v)
    pos.setXYZ(i, v.x, v.y, v.z)
    uv[i * 2] = x * 3
    uv[i * 2 + 1] = y * 3
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  // flip winding so the face normal points up (shape lies in x/z after the y->z swap)
  const idx = g.index!
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i + 1)
    idx.setX(i + 1, idx.getX(i + 2))
    idx.setX(i + 2, a)
  }
  g.computeVertexNormals()
  const top = new THREE.Mesh(g, material)
  group.add(top)
  // edge ribbons (outline + holes) give the sheet its thickness and a crisp highlight
  const ribbons: THREE.Vector3[] = []
  const loops = [shape.getPoints(24), ...shape.holes.map((h) => h.getPoints(16))]
  for (const loop of loops) {
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i]
      const b = loop[(i + 1) % loop.length]
      const ha = heightAt(spec, a.x, a.y)
      const hb = heightAt(spec, b.x, b.y)
      const a0 = deform(spec, a.x, a.y, ha, new THREE.Vector3())
      const a1 = deform(spec, a.x, a.y, ha - T, new THREE.Vector3())
      const b0 = deform(spec, b.x, b.y, hb, new THREE.Vector3())
      const b1 = deform(spec, b.x, b.y, hb - T, new THREE.Vector3())
      ribbons.push(a0, b0, a1, b0, b1, a1)
    }
  }
  const rg = new THREE.BufferGeometry().setFromPoints(ribbons)
  rg.computeVertexNormals()
  group.add(new THREE.Mesh(rg, material))
  if (spec.flange) {
    const f = spec.flange
    const fl = new THREE.Mesh(new THREE.BoxGeometry(f.x1 - f.x0, f.h, T), material)
    fl.position.set((f.x0 + f.x1) / 2, -f.h / 2, f.y)
    group.add(fl)
  }
  // AI-view mask + outline (hidden by default)
  const maskMat = new THREE.MeshBasicMaterial({ color: '#2dd4bf', transparent: true, opacity: 0.0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
  const mask = new THREE.Mesh(g, maskMat)
  mask.renderOrder = 4
  mask.visible = false
  const outlinePts: THREE.Vector3[] = []
  const ol = shape.getPoints(24)
  for (let i = 0; i < ol.length; i++) {
    const a = ol[i]
    const b = ol[(i + 1) % ol.length]
    outlinePts.push(deform(spec, a.x, a.y, heightAt(spec, a.x, a.y) + 0.002, new THREE.Vector3()), deform(spec, b.x, b.y, heightAt(spec, b.x, b.y) + 0.002, new THREE.Vector3()))
  }
  // depth-tested: drawn through the crate wall it made a plate already in the crate look as if it hung through the
  // wall (and the head camera does not see through walls either: that is the blind spot)
  const outline = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(outlinePts), new THREE.LineBasicMaterial({ color: '#5eead4', transparent: true, opacity: 0.95 }))
  outline.renderOrder = 5
  outline.visible = false
  group.add(mask, outline)
  return { group, mask, outline, maskMat }
}
export type Plate = ReturnType<typeof createPlate>

// ───────────────────────── crate (KLT) ─────────────────────────
function createCrate() {
  const { w, d, h } = CELL.crate
  const wall = 0.012
  const mat = new THREE.MeshStandardMaterial({ color: '#7895a1', roughness: 0.72, metalness: 0.02 })
  const dark = new THREE.MeshStandardMaterial({ color: '#5d7680', roughness: 0.8 })
  const g = new THREE.Group()
  const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number, m: THREE.Material = mat) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m)
    b.position.set(x, y, z)
    g.add(b)
    return b
  }
  box(w - 0.02, wall, d - 0.02, 0, wall / 2, 0) // floor
  box(w, h, wall, 0, h / 2, -d / 2 + wall / 2) // near long wall
  box(w, h, wall, 0, h / 2, d / 2 - wall / 2) // far long wall
  // short walls with hand-grip cut-outs
  const sw = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(d / 2, h), new THREE.Vector2(-d / 2, h)])
  const grip = new THREE.Path()
  grip.absarc(-0.05, h - 0.045, 0.018, Math.PI / 2, (Math.PI * 3) / 2, false)
  grip.absarc(0.05, h - 0.045, 0.018, -Math.PI / 2, Math.PI / 2, false)
  sw.holes.push(grip)
  const swg = new THREE.ExtrudeGeometry(sw, { depth: wall, bevelEnabled: false })
  for (const sx of [-1, 1]) {
    const m = new THREE.Mesh(swg, mat)
    m.rotation.y = Math.PI / 2
    m.position.set(sx * (w / 2) - (sx > 0 ? wall : 0), 0, 0)
    g.add(m)
  }
  // rim lip and ribs (outside)
  box(w + 0.012, 0.012, 0.016, 0, h - 0.006, -d / 2 - 0.002)
  box(w + 0.012, 0.012, 0.016, 0, h - 0.006, d / 2 + 0.002)
  box(0.016, 0.012, d + 0.012, -w / 2 - 0.002, h - 0.006, 0)
  box(0.016, 0.012, d + 0.012, w / 2 + 0.002, h - 0.006, 0)
  box(w + 0.004, 0.01, 0.008, 0, 0.03, -d / 2 - 0.003, dark)
  box(w + 0.004, 0.01, 0.008, 0, h - 0.05, -d / 2 - 0.003, dark)
  const rib = new THREE.BoxGeometry(0.008, h - 0.04, 0.01)
  const ribs = new THREE.InstancedMesh(rib, dark, 22)
  const m4 = new THREE.Matrix4()
  for (let i = 0; i < 11; i++) {
    const x = -w / 2 + 0.03 + (i * (w - 0.06)) / 10
    m4.makeTranslation(x, h / 2 - 0.01, -d / 2 - 0.004)
    ribs.setMatrixAt(i, m4)
    m4.makeTranslation(x, h / 2 - 0.01, d / 2 + 0.004)
    ribs.setMatrixAt(11 + i, m4)
  }
  g.add(ribs)
  g.position.set(CELL.crate.x, CELL.tableY, CELL.crate.z)
  return g
}

// ───────────────────────── table (aluminium slot profile) ─────────────────────────
function slotProfile(size = 0.04) {
  const s = size / 2
  const n = 0.004 // slot half width
  const dpt = 0.006
  const pts: [number, number][] = []
  const side = (ax: number, ay: number, bx: number, by: number, nx: number, ny: number) => {
    const mx = (ax + bx) / 2
    const my = (ay + by) / 2
    const tx = (bx - ax) / size
    const ty = (by - ay) / size
    pts.push([ax, ay], [mx - tx * n, my - ty * n], [mx - tx * n - nx * dpt, my - ty * n - ny * dpt], [mx + tx * n - nx * dpt, my + ty * n - ny * dpt], [mx + tx * n, my + ty * n])
  }
  side(-s, -s, s, -s, 0, -1)
  side(s, -s, s, s, 1, 0)
  side(s, s, -s, s, 0, 1)
  side(-s, s, -s, -s, -1, 0)
  return new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)))
}
function createTable() {
  const g = new THREE.Group()
  const { tableY, tableFront, tableDepth, tableWidth } = CELL
  const alu = new THREE.MeshStandardMaterial({ color: '#a7b0b8', metalness: 0.85, roughness: 0.32 })
  const topMat = new THREE.MeshStandardMaterial({ map: laminateTex(), roughness: 0.74, metalness: 0 })
  const edgeMat = new THREE.MeshStandardMaterial({ color: '#3a4046', roughness: 0.5 })
  const th = 0.028
  const cz = tableFront + tableDepth / 2
  const top = new THREE.Mesh(new THREE.BoxGeometry(tableWidth, th, tableDepth), [edgeMat, edgeMat, topMat, edgeMat, edgeMat, edgeMat])
  top.position.set(0, tableY - th / 2, cz)
  g.add(top)
  const profile = new THREE.ExtrudeGeometry(slotProfile(), { depth: 1, bevelEnabled: false, curveSegments: 1 })
  profile.rotateX(-Math.PI / 2) // extrude along +y
  const legH = tableY - th
  for (const sx of [-1, 1])
    for (const z of [tableFront + 0.05, tableFront + tableDepth - 0.05]) {
      const leg = new THREE.Mesh(profile, alu)
      leg.scale.set(1, legH, 1)
      leg.position.set(sx * (tableWidth / 2 - 0.05), 0, z)
      g.add(leg)
    }
  const rail = (len: number, x: number, y: number, z: number, alongX: boolean) => {
    const r = new THREE.Mesh(profile, alu)
    r.scale.set(1, len, 1)
    if (alongX) r.rotation.z = -Math.PI / 2
    else r.rotation.x = Math.PI / 2
    r.position.set(x, y, z)
    g.add(r)
  }
  rail(tableWidth - 0.1, -(tableWidth / 2 - 0.05), 0.12, tableFront + 0.05, true)
  rail(tableWidth - 0.1, -(tableWidth / 2 - 0.05), 0.12, tableFront + tableDepth - 0.05, true)
  rail(tableDepth - 0.1, -(tableWidth / 2 - 0.05), 0.12, tableFront + 0.05, false)
  rail(tableDepth - 0.1, tableWidth / 2 - 0.05, 0.12, tableFront + 0.05, false)
  return g
}

// ───────────────────────── fixture stand + hall ─────────────────────────
function createFixture() {
  const g = new THREE.Group()
  const steel = new THREE.MeshStandardMaterial({ color: '#2a3238', roughness: 0.55, metalness: 0.5 })
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.012, 0.62), new THREE.MeshStandardMaterial({ color: '#1a2026', roughness: 0.6, metalness: 0.4 }))
  plate.position.set(0, 0.006, -0.12)
  g.add(plate)
  const hatch = hatchTex()
  hatch.repeat.set(6, 1)
  const hm = new THREE.MeshBasicMaterial({ map: hatch, transparent: true, opacity: 0.75 })
  for (const [w, x, z, r] of [[0.7, 0, 0.19, 0], [0.7, 0, -0.43, 0], [0.62, -0.35, -0.12, Math.PI / 2], [0.62, 0.35, -0.12, Math.PI / 2]] as const) {
    const s = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.035), hm)
    s.rotation.set(-Math.PI / 2, 0, r)
    s.position.set(x, 0.0135, z)
    g.add(s)
  }
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.05, 0.06), steel)
  post.position.set(0, 0.525, -0.38)
  g.add(post)
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.28), steel)
  arm.position.set(0, 0.74, -0.25)
  g.add(arm)
  const foot = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.03, 0.08), steel)
  foot.position.set(0, 0.03, -0.38)
  g.add(foot)
  return g
}
function createHall() {
  const g = new THREE.Group()
  // emissive ceiling strips (bloom) and faint back wall panels
  const strip = glowMaterial('#ffe9d6', 1.6)
  for (let i = 0; i < 5; i++) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, 4.2), strip)
    s.position.set(-2.4 + i * 1.2, 3.4, 0.4)
    g.add(s)
  }
  const wallMat = new THREE.MeshStandardMaterial({ color: '#0d1318', roughness: 0.9, metalness: 0.1 })
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(14, 5), wallMat)
  wall.position.set(0, 2.5, -2.6)
  g.add(wall)
  const lines = new THREE.Group()
  const lm = new THREE.LineBasicMaterial({ color: '#1b252d', transparent: true, opacity: 0.9 })
  for (let x = -7; x <= 7; x += 0.7) lines.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x, 0, -2.59), new THREE.Vector3(x, 5, -2.59)]), lm))
  g.add(lines)
  // (the orange emissive accent line that ran along this wall is gone: it read as a stray slash across the
  // scene and as a coloured glow, which the design rules exclude)
  // safety-zone floor tape around the cell
  const hatch = hatchTex()
  hatch.repeat.set(30, 1)
  const hm = new THREE.MeshBasicMaterial({ map: hatch, transparent: true, opacity: 0.45 })
  for (const [w, x, z, r] of [[2.4, 0, 1.25, 0], [2.4, 0, -0.95, 0], [2.2, -1.2, 0.15, Math.PI / 2], [2.2, 1.2, 0.15, Math.PI / 2]] as const) {
    const s = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.05), hm)
    s.rotation.set(-Math.PI / 2, 0, r)
    s.position.set(x, 0.003, z)
    g.add(s)
  }
  return g
}

export function createSheetMetalMaterial() {
  return new THREE.MeshPhysicalMaterial({
    // satin galvanised steel like the real head-camera frames; the former mirror finish (metalness 0.92 /
    // roughness 0.36) made the stamped relief read as crumpled foil at close range (audit P2-4)
    color: '#b4bcc3', metalness: 0.6, roughness: 0.5, roughnessMap: brushedTex(), clearcoat: 0.05, clearcoatRoughness: 0.6,
    envMapIntensity: 0.7, side: THREE.DoubleSide,
  })
}

/** Build the whole cell and add it to the scene. */
export function createCell(scene: THREE.Scene) {
  const group = new THREE.Group()
  group.name = 'uc01-cell'
  const table = createTable()
  const crate = createCrate()
  const fixture = createFixture()
  const hall = createHall()
  const metal = createSheetMetalMaterial()
  const plateA = createPlate(PLATE_A, metal)
  const plateB = createPlate(PLATE_B, metal)
  group.add(table, crate, fixture, hall, plateA.group, plateB.group)
  // key spot over the work area ("cold open" light)
  const spot = new THREE.SpotLight('#fff1e2', 3, 4, 0.45, 0.65, 1.3)
  spot.position.set(0.15, 2.6, 0.45)
  spot.target.position.set(-0.08, CELL.tableY, 0.32)
  group.add(spot, spot.target)
  scene.add(group)
  return { group, table, crate, fixture, hall, plates: [plateA, plateB] as const, spot, metal }
}
export type Cell = ReturnType<typeof createCell>
