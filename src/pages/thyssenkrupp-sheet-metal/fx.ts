/** Page-local 3D FX for UC-01: 6 cm zone, action-chunk ghost, plate labels, perception overlays. */
import * as THREE from 'three'
import { createCameraFrustum, createLabel, glowMaterial, type RobotScene } from '../../shared/three'
import { t as tr } from '../../shared'
import type { Cell } from './cell'
import type { Replay } from './replay'

const AMBER = new THREE.Color('#fbbf24')
const GREEN = new THREE.Color('#2dd4bf') // "inside the 6 cm zone" in the brand teal (was an off-palette green)
/**
 * On-screen height of a plate tag sprite (the text is ~30 % of it): 2.25 root ems, so it grows with the big-screen /
 * presenter type scale (36 px at 16 px root, 50 px at 22 px on a 1920 projector) instead of staying 50 px.
 */
const tagPx = () => 2.25 * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) // was 2.9: the tags outweighed the plates and hit the HUD

export function createOverlays(s: RobotScene, cell: Cell, replay: Replay) {
  const group = new THREE.Group()
  group.name = 'uc01-overlays'
  s.scene.add(group)

  // 6 cm zone around the grasp edge of the next plate
  const zoneMat = new THREE.MeshBasicMaterial({ color: AMBER.clone(), transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending })
  const zoneWire = new THREE.LineSegments(
    new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(0.06, 2)),
    new THREE.LineBasicMaterial({ color: AMBER.clone(), transparent: true, opacity: 0.55, depthWrite: false }),
  )
  const zone = new THREE.Mesh(new THREE.SphereGeometry(0.06, 32, 16), zoneMat)
  zone.add(zoneWire)
  zone.renderOrder = 6
  group.add(zone)
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.006, 12, 8), glowMaterial('#fbbf24', 1.8)) // QA: 3 bloomed into a frame-filling flare in macro shots
  zone.add(core)

  // action-chunk ghost: next 16 recorded palm positions (illustrative "what a VLA predicts")
  const N = 16
  // neutral light grey (was lavender #a6bbff, a third accent next to the orange trail)
  const ghostMat = new THREE.MeshBasicMaterial({ color: '#c9d1d7', transparent: true, opacity: 0.7, wireframe: true, depthWrite: false })
  const ghost = new THREE.InstancedMesh(new THREE.SphereGeometry(0.008, 10, 8), ghostMat, N)
  ghost.frustumCulled = false
  const ghostLineGeo = new THREE.BufferGeometry()
  ghostLineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3))
  const ghostLine = new THREE.Line(ghostLineGeo, new THREE.LineBasicMaterial({ color: '#c9d1d7', transparent: true, opacity: 0.45 }))
  ghostLine.frustumCulled = false
  group.add(ghost, ghostLine)

  const trail = createPalmPath(replay)
  s.scene.add(trail.object)
  const frustum = createCameraFrustum(s.robot, { length: 0.75, fovDeg: 42 })

  // the head-camera cone: the shared fill (0.07, double-sided) doubled up and tinted the hands, table and robot
  // orange in every shot that looks through it; a lighter fill keeps the cone readable without the cast
  frustum.object.children.forEach((c) => {
    const m = (c as THREE.Mesh).material as THREE.MeshBasicMaterial
    if (c instanceof THREE.Mesh) m.opacity = 0.04
    else m.opacity = 0.85
  })
  // fade (0..1) on top of those opacities: the lab hides the cone when its camera is inside it
  const coneBase = frustum.object.children.map((c) => ((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity)
  let coneK = 1
  function fadeFrustum(k: number) {
    if (Math.abs(k - coneK) < 1e-3) return
    coneK = k
    frustum.object.children.forEach((c, i) => (((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = coneBase[i] * k))
  }
  // plate tags: an opaque plate behind the text (over the white table the 0.72 default washed out), not tone
  // mapped or fogged, so they stay crisp on a projector
  const labels = cell.plates.map((_, i) => createLabel(tr({ en: `PLATE ${i + 1} · reconstructed`, de: `BLECH ${i + 1} · rekonstruiert` }), { width: 0.2, size: 30, bg: 'rgba(9,12,15,0.9)' }))
  labels.forEach((l) => {
    const m = l.object.material as THREE.SpriteMaterial
    m.toneMapped = false
    m.fog = false
    l.object.renderOrder = 20
    group.add(l.object)
  })
  // (The task sentence used to float here as a 0.5 m world-space label. It covered the torso and was cut off by
  // the HUD panel, which already types the prompt, so it is gone.)
  const wrist = createWristCamera(s)

  const m4 = new THREE.Matrix4()
  const v = new THREE.Vector3()
  const q = new THREE.Quaternion()
  const sc = new THREE.Vector3()
  const box = new THREE.Box3()
  const sa = new THREE.Vector3()
  const sb = new THREE.Vector3()
  const sc2 = new THREE.Vector3()

  const state = { ai: true, trail: true, frustum: true, zone: true, ghost: true, labels: true, masks: true, wrist: false }

  let tagH = tagPx()
  addEventListener('resize', () => (tagH = tagPx()))
  function update(time: number, clock: number) {
    const t = replay.t
    // zone
    const cyc = replay.activeCycle(t)
    const showZone = state.ai && state.zone && !!cyc && t < cyc.attach && t > cyc.attach - 7
    zone.visible = showZone
    if (showZone && cyc) {
      replay.anchorAt(cyc.plate, t, zone.position)
      const d = replay.graspDistance(t) ?? 1
      const k = THREE.MathUtils.clamp((0.1 - d) / 0.04, 0, 1)
      const c = AMBER.clone().lerp(GREEN, d < 0.06 ? 1 : k * 0.4)
      zoneMat.color.copy(c)
      ;(zoneWire.material as THREE.LineBasicMaterial).color.copy(c)
      ;(core.material as THREE.MeshBasicMaterial).color.copy(c).multiplyScalar(3)
      zoneMat.opacity = d < 0.06 ? 0.2 : 0.1
      zone.scale.setScalar(1 + Math.sin(clock * 4) * 0.04)
    }
    // ghost chunk
    const showGhost = state.ai && state.ghost
    ghost.visible = ghostLine.visible = showGhost
    if (showGhost) {
      const i0 = replay.frameIndex(t)
      const arr = ghostLineGeo.attributes.position.array as Float32Array
      for (let i = 0; i < N; i++) {
        const p = replay.palm[Math.min(replay.palm.length - 1, i0 + 1 + i)]
        const s2 = 1 - i / (N * 1.4)
        m4.compose(p, q.identity(), sc.set(s2, s2, s2))
        ghost.setMatrixAt(i, m4)
        arr.set([p.x, p.y, p.z], i * 3)
      }
      ghost.instanceMatrix.needsUpdate = true
      ghostLineGeo.attributes.position.needsUpdate = true
    }
    // plate masks + labels
    cell.plates.forEach((p, i) => {
      const on = state.ai && state.masks
      p.mask.visible = on
      p.outline.visible = on
      p.maskMat.opacity = 0.1 + 0.08 * (0.5 + 0.5 * Math.sin(clock * 3 + i))
      const l = labels[i]
      l.object.visible = state.ai && state.labels
      if (l.object.visible) {
        p.group.updateMatrixWorld()
        box.setFromObject(p.group.children[0] as THREE.Object3D)
        box.getCenter(v)
        // tag on the side of the plate away from the robot (robot at the origin, facing +Z), so it never sits
        // on the head or torso when the camera looks over the robot's shoulder
        const ax = v.x
        const az = Math.max(0.05, v.z)
        const len = Math.hypot(ax, az) || 1
        l.object.position.set(v.x + (ax / len) * 0.06, box.max.y + 0.07, v.z + (az / len) * 0.09)
        // a fixed on-screen size instead of a fixed world size (at 0.2 m wide a tag filled half a macro shot):
        // tagPx() tall (the 0.2 m world cap left them unreadable in the How mid shots); hidden right at the lens
        const dist = l.object.position.distanceTo(s.camera.position)
        const vh = s.renderer.domElement.clientHeight || innerHeight
        const perPx = (2 * dist * Math.tan(THREE.MathUtils.degToRad(s.camera.fov) / 2)) / vh
        const w = THREE.MathUtils.clamp(tagH * perPx * (512 / 96), 0.04, 0.5)
        l.object.scale.set(w, (w * 96) / 512, 1)
        l.object.visible = dist > 0.3
      }
    })
    // the two tags must not overlap on screen: lift the second one until they clear
    if (labels[0].object.visible && labels[1].object.visible) {
      const a = sa.copy(labels[0].object.position).project(s.camera)
      const b = sb.copy(labels[1].object.position).project(s.camera)
      const lift = sc2.copy(labels[1].object.position).setY(labels[1].object.position.y + 0.05).project(s.camera)
      const hNdc = Math.abs(lift.y - b.y) // ndc height of 5 cm at the tag
      const lw = labels[1].object.scale.x
      const tagW = (hNdc * (lw / 0.05) * 1.08) / (s.camera.aspect || 1)
      const tagH = hNdc * ((lw * 96) / 512 / 0.05) * 1.25
      if (Math.abs(a.x - b.x) < tagW && Math.abs(a.y - b.y) < tagH) {
        const need = (tagH - (b.y - a.y)) / (hNdc / 0.05)
        if (need > 0) labels[1].object.position.y += need
      }
    }
    frustum.setVisible(state.ai && state.frustum && coneK > 0.01)
    wrist.object.visible = state.wrist
    if (state.wrist) wrist.pulse(clock)
    trail.object.visible = state.trail
    if (state.trail) trail.update()
    void time
  }
  function relabel() {
    labels.forEach((l, i) => l.setText(tr({ en: `PLATE ${i + 1} · reconstructed`, de: `BLECH ${i + 1} · rekonstruiert` })))
  }
  return { group, state, update, trail, frustum, fadeFrustum, zone, relabel, wrist }
}
export type Overlays = ReturnType<typeof createOverlays>

/**
 * The orange trail = the MEASURED palm path: the recorded right-palm positions of the last SPAN s of recording up
 * to the replay time, as a solid orange line plus one round dot per recorded 15 Hz frame (normal blending, not tone
 * mapped; depth-tested, so it passes behind the robot instead of climbing over its torso). The shared trail (1 px,
 * additive, fading to black, sampled per render frame) vanished over the white table and plate, so "the orange
 * trail is the palm path" showed nothing.
 * Same interface as the shared trail (object / update / reset).
 */
function createPalmPath(replay: Replay) {
  const ORANGE = '#ff6700'
  const SPAN = 2.6
  const SUB = 3 // line samples per recorded frame
  const nF = Math.ceil(SPAN * replay.fps) + 2
  const nL = Math.ceil(SPAN * replay.fps) * SUB + 1
  const linePos = new Float32Array(nL * 3)
  const lineGeo = new THREE.BufferGeometry()
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3))
  const line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: ORANGE, depthWrite: false, toneMapped: false, fog: false }))
  const dotPos = new Float32Array(nF * 3)
  const dotGeo = new THREE.BufferGeometry()
  dotGeo.setAttribute('position', new THREE.BufferAttribute(dotPos, 3))
  // round dots: a hard-edged alpha mask (alphaTest), no soft sprite
  const cv = document.createElement('canvas')
  cv.width = cv.height = 64
  const g = cv.getContext('2d')!
  g.fillStyle = '#fff'
  g.beginPath()
  g.arc(32, 32, 30, 0, Math.PI * 2)
  g.fill()
  const dotMat = new THREE.PointsMaterial({ color: ORANGE, size: 7, sizeAttenuation: false, map: new THREE.CanvasTexture(cv), alphaTest: 0.5, depthWrite: false, toneMapped: false, fog: false })
  const dots = new THREE.Points(dotGeo, dotMat)
  const object = new THREE.Group()
  object.name = 'uc01-palm-path'
  object.add(line, dots)
  line.renderOrder = dots.renderOrder = 15
  line.frustumCulled = dots.frustumCulled = false
  const p = new THREE.Vector3()
  // dot size in CSS px, with the root type scale (7 px at a 22 px presenter root, 5 px at 16 px)
  let dotPx = 0
  const sizeDots = () => (dotPx = Math.max(4.5, 0.32 * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16)))
  sizeDots()
  addEventListener('resize', sizeDots)
  return {
    object,
    update() {
      const t = replay.t
      const t0 = Math.max(0, t - SPAN)
      let len = 0
      for (let i = 0; i < nL; i++) {
        replay.palmAt(t0 + ((t - t0) * i) / (nL - 1), p)
        if (i) len += Math.hypot(p.x - linePos[i * 3 - 3], p.y - linePos[i * 3 - 2], p.z - linePos[i * 3 - 1])
        linePos[i * 3] = p.x
        linePos[i * 3 + 1] = p.y
        linePos[i * 3 + 2] = p.z
      }
      // a hand that barely moves (the grip itself) left a little orange knot on the wrist that read as a glitch:
      // the path shows once it is a path
      line.visible = dots.visible = len > 0.12
      let k = 0
      for (let f = Math.ceil(t0 * replay.fps); f <= Math.floor(t * replay.fps) && k < nF; f++, k++) {
        const q = replay.palm[Math.min(f, replay.palm.length - 1)]
        dotPos[k * 3] = q.x
        dotPos[k * 3 + 1] = q.y
        dotPos[k * 3 + 2] = q.z
      }
      dotGeo.setDrawRange(0, k)
      dotMat.size = dotPx
      lineGeo.attributes.position.needsUpdate = true
      dotGeo.attributes.position.needsUpdate = true
    },
    /** the path is derived from the replay time, so there is nothing to clear */
    reset() {},
  }
}

/**
 * Wrist camera on the right wrist (fitted in November 2026; camera model not documented, D405 was the plan).
 * The mount position and the 0.3 m frustum are ILLUSTRATIVE. Link frame: +X along the hand, +Y towards the thumb.
 */
function createWristCamera(s: RobotScene) {
  const TEAL = '#2dd4bf'
  const object = new THREE.Group()
  object.name = 'uc01-wrist-cam'
  object.visible = false
  object.position.set(0.035, -0.042, 0)
  object.rotation.set(0, 0, THREE.MathUtils.degToRad(22)) // look a little towards the palm side
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.024, 0.042), new THREE.MeshStandardMaterial({ color: '#1b2329', metalness: 0.4, roughness: 0.45 }))
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.006, 16), glowMaterial(TEAL, 2.2))
  lens.position.x = 0.0125
  lens.rotation.y = Math.PI / 2
  const L = 0.3
  const h = Math.tan(THREE.MathUtils.degToRad(29)) * L
  const w = h * 1.5
  const o = new THREE.Vector3()
  const c = [new THREE.Vector3(L, w, h), new THREE.Vector3(L, -w, h), new THREE.Vector3(L, -w, -h), new THREE.Vector3(L, w, -h)]
  const pts: THREE.Vector3[] = []
  c.forEach((p, i) => pts.push(o, p, p, c[(i + 1) % 4]))
  const lineMat = new THREE.LineBasicMaterial({ color: TEAL, transparent: true, opacity: 0.85, depthWrite: false })
  const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), lineMat)
  const coneGeo = new THREE.BufferGeometry().setFromPoints([o, c[0], c[1], o, c[1], c[2], o, c[2], c[3], o, c[3], c[0]])
  const coneMat = new THREE.MeshBasicMaterial({ color: TEAL, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false })
  const cone = new THREE.Mesh(coneGeo, coneMat)
  lines.renderOrder = cone.renderOrder = 7
  object.add(body, lens, lines, cone)
  s.robot.link('right_wrist_roll_link').add(object)
  return {
    object,
    pulse(clock: number) {
      coneMat.opacity = 0.08 + 0.05 * (0.5 + 0.5 * Math.sin(clock * 3))
    },
  }
}
