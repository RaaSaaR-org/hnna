/**
 * Real 360° panoramas as photo spheres, placed with their registered pose (R_W_cam, t_W).
 * The sphere is drawn after the opaque hall with depth test off, so with the camera exactly at the capture point it
 * lines up with the reconstruction pixel for pixel; the robot and the station props are drawn after it (with depth
 * test against the hall), so they sit inside the photo with the reconstruction's occlusion.
 * uv mapping and seam-safe gradients follow EmAI's web twin (projective.js, PANO_UV_GLSL).
 */
import { THREE } from '../../shared/three'
import { asset } from '../../shared'
import type { Pano } from './data'

const PANO_UV_GLSL = /* glsl */ `
const float PI_ = 3.141592653589793;
vec2 panoUv(mat3 R_cam_gl, vec3 dirGl) {
  vec3 dc = R_cam_gl * dirGl;
  float yaw = atan(dc.x, dc.z);
  float pitch = asin(clamp(-dc.y, -1.0, 1.0));
  return vec2(0.5 + yaw / (2.0 * PI_), 0.5 + pitch / PI_);
}
vec4 panoGrad(vec2 uv) {
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  float u2 = fract(uv.x + 0.5);
  float dx2 = dFdx(u2), dy2 = dFdy(u2);
  if (abs(dx2) + abs(dy2) < abs(dx.x) + abs(dy.x)) { dx.x = dx2; dy.x = dy2; }
  return vec4(dx, dy);
}
float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x), mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x), mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
`

/** GL rotation (cam -> GL) from the W pose, and its transpose (GL -> cam) as a three.js Matrix3. */
export function panoRotation(p: Pano) {
  // R_GL_cam = M_GL_W · R_W_cam, M_GL_W = [[1,0,0],[0,0,1],[0,-1,0]]
  const R = p.R
  const rows = [R[0], R[2], [-R[1][0], -R[1][1], -R[1][2]]]
  const camToGl = new THREE.Matrix3().set(...(rows.flat() as [number, number, number, number, number, number, number, number, number]))
  const glToCam = camToGl.clone().transpose()
  return { camToGl, glToCam }
}

/** GL direction for 3DVista yaw / pitch (degrees) of a panorama. */
export function panoDirection(p: Pano, yawDeg: number, pitchDeg: number) {
  const y = THREE.MathUtils.degToRad(yawDeg)
  const q = THREE.MathUtils.degToRad(pitchDeg)
  const dCam = new THREE.Vector3(Math.cos(q) * Math.sin(y), -Math.sin(q), Math.cos(q) * Math.cos(y))
  return dCam.applyMatrix3(panoRotation(p).camToGl).normalize()
}

export function panoCentre(p: Pano) {
  return new THREE.Vector3(p.t[0], p.t[2], -p.t[1])
}

export interface PanoSphere {
  mesh: THREE.Mesh
  uniforms: { opacity: { value: number }; dissolve: { value: number }; wipe: { value: number }; tex: { value: THREE.Texture | null } }
  setOpacity(o: number): void
  ready: boolean
  load(): Promise<void>
  dispose(): void
}

export function createPanoSphere(renderer: THREE.WebGLRenderer, p: Pano, radius = 40): PanoSphere {
  const { glToCam } = panoRotation(p)
  const centre = panoCentre(p)
  const uniforms = {
    tex: { value: null as THREE.Texture | null },
    rot: { value: glToCam },
    center: { value: centre },
    opacity: { value: 0 },
    dissolve: { value: 0 },
    /** hard-edge wipe (drawing-buffer px from the left): the photo shows left of it, the reconstruction right of it */
    wipe: { value: 1e6 },
    /** the pano's exposure gain against the baked hall texture (manifest panos[].gain), applied while blending */
    gain: { value: new THREE.Vector3(...(p.gain ?? [1, 1, 1])) },
  }
  const mat = new THREE.ShaderMaterial({
    name: 'PanoSphere',
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vWp;
      void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vWp = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tex; uniform mat3 rot; uniform vec3 center; uniform float opacity; uniform float dissolve; uniform float wipe; uniform vec3 gain;
      varying vec3 vWp;
      ${PANO_UV_GLSL}
      void main() {
        vec3 dir = normalize(vWp - center);
        vec2 uv = panoUv(rot, dir);
        vec4 g = panoGrad(uv);
        vec3 c = textureGrad(tex, uv, g.xy, g.zw).rgb * mix(gain, vec3(1.0), opacity * opacity);
        // hard stop, no blend band: a solid edge between photo and reconstruction
        float a = opacity * step(gl_FragCoord.x, wipe);
        if (dissolve > 0.0) {
          // photo -> reconstruction: noisy front that eats the photo from the floor up, with a thin solid orange
          // contour of constant screen width (fwidth), so large noise cells never turn into thick bands
          float n = vnoise(dir * 4.0) * 0.62 + vnoise(dir * 11.0) * 0.38;
          n = n * 0.75 + (dir.y * 0.5 + 0.5) * 0.25;
          float e = dissolve * 1.25 - 0.12;
          float d = n - e;
          float w = max(fwidth(d), 1e-4);
          a *= step(0.0, d);
          float edge = (1.0 - smoothstep(w * 0.8, w * 1.8, abs(d))) * step(0.001, dissolve) * (1.0 - step(0.999, dissolve));
          // brand orange #ff6700 in linear RGB (colorspace_fragment encodes to sRGB on output)
          c = mix(c, vec3(1.0, 0.1356, 0.0), edge);
          a = max(a, edge * opacity);
        }
        gl_FragColor = vec4(c, a);
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    toneMapped: false,
  })
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 96, 48), mat)
  mesh.position.copy(centre)
  mesh.renderOrder = 1000
  mesh.frustumCulled = false
  mesh.visible = false
  mesh.name = 'pano-' + p.id
  let loading: Promise<void> | null = null
  const api: PanoSphere = {
    mesh,
    uniforms,
    ready: false,
    setOpacity(o) {
      uniforms.opacity.value = o
      mesh.visible = o > 0.002 && api.ready
    },
    load() {
      loading ??= new THREE.TextureLoader()
        .loadAsync(asset(p.url))
        .then((tex) => {
          tex.colorSpace = THREE.SRGBColorSpace
          tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
          tex.wrapS = THREE.RepeatWrapping
          tex.generateMipmaps = true
          tex.minFilter = THREE.LinearMipmapLinearFilter
          uniforms.tex.value = tex
          renderer.initTexture(tex)
          api.ready = true
          mesh.visible = uniforms.opacity.value > 0.002
        })
      return loading
    },
    dispose() {
      uniforms.tex.value?.dispose()
      mesh.geometry.dispose()
      mat.dispose()
    },
  }
  return api
}
