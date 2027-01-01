import { BufferAttribute, BufferGeometry, DynamicDrawUsage } from 'three'

// Dishes are batched by finish. A liquid batch can include yolks, or a
// second layer of butter under the eggs. Subdivide just the upper disk,
// keeping the skirt, other food, colours and UVs in the same draw call.
// Work on a private mesh because recipe stages share their geometry.
const rings = 8
export function liquidSurface(source) {
  const { position, normal } = source.attributes
  if (!position || !normal) return
  const index = source.index?.array
  const count = index?.length ?? position.count
  const vertex = (i) => (index ? index[i] : i)
  const radiusSq = (i) => position.getX(i) ** 2 + position.getZ(i) ** 2
  const faces = [],
    rim = []
  let level = -Infinity,
    origin
  // Both the shaped pool and a plain cylinder have a flat central fan.
  // Leave the curved meniscus, including its normals and tint, intact.
  for (let i = 0; i < count; i += 3) {
    const a = vertex(i),
      b = vertex(i + 1),
      d = vertex(i + 2)
    const c = radiusSq(a) < 1e-10 ? a : d
    const edge = c === a ? d : a
    if (normal.getY(c) < 0.9999 || radiusSq(c) > 1e-10 || radiusSq(edge) < 0.01 ** 2) continue
    const y = position.getY(c)
    if (Math.abs(y - position.getY(b)) + Math.abs(y - position.getY(edge)) > 1e-6) continue
    if (y > level) {
      level = y
      origin = c
      faces.length = rim.length = 0
    }
    if (y === level) {
      faces.push(i)
      rim.push(edge)
    }
  }
  const segments = rim.length
  if (segments < 8) return
  const angle = (i) => Math.atan2(position.getX(i), position.getZ(i))
  rim.sort((a, b) => angle(a) - angle(b))
  const radius = Math.sqrt(rim.reduce((r, i) => r + radiusSq(i), 0) / segments)
  // Check the whole fan together. A scalloped pool can have shorter
  // radii along some azimuths, but must never lose part of its outline.
  if (radius < 0.04) return
  const geometry = new BufferGeometry()
  const size = 1 + (rings - 1) * segments
  for (const [name, attr] of Object.entries(source.attributes)) {
    const n = attr.itemSize
    const data = new attr.array.constructor((size + attr.count) * n)
    data.set(attr.array, size * n)
    const center = origin * n
    for (let k = 0; k < n; k++) data[k] = attr.array[center + k]
    for (let i = 0; i < segments; i++) {
      const edge = rim[i] * n
      for (let r = 1; r < rings; r++) {
        const dst = (1 + (r - 1) * segments + i) * n
        for (let k = 0; k < n; k++) data[dst + k] = data[k] + ((attr.array[edge + k] - data[k]) * r) / rings
      }
    }
    const a = new BufferAttribute(data, n, attr.normalized)
    if (name === 'position' || name === 'normal') a.setUsage(DynamicDrawUsage)
    geometry.setAttribute(name, a)
  }
  const indices = []
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments
    indices.push(0, 1 + i, 1 + j)
    for (let k = 1; k < rings; k++) {
      const a = 1 + (k - 1) * segments + i,
        b = 1 + (k - 1) * segments + j
      const nextA = k === rings - 1 ? size + rim[i] : a + segments
      const nextB = k === rings - 1 ? size + rim[j] : b + segments
      indices.push(a, nextA, nextB, a, nextB, b)
    }
  }
  for (let i = 0, j = 0; i < count; i += 3) {
    if (i === faces[j]) j++
    else indices.push(size + vertex(i), size + vertex(i + 1), size + vertex(i + 2))
  }
  geometry.setIndex(indices)
  const p = geometry.attributes.position,
    n = geometry.attributes.normal
  let moving = true
  function deform(head, cx, cz, vx, vz, immersion) {
    const active = head !== 0 || vx !== 0 || vz !== 0 || immersion !== 0
    if (!active && !moving) return
    moving = active
    // Forced vortex h = omega² r² / 2g. Pin the outer edge to the
    // skirt and subtract the area-weighted mean to conserve the fill.
    // The tool makes a local dimple with a bow wave and a trailing wake.
    for (let i = 0; i < size; i++) {
      const x = p.getX(i) / radius,
        z = p.getZ(i) / radius
      const u = (Math.ceil(i / segments) / rings) ** 2,
        u3 = u * u * u,
        edge = 1 - u3 * u
      const dx = x - cx,
        dz = z - cz
      const falloff = Math.max(0, 1 - 5 * (dx * dx + dz * dz))
      const wake = dx * vx + dz * vz - 0.0012 * immersion
      const wave = head * (u - 3 / 8) + wake * falloff * falloff
      const height = edge * edge * wave
      p.setY(i, level + height)
      // Analytic slopes keep specular highlights continuous around the
      // centre and avoid recalculating normals for the batched solids.
      const radial = edge * (2 * head * edge - 16 * u3 * wave)
      const f = edge * edge * falloff
      const nx = -(radial * x + f * (vx * falloff - 20 * dx * wake)) / radius
      const nz = -(radial * z + f * (vz * falloff - 20 * dz * wake)) / radius
      const length = 1 / Math.sqrt(1 + nx * nx + nz * nz)
      n.setXYZ(i, nx * length, length, nz * length)
    }
    // Update only the small, contiguous surface, even on a yolk-heavy
    // batch. An offscreen mesh may not have consumed the previous range.
    p.clearUpdateRanges()
    n.clearUpdateRanges()
    p.addUpdateRange(0, size * 3)
    n.addUpdateRange(0, size * 3)
    p.needsUpdate = n.needsUpdate = true
  }
  return { geometry, radius, level, deform }
}
