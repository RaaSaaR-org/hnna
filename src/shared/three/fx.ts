import * as THREE from 'three'
import type { G1 } from './robot'

/**
 * Small perception / motion FX that read as "measured" or "model output".
 * Each returns { object, update(dt|...), dispose() }. Add `object` to the scene yourself.
 */

/** Fading motion trail behind a link (e.g. 'right_hand_palm_link'). */
export function createTrail(robot: G1, link: string, opts: { length?: number; color?: THREE.ColorRepresentation; opacity?: number } = {}) {
  const n = opts.length ?? 90
  const pos = new Float32Array(n * 3)
  const col = new Float32Array(n * 3)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  const c = new THREE.Color(opts.color ?? '#ffa866')
  const object = new THREE.Line(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: opts.opacity ?? 0.85, blending: THREE.AdditiveBlending, depthWrite: false }))
  object.frustumCulled = false
  const p = new THREE.Vector3()
  let filled = false
  return {
    object,
    update() {
      robot.link(link).getWorldPosition(p)
      if (!filled) {
        for (let i = 0; i < n; i++) pos.set([p.x, p.y, p.z], i * 3)
        filled = true
      }
      pos.copyWithin(0, 3)
      pos.set([p.x, p.y, p.z], (n - 1) * 3)
      for (let i = 0; i < n; i++) {
        const k = Math.pow(i / (n - 1), 2)
        col.set([c.r * k, c.g * k, c.b * k], i * 3)
      }
      geo.attributes.position.needsUpdate = true
      geo.attributes.color.needsUpdate = true
    },
    reset() {
      filled = false
    },
    dispose() {
      geo.dispose()
      ;(object.material as THREE.Material).dispose()
    },
  }
}

/** Expanding lidar rings emitted from the Mid-360 on the head (period in seconds). */
export function createLidarPulse(robot: G1, opts: { color?: THREE.ColorRepresentation; period?: number; maxRadius?: number } = {}) {
  const object = new THREE.Group()
  const period = opts.period ?? 2.4
  const maxR = opts.maxRadius ?? 3
  const rings = [0, 1, 2].map(() => {
    const m = new THREE.Mesh(
      new THREE.RingGeometry(0.98, 1, 96),
      new THREE.MeshBasicMaterial({ color: opts.color ?? '#2dd4bf', transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }),
    )
    m.rotation.x = -Math.PI / 2
    object.add(m)
    return m
  })
  let t = 0
  const origin = new THREE.Vector3()
  return {
    object,
    update(dt: number) {
      t += dt
      robot.link('mid360_link').getWorldPosition(origin)
      rings.forEach((r, i) => {
        const k = ((t / period + i / rings.length) % 1)
        const radius = 0.05 + k * maxR
        r.scale.setScalar(radius)
        r.position.set(origin.x, 0.01 + (1 - k) * 0.002, origin.z)
        ;(r.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.6
      })
    },
    dispose() {
      rings.forEach((r) => {
        r.geometry.dispose()
        ;(r.material as THREE.Material).dispose()
      })
    },
  }
}

/** Head-camera (RealSense D435) view frustum attached to the robot – "this is all the model sees". */
export function createCameraFrustum(robot: G1, opts: { length?: number; fovDeg?: number; aspect?: number; color?: THREE.ColorRepresentation } = {}) {
  const L = opts.length ?? 1.1
  const fov = THREE.MathUtils.degToRad(opts.fovDeg ?? 58)
  const aspect = opts.aspect ?? 4 / 3
  const h = Math.tan(fov / 2) * L
  const w = h * aspect
  // URDF camera link: +X forward, +Y left, +Z up
  const corners = [new THREE.Vector3(L, w, h), new THREE.Vector3(L, -w, h), new THREE.Vector3(L, -w, -h), new THREE.Vector3(L, w, -h)]
  const o = new THREE.Vector3()
  const pts: THREE.Vector3[] = []
  corners.forEach((c, i) => pts.push(o, c, c, corners[(i + 1) % 4]))
  const color = opts.color ?? '#ff6700'
  const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.7 }))
  const coneGeo = new THREE.BufferGeometry().setFromPoints([o, corners[0], corners[1], o, corners[1], corners[2], o, corners[2], corners[3], o, corners[3], corners[0]])
  coneGeo.computeVertexNormals()
  const cone = new THREE.Mesh(coneGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }))
  const object = new THREE.Group()
  object.add(lines, cone)
  robot.link('d435_link').add(object)
  return {
    object,
    setVisible(v: boolean) {
      object.visible = v
    },
    dispose() {
      object.removeFromParent()
      lines.geometry.dispose()
      coneGeo.dispose()
    },
  }
}

/** Canvas-text sprite label in world space (HUD tags). Call setText() to change. */
export function createLabel(text: string, opts: { color?: string; bg?: string; size?: number; width?: number } = {}) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 96
  const ctx = canvas.getContext('2d')!
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }))
  const width = opts.width ?? 0.5
  sprite.scale.set(width, (width * 96) / 512, 1)
  sprite.renderOrder = 10
  const draw = (s: string) => {
    ctx.clearRect(0, 0, 512, 96)
    ctx.fillStyle = opts.bg ?? 'rgba(9,12,15,0.72)'
    ctx.strokeStyle = 'rgba(255,103,0,0.5)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.roundRect(4, 14, 504, 68, 10)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = opts.color ?? '#f1f3f3'
    ctx.font = `500 ${opts.size ?? 34}px "Geist Mono", ui-monospace, monospace`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(s, 256, 49)
    tex.needsUpdate = true
  }
  draw(text)
  return {
    object: sprite,
    setText: draw,
    dispose() {
      tex.dispose()
      sprite.material.dispose()
    },
  }
}

/**
 * "Action chunk" ghost path: a curve of small spheres from a start to an end point,
 * the visual for "the VLA predicts the next N steps". ok=false colours it as a miss.
 */
export function createGhostPath(from: THREE.Vector3, to: THREE.Vector3, opts: { lift?: number; steps?: number; ok?: boolean } = {}) {
  const object = new THREE.Group()
  const color = opts.ok === false ? '#ff5470' : '#a6bbff'
  const mid = from.clone().lerp(to, 0.5)
  mid.y += opts.lift ?? 0.12
  const curve = new THREE.QuadraticBezierCurve3(from.clone(), mid, to.clone())
  const geo = new THREE.SphereGeometry(0.009, 10, 8)
  const mat = new THREE.MeshBasicMaterial({ color, wireframe: true, transparent: true, opacity: 0.85 })
  const steps = opts.steps ?? 16
  for (let i = 0; i <= steps; i++) {
    const s = new THREE.Mesh(geo, mat)
    s.position.copy(curve.getPoint(i / steps))
    object.add(s)
  }
  object.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(48)), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.4 })))
  return {
    object,
    curve,
    /** reveal 0..1 of the chunk (animate it in) */
    reveal(p: number) {
      object.children.forEach((c, i) => (c.visible = c instanceof THREE.Line ? p > 0 : i / steps <= p))
    },
    dispose() {
      geo.dispose()
      mat.dispose()
    },
  }
}
