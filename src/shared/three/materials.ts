import * as THREE from 'three'

/**
 * Robot looks share these uniforms, so one write updates every mesh.
 *  uCut   world-space Y of the "scan plane": below = real (silver), above = digital twin (hologram).
 *         +100 -> all silver, -100 -> all hologram. Use G1.setScan(0..1) instead of writing it directly.
 *  uTime  seconds (hologram scanlines / sweep), advanced by the scene loop.
 */
export function createLookUniforms() {
  return {
    uTime: { value: 0 },
    uCut: { value: 100 },
    /** +1: silver below / hologram above the cut. -1: flipped. */
    uDir: { value: 1 },
    uBand: { value: 0.035 },
    uHolo: { value: new THREE.Color('#ff6700') },
    uHoloHi: { value: new THREE.Color('#ffba78') },
    uHoloAlpha: { value: 0.82 },
  }
}
export type LookUniforms = ReturnType<typeof createLookUniforms>

/**
 * The scan seam is a hard, solid orange line (about 3 px on screen, at least 5 mm), not a soft emissive band: no
 * additive falloff, and its HDR luminance (~0.9) stays far below the bloom threshold (BLOOM_THRESHOLD_FLOOR 1.9),
 * so it never blooms into a coloured halo (no-glow rule, December 2026). The 1 px smoothstep is anti-aliasing only.
 * GLSL helper shared by the shell and hologram shaders: 1 on the line, 0 off it.
 */
const SEAM_GLSL = /* glsl */ `
  float hnSeamLine(float y, float cut) {
    float px = max(fwidth(y), 1e-5);
    float w = max(px * 1.5, 0.0025);
    return 1.0 - smoothstep(w - px, w, abs(y - cut));
  }`
/** seam colour = hologram colour × this (linear HDR; × 0.31 luminance per unit for #ff6700) */
const SEAM_GAIN = '2.9'

/** PBR shell (silver or dark) that is discarded above the scan plane, with a solid seam line at the cut. */
export function createShellMaterial(u: LookUniforms, kind: 'silver' | 'dark' | 'accent' = 'silver') {
  const params: THREE.MeshPhysicalMaterialParameters =
    kind === 'silver'
      ? { color: '#b9bec5', metalness: 0.7, roughness: 0.34, clearcoat: 0.35, clearcoatRoughness: 0.3 }
      : kind === 'dark'
        ? { color: '#17191c', metalness: 0.35, roughness: 0.5, clearcoat: 0.2 }
        : { color: '#2a3138', metalness: 0.5, roughness: 0.42, clearcoat: 0.3 }
  const m = new THREE.MeshPhysicalMaterial(params)
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uCut: u.uCut, uDir: u.uDir, uBand: u.uBand, uHolo: u.uHolo })
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldHN;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWorldHN = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldHN;\nuniform float uCut;\nuniform float uDir;\nuniform float uBand;\nuniform vec3 uHolo;' + SEAM_GLSL)
      .replace('void main() {', 'void main() {\n  if ((vWorldHN.y - uCut) * uDir > 0.0) discard;')
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, uHolo * ${SEAM_GAIN}, hnSeamLine(vWorldHN.y, uCut));`,
      )
  }
  m.customProgramCacheKey = () => 'hnna-shell-seamline-' + kind
  return m
}

const holoVertex = /* glsl */ `
  varying vec3 vNormalV; varying vec3 vView; varying vec3 vWorld;
  void main() {
    vec4 p = modelViewMatrix * vec4(position, 1.0);
    vNormalV = normalize(normalMatrix * normal); vView = -p.xyz;
    vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
    gl_Position = projectionMatrix * p;
  }`

/** Orange hologram (rim light, scanlines, sweep) — the PnP demo shader, discarded below the scan plane. */
export function createHologramMaterial(u: LookUniforms) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: u,
    vertexShader: holoVertex,
    fragmentShader: /* glsl */ `
      varying vec3 vNormalV; varying vec3 vView; varying vec3 vWorld;
      uniform float uTime; uniform float uCut; uniform float uDir; uniform float uBand; uniform vec3 uHolo; uniform vec3 uHoloHi; uniform float uHoloAlpha;
      ${SEAM_GLSL}
      void main() {
        if ((vWorld.y - uCut) * uDir < 0.0) discard;
        vec3 n = normalize(vNormalV);
        float rim = pow(1.0 - abs(dot(n, normalize(vView))), 2.0);
        float light = max(dot(n, normalize(vec3(0.5, 1.0, 1.0))), 0.0);
        float scan = 0.5 + 0.5 * sin(vWorld.y * 390.0);
        float sweep = pow(0.5 + 0.5 * sin(vWorld.y * 8.0 - uTime * 0.8), 24.0);
        // solid seam line (no additive band): the same colour as on the silver side, so the line reads as one
        float seam = hnSeamLine(vWorld.y, uCut);
        vec3 c = mix(uHolo * (0.28 + light * 0.4 + rim * 0.75 + sweep * 0.16), uHolo * ${SEAM_GAIN}, seam);
        gl_FragColor = vec4(c, mix(uHoloAlpha + rim * 0.18 - scan * 0.08, 1.0, seam));
      }`,
  })
}

/** Edge lines that belong to the hologram side (also discarded below the cut). */
export function createEdgeMaterial(u: LookUniforms, color = '#ff9b50', opacity = 0.16) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uCut: u.uCut, uDir: u.uDir, uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity } },
    vertexShader: `varying float vY; void main(){ vY = (modelMatrix * vec4(position,1.0)).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying float vY; uniform float uCut; uniform float uDir; uniform vec3 uColor; uniform float uOpacity; void main(){ if ((vY - uCut) * uDir < 0.0) discard; gl_FragColor = vec4(uColor, uOpacity); }`,
  })
}

/** Simple emissive glow material for props/markers (blooms nicely). */
export function glowMaterial(color = '#ff6700', intensity = 2) {
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), toneMapped: false })
}
