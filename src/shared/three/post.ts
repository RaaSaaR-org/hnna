import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'

/** Lens finish (from humanoid-apple/post.js): subtle chromatic fringe, vignette, film grain, fade. */
const FinishShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uFade: { value: 1 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uAberration: { value: 0.002 },
    uGrain: { value: 0.016 },
    uVignette: { value: 0.55 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime; uniform float uFade; uniform vec2 uRes;
    uniform float uAberration; uniform float uGrain; uniform float uVignette; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5; c.x *= uRes.x / uRes.y; float d = length(c);
      vec2 off = (vUv - 0.5) * uAberration * d;
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, base.g, texture2D(tDiffuse, vUv - off).b);
      col *= 1.0 - uVignette * smoothstep(0.35, 1.05, d);
      float n = hash(floor(vUv * uRes) + fract(uTime * 7.13) * 91.7) - 0.5;
      col += n * uGrain * (0.25 + sqrt(max(col, 0.0)));
      gl_FragColor = vec4(max(col, 0.0) * uFade, base.a);
    }`,
}

/** Lowest bloom threshold any page may use (linear HDR luminance). */
export const BLOOM_THRESHOLD_FLOOR = 1.9

export interface PostOptions {
  bloom?: { strength?: number; radius?: number; threshold?: number } | false
  grain?: number
  aberration?: number
  vignette?: number
  /** keep bloom on phones/coarse pointers. default false: scene.ts switches bloom off on mobile */
  bloomOnMobile?: boolean
}

export function createPost(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, opts: PostOptions = {}) {
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 })
  const composer = new EffectComposer(renderer, rt)
  composer.addPass(new RenderPass(scene, camera))
  const b = opts.bloom === false ? null : { strength: 0.38, radius: 0.4, threshold: 1.15, ...(opts.bloom || {}) }
  // Pages were tuned in a software renderer, where adaptive quality switches bloom off. On real GPUs the
  // silver shell's specular highlights (HDR > 1.2) bloomed into white halos, so keep the threshold above
  // them: only emissive accents (hologram seams, glowing props) bloom.
  if (b) b.threshold = Math.max(b.threshold, BLOOM_THRESHOLD_FLOOR)
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), b?.strength ?? 0, b?.radius ?? 0, b?.threshold ?? 1)
  // No-glow rule (December 2026): bloom only ever drew halos here (the scan seam, blue rim-light glints on the glossy
  // head, white flares on the silver speculars), so it stays off on every page. The bloom options are still accepted
  // (API compatibility) but have no effect. Phones and slow GPUs (adaptive quality) always rendered without bloom,
  // so every page is already tuned for this look. The pass stays in the chain disabled (it never swaps buffers, so
  // the MSAA parity below is unaffected).
  bloom.enabled = false
  composer.addPass(bloom)
  const finish = new ShaderPass(FinishShader)
  finish.uniforms.uGrain.value = opts.grain ?? 0.016
  finish.uniforms.uAberration.value = opts.aberration ?? 0.002
  finish.uniforms.uVignette.value = opts.vignette ?? 0.55
  composer.addPass(finish)
  composer.addPass(new OutputPass())
  // Only the RenderPass needs MSAA. EffectComposer clones rt for its ping-pong buffer, which would make that a
  // second 4x-multisampled HalfFloat target (~127 MB at 2520x1575), so the clone gets no samples.
  // This is safe only because the RenderPass always draws into rt. It renders into composer.readBuffer, which
  // starts as renderTarget2, so render() swaps once before the first frame; after that the chain swaps exactly
  // twice per frame (finish ShaderPass and OutputPass have needsSwap = true; RenderPass and UnrealBloomPass do
  // not), so readBuffer is rt again at the start of every frame and the check in render() is a no-op. If a
  // swapping pass is added or removed, that parity flips; the check then re-aligns readBuffer instead of letting
  // the RenderPass silently lose MSAA on alternate frames.
  composer.renderTarget2.samples = 0

  function setSize(w: number, h: number, pixelRatio: number) {
    composer.setPixelRatio(pixelRatio)
    composer.setSize(w, h)
    finish.uniforms.uRes.value.set(w * pixelRatio, h * pixelRatio)
  }
  function render(time: number) {
    finish.uniforms.uTime.value = time
    if (composer.readBuffer !== rt) composer.swapBuffers() // RenderPass must land in the MSAA target (see above)
    composer.render()
  }
  function dispose() {
    composer.dispose()
    rt.dispose()
  }
  return { composer, bloom, finish, setSize, render, dispose }
}
export type Post = ReturnType<typeof createPost>
