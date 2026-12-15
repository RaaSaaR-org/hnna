import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

export type StageKind = 'plinth' | 'lab' | 'void' | 'none'

export interface StageOptions {
  kind?: StageKind
  background?: THREE.ColorRepresentation | null
  fog?: number | false
  /** floating dust particles */
  dust?: boolean
  /** blue rim light behind the head (echoes the G1 LED face ring in the ZeMA photo) */
  rim?: boolean
  exposure?: number
}

/**
 * Lighting + environment + floor. Returned handles let pages tweak them:
 *   stage.key.intensity = 4; stage.group.visible = false; stage.tick(t) is called by the scene loop.
 */
export function createStage(renderer: THREE.WebGLRenderer, scene: THREE.Scene, opts: StageOptions = {}) {
  const kind = opts.kind ?? 'plinth'
  const bg = opts.background === undefined ? '#05070a' : opts.background
  if (bg !== null) {
    scene.background = new THREE.Color(bg)
    if (opts.fog !== false) scene.fog = new THREE.FogExp2(new THREE.Color(bg).getHex(), opts.fog ?? 0.06)
  }
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = opts.exposure ?? 1.0

  const pmrem = new THREE.PMREMGenerator(renderer)
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environment = envTex
  scene.environmentIntensity = 0.4
  pmrem.dispose()

  const group = new THREE.Group()
  group.name = 'stage'
  scene.add(group)

  const hemi = new THREE.HemisphereLight('#dfe8f0', '#1a1f26', 0.45)
  const key = new THREE.DirectionalLight('#ffd2b0', 1.5)
  key.position.set(2.2, 4, 3)
  const fill = new THREE.DirectionalLight('#9fb8d6', 0.7)
  fill.position.set(-3, 2, 1)
  const rim = new THREE.SpotLight('#3b82f6', opts.rim === false ? 0 : 7, 8, 0.5, 0.6, 1.4)
  rim.position.set(-0.6, 2.4, -2.2)
  rim.target.position.set(0, 1.1, 0)
  const warm = new THREE.SpotLight('#ff6700', 10, 8, 0.45, 0.7, 1.4)
  warm.position.set(2.2, 2.2, -1.6)
  warm.target.position.set(0, 0.9, 0)
  group.add(hemi, key, fill, rim, rim.target, warm, warm.target)

  const tickers: ((t: number) => void)[] = []

  if (kind === 'plinth') {
    const floor = new THREE.Mesh(new THREE.CircleGeometry(14, 96), new THREE.MeshStandardMaterial({ color: '#0a0e12', roughness: 0.85, metalness: 0.2 }))
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -0.062
    group.add(floor)
    const grid = new THREE.GridHelper(28, 112, '#2a2018', '#141b21')
    grid.position.y = -0.06
    ;(grid.material as THREE.Material).transparent = true
    ;(grid.material as THREE.Material).opacity = 0.55
    group.add(grid)
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.0, 0.06, 96), new THREE.MeshStandardMaterial({ color: '#10161b', roughness: 0.4, metalness: 0.6 }))
    plinth.position.y = -0.03
    group.add(plinth)
    group.add(ring(0.95, 0.002, '#ff6700', 0.9), ring(0.89, 0.003, '#63422b', 0.6), ring(1.25, -0.055, '#403329', 0.5), ring(2.6, -0.058, '#2a2622', 0.4))
    const ticks = new THREE.Group()
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2
      const r2 = i % 6 === 0 ? 1.06 : 1.0
      ticks.add(line([new THREE.Vector3(Math.cos(a) * 0.965, 0.002, Math.sin(a) * 0.965), new THREE.Vector3(Math.cos(a) * r2, 0.002, Math.sin(a) * r2)], '#8b4a23', 0.7))
    }
    group.add(ticks)
    tickers.push((t) => (ticks.rotation.y = t * 0.03))
  } else if (kind === 'lab') {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshStandardMaterial({ color: '#0b0f13', roughness: 0.7, metalness: 0.25 }))
    floor.rotation.x = -Math.PI / 2
    group.add(floor)
    const grid = new THREE.GridHelper(30, 60, '#1c262e', '#121a20')
    grid.position.y = 0.001
    group.add(grid)
    // safety-zone hatch frame around the robot (ZeMA lab style)
    const zone = new THREE.Mesh(new THREE.RingGeometry(1.15, 1.2, 4, 1), new THREE.MeshBasicMaterial({ color: '#fbbf24', transparent: true, opacity: 0.35 }))
    zone.rotation.set(-Math.PI / 2, 0, Math.PI / 4)
    zone.position.y = 0.002
    zone.scale.set(1.3, 1.3, 1)
    group.add(zone)
  } else if (kind === 'void') {
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.7, 48), new THREE.MeshBasicMaterial({ map: radialTexture(), transparent: true, depthWrite: false, opacity: 0.8 }))
    shadow.rotation.x = -Math.PI / 2
    shadow.position.y = 0.002
    group.add(shadow)
  }

  if (kind !== 'none' && kind !== 'void') {
    // soft contact shadow under the feet
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.55, 48), new THREE.MeshBasicMaterial({ map: radialTexture(), transparent: true, depthWrite: false, opacity: 0.85, color: '#000' }))
    shadow.rotation.x = -Math.PI / 2
    shadow.position.y = 0.004
    group.add(shadow)
  }

  if (opts.dust ?? true) {
    const n = 420
    const pos = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      const r = 0.6 + Math.random() * 3.2
      const a = Math.random() * Math.PI * 2
      pos.set([Math.cos(a) * r, Math.random() * 3.2, Math.sin(a) * r], i * 3)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    const dust = new THREE.Points(geo, new THREE.PointsMaterial({ color: '#ffb27a', size: 0.012, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }))
    group.add(dust)
    tickers.push((t) => {
      dust.rotation.y = t * 0.012
      dust.position.y = Math.sin(t * 0.2) * 0.04
    })
  }

  return {
    group, hemi, key, fill, rim, warm, envTex,
    tick(t: number) {
      for (const f of tickers) f(t)
    },
    dispose() {
      envTex.dispose()
      group.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Line || o instanceof THREE.Points) {
          o.geometry.dispose()
          ;(Array.isArray(o.material) ? o.material : [o.material]).forEach((m: THREE.Material) => m.dispose())
        }
      })
    },
  }
}
export type Stage = ReturnType<typeof createStage>

export function line(points: THREE.Vector3[], color: THREE.ColorRepresentation = '#ff6700', opacity = 0.5) {
  return new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color, transparent: true, opacity }))
}
export function ring(radius: number, y: number, color: THREE.ColorRepresentation, opacity = 0.5, segments = 128) {
  const p = Array.from({ length: segments + 1 }, (_, i) => {
    const a = (i / segments) * Math.PI * 2
    return new THREE.Vector3(Math.cos(a) * radius, y, Math.sin(a) * radius)
  })
  return line(p, color, opacity)
}
let radial: THREE.Texture | null = null
export function radialTexture() {
  if (radial) return radial
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  grd.addColorStop(0, 'rgba(0,0,0,0.85)')
  grd.addColorStop(0.5, 'rgba(0,0,0,0.35)')
  grd.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, 128, 128)
  radial = new THREE.CanvasTexture(c)
  return radial
}
