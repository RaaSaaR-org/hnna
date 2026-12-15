/**
 * The hall download, started by the page entry before three.js has loaded (no three.js imports here), and only on
 * devices with WebGL2: devices that fall back to the poster never fetch the 4 MB model.
 */
import { asset } from '../../shared'

export const HALL_URL = 'media/virtual-tour/hall-10.glb'

export interface HallDownload {
  bytes: Promise<ArrayBuffer>
  progress: number
  onProgress?: (p: number) => void
}

/** Download with progress. */
export function fetchBytes(url: string, onProgress?: (p: number) => void): Promise<ArrayBuffer> {
  return fetch(asset(url)).then(async (r) => {
    if (!r.ok || !r.body) throw Error(`${url}: ${r.status}`)
    const total = Number(r.headers.get('content-length')) || 0
    const reader = r.body.getReader()
    const chunks: Uint8Array[] = []
    let got = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      got += value.length
      if (total) onProgress?.(got / total)
    }
    const out = new Uint8Array(got)
    let o = 0
    for (const c of chunks) {
      out.set(c, o)
      o += c.length
    }
    onProgress?.(1)
    return out.buffer
  })
}

export function hasWebGL2() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2')
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    return !!gl
  } catch {
    return false
  }
}

export function startHallDownload(enabled: boolean): HallDownload {
  const d: HallDownload = { bytes: Promise.resolve(new ArrayBuffer(0)), progress: 0 }
  d.bytes = enabled
    ? fetchBytes(HALL_URL, (p) => {
        d.progress = p
        d.onProgress?.(p)
      })
    : Promise.reject(Error('WebGL2 unavailable'))
  d.bytes.catch(() => {})
  return d
}
