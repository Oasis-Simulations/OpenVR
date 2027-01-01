import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Matrix4, SphereGeometry } from 'three'
import { TAU, mesh, paint, randomStream, tube } from './geometry.js'

// Reuse the primitives while building a batch. Only the transform and the
// finish vary between individual crystals and beads of oil.
const crystal = new BoxGeometry()
const bead = new SphereGeometry(1, 6, 5)

export function drop(p, color, x, y, z, w, h, d, angle) {
  mesh(p, bead, paint(color, 'liquid'), x, y, z, angle).scale.set(w, h, d)
}

// A liquid surface has a level center, a curved lip catching the light and a
// darker contact line. In a vessel the wall determines the outline. On bare
// metal a few low harmonics break up the footprint of oil and melting butter.
export function pool(p, material, x, y, z, rx, rz, depth, ripple = 0, angle = 0, segments = 36) {
  const xyz = [],
    uv = [],
    rgb = [],
    indices = []
  const lip = Math.min(0.0012, depth * 0.36, rx * 0.045, rz * 0.045)
  const { r, g, b } = material.color
  function point(u, h, v, tint) {
    xyz.push(rx * u, h, rz * v)
    uv.push(0.5 + u * 0.5, 0.5 - v * 0.5)
    rgb.push(r * tint, g * tint, b * tint)
  }
  point(0, 0, 0, 1)
  for (let i = 0; i < segments; i++) {
    const a = (TAU * i) / segments
    const edge = 1 + ripple * (0.51 * Math.sin(3 * a) + 0.31 * Math.cos(5 * a) + 0.18 * Math.sin(9 * a))
    const shade = 1 + ripple * (Math.sin(a * 5) + Math.cos(a * 2)) * 0.68
    const u = edge * Math.cos(a),
      v = edge * Math.sin(a)
    const k = i * 4 + 1,
      next = ((i + 1) % segments) * 4 + 1
    point(0.84 * u, 0, 0.84 * v, shade)
    point(0.965 * u, lip * 0.2, 0.965 * v, 0.94 * shade)
    point(u, lip, v, 0.81 * shade)
    point(u, -depth, v, 0.58)
    indices.push(0, next, k)
    for (let j = 0; j < 3; j++) indices.push(k + j, next + j, k + j + 1, k + j + 1, next + j, next + j + 1)
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(xyz, 3))
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geo.setAttribute('color', new Float32BufferAttribute(rgb, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return mesh(p, geo, material, x, y, z, angle)
}

// Sample the food before dressing it. Project triangles once into the
// parent's coordinates, including any flip or squash. Only the uppermost
// height is needed, so skip the hit objects, sorts and normals of raycasts.
export function surfaceOf(food) {
  const surfaces = []
  const identity = new Matrix4()
  const strip = (x) => Math.floor(x * 75)
  food.updateWorldMatrix(true, true)
  const local = food.parent ? food.parent.matrixWorld.clone().invert() : identity
  food.traverse((node) => {
    if (!node.isMesh) return
    const { attributes, index } = node.geometry
    const m = new Matrix4().multiplyMatrices(local, node.matrixWorld)
    const pos = m.equals(identity) ? attributes.position : attributes.position.clone().applyMatrix4(m)
    // Several dozen grains land on a portion with thousands of faces.
    // Sort them into narrow strips once, then visit only nearby faces.
    const bins = new Map()
    const getX = (i) => pos.getX(index ? index.getX(i) : i)
    const count = index?.count ?? pos.count
    for (let i = 0; i < count; i += 3) {
      const a = getX(i),
        b = getX(i + 1),
        c = getX(i + 2)
      const first = strip(Math.min(a, b, c)),
        last = strip(Math.max(a, b, c))
      for (let j = first; j <= last; j++) {
        const bin = bins.get(j)
        if (bin) bin.push(i)
        else bins.set(j, [i])
      }
    }
    surfaces.push({ v: pos.array, indices: index?.array, bins })
  })
  return (x, z) => {
    let y = -Infinity
    for (const { v, indices, bins } of surfaces) {
      const bin = bins.get(strip(x))
      if (!bin) continue
      for (const i of bin) {
        const a = 3 * (indices ? indices[i] : i),
          b = 3 * (indices ? indices[i + 1] : i + 1),
          c = 3 * (indices ? indices[i + 2] : i + 2)
        if (z < Math.min(v[a + 2], v[b + 2], v[c + 2]) || z > Math.max(v[a + 2], v[b + 2], v[c + 2])) continue
        const dx = x - v[a],
          dz = z - v[a + 2],
          bx = v[b] - v[a],
          bz = v[b + 2] - v[a + 2],
          cx = v[c] - v[a],
          cz = v[c + 2] - v[a + 2]
        const det = bx * cz - cx * bz
        if (Math.abs(det) < 1e-12) continue
        const u = (dx * cz - dz * cx) / det,
          w = (dz * bx - dx * bz) / det
        if (u >= 0 && w >= 0 && u + w <= 1)
          y = Math.max(y, v[a + 1] * (1 - u - w) + v[b + 1] * u + v[c + 1] * w)
      }
    }
    return y === -Infinity ? undefined : y
  }
}

// Resolve salt, cracked pepper and oil independently. Separate random streams
// keep the first seasoning exactly in place when another one is added.
export function season(p, c, rx, rz, surface, seed, count = 15) {
  for (const kind of ['oil', 'salt', 'pepper']) {
    if (!c[kind]) continue
    const oil = kind === 'oil',
      pepper = kind === 'pepper'
    const rnd = randomStream(seed + (oil ? 42 : pepper ? 83 : 0))
    const amount = (c[kind] > 1.45 ? 1.5 : 1) * (oil ? 0.47 : 1)
    for (let i = 0; i < count * amount; i++) {
      const a = rnd() * TAU,
        d = Math.sqrt(rnd()),
        x = rx * d * Math.sin(a),
        z = rz * d * Math.cos(a),
        y = surface(x, z)
      const size = 0.001 + 0.0015 * rnd()
      if (y === undefined) continue
      if (oil) {
        drop(p, i % 2 ? 0xc18b19 : 0xb5971c, x, y, z, size * 2.7, 0.00094, size * 1.6, a)
      } else {
        const color = pepper ? (i % 3 ? 0x352316 : 0x67412b) : 0xfffaed
        mesh(p, crystal, color, x, y + 0.00048, z, [0.36, a, 0.19]).scale.set(size, 0.0011, size * 1.1)
      }
    }
  }
}

// A partially submerged streak, swept by the whisk or the spatula.
export function streak(p, color, y, r, a, arc, width) {
  const points = []
  for (let i = 0; i <= 6; i++) {
    const t = i / 6,
      d = r * (0.61 + 0.35 * t + Math.sin(7 * t + a) * 0.091)
    points.push([
      d * Math.cos(a + t * arc),
      y - width * (1.1 * (2 * t - 1) ** 2 + 0.2 * Math.sin(i + a)),
      d * Math.sin(a + t * arc),
    ])
  }
  tube(p, paint(color, 'liquid'), points, width, 5, 12)
}
