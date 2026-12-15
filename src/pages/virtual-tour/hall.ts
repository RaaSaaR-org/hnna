/**
 * The reconstructed Halle 10 (hall-10.glb: TSDF-fused geometry from the ZeMA tour panoramas, baked photo texture,
 * meshopt-compressed, GL frame) plus the G1 station props that were modelled in addition.
 *
 * Hall material: the glTF's unlit material, patched once (onBeforeCompile) for
 *   - cut boxes: geometry that is gone today (VADER cell, tool cabinet) and the space the station props occupy,
 *   - a roof clip for the top view,
 *   - the "reconstruction" reveal of the intro: a thin orange ring sweeps out from the station, behind it the photo
 *     texture, ahead of it a dim measurement grid. The top view reuses it as a blueprint: the ring closes in on
 *     the station, the rest of the hall turns into the dark grid.
 */
import { THREE } from '../../shared/three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { CUT_BOXES_W, gl } from './data'

export const MAX_CUTS = 4

export function createHallUniforms() {
  return {
    uCutInv: { value: Array.from({ length: MAX_CUTS }, () => new THREE.Matrix4()) },
    uCutCount: { value: 0 },
    uClipY: { value: 1000 },
    uRevealOn: { value: 0 },
    uReveal: { value: 0 },
    uRevealC: { value: new THREE.Vector2() },
    /** world-space focus: the hall darkens with distance from the robot (x: start, y: end radius, z: min factor) */
    uFocusC: { value: new THREE.Vector2() },
    uFocus: { value: new THREE.Vector3(4, 18, 0.26) },
    /** clear zone around the station (x, z centre, radius, dithered edge band, m): earlier-state objects hidden, floor kept */
    uClear: { value: new THREE.Vector4(0, 0, 0, 1) },
    /** 1: output height above the floor (r = y / 4 m) instead of colour, for the top-down locator */
    uHeightMode: { value: 0 },
  }
}
export type HallUniforms = ReturnType<typeof createHallUniforms>

/** World (GL) box -> inverse matrix mapping it to the unit cube [-1, 1]^3. */
function boxInv(center: THREE.Vector3, half: THREE.Vector3, rotY = 0) {
  const m = new THREE.Matrix4().compose(center, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY), half)
  return m.invert()
}

export function setCuts(u: HallUniforms, extra: { center: THREE.Vector3; half: THREE.Vector3; rotY: number }[]) {
  const boxes = CUT_BOXES_W.map((b) => {
    const a = gl([b.x[0], b.y[0], b.z[0]])
    const c = gl([b.x[1], b.y[1], b.z[1]])
    const min = new THREE.Vector3(Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.min(a[2], c[2]))
    const max = new THREE.Vector3(Math.max(a[0], c[0]), Math.max(a[1], c[1]), Math.max(a[2], c[2]))
    return { center: min.clone().add(max).multiplyScalar(0.5), half: max.clone().sub(min).multiplyScalar(0.5), rotY: 0 }
  })
  const all = [...boxes, ...extra].slice(0, MAX_CUTS)
  all.forEach((b, i) => u.uCutInv.value[i].copy(boxInv(b.center, b.half, b.rotY)))
  u.uCutCount.value = all.length
}

function patchHallMaterial(m: THREE.MeshBasicMaterial, u: HallUniforms) {
  m.toneMapped = false // photo texture: show it as captured, no filmic curve
  m.side = THREE.DoubleSide
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHallW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvHallW = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vHallW;
        uniform mat4 uCutInv[${MAX_CUTS}];
        uniform int uCutCount;
        uniform float uClipY;
        uniform float uRevealOn;
        uniform float uReveal;
        uniform vec2 uRevealC;
        uniform vec2 uFocusC;
        uniform vec3 uFocus;
        uniform float uHeightMode;
        uniform vec4 uClear;
        float hallHash(vec3 p) { return fract(sin(dot(floor(p * 18.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453); }`,
      )
      .replace(
        'void main() {',
        `void main() {
        // face normal from screen derivatives, taken before any discard (derivatives need the whole pixel quad)
        vec3 nFace = normalize(cross(dFdx(vHallW), dFdy(vHallW)));
        if (vHallW.y > uClipY) discard;
        float dClear = length(vHallW.xz - uClear.xy);
        // clear zone: the earlier state's objects go, and so do their steep faces at floor level (the bottom rim
        // of a box that a height test alone leaves behind reads as a black outline on the floor). The rims are cut
        // hard and a little wider than the zone: dithered, they would read as dashes
        if (vHallW.y <= 0.12 && abs(nFace.y) < 0.6 && dClear < uClear.z + 0.6) discard;
        if (dClear < uClear.z && vHallW.y > 0.12) {
          float edge = (dClear - (uClear.z - uClear.w)) / uClear.w;
          if (edge < 0.0 || hallHash(vHallW) > edge) discard;
        }
        for (int k = 0; k < ${MAX_CUTS}; k++) {
          if (k >= uCutCount) break;
          vec3 q = (uCutInv[k] * vec4(vHallW, 1.0)).xyz;
          if (all(lessThan(abs(q), vec3(1.0)))) discard;
        }`,
      )
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
        if (uHeightMode > 0.5) gl_FragColor = vec4(vec3(clamp(vHallW.y / 4.0, 0.0, 1.0)), 1.0);`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float fall = smoothstep(uFocus.x, uFocus.y, length(vHallW.xz - uFocusC));
        float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(luma), fall * 0.65) * mix(1.0, uFocus.z, fall);
        if (uRevealOn > 0.0) {
          float dR = length(vHallW.xz - uRevealC);
          // hard front: behind it the photo texture, ahead of it the dark grid (no soft band)
          float ahead = step(uReveal, dR);
          vec3 nW = nFace;
          // ahead of the ring: near-black with a 1 m measurement grid (x / z lines only, so the floor plane at
          // y = 0 does not light up as a flat sheet); screen-constant line width
          vec2 gq = vHallW.xz;
          vec2 g2 = abs(fract(gq + 0.5) - 0.5) / max(fwidth(gq), vec2(1e-4));
          float gridL = 1.0 - min(min(g2.x, g2.y), 1.0);
          // teal #2dd4bf in linear RGB
          vec3 dimC = diffuseColor.rgb * 0.06 + vec3(0.0262, 0.6584, 0.521) * gridL * 0.3;
          diffuseColor.rgb = mix(diffuseColor.rgb, dimC, ahead * uRevealOn);
          float rw = fwidth(dR);
          // the ring is drawn on floor-like surfaces only: on a wall facing the centre the whole wall would light up
          float ring = (1.0 - smoothstep(0.03 + rw, 0.03 + 2.0 * rw, abs(dR - uReveal))) * step(0.65, abs(nW.y));
          // brand orange #ff6700 in linear RGB
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.1356, 0.0), ring * uRevealOn);
        }`,
      )
  }
  m.customProgramCacheKey = () => 'hnna-vt-hall'
}

export interface Hall {
  root: THREE.Group
  meshes: THREE.Mesh[]
  uniforms: HallUniforms
}

export async function loadHall(bytes: Promise<ArrayBuffer>): Promise<Hall> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  const gltf = await loader.parseAsync(await bytes, '')
  const uniforms = createHallUniforms()
  const meshes: THREE.Mesh[] = []
  gltf.scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    meshes.push(o)
    const mats = Array.isArray(o.material) ? o.material : [o.material]
    for (const m of mats) {
      if (m instanceof THREE.MeshBasicMaterial) {
        if (m.map) {
          m.map.anisotropy = 4
          m.map.colorSpace = THREE.SRGBColorSpace
        }
        patchHallMaterial(m, uniforms)
      }
    }
    o.frustumCulled = true
  })
  const root = new THREE.Group()
  root.name = 'hall-10'
  root.add(gltf.scene)
  return { root, meshes, uniforms }
}

/**
 * Stray-fragment filter (runs once after loading, the GLB stays untouched). The fused mesh has thin, floating pieces
 * where the panoramas disagree about depth: torn sheets that hover in the aisle. Hidden here:
 *   - connected pieces smaller than `minArea` m²,
 *   - floating pieces (lowest point above `floatY`) smaller than `floatArea` m², or flat ones (less than `flatH` m
 *     tall) of any size: hovering sheets, nothing in a hall floats,
 *   - stretched triangles (longest edge above `maxEdge` m) in the object layers,
 *   - near the station (piece centre within `nearR` m of `centre`), pieces smaller than `nearArea` m²: there the
 *     camera is close and the tour shows an earlier state anyway.
 * The coarse floor/wall shell (material *_p03_*) is never filtered. `debug` keeps everything and tints what would go.
 */
export interface CleanOptions {
  minArea: number
  floatArea: number
  floatY: number
  maxEdge: number
  flatH: number
  nearR: number
  nearArea: number
  centre?: [number, number]
  debug?: boolean
}
export const CLEAN_DEFAULT: CleanOptions = { minArea: 1.2, floatArea: 14, floatY: 0.22, maxEdge: 0.7, flatH: 0.7, nearR: 7, nearArea: 4.5 }

export function cleanHall(hall: Hall, opt: CleanOptions = CLEAN_DEFAULT) {
  hall.root.updateMatrixWorld(true)
  let total = 0
  let removed = 0
  const v = new THREE.Vector3()
  for (const mesh of hall.meshes) {
    const g = mesh.geometry as THREE.BufferGeometry
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material
    if (!g.index) continue
    const orig: THREE.BufferAttribute = (g.userData.origIndex ??= g.index.clone())
    if (/_p03_/.test(mat.name)) {
      total += orig.count / 3
      continue
    }
    const pos = g.attributes.position
    const nv = pos.count
    const W = new Float32Array(nv * 3)
    for (let i = 0; i < nv; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
      W[3 * i] = v.x
      W[3 * i + 1] = v.y
      W[3 * i + 2] = v.z
    }
    // weld vertices split at texture seams (1 cm), then union-find over triangles
    const keyOf = new Map<string, number>()
    const weld = new Int32Array(nv)
    for (let i = 0; i < nv; i++) {
      const k = `${Math.round(W[3 * i] * 100)},${Math.round(W[3 * i + 1] * 100)},${Math.round(W[3 * i + 2] * 100)}`
      let w = keyOf.get(k)
      if (w === undefined) keyOf.set(k, (w = i))
      weld[i] = w
    }
    const par = new Int32Array(nv)
    for (let i = 0; i < nv; i++) par[i] = i
    const find = (x: number) => {
      while (par[x] !== x) x = par[x] = par[par[x]]
      return x
    }
    const idx = orig.array as ArrayLike<number>
    const nt = orig.count / 3
    total += nt
    for (let t = 0; t < nt; t++) {
      const a = find(weld[idx[3 * t]]), b = find(weld[idx[3 * t + 1]]), c = find(weld[idx[3 * t + 2]])
      if (a !== b) par[a] = b
      const b2 = find(b)
      if (c !== b2) par[c] = b2
    }
    const area = new Map<number, number>()
    const minY = new Map<number, number>()
    const maxY = new Map<number, number>()
    const cen = new Map<number, [number, number]>()
    const triArea = new Float32Array(nt)
    const triEdge = new Float32Array(nt)
    for (let t = 0; t < nt; t++) {
      const ia = idx[3 * t] * 3, ib = idx[3 * t + 1] * 3, ic = idx[3 * t + 2] * 3
      const bx = W[ib] - W[ia], by = W[ib + 1] - W[ia + 1], bz = W[ib + 2] - W[ia + 2]
      const cx = W[ic] - W[ia], cy = W[ic + 1] - W[ia + 1], cz = W[ic + 2] - W[ia + 2]
      const dx = W[ic] - W[ib], dy = W[ic + 1] - W[ib + 1], dz = W[ic + 2] - W[ib + 2]
      triArea[t] = Math.hypot(by * cz - bz * cy, bz * cx - bx * cz, bx * cy - by * cx) / 2
      triEdge[t] = Math.sqrt(Math.max(bx * bx + by * by + bz * bz, cx * cx + cy * cy + cz * cz, dx * dx + dy * dy + dz * dz))
      const r = find(weld[idx[3 * t]])
      area.set(r, (area.get(r) ?? 0) + triArea[t])
      const y = Math.min(W[ia + 1], W[ib + 1], W[ic + 1])
      minY.set(r, Math.min(minY.get(r) ?? 1e9, y))
      maxY.set(r, Math.max(maxY.get(r) ?? -1e9, W[ia + 1], W[ib + 1], W[ic + 1]))
      const cc = cen.get(r) ?? [0, 0]
      cc[0] += W[ia] * triArea[t]
      cc[1] += W[ia + 2] * triArea[t]
      cen.set(r, cc)
    }
    const keep: number[] = []
    const drop: number[] = []
    for (let t = 0; t < nt; t++) {
      const r = find(weld[idx[3 * t]])
      const A = area.get(r)!
      const lo = minY.get(r)!
      const floating = lo > opt.floatY && (A < opt.floatArea || maxY.get(r)! - lo < opt.flatH)
      const cc = cen.get(r)!
      const near = !!opt.centre && Math.hypot(cc[0] / (A || 1) - opt.centre[0], cc[1] / (A || 1) - opt.centre[1]) < opt.nearR
      const bad = A < (near ? opt.nearArea : opt.minArea) || floating || triEdge[t] > opt.maxEdge
      const dst = bad ? drop : keep
      dst.push(idx[3 * t], idx[3 * t + 1], idx[3 * t + 2])
    }
    removed += drop.length / 3
    g.userData.dropIndex = drop
    g.setIndex(opt.debug ? Array.from(idx) : keep)
    // debug: the dropped triangles again, tinted, on top
    const old = mesh.getObjectByName('hall-dropped')
    if (old) mesh.remove(old)
    if (opt.debug && drop.length) {
      const dg = new THREE.BufferGeometry()
      dg.setAttribute('position', pos)
      dg.setIndex(drop)
      const dm = new THREE.Mesh(dg, new THREE.MeshBasicMaterial({ color: '#ff2040', transparent: true, opacity: 0.6, depthTest: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }))
      dm.name = 'hall-dropped'
      mesh.add(dm)
    }
  }
  return { total, removed }
}

/**
 * The G1 station today (stations.json, from a hand-held video): gantry with harness, yellow mat, four posts with red
 * belts, open towards the aisle. Simplified shapes, local frame = robot root (faces +Z, robot's left = +X).
 */
/** top of the yellow mat (m): sits above the reconstruction's floor noise; the robot stands on it */
export const MAT_TOP = 0.032

export function createStationProps() {
  const g = new THREE.Group()
  g.name = 'g1-station'
  const black = new THREE.MeshStandardMaterial({ color: '#141619', roughness: 0.55, metalness: 0.35 })
  const yellow = new THREE.MeshStandardMaterial({ color: '#e3b21c', roughness: 0.82, metalness: 0 })
  const chrome = new THREE.MeshStandardMaterial({ color: '#c9ced3', roughness: 0.22, metalness: 0.95 })
  const red = new THREE.MeshStandardMaterial({ color: '#c8161d', roughness: 0.6, metalness: 0, side: THREE.DoubleSide })
  const amber = new THREE.MeshStandardMaterial({ color: '#d8a516', roughness: 0.5, metalness: 0.1 })
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m)
    mesh.position.set(x, y, z)
    g.add(mesh)
    return mesh
  }
  // mat (1.3 x 1.5 m) in a black base frame
  const MW = 1.3, MD = 1.5
  box(MW, MAT_TOP, MD, yellow, 0, MAT_TOP / 2, -0.1)
  box(MW + 0.12, 0.05, 0.06, black, 0, 0.025, -0.1 - MD / 2 - 0.03)
  box(MW + 0.12, 0.05, 0.06, black, 0, 0.025, -0.1 + MD / 2 + 0.03)
  box(0.06, 0.05, MD, black, -MW / 2 - 0.03, 0.025, -0.1)
  box(0.06, 0.05, MD, black, MW / 2 + 0.03, 0.025, -0.1)
  // gantry (as in the hand-held video / Isaac scene): one upright behind the robot on its left, an arm over its head,
  // red ring hook, a triangular harness frame and two straps down to the shoulders
  const H = 2.5
  const UX = 0.62, UZ = -0.66
  box(0.1, H, 0.1, black, UX, H / 2, UZ)
  box(0.34, 0.06, 0.34, black, UX, 0.03, UZ)
  box(UX + 0.06, 0.09, 0.09, black, UX / 2 - 0.02, H - 0.05, UZ)
  box(0.09, 0.09, Math.abs(UZ) + 0.05, black, 0, H - 0.05, UZ / 2 + 0.02)
  box(0.2, 0.24, 0.06, amber, UX, H - 0.3, UZ + 0.08)
  const hook = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.014, 10, 28), red)
  hook.position.set(0, H - 0.2, -0.03)
  g.add(hook)
  const strap = (a: THREE.Vector3, b: THREE.Vector3, w = 0.03) => {
    const len = a.distanceTo(b)
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, len, 0.012), black)
    m.position.copy(a).add(b).multiplyScalar(0.5)
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())
    g.add(m)
  }
  strap(new THREE.Vector3(0, H - 0.05, -0.03), new THREE.Vector3(0, H - 0.14, -0.03), 0.025)
  const apex = new THREE.Vector3(0, H - 0.27, -0.03)
  const barL = new THREE.Vector3(0.24, 2.0, -0.03)
  const barR = new THREE.Vector3(-0.24, 2.0, -0.03)
  strap(apex, barL, 0.035)
  strap(apex, barR, 0.035)
  box(0.52, 0.035, 0.035, black, 0, 2.0, -0.03)
  strap(barL, new THREE.Vector3(0.16, 1.09, -0.05), 0.04)
  strap(barR, new THREE.Vector3(-0.16, 1.09, -0.05), 0.04)
  for (const sx of [0.16, -0.16]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.008, 8, 20), chrome)
    ring.position.set(sx, 1.07, -0.05)
    g.add(ring)
  }
  // four stanchions (open front), red belts on the back and both sides
  const posts: THREE.Vector3[] = [
    new THREE.Vector3(0.95, 0, 0.85),
    new THREE.Vector3(-0.95, 0, 0.85),
    new THREE.Vector3(0.95, 0, -1.05),
    new THREE.Vector3(-0.95, 0, -1.05),
  ]
  const poleGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.92, 16)
  const capGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.08, 16)
  const baseGeo = new THREE.CylinderGeometry(0.17, 0.18, 0.025, 28)
  for (const p of posts) {
    const pole = new THREE.Mesh(poleGeo, chrome)
    pole.position.set(p.x, 0.46, p.z)
    const cap = new THREE.Mesh(capGeo, black)
    cap.position.set(p.x, 0.95, p.z)
    const base = new THREE.Mesh(baseGeo, black)
    base.position.set(p.x, 0.0125, p.z)
    g.add(pole, cap, base)
  }
  const belt = (a: THREE.Vector3, b: THREE.Vector3) => {
    const len = a.distanceTo(b)
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.05), red)
    m.position.set((a.x + b.x) / 2, 0.9, (a.z + b.z) / 2)
    m.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x)
    g.add(m)
  }
  belt(posts[2], posts[3])
  belt(posts[0], posts[2])
  belt(posts[1], posts[3])
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) o.userData.prop = true
  })
  return g
}

/**
 * Station footprint plus the open floor in front of it (local frame): reconstructed clutter from the tour's earlier
 * state (inspection table) is cut away here, as in the present-day view of the web twin, so the robot stands clear.
 */
export const STATION_CUT = { half: new THREE.Vector3(1.7, 1.36, 1.85), center: new THREE.Vector3(0, 1.42, 0.55) }
