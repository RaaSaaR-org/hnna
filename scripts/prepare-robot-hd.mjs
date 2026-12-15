// Robot GLBs for the 3D scenes (same URDF, same node names in both files; the rig drives URDF links by name).
//
//   node scripts/prepare-robot-hd.mjs [handBudget=2400] [bodyBudget=6000]
//       Rebuild public/models/g1-dex3-hd.glb from the URDF + STL sources (176k tris), then pack it (below).
//       Reuses the pure-Node converter libs from experiments/apple-pnp-vr-tutorial/scripts/lib.
//   node scripts/prepare-robot-hd.mjs --pack <raw.glb> [out.glb]
//       Only pack an existing raw (float, unpacked) GLB, e.g. the standard 91k-tri g1-dex3.glb from the
//       Physical AI Room build. out defaults to overwriting the input. A packed file is refused.
//
// Packing bakes the final shading data offline (the runtime used to do this on every scene mount, ~0.5 s):
//   mergeVertices(1e-5) -> toCreasedNormals(50°) -> mergeVertices again (re-index the creased soup, ~2x fewer
//   vertices, triangle order unchanged), then EXT_meshopt_compression:
//   positions stay FLOAT (exponential filter, 14-bit mantissa, exponent shared per component, max error 62 µm), so
//   no dequantization transform is added and every node keeps its name and TRS; normals are octahedral int8
//   (KHR_mesh_quantization); indices use the meshopt triangle codec (hands: index sequence). Nodes, meshes, materials and asset are
//   copied unchanged. robot.ts registers the MeshoptDecoder and uses the normals as they are.
//   Exception: the Dex3 hand links keep their corner order and 15 µm positions and are flagged
//   extras.expandCorners; robot.ts expands them to the non-indexed creased soup the runtime used to produce,
//   vertex for vertex, because grip fitting and measure-grips.mjs sample them by index stride.
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import * as THREE from 'three'
import { mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import { MeshoptEncoder } from 'meshoptimizer' // ships with @types/three (devDependency)

const CREASE_DEG = 50
const POS_BITS = 14 // exponential filter, exponent shared per component: max error 62 µm (HD), like 14-bit quantization
const NORMAL_BITS = 8 // octahedral, mean error 0.3°
const HAND_LINKS = /_hand_/ // keep triangle order, expanded to the creased soup at load (see packGLB)
const HAND_POS_BITS = 16 // max 15 µm on the hand links

async function generateHD(handBudget, bodyBudget) {
  const LIB = '/Users/sebastian/develop/emai/experiments/apple-pnp-vr-tutorial/scripts/lib/'
  const { parseURDF, makeTransform, mat3ToQuat, bakeInto } = await import(LIB + 'urdf.mjs')
  const { readBinarySTL } = await import(LIB + 'stl.mjs')
  const { decimateToBudget } = await import(LIB + 'decimate.mjs')
  const { writeGLB, validateGLB } = await import(LIB + 'glb.mjs')
  const source = '/Users/sebastian/develop/emai/robot-management-system/app/public/assets/robots/g1'
  const urdf = parseURDF(path.join(source, 'g1_edu.urdf'))
  const links = [...urdf.links.keys()]
  const meshes = []
  const nodes = links.map((name) => {
    const j = urdf.joints.find((j) => j.child === name)
    return { name, parent: j ? links.indexOf(j.parent) : null, translation: j?.xyz || [0, 0, 0], rotation: j ? mat3ToQuat(makeTransform(j.xyz, j.rpy).r) : [0, 0, 0, 1], mesh: null }
  })
  for (const [name, link] of urdf.links) {
    for (const visual of link.visuals) {
      const raw = readBinarySTL(path.join(source, visual.mesh))
      bakeInto(raw.positions, makeTransform(visual.origin.xyz, visual.origin.rpy))
      const mesh = decimateToBudget(raw.positions, name.includes('hand') ? handBudget : bodyBudget)
      nodes.push({ name: `${name}_visual`, parent: links.indexOf(name), mesh: meshes.length })
      meshes.push({ name, ...mesh })
    }
  }
  const glb = writeGLB({ nodes, meshes, generator: 'EmAI HNNA demonstrator / G1 EDU HD', extras: { source: 'Unitree G1 EDU via robot-management-system', frame: 'urdf-z-up' } })
  validateGLB(glb)
  console.log(`raw HD: ${meshes.length} meshes, ${meshes.reduce((n, m) => n + m.indices.length / 3, 0)} triangles, ${(glb.length / 1e6).toFixed(2)} MB`)
  return Buffer.from(glb)
}

// ───────────── GLB I/O ─────────────
function readGLB(buf) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw Error('not a GLB')
  const jsonLen = buf.readUInt32LE(12)
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'))
  const binStart = 20 + jsonLen
  const bin = binStart < buf.length ? buf.subarray(binStart + 8, binStart + 8 + buf.readUInt32LE(binStart)) : Buffer.alloc(0)
  return { json, bin }
}
function writeGLBFile(json, bin) {
  const pad = (b, fill) => (b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4), fill)]) : b)
  const j = pad(Buffer.from(JSON.stringify(json), 'utf8'), 0x20)
  const b = pad(bin, 0)
  const out = Buffer.alloc(12 + 8 + j.length + 8 + b.length)
  out.writeUInt32LE(0x46546c67, 0)
  out.writeUInt32LE(2, 4)
  out.writeUInt32LE(out.length, 8)
  out.writeUInt32LE(j.length, 12)
  out.writeUInt32LE(0x4e4f534a, 16)
  j.copy(out, 20)
  out.writeUInt32LE(b.length, 20 + j.length)
  out.writeUInt32LE(0x004e4942, 24 + j.length)
  b.copy(out, 28 + j.length)
  return out
}
const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }
const ARRAYS = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }
function readAccessor(json, bin, index) {
  const a = json.accessors[index]
  const bv = json.bufferViews[a.bufferView]
  const T = ARRAYS[a.componentType]
  const n = COMPONENTS[a.type]
  const stride = bv.byteStride || n * T.BYTES_PER_ELEMENT
  const out = new T(a.count * n)
  const view = new DataView(bin.buffer, bin.byteOffset + (bv.byteOffset || 0) + (a.byteOffset || 0))
  const get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType]
  for (let i = 0; i < a.count; i++) for (let c = 0; c < n; c++) out[i * n + c] = view[get](i * stride + c * T.BYTES_PER_ELEMENT, true)
  return out
}

// ───────────── packing ─────────────
/** The exact shading the runtime used to compute (robot.ts before the packed GLBs), re-indexed. */
function bakeShading(positions, indices) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  g.setIndex(new THREE.BufferAttribute(indices, 1))
  const creased = toCreasedNormals(mergeVertices(g, 1e-5), THREE.MathUtils.degToRad(CREASE_DEG))
  // toCreasedNormals returns a non-indexed soup; corners with bit-identical position + normal collapse again.
  const merged = mergeVertices(creased, 1e-7)
  return {
    soup: { position: creased.attributes.position.array, normal: creased.attributes.normal.array },
    soupVertices: creased.attributes.position.count,
    position: merged.attributes.position.array,
    normal: merged.attributes.normal.array,
    index: Uint32Array.from(merged.index.array),
  }
}

export async function packGLB(input) {
  await MeshoptEncoder.ready
  const { json, bin } = readGLB(input)
  if ((json.extensionsUsed || []).includes('EXT_meshopt_compression')) throw Error('already packed: pass the raw (unpacked) GLB')
  const chunks = []
  let packedLen = 0
  let fallbackLen = 0
  const accessors = []
  const bufferViews = []
  const stats = { tris: 0, soup: 0, verts: 0, bytes: { ATTRIBUTES: 0, TRIANGLES: 0, INDICES: 0 }, pos: 0 }
  const addView = (data, { count, byteStride, mode, filter, target, role }) => {
    const enc = MeshoptEncoder.encodeGltfBuffer(data, count, byteStride, mode)
    const bv = {
      buffer: 1,
      byteOffset: fallbackLen,
      byteLength: data.byteLength,
      target,
      extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: packedLen, byteLength: enc.byteLength, byteStride, count, mode, ...(filter ? { filter } : {}) } },
    }
    if (mode === 'ATTRIBUTES') bv.byteStride = byteStride
    fallbackLen += Math.ceil(data.byteLength / 4) * 4
    const padded = Buffer.alloc(Math.ceil(enc.byteLength / 4) * 4)
    Buffer.from(enc.buffer, enc.byteOffset, enc.byteLength).copy(padded)
    stats.bytes[mode] += padded.length
    if (role === 'position') stats.pos += padded.length
    chunks.push(padded)
    packedLen += padded.length
    bufferViews.push(bv)
    return bufferViews.length - 1
  }
  const bounds = (count, at) => {
    const min = [Infinity, Infinity, Infinity]
    const max = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < count; i++) for (let c = 0; c < 3; c++) {
      const v = at(i * 3 + c)
      min[c] = Math.min(min[c], v)
      max[c] = Math.max(max[c], v)
    }
    return [min, max]
  }
  const addNormals = (N, count) => {
    const nStride = NORMAL_BITS > 8 ? 8 : 4
    const nEnc = MeshoptEncoder.encodeFilterOct(N, count, nStride, NORMAL_BITS)
    const view = addView(nEnc, { count, byteStride: nStride, mode: 'ATTRIBUTES', filter: 'OCTAHEDRAL', target: 34962 })
    accessors.push({ bufferView: view, componentType: nStride === 8 ? 5122 : 5120, normalized: true, count, type: 'VEC3' })
    return accessors.length - 1
  }
  for (const mesh of json.meshes) {
    for (const prim of mesh.primitives) {
      const pos = readAccessor(json, bin, prim.attributes.POSITION)
      const idx = Uint32Array.from(readAccessor(json, bin, prim.indices))
      const s = bakeShading(pos, idx)
      stats.tris += s.index.length / 3
      stats.soup += s.soupVertices
      // Dex3 hand links: grip fitting (UC-01 replay probes, UC-02 Touch Test, measure-grips.mjs) subsamples their
      // vertices with fixed index strides, and the Touch Test cache is keyed by the palm vertex count. So they keep
      // the triangle order (no reorder) and near-lossless positions, and robot.ts expands them back to the exact
      // creased soup the runtime used to build (mesh extras.expandCorners -> toNonIndexed()).
      // Triangles keep their original order everywhere (no vertex-cache reorder, +4 % size): the hologram is
      // transparent with depthWrite, so its self-overlap depends on draw order and must look as before.
      const hand = HAND_LINKS.test(mesh.name)
      if (hand) mesh.extras = { ...(mesh.extras || {}), expandCorners: true }
      const index = s.index
      const count = s.position.length / 3
      const P = Float32Array.from(s.position)
      const N = new Float32Array(count * 4)
      for (let i = 0; i < count; i++) N.set(s.normal.subarray(i * 3, i * 3 + 3), i * 4)
      stats.verts += count
      // positions stay float32 after decoding; min/max come from the decoded values (GLTFLoader uses them as bounds)
      const pEnc = MeshoptEncoder.encodeFilterExp(P, count, 12, hand ? HAND_POS_BITS : POS_BITS, 'SharedComponent')
      const [min, max] = bounds(count, (k) => decodeExp(pEnc, k))
      const posView = addView(pEnc, { count, byteStride: 12, mode: 'ATTRIBUTES', filter: 'EXPONENTIAL', target: 34962, role: 'position' })
      accessors.push({ bufferView: posView, componentType: 5126, count, type: 'VEC3', min, max })
      const posAcc = accessors.length - 1
      const nrmAcc = addNormals(N, count)
      const wide = count > 65535
      const I = wide ? index : Uint16Array.from(index)
      const idxBytes = new Uint8Array(I.buffer, I.byteOffset, I.byteLength)
      // the TRIANGLES codec may rotate a triangle's corners; INDICES keeps the hands' corner order exact
      const idxView = addView(idxBytes, { count: index.length, byteStride: wide ? 4 : 2, mode: hand ? 'INDICES' : 'TRIANGLES', target: 34963 })
      accessors.push({ bufferView: idxView, componentType: wide ? 5125 : 5123, count: index.length, type: 'SCALAR' })
      const idxAcc = accessors.length - 1
      prim.attributes = { POSITION: posAcc, NORMAL: nrmAcc }
      prim.indices = idxAcc
    }
  }
  json.accessors = accessors
  json.bufferViews = bufferViews
  json.buffers = [{ byteLength: packedLen }, { byteLength: fallbackLen, extensions: { EXT_meshopt_compression: { fallback: true } } }]
  json.extensionsUsed = ['EXT_meshopt_compression', 'KHR_mesh_quantization']
  json.extensionsRequired = ['EXT_meshopt_compression', 'KHR_mesh_quantization']
  json.asset.extras = { ...(json.asset.extras || {}), packed: `creased ${CREASE_DEG}°, meshopt (float pos exp${POS_BITS}, oct${NORMAL_BITS} normals)` }
  const out = writeGLBFile(json, Buffer.concat(chunks))
  console.log(`packed: ${stats.tris} tris, ${stats.verts} vertices (creased soup ${stats.soup}), positions ${(stats.pos / 1e6).toFixed(2)} MB, normals ${((stats.bytes.ATTRIBUTES - stats.pos) / 1e6).toFixed(2)} MB, indices ${((stats.bytes.TRIANGLES + stats.bytes.INDICES) / 1e6).toFixed(2)} MB, ${(input.length / 1e6).toFixed(2)} MB -> ${(out.length / 1e6).toFixed(2)} MB`)
  return out
}
/** Reference decode of one exponential-filter value (meshopt_decodeFilterExp): int24 mantissa | int8 exponent. */
function decodeExp(enc, i) {
  const v = new DataView(enc.buffer, enc.byteOffset).getInt32(i * 4, true)
  const e = v >> 24
  const m = (v << 8) >> 8
  return Math.fround(m * Math.pow(2, e))
}

const args = process.argv.slice(2)
if (args[0] === '--pack') {
  if (!args[1]) throw Error('usage: --pack <raw.glb> [out.glb]')
  const out = await packGLB(readFileSync(args[1]))
  writeFileSync(args[2] || args[1], out)
  console.log('wrote', args[2] || args[1])
} else {
  const raw = await generateHD(Number(args[0] || 2400), Number(args[1] || 6000))
  writeFileSync('public/models/g1-dex3-hd.glb', await packGLB(raw))
  console.log('wrote public/models/g1-dex3-hd.glb')
}
