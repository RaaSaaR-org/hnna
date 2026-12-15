/** Header behaviour: scrolled state, hide-on-scroll-down, mobile burger, use-case dropdown, progress bar. */
import { initLangSwitch } from './i18n'

export function initHeader() {
  const header = document.querySelector<HTMLElement>('[data-site-header]')
  if (!header) return
  initLangSwitch(header)
  const burger = header.querySelector<HTMLButtonElement>('[data-nav-burger]')
  const dropdown = header.querySelector<HTMLButtonElement>('[data-nav-dropdown]')
  const group = dropdown?.closest<HTMLElement>('.site-nav__group')
  const progress = header.querySelector<HTMLElement>('[data-scroll-progress]')
  const nav = header.querySelector<HTMLElement>('[data-site-nav]')

  const closeAll = () => {
    header.classList.remove('nav-open')
    burger?.setAttribute('aria-expanded', 'false')
    group?.classList.remove('is-open')
    dropdown?.setAttribute('aria-expanded', 'false')
  }
  burger?.addEventListener('click', () => {
    const open = !header.classList.contains('nav-open')
    header.classList.toggle('nav-open', open)
    burger.setAttribute('aria-expanded', String(open))
    // The burger sits after <nav> in the DOM: move focus into the panel so Tab walks the menu, not the page.
    if (open) nav?.querySelector<HTMLElement>('.site-nav__link')?.focus()
  })
  let hoverOpenedAt = -1e9
  dropdown?.addEventListener('click', (e) => {
    e.stopPropagation()
    // A hover opens the menu just before the click lands; that click must not close it again.
    const open = performance.now() - hoverOpenedAt < 600 || !group!.classList.contains('is-open')
    group!.classList.toggle('is-open', open)
    dropdown.setAttribute('aria-expanded', String(open))
  })
  if (group && matchMedia('(hover: hover)').matches) {
    let timer = 0
    group.addEventListener('mouseenter', () => {
      clearTimeout(timer)
      if (!group.classList.contains('is-open')) hoverOpenedAt = performance.now()
      group.classList.add('is-open')
      dropdown!.setAttribute('aria-expanded', 'true')
    })
    group.addEventListener('mouseleave', () => {
      timer = window.setTimeout(() => {
        group.classList.remove('is-open')
        dropdown!.setAttribute('aria-expanded', 'false')
      }, 180)
    })
  }
  document.addEventListener('click', (e) => {
    if (!header.contains(e.target as Node)) closeAll()
  })
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return
    // Don't strand focus inside a panel that is about to be hidden: return it to the control that opened it.
    const active = document.activeElement
    const navOpen = header.classList.contains('nav-open')
    const back = navOpen && nav?.contains(active) ? burger : group?.classList.contains('is-open') && group.contains(active) ? dropdown : null
    closeAll()
    back?.focus()
  })
  header.querySelectorAll('a').forEach((a) => a.addEventListener('click', closeAll))

  // Keyboard focus in the header must never sit in a header that is slid off screen.
  header.addEventListener('focusin', () => header.classList.remove('is-hidden'))

  // Home: highlight the nav entry of the section in view (Project, Use cases, Results, …). Every home section
  // belongs to one nav group (its own id when it has a nav entry, else data-nav-group or the map below), so the
  // highlight does not switch off between neighbouring sections. Sections before the first group (hero, update)
  // show none.
  const GROUP: Record<string, string> = { challenge: 'project', approach: 'project', 'new-data': 'use-cases', timeline: 'results', films: 'future', contact: 'partners' }
  const spy: [HTMLElement, HTMLElement][] = []
  if (document.body.dataset.page === 'home') {
    const navFor = new Map<string, HTMLElement>()
    header.querySelectorAll<HTMLAnchorElement>('a.site-nav__link[href*="#"]').forEach((a) => {
      if (a.hash.length > 1) navFor.set(a.hash.slice(1), a)
    })
    if (dropdown) navFor.set('use-cases', dropdown)
    document.querySelectorAll<HTMLElement>('main > section[id], main > .pin-spacer > section[id]').forEach((s) => {
      const el = navFor.get(s.dataset.navGroup || (navFor.has(s.id) ? s.id : GROUP[s.id] || ''))
      if (el) spy.push([s, el])
    })
  }
  let spied: HTMLElement | null = null
  const spyUpdate = () => {
    const line = innerHeight * 0.4
    let next: HTMLElement | null = null
    for (const [s, el] of spy) {
      const r = s.getBoundingClientRect()
      if (r.top <= line && r.bottom > line) next = el
    }
    if (next === spied) return
    spied?.classList.remove('is-active')
    next?.classList.add('is-active')
    spied = next
  }

  // Presenter mode hides the header below the top of the page. A mouse moved to the top edge brings it back (to reach
  // the language switch or the nav mid-talk); it stays while the pointer is on the header or its open menu.
  let peek = false
  const presenting = () => document.documentElement.classList.contains('is-presenting')
  addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse' || !presenting()) return
      // (the open dropdown is inside the header, so :hover also covers the pointer resting in the menu)
      const want = e.clientY < 56 || header.matches(':hover')
      if (want !== peek) {
        peek = want
        onScroll()
      }
    },
    { passive: true },
  )
  document.documentElement.addEventListener('mouseleave', () => {
    if (!peek) return
    peek = false
    onScroll()
  })

  let lastY = scrollY
  const onScroll = () => {
    if (spy.length) spyUpdate()
    const y = scrollY
    header.classList.toggle('is-scrolled', y > 24)
    const goingDown = y > lastY + 4
    const goingUp = y < lastY - 4
    // (keyboard focus only: a mouse click on e.g. the language switch must not pin the header open)
    const kbFocus = header.contains(document.activeElement) && !!document.activeElement?.matches(':focus-visible')
    if (!header.classList.contains('nav-open') && !kbFocus) {
      // presenter mode (present.ts): the header only shows at the very top, whichever way the page moves
      if (presenting()) header.classList.toggle('is-hidden', y > 80 && !peek)
      else if (goingDown && y > 400) header.classList.add('is-hidden')
      else if (goingUp || y < 400) header.classList.remove('is-hidden')
    }
    lastY = y
    if (progress) {
      const max = document.documentElement.scrollHeight - innerHeight
      progress.style.transform = `scaleX(${max > 0 ? Math.min(1, y / max) : 0})`
    }
  }
  addEventListener('scroll', onScroll, { passive: true })
  document.addEventListener('hnna:presentchange', onScroll)
  onScroll()
}
