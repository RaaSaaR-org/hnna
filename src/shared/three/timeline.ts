import * as THREE from 'three'
import type { G1 } from './robot'
import type { Pose } from './poses'

export const ease = {
  linear: (x: number) => x,
  smooth: (x: number) => x * x * (3 - 2 * x),
  smoother: (x: number) => x * x * x * (x * (x * 6 - 15) + 10),
  inOutCubic: (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
  outExpo: (x: number) => (x === 1 ? 1 : 1 - Math.pow(2, -10 * x)),
  outBack: (x: number) => 1 + 2.2 * Math.pow(x - 1, 3) + 1.2 * Math.pow(x - 1, 2),
}
export type EaseName = keyof typeof ease
export type EaseFn = (x: number) => number

/** Interpolate two poses (union of keys; a missing key falls back to the other pose, then 0). */
export function blendPoses(a: Pose, b: Pose, t: number, easing: EaseFn | EaseName = 'smooth'): Pose {
  const f = typeof easing === 'function' ? easing : ease[easing]
  const k = f(THREE.MathUtils.clamp(t, 0, 1))
  const o: Pose = {}
  for (const n of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const va = a[n] ?? b[n] ?? 0
    const vb = b[n] ?? a[n] ?? 0
    o[n] = va + (vb - va) * k
  }
  return o
}

export interface PoseKey {
  /** seconds */
  t: number
  pose: Pose
  /** easing INTO this key from the previous one */
  ease?: EaseFn | EaseName
  /** optional label, e.g. 'grasp' — returned by labelAt() for HUD readouts */
  label?: string
}

/**
 * Keyframed pose animation for the illustrative use-case motions (no IK, no physics).
 *   const tl = new PoseTimeline(robot, [
 *     { t: 0, pose: POSES.ready },
 *     { t: 1.2, pose: { ...POSES.sheetReach }, label: 'reach' },
 *     { t: 1.8, pose: dex3Grip('right', 1), label: 'grasp' },   // partial pose: only fingers move
 *     { t: 3.0, pose: POSES.sheetLift, label: 'lift' },
 *   ], { loop: true })
 *   scene.onTick((dt) => tl.tick(dt))          // or tl.seek(scrollProgress * tl.duration)
 * Partial keys inherit the joints of the previous accumulated pose.
 */
export class PoseTimeline {
  private keys: { t: number; pose: Pose; ease: EaseFn; label?: string }[] = []
  time = 0
  speed = 1
  playing = true
  loop: boolean
  onLabel?: (label: string) => void
  private lastLabel = ''

  constructor(
    private robot: G1,
    keys: PoseKey[],
    opts: { loop?: boolean; autoplay?: boolean } = {},
  ) {
    this.loop = opts.loop ?? false
    this.playing = opts.autoplay ?? true
    this.setKeys(keys)
  }
  setKeys(keys: PoseKey[]) {
    const sorted = [...keys].sort((a, b) => a.t - b.t)
    let acc: Pose = {}
    this.keys = sorted.map((k) => {
      acc = { ...acc, ...k.pose }
      const e = k.ease ?? 'smoother'
      return { t: k.t, pose: acc, ease: typeof e === 'function' ? e : ease[e], label: k.label }
    })
    // backfill: give earlier keys every joint later keys use, so blends never jump from 0
    const all = this.keys.at(-1)?.pose ?? {}
    for (const k of this.keys) for (const n in all) if (!(n in k.pose)) k.pose[n] = this.robot.getJoint(n)
  }
  get duration() {
    return this.keys.at(-1)?.t ?? 0
  }
  /** Pose at time t (no side effects). */
  sample(t: number): Pose {
    const k = this.keys
    if (!k.length) return {}
    if (t <= k[0].t) return k[0].pose
    if (t >= k[k.length - 1].t) return k[k.length - 1].pose
    let i = 1
    while (k[i].t < t) i++
    const a = k[i - 1]
    const b = k[i]
    return blendPoses(a.pose, b.pose, (t - a.t) / (b.t - a.t), b.ease)
  }
  labelAt(t: number) {
    let l = ''
    for (const k of this.keys) if (k.t <= t && k.label) l = k.label
    return l
  }
  seek(t: number) {
    this.time = THREE.MathUtils.clamp(t, 0, this.duration)
    this.robot.setPose(this.sample(this.time))
    const l = this.labelAt(this.time)
    if (l !== this.lastLabel) {
      this.lastLabel = l
      if (l) this.onLabel?.(l)
    }
  }
  /** Seek by normalised progress 0..1 (handy for ScrollTrigger). */
  progress(p: number) {
    this.seek(p * this.duration)
  }
  tick(dt: number) {
    if (!this.playing) return
    let t = this.time + dt * this.speed
    if (t > this.duration) t = this.loop ? t % (this.duration || 1) : this.duration
    this.seek(t)
  }
  play() {
    this.playing = true
  }
  pause() {
    this.playing = false
  }
}

/**
 * Tween from the robot's current pose to a target pose. Resolves when done.
 * Drive it from the scene loop: `await animatePose(scene, robot, POSES.wave, 0.8)`.
 */
export function animatePose(
  host: { onTick: (fn: (dt: number) => void) => () => void },
  robot: G1,
  target: Pose,
  duration = 0.8,
  easing: EaseFn | EaseName = 'smoother',
): Promise<void> {
  const from = robot.getPose(Object.keys(target))
  if (duration <= 0) {
    robot.setPose(target)
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    let t = 0
    const off = host.onTick((dt) => {
      t += dt
      robot.setPose(blendPoses(from, target, t / duration, easing))
      if (t >= duration) {
        off()
        resolve()
      }
    })
  })
}
