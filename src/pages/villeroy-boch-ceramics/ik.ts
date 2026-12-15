/**
 * UC-02 page-local inverse kinematics for the real G1 arm chain (page-owned, no shared change).
 *
 * Multi-point CCD: every goal is a point fixed in the PALM frame that should land on a world target.
 * Using 2–3 points per key gives position + orientation without a full 6-DoF solver.
 * For each joint the optimal angle about its axis is closed-form:
 *   θ = atan2( Σ w·a·(u×v), Σ w·(u·v) )   with u, v = effector / target vectors projected ⟂ axis.
 * Joint limits come from the real URDF (g1-rig.json via G1.limits), optionally tightened per call.
 *
 * Used only to pre-compute ILLUSTRATIVE keyframes at load time (no recording exists for UC-02).
 */
import * as THREE from 'three'
import type { G1, Pose, Side } from '../../shared/three'

export interface IKGoal {
  /** point in palm-local coordinates (metres) */
  local: THREE.Vector3
  /** world target */
  target: THREE.Vector3
  weight?: number
}

const ARM = ['shoulder_pitch', 'shoulder_roll', 'shoulder_yaw', 'elbow', 'wrist_roll', 'wrist_pitch', 'wrist_yaw']

export interface SolveOptions {
  iterations?: number
  /** extra joints prepended to the chain, e.g. ['waist_yaw_joint'] */
  extra?: string[]
  /** tighter limits for selected joints */
  clamp?: Record<string, [number, number]>
  /** per-joint step damping (0..1), default 0.9 */
  damping?: number
}

const _c = new THREE.Vector3()
const _a = new THREE.Vector3()
const _u = new THREE.Vector3()
const _v = new THREE.Vector3()
const _e = new THREE.Vector3()
const _x = new THREE.Vector3()
const _q = new THREE.Quaternion()

/** Solve the given goals for one arm, starting from the robot's current pose. Leaves the robot in the solution. */
export function solveArm(robot: G1, side: Side, goals: IKGoal[], opts: SolveOptions = {}): Pose {
  const names = [...(opts.extra ?? []), ...ARM.map((j) => `${side}_${j}_joint`)]
  const palm = robot.palm(side)
  const iters = opts.iterations ?? 60
  const damp = opts.damping ?? 0.9
  robot.update()
  for (let it = 0; it < iters; it++) {
    for (let j = names.length - 1; j >= 0; j--) {
      const name = names[j]
      const b = robot.joints.get(name)
      if (!b) continue
      b.node.getWorldPosition(_c)
      b.node.getWorldQuaternion(_q)
      _a.copy(b.axis).applyQuaternion(_q).normalize()
      let num = 0
      let den = 0
      for (const g of goals) {
        const w = g.weight ?? 1
        _e.copy(g.local)
        palm.localToWorld(_e)
        _u.subVectors(_e, _c)
        _u.addScaledVector(_a, -_u.dot(_a))
        _v.subVectors(g.target, _c)
        _v.addScaledVector(_a, -_v.dot(_a))
        num += w * _a.dot(_x.crossVectors(_u, _v))
        den += w * _u.dot(_v)
      }
      const d = Math.atan2(num, den) * damp
      if (!Number.isFinite(d)) continue
      let v = robot.getJoint(name) + d
      const c = opts.clamp?.[name]
      if (c) v = THREE.MathUtils.clamp(v, c[0], c[1])
      robot.setJoint(name, v)
      // only this joint's subtree moved (its ancestors are unchanged)
      b.node.updateMatrixWorld(true)
    }
  }
  robot.update()
  return robot.getPose(names)
}

/** Remaining position error of the first goal (metres) — handy for dev checks. */
export function goalError(robot: G1, side: Side, g: IKGoal) {
  const p = robot.palm(side).localToWorld(g.local.clone())
  return p.distanceTo(g.target)
}

/**
 * Build goals: a point that must hit `target`, plus orientation helpers.
 *   dirs: palm-local direction -> desired world direction (each adds a point 6 cm along it).
 */
export function pointGoals(
  local: THREE.Vector3,
  target: THREE.Vector3,
  dirs: { local: THREE.Vector3; world: THREE.Vector3; weight?: number }[] = [],
  lever = 0.06,
): IKGoal[] {
  const out: IKGoal[] = [{ local: local.clone(), target: target.clone(), weight: 1 }]
  for (const d of dirs) {
    out.push({
      local: local.clone().addScaledVector(d.local.clone().normalize(), lever),
      target: target.clone().addScaledVector(d.world.clone().normalize(), lever),
      weight: d.weight ?? 0.5,
    })
  }
  return out
}
