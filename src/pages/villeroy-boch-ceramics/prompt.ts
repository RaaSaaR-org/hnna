/**
 * Step 02 ("Plan"): the instruction types itself in once the step is active. A hidden copy of the whole line sits in
 * the same grid cell and reserves the final height from the start, so the card never grows while it is on screen
 * (it was the page's largest layout shift on phones, CLS ≈ 0.09 in German). Independent of the 3D stage, so the line
 * also appears when WebGL falls back to the poster.
 */
import { getLang, onLangChange, prefersReducedMotion, ScrollTrigger } from '../../shared'

export function initPrompt(el: HTMLElement, step: HTMLElement) {
  const text = () => (getLang() === 'de' && el.dataset.typewriterDe) || el.dataset.typewriter || ''
  const caret = el.querySelector('.uc2-prompt__caret')
  const ghost = document.createElement('span')
  ghost.className = 'uc2-prompt__ghost'
  ghost.setAttribute('aria-hidden', 'true')
  const line = document.createElement('span')
  line.className = 'uc2-prompt__line'
  const typed = document.createElement('span')
  line.append(typed)
  if (caret) line.append(caret)
  el.replaceChildren(ghost, line)

  let n = 0
  let started = false
  let id = 0
  const render = () => {
    const t = text()
    ghost.textContent = t
    typed.textContent = started ? t.slice(0, n) : ''
  }
  const finish = () => {
    clearInterval(id)
    n = text().length
    render()
  }
  const start = () => {
    if (started) return
    started = true
    if (prefersReducedMotion()) return finish()
    id = window.setInterval(() => {
      n++
      render()
      if (n >= text().length) clearInterval(id)
    }, 34)
  }
  render()
  onLangChange(() => (started ? finish() : render()))
  if (prefersReducedMotion()) start()
  else ScrollTrigger.create({ trigger: step, start: 'top 62%', end: 'bottom 62%', onToggle: (self) => self.isActive && start() })
}
