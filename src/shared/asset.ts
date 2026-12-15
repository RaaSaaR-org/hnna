/**
 * Resolve files in /public from any page depth (index.html or use-cases/<slug>/index.html),
 * in dev and in the relative-base build. Reads <meta name="site-root"> injected by the head partial.
 *   asset('models/g1-dex3.glb') -> 'http://host/…/models/g1-dex3.glb'
 */
let rootUrl: URL | null = null
export function siteRoot(): URL {
  if (!rootUrl) {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="site-root"]')
    rootUrl = new URL(meta?.content || './', location.href)
  }
  return rootUrl
}
export function asset(path: string): string {
  return new URL(path.replace(/^\//, ''), siteRoot()).href
}
export const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches
export const isMobile = () => matchMedia('(max-width: 760px), (pointer: coarse)').matches
