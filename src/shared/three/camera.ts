import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { ease } from './timeline'

/** A camera shot: where the camera is and what it looks at (world units, metres). */
export interface Shot {
  position: [number, number, number]
  target: [number, number, number]
  fov?: number
}

/** Ready-made shots around a robot standing at the origin facing +Z. */
export const SHOTS = {
  hero: { position: [1.6, 1.35, 3.1], target: [0, 0.95, 0], fov: 32 },
  front: { position: [0, 1.25, 3.2], target: [0, 0.95, 0], fov: 32 },
  side: { position: [3.2, 1.2, 0.2], target: [0, 0.9, 0], fov: 32 },
  threeQuarterLow: { position: [1.9, 0.55, 2.2], target: [0, 1.05, 0], fov: 34 },
  overShoulder: { position: [-0.55, 1.75, -0.9], target: [0.1, 0.85, 0.6], fov: 40 },
  topDown: { position: [0.01, 3.6, 0.6], target: [0, 0.8, 0.35], fov: 35 },
  handsLeft: { position: [0.9, 1.05, 1.15], target: [0.25, 0.85, 0.35], fov: 30 },
  handsRight: { position: [-0.9, 1.05, 1.15], target: [-0.25, 0.85, 0.35], fov: 30 },
  head: { position: [0.55, 1.5, 0.9], target: [0, 1.25, 0], fov: 30 },
  wide: { position: [3.6, 2.2, 5.2], target: [0, 0.9, 0], fov: 32 },
} satisfies Record<string, Shot>

/**
 * Camera rig: optional orbit controls, animated fly-to between shots, scroll-scrubbed shot paths,
 * gentle pointer parallax and idle auto-orbit.
 */
export class CameraRig {
  readonly target = new THREE.Vector3()
  controls: OrbitControls | null = null
  /** pointer parallax strength in metres (0 = off) */
  parallax = 0.06
  /** idle auto-orbit speed (rad/s, 0 = off). Stops when the user interacts with orbit controls. */
  autoOrbit = 0
  private fly: null | { from: Shot; to: Shot; t: number; d: number; done: () => void; ease: (x: number) => number } = null
  private pointer = new THREE.Vector2()
  private smoothPointer = new THREE.Vector2()
  private basePos = new THREE.Vector3()
  private v = new THREE.Vector3()
  private interacted = false

  constructor(
    public camera: THREE.PerspectiveCamera,
    private dom: HTMLElement,
    opts: { controls?: boolean; shot?: Shot; parallax?: number; autoOrbit?: number } = {},
  ) {
    this.parallax = opts.parallax ?? this.parallax
    this.autoOrbit = opts.autoOrbit ?? 0
    this.set(opts.shot ?? SHOTS.hero)
    if (opts.controls) this.enableControls()
    dom.addEventListener('pointermove', (e) => {
      const r = dom.getBoundingClientRect()
      this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1)
    })
    dom.addEventListener('pointerleave', () => this.pointer.set(0, 0))
  }

  enableControls(o: Partial<{ minDistance: number; maxDistance: number; enableZoom: boolean; enablePan: boolean; maxPolarAngle: number }> = {}) {
    if (this.controls) return this.controls
    const c = new OrbitControls(this.camera, this.dom)
    c.enableDamping = true
    c.dampingFactor = 0.08
    c.enablePan = o.enablePan ?? false
    c.enableZoom = o.enableZoom ?? false // page scroll must keep working
    c.minDistance = o.minDistance ?? 1.2
    c.maxDistance = o.maxDistance ?? 7
    c.maxPolarAngle = o.maxPolarAngle ?? Math.PI * 0.52
    c.target.copy(this.target)
    c.addEventListener('start', () => (this.interacted = true))
    this.controls = c
    return c
  }

  /** Jump to a shot. */
  set(shot: Shot) {
    this.basePos.set(...shot.position)
    this.camera.position.copy(this.basePos)
    this.target.set(...shot.target)
    if (shot.fov) {
      this.camera.fov = shot.fov
      this.camera.updateProjectionMatrix()
    }
    this.controls?.target.copy(this.target)
    this.camera.lookAt(this.target)
  }
  current(): Shot {
    return { position: this.camera.position.toArray() as Shot['position'], target: this.target.toArray() as Shot['target'], fov: this.camera.fov }
  }
  /** Animated move to a shot. Resolves when the move ends. */
  flyTo(shot: Shot, duration = 1.6, easing: (x: number) => number = ease.inOutCubic): Promise<void> {
    return new Promise((done) => {
      this.fly?.done()
      this.fly = { from: this.current(), to: shot, t: 0, d: Math.max(0.001, duration), done, ease: easing }
    })
  }
  /** Interpolate along a list of shots with p in 0..1 (scroll-scrubbed camera path). */
  along(shots: Shot[], p: number) {
    if (!shots.length) return
    const n = shots.length - 1
    const x = THREE.MathUtils.clamp(p, 0, 1) * n
    const i = Math.min(Math.floor(x), n - 1)
    this.set(lerpShot(shots[Math.max(0, i)], shots[Math.min(n, i + 1)], ease.smooth(x - i)))
  }

  update(dt: number) {
    if (this.fly) {
      const f = this.fly
      f.t += dt
      const k = Math.min(1, f.t / f.d)
      this.set(lerpShot(f.from, f.to, f.ease(k)))
      if (k >= 1) {
        this.fly = null
        f.done()
      }
      return
    }
    if (this.controls) {
      if (this.autoOrbit && !this.interacted) {
        this.v.copy(this.camera.position).sub(this.controls.target).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.autoOrbit * dt)
        this.camera.position.copy(this.controls.target).add(this.v)
      }
      this.controls.update()
      this.target.copy(this.controls.target)
      this.basePos.copy(this.camera.position)
      return
    }
    if (this.autoOrbit) {
      this.v.copy(this.basePos).sub(this.target).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.autoOrbit * dt)
      this.basePos.copy(this.target).add(this.v)
    }
    // pointer parallax around the base position
    this.smoothPointer.lerp(this.pointer, 1 - Math.exp(-dt * 3))
    this.camera.position.copy(this.basePos)
    if (this.parallax) {
      const right = this.v.set(1, 0, 0).applyQuaternion(this.camera.quaternion)
      this.camera.position.addScaledVector(right, this.smoothPointer.x * this.parallax)
      this.camera.position.y -= this.smoothPointer.y * this.parallax * 0.6
    }
    this.camera.lookAt(this.target)
  }
  get isFlying() {
    return !!this.fly
  }
  dispose() {
    this.controls?.dispose()
  }
}

export function lerpShot(a: Shot, b: Shot, k: number): Shot {
  const l = (x: number, y: number) => x + (y - x) * k
  return {
    position: [l(a.position[0], b.position[0]), l(a.position[1], b.position[1]), l(a.position[2], b.position[2])],
    target: [l(a.target[0], b.target[0]), l(a.target[1], b.target[1]), l(a.target[2], b.target[2])],
    fov: l(a.fov ?? 32, b.fov ?? 32),
  }
}
