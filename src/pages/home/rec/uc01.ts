/**
 * DEV-ONLY recording harness for the home UC-01 card loop (not a build input).
 * Real ZeMA episode 236 (43 joints measured) + the UC-01 page's reconstructed cell (plates, crate, table).
 * Driven frame by frame from Playwright: window.rec.seek(t) → window.rec.snap() returns a PNG data URL.
 */
import * as THREE from 'three'
import { createRobotScene, type Episode, type Shot } from '../../../shared/three'
import { asset } from '../../../shared/asset'
import { calibrateCell, Replay } from '../../thyssenkrupp-sheet-metal/replay'
import { createCell } from '../../thyssenkrupp-sheet-metal/cell'
import { CELL } from '../../thyssenkrupp-sheet-metal/data'

declare global {
  interface Window {
    rec: any
  }
}

const q = new URLSearchParams(location.search)
const stageEl = document.getElementById('stage')!
if (q.get('w')) stageEl.style.setProperty('--w', q.get('w') + 'px')
if (q.get('h')) stageEl.style.setProperty('--h', q.get('h') + 'px')

const s = await createRobotScene(stageEl, {
  stage: { kind: 'none', background: '#0e161c', fog: 0.0, dust: false, rim: false, exposure: 0.95 },
  shot: { position: [-1.4, 1.75, 0.15], target: [-0.08, 0.98, 0.38], fov: 34 },
  parallax: 0,
  post: false,
  quality: 'hd',
  maxPixelRatio: 1,
  adaptiveQuality: false,
  loader: false,
  pauseOffscreen: false,
})
s.stop()
const ep: Episode = await fetch(asset('data/uc01-episode-000236.json')).then((r) => r.json())
s.stage.warm.intensity = 1.2
calibrateCell(s.robot, ep)
const cell = createCell(s.scene)
const replay = new Replay(s.robot, ep, cell)

const render = () => {
  s.renderer.render(s.scene, s.camera)
}
// head camera (D435) as the UC-01 lab's "eye" mode: link pose x fixed optical offset, pitched 15 deg down, vfov 50
const EYE_PITCH = THREE.MathUtils.degToRad(-15)
const camOff = new THREE.Quaternion()
  .setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0)))
  .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), EYE_PITCH))
const eyeCam = new THREE.PerspectiveCamera(50, 4 / 3, 0.02, 20)
const d435 = s.robot.link('d435_link')
const eyeRect = { x: 0, y: 0, w: 0, h: 0, on: false }
const renderEye = () => {
  d435.getWorldPosition(eyeCam.position)
  d435.getWorldQuaternion(eyeCam.quaternion)
  eyeCam.quaternion.multiply(camOff)
  eyeCam.updateMatrixWorld()
  const r = s.renderer
  const H = s.canvas.height
  r.setScissorTest(true)
  // three's viewport origin is bottom-left (in CSS px of the canvas)
  r.setViewport(eyeRect.x, H - eyeRect.y - eyeRect.h, eyeRect.w, eyeRect.h)
  r.setScissor(eyeRect.x, H - eyeRect.y - eyeRect.h, eyeRect.w, eyeRect.h)
  r.render(s.scene, eyeCam)
  r.setScissorTest(false)
  r.setViewport(0, 0, s.canvas.width, s.canvas.height)
}
window.rec = {
  s, cell, replay, THREE,
  duration: replay.duration,
  seek(t: number) {
    replay.seek(t)
  },
  shot(sh: Shot) {
    s.rig.set(sh)
    s.camera.updateMatrixWorld()
  },
  hide(names: string[]) {
    for (const n of names) {
      const o = (cell as any)[n]
      if (o) (o.group ?? o).visible = false
    }
  },
  project(p: [number, number, number]) {
    const v = new THREE.Vector3(...p).project(s.camera)
    return [(v.x + 1) / 2, (1 - v.y) / 2]
  },
  headCam() {
    const l = s.robot.link('d435_link')
    const v = l.getWorldPosition(new THREE.Vector3())
    return [v.x, v.y, v.z]
  },
  eye(x: number, y: number, w: number, h: number) {
    Object.assign(eyeRect, { x, y, w, h, on: w > 0 })
  },
  /**
   * Head-camera line of sight over the crate's near rim (as the UC-01 page's line-of-sight schematic): in the
   * vertical plane through the D435 and its viewing direction, the line from the camera over the near rim, where it
   * meets the far wall (or the floor), and the occluded slice of the crate interior below it. Projected to the main view.
   */
  fov() {
    d435.getWorldPosition(eyeCam.position)
    d435.getWorldQuaternion(eyeCam.quaternion)
    eyeCam.quaternion.multiply(camOff)
    eyeCam.updateMatrixWorld()
    const C = eyeCam.position.clone()
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(eyeCam.quaternion)
    fwd.y = 0
    fwd.normalize()
    const k = CELL.crate
    const nearZ = k.z - k.d / 2
    const farZ = k.z + k.d / 2 - 0.012 // inner face of the far wall
    const rimY = CELL.tableY + k.h
    const floorY = CELL.tableY + 0.012
    // the vertical plane through C along fwd meets the near rim (z = nearZ) at x = C.x + fwd.x * (nearZ - C.z) / fwd.z
    const at = (z: number) => C.x + (fwd.x * (z - C.z)) / fwd.z
    const rim = new THREE.Vector3(at(nearZ), rimY, nearZ)
    const dir = rim.clone().sub(C).normalize()
    // extend the sight line to the far wall, or to the floor if it comes down first
    let far = C.clone().add(dir.clone().multiplyScalar((farZ - C.z) / dir.z))
    if (far.y < floorY) far = C.clone().add(dir.clone().multiplyScalar((floorY - C.y) / dir.y))
    const P = (v: THREE.Vector3) => {
      const p = v.clone().project(s.camera)
      return [(p.x + 1) / 2, (1 - p.y) / 2]
    }
    // the crate opening (inner rim): the audit tag for 30 of 44 episodes is "crate interior not visible"
    const t = 0.012
    const x0 = k.x - k.w / 2 + t
    const x1 = k.x + k.w / 2 - t
    const open = [new THREE.Vector3(x0, rimY, nearZ + t), new THREE.Vector3(x1, rimY, nearZ + t), new THREE.Vector3(x1, rimY, farZ), new THREE.Vector3(x0, rimY, farZ)].map(P).flat()
    return { apex: P(C), rim: P(rim), far: P(far), open }
  },
  /** visual centre of plate k (bounding box) in the main view */
  plate(k = 0) {
    const box = new THREE.Box3().setFromObject(cell.plates[k].group)
    const p = box.getCenter(new THREE.Vector3()).project(s.camera)
    return [(p.x + 1) / 2, (1 - p.y) / 2]
  },
  snap(type = 'image/png', quality = 0.95) {
    render()
    if (eyeRect.on) renderEye()
    return s.canvas.toDataURL(type, quality)
  },
  ready: true,
}
