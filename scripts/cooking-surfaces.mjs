// Encode fixed scenery as a list of retained corners and remapped triangles.
// The room is still modelled in JS. The precomputation preserves the designer's
// actual positions, UVs and baked lighting without shipping a second model.
import { MeshoptSimplifier } from 'meshoptimizer/simplifier'
import { zlibSync } from 'fflate'
import { indexSurface } from '../games/cooking/indexed.js'

function reduceSurface(mesh, ao) {
  const { geometry } = mesh
  if (geometry.index) throw new Error('Bake the unindexed kitchen before runtime batching')
  const count = geometry.attributes.position.count
  indexSurface(geometry)
  const { normal, position, color } = geometry.attributes
  const original = geometry.index?.array ?? Uint32Array.from({ length: count }, (_, i) => i)
  const corners = new Uint32Array(position.count)
  for (let i = 0; i < count; i++) corners[original[i]] = i
  let reduced = original
  if (count > 900) {
    const attributes = new Float32Array(position.count * 7)
    for (let i = 0; i < position.count; i++) {
      for (let j = 0; j < 3; j++) {
        attributes[7 * i + j] = normal.array[i * 3 + j]
        attributes[7 * i + 3 + j] = color.array[i * 3 + j]
      }
      attributes[7 * i + 6] = ao[corners[i]] / 255
    }
    // Limit error in metres. Normals protect bevels, colors protect the
    // edges of small painted details, and AO protects contact shadows.
    const closeUp = ['skin', 'rind', 'chrome'].includes(mesh.material.userData.finish)
    ;[reduced] = MeshoptSimplifier.simplifyWithAttributes(
      new Uint32Array(original),
      position.array,
      3,
      attributes,
      7,
      [0.35, 0.35, 0.35, 1, 1, 1, 1.7],
      null,
      3 * Math.floor(count * 0.12),
      closeUp ? 0.0009 : 0.0027,
      ['ErrorAbsolute'],
    )
  }
  const ids = new Int32Array(corners.length).fill(-1)
  const sources = [],
    lights = []
  const triangles = new Int32Array(reduced.length)
  let prev = 0
  for (let i = 0; i < reduced.length; i++) {
    const v = reduced[i]
    if (ids[v] < 0) {
      ids[v] = sources.length
      sources.push(corners[v])
      lights.push(ao[corners[v]])
    }
    triangles[i] = ids[v] - prev
    prev = ids[v]
  }
  // Deltas compress especially well in the regular grids on worktops.
  for (let i = sources.length - 1; i > 0; i--) sources[i] -= sources[i - 1]
  const data = new Int32Array(3 + sources.length * 2 + triangles.length)
  data.set([count, sources.length, triangles.length])
  data.set(sources, 3)
  data.set(lights, 3 + sources.length)
  data.set(triangles, 3 + 2 * sources.length)
  return data
}

export async function packSurfaces(meshes, ao) {
  await MeshoptSimplifier.ready
  const blocks = []
  let size = 1,
    n = 0,
    faces = 0
  for (const mesh of meshes) {
    const count = mesh.geometry.attributes.position.count
    const block = reduceSurface(mesh, ao.subarray(n, n + count))
    blocks.push(block)
    size += block.length
    n += count
    faces += block[2] / 3
  }
  if (n !== ao.length) throw new Error('Static lighting does not match the geometry')
  const data = new Int32Array(size)
  data[0] = blocks.length
  let cursor = 1
  for (const block of blocks) {
    data.set(block, cursor)
    cursor += block.length
  }
  const packed = zlibSync(new Uint8Array(data.buffer), { level: 9 })
  console.log('Optimized', n / 3, 'triangles to', faces, 'in', packed.length, 'bytes')
  return packed
}
