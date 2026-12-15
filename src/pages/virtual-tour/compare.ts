/**
 * Photo vs reconstruction stills (#compare): a hard-edge before / after. The invisible range input over the image
 * is the control (drag anywhere, arrow keys when focused); the first time the figure comes into view the line
 * sweeps across once and settles right of the robot. Static under reduced motion.
 */
import { prefersReducedMotion } from '../../shared'

export function initCompare(root: ParentNode = document) {
  const fig = root.querySelector<HTMLElement>('[data-ba]')
  if (!fig) return
  const frame = fig.querySelector<HTMLElement>('.vt-ba__frame')!
  const range = fig.querySelector<HTMLInputElement>('[data-ba-range]')!
  // a tag fades while its own half is too narrow to hold it (never drawn over the other half). Sizes are cached by
  // a ResizeObserver (frame resize, tag width after a language switch), so the sweep never reads layout per frame.
  const tagL = frame.querySelector<HTMLElement>('.vt-ba__tag--l')
  const tagR = frame.querySelector<HTMLElement>('.vt-ba__tag--r')
  let fw = 0
  let lEnd = 0
  let rStart = 0
  let cur = 50
  const set = (v: number) => {
    v = Math.min(100, Math.max(0, v))
    cur = v
    frame.style.setProperty('--p', v + '%')
    const px = (v / 100) * fw
    frame.classList.toggle('is-l-narrow', fw > 0 && px < lEnd)
    frame.classList.toggle('is-r-narrow', fw > 0 && px > rStart)
    range.value = String(Math.round(v))
  }
  if (tagL && tagR) {
    const ro = new ResizeObserver(() => {
      fw = frame.clientWidth
      lEnd = tagL.offsetLeft + tagL.offsetWidth + 8
      rStart = tagR.offsetLeft - 8
      set(cur)
    })
    ;[frame, tagL, tagR].forEach((el) => ro.observe(el))
  }
  // resting position right of the robot (it stands at about 45-55 % of the image), so the photo holds the whole G1
  // and the knob is never on it; phone-width frames rest a little further left, so the 3D half still holds its tag
  const rest = () => (frame.clientWidth > 0 && frame.clientWidth < 480 ? 61 : 64)
  let raf = 0
  const stop = () => {
    cancelAnimationFrame(raf)
    raf = 0
  }
  range.addEventListener('input', () => {
    stop()
    set(Number(range.value))
  })
  range.addEventListener('pointerdown', stop)
  set(rest())
  if (prefersReducedMotion()) return
  // one sweep: rest -> 96 -> 4 -> rest (s-curve per leg), 3.2 s, when the figure is well inside the viewport. The
  // real photo comes first (the line moves right), then the reconstruction.
  const ease = (k: number) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2)
  const play = () => {
    const r = rest()
    const legs: [number, number, number][] = [
      [r, 96, 0.6],
      [96, 4, 1.6],
      [4, r, 1.0],
    ]
    let leg = 0
    let t0 = performance.now()
    const step = (now: number) => {
      const [a, b, d] = legs[leg]
      const k = Math.min(1, (now - t0) / (d * 1000))
      set(a + (b - a) * ease(k))
      if (k >= 1) {
        leg++
        t0 = now
        if (leg >= legs.length) return stop()
      }
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
  }
  const io = new IntersectionObserver(
    ([e]) => {
      if (!e.isIntersecting) return
      io.disconnect()
      // presenter mode scrolls in 1.1 s: start once the stop has nearly landed
      setTimeout(play, 600)
    },
    { threshold: 0.6 },
  )
  io.observe(frame)
}
