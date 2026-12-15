/**
 * Camera for the robot visit: orbit around the G1 (limited polar range and fixed radius per viewpoint, so every
 * angle stays inside the cleaner part of the reconstruction), first-person look for the head camera and the photo
 * spot, and smooth flights between viewpoints that arc around the robot instead of cutting through it.
 */
import { THREE } from '../../shared/three'

export interface Pose {
  pos: THREE.Vector3
  target: THREE.Vector3
  fov: number
}
export type Mode = 'orbit' | 'look'

const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)
const wrapPi = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

export class ViewController {
  mode: Mode = 'orbit'
  readonly pos = new THREE.Vector3()
  readonly target = new THREE.Vector3()
  fov = 50
  /** orbit: angles of the camera around target (azimuth about +y, polar from +y) */
  private az = 0
  private pol = 1.2
  private r = 3
  private azVel = 0
  private polVel = 0
  polMin = 0.08
  polMax = 1.42
  /** orbit azimuth limits: centre (radians, same convention as az) and half range */
  azCenter = 0
  azHalf = Math.PI
  /** look: yaw / pitch offsets from the base direction, limited */
  private yaw = 0
  private pitch = 0
  private yawVel = 0
  private pitchVel = 0
  private baseYaw = 0
  private basePitch = 0
  private lookDist = 2
  lookYawLimit = Math.PI
  lookPitchLimit = 0.9
  private fly: null | { from: Pose; to: Pose; t: number; d: number; done: () => void; pivot: THREE.Vector3; mode: Mode } = null
  /** custom path (intro): returns the pose at k in 0..1 */
  private path: null | { fn: (k: number) => Pose; t: number; d: number; done: () => void; mode: Mode } = null
  private dragging = false
  /** called when the user starts interacting */
  onUserInput?: () => void
  /** auto orbit speed (rad/s) while idle */
  autoOrbit = 0
  /** idle sway (orbit mode): after `swayDelay` s without input the camera drifts ±swayAmp rad around where it rests,
   *  one cycle per `swayPeriod` s, so a held frame never looks frozen. Any input or flight restarts the wait. */
  swayAmp = 0
  swayPeriod = 40
  swayDelay = 4
  private swayPh = 0
  /** constant orbit speed (rad/s) without delay, e.g. a slow move at the end of the guided tour; 0 = off */
  drift = 0
  private driftV = 0
  private idle = 0

  constructor(
    private camera: THREE.PerspectiveCamera,
    readonly pivot: THREE.Vector3,
  ) {}

  get busy() {
    return !!(this.fly || this.path)
  }
  get isDragging() {
    return this.dragging
  }

  /** Jump to a pose. */
  set(p: Pose, mode: Mode) {
    this.fly = null
    this.path = null
    this.mode = mode
    this.pos.copy(p.pos)
    this.target.copy(p.target)
    this.fov = p.fov
    this.syncParams()
    this.apply()
  }

  /** Fly to a pose (arcs around the robot). Resolves at the end, or when superseded. */
  flyTo(p: Pose, mode: Mode, duration = 1.8): Promise<void> {
    this.fly?.done()
    this.path?.done()
    this.path = null
    return new Promise((done) => {
      if (duration <= 0.01) {
        this.set(p, mode)
        done()
        return
      }
      this.fly = { from: this.current(), to: { pos: p.pos.clone(), target: p.target.clone(), fov: p.fov }, t: 0, d: duration, done, pivot: this.pivot.clone(), mode }
    })
  }

  /** Follow a custom path (the intro flight). */
  follow(fn: (k: number) => Pose, mode: Mode, duration: number): Promise<void> {
    this.fly?.done()
    this.fly = null
    this.path?.done()
    return new Promise((done) => {
      this.path = { fn, t: 0, d: duration, done, mode }
    })
  }

  /** Finish any running flight at once. */
  finish() {
    if (this.fly) {
      const f = this.fly
      this.fly = null
      this.mode = f.mode
      this.pos.copy(f.to.pos)
      this.target.copy(f.to.target)
      this.fov = f.to.fov
      this.syncParams()
      this.apply()
      f.done()
    }
    if (this.path) {
      const p = this.path
      this.path = null
      const e = p.fn(1)
      this.mode = p.mode
      this.pos.copy(e.pos)
      this.target.copy(e.target)
      this.fov = e.fov
      this.syncParams()
      this.apply()
      p.done()
    }
  }

  current(): Pose {
    return { pos: this.pos.clone(), target: this.target.clone(), fov: this.fov }
  }

  /** Drag input in pixels (dx, dy) relative to the element height. */
  drag(dxPx: number, dyPx: number, heightPx: number) {
    if (this.busy) return
    const k = Math.PI / Math.max(300, heightPx)
    if (this.mode === 'orbit') {
      this.azVel = -dxPx * k * 1.3
      this.polVel = -dyPx * k
      this.az += this.azVel
      this.clampAz()
      this.pol = THREE.MathUtils.clamp(this.pol + this.polVel, this.polMin, this.polMax)
    } else {
      const f = (this.fov / 60) * 0.9
      this.yawVel = dxPx * k * f
      this.pitchVel = dyPx * k * f
      this.yaw = THREE.MathUtils.clamp(this.yaw + this.yawVel, -this.lookYawLimit, this.lookYawLimit)
      this.pitch = THREE.MathUtils.clamp(this.pitch + this.pitchVel, -this.lookPitchLimit, this.lookPitchLimit)
    }
    this.idle = 0
    this.swayPh = 0
  }
  startDrag() {
    this.dragging = true
    this.azVel = this.polVel = this.yawVel = this.pitchVel = 0
    this.driftV = 0
    this.onUserInput?.()
  }
  endDrag() {
    this.dragging = false
  }
  /** Keyboard nudge (radians). */
  nudge(dAz: number, dPol: number) {
    if (this.busy) return
    this.onUserInput?.()
    this.idle = 0
    this.swayPh = 0
    if (this.mode === 'orbit') {
      this.azVel = dAz
      this.polVel = dPol
    } else {
      this.yawVel = -dAz
      this.pitchVel = dPol
    }
  }

  private clampAz() {
    if (this.azHalf >= Math.PI) return
    const d = wrapPi(this.az - this.azCenter)
    if (Math.abs(d) > this.azHalf) {
      this.az = this.azCenter + Math.sign(d) * this.azHalf
      this.azVel = 0
    }
  }

  /** Re-derive orbit / look parameters from pos + target (after set / fly). */
  private syncParams() {
    const d = this.pos.clone().sub(this.target)
    this.r = Math.max(0.05, d.length())
    this.az = Math.atan2(d.x, d.z)
    this.pol = Math.acos(THREE.MathUtils.clamp(d.y / this.r, -1, 1))
    this.pol = THREE.MathUtils.clamp(this.pol, this.polMin, this.polMax)
    const f = this.target.clone().sub(this.pos).normalize()
    this.baseYaw = Math.atan2(-f.x, -f.z)
    this.basePitch = Math.asin(THREE.MathUtils.clamp(f.y, -1, 1))
    this.lookDist = Math.max(1, this.target.distanceTo(this.pos))
    this.yaw = this.pitch = 0
    this.azVel = this.polVel = this.yawVel = this.pitchVel = 0
    this.idle = 0
    this.swayPh = 0
    this.driftV = 0
  }

  private apply() {
    this.camera.position.copy(this.pos)
    this.camera.lookAt(this.target)
    if (Math.abs(this.camera.fov - this.fov) > 1e-3) {
      this.camera.fov = this.fov
      this.camera.updateProjectionMatrix()
    }
    this.camera.updateMatrixWorld()
  }

  update(dt: number) {
    if (this.path) {
      const p = this.path
      p.t += dt
      const k = Math.min(1, p.t / p.d)
      const e = p.fn(k)
      this.pos.copy(e.pos)
      this.target.copy(e.target)
      this.fov = e.fov
      this.apply()
      if (k >= 1) {
        this.path = null
        this.mode = p.mode
        this.syncParams()
        p.done()
      }
      return
    }
    if (this.fly) {
      const f = this.fly
      f.t += dt
      const k = Math.min(1, f.t / f.d)
      const e = easeInOut(k)
      // spherical interpolation of the camera around the pivot (robot), linear target and fov
      const a = f.from.pos.clone().sub(f.pivot)
      const b = f.to.pos.clone().sub(f.pivot)
      const ra = a.length(), rb = b.length()
      const aza = Math.atan2(a.x, a.z), azb = Math.atan2(b.x, b.z)
      const pa = Math.acos(THREE.MathUtils.clamp(a.y / Math.max(ra, 1e-6), -1, 1))
      const pb = Math.acos(THREE.MathUtils.clamp(b.y / Math.max(rb, 1e-6), -1, 1))
      const az = aza + wrapPi(azb - aza) * e
      const pol = pa + (pb - pa) * e
      const r = Math.exp(Math.log(Math.max(ra, 0.05)) + (Math.log(Math.max(rb, 0.05)) - Math.log(Math.max(ra, 0.05))) * e)
      this.pos.set(Math.sin(pol) * Math.sin(az), Math.cos(pol), Math.sin(pol) * Math.cos(az)).multiplyScalar(r).add(f.pivot)
      this.target.lerpVectors(f.from.target, f.to.target, e)
      this.fov = f.from.fov + (f.to.fov - f.from.fov) * e
      this.apply()
      if (k >= 1) {
        this.fly = null
        this.mode = f.mode
        this.pos.copy(f.to.pos)
        this.target.copy(f.to.target)
        this.syncParams()
        this.apply()
        f.done()
      }
      return
    }
    const damp = Math.exp(-dt * 6)
    if (this.mode === 'orbit') {
      if (!this.dragging) {
        this.az += this.azVel
        this.clampAz()
        this.pol = THREE.MathUtils.clamp(this.pol + this.polVel, this.polMin, this.polMax)
        this.azVel *= damp
        this.polVel *= damp
        this.idle += dt
        if (this.autoOrbit && this.idle > 6) this.az += this.autoOrbit * dt * Math.min(1, (this.idle - 6) / 3)
        // drift eases in and out (about 1.5 s) instead of starting / stopping dead
        this.driftV += (this.drift - this.driftV) * (1 - Math.exp(-dt * 1.6))
        if (Math.abs(this.driftV) > 1e-4) {
          this.az += this.driftV * dt
          this.idle = 0
        } else if (this.swayAmp > 0 && this.idle > this.swayDelay) {
          // velocity form of amp · sin(phase), eased in over 3 s: starts from rest wherever the camera is
          const w = (Math.PI * 2) / this.swayPeriod
          this.az += this.swayAmp * w * Math.cos(this.swayPh) * dt * Math.min(1, (this.idle - this.swayDelay) / 3)
          this.swayPh += w * dt
        }
        this.clampAz()
      }
      const s = Math.sin(this.pol)
      this.pos.set(s * Math.sin(this.az), Math.cos(this.pol), s * Math.cos(this.az)).multiplyScalar(this.r).add(this.target)
      if (this.pos.y < 0.35) this.pos.y = 0.35
    } else {
      if (!this.dragging) {
        this.yaw = THREE.MathUtils.clamp(this.yaw + this.yawVel, -this.lookYawLimit, this.lookYawLimit)
        this.pitch = THREE.MathUtils.clamp(this.pitch + this.pitchVel, -this.lookPitchLimit, this.lookPitchLimit)
        this.yawVel *= damp
        this.pitchVel *= damp
      }
      const yaw = this.baseYaw + this.yaw
      const pitch = THREE.MathUtils.clamp(this.basePitch + this.pitch, -1.4, 1.4)
      const dir = new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch))
      this.target.copy(this.pos).addScaledVector(dir, this.lookDist)
    }
    this.apply()
  }

  /** Look mode with a moving base (the robot's head camera): position and base direction come from outside, the
   *  user's look offsets are kept. */
  setAnchor(pos: THREE.Vector3, dir: THREE.Vector3) {
    if (this.busy || this.mode !== 'look') return
    this.pos.copy(pos)
    this.baseYaw = Math.atan2(-dir.x, -dir.z)
    this.basePitch = Math.asin(THREE.MathUtils.clamp(dir.y / Math.max(dir.length(), 1e-6), -1, 1))
  }

  /** Azimuth of the camera around the pivot (radians, for the locator cone). */
  heading() {
    const d = this.target.clone().sub(this.pos)
    return Math.atan2(d.x, d.z)
  }
}
