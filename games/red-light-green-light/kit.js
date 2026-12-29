import * as THREE from 'three'
import { inflateSync } from 'fflate'
import athletes from './assets/people.bin'

// Quantized T-pose meshes. Each part has one vertex pool and three index lists.
// Texture coordinates use the top-left origin of the shared head / shoe atlas.
const raw = inflateSync(athletes)
const header = raw[0] + 256 * raw[1] + 2
const parts = JSON.parse(new TextDecoder().decode(raw.subarray(2, header)))
const pool = new Uint16Array(raw.slice(header).buffer)
const signed = new Int16Array(pool.buffer)
const head = [0, 1, 2, 3, 4, 5, 0, 3]
const smooth = (x, a, b) => THREE.MathUtils.smoothstep(x, a, b)
const { sin, cos, PI } = Math

// Material tags are shared with the racer shader. The clothes use the same
// two-joint skinning as the imported details. Lengths are in metres.
export function makeKit(look, lod, firstPerson = false) {
  const pos = [],
    tex = [],
    rig = [],
    indices = []
  const face = head[look]
  const slim = [1, 4, 5].includes(face)
  const vertex = (x, y, z, u, v, tag, b0, b1 = b0, mix = 0) => {
    pos.push(x, y, z)
    tex.push(u, v)
    rig.push(b0, b1, mix, tag)
  }

  function detail(name, tag, bone, side = 1) {
    const [start, count, ...sizes] = parts[name]
    const offset = start + count * 5 + sizes.slice(0, lod).reduce((a, b) => a + b, 0)
    const local = new Map()
    for (let i = 0; i < sizes[lod]; i++) {
      const id = pool[offset + (side < 0 ? i + 2 - 2 * (i % 3) : i)]
      if (!local.has(id)) {
        local.set(id, pos.length / 3)
        const p = start + id * 5
        const x = signed[p] / 16384,
          y = signed[p + 1] / 16384,
          z = signed[p + 2] / 16384
        let u = pool[p + 3] / 65535,
          v = pool[p + 4] / 65535
        if (name === 'hand') {
          u += (face % 3) / 4
          v += Math.floor(face / 3) / 2
        }
        if (tag === 4) vertex(x, y, z, u, v, tag, 4, 5, smooth(y, 1.496, 1.548))
        else if (name === 'shoe') vertex(x * side, y, z, u, v, tag, bone, bone + 1, smooth(z, 0.085, 0.15))
        else vertex(x * side, y, z, u, v, tag, bone)
      }
      indices.push(local.get(id))
    }
  }

  // Sweep profiles along the spine and limbs. A shared seam keeps the
  // silhouette smooth, including at the elbows and the gathered cuffs.
  function sweep(rings, n, reverse, make) {
    const base = pos.length / 3
    for (let j = 0; j < rings.length; j++) {
      for (let k = 0; k < n; k++) {
        make(rings[j], (2 * PI * k) / n)
        if (j === 0) continue
        const a = base + (j - 1) * n + k
        const b = base + (j - 1) * n + ((k + 1) % n)
        if (reverse) indices.push(a, b, a + n, b, b + n, a + n)
        else indices.push(a, a + n, b, b, a + n, b + n)
      }
    }
  }

  // Preserve the joint bends and the edges of the cuffs at a distance.
  function profile(rings, mid, far) {
    if (lod === 0) return rings
    return (lod === 1 ? mid : far).map((i) => rings[i])
  }
  function spine(y) {
    if (y < 1.05) return [0, 1, smooth(y, 0.91, 1.05)]
    if (y < 1.18) return [1, 2, smooth(y, 1.05, 1.18)]
    return [2, 3, smooth(y, 1.18, 1.32)]
  }
  const wrinkles = (a, t) =>
    sin(a * 5 + 33 * t) * 0.0028 + sin(a * 3 - 65 * t + sin(7 * a)) * 0.0024 + sin(a * 8 + 27 * t) * 0.0017

  if (!firstPerson) {
    detail('head' + face, 4, 5)
    detail('eyes' + face, 5, 5)
    detail('brow' + face, 5, 5)
    detail('hair' + look, 6, 5)
  }
  const torso = [
    [0.906, 0.157, 0.113],
    [0.907, 0.19, 0.132],
    [0.94, 0.191, 0.134],
    [0.95, 0.208, 0.147],
    [0.965, 0.206, 0.148],
    [0.99, 0.199, 0.141],
    [1.018, 0.201, 0.14],
    [1.064, 0.185, 0.135],
    [1.13, 0.182, 0.13],
    [1.191, 0.184, 0.135],
    [1.26, 0.193, 0.14],
    [1.32, 0.205, 0.141],
    [1.39, 0.215, 0.136],
    [1.438, 0.211, 0.123],
    [1.466, 0.19, 0.104],
    [1.49, 0.135, 0.09],
    [1.499, 0.095, 0.085],
    [1.507, 0.061, 0.062],
  ]
  if (firstPerson) torso.push([1.509, 0.002, 0.002])
  const body = profile(torso, [0, 1, 2, 3, 5, 7, 8, 10, 12, 13, 14, 15, 17], [1, 3, 8, 11, 13, 15, 17])
  sweep(body, [32, 16, 10][lod], false, ([y, rx, rz], a) => {
    const wrinkle = wrinkles(a, y) * (y < 1.22 ? 1.65 : 0.85)
    const taper = slim ? 0.91 - 0.065 * Math.max(0, 1 - Math.abs(y - 1.14) * 5) : 1
    const x = (rx + wrinkle) * sin(a) * taper
    const z = -(rz + wrinkle) * cos(a) - 0.013
    vertex(x, y + 0.006 * sin(3 * a + 1) * (y < 1.2 ? 1 : 0.4), z, x, y, 0, ...spine(y))
  })
  if (!firstPerson)
    sweep(
      [
        [1.472, 0.095],
        [1.493, 0.098],
        [1.531, 0.091],
        [1.538, 0.09],
        [1.537, 0.075],
        [1.489, 0.067],
      ],
      [24, 12, 7][lod],
      false,
      ([y, r], a) => {
        vertex(r * sin(a), y - 0.02 * Math.max(0, -cos(a)), -r * cos(a) - 0.005, sin(a), y, 3, 3, 4, 0.32)
      },
    )

  for (const side of [1, -1]) {
    const arm = side === 1 ? 7 : 15,
      leg = arm + 3
    detail('hand', 7, arm + 2, side)
    const sleeve = [
      [0.1, 0.053],
      [0.138, 0.081],
      [0.175, 0.084],
      [0.209, 0.087],
      [0.236, 0.086],
      [0.283, 0.082],
      [0.346, 0.073],
      [0.407, 0.069],
      [0.432, 0.065],
      [0.459, 0.072],
      [0.479, 0.064],
      [0.508, 0.069],
      [0.56, 0.064],
      [0.606, 0.06],
      [0.658, 0.058],
      [0.68, 0.059],
      [0.696, 0.056],
      [0.704, 0.044],
      [0.742, 0.041],
      [0.743, 0.029],
    ]
    const armProfile = profile(sleeve, [0, 1, 3, 5, 7, 9, 11, 13, 15, 17, 18], [0, 2, 4, 7, 9, 11, 15, 18])
    sweep(armProfile, [24, 12, 6][lod], side === 1, ([x, r], a) => {
      const size = r * (slim ? 0.94 : 1) + wrinkles(a, x) * (x > 0.702 ? 0.15 : 1)
      const y = 1.44 + cos(a) * size - 0.012 * smooth(x, 0.21, 0.42)
      const z = -0.065 + sin(a) * size + 0.044 * (1 - smooth(x, 0.139, 0.33))
      const bones =
        x < 0.32
          ? [3, arm, smooth(x, 0.112, 0.259)]
          : x < 0.61
            ? [arm, arm + 1, smooth(x, 0.395, 0.528)]
            : [arm + 1, arm + 2, smooth(x, 0.705, 0.777)]
      vertex(side * x, y, z, Math.min(a, 2 * PI - a), x, 1, ...bones)
    })

    detail('shoe', 8, leg + 2, side)
    const pants = [
      [0.116, 0.044],
      [0.126, 0.055],
      [0.168, 0.057],
      [0.179, 0.068],
      [0.208, 0.065],
      [0.234, 0.069],
      [0.277, 0.065],
      [0.35, 0.073],
      [0.425, 0.071],
      [0.47, 0.068],
      [0.492, 0.076],
      [0.526, 0.072],
      [0.555, 0.077],
      [0.622, 0.08],
      [0.697, 0.086],
      [0.76, 0.091],
      [0.812, 0.097],
      [0.88, 0.101],
      [0.93, 0.095],
      [0.973, 0.079],
    ]
    const legProfile = profile(
      pants,
      [0, 2, 3, 6, 8, 9, 10, 12, 14, 16, 17, 19],
      [0, 3, 8, 10, 12, 15, 17, 19],
    )
    sweep(legProfile, [24, 12, 8][lod], false, ([y, r], a) => {
      const size = (r + wrinkles(a, y + 1)) * (slim ? 0.95 : 1)
      const x = side * 0.089 + sin(a) * size
      const z =
        -cos(a) * size * (1.06 + 0.22 * smooth(y, 0.52, 0.84)) - 0.031 * (1 - smooth(y, 0.17, 0.52)) - 0.008
      const bones =
        y < 0.3
          ? [leg + 2, leg + 1, smooth(y, 0.065, 0.17)]
          : y < 0.75
            ? [leg + 1, leg, smooth(y, 0.451, 0.602)]
            : [leg, 0, smooth(y, 0.84, 0.976)]
      vertex(x, y, z, Math.acos(side * sin(a)), y, 2, ...bones)
    })
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(tex, 2))
  geometry.setAttribute('joint', new THREE.Float32BufferAttribute(rig, 4))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}
