import { t } from '../i18n'

/**
 * Loading overlay with a progress ring inside a .stage3d container.
 *   const l = mountLoader(container); l.set(0.4); l.done(); l.error('…')
 * createRobotScene() mounts one automatically unless opts.loader === false.
 */
export function mountLoader(container: HTMLElement, label = t({ en: 'Booting G1 + Dex3', de: 'G1 + Dex3 startet' })) {
  const el = document.createElement('div')
  el.className = 'loader'
  el.setAttribute('role', 'status')
  el.innerHTML = `
    <svg class="loader__ring" viewBox="0 0 64 64" aria-hidden="true"><circle class="track" cx="32" cy="32" r="28"/><circle class="bar" cx="32" cy="32" r="28"/></svg>
    <div class="loader__label"><span data-l>${label}</span> · <span class="loader__pct" data-p>0%</span></div>`
  container.append(el)
  const bar = el.querySelector<SVGCircleElement>('.bar')!
  const pct = el.querySelector<HTMLElement>('[data-p]')!
  return {
    el,
    set(p: number) {
      const k = Math.max(0, Math.min(1, p))
      bar.style.strokeDashoffset = String(176 * (1 - k))
      pct.textContent = Math.round(k * 100) + '%'
    },
    done() {
      this.set(1)
      el.classList.add('is-done')
      setTimeout(() => el.remove(), 900)
    },
    error(msg: string) {
      el.querySelector<HTMLElement>('[data-l]')!.textContent = msg
      pct.textContent = ''
    },
  }
}
export type Loader = ReturnType<typeof mountLoader>
