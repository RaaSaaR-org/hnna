/**
 * Replay of the REAL ZeMA recording (episode 236) on the G1 + Dex3, with object poses RECONSTRUCTED
 * from the measured right-palm trajectory and hand-closure signal (attach on contact, detach on open,
 * short settle drop into the crate). Pure function of time t -> scrubbing is deterministic.
 *
 * Table: its top sits at the lowest point the recorded hands reach (HAND_FLOOR), so they rest on it.
 *
 * Grasp model: each plate is held in an edge pinch, thumb on the top face, index + middle under the
 * sheet. The pinch plane is fitted to the Dex3 meshes (palm-local, see PINCH). The plates rest stably
 * on the table (and plate A across plate B: settleStable, centre of mass inside the support polygon).
 * The recorded pinch closes 6–7 cm above that rest, so before contact the incoming fingers lever the
 * plate up about its far support (fitLever: just enough that the recorded hand never passes through it).
 * After contact the recorded finger joints keep closing (to a near fist, where thumb and finger pads
 * overlap), which no sheet could allow, so the rendered fingers stop on the sheet surface (contact
 * clamp); a digit whose pad stops short of the sheet curls its distal joint until it touches. The arm,
 * wrist and thumb rotation are untouched, and the HUD closure trace still shows the measured values.
 */
import * as THREE from 'three'
import { applyEpisode, handClosure, type Episode, type G1 } from '../../shared/three'
import { CELL } from './data'
import { PLATE_A, PLATE_B, SHEET_T, deform, heightAt, insideOutline, toPlateSpace, type Cell, type PlateSpec } from './cell'

export interface GraspCycle {
  plate: number
  attach: number
  detach: number
  /** plate pose in the right-palm frame while held */
  offset: THREE.Matrix4
  release: THREE.Matrix4
  settled: THREE.Matrix4
  /** pick-up window start (s): from here the incoming fingers may lever the plate up */
  lift0: number
  lift1: number
  /** lever share 0..1 per frame from lift0 (monotone; 1 = in the pinch) */
  lever: Float32Array
  /** support point the plate pivots about while the closing pinch levers it off its rest (world) */
  pivot: THREE.Vector3
  /** world grasp point on the plate at rest */
  anchor: THREE.Vector3
  /** the same grasp point in the right-palm frame */
  grip: THREE.Vector3
}

const DROP = 0.42 // s, settle time after release
const LIFT = 6 // s before contact in which the incoming fingers may start levering the plate up
const ARRIVE = 1.0 // s, whatever the fingers have not levered yet is brought into the pinch over this time before contact
const SLIDE_OUT = 0.05 // m, it comes up with its edge this far past the fingertips, then slides into the pinch
/**
 * Offset of each plate's rest pose from where the hand pinches it: dx, dz (m) and a turn about the grasp
 * point (deg). The recorded hand sweeps through the spot where it later pinches plate A, and in the pinch
 * orientation a third of plate A would hang off the table, so it lies a little aside and turned; the
 * pick-up draws it in (headless search, scripts/measure-grips.mjs: no hand pass-through while it rests,
 * fully on the table, stable on the table and plate B).
 */
// plate A [0.06, -0.04, -35] (was [0.02, 0.1, -60], which left it half inside the crate footprint): searched
// for no crate overlap (≥ 1 cm from the rim lip), no hand pass-through while it rests, and on the table (its
// near edge may overhang the table front by a few cm, the centre of mass stays on the table)
export const REST_NUDGE: [number, number, number][] = [[0.06, -0.04, -35], [0, -0.015, 0]]
const SLIP = 0.05 // m, the released plate first slips off the finger pads (away from the hand) as it drops

/**
 * Lowest point of the recorded hands over the table during the whole of ep 236, relative to the robot root
 * (measured headless, scripts/measure-grips.mjs: HD mesh −29.0 mm, standard mesh −28.4 mm, right palm at
 * t = 1.27 s). The table top goes there, so the hands rest on it and never sink in.
 */
const HAND_FLOOR = -0.0291
/** Ground the robot on its own recorded legs (t = 0) and put the table top at the hand floor. Call before createCell(). */
export function calibrateCell(robot: G1, ep: Episode) {
  applyEpisode(robot, ep, 0)
  robot.ground()
  CELL.tableY = robot.root.position.y + HAND_FLOOR
}

function anchorLocal(spec: PlateSpec) {
  // deformed middle of the grasp edge (x = 0, y = 0) in plate-group space
  const R = spec.bend ?? 0
  if (!R) return new THREE.Vector3(0, 0, 0)
  const xc = 0.17
  const a = -xc / R
  return new THREE.Vector3(xc + R * Math.sin(a), R * Math.cos(a) - R, 0)
}

/**
 * Pinch plane per grasp cycle in the right_hand_palm_link frame, fitted offline against the Dex3 meshes
 * (headless search over plane normal, edge direction and grasp depth). Constraints: at every held frame
 * the thumb (from above) and index + middle (from below) still reach the sheet, the palm stays clear of
 * it, and where the hand closes on it the plate lies on the table (plate B, 6° on its flange) or leans
 * across plate B (plate A, 20°). n points from the thumb side to the finger side, e runs from the edge
 * into the plate, `depth` = how far the pads overlap the sheet (m, measured from PINCH_REF along e).
 */
const PINCH = [
  { n: [0.7566, -0.0125, -0.6537], e: [-0.2502, 0.9182, -0.3072], depth: 0.02 },
  { n: [0.3192, -0.8435, -0.4319], e: [0.9477, 0.2841, 0.1455], depth: 0.012 },
] as const
/** where thumb and index pads meet when the recorded hand is fully closed (palm frame, m) */
const PINCH_REF = new THREE.Vector3(0.098, 0.046, -0.02)
const CONTACT_TOL = 0.0002 // m, allowed finger/sheet overlap after the clamp
/** a digit that stops short of the sheet during a firm hold may curl its distal joint up to this share of the recorded angle (URDF limits still apply) */
const EXTEND_MAX = 2.2

type Chain = 'thumb' | 'index' | 'middle'
const CHAINS: Chain[] = ['thumb', 'index', 'middle']
/** flexion joints of each digit (thumb_0 = rotation is never touched) */
const FLEX: Record<Chain, string[]> = {
  thumb: ['right_hand_thumb_1_joint', 'right_hand_thumb_2_joint'],
  index: ['right_hand_index_0_joint', 'right_hand_index_1_joint'],
  middle: ['right_hand_middle_0_joint', 'right_hand_middle_1_joint'],
}
interface Probe {
  mesh: THREE.Object3D
  /** subsampled mesh-local vertices (v: fitting, vc: coarser, for the per-frame contact clamp) */
  v: Float32Array
  vc: Float32Array
  /** mesh-local bounding sphere */
  c: THREE.Vector3
  r: number
  /** +1 = thumb side (above the top face), -1 = finger side (below the bottom face) */
  side: 1 | -1
  chain: Chain | null
}

/** convex hull of points in the xz plane (monotone chain) */
function hull2(pts: THREE.Vector3[]) {
  const P = pts.slice().sort((a, b) => a.x - b.x || a.z - b.z)
  if (P.length < 3) return P
  const cr = (o: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x)
  const lo: THREE.Vector3[] = []
  const up: THREE.Vector3[] = []
  for (const p of P) {
    while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop()
    lo.push(p)
  }
  for (const p of P.reverse()) {
    while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop()
    up.push(p)
  }
  return lo.slice(0, -1).concat(up.slice(0, -1))
}
/** how far point c lies outside a CCW xz hull (d > 0 outside), with the edge (a, b) or single point a it lies beyond */
function outside2(hull: THREE.Vector3[], c: THREE.Vector3): { d: number; a: THREE.Vector3; b: THREE.Vector3 | null } {
  if (hull.length === 1) return { d: Math.hypot(c.x - hull[0].x, c.z - hull[0].z), a: hull[0], b: null }
  if (hull.length === 2) return { d: 1, a: hull[0], b: hull[1] }
  let best = { d: -Infinity, a: hull[0], b: hull[1] as THREE.Vector3 | null }
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i]
    const b = hull[(i + 1) % hull.length]
    const ex = b.x - a.x
    const ez = b.z - a.z
    const d = -(ex * (c.z - a.z) - ez * (c.x - a.x)) / Math.hypot(ex, ez)
    if (d > best.d) best = { d, a, b }
  }
  return best
}

/**
 * Fitted grasp cycles + rest poses per recording. They depend only on the episode and the robot model, so the
 * second Replay that "How it works" builds reuses the lab's fit: refitting (fitLever / handPierce) was the
 * ~130 ms long task about 3.6 s after load, while the presenter scrolls towards that section.
 */
const FITS = new WeakMap<Episode, { cycles: GraspCycle[]; rest: THREE.Matrix4[] }>()
const cloneCycle = (c: GraspCycle): GraspCycle => ({
  ...c,
  offset: c.offset.clone(),
  release: c.release.clone(),
  settled: c.settled.clone(),
  lever: c.lever.slice(),
  pivot: c.pivot.clone(),
  anchor: c.anchor.clone(),
  grip: c.grip.clone(),
})

export class Replay {
  readonly fps: number
  readonly duration: number
  /** world position of the right palm for every recorded frame */
  readonly palm: THREE.Vector3[] = []
  readonly palmL: THREE.Vector3[] = []
  /** world matrix of the right palm for every recorded frame */
  private palmM: THREE.Matrix4[] = []
  /** palm speed m/s per frame */
  readonly speed: number[] = []
  /** right-hand closure 0..1 per frame (measured) */
  readonly closure: number[] = []
  readonly cycles: GraspCycle[] = []
  readonly rest: THREE.Matrix4[] = []
  /** per frame and digit (thumb, index, middle): rendered share of the measured flexion (1 = as recorded, <1 stopped on the sheet, >1 closed onto it) */
  private clamp: Float32Array
  /** extra curl of each digit's distal joint while firmly holding (1 = none) */
  private clampD: Float32Array
  private specs = [PLATE_A, PLATE_B]
  private clampTodo: Uint8Array
  private probes: Probe[] = []
  private recorded = new Map<string, number>()
  /**
   * per frame: in-plane swing (rad) of the carried plate about the pinch axis (the line between thumb and finger
   * pads, perpendicular to the sheet), so the reconstructed plate clears the crate walls while it is carried over the
   * rim instead of passing through the near wall. A pinched sheet pivots about exactly this axis; the hand is untouched.
   */
  private swing = new Float32Array(0)
  private pinchN = PINCH.map((p) => new THREE.Vector3(...p.n).normalize())
  /** plate-local test points per plate: outline loops (mid-plane, 1 cm steps) + a 2 cm interior grid */
  private probesW: { loops: THREE.Vector3[][]; grid: THREE.Vector3[] }[] = []
  private wv = new THREE.Vector3()
  private wv2 = new THREE.Vector3()
  private m = new THREE.Matrix4()
  private m2 = new THREE.Matrix4()
  private m3 = new THREE.Matrix4()
  private q = new THREE.Quaternion()
  private q2 = new THREE.Quaternion()
  private p = new THREE.Vector3()
  private p2 = new THREE.Vector3()
  private s = new THREE.Vector3()
  t = 0

  constructor(
    public robot: G1,
    public ep: Episode,
    public cell: Cell,
  ) {
    this.fps = ep.fps
    this.duration = ep.duration
    const palmLink = robot.palm('right')
    const palmLinkL = robot.palm('left')
    for (const f of ep.frames) {
      applyEpisode(robot, ep, f.t)
      this.palm.push(palmLink.getWorldPosition(new THREE.Vector3()))
      this.palmL.push(palmLinkL.getWorldPosition(new THREE.Vector3()))
      this.palmM.push(palmLink.matrixWorld.clone())
      this.closure.push(handClosure(ep, 'right', f.t))
    }
    this.clamp = new Float32Array(ep.frames.length * 3).fill(1)
    this.clampD = new Float32Array(ep.frames.length * 3).fill(1)
    this.clampTodo = new Uint8Array(ep.frames.length)
    for (let i = 0; i < this.palm.length; i++) {
      const a = this.palm[Math.max(0, i - 1)]
      const b = this.palm[Math.min(this.palm.length - 1, i + 1)]
      this.speed.push((a.distanceTo(b) / 2) * this.fps)
    }
    this.collectProbes()
    const fitted = FITS.get(ep)
    if (fitted) {
      fitted.cycles.forEach((c) => this.cycles.push(cloneCycle(c)))
      fitted.rest.forEach((m, k) => (this.rest[k] = m.clone()))
    } else {
      this.fit()
      FITS.set(ep, { cycles: this.cycles.map(cloneCycle), rest: this.rest.map((m) => m.clone()) })
    }
    this.fitSwing()
    // contact clamp: fingers stop on the sheet instead of closing through it (fitted lazily per frame in seek)
    // (before contact the lever already keeps the plate clear of the recorded hand)
    for (const c of this.cycles) this.clampTodo.fill(1, this.frameIndex(c.attach - ARRIVE), this.frameIndex(c.detach + DROP) + 1)
    this.seek(0)
  }

  /** grasp cycles, rest poses and lever shares from the recording (the expensive part of construction) */
  private fit() {
    const { ep } = this
    // grasp cycles from the measured closure (hysteresis 0.5 / 0.45)
    const spans: [number, number][] = []
    let open: number | null = null
    ep.frames.forEach((f, i) => {
      const c = this.closure[i]
      if (open === null && c > 0.5) open = f.t
      else if (open !== null && c < 0.45) {
        if (f.t - open > 1) spans.push([open, f.t])
        open = null
      }
    })
    spans.slice(0, 2).forEach(([t0, td], k) => this.fitCycle(k, t0, td))
    // where the hand finds them the plates hover 1–1.5 cm (the recorded hand is not calibrated to the
    // reconstructed table to the cm): settle them onto their support, the closing pinch lifts them back up
    if (this.cycles.length === 2) {
      const gripW = (c: GraspCycle) => c.grip.clone().applyMatrix4(this.palmM[this.frameIndex(c.attach)])
      this.rest.forEach((m, k) => {
        const g = gripW(this.cycles[k])
        const [dx, dz, yaw] = REST_NUDGE[k]
        m.premultiply(new THREE.Matrix4().makeTranslation(g.x + dx, 0, g.z + dz).multiply(new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(yaw))).multiply(new THREE.Matrix4().makeTranslation(-g.x, 0, -g.z)))
      })
      // plates rest stably where the hand finds them: B on the table, A on the table / across plate B
      this.cycles[1].pivot = this.settleStable(1, null, gripW(this.cycles[1]))
      const b = this.rest[1].clone()
      b.elements[12] += this.pushOffset(0)
      this.cycles[0].pivot = this.settleStable(0, b, gripW(this.cycles[0]))
      // grasp point on the resting plate (for the HUD distance)
      this.cycles.forEach((c) => c.anchor.copy(c.grip).applyMatrix4(c.offset.clone().invert().premultiply(this.rest[c.plate])))
      this.cycles.forEach((c) => this.fitLever(c))
    }
  }

  /** subsampled vertices of the palm, thumb and finger meshes, tagged with the side of the sheet they belong to */
  private collectProbes() {
    const chainOf = (name: string): Chain | null => (/thumb_[12]_/.test(name) ? 'thumb' : /index/.test(name) ? 'index' : /middle/.test(name) ? 'middle' : null)
    this.robot.palm('right').traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh || !/^right_hand_.*_visual$/.test(mesh.name)) return
      const pos = mesh.geometry.attributes.position
      const sub = (step: number) => {
        const v = new Float32Array(Math.ceil(pos.count / step) * 3)
        for (let i = 0, j = 0; i < pos.count; i += step, j += 3) v.set([pos.getX(i), pos.getY(i), pos.getZ(i)], j)
        return v
      }
      if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere()
      const bs = mesh.geometry.boundingSphere!
      const chain = chainOf(mesh.name)
      this.probes.push({ mesh, v: sub(4), vc: sub(11), c: bs.center.clone(), r: bs.radius, chain, side: chain === 'index' || chain === 'middle' ? -1 : 1 })
    })
  }

  /** Fit the in-hand plate pose for one grasp, then derive attach / rest / release / settled. */
  private fitCycle(k: number, t0: number, td: number) {
    const { robot, ep } = this
    const spec = this.specs[k]
    const fit = PINCH[k]
    const palmLink = robot.palm('right')
    const n = new THREE.Vector3(...fit.n).normalize()
    const e = new THREE.Vector3(...fit.e)
    e.addScaledVector(n, -e.dot(n)).normalize()
    const e0 = PINCH_REF.dot(e) - fit.depth
    // closing frame (fingers about to reach the edge) + frames of the firm hold
    const fEnd = this.frameIndex(td - 0.3)
    let fs = this.frameIndex(t0 - 1.5)
    while (fs < fEnd && this.closure[fs] < 0.62) fs++
    let fh = fs
    while (fh < fEnd && this.closure[fh] < 0.8) fh++
    // sheet mid-plane offset c: palm clear of the sheet, thumb reaches its top face and index + middle
    // its bottom face at every held frame (the contact clamp then stops each digit on the surface)
    let palmHi = -Infinity
    let thumbReach = Infinity
    const fingerReach = [-Infinity, -Infinity]
    const p = new THREE.Vector3()
    const frames = [fs]
    for (let f = Math.max(fh, fs + 1); f <= fEnd; f += 6) if (this.closure[f] >= 0.8) frames.push(f)
    for (const f of frames) {
      applyEpisode(robot, ep, f / this.fps)
      const toPalm = palmLink.matrixWorld.clone().invert()
      const ext = [-Infinity, -Infinity, Infinity, Infinity] // palm max, thumb max, index min, middle min
      for (const pr of this.probes) {
        const g = pr.chain === null ? 0 : pr.chain === 'thumb' ? 1 : pr.chain === 'index' ? 2 : 3
        this.m.multiplyMatrices(toPalm, pr.mesh.matrixWorld)
        for (let i = 0; i < pr.v.length; i += 3) {
          p.set(pr.v[i], pr.v[i + 1], pr.v[i + 2]).applyMatrix4(this.m)
          if (p.dot(e) < e0) continue
          const d = p.dot(n)
          ext[g] = g < 2 ? Math.max(ext[g], d) : Math.min(ext[g], d)
        }
      }
      palmHi = Math.max(palmHi, ext[0])
      if (f === fs) continue
      thumbReach = Math.min(thumbReach, ext[1])
      fingerReach[0] = Math.max(fingerReach[0], ext[2])
      fingerReach[1] = Math.max(fingerReach[1], ext[3])
    }
    const T2 = SHEET_T / 2
    const hi = thumbReach + T2
    let lo = Math.max(palmHi + T2, fingerReach[1] - T2)
    if (fingerReach[0] - T2 < hi) lo = Math.max(lo, fingerReach[0] - T2)
    const c = (lo + hi) / 2
    // grasp point on the mid-plane; plate frame there: x = into the plate (e), up = thumb side (-n)
    const grip = PINCH_REF.clone().addScaledVector(n, c - PINCH_REF.dot(n))
    const xg = PINCH_REF.dot(e) - e0
    const up = n.clone().negate()
    const palmSide = new THREE.Matrix4().makeBasis(e, up, new THREE.Vector3().crossVectors(e, up)).setPosition(grip)
    const R = spec.bend ?? 0
    const a = R ? (xg - 0.17) / R : 0
    const plateSide = new THREE.Matrix4()
      .makeBasis(new THREE.Vector3(Math.cos(a), -Math.sin(a), 0), new THREE.Vector3(Math.sin(a), Math.cos(a), 0), new THREE.Vector3(0, 0, 1))
      .setPosition(deform(spec, xg, 0, -SHEET_T / 2, new THREE.Vector3()))
    const offset = palmSide.multiply(plateSide.invert())
    // attach = first frame where thumb and fingers both reach the sheet (it stays put until then)
    let fa = fs
    for (; fa < this.frameIndex(td); fa++) {
      applyEpisode(robot, ep, fa / this.fps)
      this.m.multiplyMatrices(this.palmM[fa], offset)
      const gaps = this.gaps(spec, this.m.clone().invert())
      if (Math.max(gaps[1], gaps[-1]) < 0.0005) break
    }
    if (fa >= this.frameIndex(td)) fa = fs
    const ta = fa / this.fps
    const rest = this.palmM[fa].clone().multiply(offset)
    this.rest[k] = rest
    const release = this.palmM[this.frameIndex(td)].clone().multiply(offset)
    // settled: flat on the crate floor (plate B on top of plate A)
    const cr = CELL.crate
    const settledQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, k === 0 ? 0.25 : -0.35, 0))
    // plate A 4 cm further in than before (at cr.z − 0.02 its near edge reached 1.5 cm into the near wall);
    // plate B 2.6 cm higher, so it lies on plate A's raised channel instead of 2.3 cm inside it
    const settledP = new THREE.Vector3(cr.x - 0.12 + k * 0.06, CELL.tableY + 0.012 + 0.036 + k * 0.056, cr.z + 0.02 - k * 0.01).sub(anchorLocal(spec).applyQuaternion(settledQ))
    const settled = new THREE.Matrix4().compose(settledP, settledQ, new THREE.Vector3(1, 1, 1))
    const anchor = grip.clone().applyMatrix4(this.palmM[fa])
    this.cycles.push({ plate: k, attach: ta, detach: td, offset, release, settled, anchor, grip, lift0: ta - LIFT, lift1: ta, pivot: anchor.clone(), lever: new Float32Array(0) })
  }

  /** plate-local support points (bottom face on a 12 mm grid, outline, flange foot) and centre of mass */
  private supportOf(k: number) {
    const spec = this.specs[k]
    const pts: THREE.Vector3[] = []
    const mass: THREE.Vector3[] = []
    const o = spec.outline
    for (let i = 0; i < o.length; i++) {
      const [ax, ay] = o[i]
      const [bx, by] = o[(i + 1) % o.length]
      const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 0.008))
      for (let j = 0; j < n; j++) {
        const x = ax + ((bx - ax) * j) / n
        const y = ay + ((by - ay) * j) / n
        pts.push(deform(spec, x, y, heightAt(spec, x, y) - SHEET_T, new THREE.Vector3()))
      }
    }
    for (let x = -0.01; x < 0.35; x += 0.012)
      for (let y = -0.15; y < 0.15; y += 0.012) {
        if (!insideOutline(spec, x, y)) continue
        pts.push(deform(spec, x, y, heightAt(spec, x, y) - SHEET_T, new THREE.Vector3()))
        mass.push(deform(spec, x, y, heightAt(spec, x, y) - SHEET_T / 2, new THREE.Vector3()))
      }
    const com = mass.reduce((a, v) => a.add(v), new THREE.Vector3()).multiplyScalar(1 / mass.length)
    if (spec.flange) {
      const f = spec.flange
      for (let x = f.x0; x <= f.x1 + 1e-6; x += 0.01) pts.push(new THREE.Vector3(x, -f.h, f.y))
      // the flange's own weight
      const share = ((f.x1 - f.x0) * f.h) / (mass.length * 0.012 * 0.012)
      com.multiplyScalar(1 / (1 + share)).addScaledVector(new THREE.Vector3((f.x0 + f.x1) / 2, -f.h / 2, f.y), share / (1 + share))
    }
    return { pts, com }
  }

  /**
   * Quasi-static settle: drop plate k's rest pose onto the table (and onto plate B pose `under`), then tip it
   * about its contact point / contact edge until the centre of mass lies inside the contact polygon,
   * i.e. it rests stably on three or more supports. Returns the last support point farthest from the grasp
   * (the pick-up pivots about it).
   */
  private settleStable(k: number, under: THREE.Matrix4 | null, grip: THREE.Vector3) {
    const { pts, com } = this.supportOf(k)
    const specB = this.specs[1]
    const invU = under ? under.clone().invert() : null
    const tmp = new THREE.Vector3()
    const onTable = (p: THREE.Vector3) => Math.abs(p.x) < CELL.tableWidth / 2 && p.z > CELL.tableFront && p.z < CELL.tableFront + CELL.tableDepth
    const supportY = (p: THREE.Vector3) => {
      let y = onTable(p) ? CELL.tableY : -Infinity
      if (invU && under) {
        tmp.copy(p).applyMatrix4(invU)
        toPlateSpace(specB, tmp.x, tmp.y, tmp.z, tmp)
        if (insideOutline(specB, tmp.x, tmp.y)) y = Math.max(y, deform(specB, tmp.x, tmp.y, heightAt(specB, tmp.x, tmp.y), tmp).applyMatrix4(under).y)
      }
      return y
    }
    const M = this.rest[k]
    const W = pts.map(() => new THREE.Vector3())
    const gap = new Float64Array(pts.length)
    const rot = new THREE.Matrix4()
    const axis = new THREE.Vector3()
    let contacts: THREE.Vector3[] = []
    for (let it = 0; it < 800; it++) {
      let low = Infinity
      pts.forEach((p, i) => {
        W[i].copy(p).applyMatrix4(M)
        gap[i] = W[i].y - supportY(W[i])
        low = Math.min(low, gap[i])
      })
      M.elements[13] -= low
      contacts = W.filter((_, i) => gap[i] - low < 0.0008).map((w) => w.clone().setY(w.y - low))
      const c = com.clone().applyMatrix4(M)
      const hull = hull2(contacts)
      const out = outside2(hull, c)
      if (hull.length >= 3 && out.d < -0.002) break
      // tip about the contact point / the hull edge the centre of mass lies beyond
      const a = out.a
      if (out.b) axis.subVectors(out.b, a).setY(0).normalize()
      else axis.set(c.z - a.z, 0, a.x - c.x).normalize()
      const step = THREE.MathUtils.degToRad(0.25)
      for (const sgn of [1, -1]) {
        rot.makeTranslation(a.x, a.y, a.z).multiply(new THREE.Matrix4().makeRotationAxis(axis, sgn * step)).multiply(new THREE.Matrix4().makeTranslation(-a.x, -a.y, -a.z))
        if (c.clone().applyMatrix4(rot).y < c.y) break
      }
      M.premultiply(rot)
    }
    const g = grip.clone()
    return contacts.reduce((best, p) => (p.distanceTo(g) > best.distanceTo(g) ? p : best), contacts[0])
  }

  /** smallest thumb-side (+1) and finger-side (-1) distance to the sheet surfaces; negative = overlap */
  private gaps(spec: PlateSpec, toPlate: THREE.Matrix4) {
    const out = { 1: Infinity, [-1]: Infinity } as Record<number, number>
    const v = this.p2
    for (const pr of this.probes) {
      if (!pr.chain) continue
      this.m2.multiplyMatrices(toPlate, pr.mesh.matrixWorld)
      for (let i = 0; i < pr.v.length; i += 3) {
        v.set(pr.v[i], pr.v[i + 1], pr.v[i + 2]).applyMatrix4(this.m2)
        toPlateSpace(spec, v.x, v.y, v.z, v)
        if (!insideOutline(spec, v.x, v.y)) continue
        const h = v.z - heightAt(spec, v.x, v.y) // height above the top face
        if (h < -0.04 || h > 0.04) continue
        const g = pr.side > 0 ? h : -SHEET_T - h
        if (g < out[pr.side]) out[pr.side] = g
      }
    }
    return out
  }

  /** does this digit reach more than CONTACT_TOL into the sheet? (coarse vertices, early exit) */
  private penetrates(spec: PlateSpec, toPlate: THREE.Matrix4, chain: Chain) {
    const v = this.p2
    for (const pr of this.probes) {
      if (pr.chain !== chain) continue
      this.m2.multiplyMatrices(toPlate, pr.mesh.matrixWorld)
      // cull: the whole link is clearly off the sheet surface
      v.copy(pr.c).applyMatrix4(this.m2)
      toPlateSpace(spec, v.x, v.y, v.z, v)
      if (Math.abs(v.z) > pr.r + 0.025) continue
      for (let i = 0; i < pr.vc.length; i += 3) {
        v.set(pr.vc[i], pr.vc[i + 1], pr.vc[i + 2]).applyMatrix4(this.m2)
        toPlateSpace(spec, v.x, v.y, v.z, v)
        if (!insideOutline(spec, v.x, v.y)) continue
        const h = v.z - heightAt(spec, v.x, v.y)
        if (h < -0.04 || h > 0.04) continue
        if ((pr.side > 0 ? h : -SHEET_T - h) < -CONTACT_TOL) return true
      }
    }
    return false
  }

  /** plate pose a share k of the way from its rest to the pinch at contact, pivoting about the far support */
  private leverPose(c: GraspCycle, k: number, out: THREE.Matrix4, t: number) {
    const fa = this.frameIndex(c.attach)
    this.m2.multiplyMatrices(this.palmM[fa], c.offset).decompose(this.p2, this.q2, this.s)
    this.rest[c.plate].decompose(this.p, this.q, this.s)
    // plate B may still be sliding (left-hand push) when the right fingers reach it
    const push = c.plate === 1 ? this.pushOffset(t) : 0
    this.p.x += push
    const pivot = c.pivot.clone()
    pivot.x += push
    const qr = this.q2.clone().multiply(this.q.clone().invert())
    const qk = new THREE.Quaternion().slerp(qr, k)
    const full = this.p.clone().sub(pivot).applyQuaternion(qr).add(pivot)
    const pk = this.p.clone().sub(pivot).applyQuaternion(qk).add(pivot).addScaledVector(this.p2.sub(full), k)
    return out.compose(pk, qk.multiply(this.q), this.s.set(1, 1, 1))
  }

  /** deepest pass-through of the recorded (unclamped) right hand through plate k at pose M, per link (coarse vertices; m) */
  private handPierce(k: number, M: THREE.Matrix4) {
    const spec = this.specs[k]
    const toPlate = M.clone().invert()
    const v = this.p2
    let worst = 0
    for (const pr of this.probes) {
      this.m2.multiplyMatrices(toPlate, pr.mesh.matrixWorld)
      let above = 0
      let below = 0
      for (let i = 0; i < pr.vc.length; i += 3) {
        v.set(pr.vc[i], pr.vc[i + 1], pr.vc[i + 2]).applyMatrix4(this.m2)
        toPlateSpace(spec, v.x, v.y, v.z, v)
        if (!insideOutline(spec, v.x, v.y)) continue
        const h = v.z - heightAt(spec, v.x, v.y)
        if (h > 0.06 || h < -0.06) continue
        if (h > 0) above = Math.max(above, h)
        else if (h < -SHEET_T) below = Math.max(below, -SHEET_T - h)
        else worst = Math.max(worst, Math.min(-h, h + SHEET_T, 0.0008))
      }
      if (above > 0 && below > 0) worst = Math.max(worst, Math.min(above, below))
    }
    return worst
  }

  /**
   * Per frame before contact: how far the incoming hand has levered the plate up. The smallest share (never
   * going back down) at which the recorded hand no longer passes through it; if no share clears it, the one
   * with the least overlap (the thumb comes from above, the fingers from below).
   */
  private fitLever(c: GraspCycle) {
    const f0 = this.frameIndex(c.lift0)
    const fa = this.frameIndex(c.attach)
    c.lever = new Float32Array(fa - f0 + 1)
    let kPrev = 0
    const M = new THREE.Matrix4()
    for (let f = f0; f <= fa; f++) {
      const t = f / this.fps
      applyEpisode(this.robot, this.ep, t)
      let k = kPrev
      let best = this.handPierce(c.plate, this.leverPose(c, k, M, t))
      if (best > 0.0005) {
        for (let x = kPrev + 0.04; x <= 1.0001; x += 0.04) {
          const d = this.handPierce(c.plate, this.leverPose(c, Math.min(1, x), M, t))
          if (d < best - 1e-4) {
            best = d
            k = Math.min(1, x)
          }
          if (d <= 0.0005) break
        }
      }
      c.lever[f - f0] = kPrev = k
    }
  }

  /** is this digit (its flexion scaled by s) below the table top anywhere over the table? */
  private belowTable(chain: Chain, s: number) {
    FLEX[chain].forEach((j) => this.robot.setJoint(j, this.robot.getJoint(j)))
    const q0 = FLEX[chain].map((j) => this.recorded.get(j) ?? this.robot.getJoint(j))
    FLEX[chain].forEach((j, i) => this.robot.setJoint(j, q0[i] * s))
    this.robot.palm('right').updateMatrixWorld(true)
    const v = this.p2
    for (const pr of this.probes) {
      if (pr.chain !== chain) continue
      for (let i = 0; i < pr.vc.length; i += 3) {
        v.set(pr.vc[i], pr.vc[i + 1], pr.vc[i + 2]).applyMatrix4(pr.mesh.matrixWorld)
        if (v.y < CELL.tableY - 0.0005 && Math.abs(v.x) < CELL.tableWidth / 2 && v.z > CELL.tableFront && v.z < CELL.tableFront + CELL.tableDepth) return true
      }
    }
    return false
  }

  /** gap between a digit's distal pad and the sheet surface on its side (coarse vertices; Infinity if not over the sheet) */
  private distalGap(spec: PlateSpec, toPlate: THREE.Matrix4, chain: Chain) {
    const v = this.p2
    let gap = Infinity
    for (const pr of this.probes) {
      if (pr.chain !== chain || !/_1_|_2_/.test(pr.mesh.name)) continue
      this.m2.multiplyMatrices(toPlate, pr.mesh.matrixWorld)
      for (let i = 0; i < pr.vc.length; i += 3) {
        v.set(pr.vc[i], pr.vc[i + 1], pr.vc[i + 2]).applyMatrix4(this.m2)
        toPlateSpace(spec, v.x, v.y, v.z, v)
        if (!insideOutline(spec, v.x, v.y)) continue
        const h = v.z - heightAt(spec, v.x, v.y)
        if (h < -0.04 || h > 0.04) continue
        gap = Math.min(gap, pr.side > 0 ? h : -SHEET_T - h)
      }
    }
    return gap
  }

  /** largest share of the measured flexion per digit that keeps it on (not in) the sheet at frame f */
  private fitClamp(f: number) {
    const t = f / this.fps
    applyEpisode(this.robot, this.ep, t)
    const k = this.plateAt(t)
    if (k < 0) return
    const spec = this.specs[k]
    const toPlate = this.m.clone().invert()
    const hand = this.robot.palm('right')
    const c = this.cycles[k]
    // weight of the "close until it touches" extension: only while the plate is firmly held
    const hold = THREE.MathUtils.smoothstep(t, c.attach, c.attach + 0.5) * (1 - THREE.MathUtils.smoothstep(t, c.detach - 0.6, c.detach - 0.1)) * THREE.MathUtils.smoothstep(this.closure[f], 0.7, 0.8)
    CHAINS.forEach((chain, ci) => {
      const q0 = FLEX[chain].map((j) => this.robot.getJoint(j))
      FLEX[chain].forEach((j, i) => this.recorded.set(j, q0[i]))
      // setJoint clamps each joint to its URDF range, so beyond 1 the joint with room left keeps closing
      const ok = (s: number) => {
        FLEX[chain].forEach((j, i) => this.robot.setJoint(j, q0[i] * s))
        hand.updateMatrixWorld(true)
        return !this.penetrates(spec, toPlate, chain)
      }
      let s = 1
      if (!ok(1)) {
        let lo = 0
        let hi = 1
        for (let it = 0; it < 7; it++) {
          const mid = (lo + hi) / 2
          if (ok(mid)) lo = mid
          else hi = mid
        }
        s = lo
        // opening a digit away from the plate must not push it into the table: close it back just enough
        if (this.belowTable(chain, s)) for (let x = s; x <= 1.0001; x += 0.05) if (!this.belowTable(chain, Math.min(1, x))) { s = Math.min(1, x); break }
      }
      let sd = 1
      FLEX[chain].forEach((j, i) => this.robot.setJoint(j, q0[i] * s))
      hand.updateMatrixWorld(true)
      if (hold > 0.01 && chain !== 'thumb' && this.distalGap(spec, toPlate, chain) > 0.0006) {
        // firm hold, but this digit stops short of the sheet: curl its distal joint (within its range) until it touches
        const [jp, jd] = FLEX[chain]
        const okD = (x: number) => {
          this.robot.setJoint(jp, q0[0] * s)
          this.robot.setJoint(jd, q0[1] * s * x)
          hand.updateMatrixWorld(true)
          return !this.penetrates(spec, toPlate, chain)
        }
        if (okD(1)) {
          let lo = 1
          if (!okD(EXTEND_MAX)) {
            let hi = EXTEND_MAX
            for (let it = 0; it < 7; it++) {
              const mid = (lo + hi) / 2
              if (okD(mid)) lo = mid
              else hi = mid
            }
          } else lo = EXTEND_MAX
          sd = 1 + (lo - 1) * hold
        }
      }
      this.clampD[f * 3 + ci] = sd
      FLEX[chain].forEach((j, i) => this.robot.setJoint(j, q0[i]))
      this.clamp[f * 3 + ci] = s
    })
    hand.updateMatrixWorld(true)
  }

  /** rotation by angle a about the pinch axis of cycle c through its grasp point, in the right-palm frame */
  private swingMat(c: GraspCycle, a: number, out: THREE.Matrix4) {
    if (!a) return out.identity()
    out.makeRotationAxis(this.pinchN[c.plate], a)
    const g = c.grip
    const e = out.elements
    const rx = e[0] * g.x + e[4] * g.y + e[8] * g.z
    const ry = e[1] * g.x + e[5] * g.y + e[9] * g.z
    const rz = e[2] * g.x + e[6] * g.y + e[10] * g.z
    e[12] = g.x - rx
    e[13] = g.y - ry
    e[14] = g.z - rz
    return out
  }
  private swingAt(t: number) {
    const n = this.swing.length
    if (!n) return 0
    const x = THREE.MathUtils.clamp(t * this.fps, 0, n - 1)
    const i = Math.floor(x)
    return THREE.MathUtils.lerp(this.swing[i], this.swing[Math.min(i + 1, n - 1)], x - i)
  }
  private wallProbes(k: number) {
    if (this.probesW[k]) return this.probesW[k]
    const spec = this.specs[k]
    const P = (x: number, y: number, up = heightAt(spec, x, y) - SHEET_T / 2) => deform(spec, x, y, up, new THREE.Vector3())
    const o = spec.outline
    const rim: THREE.Vector3[] = []
    for (let i = 0; i < o.length; i++) {
      const [ax, ay] = o[i]
      const [bx, by] = o[(i + 1) % o.length]
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.01))
      for (let j = 0; j < n; j++) rim.push(P(ax + ((bx - ax) * j) / n, ay + ((by - ay) * j) / n))
    }
    const loops = [rim]
    if (spec.flange) {
      // the folded flange hangs below the sheet: its lower edge is an open polyline
      const f = spec.flange
      const foot: THREE.Vector3[] = []
      for (let x = f.x0; x <= f.x1 + 1e-6; x += 0.01) foot.push(new THREE.Vector3(x, -f.h, f.y))
      loops.push(foot)
    }
    const grid: THREE.Vector3[] = []
    for (let x = 0; x < 0.35; x += 0.02) for (let y = -0.15; y < 0.15; y += 0.02) if (insideOutline(spec, x, y)) grid.push(P(x, y))
    return (this.probesW[k] = { loops, grid })
  }
  /** how far (m) plate k at world pose M dips below the crate rim (+ 8 mm) where it crosses a crate wall; 0 = clear */
  private wallPierce(k: number, M: THREE.Matrix4) {
    const { x: cx, z: cz, w, d, h } = CELL.crate
    const rim = CELL.tableY + h + 0.008
    const floor = CELL.tableY - 0.01
    // wall mid-planes: [axis (0 = x, 2 = z), position, centre along the wall, half length]
    const walls: [0 | 2, number, number, number][] = [
      [2, cz - d / 2 + 0.006, cx, w / 2],
      [2, cz + d / 2 - 0.006, cx, w / 2],
      [0, cx - w / 2 + 0.006, cz, d / 2],
      [0, cx + w / 2 - 0.006, cz, d / 2],
    ]
    const { loops, grid } = this.wallProbes(k)
    const a = this.wv
    const b = this.wv2
    let worst = 0
    const hit = (y: number, along: number, c0: number, half: number) => {
      if (Math.abs(along - c0) <= half + 0.012 && y < rim && y > floor) worst = Math.max(worst, rim - y)
    }
    loops.forEach((loop, li) => {
      const closed = li === 0
      for (let i = 0; i < loop.length - (closed ? 0 : 1); i++) {
        a.copy(loop[i]).applyMatrix4(M)
        b.copy(loop[(i + 1) % loop.length]).applyMatrix4(M)
        for (const [ax, pos, c0, half] of walls) {
          const pa = (ax ? a.z : a.x) - pos
          const pb = (ax ? b.z : b.x) - pos
          if (pa * pb > 0 || pa === pb) continue
          const u = pa / (pa - pb)
          const along = ax ? a.x + (b.x - a.x) * u : a.z + (b.z - a.z) * u
          hit(a.y + (b.y - a.y) * u, along, c0, half)
        }
      }
    })
    // interior: the bent plate can sag below the line between its outline crossings
    for (const g of grid) {
      a.copy(g).applyMatrix4(M)
      for (const [ax, pos, c0, half] of walls) if (Math.abs((ax ? a.z : a.x) - pos) < 0.015) hit(a.y, ax ? a.x : a.z, c0, half)
    }
    return worst
  }
  /** fit the carry swing per frame (smallest angle that clears the walls, one direction per cycle), then ease it */
  private fitSwing() {
    const n = this.palm.length
    const need = new Float32Array(n)
    const sign = new Int8Array(n)
    const M = new THREE.Matrix4()
    const R = new THREE.Matrix4()
    const STEP = THREE.MathUtils.degToRad(1.5)
    const MAX = THREE.MathUtils.degToRad(80)
    for (const c of this.cycles) {
      const f0 = this.frameIndex(c.attach) + 1
      const f1 = this.frameIndex(c.detach)
      const pierce = (f: number, a: number) => this.wallPierce(c.plate, M.multiplyMatrices(this.palmM[f], this.swingMat(c, a, R)).multiply(c.offset))
      const solve = (f: number, sgn: number) => {
        let best = 0
        let bestD = pierce(f, 0)
        if (bestD <= 0) return { a: 0, d: 0 }
        for (let a = STEP; a <= MAX + 1e-6; a += STEP) {
          const dd = pierce(f, sgn * a)
          if (dd < bestD - 1e-4) {
            bestD = dd
            best = a
          }
          if (dd <= 0) return { a, d: 0 }
        }
        return { a: best, d: bestD }
      }
      let worstF = -1
      let worstD = 0
      for (let f = f0; f <= f1; f++) {
        const dd = pierce(f, 0)
        if (dd > worstD) {
          worstD = dd
          worstF = f
        }
      }
      if (worstF < 0) continue
      const up = solve(worstF, 1)
      const dn = solve(worstF, -1)
      const sgn = up.d < dn.d - 1e-4 || (Math.abs(up.d - dn.d) <= 1e-4 && up.a <= dn.a) ? 1 : -1
      for (let f = f0; f <= f1; f++) {
        need[f] = solve(f, sgn).a
        sign[f] = sgn
      }
    }
    // never below what a frame needs, eased in and out over ~0.3 s: a max filter, then a moving average (same window)
    const W = 4
    const mx = new Float32Array(n)
    for (let f = 0; f < n; f++) {
      let m = 0
      for (let j = Math.max(0, f - W); j <= Math.min(n - 1, f + W); j++) m = Math.max(m, need[j])
      mx[f] = m
    }
    this.swing = new Float32Array(n)
    for (let f = 0; f < n; f++) {
      let sum = 0
      let cnt = 0
      let sg = 0
      for (let j = Math.max(0, f - W); j <= Math.min(n - 1, f + W); j++) {
        sum += mx[j]
        cnt++
        sg = sg || sign[j]
      }
      this.swing[f] = (sum / cnt) * (sg || 1)
    }
    // the release starts from the carried (swung) pose: the hand opens where it held the plate
    for (const c of this.cycles) {
      const fd = this.frameIndex(c.detach)
      c.release.multiplyMatrices(this.palmM[fd], this.swingMat(c, this.swing[fd], R)).multiply(c.offset)
    }
  }

  frameIndex(t: number) {
    return THREE.MathUtils.clamp(Math.round(t * this.fps), 0, this.palm.length - 1)
  }
  palmAt(t: number, out: THREE.Vector3) {
    const x = THREE.MathUtils.clamp(t * this.fps, 0, this.palm.length - 1)
    const i = Math.floor(x)
    return out.copy(this.palm[i]).lerp(this.palm[Math.min(i + 1, this.palm.length - 1)], x - i)
  }
  /** world position of the pinch point of cycle c at time t (between thumb and finger pads) */
  pinchAt(c: GraspCycle, t: number, out: THREE.Vector3) {
    const x = THREE.MathUtils.clamp(t * this.fps, 0, this.palm.length - 1)
    const i = Math.floor(x)
    const a = this.p.copy(c.grip).applyMatrix4(this.palmM[i])
    return out.copy(c.grip).applyMatrix4(this.palmM[Math.min(i + 1, this.palm.length - 1)]).lerp(a, 1 - (x - i))
  }
  closureAt(t: number) {
    return this.closure[this.frameIndex(t)]
  }
  speedAt(t: number) {
    return this.speed[this.frameIndex(t)]
  }
  /** number of plates already released into the crate at time t */
  placedAt(t: number) {
    return this.cycles.filter((c) => t >= c.detach).length
  }
  /** the grasp cycle that is next or active at t (null when all done) */
  activeCycle(t: number) {
    return this.cycles.find((c) => t < c.detach) ?? null
  }
  /** distance pinch point -> grasp point of the next plate (m), null when held/done */
  graspDistance(t: number) {
    const c = this.activeCycle(t)
    if (!c || t >= c.attach) return null
    const anchor = this.anchorAt(c.plate, t, new THREE.Vector3())
    return this.pinchAt(c, t, new THREE.Vector3()).distanceTo(anchor)
  }
  /** current world anchor (grasp point) of plate k while it lies on the table / is brought into the pinch */
  anchorAt(k: number, t: number, out: THREE.Vector3) {
    const c = this.cycles[k]
    if (t >= c.attach) return out.copy(c.anchor)
    const M = this.platePose(c, t, new THREE.Matrix4())
    return out.copy(c.grip).applyMatrix4(c.offset.clone().invert().premultiply(M))
  }
  /** plate B is slid toward the right hand by the left hand between ≈23.6 s and 29.8 s (reconstructed) */
  private pushOffset(t: number) {
    return 0.1 * (1 - THREE.MathUtils.smoothstep(t, 23.6, 29.8))
  }

  /** world pose of plate k at time t (uses the palm pose currently applied to the robot while held) */
  private platePose(c: GraspCycle, t: number, out: THREE.Matrix4) {
    if (t < c.lift0) {
      out.copy(this.rest[c.plate])
      if (c.plate === 1) out.elements[12] += this.pushOffset(t)
    } else if (t < c.attach) {
      // pick-up: the incoming fingers lever the plate up about its far support (which stays put)
      const x = THREE.MathUtils.clamp((t - c.lift0) * this.fps, 0, c.lever.length - 1)
      const i = Math.floor(x)
      const k = THREE.MathUtils.lerp(c.lever[i], c.lever[Math.min(i + 1, c.lever.length - 1)], x - i)
      this.leverPose(c, k, out, t)
      if (k < 0.999 && t > c.attach - ARRIVE) {
        // whatever the fingers have not levered yet: the plate comes up beside the open fingers (its edge
        // SLIDE_OUT past the fingertips), then slides edge-first into the closing pinch
        const fa = this.frameIndex(c.attach)
        const pin = this.m2.multiplyMatrices(this.palmM[fa], c.offset).clone()
        const out2 = pin.clone().premultiply(new THREE.Matrix4().makeTranslation(...new THREE.Vector3(SLIDE_OUT, 0, 0).transformDirection(pin).multiplyScalar(SLIDE_OUT).toArray()))
        const u1 = THREE.MathUtils.smoothstep(t, c.attach - ARRIVE, c.attach - ARRIVE * 0.4)
        const u2 = THREE.MathUtils.smoothstep(t, c.attach - ARRIVE * 0.4, c.attach)
        const blend = (a: THREE.Matrix4, b: THREE.Matrix4, w: number) => {
          a.decompose(this.p, this.q, this.s)
          b.decompose(this.p2, this.q2, this.s)
          return new THREE.Matrix4().compose(this.p.lerp(this.p2, w), this.q.slerp(this.q2, w), this.s.set(1, 1, 1))
        }
        out.copy(u2 > 0 ? blend(out2, pin, u2) : blend(out.clone(), out2, u1))
      }
    } else if (t < c.detach) {
      out.multiplyMatrices(this.robot.palm('right').matrixWorld, this.swingMat(c, this.swingAt(t), this.m3)).multiply(c.offset)

    } else {
      const k = Math.min(1, (t - c.detach) / DROP)
      c.release.decompose(this.p, this.q, this.s)
      c.settled.decompose(this.p2, this.q2, this.s)
      const slip = this.s.set(1, 0, 0).transformDirection(c.release).multiplyScalar(SLIP * Math.sin(Math.PI * k))
      // gravity-like fall, but it moves in over the crate first (eased out) and drops after (eased in), so its
      // trailing edge never cuts through the near wall it was carried over; sliding off the finger pads first
      const kh = 1 - (1 - k) * (1 - k)
      this.p.set(this.p.x + (this.p2.x - this.p.x) * kh, this.p.y + (this.p2.y - this.p.y) * k * k, this.p.z + (this.p2.z - this.p.z) * kh).add(slip)
      this.q.slerp(this.q2, 1 - Math.pow(1 - k, 3))
      out.compose(this.p, this.q, this.s.set(1, 1, 1))
    }
    return out
  }
  /** index of the plate the right hand works on around t (pose left in this.m), -1 if none */
  private plateAt(t: number) {
    const c = this.cycles.find((c) => t >= c.attach - ARRIVE - 0.01 && t <= c.detach + DROP + 0.01)
    if (!c) return -1
    this.platePose(c, t, this.m)
    return c.plate
  }

  /** Pose robot + plates at time t (seconds). */
  seek(t: number) {
    this.t = THREE.MathUtils.clamp(t, 0, this.duration)
    const x = THREE.MathUtils.clamp(this.t * this.fps, 0, this.palm.length - 1)
    const i = Math.floor(x)
    const j = Math.min(i + 1, this.palm.length - 1)
    for (const f of [i, j]) {
      if (!this.clampTodo[f]) continue
      this.fitClamp(f)
      this.clampTodo[f] = 0
    }
    applyEpisode(this.robot, this.ep, this.t)
    // contact clamp (rendering only): interpolate the per-frame share of the measured flexion
    let clamped = false
    CHAINS.forEach((chain, ci) => {
      const s = THREE.MathUtils.lerp(this.clamp[i * 3 + ci], this.clamp[j * 3 + ci], x - i)
      const sd = THREE.MathUtils.lerp(this.clampD[i * 3 + ci], this.clampD[j * 3 + ci], x - i)
      if (Math.abs(s - 1) < 1e-4 && Math.abs(sd - 1) < 1e-4) return
      clamped = true
      const [jp, jd] = FLEX[chain]
      this.robot.setJoint(jp, this.robot.getJoint(jp) * s)
      this.robot.setJoint(jd, this.robot.getJoint(jd) * s * sd)
    })
    if (clamped) this.robot.update()
    this.cycles.forEach((c) => {
      const g = this.cell.plates[c.plate].group
      this.platePose(c, this.t, this.m)
      g.matrixAutoUpdate = false
      g.matrix.copy(this.m)
      g.matrixWorldNeedsUpdate = true
    })
  }
}
