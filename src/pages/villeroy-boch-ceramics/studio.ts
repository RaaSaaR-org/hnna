/**
 * UC-02 "porcelain studio": every prop is procedural (no photo / scan of the V&B sample part exists in the repo).
 * World units: metres, robot at the origin facing +Z, bench top at 0.78 m.
 *
 *   washbasin   extruded rounded slab + lathe bowl; greenware <-> fired-glaze shader (world wipe + screen split)
 *   decor spot  dashed 50 mm outline + tolerance rings (scaled for visibility) + 6-DoF axes
 *   sticker     50 x 50 mm, abstract emai pattern (no V&B decor), vertex curl + crease
 *   glue pot    tin + rippling glue surface; brush = lathe handle + ferrule + instanced bending bristles
 *   perception  D435i-style point cloud (surface samples) with scan sweep, detection box
 *   future kit  D405 wrist cameras + frusta, fingertip tactile glow, data-flow lines into a VLA node, applicator tool
 */
import * as THREE from 'three'
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js'
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js'
import { glowMaterial, radialTexture, type G1 } from '../../shared/three'

export const BENCH_Y = 0.78
export const BASIN = { x: 0.07, z: 0.47, W: 0.46, D: 0.36, H: 0.118, bevel: 0.006, holeRx: 0.165, holeRz: 0.112, holeDz: 0.04 }
export const DECK_Y = BENCH_Y + BASIN.H + BASIN.bevel * 2
/** the basin is turned 90°: its wide deck faces the robot's right hand. Decor spot = centre of that deck strip */
export const TARGET = new THREE.Vector3(BASIN.x - 0.127, DECK_Y + 0.0004, BASIN.z - 0.05)
export const POT = new THREE.Vector3(-0.38, BENCH_Y, 0.27)
export const TRAY = new THREE.Vector3(-0.25, BENCH_Y, 0.37)
export const STICKER_SIZE = 0.05
/** gap between a laid sticker and the surface under it (m) */
export const STICKER_EPS = 0.0003
/** the sticker fixture is a small stand, so the thumb fits under the overhanging tab */
const TRAY_H = 0.075
/** visual scale for the tolerance rings (true radii are millimetres) */
export const RING_SCALE = 8

export type Studio = ReturnType<typeof buildStudio>

export function buildStudio(scene: THREE.Scene, renderer: THREE.WebGLRenderer, robot: G1, opts: { mobile: boolean }) {
  const root = new THREE.Group()
  root.name = 'uc02-studio'
  scene.add(root)
  const time = { value: 0 }
  const res = { value: new THREE.Vector2(1, 1) }

  // ───────── room: floor, curved backdrop, softboxes ─────────
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(9, 64),
    new THREE.MeshStandardMaterial({ color: '#0f1418', roughness: 0.92, metalness: 0.05 }),
  )
  floor.rotation.x = -Math.PI / 2
  root.add(floor)
  const pool = new THREE.Mesh(new THREE.CircleGeometry(2.4, 48), new THREE.MeshBasicMaterial({ map: lightPoolTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }))
  pool.rotation.x = -Math.PI / 2
  pool.position.set(0, 0.002, 0.3)
  root.add(pool)
  const contact = new THREE.Mesh(new THREE.CircleGeometry(0.5, 40), new THREE.MeshBasicMaterial({ map: radialTexture(), transparent: true, depthWrite: false, color: '#000' }))
  contact.rotation.x = -Math.PI / 2
  contact.position.y = 0.004
  root.add(contact)
  const back = new THREE.Mesh(
    new THREE.CylinderGeometry(4.2, 4.2, 5, 64, 1, true, Math.PI * 0.55, Math.PI * 0.9),
    new THREE.MeshStandardMaterial({ color: '#141b21', roughness: 1, side: THREE.BackSide }),
  )
  back.position.y = 2.5
  root.add(back)

  RectAreaLightUniformsLib.init()
  const softboxes: THREE.Mesh[] = []
  const areaLights: THREE.RectAreaLight[] = []
  const addSoftbox = (pos: [number, number, number], look: [number, number, number], w: number, h: number, intensity: number) => {
    const L = new THREE.RectAreaLight('#fff4ea', intensity, w, h)
    L.position.set(...pos)
    L.lookAt(...look)
    root.add(L)
    areaLights.push(L)
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff1e4').multiplyScalar(1.6), toneMapped: false, side: THREE.DoubleSide }))
    panel.position.copy(L.position)
    panel.quaternion.copy(L.quaternion)
    root.add(panel)
    const frame = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(w + 0.06, h + 0.06)), new THREE.LineBasicMaterial({ color: '#3a4650' }))
    frame.position.copy(L.position)
    frame.quaternion.copy(L.quaternion)
    root.add(frame)
    // the lights stay; the bright panel meshes are hidden (QA 12/2026: they showed up as white rectangles at the top
    // right of the hero, behind the nav and the beat list). The area lights still shape the ceramic.
    panel.visible = false
    frame.visible = false
    softboxes.push(panel)
  }
  addSoftbox([-1.9, 2.3, 1.6], [-0.1, 0.9, 0.4], 1.2, 0.8, 3.6)
  addSoftbox([1.7, 2.1, -0.9], [0, 1, 0.3], 0.9, 0.7, 2.4)

  // ───────── bench ─────────
  const bench = new THREE.Group()
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.04, 0.56), new THREE.MeshStandardMaterial({ color: '#2a3138', roughness: 0.78, metalness: 0.05 }))
  top.position.set(-0.1, BENCH_Y - 0.02, 0.45)
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.0, BENCH_Y - 0.04, 0.48), new THREE.MeshStandardMaterial({ color: '#161c22', roughness: 0.8 }))
  base.position.set(-0.1, (BENCH_Y - 0.04) / 2, 0.47)
  const edge = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.003, 0.003), glowMaterial('#ff6700', 1.6))
  edge.position.set(-0.1, BENCH_Y - 0.005, 0.17)
  bench.add(top, base, edge)
  root.add(bench)

  // ───────── washbasin (greenware <-> glaze) ─────────
  const glaze = { value: 0 } // 0 greenware … 1 fired (world wipe along x)
  const split = { value: -1 } // screen-space before/after split (0..1), -1 = off
  const basinMat = createCeramicMaterial({ uGlaze: glaze, uSplit: split, uRes: res, uTime: time })
  const basin = new THREE.Group()
  basin.name = 'washbasin'
  {
    const { W, D, H, bevel, holeRx, holeRz, holeDz } = BASIN
    const shape = roundedRect(W - bevel * 2, D - bevel * 2, 0.055)
    const hole = new THREE.Path()
    hole.absellipse(0, -holeDz, holeRx + 0.004, holeRz + 0.004, 0, Math.PI * 2, true, 0)
    shape.holes.push(hole)
    const slab = new THREE.ExtrudeGeometry(shape, { depth: H, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 48 })
    slab.rotateX(-Math.PI / 2)
    slab.translate(0, bevel, 0)
    const slabMesh = new THREE.Mesh(slab, basinMat)
    // bowl: lathe profile (superellipse) scaled to the oval hole
    const depth = H * 0.86
    const pts: THREE.Vector2[] = []
    for (let i = 0; i <= 28; i++) {
      const a = (i / 28) * (Math.PI / 2)
      pts.push(new THREE.Vector2(Math.max(0.0001, Math.pow(Math.cos(a), 0.5)), -Math.sin(a) * depth))
    }
    const bowlGeo = new THREE.LatheGeometry(pts, 72)
    bowlGeo.scale(holeRx, 1, holeRz)
    bowlGeo.translate(0, H + bevel * 2 - 0.0015, holeDz)
    const bowl = new THREE.Mesh(bowlGeo, basinMat)
    bowl.material = basinMat
    // drain + overflow
    const drain = new THREE.Mesh(new THREE.TorusGeometry(0.019, 0.003, 10, 40), new THREE.MeshStandardMaterial({ color: '#c9ced3', metalness: 1, roughness: 0.2 }))
    drain.rotation.x = Math.PI / 2
    drain.position.set(0, H + bevel * 2 - depth + 0.003, holeDz)
    const drainHole = new THREE.Mesh(new THREE.CircleGeometry(0.017, 32), new THREE.MeshBasicMaterial({ color: '#07090b' }))
    drainHole.rotation.x = -Math.PI / 2
    drainHole.position.copy(drain.position).add(new THREE.Vector3(0, 0.001, 0))
    const overflow = new THREE.Mesh(new THREE.CapsuleGeometry(0.004, 0.022, 4, 12), new THREE.MeshBasicMaterial({ color: '#0b0e11' }))
    overflow.rotation.z = Math.PI / 2
    overflow.position.set(0, H - 0.012, holeDz + holeRz * 0.93)
    overflow.rotation.x = -0.45
    basin.add(slabMesh, bowl, drain, drainHole, overflow)
  }
  basin.position.set(BASIN.x, BENCH_Y, BASIN.z)
  basin.rotation.y = Math.PI / 2
  root.add(basin)

  // ───────── decor spot: outline, crosshair, tolerance rings, axes ─────────
  const targetGroup = new THREE.Group()
  targetGroup.position.copy(TARGET)
  const half = STICKER_SIZE / 2
  const outline = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-half, 0, -half), new THREE.Vector3(half, 0, -half), new THREE.Vector3(half, 0, half), new THREE.Vector3(-half, 0, half)]),
    new THREE.LineDashedMaterial({ color: '#ff8534', dashSize: 0.004, gapSize: 0.003, transparent: true, opacity: 0.95 }),
  )
  outline.computeLineDistances()
  const cross = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-0.006, 0, 0), new THREE.Vector3(0.006, 0, 0), new THREE.Vector3(0, 0, -0.006), new THREE.Vector3(0, 0, 0.006)]),
    new THREE.LineBasicMaterial({ color: '#ffba78' }),
  )
  const rings = [0.5, 1, 2].map((mm, i) => {
    const r = (mm / 1000) * RING_SCALE
    const m = new THREE.Mesh(new THREE.RingGeometry(r - 0.00035, r + 0.00035, 64), new THREE.MeshBasicMaterial({ color: i === 0 ? '#2dd4bf' : i === 1 ? '#7be3d3' : '#c3f4ec', transparent: true, opacity: 0.9, depthWrite: false }))
    m.rotation.x = -Math.PI / 2
    m.position.y = 0.0003
    return m
  })
  const axes = new THREE.Group()
  const axisLine = (dir: THREE.Vector3, color: string) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.0008, 0.0008, 0.05, 6), glowMaterial(color, 1.8))
    m.position.copy(dir.clone().multiplyScalar(0.025))
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)
    axes.add(m)
  }
  axisLine(new THREE.Vector3(1, 0, 0), '#ff6700')
  axisLine(new THREE.Vector3(0, 1, 0), '#2dd4bf')
  axisLine(new THREE.Vector3(0, 0, 1), '#f1f3f3')
  targetGroup.add(outline, cross, ...rings, axes)
  root.add(targetGroup)

  // error vector (landed sticker vs. target)
  const errorArrow = new THREE.Group()
  const errLine = new THREE.Mesh(new THREE.CylinderGeometry(0.0006, 0.0006, 1, 6), glowMaterial('#f87171', 2))
  const errHead = new THREE.Mesh(new THREE.ConeGeometry(0.0022, 0.005, 10), glowMaterial('#f87171', 2))
  errorArrow.add(errLine, errHead)
  errorArrow.visible = false
  root.add(errorArrow)
  const setErrorArrow = (from: THREE.Vector3, to: THREE.Vector3) => {
    const d = to.clone().sub(from)
    const L = d.length()
    const dir = d.normalize()
    errLine.scale.set(1, Math.max(0.0001, L - 0.004), 1)
    errLine.position.copy(dir.clone().multiplyScalar((L - 0.004) / 2))
    errLine.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)
    errHead.position.copy(dir.clone().multiplyScalar(L - 0.0025))
    errHead.quaternion.copy(errLine.quaternion)
    errorArrow.position.copy(from).add(new THREE.Vector3(0, 0.0015, 0))
  }

  // ───────── glue film (painted in, shader mask) ─────────
  const glueProgress = { value: 0 }
  const glue = new THREE.Mesh(
    new THREE.CircleGeometry(0.036, 48),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uP: glueProgress, uTime: time },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; uniform float uP; uniform float uTime;
        float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        void main(){
          vec2 c = vUv - 0.5; float r = length(c) * 2.0;
          float strokes = 0.5 + 0.5 * sin(c.y * 70.0 + n(c * 12.0) * 3.0);
          // a wet, neutral film with a hard edge and a thin darker rim (the soft pale-yellow edge read as a glow halo
          // around the sticker on the projector)
          float d = uP * 1.15 - (r + n(c * 9.0) * 0.25 + strokes * 0.08);
          float m = smoothstep(0.0, 0.02, d);
          float rim = m * (1.0 - smoothstep(0.025, 0.045, d));
          float spec = pow(max(0.0, 1.0 - length(c - vec2(-0.12, 0.14)) * 3.2), 3.0);
          vec3 col = mix(vec3(0.91, 0.886, 0.831), vec3(1.0), spec);
          col = mix(col, vec3(0.74, 0.71, 0.65), rim);
          gl_FragColor = vec4(col, m * (0.5 + spec * 0.35 + rim * 0.25));
        }`,
    }),
  )
  glue.rotation.x = -Math.PI / 2
  glue.position.copy(TARGET).add(new THREE.Vector3(0, 0.0002, 0))
  root.add(glue)

  // ───────── sticker fixture tray + stickers ─────────
  const tray = new THREE.Group()
  const trayBody = new THREE.Mesh(new THREE.BoxGeometry(0.1, TRAY_H, 0.1), new THREE.MeshStandardMaterial({ color: '#3a434c', roughness: 0.5, metalness: 0.4 }))
  trayBody.position.y = TRAY_H / 2
  const fenceMat = new THREE.MeshStandardMaterial({ color: '#59646f', roughness: 0.4, metalness: 0.6 })
  const fenceA = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.008, 0.006), fenceMat)
  fenceA.position.set(0, TRAY_H + 0.004, 0.047)
  const fenceB = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.008, 0.1), fenceMat)
  fenceB.position.set(0.047, TRAY_H + 0.004, 0)
  const backing = new THREE.Mesh(new THREE.PlaneGeometry(0.064, 0.064), new THREE.MeshStandardMaterial({ color: '#e9e4da', roughness: 0.9 }))
  backing.rotation.x = -Math.PI / 2
  backing.position.set(0, TRAY_H + 0.0003, -0.05 + 0.032)
  tray.add(trayBody, fenceA, fenceB, backing)
  tray.position.copy(TRAY)
  root.add(tray)
  // the sticker's grasp tab overhangs the fixture's front edge by 20 mm, so the thumb can get under it
  const STICKER_REST = TRAY.clone().add(new THREE.Vector3(0, TRAY_H + 0.0003 + STICKER_EPS, -0.05 - 0.02 + STICKER_SIZE / 2))

  const stickerTex = stickerTexture()
  const makeSticker = () => {
    const curl = { value: 0 }
    const crease = { value: 0 }
    const geo = new THREE.PlaneGeometry(STICKER_SIZE, STICKER_SIZE, 24, 24)
    geo.rotateX(-Math.PI / 2)
    // polygonOffset: the sticker lies STICKER_EPS above the ceramic / backing; pull it forward in depth so it never z-fights
    const mat = new THREE.MeshStandardMaterial({ map: stickerTex, roughness: 0.35, metalness: 0, side: THREE.DoubleSide, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uCurl: curl, uCrease: crease })
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uCurl; uniform float uCrease;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           float cc = max(0.0, (position.x + position.z) / ${STICKER_SIZE.toFixed(3)} - 0.15);
           transformed.y += uCurl * cc * cc * 0.02;
           transformed.y += uCrease * 0.0022 * exp(-pow((position.x * 0.8 - position.z * 0.6 + 0.004) / 0.0032, 2.0));`,
        )
    }
    mat.customProgramCacheKey = () => 'uc02-sticker'
    const mesh = new THREE.Mesh(geo, mat)
    mesh.renderOrder = 1
    mesh.position.copy(STICKER_REST)
    root.add(mesh)
    return { mesh, curl, crease, mat }
  }
  const sticker = makeSticker()
  const sticker2 = makeSticker() // future-kit run
  sticker2.mesh.visible = false

  // ───────── glue pot + brush ─────────
  const pot = new THREE.Group()
  const tin = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.04, 0.07, 40, 1, true), new THREE.MeshStandardMaterial({ color: '#8f979f', metalness: 0.85, roughness: 0.32, side: THREE.DoubleSide }))
  tin.position.y = 0.035
  const tinRim = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.0025, 8, 40), new THREE.MeshStandardMaterial({ color: '#b3bac1', metalness: 0.9, roughness: 0.25 }))
  tinRim.rotation.x = Math.PI / 2
  tinRim.position.y = 0.07
  const tinBottom = new THREE.Mesh(new THREE.CircleGeometry(0.04, 32), new THREE.MeshStandardMaterial({ color: '#6c747b', metalness: 0.8, roughness: 0.4 }))
  tinBottom.rotation.x = -Math.PI / 2
  tinBottom.position.y = 0.001
  const glueSurfMat = new THREE.MeshPhysicalMaterial({ color: '#e9c886', roughness: 0.06, metalness: 0, clearcoat: 1, transparent: true, opacity: 0.92 })
  glueSurfMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat rr = length(position.xy); transformed.z += sin(rr * 260.0 - uTime * 4.0) * 0.0006 * (1.0 - rr / 0.04);')
  }
  const glueSurf = new THREE.Mesh(new THREE.CircleGeometry(0.0395, 40, 0, Math.PI * 2), glueSurfMat)
  glueSurf.rotation.x = -Math.PI / 2
  glueSurf.position.y = 0.05
  pot.add(tin, tinRim, tinBottom, glueSurf)
  pot.position.copy(POT)
  root.add(pot)

  const bend = { value: 0 }
  const brush = new THREE.Group()
  brush.name = 'brush'
  {
    // brush local frame: origin = grasp point on the handle, +Y along the handle (towards the top), tip at y = -0.125
    const prof = [
      [0.0001, 0.055], [0.0042, 0.052], [0.0052, 0.04], [0.0058, 0.0], [0.0062, -0.05], [0.0066, -0.075],
    ].map(([r, y]) => new THREE.Vector2(r, y))
    const handle = new THREE.Mesh(new THREE.LatheGeometry(prof, 20), new THREE.MeshStandardMaterial({ color: '#b98a5a', roughness: 0.55 }))
    const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.0068, 0.0062, 0.022, 20), new THREE.MeshStandardMaterial({ color: '#d2d6db', metalness: 1, roughness: 0.22 }))
    ferrule.position.y = -0.086
    const count = opts.mobile ? 50 : 110
    const bGeo = new THREE.CylinderGeometry(0.0006, 0.00045, 0.03, 4, 6)
    bGeo.translate(0, -0.015, 0)
    const bMat = new THREE.MeshStandardMaterial({ color: '#4a3424', roughness: 0.7 })
    bMat.onBeforeCompile = (sh) => {
      sh.uniforms.uBend = bend
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uBend;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat hh = clamp(-position.y / 0.03, 0.0, 1.0); transformed.x += uBend * hh * hh * 0.011; transformed.y += abs(uBend) * hh * hh * 0.004;')
    }
    const bristles = new THREE.InstancedMesh(bGeo, bMat, count)
    const m4 = new THREE.Matrix4()
    for (let i = 0; i < count; i++) {
      const a = i * 2.39996
      const r = Math.sqrt(i / count) * 0.0055
      m4.makeTranslation(Math.cos(a) * r, -0.096, Math.sin(a) * r)
      bristles.setMatrixAt(i, m4)
    }
    brush.add(handle, ferrule, bristles)
  }
  const BRUSH_REST = new THREE.Matrix4().compose(POT.clone().add(new THREE.Vector3(0.004, 0.001 + 0.125, -0.004)), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.06, 0, -0.08)), new THREE.Vector3(1, 1, 1))
  brush.matrixAutoUpdate = false
  brush.matrix.copy(BRUSH_REST)
  root.add(brush)

  // ───────── perception: point cloud + detection ─────────
  const sweep = { value: 0 }
  const cloudOpacity = { value: 0 }
  const cloud = buildPointCloud(basin, bench, opts.mobile ? 2600 : 6500, { uSweep: sweep, uOpacity: cloudOpacity, uTime: time })
  root.add(cloud)
  const det = new THREE.Group()
  {
    basin.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(basin).expandByScalar(0.012)
    const corners = cornerBrackets(box, 0.05)
    det.add(new THREE.LineSegments(corners, new THREE.LineBasicMaterial({ color: '#ff6700', transparent: true, opacity: 0.95 })))
    det.add(new THREE.Box3Helper(box, new THREE.Color('#ff6700')))
    ;(det.children[1] as THREE.LineSegments).material = new THREE.LineBasicMaterial({ color: '#ff6700', transparent: true, opacity: 0.18 })
  }
  det.visible = false
  root.add(det)

  // ───────── future kit ─────────
  const kit = new THREE.Group()
  kit.name = 'future-kit'
  root.add(kit)
  const kitParts: THREE.Object3D[] = []
  const wristCam = (side: 'left' | 'right') => {
    const g = new THREE.Group()
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.042, 0.022), new THREE.MeshStandardMaterial({ color: '#1d2329', metalness: 0.4, roughness: 0.4 }))
    const lensMat = glowMaterial('#2dd4bf', 1.8)
    const l1 = new THREE.Mesh(new THREE.CircleGeometry(0.0035, 16), lensMat)
    const l2 = l1.clone()
    l1.position.set(0.0121, 0.011, 0)
    l2.position.set(0.0121, -0.011, 0)
    l1.rotation.y = l2.rotation.y = Math.PI / 2
    g.add(body, l1, l2)
    // frustum 7–50 cm (D405 working range), along palm-local +X tilted to the grasp side
    const near = 0.07
    const far = 0.5
    const fr = (d: number) => {
      const w = Math.tan(THREE.MathUtils.degToRad(43)) * d
      const h = Math.tan(THREE.MathUtils.degToRad(29)) * d
      return [new THREE.Vector3(d, w, h), new THREE.Vector3(d, -w, h), new THREE.Vector3(d, -w, -h), new THREE.Vector3(d, w, -h)]
    }
    const n = fr(near)
    const f = fr(far)
    const pts: THREE.Vector3[] = []
    for (let i = 0; i < 4; i++) pts.push(n[i], n[(i + 1) % 4], f[i], f[(i + 1) % 4], n[i], f[i])
    const frust = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#2dd4bf', transparent: true, opacity: 0.3 }))
    const cone = new THREE.Mesh(
      new THREE.BufferGeometry().setFromPoints([n[0], f[0], f[1], n[0], f[1], n[1], n[1], f[1], f[2], n[1], f[2], n[2], n[2], f[2], f[3], n[2], f[3], n[3], n[3], f[3], f[0], n[3], f[0], n[0]]),
      new THREE.MeshBasicMaterial({ color: '#2dd4bf', transparent: true, opacity: 0.035, side: THREE.DoubleSide, depthWrite: false }),
    )
    const fg = new THREE.Group()
    fg.add(frust, cone)
    fg.rotation.z = side === 'right' ? 0.0 : 0
    fg.rotation.y = 0.35
    g.add(fg)
    g.position.set(0.02, side === 'right' ? -0.035 : 0.035, 0.0)
    g.rotation.set(0, 0, 0)
    robot.palm(side).add(g)
    g.visible = false
    kitParts.push(g)
    return g
  }
  const camR = wristCam('right')
  const camL = wristCam('left')
  // fingertip tactile glow (sprites on the finger links)
  const tipGlowTex = glowTexture()
  const tipGlows: THREE.Sprite[] = []
  for (const side of ['right', 'left'] as const) {
    for (const f of ['thumb_2', 'index_1', 'middle_1']) {
      const link = robot.link(`${side}_hand_${f}_link`)
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tipGlowTex, color: '#2dd4bf', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }))
      s.scale.setScalar(0.035)
      s.position.copy(fingertipLocal(link))
      link.add(s)
      s.visible = false
      tipGlows.push(s)
    }
  }
  // VLA node + data-flow lines
  const vla = new THREE.Group()
  const ico = new THREE.Mesh(new THREE.IcosahedronGeometry(0.07, 1), new THREE.MeshBasicMaterial({ color: '#ff8534', wireframe: true, transparent: true, opacity: 0.9 }))
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.035, 2), glowMaterial('#ff6700', 2.4))
  vla.add(ico, core)
  vla.position.set(0.42, 1.48, 0.42)
  kit.add(vla)
  const FLOW_N = 40
  const flows = [0, 1, 2, 3].map((i) => {
    const pos = new Float32Array(FLOW_N * 3)
    const col = new Float32Array(FLOW_N * 3)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }))
    l.frustumCulled = false
    kit.add(l)
    return { line: l, pos, col, color: new THREE.Color(i < 3 ? '#2dd4bf' : '#7be3d3') }
  })
  // applicator tool (concept): soft suction tip held in the pinch
  const applicator = new THREE.Group()
  {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.05, 18), new THREE.MeshStandardMaterial({ color: '#2a3138', metalness: 0.5, roughness: 0.35 }))
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.0082, 0.0012, 8, 24), glowMaterial('#2dd4bf', 2))
    ring1.rotation.x = Math.PI / 2
    ring1.position.y = -0.012
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.008, 24), new THREE.MeshStandardMaterial({ color: '#e7ecef', roughness: 0.8 }))
    pad.position.y = -0.029
    applicator.add(body, ring1, pad)
  }
  applicator.visible = false
  root.add(applicator)
  kit.visible = false

  // ───────── state helpers ─────────
  const v1 = new THREE.Vector3()
  const v2 = new THREE.Vector3()
  const flowSources = () => [
    robot.link('right_hand_thumb_2_link').localToWorld(fingertipLocal(robot.link('right_hand_thumb_2_link')).clone()),
    robot.link('right_hand_index_1_link').localToWorld(fingertipLocal(robot.link('right_hand_index_1_link')).clone()),
    robot.link('right_hand_middle_1_link').localToWorld(fingertipLocal(robot.link('right_hand_middle_1_link')).clone()),
    camR.getWorldPosition(new THREE.Vector3()),
  ]
  function updateFlows(t: number, k: number) {
    const src = flowSources()
    const dst = vla.position
    flows.forEach((f, i) => {
      const a = src[i]
      const mid = v1.copy(a).lerp(dst, 0.5)
      mid.y += 0.18
      for (let j = 0; j < FLOW_N; j++) {
        const u = j / (FLOW_N - 1)
        // quadratic bezier
        v2.set(0, 0, 0).addScaledVector(a, (1 - u) * (1 - u)).addScaledVector(mid, 2 * u * (1 - u)).addScaledVector(dst, u * u)
        f.pos.set([v2.x, v2.y, v2.z], j * 3)
        const pulse = Math.pow(0.5 + 0.5 * Math.sin((u * 6 - t * 2.4 - i * 0.7) * Math.PI), 6)
        const s = k * (0.15 + pulse * 1.2)
        f.col.set([f.color.r * s, f.color.g * s, f.color.b * s], j * 3)
      }
      f.line.geometry.attributes.position.needsUpdate = true
      f.line.geometry.attributes.color.needsUpdate = true
    })
  }

  function setFutureKit(k: number, t: number) {
    const on = k > 0.001
    kit.visible = on
    camR.visible = camL.visible = on
    tipGlows.forEach((s, i) => {
      s.visible = on
      s.material.opacity = k * (0.55 + 0.45 * Math.sin(t * 5 + i))
    })
    camR.scale.setScalar(Math.max(0.001, k))
    camL.scale.setScalar(Math.max(0.001, k))
    if (on) {
      vla.scale.setScalar(0.4 + 0.6 * k)
      ico.rotation.y = t * 0.6
      ico.rotation.x = t * 0.25
      updateFlows(t, k)
    }
  }

  function tick(t: number, w: number, h: number) {
    time.value = t
    res.value.set(w, h)
    softboxes.forEach((s, i) => ((s.material as THREE.MeshBasicMaterial).color.setScalar(1.45 + Math.sin(t * 0.3 + i) * 0.04)))
  }

  function dispose() {
    root.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Line || o instanceof THREE.Points) {
        o.geometry.dispose()
        ;(Array.isArray(o.material) ? o.material : [o.material]).forEach((m: THREE.Material) => m.dispose())
      }
    })
    kitParts.forEach((p) => p.removeFromParent())
    tipGlows.forEach((p) => p.removeFromParent())
    stickerTex.dispose()
  }

  // ───────── surface queries: lay stickers flush on the real basin geometry ─────────
  const surfRay = new THREE.Raycaster()
  const surfMeshes: THREE.Mesh[] = []
  basin.traverse((o) => (o as THREE.Mesh).isMesh && surfMeshes.push(o as THREE.Mesh))
  /** basin surface under (x, z): world point + outward normal (falls back to the flat deck) */
  const surfaceAt = (x: number, z: number) => {
    basin.updateMatrixWorld(true)
    surfRay.set(new THREE.Vector3(x, DECK_Y + 0.3, z), new THREE.Vector3(0, -1, 0))
    const hit = surfRay.intersectObjects(surfMeshes, false)[0]
    if (!hit || !hit.face) return { point: new THREE.Vector3(x, DECK_Y, z), normal: new THREE.Vector3(0, 1, 0) }
    const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld)
    if (normal.y < 0) normal.negate()
    return { point: hit.point.clone(), normal }
  }
  /** height of whatever is under (x, z): basin deck, its bowl opening (open), or the bench */
  const supportY = (x: number, z: number) => {
    const { W, D, holeRx, holeRz, holeDz } = BASIN
    const inBasin = Math.abs(x - BASIN.x) < D / 2 && Math.abs(z - BASIN.z) < W / 2
    if (!inBasin) {
      const c = Math.cos(tray.rotation.y)
      const sn = Math.sin(tray.rotation.y)
      const dx = x - tray.position.x
      const dz = z - tray.position.z
      const onTray = Math.abs(c * dx - sn * dz) < 0.05 && Math.abs(sn * dx + c * dz) < 0.05 // stand footprint (it may be turned)
      if (onTray) return BENCH_Y + TRAY_H
      return x > -0.64 && x < 0.44 && z > 0.17 && z < 0.73 ? BENCH_Y : -Infinity // bench top
    }
    const ex = (x - (BASIN.x + holeDz)) / (holeRz + 0.004)
    const ez = (z - BASIN.z) / (holeRx + 0.004)
    return ex * ex + ez * ez < 1 ? -Infinity : DECK_Y
  }
  /** pose of a sticker laid flush at (x, z): y along the surface normal, rotated by yaw about it, STICKER_EPS off the surface */
  const onSurface = (x: number, z: number, yaw: number) => {
    const { point, normal } = surfaceAt(x, z)
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw))
    return new THREE.Matrix4().compose(point.addScaledVector(normal, STICKER_EPS), q, new THREE.Vector3(1, 1, 1))
  }

  return {
    root, basin, basinMat, glaze, split, targetGroup, rings, axes, outline, glue, glueProgress, sticker, sticker2, surfaceAt, onSurface, supportY,
    STICKER_REST, tray, brush, BRUSH_REST, bend, pot, cloud, sweep, cloudOpacity, det, kit, vla, applicator,
    errorArrow, setErrorArrow, setFutureKit, tick, dispose, areaLights, softboxes, camR,
  }
}

// ───────────────────────── helpers ─────────────────────────

function roundedRect(w: number, d: number, r: number) {
  const s = new THREE.Shape()
  const x = -w / 2
  const y = -d / 2
  s.moveTo(x + r, y)
  s.lineTo(x + w - r, y)
  s.quadraticCurveTo(x + w, y, x + w, y + r)
  s.lineTo(x + w, y + d - r)
  s.quadraticCurveTo(x + w, y + d, x + w - r, y + d)
  s.lineTo(x + r, y + d)
  s.quadraticCurveTo(x, y + d, x, y + d - r)
  s.lineTo(x, y + r)
  s.quadraticCurveTo(x, y, x + r, y)
  return s
}

/** Unfired greenware (matte warm grey, powder noise) <-> fired glaze (white, clearcoat). */
function createCeramicMaterial(u: { uGlaze: { value: number }; uSplit: { value: number }; uRes: { value: THREE.Vector2 }; uTime: { value: number } }) {
  const m = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.9, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04, side: THREE.DoubleSide })
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldC;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWorldC = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vWorldC; uniform float uGlaze; uniform float uSplit; uniform vec2 uRes; uniform float uTime;
         float hC(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
         float nC(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
           return mix(mix(mix(hC(i),hC(i+vec3(1,0,0)),f.x),mix(hC(i+vec3(0,1,0)),hC(i+vec3(1,1,0)),f.x),f.y),
                      mix(mix(hC(i+vec3(0,0,1)),hC(i+vec3(1,0,1)),f.x),mix(hC(i+vec3(0,1,1)),hC(i+vec3(1,1,1)),f.x),f.y), f.z); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float edgeC = mix(-0.36, 0.32, uGlaze) + (nC(vWorldC * 40.0) - 0.5) * 0.05;
         float gMask = smoothstep(edgeC + 0.012, edgeC - 0.012, vWorldC.x);
         if (uSplit >= 0.0) gMask = step(uSplit, gl_FragCoord.x / uRes.x);
         float powder = nC(vWorldC * 900.0) * 0.06 + nC(vWorldC * 120.0) * 0.05;
         vec3 green = vec3(0.55, 0.5, 0.44) - powder;
         vec3 fired = vec3(0.9, 0.91, 0.92);
         diffuseColor.rgb = mix(green, fired, gMask);
         float kiln = (uSplit >= 0.0) ? 0.0 : (1.0 - smoothstep(0.0, 0.02, abs(vWorldC.x - edgeC))) * step(0.001, uGlaze) * step(uGlaze, 0.999);`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.93, 0.07, gMask);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.42, 0.06) * kiln * 1.6;')
      .replace('material.clearcoat = clearcoat;', 'material.clearcoat = clearcoat * gMask;')
  }
  m.customProgramCacheKey = () => 'uc02-ceramic'
  return m
}

function stickerTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  g.fillStyle = '#16202a'
  g.fillRect(0, 0, 256, 256)
  // abstract emai pattern (Recamán-style arcs), not a V&B decor
  g.lineWidth = 7
  g.lineCap = 'round'
  let x = 0
  const seen = new Set<number>([0])
  const unit = 9
  for (let n = 1; n < 22; n++) {
    let nx = x - n
    if (nx < 0 || seen.has(nx)) nx = x + n
    seen.add(nx)
    const cx = 28 + ((x + nx) / 2) * unit * 0.5
    const r = (Math.abs(nx - x) / 2) * unit * 0.5
    g.strokeStyle = n % 3 === 0 ? '#2dd4bf' : '#ff6700'
    g.globalAlpha = 0.9
    g.beginPath()
    g.arc(cx, 128, Math.max(1, r), n % 2 ? Math.PI : 0, n % 2 ? Math.PI * 2 : Math.PI)
    g.stroke()
    x = nx
  }
  g.globalAlpha = 1
  g.strokeStyle = '#ff6700'
  g.lineWidth = 4
  g.strokeRect(10, 10, 236, 236)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

function lightPoolTexture() {
  // neutral light falloff on the floor (white alpha only, no colour)
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128)
  grd.addColorStop(0, 'rgba(255,255,255,0.10)')
  grd.addColorStop(0.5, 'rgba(255,255,255,0.03)')
  grd.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, 256, 256)
  return new THREE.CanvasTexture(c)
}

function glowTexture() {
  // fingertip contact marker: a solid disc (tinted teal by the sprite material), no soft glow
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'
  g.beginPath()
  g.arc(32, 32, 14, 0, Math.PI * 2)
  g.fill()
  g.strokeStyle = 'rgba(255,255,255,0.55)'
  g.lineWidth = 3
  g.beginPath()
  g.arc(32, 32, 26, 0, Math.PI * 2)
  g.stroke()
  return new THREE.CanvasTexture(c)
}

/** Farthest vertex of a finger link's visual mesh from the link origin = fingertip (link-local). */
const tipCache = new WeakMap<THREE.Object3D, THREE.Vector3>()
export function fingertipLocal(link: THREE.Object3D) {
  const hit = tipCache.get(link)
  if (hit) return hit
  const mesh = link.children.find((c) => (c as THREE.Mesh).isMesh && c.name.endsWith('_visual')) as THREE.Mesh | undefined
  const best = new THREE.Vector3()
  if (mesh) {
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute
    const v = new THREE.Vector3()
    let bd = -1
    mesh.updateMatrix()
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrix)
      const d = v.lengthSq()
      if (d > bd) {
        bd = d
        best.copy(v)
      }
    }
  }
  tipCache.set(link, best)
  return best
}

function cornerBrackets(b: THREE.Box3, len: number) {
  const pts: THREE.Vector3[] = []
  const xs = [b.min.x, b.max.x]
  const ys = [b.min.y, b.max.y]
  const zs = [b.min.z, b.max.z]
  for (const x of xs) for (const y of ys) for (const z of zs) {
    const c = new THREE.Vector3(x, y, z)
    pts.push(c, c.clone().setX(x + (x === b.min.x ? len : -len)))
    pts.push(c, c.clone().setY(y + (y === b.min.y ? len * 0.6 : -len * 0.6)))
    pts.push(c, c.clone().setZ(z + (z === b.min.z ? len : -len)))
  }
  return new THREE.BufferGeometry().setFromPoints(pts)
}

/** D435i-style depth point cloud sampled from the basin + bench top, revealed by a scan sweep. */
function buildPointCloud(basin: THREE.Object3D, bench: THREE.Object3D, n: number, u: Record<string, { value: number }>) {
  basin.updateMatrixWorld(true)
  bench.updateMatrixWorld(true)
  const meshes: THREE.Mesh[] = []
  basin.traverse((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.attributes.position.count > 200 && meshes.push(o as THREE.Mesh))
  const benchTop = bench.children[0] as THREE.Mesh
  const pos = new Float32Array(n * 3)
  const depth = new Float32Array(n)
  const p = new THREE.Vector3()
  const head = new THREE.Vector3(0.02, 1.24, 0.05)
  let k = 0
  const take = (mesh: THREE.Mesh, count: number) => {
    const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry
    const s = new MeshSurfaceSampler(new THREE.Mesh(geo)).build()
    for (let i = 0; i < count && k < n; i++, k++) {
      s.sample(p)
      p.applyMatrix4(mesh.matrixWorld)
      // keep only points the head camera could plausibly see (above the bench, in front)
      pos.set([p.x, p.y, p.z], k * 3)
      depth[k] = p.distanceTo(head)
    }
  }
  const perBasin = Math.floor(n * 0.78 / Math.max(1, meshes.length))
  meshes.forEach((m) => take(m, perBasin))
  take(benchTop, n - k)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('aDepth', new THREE.BufferAttribute(depth, 1))
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: u,
    vertexShader: /* glsl */ `
      attribute float aDepth; varying float vD; varying float vS; uniform float uSweep;
      void main(){
        vD = aDepth;
        float front = mix(0.25, 1.05, uSweep);
        vS = 1.0 - smoothstep(0.0, 0.03, aDepth - front);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = (2.2 + 4.0 * (1.0 - smoothstep(0.0, 0.025, abs(aDepth - front)))) * (1.6 / -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vD; varying float vS; uniform float uOpacity; uniform float uSweep;
      void main(){
        vec2 c = gl_PointCoord - 0.5; if (dot(c, c) > 0.25) discard;
        float k = clamp((vD - 0.35) / 0.55, 0.0, 1.0);
        // stepped depth bands in solid brand colours (near orange, mid neutral, far teal), no blended ramp
        vec3 col = k < 0.34 ? vec3(1.0, 0.404, 0.0) : (k < 0.67 ? vec3(0.78, 0.8, 0.82) : vec3(0.176, 0.831, 0.749));
        float front = mix(0.25, 1.05, uSweep);
        float edge = 1.0 - smoothstep(0.0, 0.02, abs(vD - front));
        gl_FragColor = vec4(col + edge * 0.8, (vS * 0.75 + edge) * uOpacity);
      }`,
  })
  const pts = new THREE.Points(g, mat)
  pts.frustumCulled = false
  pts.visible = false
  return pts
}
