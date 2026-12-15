/**
 * Procedural scene props for the landing pipeline (reconstructed, not measured):
 * table + apple + plate for the AppleToPlate replay, and an illustrative LiDAR point-cloud room.
 */
import { THREE } from '../../shared/three'

export const APPLE_R = 0.0345
export const APPLE_HH = APPLE_R * 0.94

/**
 * The shared stage draws its floating dust as square points; a particle close to the camera grows to a 10-14 px
 * square that reads as a dead pixel next to type on a 1080p projector. Round them with a soft alpha edge and cap
 * their size. Page-local: patches only this scene's PointsMaterial, the shared module stays untouched.
 */
export function roundDust(root: THREE.Object3D, maxCss = 6) {
  const cap = (maxCss * Math.min(devicePixelRatio || 1, 1.75)).toFixed(1)
  root.traverse((o) => {
    if (!(o instanceof THREE.Points) || !(o.material instanceof THREE.PointsMaterial)) return
    const m = o.material
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <fog_vertex>', `#include <fog_vertex>\n\tgl_PointSize = min(gl_PointSize, ${cap});`)
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <alphatest_fragment>',
        '{ float pd = length(gl_PointCoord - 0.5); if (pd > 0.5) discard; diffuseColor.a *= smoothstep(0.5, 0.3, pd); }\n#include <alphatest_fragment>',
      )
    }
    m.customProgramCacheKey = () => `hnna-round-dust-${cap}`
    m.needsUpdate = true
  })
}

export function createApple() {
  const g = new THREE.Group()
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(APPLE_R, 32, 24),
    new THREE.MeshPhysicalMaterial({ color: '#d8401f', roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.25, emissive: '#3a0a00', emissiveIntensity: 0.4 }),
  )
  body.scale.y = 0.94
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0024, 0.016, 6), new THREE.MeshStandardMaterial({ color: '#4a3020' }))
  stem.position.set(0.002, 0.036, 0)
  stem.rotation.z = -0.25
  const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), new THREE.MeshStandardMaterial({ color: '#4c7d2a', roughness: 0.6 }))
  leaf.scale.set(1.4, 0.25, 0.7)
  leaf.position.set(0.01, 0.04, 0)
  g.add(body, stem, leaf)
  return g
}

export function createPlate() {
  const g = new THREE.Group()
  const mat = new THREE.MeshStandardMaterial({ color: '#aeb5bb', roughness: 0.42, metalness: 0.05 })
  const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.07, 0.012, 48), mat)
  dish.position.y = 0.006
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.094, 0.0045, 8, 64), mat)
  rim.rotation.x = Math.PI / 2
  rim.position.y = 0.012
  g.add(dish, rim)
  return g
}

/** Table with the top surface at y = top, centred on (cx, cz). */
export function createTable(top: number, cx: number, cz: number, w = 0.95, d = 0.55) {
  const g = new THREE.Group()
  const topMat = new THREE.MeshStandardMaterial({ color: '#2b2a2d', roughness: 0.82, metalness: 0.05 })
  const frameMat = new THREE.MeshStandardMaterial({ color: '#1a1e22', roughness: 0.5, metalness: 0.6 })
  const slab = new THREE.Mesh(new THREE.BoxGeometry(w, 0.026, d), topMat)
  slab.position.set(cx, top - 0.013, cz)
  g.add(slab)
  const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w, 0.026, d)), new THREE.LineBasicMaterial({ color: '#ff6700', transparent: true, opacity: 0.35 }))
  edge.position.copy(slab.position)
  g.add(edge)
  const legH = top - 0.026
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.03, legH, 0.03), frameMat)
      leg.position.set(cx + sx * (w / 2 - 0.04), legH / 2, cz + sz * (d / 2 - 0.04))
      g.add(leg)
    }
  return g
}

/**
 * Illustrative LiDAR room scan (concept): floor, walls, shelving, a workbench.
 * Revealed by a radius uniform growing from the robot's head (uRadius) and faded with uOpacity.
 */
export function createPointRoom(count = 16000, pixelRatio = 1) {
  const pos: number[] = []
  const rnd = (a: number, b: number) => a + Math.random() * (b - a)
  const push = (x: number, y: number, z: number) => pos.push(x + rnd(-0.01, 0.01), y + rnd(-0.01, 0.01), z + rnd(-0.01, 0.01))
  const n = (k: number) => Math.round(count * k)
  // floor (denser near the robot, like a real spinning LiDAR)
  for (let i = 0; i < n(0.38); i++) {
    const r = Math.pow(Math.random(), 0.7) * 6.5
    const a = Math.random() * Math.PI * 2
    push(Math.cos(a) * r, 0, Math.sin(a) * r)
  }
  // back wall + side walls
  for (let i = 0; i < n(0.2); i++) push(rnd(-6, 6), rnd(0, 3.6), -4.2)
  for (let i = 0; i < n(0.1); i++) push(-5.5, rnd(0, 3.6), rnd(-4.2, 4))
  for (let i = 0; i < n(0.1); i++) push(5.5, rnd(0, 3.6), rnd(-4.2, 4))
  // shelving (two racks with boards)
  for (const ox of [-3.6, 3.4]) {
    for (let i = 0; i < n(0.05); i++) {
      const level = Math.floor(rnd(0, 4)) * 0.55 + 0.2
      push(ox + rnd(-0.9, 0.9), level, -3.2 + rnd(-0.3, 0.3))
    }
    for (let i = 0; i < n(0.012); i++) push(ox + (Math.random() < 0.5 ? -0.9 : 0.9), rnd(0, 2), -3.2 + rnd(-0.3, 0.3))
  }
  // workbench behind-left, a cabinet right
  for (let i = 0; i < n(0.04); i++) push(rnd(-3.4, -1.8), 0.9, rnd(1.2, 2))
  for (let i = 0; i < n(0.03); i++) {
    const face = Math.floor(rnd(0, 3))
    if (face === 0) push(rnd(2.2, 3), rnd(0, 1.6), 1.6)
    else if (face === 1) push(2.2, rnd(0, 1.6), rnd(1.6, 2.4))
    else push(rnd(2.2, 3), 1.6, rnd(1.6, 2.4))
  }
  // ceiling truss lines
  for (let i = 0; i < n(0.04); i++) push(rnd(-5.5, 5.5), 3.6, Math.round(rnd(-2, 2)) * 2)

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  const uniforms = {
    uRadius: { value: 0 },
    uOpacity: { value: 0 },
    uSize: { value: 2.2 * pixelRatio },
    uOrigin: { value: new THREE.Vector3(0, 1.2, 0) },
    uA: { value: new THREE.Color('#2dd4bf') },
    uB: { value: new THREE.Color('#ff6700') },
  }
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uRadius; uniform float uSize; uniform vec3 uOrigin;
      varying float vEdge; varying float vInside; varying float vH;
      void main() {
        float d = distance(position, uOrigin);
        vInside = step(d, uRadius);
        vEdge = 1.0 - smoothstep(0.0, 0.35, abs(d - uRadius));
        vH = position.y;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = uSize * (1.0 + vEdge * 1.5) * (4.0 / max(0.5, -mv.z));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity; uniform vec3 uA; uniform vec3 uB;
      varying float vEdge; varying float vInside; varying float vH;
      void main() {
        vec2 c = gl_PointCoord - 0.5; if (dot(c, c) > 0.25) discard;
        float a = (vInside * 0.55 + vEdge) * uOpacity;
        if (a < 0.01) discard;
        // two solid colors, no blend: teal points, orange scan front
        vec3 col = vEdge > 0.5 ? uB : uA;
        gl_FragColor = vec4(col, a);
      }`,
  })
  const points = new THREE.Points(geo, mat)
  points.frustumCulled = false
  return {
    object: points,
    uniforms,
    dispose() {
      geo.dispose()
      mat.dispose()
    },
  }
}
