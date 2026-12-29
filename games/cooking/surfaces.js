import { BufferAttribute } from 'three'
import { unzlibSync } from 'fflate'

// See scripts/cooking-surfaces.mjs. The retained corners refer to the
// unindexed model, so no floating point comparisons are needed at load time.
export function unpackSurfaces(meshes, packed) {
  const bytes = unzlibSync(packed)
  const data = new Int32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)
  if (data[0] !== meshes.length) return false
  let start = 1
  // Validate the entire layout first. When rebuilding a model, fall back to
  // the full meshes if any of them changed since the last bake.
  for (const mesh of meshes) {
    const count = data[start],
      kept = data[start + 1],
      size = data[start + 2]
    if (count !== mesh.geometry.attributes.position.count || kept > count || size > count || size % 3 !== 0)
      return false
    start += 3 + kept * 2 + size
  }
  if (start !== data.length) return false
  start = 1
  for (const mesh of meshes) {
    const g = mesh.geometry
    const kept = data[start + 1],
      size = data[start + 2]
    start += 3
    const source = data.subarray(start, start + kept)
    const lights = data.subarray(start + kept, start + 2 * kept)
    for (let i = 1; i < kept; i++) source[i] += source[i - 1]
    for (const [name, attr] of Object.entries(g.attributes)) {
      const width = attr.itemSize
      const vertices = new Float32Array(kept * width)
      for (let i = 0; i < kept; i++) {
        const factor = name === 'color' ? 0.104 + 0.896 * (lights[i] / 255) ** 1.48 : 1
        for (let k = 0; k < width; k++) vertices[i * width + k] = attr.array[source[i] * width + k] * factor
      }
      g.setAttribute(name, new BufferAttribute(vertices, width))
    }
    start += kept * 2
    const indices = kept < 65535 ? new Uint16Array(size) : new Uint32Array(size)
    let index = 0
    for (let i = 0; i < size; i++) indices[i] = index += data[start++]
    g.setIndex(new BufferAttribute(indices, 1))
  }
  return true
}
