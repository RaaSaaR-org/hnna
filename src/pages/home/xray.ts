/**
 * Hero "AI view" as a staged x-ray: crisp HTML labels with SVG leader lines, anchored to real robot links.
 * Every frame the anchors are projected with the scene camera (view offset and zoom included) and the labels
 * are laid out in two columns beside the robot: never over the telemetry panel, never under the header, and
 * relaxed vertically so they cannot overlap. Replaces the blurry world-space sprite labels (audit P1-4).
 */
import { t, onLangChange } from '../../shared'
import { THREE, type RobotScene } from '../../shared/three'

type L = { en: string; de: string }
interface Spec {
  link: string
  /** world-space offset of the anchor point (m) */
  off?: [number, number, number]
  side: 'l' | 'r'
  title: L
  text: L
  /** shown on phones too (otherwise desktop only) */
  core?: boolean
  /** compact title for phones */
  short?: L
  tag?: L
}

/** Robot faces +Z (towards the camera): its right side is screen-left. */
const SPECS: Spec[] = [
  {
    link: 'd435_link', side: 'l', core: true, short: { en: 'Head camera', de: 'Kopfkamera' },
    title: { en: 'RealSense D435i · head camera', de: 'RealSense D435i · Kopfkamera' },
    text: { en: 'The one image a VLA model sees.', de: 'Das eine Bild, das ein VLA-Modell sieht.' },
  },
  {
    link: 'right_elbow_link', side: 'l',
    title: { en: 'Arms · 2 × 7 joints', de: 'Arme · 2 × 7 Gelenke' },
    text: { en: 'With 2 × 7 finger joints: the 28 values a model outputs.', de: 'Mit 2 × 7 Fingergelenken: die 28 Werte, die ein Modell ausgibt.' },
  },
  {
    link: 'right_wrist_yaw_link', side: 'l',
    title: { en: 'Wrist cameras', de: 'Handgelenkkameras' },
    text: { en: 'Fitted in November to see into the crate. Not drawn in this model.', de: 'Im November montiert, um in die Kiste zu sehen. In diesem Modell nicht dargestellt.' },
    tag: { en: 'new', de: 'neu' },
  },
  {
    link: 'mid360_link', side: 'r', core: true, off: [0, 0.03, 0], short: { en: 'LiDAR · 360°', de: 'LiDAR · 360°' },
    title: { en: 'Livox MID-360 · LiDAR', de: 'Livox MID-360 · LiDAR' },
    text: { en: '360° scan, up to 240,000 points.', de: '360°-Scan, bis zu 240.000 Punkte.' },
  },
  {
    link: 'left_hand_palm_link', side: 'r', core: true, short: { en: 'Dex3 hand · 33 touch sensors', de: 'Dex3-Hand · 33 Tastsensoren' },
    title: { en: 'Dex3-1 hand · 7 joints', de: 'Dex3-1-Hand · 7 Gelenke' },
    text: { en: 'Three fingers, 33 tactile sensors. The model does not use them yet.', de: 'Drei Finger, 33 Tastsensoren. Das Modell nutzt sie noch nicht.' },
  },
  {
    link: 'left_knee_link', side: 'r', core: true, short: { en: 'Legs · 15 joints', de: 'Beine · 15 Gelenke' },
    title: { en: 'Legs + waist · 15 joints', de: 'Beine + Taille · 15 Gelenke' },
    text: { en: "Balance stays with Unitree's own RL controller.", de: 'Die Balance bleibt beim RL-Regler von Unitree.' },
  },
]

interface Item {
  spec: Spec
  el: HTMLElement
  path: SVGPathElement
  dot: SVGCircleElement
  ring: SVGCircleElement
  w: number
  h: number
  /** anchor in hero px */
  ax: number
  ay: number
  /** placed label box */
  x: number
  y: number
  vis: boolean
}

export interface Xray {
  /** alpha 0..1 (eased AI-view amount), on = target state */
  update(alpha: number, on: boolean, dt: number): void
  measure(): void
}

export function createXray(hero: HTMLElement, s: RobotScene, opts: { instant?: boolean } = {}): Xray | null {
  const svg = hero.querySelector<SVGSVGElement>('[data-xray-lines]')
  const box = hero.querySelector<HTMLElement>('[data-xray-labels]')
  if (!svg || !box) return null
  const NS = 'http://www.w3.org/2000/svg'
  const tele = hero.querySelector<HTMLElement>('.home-hud__tele')
  const tools = hero.querySelector<HTMLElement>('.home-hud__tools')
  const head = hero.querySelector<HTMLElement>('.home-xray__head')

  const items: Item[] = SPECS.map((spec) => {
    const el = document.createElement('div')
    el.className = `home-xlabel home-xlabel--${spec.side}` + (spec.core ? ' is-core' : '')
    const path = document.createElementNS(NS, 'path')
    path.setAttribute('pathLength', '1')
    path.setAttribute('class', 'home-xray__path')
    const ring = document.createElementNS(NS, 'circle')
    ring.setAttribute('r', '9')
    ring.setAttribute('class', 'home-xray__ring')
    const dot = document.createElementNS(NS, 'circle')
    dot.setAttribute('r', '3.5')
    dot.setAttribute('class', 'home-xray__dot')
    svg.append(path, ring, dot)
    box.append(el)
    return { spec, el, path, dot, ring, w: 0, h: 0, ax: 0, ay: 0, x: 0, y: 0, vis: false }
  })

  let phoneMode = false
  const render = () => {
    for (const it of items) {
      const tag = it.spec.tag ? `<em>${t(it.spec.tag)}</em>` : ''
      const title = phoneMode && it.spec.short ? it.spec.short : it.spec.title
      it.el.innerHTML = `<b>${t(title)}${tag}</b><span>${t(it.spec.text)}</span>`
    }
  }
  render()

  let W = 0, H = 0
  let labelW = 0 // phone label width (px), 0 = CSS width
  const measure = () => {
    W = hero.clientWidth
    H = hero.clientHeight
    if (W < 760 !== phoneMode) {
      phoneMode = W < 760
      render()
    }
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`)
    svg.setAttribute('width', String(W))
    svg.setAttribute('height', String(H))
    for (const it of items) {
      it.w = labelW || it.el.offsetWidth
      it.h = it.el.offsetHeight
    }
  }
  onLangChange(() => {
    render()
    measure()
  })
  new ResizeObserver(measure).observe(hero)
  document.fonts?.ready.then(measure)

  const v = new THREE.Vector3()
  let clock = 0 // seconds since switched on (staged reveal)
  let wasOn = false

  const update = (alpha: number, on: boolean, dt: number) => {
    if (on && !wasOn) clock = 0
    wasOn = on
    clock = on ? clock + dt : Math.max(0, clock - dt * 2.5)
    const visible = alpha > 0.02
    hero.classList.toggle('xray-live', visible)
    if (!visible) return
    if (!W) measure()

    const phone = W < 760
    const cam = s.camera
    cam.updateMatrixWorld()
    const heroBox = hero.getBoundingClientRect()
    const rect = s.canvas.getBoundingClientRect()
    const ox = rect.left - heroBox.left, oy = rect.top - heroBox.top
    const cw = rect.width, ch = rect.height

    // anchors in hero px
    let minX = Infinity, maxX = -Infinity
    for (const it of items) {
      it.vis = !phone || !!it.spec.core
      s.robot.link(it.spec.link).getWorldPosition(v)
      if (it.spec.off) v.add(new THREE.Vector3(...it.spec.off))
      v.project(cam)
      it.ax = ox + ((v.x + 1) / 2) * cw
      it.ay = oy + ((1 - v.y) / 2) * ch
      if (it.vis) {
        minX = Math.min(minX, it.ax)
        maxX = Math.max(maxX, it.ax)
      }
    }

    // phones: all labels in one column right of the robot, as wide as the free room allows (never over an anchor)
    if (phone) {
      const avail = Math.round(Math.max(118, Math.min(W * 0.46, W - Math.max(16, W * 0.04) - (maxX + 16))))
      if (Math.abs(avail - labelW) > 2) {
        labelW = avail
        for (const it of items) {
          it.el.style.width = `${avail}px`
          it.w = it.el.offsetWidth
          it.h = it.el.offsetHeight
        }
      }
    } else if (labelW) {
      labelW = 0
      for (const it of items) it.el.style.width = ''
      measure()
    }

    // column edges: left labels end left of the robot, right labels start right of it,
    // clamped to the hero and kept clear of the telemetry panel / tool row
    const gut = Math.max(16, Math.min(40, W * 0.03))
    const headerH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-h')) || 68
    let rightLimit = W - gut
    let topLimit = headerH + 16
    if (head && head.offsetParent) topLimit = Math.max(topLimit, head.offsetTop + head.offsetHeight + 18)
    const hudBox = (el: HTMLElement | null) => (el && el.offsetParent ? el.getBoundingClientRect() : null)
    const tb = tele && getComputedStyle(tele).visibility !== 'hidden' ? hudBox(tele) : null
    const bb = hudBox(tools)
    let bottomLimit = H - (phone ? 96 : 110)
    const gapL = phone ? 34 : Math.max(56, W * 0.05)
    const gapR = phone ? 34 : Math.max(56, W * 0.05)
    // phones: the robot turns to its left and leaves the free room on the right, so all labels go there
    const sideOf = (it: Item): 'l' | 'r' => (phone ? 'r' : it.spec.side)
    const place = (side: 'l' | 'r') => {
      const col = items.filter((it) => it.vis && sideOf(it) === side).sort((a, b) => a.ay - b.ay)
      for (const it of col) {
        if (phone) it.x = side === 'l' ? gut : W - gut - (labelW || it.w)
        else if (side === 'l') it.x = Math.max(gut, minX - gapL - it.w)
        else {
          it.x = maxX + gapR
          // the tool row (and the telemetry panel, if still shown) sits on the right: stay left of it where they overlap
          for (const b of [tb, bb]) {
            if (!b) continue
            const top = b.top - heroBox.top - 10, bot = b.bottom - heroBox.top + 10
            if (it.ay + it.h / 2 > top && it.ay - it.h / 2 < bot) it.x = Math.min(it.x, b.left - heroBox.left - 18 - it.w)
          }
          it.x = Math.min(it.x, rightLimit - it.w)
        }
        it.y = it.ay - it.h / 2
      }
      // vertical relaxation: keep order, min spacing, inside [topLimit, bottomLimit]
      const sp = phone ? 8 : 14
      for (let pass = 0; pass < 3; pass++) {
        for (let i = 0; i < col.length; i++) {
          const it = col[i]
          if (i === 0) it.y = Math.max(it.y, topLimit)
          else it.y = Math.max(it.y, col[i - 1].y + col[i - 1].h + sp)
        }
        for (let i = col.length - 1; i >= 0; i--) {
          const it = col[i]
          const lim = i === col.length - 1 ? bottomLimit - it.h : col[i + 1].y - sp - it.h
          it.y = Math.min(it.y, lim)
        }
      }
    }
    place('l')
    place('r')

    // staged reveal: one label after another, line draws from the robot outwards
    let k = 0
    const order = [3, 0, 4, 1, 5, 2] // LiDAR, head cam, hand, arms, legs, wrist cams
    for (const idx of order) {
      const it = items[idx]
      if (!it.vis) {
        it.el.style.opacity = '0'
        it.path.style.opacity = it.dot.style.opacity = it.ring.style.opacity = '0'
        continue
      }
      const r = opts.instant ? 1 : on ? THREE.MathUtils.clamp((clock - 0.25 - k * 0.14) / 0.45, 0, 1) : Math.min(1, alpha * 1.2)
      k++
      const e = 1 - Math.pow(1 - r, 3)
      const side = sideOf(it)
      it.el.classList.toggle('home-xlabel--l', side === 'l')
      it.el.classList.toggle('home-xlabel--r', side === 'r')
      const lx = side === 'l' ? it.x + it.w : it.x
      const ly = it.y + Math.min(it.h / 2, 13)
      const elbow = side === 'l' ? Math.min(lx + 26, it.ax - 8) : Math.max(lx - 26, it.ax + 8)
      it.path.setAttribute('d', `M${it.ax.toFixed(1)} ${it.ay.toFixed(1)}L${elbow.toFixed(1)} ${ly.toFixed(1)}L${lx.toFixed(1)} ${ly.toFixed(1)}`)
      it.path.style.strokeDashoffset = String(1 - e)
      it.path.style.opacity = String(alpha)
      it.dot.setAttribute('cx', it.ax.toFixed(1))
      it.dot.setAttribute('cy', it.ay.toFixed(1))
      it.ring.setAttribute('cx', it.ax.toFixed(1))
      it.ring.setAttribute('cy', it.ay.toFixed(1))
      it.dot.style.opacity = String(alpha * Math.min(1, r * 3))
      it.ring.style.opacity = String(alpha * Math.min(1, r * 3) * 0.6)
      const lr = THREE.MathUtils.clamp((r - 0.45) / 0.55, 0, 1)
      const dx = (side === 'l' ? 14 : -14) * (1 - lr)
      it.el.style.transform = `translate3d(${(it.x + dx).toFixed(1)}px, ${it.y.toFixed(1)}px, 0)`
      it.el.style.opacity = String(alpha * lr)
    }
  }

  return { update, measure }
}
