import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { asset } from '../asset'
import {
  createLookUniforms,
  createShellMaterial,
  createHologramMaterial,
  createEdgeMaterial,
  type LookUniforms,
} from './materials'
import { dex3Grip, type Pose, type Side } from './poses'

/** Real Unitree G1 EDU (29 DoF) + 2x Dex3-1 (7 DoF each) = 43 actuated joints. Names = URDF names. */
export interface RigJoint {
  name: string
  type: string
  parent: string
  child: string
  axis: [number, number, number] | null
  lower: number | null
  upper: number | null
}
interface Binding {
  node: THREE.Object3D
  rest: THREE.Quaternion
  axis: THREE.Vector3
  lower: number
  upper: number
}
export type Look = 'silver' | 'hologram' | 'xray'

export interface RobotLoadOptions {
  /** 0..1 download progress of the GLB */
  onProgress?: (p: number) => void
  look?: Look
  /** add hologram edge lines (needed for 'hologram'/'xray' + scan transitions). default true */
  edges?: boolean
  castShadow?: boolean
  /** 'hd' = 176k-tri model (1.7 MB, desktop hero shots), 'standard' = 91k tris (1.0 MB). default 'standard' */
  quality?: RobotQuality
}
export type RobotQuality = 'hd' | 'standard'

/**
 * One parsed GLB per quality, shared by every G1 on the page: instances clone the scene graph (own nodes and
 * materials, shared BufferGeometries), so a second stage neither downloads nor re-processes the robot.
 * The GLBs already carry the final creased normals (scripts/prepare-robot-hd.mjs), meshopt-compressed.
 */
interface Template {
  scene: THREE.Object3D
  rig: RigJoint[]
  /** hologram edge lines per shell geometry, built on first use (ensureEdges) */
  edges: Map<THREE.BufferGeometry, THREE.BufferGeometry>
  geometries: Set<THREE.BufferGeometry>
}
interface TemplateEntry {
  promise: Promise<Template>
  progress: Set<(p: number) => void>
  done?: boolean
}
const templates = new Map<RobotQuality, TemplateEntry>()
let rigRequest: Promise<RigJoint[]> | null = null

/**
 * The head partial starts the model downloads before any module runs (src/partials/head.html) and leaves the
 * fetch() promises in window.__hnnaPrefetch, keyed by public path. Each one is taken once. (Not a
 * <link rel="preload" as="fetch">: WebKit never hands those to fetch() and downloads the model twice.)
 */
function takePrefetch(path: string): Promise<Response> | undefined {
  const map = (window as { __hnnaPrefetch?: Record<string, Promise<Response> | undefined> }).__hnnaPrefetch
  const p = map?.[path]
  if (p) delete map![path]
  return p
}
/** A prefetched response if it arrived ok, else one normal request. */
function fetchPublic(path: string): Promise<Response> {
  const direct = () => fetch(asset(path))
  const pre = takePrefetch(path)
  return pre ? pre.then((r) => (r.ok ? r : direct()), direct) : direct()
}
/** The whole body, reporting progress 0..1 while it streams in (approximate if the host compresses it). */
async function readBody(r: Response, onProgress: (p: number) => void): Promise<ArrayBuffer> {
  const total = Number(r.headers.get('content-length')) || 0
  if (!r.body || !total) return r.arrayBuffer()
  const reader = r.body.getReader()
  const chunks: Uint8Array[] = []
  let loaded = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    loaded += value.byteLength
    onProgress(Math.min(1, loaded / total))
  }
  const out = new Uint8Array(loaded)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.byteLength
  }
  return out.buffer
}

function loadTemplate(quality: RobotQuality, onProgress?: (p: number) => void): Promise<Template> {
  let entry = templates.get(quality)
  if (!entry) {
    const progress = new Set<(p: number) => void>()
    rigRequest ??= fetchPublic('models/g1-rig.json').then((r) => {
      if (!r.ok) throw Error('Robot rig failed to load')
      return (r.json() as Promise<{ joints: RigJoint[] }>).then((j) => j.joints)
    })
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    const file = quality === 'hd' ? 'models/g1-dex3-hd.glb' : 'models/g1-dex3.glb'
    const url = asset(file)
    const request = () =>
      loader.loadAsync(url, (e) => {
        if (e.total) progress.forEach((f) => f(e.loaded / e.total))
      })
    const pre = takePrefetch(file)
    const gltfRequest = pre
      ? pre
          .then((r) => (r.ok ? readBody(r, (p) => progress.forEach((f) => f(p))) : Promise.reject(Error(`HTTP ${r.status}`))))
          // a failed prefetch falls back to one normal request; a parse error is not retried
          .then((buf) => loader.parseAsync(buf, THREE.LoaderUtils.extractUrlBase(url)), request)
      : request()
    const promise = Promise.all([gltfRequest, rigRequest]).then(([gltf, rig]) => {
      const geometries = new Set<THREE.BufferGeometry>()
      gltf.scene.traverse((n) => {
        if (!(n instanceof THREE.Mesh)) return
        // Dex3 hand links ship indexed but are expanded to the exact non-indexed vertex order the grip fitting
        // (UC-01 replay, UC-02 Touch Test + its cache key) and scripts/measure-grips.mjs were calibrated on.
        if (n.userData.expandCorners && n.geometry.index) n.geometry = n.geometry.toNonIndexed()
        geometries.add(n.geometry)
      })
      return { scene: gltf.scene, rig, edges: new Map(), geometries }
    })
    entry = { promise, progress }
    templates.set(quality, entry)
    // a failed download may be retried by the next scene; a failed rig request too
    promise.catch(() => {
      templates.delete(quality)
      rigRequest = null
    })
    const done = () => {
      entry!.done = true
      progress.clear()
    }
    promise.then(done, done)
  }
  if (onProgress && !entry.done) entry.progress.add(onProgress)
  return entry.promise
}

const _tri = new THREE.Triangle()
const _n = new THREE.Vector3()
/**
 * Same segments, in the same order, as `new THREE.EdgesGeometry(geometry, thresholdAngle)` (1e-4 position
 * hashing, crease test against the first sibling face), with numeric instead of string keys: ~4x faster, which
 * matters because the edges are built on the first hologram frame.
 */
function edgesGeometry(geometry: THREE.BufferGeometry, thresholdAngle: number): THREE.BufferGeometry {
  const pos = geometry.getAttribute('position')
  const index = geometry.getIndex()
  const count = index ? index.count : pos.count
  // quantised position -> vertex id (EdgesGeometry hashes Math.round(v * 1e4) per component)
  const ids = new Int32Array(pos.count)
  const lookup = new Map<number, number>()
  for (let i = 0; i < pos.count; i++) {
    const x = Math.round(pos.getX(i) * 1e4) + 32768
    const y = Math.round(pos.getY(i) * 1e4) + 32768
    const z = Math.round(pos.getZ(i) * 1e4) + 32768
    if (x < 0 || y < 0 || z < 0 || x > 65535 || y > 65535 || z > 65535) return new THREE.EdgesGeometry(geometry, thresholdAngle)
    const key = (x * 65536 + y) * 65536 + z
    let id = lookup.get(key)
    if (id === undefined) lookup.set(key, (id = lookup.size))
    ids[i] = id
  }
  const stride = lookup.size
  const thresholdDot = Math.cos(THREE.MathUtils.DEG2RAD * thresholdAngle)
  const edges = new Map<number, { i0: number; i1: number; nx: number; ny: number; nz: number } | null>()
  const out: number[] = []
  const vi = [0, 0, 0]
  const h = [0, 0, 0]
  const corners = [_tri.a, _tri.b, _tri.c]
  for (let t = 0; t < count; t += 3) {
    for (let j = 0; j < 3; j++) {
      vi[j] = index ? index.getX(t + j) : t + j
      h[j] = ids[vi[j]]
    }
    if (h[0] === h[1] || h[1] === h[2] || h[2] === h[0]) continue // degenerate
    for (let j = 0; j < 3; j++) corners[j].fromBufferAttribute(pos, vi[j])
    _tri.getNormal(_n)
    for (let j = 0; j < 3; j++) {
      const k = (j + 1) % 3
      const fwd = h[j] * stride + h[k]
      const rev = h[k] * stride + h[j]
      const sibling = edges.get(rev)
      if (sibling) {
        if (_n.x * sibling.nx + _n.y * sibling.ny + _n.z * sibling.nz <= thresholdDot) {
          const a = corners[j]
          const b = corners[k]
          out.push(a.x, a.y, a.z, b.x, b.y, b.z)
        }
        edges.set(rev, null)
      } else if (!edges.has(fwd)) {
        edges.set(fwd, { i0: vi[j], i1: vi[k], nx: _n.x, ny: _n.y, nz: _n.z })
      }
    }
  }
  for (const e of edges.values()) {
    if (!e) continue
    out.push(pos.getX(e.i0), pos.getY(e.i0), pos.getZ(e.i0), pos.getX(e.i1), pos.getY(e.i1), pos.getZ(e.i1))
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3))
  return g
}

/**
 * The real G1 + Dex3 robot. `root` is Y-up, metres, faces +Z, feet on y = 0 (after ground()).
 * Move/rotate `root` to place it in your scene; never touch the inner URDF hierarchy.
 */
export class G1 {
  readonly root = new THREE.Group()
  model!: THREE.Object3D
  readonly joints = new Map<string, Binding>()
  readonly values = new Map<string, number>()
  readonly rig: RigJoint[] = []
  readonly uniforms: LookUniforms = createLookUniforms()
  readonly shells: THREE.Mesh[] = []
  readonly holos: THREE.Mesh[] = []
  readonly edges: THREE.LineSegments[] = []
  look: Look = 'silver'
  private q = new THREE.Quaternion()
  private box = new THREE.Box3()
  private template!: Template
  private shellMaterials: THREE.Material[] = []
  private edgeMaterial: THREE.ShaderMaterial | null = null

  static async load(opts: RobotLoadOptions = {}) {
    return new G1().load(opts)
  }

  async load(opts: RobotLoadOptions = {}) {
    this.template = await loadTemplate(opts.quality ?? 'standard', opts.onProgress)
    opts.onProgress?.(1)
    const rig = { joints: this.template.rig }
    this.model = this.template.scene.clone(true)
    const zUp = new THREE.Group()
    zUp.name = 'urdf-z-up'
    zUp.rotation.x = -Math.PI / 2
    zUp.add(this.model)
    const facing = new THREE.Group()
    facing.name = 'facing'
    facing.rotation.y = -Math.PI / 2 // URDF +X forward -> world +Z
    facing.add(zUp)
    this.root.name = 'G1'
    this.root.add(facing)
    this.rig.push(...rig.joints)
    for (const j of rig.joints) {
      if (!j.axis) continue
      const node = this.model.getObjectByName(j.child)
      if (!node) throw Error('Missing link ' + j.child)
      this.joints.set(j.name, {
        node,
        rest: node.quaternion.clone(),
        axis: new THREE.Vector3(...j.axis),
        lower: j.lower ?? -Math.PI,
        upper: j.upper ?? Math.PI,
      })
      this.values.set(j.name, 0)
    }
    this.applyMaterials(opts.edges ?? true, opts.castShadow ?? false)
    this.setLook(opts.look ?? 'silver')
    this.ground()
    return this
  }

  /** Joint names in URDF order (43). */
  get jointNames() {
    return [...this.joints.keys()]
  }
  limits(name: string) {
    const b = this.joints.get(name)
    return b ? { lower: b.lower, upper: b.upper } : null
  }

  /** Set one joint angle (radians, clamped to URDF limits). Call update() or setPose() afterwards for world matrices. */
  setJoint(name: string, rad: number) {
    const b = this.joints.get(name)
    if (!b) return
    const v = THREE.MathUtils.clamp(rad, b.lower, b.upper)
    this.values.set(name, v)
    b.node.quaternion.copy(b.rest).multiply(this.q.setFromAxisAngle(b.axis, v))
  }
  getJoint(name: string) {
    return this.values.get(name) ?? 0
  }
  /** Apply a (partial) pose { jointName: rad }. Unlisted joints keep their value. */
  setPose(pose: Pose) {
    for (const k in pose) this.setJoint(k, pose[k])
    this.update()
  }
  /** Snapshot of all (or selected) joint values. */
  getPose(names: Iterable<string> = this.joints.keys()): Pose {
    const o: Pose = {}
    for (const n of names) o[n] = this.getJoint(n)
    return o
  }
  /** Dex3 hand: 0 = open, 1 = closed (calibrated on a real ZeMA grasp). thumb defaults to amount. */
  grip(side: Side | 'both', amount: number, thumb = amount) {
    if (side === 'both') {
      this.setPose({ ...dex3Grip('left', amount, thumb), ...dex3Grip('right', amount, thumb) })
    } else this.setPose(dex3Grip(side, amount, thumb))
  }
  update() {
    this.root.updateMatrixWorld(true)
  }

  /** URDF link / attach point, e.g. 'left_hand_palm_link', 'd435_link' (head RGB-D), 'mid360_link' (lidar), 'head_link'. */
  link(name: string) {
    const o = this.model.getObjectByName(name)
    if (!o) throw Error('Unknown link ' + name)
    return o
  }
  palm(side: Side) {
    return this.link(`${side}_hand_palm_link`)
  }
  worldPosition(link: string, target = new THREE.Vector3()) {
    this.update()
    return this.link(link).getWorldPosition(target)
  }
  /** Put the feet on y = 0 (call again after changing leg joints if needed). */
  ground() {
    this.root.position.y = 0
    this.update()
    const box = new THREE.Box3()
      .setFromObject(this.link('left_ankle_roll_link'))
      .union(new THREE.Box3().setFromObject(this.link('right_ankle_roll_link')))
    this.root.position.y = -box.min.y
    this.update()
  }
  bounds(target = this.box) {
    this.update()
    return target.setFromObject(this.model)
  }

  /** 'silver' real robot · 'hologram' digital twin · 'xray' hologram with stronger edges. */
  setLook(look: Look) {
    this.look = look
    const holo = look !== 'silver'
    this.uniforms.uDir.value = 1
    this.uniforms.uCut.value = holo ? -100 : 100
    if (this.edgeMaterial) this.edgeMaterial.uniforms.uOpacity.value = look === 'xray' ? 0.55 : 0.16
    this.uniforms.uHoloAlpha.value = look === 'xray' ? 0.28 : 0.82
    this.syncVisibility()
  }
  /**
   * Scan transition real -> digital twin. p = 0: all silver, p = 1: all hologram.
   * A glowing seam sweeps over the body: 'down' = twin materialises from the head down, 'up' = from the feet up.
   * The cut is placed on the current pose's bounds, so call it again after pose changes (every frame while scanning).
   */
  setScan(p: number, direction: 'up' | 'down' = 'up') {
    const b = this.bounds()
    const lo = b.min.y - 0.02
    const hi = b.max.y + 0.02
    const k = THREE.MathUtils.clamp(p, 0, 1)
    if (direction === 'down') {
      this.uniforms.uDir.value = 1 // silver below the cut
      this.uniforms.uCut.value = THREE.MathUtils.lerp(hi, lo, k)
    } else {
      this.uniforms.uDir.value = -1 // silver above the cut
      this.uniforms.uCut.value = THREE.MathUtils.lerp(lo, hi, k)
    }
    this.syncVisibility(b)
  }
  setHologramColor(color: THREE.ColorRepresentation, highlight?: THREE.ColorRepresentation) {
    this.uniforms.uHolo.value.set(color)
    if (highlight) this.uniforms.uHoloHi.value.set(highlight)
  }

  /**
   * Shells, holograms and edge lines all discard in their fragment shaders on their side of the cut. When the
   * whole robot is on one side, skip the draw calls instead: all silver hides holograms and edges, all hologram
   * hides the shells. The bounds are conservative (per-mesh boxes), so nothing that would be drawn is hidden.
   */
  private syncVisibility(b?: THREE.Box3) {
    if (!this.shells.length) return
    const cut = this.uniforms.uCut.value
    const dir = this.uniforms.uDir.value
    let allSilver: boolean
    let allHolo: boolean
    if (Math.abs(cut) >= 50) {
      // setLook(): the cut is far outside any pose
      allSilver = cut * dir > 0
      allHolo = !allSilver
    } else {
      b ??= this.bounds()
      const lo = (b.min.y - cut) * dir
      const hi = (b.max.y - cut) * dir
      allSilver = lo < 0 && hi < 0 // holograms / edges discard where (y - cut) * dir < 0
      allHolo = lo > 0 && hi > 0 // shells discard where (y - cut) * dir > 0
    }
    if (!allSilver) this.ensureEdges()
    for (const h of this.holos) h.visible = !allSilver
    for (const e of this.edges) e.visible = !allSilver
    for (const m of this.shellMaterials) m.visible = !allHolo
  }

  /** Edge lines are only visible in hologram/xray looks and during scans: build them on first use. */
  private ensureEdges() {
    if (!this.edgeMaterial || this.edges.length) return
    const cache = this.template.edges
    for (const m of this.shells) {
      let g = cache.get(m.geometry)
      if (!g) cache.set(m.geometry, (g = edgesGeometry(m.geometry, 32)))
      const e = new THREE.LineSegments(g, this.edgeMaterial)
      e.name = m.name + '_edges'
      e.renderOrder = 3
      m.add(e)
      this.edges.push(e)
    }
  }

  private applyMaterials(edges: boolean, castShadow: boolean) {
    const silver = createShellMaterial(this.uniforms, 'silver')
    const dark = createShellMaterial(this.uniforms, 'dark')
    const holo = createHologramMaterial(this.uniforms)
    this.shellMaterials = [silver, dark]
    this.edgeMaterial = edges ? createEdgeMaterial(this.uniforms) : null
    const darkParts = /hand_|head_link|wrist_(pitch|yaw)|logo_link|pelvis_contour|ankle_roll/
    const meshes: THREE.Mesh[] = []
    this.model.traverse((n) => n instanceof THREE.Mesh && meshes.push(n))
    for (const m of meshes) {
      // Geometry is shared with the template; the GLB already has 50° creased normals (prepare-robot-hd.mjs),
      // so shells read as cast/painted parts while real edges stay sharp.
      m.material = darkParts.test(m.name) ? dark : silver
      m.castShadow = castShadow
      m.receiveShadow = false
      this.shells.push(m)
      const h = new THREE.Mesh(m.geometry, holo)
      h.name = m.name + '_holo'
      h.renderOrder = 2
      m.add(h)
      this.holos.push(h)
    }
  }

  /** Frees this instance's materials (and anything else attached to root). Robot geometries stay with the shared template. */
  dispose() {
    const mats = new Set<THREE.Material>()
    const shared = this.template?.geometries
    const edges = new Set<THREE.BufferGeometry>(this.template?.edges.values())
    this.root.traverse((n) => {
      if (n instanceof THREE.Mesh || n instanceof THREE.LineSegments) {
        if (!shared?.has(n.geometry) && !edges.has(n.geometry)) n.geometry.dispose()
        ;(Array.isArray(n.material) ? n.material : [n.material]).forEach((m: THREE.Material) => mats.add(m))
      }
    })
    if (this.edgeMaterial) mats.add(this.edgeMaterial)
    mats.forEach((m) => m.dispose())
    this.root.removeFromParent()
  }
}
