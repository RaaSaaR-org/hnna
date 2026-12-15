/**
 * "The Touch Test" — the UC-02 3D demo sequence (≈41 s), fully seekable and deterministic.
 * ILLUSTRATIVE: no UC-02 recording exists. Arm keyframes are solved at load time with page-local CCD IK
 * against the real G1 + Dex3 joint limits; hand poses use the Dex3 joint ranges (dex3Grip).
 *
 *   const tt = buildTouchTest(s, studio)
 *   tt.seek(t)            -> robot pose, props, FX for time t
 *   tt.state(t)           -> HUD readouts (beat, force, tactile, flags)
 *   tt.shotAt(t)          -> director camera shot
 */
import * as THREE from 'three'
import { POSES, dex3Grip, PoseTimeline, lerpShot, ease, type Pose, type PoseKey, type RobotScene, type Shot } from '../../shared/three'
import { solveArm, pointGoals, goalError, type IKGoal } from './ik'
import TOUCH_CACHE from './touchtest-cache'
import { TARGET, POT, STICKER_SIZE, BENCH_Y, fingertipLocal, type Studio } from './studio'

export interface Beat {
  id: 'reveal' | 'perceive' | 'tool' | 'pinch' | 'place' | 'verdict' | 'future'
  t0: number
  t1: number
}
export const BEATS: Beat[] = [
  { id: 'reveal', t0: 0, t1: 4 },
  { id: 'perceive', t0: 4, t1: 8.2 },
  { id: 'tool', t0: 8.2, t1: 17 },
  { id: 'pinch', t0: 17, t1: 20.6 },
  { id: 'place', t0: 20.6, t1: 28 },
  { id: 'verdict', t0: 28, t1: 32 },
  { id: 'future', t0: 32, t1: 41 },
]
export const DURATION = 41

const T = {
  brushGrip: 9.8, brushRelease: 16.4, contact0: 12.7, contact1: 14.3,
  pinch: 18.8, release: 23.9, land: 24.5, verdict: 28.4,
  kitOn: 32, kitPick: 34.6, kitRelease: 37.6, kitOff: 39.8,
}

const UP = new THREE.Vector3(0, 1, 0)
/** s, half-width of the blend when an object changes hands (rest pose <-> grip) */
const GRAB = 0.12
const sstep = (a: number, b: number, x: number) => {
  const k = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1)
  return k * k * (3 - 2 * k)
}
const win = (t: number, a: number, b: number, fade = 0.25) => sstep(a, a + fade, t) * (1 - sstep(b - fade, b, t))

/** failed placement (illustrative): several millimetres off, slightly rotated */
const FAIL_OFFSET = new THREE.Vector3(0.0052, 0, 0.0034)
const FAIL_YAW = THREE.MathUtils.degToRad(7)

export type TouchTest = ReturnType<typeof buildTouchTest>

/**
 * Precomputed results of the expensive load-time steps (converged IK solves, grip frames measured on the
 * meshes), keyed by the right-palm mesh vertex count (HD / standard GLB). Every entry carries a signature
 * of its inputs; if anything upstream changes, the signature no longer matches and that step is computed
 * live again, so the cache can only ever save time, never change the result. Regenerate with
 * `node scripts/build-touchtest-cache.mjs` (needs the dev server).
 */
export interface TouchCacheEntry {
  solves: { sig: number; pose: Record<string, number>; err: number }[]
  grips: { sig: number; m: number[]; gap: number }[]
}
const r9 = (x: number) => Math.round(x * 1e9) / 1e9

export function buildTouchTest(s: RobotScene, st: Studio) {
  const R = s.robot
  const palm = R.palm('right')
  const meshKey = String((palm.children.find((c) => (c as THREE.Mesh).isMesh) as THREE.Mesh | undefined)?.geometry.attributes.position.count ?? 0)
  const useCache = typeof location === 'undefined' || !/[?&]ttcache=0/.test(location.search)
  const cached = useCache ? (TOUCH_CACHE as Record<string, TouchCacheEntry>)[meshKey] : undefined
  const record: TouchCacheEntry = { solves: [], grips: [] }
  let solveIdx = 0
  let gripIdx = 0
  const sigPose = (p: Pose) => r9(Object.keys(p).sort().reduce((a, k, i) => a + p[k] * (i + 1.37), 0))
  const solveOpts = { extra: ['waist_yaw_joint'], clamp: { waist_yaw_joint: [-0.38, 0.0] as [number, number], right_shoulder_roll_joint: [-1.4, 0.15] as [number, number] } }

  // ── base pose: hero legs, relaxed left arm, right forearm slightly lowered ──
  const idle: Pose = {
    ...POSES.ready,
    left_shoulder_pitch_joint: 0.18, left_shoulder_roll_joint: 0.22, left_shoulder_yaw_joint: 0, left_elbow_joint: 1.05,
    left_wrist_roll_joint: 0, left_wrist_pitch_joint: 0, left_wrist_yaw_joint: 0,
    // the resting right hand hangs 9 cm in front of the bench edge (it used to sit under the bench top)
    right_shoulder_pitch_joint: 0.25, right_shoulder_roll_joint: -0.22, right_shoulder_yaw_joint: 0.05, right_elbow_joint: 1.1,
    right_wrist_roll_joint: 0, right_wrist_pitch_joint: 0, right_wrist_yaw_joint: 0,
    waist_yaw_joint: 0, waist_pitch_joint: 0, waist_roll_joint: 0,
    ...dex3Grip('left', 0.15), ...dex3Grip('right', 0.08),
  }
  R.setPose(idle)
  const look: Pose = { waist_pitch_joint: 0.16, waist_yaw_joint: -0.12 }
  /** slight forward lean while working at the bench (tool, pinch, place). Keys are solved WITH it. */
  const LEAN = 0.06

  const OPEN = dex3Grip('right', 0.05)
  /**
   * Dex3 tip grips, found with a headless search over the thumb/index joint ranges (the old dex3Grip
   * "pinch" left a 51 mm gap between thumb and index). Each one closes the thumb pad onto the index pad
   * with the gap of the held object, and no other link of the hand enters the object:
   *   STICK  sticker edge, gap ≈ 1 mm (thumb under, index on top)
   *   BRUSH  brush handle crosswise between the pads, gap ≈ 12 mm (Ø 11.6 mm at the grasp point)
   *   TOOL   applicator body, gap ≈ 16 mm (Ø 16 mm)
   */
  const hand = (t0: number, t1: number, t2: number, i0: number, i1: number, m0 = 0.35, m1 = 0.5): Pose => ({
    right_hand_thumb_0_joint: t0, right_hand_thumb_1_joint: t1, right_hand_thumb_2_joint: t2,
    right_hand_index_0_joint: i0, right_hand_index_1_joint: i1, right_hand_middle_0_joint: m0, right_hand_middle_1_joint: m1,
  })
  const STICK_OPEN = hand(-0.2, -0.3, -0.15, 0.1, 0.75, 0.2, 0.3)
  const BRUSH_OPEN = hand(-0.2, -0.15, -0.25, 0.3, 0.35, 0.35, 0.35)
  const TOOL_OPEN = hand(0, -0.3, 0, 0.5, 0.1, 0.2, 0.3)

  /**
   * Frame of a tip grip in the palm frame, measured on the Dex3 meshes: origin halfway between the closest
   * thumb-tip and index-tip surface points, y = thumb -> index, z = out past the fingertips (where the held
   * object extends), x = y × z.
   */
  const gripFrame = (grip: Pose) => {
    const sig = sigPose(grip)
    const hit = cached?.grips[gripIdx++]
    if (hit && Math.abs(hit.sig - sig) < 1e-6) {
      R.setPose(grip)
      record.grips.push(hit)
      return { m: new THREE.Matrix4().fromArray(hit.m), gap: hit.gap }
    }
    const live = gripFrameLive(grip)
    record.grips.push({ sig, m: live.m.toArray(), gap: live.gap })
    return live
  }
  const gripFrameLive = (grip: Pose) => {
    R.setPose(grip)
    const toPalm = palm.matrixWorld.clone().invert()
    const pads = (f: string) => {
      const mesh = R.link(`right_hand_${f}_link`).children.find((c) => (c as THREE.Mesh).isMesh && c.name.endsWith('_visual')) as THREE.Mesh
      const pos = mesh.geometry.attributes.position
      const tip = fingertipLocal(mesh.parent!).length()
      const m = toPalm.clone().multiply(mesh.matrixWorld)
      const out: THREE.Vector3[] = []
      const v = new THREE.Vector3()
      for (let i = 0; i < pos.count; i += 5) {
        v.fromBufferAttribute(pos, i)
        if (v.clone().applyMatrix4(mesh.matrix).length() > tip * 0.55) out.push(v.clone().applyMatrix4(m))
      }
      return out
    }
    const A = pads('thumb_2')
    const B = pads('index_1')
    let best = Infinity
    const pa = new THREE.Vector3()
    const pb = new THREE.Vector3()
    for (const a of A) for (const b of B) {
      const d = a.distanceToSquared(b)
      if (d < best) {
        best = d
        pa.copy(a)
        pb.copy(b)
      }
    }
    const y = pb.clone().sub(pa).normalize()
    const z = new THREE.Vector3(1, 0, 0).addScaledVector(y, -y.x).normalize()
    const x = new THREE.Vector3().crossVectors(y, z)
    return { m: new THREE.Matrix4().makeBasis(x, y, z).setPosition(pa.add(pb).multiplyScalar(0.5)), gap: Math.sqrt(best) }
  }
  /**
   * The grips above were fitted on the HD meshes. On the standard (mobile) meshes the pads sit a little
   * differently, so open each grip along the way to its open pose until the pad gap is at least `gap`.
   */
  const fitGap = (closed: Pose, open: Pose, gap: number) => {
    const at = (a: number) => Object.fromEntries(Object.keys(closed).map((k) => [k, THREE.MathUtils.lerp(open[k], closed[k], a)])) as Pose
    if (gripFrame(closed).gap >= gap) return closed
    let lo = 0.4
    let hi = 1
    for (let i = 0; i < 7; i++) {
      const mid = (lo + hi) / 2
      if (gripFrame(at(mid)).gap >= gap) lo = mid
      else hi = mid
    }
    return at(lo)
  }
  /** a tool held like a pen: its local -y (tip / pad) points out past the fingertips, local x = thumb -> index */
  const toolFrame = (grip: Pose) => {
    const f = gripFrame(grip).m
    const e = f.elements
    const gx = new THREE.Vector3(e[4], e[5], e[6]) // grip y (thumb -> index)
    const gz = new THREE.Vector3(e[8], e[9], e[10]) // grip z (past the fingertips)
    const ty = gz.clone().negate()
    return new THREE.Matrix4().makeBasis(gx, ty, new THREE.Vector3().crossVectors(gx, ty)).setPosition(new THREE.Vector3().setFromMatrixPosition(f))
  }

  let STICK = fitGap(dex3Grip('right', 1, 1, { pinch: true }), STICK_OPEN, 0.0008) // = the shared pinch
  const BRUSH = fitGap(hand(-0.2, -0.55, -0.68, 0.75, 0.9, 0.8, 0.8), BRUSH_OPEN, 0.0121)
  const TOOL = fitGap(hand(0, -0.85, 0, 1.05, 0.3, 1.3, 1.3), TOOL_OPEN, 0.0159) // middle tucked in: it would hang below the pad

  const ikErr: number[] = []
  /** contact keys (grasp, touch, pick, place) get a converged solve: the held object must land where it should */
  const solve = (goals: IKGoal[], grip: Pose, contact = false): Pose => {
    R.setPose(grip)
    const chain = ['waist_yaw_joint', 'right_shoulder_pitch_joint', 'right_shoulder_roll_joint', 'right_shoulder_yaw_joint', 'right_elbow_joint', 'right_wrist_roll_joint', 'right_wrist_pitch_joint', 'right_wrist_yaw_joint', 'waist_pitch_joint']
    const sig = r9(
      goals.reduce((a, g, i) => a + (g.weight ?? 1) * (i + 1) * (g.local.x + 3 * g.local.y + 7 * g.local.z + 11 * g.target.x + 13 * g.target.y + 17 * g.target.z), 0) +
        sigPose(grip) + chain.reduce((a, j, i) => a + R.getJoint(j) * (i + 2.11), 0) + (contact ? 0.5 : 0),
    )
    const hit = cached?.solves[solveIdx++]
    if (hit && Math.abs(hit.sig - sig) < 1e-6) {
      R.setPose(hit.pose)
      ikErr.push(hit.err)
      record.solves.push(hit)
      return { ...hit.pose }
    }
    // the waist pitch the key is solved with travels with the key (partial keys would otherwise inherit another lean)
    const out = { ...solveArm(R, 'right', goals, { ...solveOpts, iterations: contact ? 240 : 60 }), ...grip, waist_pitch_joint: R.getJoint('waist_pitch_joint') }
    ikErr.push(+goalError(R, 'right', goals[0]).toFixed(4))
    // store the solution at full precision so a cache hit reproduces it exactly
    record.solves.push({ sig, pose: { ...out }, err: ikErr[ikErr.length - 1] })
    return out
  }
  const palmMatrix = () => {
    R.update()
    return palm.matrixWorld.clone()
  }
  const local = (rel: THREE.Matrix4, p: [number, number, number]) => new THREE.Vector3(...p).applyMatrix4(rel)
  /** yaw of a frame's x axis about world up (same convention as frameGoals) */
  const yawOf = (m: THREE.Matrix4) => {
    const x = new THREE.Vector3(1, 0, 0).transformDirection(m)
    return Math.atan2(-x.z, x.x)
  }
  /** goals that put a palm-attached frame `rel` onto the world frame `M` */
  const matGoals = (rel: THREE.Matrix4, M: THREE.Matrix4, wUp = 0.9, wX = 0.5) => [
    { local: local(rel, [0, 0, 0]), target: local(M, [0, 0, 0]), weight: 1 },
    { local: local(rel, [0, 0.05, 0]), target: local(M, [0, 0.05, 0]), weight: wUp },
    { local: local(rel, [0.05, 0, 0]), target: local(M, [0.05, 0, 0]), weight: wX },
  ]
  /** lowest corner of a sticker pose above the surface under it (m) */
  const cornerClearance = (M: THREE.Matrix4) => {
    let low = Infinity
    const h = STICKER_SIZE / 2
    for (const [x, z] of [[-h, -h], [h, -h], [h, h], [-h, h]]) {
      const c = new THREE.Vector3(x, 0, z).applyMatrix4(M)
      low = Math.min(low, c.y - st.supportY(c.x, c.z))
    }
    return low
  }
  /** goals that put a palm-attached frame `rel` at world position c with its y up and its x along yaw */
  const frameGoals = (rel: THREE.Matrix4, c: THREE.Vector3, yaw = 0, wUp = 0.8, wYaw = 0.5) => [
    { local: local(rel, [0, 0, 0]), target: c, weight: 1 },
    { local: local(rel, [0, 0.05, 0]), target: c.clone().addScaledVector(UP, 0.05), weight: wUp },
    { local: local(rel, [0.05, 0, 0]), target: c.clone().add(new THREE.Vector3(Math.cos(yaw) * 0.05, 0, -Math.sin(yaw) * 0.05)), weight: wYaw },
  ]

  // ── tool phase: brush, held in the BRUSH tip grip (handle crosswise between thumb and index pads) ──
  const relBrush = (() => {
    const e = gripFrame(BRUSH).m.elements
    const gx = new THREE.Vector3(e[0], e[1], e[2])
    const gy = new THREE.Vector3(e[4], e[5], e[6])
    const by = gx.clone().negate() // handle top; the bristles point along grip x
    return new THREE.Matrix4().makeBasis(gy, by, new THREE.Vector3().crossVectors(gy, by)).setPosition(e[12], e[13], e[14])
  })()
  const brushO = new THREE.Vector3().setFromMatrixPosition(st.BRUSH_REST)
  const brushAxis = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(st.BRUSH_REST))
  const fingersFwd = new THREE.Vector3(0.45, 0, 1).normalize()
  R.setPose({ waist_pitch_joint: LEAN })
  const graspGoals = (o: THREE.Vector3) => [
    { local: local(relBrush, [0, 0, 0]), target: o, weight: 1 },
    { local: local(relBrush, [0, 0.06, 0]), target: o.clone().addScaledVector(brushAxis, 0.06), weight: 0.85 },
    { local: new THREE.Vector3(0.1, 0, 0), target: o.clone().addScaledVector(fingersFwd, 0.06), weight: 0.05 },
  ]
  let kBrushAt = solve(graspGoals(brushO), BRUSH_OPEN, true)
  // the grip must not push the bristles through the tin's floor: raise the grasp until they rest on it
  for (let i = 0; i < 3; i++) {
    const dip = POT.y + 0.003 - new THREE.Vector3(0, -0.127, 0).applyMatrix4(palmMatrix().multiply(relBrush)).y
    if (dip < 0.0002) break
    brushO.y += dip
    kBrushAt = solve(graspGoals(brushO), BRUSH_OPEN, true)
  }
  {
    // the brush stands in the pot where the grip actually closes (it leans a little; tip stays in the pot)
    const held = palmMatrix().multiply(relBrush)
    const tip = new THREE.Vector3(0, -0.125, 0).applyMatrix4(held)
    const heldAxis = new THREE.Vector3(0, 1, 0).transformDirection(held)
    if (Math.hypot(tip.x - POT.x, tip.z - POT.z) < 0.03 && heldAxis.angleTo(brushAxis) < 0.2) {
      st.BRUSH_REST.copy(held)
      brushO.setFromMatrixPosition(held)
      brushAxis.set(0, 1, 0).applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(held))
    }
  }
  const kBrushApproach = solve(graspGoals(brushO.clone().add(new THREE.Vector3(0.03, 0.07, -0.07))), BRUSH_OPEN)
  const kBrushGrip = { ...kBrushAt, ...BRUSH }
  const tipL = local(relBrush, [0, -0.125, 0])
  const topL = local(relBrush, [0, 0, 0])
  const tipRest = brushO.clone().addScaledVector(brushAxis, -0.125)
  const brushGoals = (tip: THREE.Vector3, axis: THREE.Vector3) => [
    { local: tipL, target: tip, weight: 1 },
    { local: topL, target: tip.clone().addScaledVector(axis.clone().normalize(), 0.125), weight: 0.85 },
  ]
  const lean = new THREE.Vector3(0.05, 1, -0.28).normalize()
  const kBrushUp = solve(brushGoals(tipRest.clone().add(new THREE.Vector3(0, 0.125, 0)), brushAxis), BRUSH)
  const kBrushDip = solve(brushGoals(tipRest.clone().add(new THREE.Vector3(0, 0.03, 0)), brushAxis), BRUSH)
  const kBrushUp2 = solve(brushGoals(tipRest.clone().add(new THREE.Vector3(0, 0.125, 0)), brushAxis), BRUSH)
  const kOverTarget = solve(brushGoals(TARGET.clone().add(new THREE.Vector3(0, 0.04, 0)), lean), BRUSH)
  const at = (dx: number, dz: number) => TARGET.clone().add(new THREE.Vector3(dx, -0.003, dz))
  const kContact = solve(brushGoals(at(0, 0), lean), BRUSH, true)
  const kStroke1 = solve(brushGoals(at(0.013, -0.007), lean), BRUSH, true)
  const kStroke2 = solve(brushGoals(at(-0.012, 0.005), lean), BRUSH, true)
  const kStroke3 = solve(brushGoals(at(0.008, 0.009), lean), BRUSH, true)
  const kContact2 = solve(brushGoals(at(0, 0), lean), BRUSH, true)
  const kOverTarget2 = solve(brushGoals(TARGET.clone().add(new THREE.Vector3(0, 0.05, 0)), lean), BRUSH)
  const kBrushUp3 = solve(brushGoals(tipRest.clone().add(new THREE.Vector3(0, 0.125, 0)), brushAxis), BRUSH)
  R.setPose(kBrushGrip)

  // ── sticker pinch: the tab of the sticker overhangs the fixture, thumb under it, index on top ──
  const STICK_OVERLAP = 0.006 // m of sticker between the pads
  /** sticker frame in the palm for a pinch pose; overlap > 0 = the pads would squeeze into it (m, all vertices) */
  const fitSticker = (pinch: Pose) => {
    const grip = gripFrame(pinch).m
    // tilt the sticker about the pad line (grip x) so that no other part of the finger dips through it
    const stickerAt = (phi: number) => grip.clone().multiply(new THREE.Matrix4().makeRotationX(phi)).multiply(new THREE.Matrix4().makeTranslation(0, 0, STICKER_SIZE / 2 - STICK_OVERLAP))
    const scan = (rel: THREE.Matrix4) => {
      R.setPose(pinch)
      const toS = palm.matrixWorld.clone().multiply(rel).invert()
      let pierce = 0
      let idxLow = Infinity
      let thumbHigh = -Infinity
      const v = new THREE.Vector3()
      palm.traverse((o) => {
        const mesh = o as THREE.Mesh
        if (!mesh.isMesh || !mesh.name.endsWith('_visual')) return
        const m = toS.clone().multiply(mesh.matrixWorld)
        const pos = mesh.geometry.attributes.position
        let above = 0
        let below = 0
        for (let i = 0; i < pos.count; i += 2) {
          v.fromBufferAttribute(pos, i).applyMatrix4(m)
          if (Math.abs(v.x) > STICKER_SIZE / 2 || Math.abs(v.z) > STICKER_SIZE / 2 || Math.abs(v.y) > 0.05) continue
          if (v.y > 0) above = Math.max(above, v.y)
          else below = Math.max(below, -v.y)
          if (Math.abs(v.y) < 0.02) {
            if (/index/.test(mesh.name)) idxLow = Math.min(idxLow, v.y)
            else if (/thumb/.test(mesh.name)) thumbHigh = Math.max(thumbHigh, v.y)
          }
        }
        if (!/index_1|thumb_2/.test(mesh.name)) pierce = Math.max(pierce, Math.min(above, below))
      })
      return { pierce, idxLow, thumbHigh }
    }
    let rel = stickerAt(0)
    let best = scan(rel)
    for (const deg of [-3, 3, -6, 6, -9, 9, -12, 12]) {
      if (best.pierce < 0.0003) break
      const r2 = stickerAt(THREE.MathUtils.degToRad(deg))
      const d = scan(r2)
      if (d.pierce < best.pierce - 0.0002) {
        best = d
        rel = r2
      }
    }
    // centre it between the thumb pad (below) and the index pad (above)
    let overlap = 0
    if (Number.isFinite(best.idxLow) && Number.isFinite(best.thumbHigh)) {
      rel.multiply(new THREE.Matrix4().makeTranslation(0, (best.idxLow + best.thumbHigh) / 2, 0))
      overlap = best.thumbHigh - best.idxLow
    }
    return { rel, overlap }
  }
  let { rel: relSticker, overlap } = fitSticker(STICK)
  // the pads still squeeze the sticker (standard mesh): open the pinch by that much and fit again
  for (let i = 0, gap = 0.0008; i < 3 && overlap > 0.0003; i++) {
    gap += overlap + 0.0002
    STICK = fitGap(dex3Grip('right', 1, 1, { pinch: true }), STICK_OPEN, gap)
    ;({ rel: relSticker, overlap } = fitSticker(STICK))
  }
  /** lowest clearance of the right hand above the basin deck / bench under it (current pose) */
  const handClearance = () => {
    R.update()
    let low = Infinity
    const v = new THREE.Vector3()
    palm.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh || !mesh.name.endsWith('_visual')) return
      const pos = mesh.geometry.attributes.position
      for (let i = 0; i < pos.count; i += 4) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
        low = Math.min(low, v.y - st.supportY(v.x, v.z))
      }
    })
    return low
  }
  // The arm reaches the tray with whatever yaw its joint limits allow, so the fixture (a prop) is turned to
  // match: the tab keeps overhanging its front edge and the pick needs no twist of the sticker.
  const trayOffset = st.STICKER_REST.clone().sub(st.tray.position)
  const restAt = (yaw: number, d = new THREE.Vector3()) => st.tray.position.clone().add(trayOffset.clone().add(d).applyAxisAngle(UP, yaw))
  let restYaw = 0
  let kTrayAt: Pose = {}
  for (let i = 0; i < 3; i++) {
    kTrayAt = solve(frameGoals(relSticker, restAt(restYaw), restYaw, 0.8, 0.02), STICK_OPEN, true)
    restYaw = yawOf(palmMatrix().multiply(relSticker))
  }
  st.tray.rotation.y = restYaw
  {
    // and slid (x/z) by the few mm the arm misses the tab by
    const c = new THREE.Vector3().setFromMatrixPosition(palmMatrix().multiply(relSticker))
    const miss = c.sub(restAt(restYaw)).setY(0)
    if (miss.length() < 0.03) st.tray.position.add(miss)
  }
  st.STICKER_REST.copy(restAt(restYaw))
  const stickerRest = st.STICKER_REST.clone()
  const stickerRestM = new THREE.Matrix4().compose(stickerRest, new THREE.Quaternion().setFromAxisAngle(UP, restYaw), new THREE.Vector3(1, 1, 1))
  const stickerGoals = (c: THREE.Vector3, yaw = restYaw) => frameGoals(relSticker, c, yaw)
  const failC = TARGET.clone().add(FAIL_OFFSET)
  const kTrayApproach = solve(stickerGoals(restAt(restYaw, new THREE.Vector3(0, 0.03, -0.045))), STICK_OPEN)
  const kPinch = { ...kTrayAt, ...STICK }
  R.setPose(kTrayAt)
  const kLift = solve(stickerGoals(stickerRest.clone().add(new THREE.Vector3(0, 0.1, 0))), STICK)
  const kOverPlace = solve(stickerGoals(failC.clone().add(new THREE.Vector3(0, 0.09, 0)), FAIL_YAW), STICK) // high enough to clear the basin rim on the way over
  // Laying it down: the hand (thumb under the tab) cannot get the tab down to the deck, so the sticker is
  // tilted about its far edge, the far edge touches the deck, and on release it falls flat about that edge.
  const landedFlat = st.onSurface(failC.x, failC.z, FAIL_YAW)
  const FAR = STICKER_SIZE / 2
  const tilted = (phi: number) => landedFlat.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, FAR)).multiply(new THREE.Matrix4().makeRotationX(phi)).multiply(new THREE.Matrix4().makeTranslation(0, 0, -FAR))
  let layTilt = 0
  let kContactS: Pose = {}
  for (const deg of [45, 60, 75]) {
    layTilt = THREE.MathUtils.degToRad(deg)
    kContactS = solve(matGoals(relSticker, tilted(layTilt)), STICK, true)
    if (handClearance() > 0.001) break
  }
  // the arm does not reach that tilt exactly: lift the pose until no corner and no finger dips into the deck
  let lift = 0
  for (let i = 0; i < 4; i++) {
    const dip = Math.max(0, 0.0003 - cornerClearance(palmMatrix().multiply(relSticker)), 0.0015 - handClearance())
    if (dip < 0.0002) break
    lift += dip
    kContactS = solve(matGoals(relSticker, tilted(layTilt).premultiply(new THREE.Matrix4().makeTranslation(0, lift, 0))), STICK, true)
  }
  // the pose just above it, also clear of the deck
  let kLower: Pose = {}
  for (let i = 0, up = lift + 0.014; i < 4; i++) {
    kLower = solve(matGoals(relSticker, tilted(layTilt).premultiply(new THREE.Matrix4().makeTranslation(0, up, 0))), STICK, true)
    const dip = 0.004 - handClearance()
    if (dip < 0.0002) break
    up += dip
  }
  R.setPose(kContactS)
  const stickerAtRelease = palmMatrix().multiply(relSticker)
  const kReleaseS = { ...kContactS, ...STICK_OPEN }
  R.setPose(kReleaseS)
  const kRetreat = solve(stickerGoals(failC.clone().add(new THREE.Vector3(-0.01, 0.075, -0.03)), FAIL_YAW), STICK_OPEN)
  const landedM = landedFlat

  // ── future kit: applicator held like a pen in the TOOL grip, the sticker on its pad (concept) ──
  R.setPose(idle)
  const relApp = toolFrame(TOOL)
  const PAD_Y = -0.033 // applicator pad face, applicator-local
  // the pad is round: the sticker's yaw on it is chosen below so that it lands square on the target
  const relSticker2 = relApp.clone().multiply(new THREE.Matrix4().makeTranslation(0, PAD_Y - 0.0004, 0))
  const padGoals = (p: THREE.Vector3) => frameGoals(relSticker2, p, 0, 0.9, 0)
  R.setPose({ ...kRetreat, waist_pitch_joint: 0 })
  const kKitApproach = solve(padGoals(stickerRest.clone().add(new THREE.Vector3(0, 0.06, 0))), TOOL)
  const kKitPick = solve(padGoals(stickerRest), TOOL, true)
  const sticker2Goals = (c: THREE.Vector3) => frameGoals(relSticker2, c, 0, 0.9, 0)
  const placedM = st.onSurface(TARGET.x, TARGET.z, 0)
  const exactC = new THREE.Vector3().setFromMatrixPosition(placedM)
  const kKitLift = solve(sticker2Goals(stickerRest.clone().add(new THREE.Vector3(0, 0.07, 0))), TOOL)
  const kKitOver = solve(sticker2Goals(exactC.clone().add(new THREE.Vector3(0, 0.05, 0))), TOOL, true)
  // press it on: lift the target by however much the held sticker would dip into the deck at a corner
  let kKitPlace: Pose = {}
  for (let i = 0, lift = 0; i < 3; i++) {
    kKitPlace = solve(sticker2Goals(exactC.clone().add(new THREE.Vector3(0, lift, 0))), TOOL, true)
    lift += Math.max(0, 0.0003 - cornerClearance(palmMatrix().multiply(relSticker2)))
  }
  R.setPose(kKitPlace)
  relSticker2.multiply(new THREE.Matrix4().makeRotationY(-yawOf(palmMatrix().multiply(relSticker2))))
  const sticker2AtRelease = palmMatrix().multiply(relSticker2)
  R.setPose(kKitPick)
  const sticker2RestM = new THREE.Matrix4().compose(stickerRest, new THREE.Quaternion().setFromAxisAngle(UP, yawOf(palmMatrix().multiply(relSticker2))), new THREE.Vector3(1, 1, 1))
  const kKitRetreat = solve(sticker2Goals(exactC.clone().add(new THREE.Vector3(-0.01, 0.07, -0.03))), TOOL)
  // via poses: on the way to / from the resting pose the hand passes high over the sticker stand and the bench edge
  const kViaOut = solve(stickerGoals(failC.clone().add(new THREE.Vector3(-0.1, 0.2, -0.12)), FAIL_YAW), STICK_OPEN)
  const kViaKitIn = solve(padGoals(stickerRest.clone().add(new THREE.Vector3(-0.03, 0.17, -0.07))), TOOL)
  const kViaKitOut = solve(sticker2Goals(exactC.clone().add(new THREE.Vector3(-0.1, 0.2, -0.12))), TOOL)
  // and lifts straight up out of the resting pose (in front of the bench) before swinging over it
  R.setPose(idle)
  const restHand = palm.getWorldPosition(new THREE.Vector3())
  const upGoals = () => pointGoals(new THREE.Vector3(), new THREE.Vector3(restHand.x, BENCH_Y + 0.12, restHand.z), [{ local: new THREE.Vector3(1, 0, 0), world: new THREE.Vector3(0, -1, -0.2), weight: 1 }])
  const kViaUp = solve(upGoals(), STICK_OPEN)
  const kViaUpTool = solve(upGoals(), TOOL)

  R.setPose(idle)
  const keys: PoseKey[] = [
    { t: 0, pose: idle },
    { t: 4.2, pose: idle },
    { t: 5.2, pose: { ...idle, ...look }, label: 'perceive' },
    { t: 7.4, pose: { ...idle, ...look } },
    { t: 8.6, pose: kBrushApproach, label: 'tool' },
    { t: 9.4, pose: kBrushAt },
    { t: T.brushGrip, pose: kBrushGrip, ease: 'smooth' },
    { t: 10.4, pose: kBrushUp },
    { t: 10.9, pose: kBrushDip },
    { t: 11.4, pose: kBrushUp2 },
    { t: 12.3, pose: kOverTarget },
    { t: T.contact0, pose: kContact },
    { t: 13.1, pose: kStroke1, ease: 'smooth' },
    { t: 13.5, pose: kStroke2, ease: 'smooth' },
    { t: 13.9, pose: kStroke3, ease: 'smooth' },
    { t: T.contact1, pose: kContact2, ease: 'smooth' },
    { t: 14.7, pose: kOverTarget2 },
    { t: 15.6, pose: kBrushUp3 },
    { t: 16.1, pose: kBrushGrip },
    { t: T.brushRelease, pose: kBrushAt, ease: 'smooth' },
    { t: 16.9, pose: kBrushApproach },
    { t: 17.8, pose: kTrayApproach, label: 'pinch' },
    { t: 18.4, pose: kTrayAt },
    { t: T.pinch, pose: kPinch, ease: 'smooth' },
    { t: 19.6, pose: kLift },
    { t: 21.2, pose: kOverPlace, label: 'place' },
    { t: 22.4, pose: kLower },
    { t: 23.4, pose: kContactS },
    { t: T.release, pose: kReleaseS, ease: 'smooth' },
    { t: 24.8, pose: kRetreat },
    { t: 26.8, pose: kRetreat },
    { t: 28.0, pose: kViaOut },
    { t: 28.7, pose: kViaUp },
    { t: 29.4, pose: idle, label: 'verdict' },
    { t: 32.6, pose: { ...idle, ...TOOL }, label: 'future' },
    { t: 33.0, pose: kViaUpTool },
    { t: 33.4, pose: kViaKitIn },
    { t: 33.8, pose: kKitApproach },
    { t: T.kitPick, pose: kKitPick },
    { t: 35.3, pose: kKitLift },
    { t: 36.6, pose: kKitOver },
    { t: T.kitRelease, pose: kKitPlace },
    { t: 38.3, pose: kKitRetreat },
    { t: 38.8, pose: kViaKitOut },
    { t: 39.3, pose: kViaUpTool },
    { t: 39.8, pose: { ...idle, ...TOOL } },
    { t: DURATION, pose: idle },
  ]
  const tl = new PoseTimeline(R, keys, { loop: true, autoplay: false })

  // ── director camera ──
  const S = (t: number, position: [number, number, number], target: [number, number, number], fov = 32) => ({ t, shot: { position, target, fov } as Shot })
  const shots = [
    S(0, [-1.2, 1.58, 2.4], [-0.05, 0.98, 0.36], 32),
    S(4, [-0.72, 1.44, 1.58], [-0.05, 0.95, 0.4], 30),
    S(6.6, [0.58, 1.86, 0.12], [-0.06, 0.9, 0.45], 38),
    // arc over the robot's head: the straight move from the over-the-shoulder view to the tool shot passed half a
    // metre in front of its face (QA 12/2026: a frame of helmet and torso filled the screen)
    S(7.5, [-0.28, 2.08, 0.98], [-0.12, 0.9, 0.4], 36),
    S(8.4, [-1.05, 1.3, 1.05], [-0.3, 0.92, 0.28], 32),
    S(11.6, [-0.95, 1.22, 0.98], [-0.24, 0.93, 0.34], 30),
    // brush strokes + sticker pinch: the close-ups stay ~1 m from the hand (fov 32-34) so the low-poly Dex3 facets
    // never fill a big screen (QA 12/2026: 0.6 m at fov 28 was too close)
    S(12.6, [-0.74, 1.3, 1.08], [-0.07, 0.9, 0.41], 33),
    S(14.6, [-0.7, 1.28, 1.12], [-0.07, 0.9, 0.41], 32),
    S(16.6, [-0.95, 1.3, 1.1], [-0.27, 0.86, 0.33], 32),
    S(18.0, [-0.86, 1.18, 1.08], [-0.24, 0.83, 0.37], 33),
    S(20.2, [-0.82, 1.22, 1.06], [-0.2, 0.86, 0.38], 33),
    // placement: top-down over the decor spot, pulled up to ~0.75 m
    S(21.6, [-0.2, 1.56, 0.74], [-0.06, 0.9, 0.4], 34),
    S(27.6, [-0.17, 1.5, 0.71], [-0.06, 0.9, 0.41], 32),
    S(29.4, [-1.6, 1.7, 2.6], [0, 0.95, 0.3], 32),
    S(31.6, [-1.5, 1.6, 2.5], [0, 0.98, 0.3], 32),
    S(33.6, [0.95, 1.5, 2.0], [-0.05, 1.0, 0.36], 32),
    S(35.4, [-0.9, 1.44, 1.1], [-0.2, 0.88, 0.34], 32),
    S(37.0, [-0.2, 1.54, 0.74], [-0.06, 0.9, 0.4], 34),
    S(38.8, [-0.36, 1.5, 0.94], [-0.06, 0.92, 0.4], 33),
    S(DURATION, [-1.2, 1.58, 2.4], [-0.05, 0.98, 0.36], 32),
  ]
  function shotAt(t: number): Shot {
    let i = 1
    while (i < shots.length - 1 && shots[i].t < t) i++
    const a = shots[i - 1]
    const b = shots[i]
    const k = THREE.MathUtils.clamp((t - a.t) / Math.max(0.001, b.t - a.t), 0, 1)
    return lerpShot(a.shot, b.shot, ease.inOutCubic(k))
  }

  // ── seek: robot + props + FX ──
  const m = new THREE.Matrix4()
  const pA = new THREE.Vector3()
  const qA = new THREE.Quaternion()
  const sA = new THREE.Vector3()
  const pB = new THREE.Vector3()
  const qB = new THREE.Quaternion()
  const sB = new THREE.Vector3()
  const lerpM = (a: THREE.Matrix4, b: THREE.Matrix4, k: number, out: THREE.Matrix4) => {
    a.decompose(pA, qA, sA)
    b.decompose(pB, qB, sB)
    return out.compose(pA.lerp(pB, k), qA.slerp(qB, k), sA.lerp(sB, k))
  }
  const failCenter = new THREE.Vector3().setFromMatrixPosition(landedM)
  let aiView = false

  function seek(t: number) {
    t = THREE.MathUtils.clamp(t, 0, DURATION)
    tl.seek(t)
    // real -> digital twin (concept) for the future-kit run
    const scan = sstep(T.kitOn, T.kitOn + 1.1, t) * (1 - sstep(T.kitOff + 0.2, DURATION - 0.1, t))
    R.setScan(scan, 'down')
    // outside the kit the scan plane sat only ~2 cm above the pose bounds (measured before this frame's pose update):
    // a fast head move pushed the head top through it, and it flashed as an orange cap. All silver: plane far away.
    if (scan <= 1e-4) R.uniforms.uCut.value = 100
    R.update()

    // brush: held in the tip grip; short blends hide the remaining IK error (mm) when it is picked up / put back
    if (t > T.brushGrip - GRAB && t < T.brushRelease + GRAB) {
      const k = sstep(T.brushGrip - GRAB, T.brushGrip + GRAB, t) * (1 - sstep(T.brushRelease - GRAB, T.brushRelease + GRAB, t))
      lerpM(st.BRUSH_REST, m.copy(palm.matrixWorld).multiply(relBrush), k, st.brush.matrix)
    } else st.brush.matrix.copy(st.BRUSH_REST)
    st.brush.matrixWorldNeedsUpdate = true
    const contact = win(t, T.contact0 - 0.1, T.contact1 + 0.1, 0.15)
    st.bend.value = contact * (0.55 + 0.45 * Math.sin((t - T.contact0) * 7.8))
    st.glueProgress.value = sstep(T.contact0, T.contact1, t)

    // sticker 1 (fails)
    const sk = st.sticker
    if (t < T.pinch - GRAB) {
      sk.mesh.matrix.copy(stickerRestM)
      sk.curl.value = 0
      sk.crease.value = 0
    } else if (t < T.release) {
      lerpM(stickerRestM, m.copy(palm.matrixWorld).multiply(relSticker), sstep(T.pinch - GRAB, T.pinch + GRAB, t), sk.mesh.matrix)
      sk.curl.value = 0 // held flat at its tab: a curled corner would bend into the index finger
      sk.crease.value = 0
    } else {
      // released: it falls flat about its far edge (which stays on the deck), creased and off target
      const k = sstep(T.release, T.land, t)
      const fall = tilted(layTilt * (1 - k * k))
      lerpM(stickerAtRelease, fall, Math.min(1, k * 4), sk.mesh.matrix)
      sk.curl.value = 0
      sk.crease.value = k
    }
    sk.mesh.matrixAutoUpdate = false
    sk.mesh.matrixWorldNeedsUpdate = true
    const fadeFail = 1 - sstep(T.kitOn, T.kitOn + 1.2, t)
    sk.mat.opacity = fadeFail
    sk.mesh.visible = fadeFail > 0.01

    // sticker 2 (future kit, clean)
    const s2 = st.sticker2
    s2.mesh.visible = t >= T.kitOn
    s2.mesh.matrixAutoUpdate = false
    if (t < T.kitPick - GRAB) s2.mesh.matrix.copy(sticker2RestM)
    else if (t < T.kitRelease) lerpM(sticker2RestM, m.copy(palm.matrixWorld).multiply(relSticker2), sstep(T.kitPick - GRAB, T.kitPick + GRAB, t), s2.mesh.matrix)
    else lerpM(sticker2AtRelease, placedM, sstep(T.kitRelease, T.kitRelease + 0.3, t), s2.mesh.matrix)
    s2.mesh.matrixWorldNeedsUpdate = true
    s2.mat.opacity = sstep(T.kitOn, T.kitOn + 0.8, t) * (1 - sstep(DURATION - 0.8, DURATION, t))

    // applicator + future kit
    const kit = sstep(T.kitOn, T.kitOn + 1, t) * (1 - sstep(T.kitOff, T.kitOff + 1, t))
    st.applicator.visible = kit > 0.01
    if (st.applicator.visible) {
      st.applicator.matrixAutoUpdate = false
      st.applicator.matrix.copy(palm.matrixWorld).multiply(relApp).multiply(m.makeScale(kit, kit, kit))
      st.applicator.matrixWorldNeedsUpdate = true
    }
    st.setFutureKit(kit, t)

    // perception
    const per = win(t, 4.3, 8.2, 0.5)
    st.sweep.value = sstep(4.4, 7.2, t)
    st.cloudOpacity.value = Math.max(per, aiView ? 0.32 : 0)
    st.cloud.visible = st.cloudOpacity.value > 0.01
    if (aiView && per < 0.01) st.sweep.value = 1
    st.det.visible = aiView || win(t, 5.6, 8.2, 0.2) > 0.5
    st.axes.visible = aiView || win(t, 6.2, 8.6, 0.2) > 0.5 || win(t, 36.4, 39.6) > 0.5
    const ringsOn = aiView || win(t, 20.8, 28.4) > 0.5 || win(t, 36.2, 39.8) > 0.5
    st.rings.forEach((r) => (r.visible = ringsOn))
    // error vector after landing
    const err = t > T.land && t < 32
    st.errorArrow.visible = err
    if (err) st.setErrorArrow(TARGET, failCenter)
  }

  /** HUD readouts for time t (illustrative values; hardware facts come from the brief). */
  function state(t: number) {
    const beat = BEATS.find((b) => t >= b.t0 && t < b.t1) ?? BEATS[BEATS.length - 1]
    const contact = win(t, T.contact0, T.contact1, 0.12)
    // relative force: oscillates around and over the (unknown) target band during the strokes
    const force = contact * (0.42 + 0.2 * Math.sin((t - T.contact0) * 7.8) + 0.12 * Math.sin(t * 23.1))
    const grip = win(t, T.brushGrip, T.brushRelease, 0.2)
    const pinch = win(t, T.pinch, T.release, 0.15)
    const kitPinch = win(t, T.kitPick, T.kitRelease, 0.15)
    return {
      t, beat, force, contact,
      gripBrush: grip, pinch, kitPinch,
      perceive: win(t, 4.3, 8.2, 0.3),
      occluded: win(t, 21.0, 24.6, 0.2),
      error: t > T.land && t < 32 ? sstep(T.land, T.land + 0.5, t) : 0,
      verdict: win(t, T.verdict, 32, 0.4),
      future: sstep(T.kitOn, T.kitOn + 0.6, t) * (1 - sstep(DURATION - 0.6, DURATION, t)),
      clean: t > T.kitRelease + 0.3 && t < DURATION - 0.4 ? 1 : 0,
      desat: win(t, T.verdict - 0.2, 32.2, 0.6),
    }
  }
  /** 33 tactile values (0..1) in 9 groups: thumb/index/middle tip + pad, 3 palm groups. Schematic. */
  const tact = new Float32Array(33)
  const GROUPS = [4, 3, 4, 3, 4, 3, 4, 4, 4] // thumbTip, thumbPad, indexTip, indexPad, middleTip, middlePad, palm x3 = 33
  function tactile(t: number) {
    const st2 = state(t)
    let i = 0
    GROUPS.forEach((n, g) => {
      for (let k = 0; k < n; k++, i++) {
        const noise = 0.5 + 0.5 * Math.sin(t * (9 + i * 1.7) + i * 2.3)
        let v = 0.02 * noise
        // power grasp on the brush: fingers + palm
        v += st2.gripBrush * (g === 0 || g === 2 || g === 4 ? 0.55 : g >= 6 ? 0.4 : 0.3) * (0.7 + 0.3 * noise)
        // brush contact force travels into the hand
        v += st2.contact * st2.force * (g >= 6 ? 0.5 : 0.25)
        // pinch: thumb tip + index tip only, uneven (no feedback loop in the model)
        v += (st2.pinch + st2.kitPinch * 0.6) * (g === 0 || g === 2 ? 0.8 : g === 1 || g === 3 ? 0.2 : 0) * (0.55 + 0.45 * noise)
        tact[i] = THREE.MathUtils.clamp(v, 0, 1)
      }
    })
    return tact
  }

  return {
    seek, state, tactile, shotAt, timeline: tl, duration: DURATION, beats: BEATS, T,
    setAiView(v: boolean) {
      aiView = v
    },
    get aiView() {
      return aiView
    },
    GROUPS,
    ikErr,
    /** what this build computed / reused (scripts/build-touchtest-cache.mjs reads it) */
    cacheKey: meshKey,
    cacheEntry: record,
  }
}
