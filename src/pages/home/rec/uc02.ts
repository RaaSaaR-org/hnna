/**
 * DEV-ONLY recording harness for the home UC-02 card loop (not a build input).
 * The UC-02 page's touch test (concept: illustrative motion, IK-posed real G1 + Dex3 model, 50 mm sticker on a basin).
 * Driven frame by frame from Playwright: window.rec.seek(t) → window.rec.snap() returns an image data URL.
 */
import * as THREE from 'three'
import { createRobotScene, type Shot } from '../../../shared/three'
import { buildStudio, TARGET } from '../../villeroy-boch-ceramics/studio'
import { buildTouchTest } from '../../villeroy-boch-ceramics/touchtest'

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
  look: 'silver',
  pose: 'ready',
  stage: { kind: 'none', background: '#0e161c', fog: 0.02, dust: false, rim: false, exposure: 1.1 },
  parallax: 0,
  post: false,
  quality: 'hd',
  maxPixelRatio: 1,
  adaptiveQuality: false,
  loader: false,
  pauseOffscreen: false,
})
s.stop()
s.stage.warm.intensity = 3.5
s.stage.key.intensity = 1.2
const st = buildStudio(s.scene, s.renderer, s.robot, { mobile: false })
const tt = buildTouchTest(s, st)

// loupe: straight-down camera over the decor spot, rendered into a scissored rectangle of the same frame
const loupe = new THREE.PerspectiveCamera(24, 4 / 3, 0.01, 2)
const loupeRect = { x: 0, y: 0, w: 0, h: 0, on: false, height: 0.2, dx: 0, dz: 0, near: 0.05, back: 0 }
const placeLoupe = () => {
  loupe.aspect = loupeRect.w / Math.max(1, loupeRect.h)
  loupe.near = loupeRect.near
  loupe.position.set(TARGET.x + loupeRect.dx, TARGET.y + loupeRect.height, TARGET.z + loupeRect.dz - loupeRect.back)
  loupe.up.set(0, 0, -1)
  loupe.lookAt(TARGET.x + loupeRect.dx, TARGET.y, TARGET.z + loupeRect.dz)
  loupe.updateProjectionMatrix()
  loupe.updateMatrixWorld()
}
const renderLoupe = () => {
  placeLoupe()
  const r = s.renderer
  const H = s.canvas.height
  r.setScissorTest(true)
  r.setViewport(loupeRect.x, H - loupeRect.y - loupeRect.h, loupeRect.w, loupeRect.h)
  r.setScissor(loupeRect.x, H - loupeRect.y - loupeRect.h, loupeRect.w, loupeRect.h)
  // the zoom shows only the deck, the target and the sticker: the robot is hidden here, so the near plane never
  // slices the fingers into stray black shapes
  const vis = s.robot.root.visible
  s.robot.root.visible = false
  r.render(s.scene, loupe)
  s.robot.root.visible = vis
  r.setScissorTest(false)
  r.setViewport(0, 0, s.canvas.width, s.canvas.height)
}
const overrides = { rings: false, axes: false }
const hideGlue = true
st.pot.visible = false
st.brush.visible = false
;(st.outline.material as THREE.LineDashedMaterial).color.set('#2dd4bf')

window.rec = {
  s, st, tt, THREE,
  seek(t: number) {
    tt.seek(t)
    if (!overrides.rings) st.rings.forEach((r: THREE.Object3D) => (r.visible = false))
    if (!overrides.axes) st.axes.visible = false
    if (hideGlue) st.glue.visible = false
    st.errorArrow.visible = false
  },
  stickerCenter() {
    const v = new THREE.Vector3()
    st.sticker.mesh.updateMatrixWorld()
    v.setFromMatrixPosition(st.sticker.mesh.matrixWorld)
    return [v.x, v.y, v.z]
  },
  stickerCorners() {
    st.sticker.mesh.updateMatrixWorld()
    const h = 0.025
    return [[-h, 0, -h], [h, 0, -h], [h, 0, h], [-h, 0, h]].map(([x, y, z]) => {
      const v = new THREE.Vector3(x, y, z).applyMatrix4(st.sticker.mesh.matrixWorld)
      return [v.x, v.y, v.z]
    })
  },
  loupe(o: Partial<typeof loupeRect>) {
    Object.assign(loupeRect, o)
    loupeRect.on = loupeRect.w > 0
  },
  projectLoupe(p: [number, number, number]) {
    placeLoupe()
    const v = new THREE.Vector3(...p).project(loupe)
    return [(v.x + 1) / 2, (1 - v.y) / 2]
  },
  target: [TARGET.x, TARGET.y, TARGET.z],
  shot(sh: Shot) {
    s.rig.set(sh)
    s.camera.updateMatrixWorld()
  },
  shotAt(t: number) {
    return tt.shotAt(t)
  },
  tactile(t: number) {
    return Array.from(tt.tactile(t))
  },
  state(t: number) {
    const x = tt.state(t)
    return { pinch: x.pinch, error: x.error, occluded: x.occluded }
  },
  project(p: [number, number, number]) {
    const v = new THREE.Vector3(...p).project(s.camera)
    return [(v.x + 1) / 2, (1 - v.y) / 2]
  },
  snap(type = 'image/png', quality = 0.95) {
    s.renderer.render(s.scene, s.camera)
    if (loupeRect.on) renderLoupe()
    return s.canvas.toDataURL(type, quality)
  },
  ready: true,
}
