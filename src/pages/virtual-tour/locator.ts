/**
 * Hall locator: a top-down image of the reconstruction (rendered once from the hall geometry with an orthographic
 * camera below the roof, after EmAI's web twin minimap), tinted for the dark site, with a pulsing pin at the G1
 * station, the 11 registered capture positions and a live "you are here" camera cone.
 */
import { THREE } from '../../shared/three'
import { BOUNDS, CAPTURES, ROBOT } from './data'

/** root font scale (the site grows its rem on big screens / projectors): canvas labels and marks follow it */
let rootScale = 1
const readRoot = () => (rootScale = Math.min(1.6, Math.max(1, parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1)))
readRoot()
addEventListener('resize', readRoot)

export interface LocatorState {
  /** camera position in W (x, y) and view direction in canvas space (GL dx, dz) */
  cam: { x: number; y: number; dx: number; dz: number; fov: number } | null
  time: number
  labels: { g1: string; photo: string }
  /** a few neighbouring capture spots to name on the big map (index into CAPTURES, text in the page language) */
  caps?: { i: number; text: string }[]
}

/** the hall itself (W, metres): the map is cropped to it, so stray fragments far outside do not shrink the hall */
const HALL_VIEW = { x0: -2, x1: 44, y0: -14, y1: 12.7 }

export class Locator {
  bg: HTMLCanvasElement | null = null
  private w = 1
  private h = 1
  /** W extent of the (cropped) background */
  private b = { x0: BOUNDS.min[0], y0: BOUNDS.min[1], x1: BOUNDS.max[0], y1: BOUNDS.max[1] }

  /**
   * Render the top-down background: two orthographic passes of the hall only (camera just below the roof, so the
   * roof is clipped away), one with the photo texture and one with height above the floor. The map shades by height
   * (floor dark, machines and walls light) and keeps a little of the photo colour for detail.
   */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, only: THREE.Object3D[], heightUniform: { value: number }, clipY = 2.6, pxPerM = 26) {
    const [x0, y0] = BOUNDS.min
    const [x1, y1] = BOUNDS.max
    const s = Math.min(pxPerM, Math.min(renderer.capabilities.maxTextureSize, 2048) / Math.max(x1 - x0, y1 - y0))
    const W = Math.round((x1 - x0) * s)
    const H = Math.round((y1 - y0) * s)
    const cam = new THREE.OrthographicCamera(x0, x1, y1, y0, 0, clipY + 1)
    cam.position.set(0, clipY, 0)
    cam.up.set(0, 0, -1)
    cam.lookAt(0, clipY - 1, 0)
    cam.updateMatrixWorld()
    cam.updateProjectionMatrix()
    const rt = new THREE.WebGLRenderTarget(W, H)
    rt.texture.colorSpace = THREE.SRGBColorSpace
    // only the hall: hide everything else for these renders
    const hidden: THREE.Object3D[] = []
    for (const c of scene.children) {
      if (!only.includes(c) && c.visible && !(c instanceof THREE.Light)) {
        c.visible = false
        hidden.push(c)
      }
    }
    const prevBg = scene.background
    const prevFog = scene.fog
    const prevClear = renderer.getClearColor(new THREE.Color())
    const prevAlpha = renderer.getClearAlpha()
    scene.background = null
    scene.fog = null
    renderer.setClearColor(0x000000, 0)
    const pass = () => {
      const px = new Uint8Array(W * H * 4)
      renderer.setRenderTarget(rt)
      renderer.clear()
      renderer.render(scene, cam)
      renderer.readRenderTargetPixels(rt, 0, 0, W, H, px)
      return px
    }
    const col = pass()
    heightUniform.value = 1
    const hgt = pass()
    heightUniform.value = 0
    renderer.setRenderTarget(null)
    renderer.setClearColor(prevClear, prevAlpha)
    scene.background = prevBg
    scene.fog = prevFog
    hidden.forEach((c) => (c.visible = true))
    rt.dispose()
    // ── occupancy grid (0.25 m cells): covered floor, and objects taller than 0.35 m with their height ──
    const cs = 0.25
    const cpx = s * cs
    const GW = Math.ceil(W / cpx)
    const GH = Math.ceil(H / cpx)
    const cov = new Float32Array(GW * GH)
    const obj = new Float32Array(GW * GH)
    const hmax = new Float32Array(GW * GH)
    const per = cpx * cpx
    for (let y = 0; y < H; y++) {
      const src = (H - 1 - y) * W * 4 // render targets are bottom-up; row 0 here = north (W y1)
      const gy = Math.min(GH - 1, Math.floor(y / cpx))
      for (let x = 0; x < W; x++) {
        if (!col[src + x * 4 + 3]) continue
        const i = gy * GW + Math.min(GW - 1, Math.floor(x / cpx))
        cov[i] += 1 / per
        // height in metres; the render target is sRGB-encoded, undo it roughly
        const hm = Math.pow(hgt[src + x * 4] / 255, 2.2) * 4
        if (hm > 0.35) {
          obj[i] += 1 / per
          if (hm > hmax[i]) hmax[i] = hm
        }
      }
    }
    const morph = (m: Uint8Array, r: number, dilate: boolean) => {
      const out = new Uint8Array(m.length)
      for (let y = 0; y < GH; y++)
        for (let x = 0; x < GW; x++) {
          let v = dilate ? 0 : 1
          for (let dy = -r; dy <= r && v === (dilate ? 0 : 1); dy++)
            for (let dx = -r; dx <= r; dx++) {
              const xx = x + dx, yy = y + dy
              const q = xx < 0 || yy < 0 || xx >= GW || yy >= GH ? 0 : m[yy * GW + xx]
              if (dilate ? q : !q) {
                v = dilate ? 1 : 0
                break
              }
            }
          out[y * GW + x] = v
        }
      return out
    }
    let objM = Uint8Array.from(obj, (v) => (v > 0.22 ? 1 : 0))
    objM = morph(morph(objM, 1, true), 1, false) // close small gaps
    // drop specks: object blobs smaller than 4 cells (0.25 m²)
    {
      const seen = new Uint8Array(objM.length)
      const stack: number[] = []
      for (let i = 0; i < objM.length; i++) {
        if (!objM[i] || seen[i]) continue
        const blob: number[] = []
        stack.push(i)
        seen[i] = 1
        while (stack.length) {
          const j = stack.pop()!
          blob.push(j)
          const x = j % GW, y = (j / GW) | 0
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const xx = x + dx, yy = y + dy
            if (xx < 0 || yy < 0 || xx >= GW || yy >= GH) continue
            const k = yy * GW + xx
            if (objM[k] && !seen[k]) {
              seen[k] = 1
              stack.push(k)
            }
          }
        }
        if (blob.length < 4) for (const j of blob) objM[j] = 0
      }
    }
    let floorM = Uint8Array.from(cov, (v, i) => (v > 0.3 || objM[i] ? 1 : 0))
    floorM = morph(morph(floorM, 2, true), 2, false) // fill holes in the floor
    // ── smooth contours: blurred masks, bilinear upsampling, thresholded with a soft edge ──
    const blur = (m: ArrayLike<number>, passes: number) => {
      let a = Float32Array.from(m)
      const b = new Float32Array(a.length)
      for (let p = 0; p < passes; p++) {
        for (let y = 0; y < GH; y++)
          for (let x = 0; x < GW; x++) {
            const i = y * GW + x
            b[i] = (a[i] * 2 + (x > 0 ? a[i - 1] : 0) + (x < GW - 1 ? a[i + 1] : 0)) / 4
          }
        for (let y = 0; y < GH; y++)
          for (let x = 0; x < GW; x++) {
            const i = y * GW + x
            a[i] = (b[i] * 2 + (y > 0 ? b[i - GW] : 0) + (y < GH - 1 ? b[i + GW] : 0)) / 4
          }
      }
      return a
    }
    const objS = blur(objM, 2)
    const floorS = blur(floorM, 1)
    const ps = Math.min(20, 2048 / Math.max(GW, GH) / cs) // output px per metre
    const OW = Math.round(GW * cs * ps)
    const OH = Math.round(GH * cs * ps)
    const c = document.createElement('canvas')
    c.width = OW
    c.height = OH
    const ctx = c.getContext('2d')!
    const img = ctx.createImageData(OW, OH)
    const bil = (m: ArrayLike<number>, fx: number, fy: number) => {
      const x = Math.max(0, Math.min(GW - 1.001, fx - 0.5)), y = Math.max(0, Math.min(GH - 1.001, fy - 0.5))
      const x0i = x | 0, y0i = y | 0, tx = x - x0i, ty = y - y0i
      const i = y0i * GW + x0i
      return (m[i] * (1 - tx) + m[i + 1] * tx) * (1 - ty) + (m[i + GW] * (1 - tx) + m[i + GW + 1] * tx) * ty
    }
    const sm = (a: number, b: number, x: number) => {
      const k = Math.min(1, Math.max(0, (x - a) / (b - a)))
      return k * k * (3 - 2 * k)
    }
    const k2 = cs * ps
    for (let y = 0; y < OH; y++)
      for (let x = 0; x < OW; x++) {
        const fx = x / k2, fy = y / k2
        const vf = bil(floorS, fx, fy)
        const vo = bil(objS, fx, fy) * 1.15
        const fa = sm(0.4, 0.6, vf)
        if (fa <= 0) continue
        const edge = sm(0.3, 0.5, vf) - sm(0.5, 0.7, vf)
        const oa = sm(0.42, 0.58, vo)
        const hk = sm(0.4, 2.6, bil(hmax, fx, fy))
        // floor: slate; floor outline: lighter; objects: grey to near-white with height
        let r = 26 + 40 * edge, g = 35 + 48 * edge, b = 43 + 52 * edge
        const or = 104 + 88 * hk, og = 118 + 84 * hk, ob = 128 + 80 * hk
        r += (or - r) * oa
        g += (og - g) * oa
        b += (ob - b) * oa
        const d = (y * OW + x) * 4
        img.data[d] = r
        img.data[d + 1] = g
        img.data[d + 2] = b
        img.data[d + 3] = 255 * Math.max(fa, edge)
      }
    // crop to the floor footprint (+ 1.5 m)
    let cx0 = OW, cx1 = 0, cy0 = OH, cy1 = 0
    for (let y = 0; y < OH; y += 2)
      for (let x = 0; x < OW; x += 2)
        if (img.data[(y * OW + x) * 4 + 3] > 128) {
          if (x < cx0) cx0 = x
          if (x > cx1) cx1 = x
          if (y < cy0) cy0 = y
          if (y > cy1) cy1 = y
        }
    const m = 1.5 * ps
    cx0 = Math.max(0, Math.floor(cx0 - m), Math.floor((HALL_VIEW.x0 - x0) * ps))
    cx1 = Math.min(OW, Math.ceil(cx1 + m), Math.ceil((HALL_VIEW.x1 - x0) * ps))
    cy0 = Math.max(0, Math.floor(cy0 - m), Math.floor((y1 - HALL_VIEW.y1) * ps))
    cy1 = Math.min(OH, Math.ceil(cy1 + m), Math.ceil((y1 - HALL_VIEW.y0) * ps))
    const cw = Math.max(1, cx1 - cx0), chh = Math.max(1, cy1 - cy0)
    ctx.putImageData(img, 0, 0)
    const out = document.createElement('canvas')
    out.width = cw
    out.height = chh
    out.getContext('2d')!.drawImage(c, cx0, cy0, cw, chh, 0, 0, cw, chh)
    // canvas row 0 = W y1 (north up)
    this.b = { x0: x0 + cx0 / ps, x1: x0 + cx1 / ps, y1: y1 - cy0 / ps, y0: y1 - cy1 / ps }
    this.bg = out
    this.w = cw
    this.h = chh
  }

  /** W (x, y) -> fraction of the background (0..1). */
  private frac(x: number, y: number): [number, number] {
    const { x0, y0, x1, y1 } = this.b
    return [(x - x0) / (x1 - x0), (y1 - y) / (y1 - y0)]
  }

  get aspect() {
    return this.w / this.h
  }

  /** Draw into a canvas (sized by CSS; backing store follows devicePixelRatio). */
  draw(canvas: HTMLCanvasElement, st: LocatorState, opts: { compact?: boolean } = {}) {
    const dpr = Math.min(2, devicePixelRatio || 1) * rootScale
    const px = Math.min(2, devicePixelRatio || 1)
    const cw = Math.max(1, Math.round(canvas.clientWidth * px))
    const ch = Math.max(1, Math.round(canvas.clientHeight * px))
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw
      canvas.height = ch
    }
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, cw, ch)
    if (!this.bg) return
    // fit the hall into the canvas (contain)
    const scale = Math.min(cw / this.w, ch / this.h)
    const dw = this.w * scale
    const dh = this.h * scale
    const ox = (cw - dw) / 2
    const oy = (ch - dh) / 2
    const P = (x: number, y: number): [number, number] => {
      const [fx, fy] = this.frac(x, y)
      return [ox + fx * dw, oy + fy * dh]
    }
    const u = dpr * (opts.compact ? 0.8 : 1)
    ctx.imageSmoothingEnabled = true
    ctx.drawImage(this.bg, ox, oy, dw, dh)
    // 10 m grid ticks (subtle)
    ctx.strokeStyle = 'rgba(255,255,255,0.05)'
    ctx.lineWidth = 1
    for (let gx = Math.ceil(this.b.x0 / 10) * 10; gx <= this.b.x1; gx += 10) {
      const [a] = P(gx, 0)
      ctx.beginPath()
      ctx.moveTo(a, oy)
      ctx.lineTo(a, oy + dh)
      ctx.stroke()
    }
    for (let gy = Math.ceil(this.b.y0 / 10) * 10; gy <= this.b.y1; gy += 10) {
      const [, b] = P(0, gy)
      ctx.beginPath()
      ctx.moveTo(ox, b)
      ctx.lineTo(ox + dw, b)
      ctx.stroke()
    }
    // capture positions
    for (const c of CAPTURES) {
      const [x, y] = P(c.t[0], c.t[1])
      ctx.beginPath()
      ctx.arc(x, y, (c.near ? 4 : 2.8) * u, 0, Math.PI * 2)
      ctx.strokeStyle = c.near ? '#2dd4bf' : 'rgba(200,210,216,0.7)'
      ctx.lineWidth = 1.4 * u
      ctx.fillStyle = c.near ? 'rgba(45,212,191,0.45)' : 'rgba(9,12,15,0.8)'
      ctx.fill()
      ctx.stroke()
    }
    // station footprint (mat + posts, ~1.9 x 1.9 m), turned with the robot
    {
      const h = THREE.MathUtils.degToRad(ROBOT.headingDeg)
      const f = [Math.cos(h), Math.sin(h)]
      const l = [Math.cos(h + Math.PI / 2), Math.sin(h + Math.PI / 2)]
      const corner = (lx: number, lz: number) => P(ROBOT.w[0] + lz * f[0] + lx * l[0], ROBOT.w[1] + lz * f[1] + lx * l[1])
      ctx.beginPath()
      const pts = [corner(-0.95, -1.05), corner(0.95, -1.05), corner(0.95, 0.85), corner(-0.95, 0.85)]
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
      ctx.closePath()
      ctx.fillStyle = 'rgba(255,103,0,0.22)'
      ctx.fill()
      ctx.strokeStyle = 'rgba(255,140,60,0.85)'
      ctx.lineWidth = 1.2 * u
      ctx.stroke()
    }
    // camera cone ("your view")
    if (st.cam) {
      const [x, y] = P(st.cam.x, st.cam.y)
      const ang = Math.atan2(st.cam.dz, st.cam.dx)
      const half = THREE.MathUtils.degToRad(Math.min(70, st.cam.fov * 0.75))
      const len = (opts.compact ? 30 : 58) * u
      ctx.fillStyle = 'rgba(45,212,191,0.28)'
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.arc(x, y, len, ang - half, ang + half)
      ctx.closePath()
      ctx.fill()
      ctx.strokeStyle = 'rgba(45,212,191,0.9)'
      ctx.lineWidth = 1.2 * u
      ctx.beginPath()
      ctx.moveTo(x + Math.cos(ang - half) * len, y + Math.sin(ang - half) * len)
      ctx.lineTo(x, y)
      ctx.lineTo(x + Math.cos(ang + half) * len, y + Math.sin(ang + half) * len)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(x, y, 3.4 * u, 0, Math.PI * 2)
      ctx.fillStyle = '#2dd4bf'
      ctx.fill()
      ctx.strokeStyle = '#090c0f'
      ctx.lineWidth = 1.4 * u
      ctx.stroke()
    }
    // G1 pin (pulsing)
    const [gx, gy] = P(ROBOT.w[0], ROBOT.w[1])
    const pulse = (st.time * 0.8) % 1
    ctx.beginPath()
    ctx.arc(gx, gy, (6 + pulse * 18) * u, 0, Math.PI * 2)
    ctx.strokeStyle = `rgba(255,103,0,${0.8 * (1 - pulse)})`
    ctx.lineWidth = 2 * u
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(gx, gy, 6 * u, 0, Math.PI * 2)
    ctx.fillStyle = '#ff6700'
    ctx.fill()
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 1.8 * u
    ctx.stroke()
    // labels: pills with a coloured border
    const fs = (opts.compact ? 10.5 : 13) * dpr
    ctx.font = `600 ${fs}px "Geist Mono", ui-monospace, monospace`
    ctx.textBaseline = 'middle'
    const label = (txt: string, x: number, y: number, color: string, border: string) => {
      const w = ctx.measureText(txt).width
      const padX = 6 * dpr
      const hh = fs + 8 * dpr
      x = Math.min(Math.max(x, padX + 2 * dpr), ctx.canvas.width - w - padX - 2 * dpr)
      y = Math.min(Math.max(y, hh / 2 + 2 * dpr), ctx.canvas.height - hh / 2 - 2 * dpr)
      ctx.beginPath()
      ctx.roundRect(x - padX, y - hh / 2, w + padX * 2, hh, hh / 2)
      ctx.fillStyle = 'rgba(9,12,15,0.92)'
      ctx.fill()
      ctx.strokeStyle = border
      ctx.lineWidth = 1 * dpr
      ctx.stroke()
      ctx.fillStyle = color
      ctx.fillText(txt, x, y + 0.5 * dpr)
    }
    // centred, solid dark backing, no border: for the neighbouring capture spots
    const small = (txt: string, x: number, y: number) => {
      const w = ctx.measureText(txt).width
      const padX = 5 * dpr
      const hh = fs * 0.78 + 7 * dpr
      x = Math.min(Math.max(x - w / 2, padX + 2 * dpr), ctx.canvas.width - w - padX - 2 * dpr)
      y = Math.min(Math.max(y, hh / 2 + 2 * dpr), ctx.canvas.height - hh / 2 - 2 * dpr)
      ctx.beginPath()
      ctx.roundRect(x - padX, y - hh / 2, w + padX * 2, hh, 4 * dpr)
      ctx.fillStyle = 'rgba(9,12,15,0.86)'
      ctx.fill()
      ctx.fillStyle = 'rgba(214,221,226,0.92)'
      ctx.fillText(txt, x, y + 0.5 * dpr)
    }
    if (opts.compact) label('G1', gx + 14 * u, gy - 14 * u, '#ffb27a', 'rgba(255,103,0,0.7)')
    else {
      // left-below the pin; right-below when the pin sits too close to the left edge (the photo label is right-above)
      const w = ctx.measureText(st.labels.g1).width
      const left = gx - w - 20 * u
      label(st.labels.g1, left > 8 * dpr ? left : gx + 20 * u, gy + 20 * u, '#ffb27a', 'rgba(255,103,0,0.75)')
      const near = CAPTURES.find((c) => c.near)!
      const [px, py] = P(near.t[0], near.t[1])
      label(st.labels.photo, px + 16 * u, py - 16 * u, '#5eead4', 'rgba(45,212,191,0.6)')
      // neighbouring stations, named after the tour's capture spots (small, neutral)
      if (st.caps?.length && canvas.clientWidth >= 480) {
        const fs0 = fs
        ctx.font = `500 ${fs0 * 0.78}px "Geist Mono", ui-monospace, monospace`
        for (const c of st.caps) {
          const cap = CAPTURES[c.i]
          if (!cap) continue
          const [cx, cy] = P(cap.t[0], cap.t[1])
          small(c.text, cx, cy - 12 * u)
        }
        ctx.font = `600 ${fs0}px "Geist Mono", ui-monospace, monospace`
      }
    }
    // scale bar 10 m
    const [sx0] = P(0, 0)
    const [sx1] = P(10, 0)
    const bar = sx1 - sx0
    const bx = ox + dw - bar - 10 * dpr
    const by = oy + dh - 10 * dpr
    ctx.strokeStyle = 'rgba(241,243,243,0.7)'
    ctx.lineWidth = 1.5 * dpr
    ctx.beginPath()
    ctx.moveTo(bx, by - 4 * dpr)
    ctx.lineTo(bx, by)
    ctx.lineTo(bx + bar, by)
    ctx.lineTo(bx + bar, by - 4 * dpr)
    ctx.stroke()
    ctx.fillStyle = 'rgba(241,243,243,0.75)'
    ctx.font = `500 ${9 * dpr}px "Geist Mono", ui-monospace, monospace`
    ctx.textAlign = 'center'
    ctx.fillText('10 m', bx + bar / 2, by - 8 * dpr)
    ctx.textAlign = 'start'
  }
}
