import * as T from 'three'
import { EGG_HALF, EGG_WIDTH } from './eggs.js'
import {
  TAU,
  PI,
  half,
  group,
  mesh,
  ball,
  rod,
  cylinder,
  box,
  paint,
  batch,
  randomStream,
  shade,
} from './geometry.js'
import { indexSurface } from './indexed.js'
import { surface, flesh, steak, salmon } from './food-detail.js'
import { cutPlanes, roundEnd } from './targets.js'

const foods = new Map()
const color = (c) => new T.Color(c)
function sculpt(geo, fn) {
  const { position: pos } = geo.attributes
  const rgb = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z, c] = fn(pos.getX(i), pos.getY(i), pos.getZ(i), i)
    pos.setXYZ(i, x, y, z)
    c.toArray(rgb, 3 * i)
  }
  geo.setAttribute('color', new T.BufferAttribute(rgb, 3))
  geo.computeVertexNormals()
  // SphereGeometry splits the UV seam and duplicates both poles. Restore
  // smooth reflections there after deforming the skin, retaining its UVs.
  if (geo.type === 'SphereGeometry') {
    const { widthSegments: w, heightSegments: h } = geo.parameters
    const normal = geo.attributes.normal,
      sum = new T.Vector3(),
      v = new T.Vector3()
    for (let j = 0; j <= h; j++) {
      const base = j * (w + 1),
        step = j && j < h ? w : 1
      sum.set(0, 0, 0)
      for (let i = 0; i <= w; i += step) sum.add(v.fromBufferAttribute(normal, base + i))
      sum.normalize()
      for (let i = 0; i <= w; i += step) normal.setXYZ(base + i, sum.x, sum.y, sum.z)
    }
  }
  return geo
}

// The kitchen bake also indexes the stock in the wells and fruit bowls.
// Keep the sampling grids and finish order of whole produce and leaves.
// Each leaf has a curled center rib, arched blade and asymmetric edges.
// Local +Z runs from the stem to the tip.
export function leaf(p, x, y, z, length, width, base, rot, veins = false) {
  const mount = group(p, x, y, z, rot)
  const coords = [],
    indices = [],
    uv = [],
    n = veins ? 8 : 4
  function point(t, s) {
    const a = Math.sin(PI * t),
      scallop = Math.sin(t * PI * 7 + s * 1.4),
      w = width * (0.015 + Math.max(0, a) ** 0.76) * (1.21 - 0.47 * t + 0.053 * scallop)
    return [
      s * w * 0.5 + 0.055 * length * t * t,
      length *
        (a * 0.19 -
          t * t * 0.065 -
          (0.16 * s * s - 0.058 * Math.abs(s)) * a +
          0.021 * Math.sin(t * PI * 5) * s +
          0.012 * a * scallop * s * s),
      t * length,
    ]
  }
  for (let i = 0; i <= n; i++)
    for (let j = 0; j < 5; j++) {
      const a = i * 5 + j
      coords.push(...point(i / n, (j - 2) * 0.5))
      uv.push(j * 0.25, i / n)
      if (i < n && j < 4) indices.push(a, a + 5, a + 1, a + 1, a + 5, a + 6)
    }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(coords, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(indices)
  sculpt(g, (x, y, z, i) => {
    const s = Math.abs((i % 5) - 2),
      t = z / length
    const c = color(base).lerp(color(0x91ba42), s === 0 ? 0.18 : 0.023)
    return [x, y, z, c.multiplyScalar(0.63 + 0.53 * t + 0.11 * Math.sin(19 * t + s) - 0.032 * s)]
  })
  mesh(mount, g, flesh('leaf'))
  if (veins) {
    const hue = color(base).lerp(color(0xb8d64e), 0.31).getHex()
    const vein = (s, t, b, u, r) => {
      const a = point(t, s),
        d = point(u, b)
      a[1] += 0.00039
      d[1] += 0.00026
      rod(mount, hue, a, d, r, 4, r * (b ? 0.31 : 0.83))
    }
    for (let i = 0; i < 7; i++) vein(0, i / 8, 0, (i + 1) / 8, length * (0.009 - 0.0008 * i))
    for (const s of [-1, 1])
      for (let i = 1; i <= 3; i++) vein(0, i * 0.25 - 0.125, s * 0.5, i * 0.25, length * 0.0043)
  }
  return mount
}

export function herbPlant(p, x, y, z, size, seed, kind = 'basil') {
  const rnd = randomStream(seed),
    mount = group(p, x, y, z)
  mount.scale.setScalar(size)
  for (let i = 0; i < (kind === 'basil' ? 13 : 16); i++) {
    const a = i * 2.399,
      d = 0.035 + rnd() * 0.089,
      h = 0.112 + rnd() * 0.143 - 0.4 * d
    const stem = group(mount, 0, 0, 0, a)
    rod(stem, 0x57821c, [0, 0, d * 0.35], [0, h, d], 0.00195, 6, 0.001)
    if (kind === 'rosemary') {
      for (let k = 0; k < 11; k++) {
        const t = (k + 2) / 13
        rod(
          stem,
          k % 2 ? 0x649349 : 0x315f29,
          [0, h * t, d * (0.35 + 0.65 * t)],
          [0.027 * (k % 2 ? 1 : -1), h * t + 0.039, d * (0.35 + 0.65 * t) + 0.013],
          0.0038,
          4,
          0.0001,
        )
      }
    } else
      for (let k = 0; k < 5; k++) {
        const t = (k + 2) / 6
        const angle = k % 2 ? 1 : -1
        leaf(
          stem,
          0,
          h * t,
          d * (0.35 + 0.65 * t),
          0.057 + rnd() * 0.04,
          0.039 + rnd() * 0.021,
          [0x398310, 0x5da41e, 0x387216, 0x78ad25, 0x317323][(i + k) % 5],
          [-0.62 + rnd(), angle * (rnd() * 1.87 + 0.38), rnd() - 0.5],
        )
      }
  }
  return mount
}
function calyx(p, r, n = 6) {
  const stem = group(p, 0, r * 0.764, 0)
  for (let i = 0; i < n; i++)
    leaf(stem, 0, 0, 0, r * (0.56 + 0.11 * Math.sin(i * 28)), r * 0.21, i % 2 ? 0x547217 : 0x446414, [
      -0.04 - (i % 3) * 0.14,
      (i * TAU) / n + 0.108 * Math.cos(i * 7),
      0.12 * Math.cos(i * 4),
    ])
  rod(stem, 0x456316, [0, -0.003, 0], [0.004, 0.016, -0.003], 0.0034, 7, 0.002)
}
function tomato(p, variant) {
  const rr = 0.051,
    shade = [0xe9240c, 0xd31b08, 0xfc4011, 0xe1270c][variant % 4]
  const g = new T.SphereGeometry(1, 32, 20)
  sculpt(g, (x, y, z) => {
    const f = Math.atan2(z, x),
      crown = Math.max(0, y),
      rib = Math.sin(6 * f + variant * 1.4 + 0.35 * y),
      b = 1 + (0.012 + 0.033 * y * y) * rib + 0.013 * Math.cos(3 * f - variant)
    const c = color(shade).lerp(color(0xfe770f), crown ** 4 * (0.38 - 0.15 * rib))
    c.lerp(color(0x8d751b), 0.58 * crown ** 18)
    const blush = 0.92 + 0.14 * y + 0.09 * rib * (1 - y * y) + 0.04 * Math.sin(17 * x + 11 * z)
    return [
      x * rr * b,
      rr * (0.91 * y - 0.181 * crown ** 12 + 0.07 * rib * (1 - Math.abs(y)) * y),
      z * rr * b,
      c.multiplyScalar(blush),
    ]
  })
  mesh(p, g, paint(shade, 'skin'), 0, 0.046, 0)
  const top = group(p, 0, 0.046, 0, variant * 0.89)
  calyx(top, rr)
}
function lemon(p, variant) {
  const g = new T.SphereGeometry(1, 28, 18)
  sculpt(g, (x, y, z) => {
    const peel = Math.sin(x * 13 + z * 8 + variant) * Math.cos(y * 11 - z * 6)
    const b = 1 + 0.011 * peel - 0.29 * x ** 12
    const c = color(0xffbf04).lerp(color(0xffe530), 0.43 + 0.22 * y + 0.17 * peel)
    c.lerp(color(0x98af15), 0.58 * Math.max(0, x) ** 9)
    return [x * (0.058 + 0.007 * x ** 14), y * 0.04 * b, z * 0.039 * b, c]
  })
  mesh(p, g, paint(0xfdd32a, 'rind'), 0, 0.04, 0)
  ball(p, 0x82911f, 0.065, 0.04, 0, 0.0017, 0.004, 0.004, 8)
}
function onion(p, variant = 0) {
  const g = new T.SphereGeometry(1, 28, 17)
  sculpt(g, (x, y, z) => {
    const a = Math.atan2(x, z) + 0.063 * y + variant
    const ridge = (0.5 + 0.5 * Math.cos(11 * a)) ** 5
    const b = 0.049 * (1 - 0.16 * y + 0.019 * Math.sin(5 * a) - 0.012 * ridge)
    const c = color(0x741742).lerp(color(0xd76c85), 0.42 * ridge + 0.27 * Math.max(-y, 0))
    c.lerp(color(0xbb7453), Math.max(0, y) ** 11)
    return [x * b, 0.044 * y + 0.018 * Math.max(0, y) ** 14, z * b, c]
  })
  mesh(p, g, paint(0x9d3152, 'skin'), 0, 0.044, 0)
  cylinder(p, 0x925543, 0, 0.107, 0, 0.007, 0.017, 0.003, 8, [0.15, 0, -0.17])
}
function cutOnion(p, fraction) {
  // The knife passes lengthwise through the bulb, exposing nested layers
  // with a thin violet membrane on the outside of each fleshy scale.
  const n = 28,
    length = 0.094 * (1 - 0.71 * fraction),
    plane = 0.032 - length * 0.49
  const layer = (i, r, x, c) => {
    const a = (i * TAU) / n,
      y = r * Math.cos(a),
      z = r * Math.sin(a)
    return [
      plane + x,
      0.044 * (1 + y) + 0.018 * r ** 3 * Math.max(0, Math.cos(a)) ** 10,
      z * 0.049 * (1 - 0.16 * y),
      c,
      0.5 + z * 0.5,
      0.5 + y * 0.5,
    ]
  }
  const face = surface(
    n,
    21,
    (i, j) => {
      const r = j === 0 ? 0 : (Math.floor((j - 1) / 3) + [1, 0.12, 0.88][j % 3]) / 7
      const c = color(0xfff4e9)
      if (j && j % 3 === 0) c.lerp(color(0x8d1757), 0.38 + 0.61 * r)
      return layer(i, r, j % 3 ? -0.00024 : 0, c)
    },
    { loop: true, start: true },
  )
  const peel = surface(
    n,
    8,
    (i, j) => {
      const a = (half * j) / 8,
        c = color(0x7c1946).lerp(color(0xce7083), 0.33 * Math.cos(i + a * 4) ** 4)
      return layer(i, Math.cos(a), length * Math.sin(a), c)
    },
    { loop: true, end: true },
  )
  mesh(p, face, paint(0xffffff, 'skin'))
  mesh(p, peel, paint(0xffffff, 'skin'))
}
function garlic(p, variant = 0) {
  for (let i = 0; i < 8; i++) {
    const clove = group(p, 0, 0, 0, i * PI * 0.25)
    const bulb = new T.SphereGeometry(1, 12, 7)
    sculpt(bulb, (x, y, z) => {
      const line = Math.cos(5 * x + y * 0.7 + i + variant)
      const c = color(0xfff0d8).lerp(color(0xbe7075), 0.23 * Math.max(0, line) ** 3)
      const taper = 1 - 0.22 * y + 0.044 * Math.sin(i * 23 + variant)
      return [x * 0.0095 * taper, y * 0.021, z * 0.015 * taper, c.multiplyScalar(0.92 + y * 0.09)]
    })
    mesh(clove, bulb, paint(0xffffff, 'rind'), 0, 0.021, 0.014, [-0.32, 0, 0])
  }
  cylinder(p, 0xf2d3ac, 0, 0.035, 0, 0.017, 0.041, 0.004, 12, [-0.09, 0, 0.07])
}
function cloves(p, stage) {
  for (let i = 0; i < (stage ? 2 : 3); i++) {
    const x = (i - (stage ? 0.5 : 1)) * 0.019
    const g = surface(
      10,
      7,
      (k, j) => {
        const a = (k * TAU) / 10,
          t = j / 7,
          d = Math.sin(t * PI) ** 0.63 * (1.37 - 0.86 * t)
        const y = d * Math.sin(a)
        const c = stage
          ? color(0xeaa754).lerp(color(0x863819), Math.max(0, y * 0.79 + Math.cos(5 * a + j) * 0.17))
          : color(0xffefc2).lerp(color(0xe6c183), (1 - t) ** 5)
        return [
          0.009 * d * Math.cos(a) - 0.0045 * t * t,
          0.008 * y + 0.0047 * t ** 3,
          0.033 * t - 0.016,
          c.multiplyScalar(0.9 + 0.08 * Math.sin(a)),
        ]
      },
      { loop: true, start: true, end: true },
    )
    mesh(p, g, paint(0xffffff, 'skin'), x, 0.008, 0, [0.12, i * 0.82, 0])
  }
}
function eggs(p, n) {
  for (let i = 0; i < n; i++) {
    const g = new T.SphereGeometry(1, 18, 14)
    sculpt(g, (x, y, z) => {
      const shell = color([0xeebc87, 0xcc834b, 0xffddb6][i % 3])
      const speckle = (0.5 + 0.5 * Math.sin(46 * x + 37 * y + 19 * z + i)) ** 7
      return [
        x * EGG_WIDTH * (1 - 0.15 * y),
        y * EGG_HALF,
        z * EGG_WIDTH * (1 - 0.15 * y),
        shell.multiplyScalar(0.98 + 0.043 * y - 0.093 * speckle),
      ]
    })
    mesh(p, g, paint(0xf7d6b2, 'rind'), (i - (n - 1) / 2) * 0.0495, EGG_HALF, 0, [0.09 * i, 0, -0.11])
  }
}
function mozzarella(p) {
  // Soft folds of stretched curd gather at the pinch on the crown.
  const g = new T.SphereGeometry(1, 36, 21)
  sculpt(g, (x, y, z) => {
    const a = Math.atan2(z, x) + 0.42 * y
    const crease = (0.5 + 0.5 * Math.cos(7 * a + Math.sin(4 * a))) ** 4
    const crown = Math.max(0, y) ** 3
    const d = 1 - 0.093 * y + 0.032 * Math.sin(3 * a) - 0.082 * crown * crease
    const fold = y ** 14 * (1 - y * y) * Math.sin(5 * a)
    const c = color(0xfffbef).lerp(color(0xdabc90), 0.075 - 0.07 * y + 0.28 * crown * crease)
    return [
      x * 0.049 * d + 0.003 * crown,
      0.043 * y - 0.0036 * crown ** 7 + 0.041 * fold,
      z * 0.048 * d - 0.004 * crown,
      c,
    ]
  })
  mesh(p, g, flesh('fibres'), 0, 0.043, 0)
}
function butter(p) {
  const pat = box(p, paint(0xffffff, 'skin'), 0, 0.013, 0, 0.061, 0.026, 0.038, 0.0033)
  const { position } = pat.geometry.attributes
  const rgb = new Float32Array(3 * position.count)
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i)
    const wave = Math.sin(x * 101 + z * 223)
    position.setY(i, y + Math.max(0, y) * 0.037 * wave)
    color(0xffdf79)
      .lerp(color(0xffefb2), 0.36 + y * 23 + wave * 0.05)
      .toArray(rgb, i * 3)
  }
  pat.geometry.setAttribute('color', new T.BufferAttribute(rgb, 3))
}
function spear(p, cut, i) {
  const hue = [0x7ba333, 0x66862a, 0x679333, 0x7f993a, 0x86a83c][i]
  const start = cut ? -0.071 : -0.124
  const stalk = [
    start,
    start,
    start,
    start + 0.002,
    start + 0.025,
    -0.036,
    -0.011,
    0.017,
    0.045,
    0.067,
    0.08,
    0.09,
    0.1,
    0.109,
    0.116,
    0.119,
  ]
  const bend = (x) => 0.0011 * Math.sin(x * 33 + i) + 0.0028 * Math.max(0, x / 0.12) ** 4
  const radius = (x) => {
    if (x < 0.081) return 0.0065 - 0.008 * x
    const taper = 1 - 0.76 * Math.max(0, (x - 0.107) / 0.012) ** 2
    return (0.0059 + 0.0019 * Math.sin((x - 0.081) * 96)) * taper
  }
  const shaft = surface(
    10,
    stalk.length - 1,
    (k, j) => {
      const a = (k * TAU) / 10,
        x = stalk[j]
      const rib = 0.038 * Math.cos(a * 4 + x * 8)
      const r = j === 0 || j === stalk.length - 1 ? 0 : radius(x) * (j === 1 ? 0.79 : 1 + rib)
      const c = color(hue).lerp(color(0xdadba0), j < 2 ? 0.87 : Math.max(0, -x * 9 - 0.45))
      if (x > 0.073) c.lerp(color(0x344a22), 0.64)
      return [x, bend(x) + r * Math.cos(a), r * Math.sin(a), c.multiplyScalar(0.93 + rib * 3)]
    },
    { loop: true, start: true, end: true },
  )
  mesh(p, shaft, paint(0xffffff, 'skin'))
  // Overlapping scales are broad at the base and pointed at the tip.
  for (let j = 0; j < 19; j++) {
    const crown = j >= 6,
      start = crown ? 0.076 + (j - 6) * 0.00252 : -0.05 + j * 0.022
    const scale = surface(2, 3, (k, m) => {
      const t = m / 3,
        x = start + t * (crown ? 0.012 : 0.009),
        a = i + j * 2.4 + (k - 1) * (0.62 - 0.54 * t)
      const tip = crown && j % 3 === 1 ? 0x745044 : 0x9fb557
      const c = color(crown ? 0x425b23 : 0x526d2b).lerp(color(tip), t)
      const r = radius(x) - 0.00064 + t * (crown ? 0.0018 : 0.0022) + (k === 1 ? 0.001 * Math.sin(t * PI) : 0)
      return [x, bend(x) + r * Math.cos(a), r * Math.sin(a), c]
    })
    mesh(p, scale, flesh('leaf'))
  }
}
function greens(p, kind, variant, cut) {
  const rnd = randomStream(43 + variant * 143)
  if (kind === 'basil') {
    for (let i = 0; i < 6; i++) {
      const a = i * 2.21
      const sub = group(p, Math.sin(a) * 0.012, 0.009 + i * 0.004, Math.cos(a) * 0.009, a)
      leaf(
        sub,
        0,
        0,
        0,
        0.062 + rnd() * 0.028,
        0.039 + rnd() * 0.019,
        [0x3e8a0d, 0x5e9a14, 0x318123][i % 3],
        [-0.05 * rnd(), 0, rnd() - 0.5],
        true,
      )
    }
  } else if (kind === 'asparagus') {
    for (let i = 0; i < 5; i++) {
      const one = group(
        p,
        rnd() * 0.012 - 0.006,
        0.008 + rnd() * 0.004,
        0.0178 * (i - 2),
        rnd() * 0.066 - 0.033,
      )
      spear(one, cut, i)
    }
  } else if (kind === 'chives') {
    for (let i = 0; i < 20; i++) {
      const z = (rnd() - 0.5) * 0.038,
        y = rnd() * 0.016 + 0.003
      const left = -0.08 - rnd() * 0.024,
        span = 0.091 + rnd() * 0.011 - left,
        lift = rnd() * 0.012,
        tilt = (rnd() - 0.5) * 0.022
      const g = surface(
        5,
        6,
        (k, j) => {
          const a = (k * TAU) / 5,
            t = Math.max(0, j - 1) / 5
          const r = j === 0 || j === 6 ? 0 : 0.0021 - 0.0011 * t
          const c = color([0x57922a, 0x337524, 0x679a39][i % 3]).lerp(color(0xccdd6e), 0.36 * (1 - t) ** 5)
          const arch = Math.sin(t * PI)
          return [
            left + span * t,
            y + lift * t + arch * 0.004 + r * Math.cos(a),
            z + tilt * t + arch * 0.005 * Math.cos(i) + r * Math.sin(a),
            c,
          ]
        },
        { loop: true, start: true, end: true },
      )
      mesh(p, g, paint(0xffffff, 'skin'))
    }
  } else {
    for (let i = 0; i < 2; i++) {
      const a = group(p, 0, 0.01, 0.013 * i, 0.12 * i)
      rod(a, 0x846128, [-0.075, 0, 0], [0.057, 0.012, 0], 0.0016, 5, 0.00093)
      for (let k = 0; k < 51; k++) {
        const u = k / 51,
          angle = Math.floor(k / 2) * 1.77 + (k % 2) * PI,
          x = -0.061 + u * 0.115
        const needle = surface(2, 3, (j, m) => {
          const t = m / 3,
            s = (j - 1) * (0.0014 * Math.sin(t * PI) + 0.00018)
          const arch = 0.014 * t + 0.0034 * Math.sin(t * PI) + (j === 1 ? 0.00045 : 0)
          const c = color([0x355722, 0x537632, 0x365b26][k % 3]).lerp(
            color(0xb0bc86),
            (j === 1 ? 0.035 : 0.19) * t,
          )
          return [
            x + t * (0.019 + 0.004 * Math.sin(k)),
            (x + 0.075) / 11 + arch * Math.sin(angle) * 0.82 + s * Math.cos(angle),
            arch * Math.cos(angle) * 1.29 - s * Math.sin(angle),
            c,
          ]
        })
        mesh(a, needle, flesh('leaf'))
      }
    }
  }
}

// A cut face and its rind meet at the same wavy perimeter. On the board
// the last piece has a rounded back extending away from the knife plane.
function round(p, kind, r, h, phase, back = 0) {
  const cheese = kind === 'mozzarella',
    lemon = kind === 'lemon'
  const standing = back > 0 && h === 0
  const n = 32,
    edge = cheese ? 0.947 : lemon ? 0.84 : 0.923
  const skin = cheese ? flesh('fibres') : paint(0xffffff, lemon ? 'rind' : 'skin')
  const face = cheese ? skin : flesh(lemon ? 'lemon' : 'tomato')
  const outside = cheese ? 0xfff5df : lemon ? 0xffbd07 : 0xde1e0a
  const inside = cheese ? 0xfff9ec : lemon ? 0xfff5bc : 0xff4930
  function radius(a) {
    const rib = Math.cos((lemon ? 3 : 5) * a + phase)
    const hand = 0.021 * Math.sin(a * 2 - phase) + 0.011 * Math.cos(7 * a + phase)
    return r * (1 + hand + (lemon ? 0.006 : 0.021) * rib)
  }
  for (const side of back ? [1] : [1, -1]) {
    const g = surface(
      n,
      3,
      (i, j) => {
        const a = (i * TAU) / n,
          t = [0, 0.32, 0.73, 1][j]
        const d = radius(a) * edge * t
        const ridges = Math.sin((lemon ? 10 : 5) * a + 0.32 * j)
        const lift = (0.00019 + 0.0004 * ridges + 0.00017 * Math.sin(i * 2 + phase)) * t * (3 - j)
        const c = cheese
          ? color(0xfffbef).lerp(color(0xecd8be), 0.25 + lift * 410 + 0.12 * Math.sin(2 * a + phase))
          : color(0xfffdf7).multiplyScalar(1 + lift * 94)
        return [
          d * Math.cos(a),
          (side > 0 ? h : 0) + side * lift,
          d * Math.sin(a),
          c,
          0.5 + 0.481 * t * Math.cos(a),
          0.5 - 0.481 * t * Math.sin(a),
        ]
      },
      { loop: true, start: true, flip: side < 0 },
    )
    mesh(p, g, face)
  }

  // Thin pale pith under the lemon peel, a scarlet wall around the seed gel,
  // or a soft bevel where the knife compressed the fresh cheese.
  const lip = lemon ? 0.946 : 0.98
  const profile = back
    ? [
        [edge, 1, inside],
        [lip, 1 - 0.0004 / back, inside],
        [1, 1 - 0.0016 / back, outside],
      ]
    : [
        [edge, 1, inside],
        [lip, 0.986, inside],
        [1, 0.86, outside],
        [1, 0.14, outside],
        [lip, 0.014, inside],
        [edge, 0, inside],
      ]
  if (back) {
    // Both cuts share the same rounded end. Only the belt between the
    // first two knife planes disappears when the second slice comes away.
    const cap = standing ? roundEnd(kind) - cutPlanes[kind][1] : back
    if (back > cap)
      for (let i = 1; i <= 6; i++) {
        const u = i / 6
        profile.push([1 + 0.08 * Math.sin(PI * u), 1 - (0.0016 + u * (back - cap)) / back, outside])
      }
    for (let i = 1; i <= 9; i++) {
      const a = (i * half) / 9
      profile.push([Math.cos(a), ((cap - 0.0016) * (1 - Math.sin(a))) / back, outside])
    }
  }
  const rind = surface(
    n,
    profile.length - 1,
    (i, j) => {
      const [s, t, tint] = profile[j],
        a = (i * TAU) / n
      const d = s * radius(a)
      // Anchor the tint to the fruit, so the skin at the far end doesn't
      // lighten when the next cut removes most of the remaining length.
      const u = standing ? (t * back) / (roundEnd(kind) - cutPlanes[kind][0]) : t
      const fleck = Math.cos(7 * a + phase) + 0.49 * Math.sin(12 * a - u * 3)
      const c = color(tint).multiplyScalar(0.875 + 0.135 * u + 0.051 * fleck)
      let x = d * Math.cos(a)
      if (standing && tint === outside) {
        // Keep a bearing surface on the wood and a shallow dimple around
        // the stem. The warm shoulders remain visible under the calyx.
        if (x < 0) x /= Math.max(1, s)
        const axis = roundEnd(kind) - t * back
        const crown = Math.max(0, Math.cos(a)) ** 4 * Math.exp(-((axis / 0.024) ** 2))
        if (lemon) {
          c.lerp(color(0xffe530), 0.34 + 0.18 * Math.cos(a) + 0.09 * fleck)
          c.lerp(color(0x92a312), 0.64 * (1 - u) ** 13)
        } else if (cheese) {
          const fold = (0.5 + 0.5 * Math.cos(6 * a + 112 * axis)) ** 4
          x -= crown * (0.003 + 0.0026 * fold)
          c.lerp(color(0xdabc90), 0.22 * fold * crown)
        } else {
          x -= 0.0061 * crown ** 2
          c.lerp(color(0xfe770f), 0.31 * crown)
          c.lerp(color(0x8d751b), 0.53 * crown ** 4)
        }
      }
      const uvRadius = back ? s : 0.66 + 0.15 * t
      return [
        x,
        back ? (t - 1) * back + h : t * h,
        d * Math.sin(a),
        c,
        0.5 + uvRadius * Math.cos(a),
        0.5 + uvRadius * Math.sin(a),
      ]
    },
    { loop: true, end: !!back },
  )
  mesh(p, rind, skin)
}

export function slice(p, kind, x, y, z, rot, r = 0.044, h = 0.01) {
  const obj = group(p, x, y, z, rot)
  // Turn the round in its own plane before tilting the whole stack.
  if (Array.isArray(rot) && rot.length === 3) obj.rotation.order = 'XZY'
  round(obj, kind, r, h, obj.rotation.y + (p?.rotation.y || 0) + 37 * obj.position.x)
  return obj
}

// Each row records the center and radius, then the height and tilt at
// each level of the fan. A broad middle slice lifts its neighbor slightly
// higher than an end piece does. Dimensions are in metres and radians.
const capreseRow = [
  [-0.0615, 0.041, 0.00114, 0.014],
  [-0.0205, 0.047, 0.0121, 0.258],
  [0.0205, 0.047, 0.01355, 0.26],
  [0.0615, 0.041, 0.01482, 0.265],
]
const lemonRow = [
  [-0.076, 0.0385, 0.001, 0.014],
  [-0.029, 0.0385, 0.0069, 0.186],
  [-0.01, 0.0385, 0.01265, 0.21],
  [0.009, 0.0325, 0.01785, 0.224],
]

export function boardSlice(p, id, i, first = 0, single = false, shaded = true) {
  const row = id === 'lemon' ? lemonRow : capreseRow
  const step = i - first
  const [center, r] = row[i]
  const [, , height, tilt] = row[step]
  const x = single ? 0 : center
  // Only one side of the first cut exposes flesh. The rounded skin
  // underneath reaches the board just below the other slices' flat lip.
  const heel = i ? 0 : 0.0009
  const y = single ? 0 : height - heel + (first && step ? 0.0012 : 0)
  const h = (id === 'lemon' ? 0.0082 : 0.011) + heel
  const shadow = shaded && !single && id !== 'lemon' ? shade(p, x, 0, 0, 0.145, 0.135, 0.45) : null
  const mount = group(p, x, y, 0, [0.014, 0, single ? 0 : -tilt])
  if (i === 0) round(mount, id, r, h, 0, h)
  else slice(mount, id, 0, 0, 0, i * 0.93, r, h)
  return { mount, shadow, h }
}

export function boardRemainder(p, id, cuts) {
  const plane = cutPlanes[id][cuts - 1]
  const r = id === 'lemon' ? 0.036 : 0.044
  const rest = group(p, plane, r * (id === 'lemon' ? 0.983 : 0.976), 0, [0, 0, half])
  round(rest, id, r, 0, 0, roundEnd(id) - plane)
  // The heel of a soft cut curls away from the blade at the board,
  // leaving space for the low lip of the round that has just tipped.
  if (id !== 'lemon')
    for (const { geometry } of rest.children) {
      const v = geometry.attributes.position
      for (let i = 0; i < v.count; i++) {
        const h = rest.position.y + v.getX(i),
          depth = v.getY(i)
        const low = Math.max(0, 1 - h / 0.03)
        v.setY(i, depth - 0.012 * low ** 2 * (3 - 2 * low) * Math.max(0, 1 + depth / 0.02))
      }
      geometry.computeVertexNormals()
    }
  if (id === 'tomato' && cuts === 1) calyx(group(p, 0.004, 0.052, 0), 0.046)
}

function cutFood(p, id, cuts, count) {
  const t = cuts / count
  if (['tomato', 'mozzarella', 'lemon'].includes(id)) {
    const done = cuts >= cutPlanes[id].length
    const n = done ? cutPlanes[id].length + 1 : cuts
    for (let i = 0; i < n; i++) boardSlice(p, id, i, 0, false, false)
    if (!done) boardRemainder(p, id, cuts)
  } else if (id === 'asparagus') greens(p, id, 0, true)
  else {
    if (t < 1 && id === 'onion') cutOnion(p, t)
    else if (t < 1) {
      const rest = group(p, 0.032, 0, 0)
      rest.scale.x = 1 - 0.71 * t
      if (id === 'garlic') garlic(rest)
      else greens(rest, id, 0, false)
    }
    diced(p, id, Math.ceil(30 * t), t < 1 ? -0.036 : 0, 0, 0.068, 0)
  }
}

export function diced(p, id, n, x, z, r, y, seed = 42) {
  const rnd = randomStream(seed)
  for (let i = 0; i < n; i++) {
    const a = i * 2.4,
      b = Math.sqrt(rnd()) * r
    const h = rnd() * 0.01 * (r ? 1 - b / r : 0)
    const dx = x + b * Math.cos(a),
      dz = z + b * Math.sin(a)
    if (id === 'chives') {
      // Short, hollow green tubes with a lighter freshly cut lip.
      const height = 0.0025 + 0.00054 * Math.sin(i)
      const g = surface(
        6,
        4,
        (k, j) => {
          const angle = (k * TAU) / 6
          const outside = j === 1 || j === 2
          const radius = outside ? 0.0025 : 0.00143
          const c = color([0x448718, 0x21651f, 0x619739][i % 3])
          if (!outside) c.lerp(color(0xadc46b), 0.49)
          return [
            radius * Math.cos(angle),
            (j === 2 || j === 3 ? -height : height) + 0.0003 * Math.sin(angle),
            radius * Math.sin(angle),
            c,
          ]
        },
        { loop: true },
      )
      mesh(p, g, paint(0xffffff, 'skin'), dx, y + 0.003 + h, dz, [i * 0.7, a, 0])
    } else {
      const tomato = id === 'tomato',
        onion = id === 'onion'
      const size = tomato ? 0.02 : onion ? 0.012 : 0.007
      const depth = size * (0.83 + rnd() * 0.46)
      const g = new T.BoxGeometry(2, 2, 2, 2, 1, onion ? 3 : 2)
      sculpt(g, (x, y, z, k) => {
        const corner = x * x * z * z
        const bias = Math.sin(2 * x + 3 * z + a)
        const u = x * (0.5 - 0.066 * corner) + bias * 0.047 + y * 0.048
        const v = z * (0.5 - 0.056 * corner) + (onion ? 0.15 : 0.084) * x * x
        let c
        if (tomato) {
          // Project a small, different area of pulp across each chunk.
          g.attributes.uv.setXY(
            k,
            0.5 + 0.28 * Math.sin(a) + 0.091 * x + 0.026 * y,
            0.5 + 0.28 * Math.cos(a) - 0.086 * z + 0.021 * y,
          )
          c = color(z === 1 ? 0xf6a589 : 0xfff2cc)
        } else if (onion) {
          const purple = i % 4 ? 0.42 : 0.91
          c = color(0xfff4e8).lerp(color(0x892259), z === 1 ? purple : z < 0 && z > -1 ? 0.21 : 0.024)
        } else c = color(0xffefc4).lerp(color(0xd9af70), 0.18 - bias * 0.15)
        const thickness = 0.37 - 0.048 * corner + 0.061 * bias
        return [size * u, size * y * thickness, depth * v, c.multiplyScalar(0.89 + 0.11 * y)]
      })
      mesh(p, g, tomato ? flesh('tomato') : paint(0xffffff, 'skin'), dx, y + size * 0.44 + h, dz, [
        rnd() * 0.43,
        a,
        rnd() * 0.33,
      ])
    }
  }
}
export function curds(p, amount = 1, r = 0.09, seed = 37) {
  const rnd = randomStream(seed)
  const n = Math.ceil(69 * amount)
  for (let i = 0; i < n; i++) {
    // Stratify a sunflower spiral so even a small serving has a soft center.
    const a = 2.4 * i,
      distance = ((i + 0.63 * rnd()) / n) ** 0.58,
      rad = r * distance
    const g = new T.SphereGeometry(1, 10, 6)
    const amt = 0.8 + rnd() * 0.45
    const y = 0.01 + (0.011 + rnd() * 0.019) * (1 - distance),
      tilt = rnd() - 0.5,
      u = 0.24 + rnd() * 0.52,
      v = 0.24 + rnd() * 0.52
    sculpt(g, (x, y, z, k) => {
      // Thin sheets of softly set egg fold back on themselves. The texture
      // follows each curl instead of converging at the top of every curd.
      const fold = Math.sin(4.4 * x + 2.7 * z + a)
      const d = 0.96 + 0.098 * Math.sin(3.6 * z - 4.5 * x + 0.67 * a)
      const c = color(i % 3 ? 0xfff7e8 : 0xffeabb).multiplyScalar(0.94 + 0.09 * fold + 0.072 * y)
      g.attributes.uv.setXY(k, u + x * 0.183 + 0.035 * y, v - z * 0.131 + 0.04 * y)
      return [
        x * 0.023 * d * amt,
        0.0078 * y + 0.0035 * fold + 0.0032 * z * z,
        z * 0.014 * d + 0.0016 * fold,
        c,
      ]
    })
    mesh(p, g, flesh('curds'), Math.cos(a) * rad, y, Math.sin(a) * rad, [0, a * 1.59, tilt * 0.67])
  }
}
export function food(id, options = {}) {
  const { cuts = 0, total = 4, variant = 0, n = 1, stage = 0 } = options
  const key = [id, cuts, total, variant, n, stage, options.faces].join('/')
  if (foods.has(key)) return foods.get(key).clone()
  const p = group()
  if (cuts) cutFood(p, id, cuts, total)
  else
    switch (id) {
      case 'tomato':
        tomato(p, variant)
        break
      case 'lemon':
        lemon(p, variant)
        break
      case 'onion':
        onion(p, variant)
        break
      case 'garlic':
        garlic(p, variant)
        break
      case 'cloves':
        cloves(p, stage)
        break
      case 'eggs':
        eggs(p, n)
        break
      case 'mozzarella':
        mozzarella(p)
        break
      case 'butter':
        butter(p)
        break
      case 'steak':
        steak(p, stage, options.faces)
        break
      case 'salmon':
        salmon(p, stage)
        break
      case 'scramble':
        curds(p)
        break
      default:
        greens(p, id, variant, false)
    }
  batch(p)
  // Cache compact shared buffers. A dish batch flattens a copy before tinting.
  for (const node of p.children) indexSurface(node.geometry)
  foods.set(key, p)
  return p.clone()
}
export function fullBowl(p, x, y, z, kind = 'tomato', n = 7) {
  const rnd = randomStream(12)
  for (let i = 0; i < n; i++) {
    const a = i * 2.41,
      d = i < 5 ? 0.068 : 0.033
    const obj = food(kind, { variant: i % 4 })
    obj.position.set(x + Math.cos(a) * d, y + (i < 5 ? 0.016 : 0.082), z + Math.sin(a) * d)
    obj.rotation.set(rnd() - 0.5, i, rnd() - 0.5)
    obj.scale.setScalar(0.92)
    p.add(obj)
  }
  shade(p, x, y + 0.001, z, 0.37, 0.37)
}
