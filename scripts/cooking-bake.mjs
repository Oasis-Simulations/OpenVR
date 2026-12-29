// Optional offline rebuild after editing the room or fixed assemblies.
// Requires three-mesh-bvh. No extra dependency is needed to play or package.
import { build } from 'esbuild'
import { writeFile } from 'node:fs/promises'
import { packSurfaces } from './cooking-surfaces.mjs'
import * as T from 'three'
import { MeshBVH, SAH } from 'three-mesh-bvh'

const bundle = await build({
  stdin: {
    contents: `
    import { Group, Texture } from 'three'
    import { textures } from './games/cooking/geometry.js'
    import { makeRoom } from './games/cooking/room.js'
    import { fixtures } from './games/cooking/fixtures.js'
    import { lightSurfaces } from './games/cooking/light-surfaces.js'
    export function layout(){
      const root=new Group()
      // Placeholder maps keep material batching consistent without decoding
      // image files during the geometry-only bake.
      for (const key of ['coast','shadow']) textures[key]=new Texture()
      makeRoom(root)
      fixtures(root)
      return lightSurfaces(root)
    }`,
    resolveDir: process.cwd(),
  },
  loader: { '.webp': 'empty' },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
})
const context = new Proxy(
  {},
  { get: (_, key) => (key === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}) },
)
globalThis.document = { createElement: () => ({ getContext: () => context }) }
const { layout } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
)
const meshes = layout()
const length = meshes.reduce((n, m) => n + m.geometry.attributes.position.count, 0)
const positions = new T.BufferAttribute(new Float32Array(length * 3), 3)
const normals = new T.BufferAttribute(new Float32Array(length * 3), 3)
const point = new T.Vector3(),
  normal = new T.Vector3()
let start = 0
for (const m of meshes) {
  const { position, normal: ns } = m.geometry.attributes
  const inverse = new T.Matrix3().getNormalMatrix(m.matrixWorld)
  for (let i = 0; i < position.count; i++) {
    point
      .fromBufferAttribute(position, i)
      .applyMatrix4(m.matrixWorld)
      .toArray(positions.array, start * 3)
    normal
      .fromBufferAttribute(ns, i)
      .applyMatrix3(inverse)
      .normalize()
      .toArray(normals.array, start * 3)
    start++
  }
}
const triangles = new T.BufferGeometry()
triangles.setAttribute('position', positions)
console.log('Building shadow hierarchy for', length / 3, 'triangles')
const tree = new MeshBVH(triangles, { strategy: SAH, maxLeafSize: 8 })
const samples = Number(process.argv[2] ?? 128)
if (!Number.isInteger(samples) || samples < 1) throw new Error('Provide a positive integer sample count')
const directions = Array.from({ length: samples }, (_, i) => {
  const z = (i + 0.5) / samples,
    r = Math.sqrt(1 - z),
    a = i * 2.39996323
  return [r * Math.cos(a), r * Math.sin(a), Math.sqrt(z)]
})
const result = new Uint8Array(length)
const cache = new Map(),
  ray = new T.Ray()
const x = new T.Vector3(),
  y = new T.Vector3(),
  up = new T.Vector3(0, 1, 0),
  right = new T.Vector3(1, 0, 0)
for (let i = 0; i < length; i++) {
  normal.fromBufferAttribute(normals, i)
  point.fromBufferAttribute(positions, i)
  const key = [point.x, point.y, point.z, normal.x, normal.y, normal.z]
    .map((v) => Math.round(v * 2000))
    .join(' ')
  if (cache.has(key)) {
    result[i] = cache.get(key)
    continue
  }
  x.crossVectors(Math.abs(normal.y) > 0.9 ? right : up, normal).normalize()
  y.crossVectors(normal, x)
  ray.origin.copy(point).addScaledVector(normal, 0.0016)
  let light = 0
  for (const [a, b, c] of directions) {
    ray.direction.copy(normal).multiplyScalar(c).addScaledVector(x, a).addScaledVector(y, b)
    const h = tree.raycastFirst(ray, T.DoubleSide, 0.001, 1.1)
    light += h ? 1 - (1 - h.distance / 1.1) ** 3 : 1
  }
  result[i] = Math.round((255 * light) / samples)
  cache.set(key, result[i])
}
console.log('Baked', cache.size, 'locations at', samples, 'samples')
const packed = await packSurfaces(meshes, result)
await writeFile('games/cooking/assets/light.bin', packed)
