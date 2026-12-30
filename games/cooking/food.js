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
  tube,
  ring,
  slab,
  paint,
  uv,
  batch,
  randomStream,
  shade,
} from './geometry.js'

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
  return geo
}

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
      w = width * (0.015 + Math.pow(Math.max(0, a), 0.74)) * (1.18 - 0.43 * t)
    return [
      s * w * 0.5 + 0.055 * length * t * t,
      length *
        (a * 0.19 -
          t * t * 0.065 -
          (0.15 * s * s - 0.052 * Math.abs(s)) * a +
          0.022 * Math.sin(t * PI * 5) * s),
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
  sculpt(g, (x, y, z, i) => [
    x,
    y,
    z,
    color(base).multiplyScalar(0.63 + (0.55 * z) / length + (i % 5 === 2 ? 0.13 : 0)),
  ])
  mesh(mount, g, paint(base, 'leaf'))
  if (veins) {
    const hue = color(base).lerp(color(0xb8d64e), 0.43)
    const vein = (s, t, b, u, r) => {
      const a = point(t, s),
        d = point(u, b)
      a[1] += 0.00038
      d[1] += 0.00033
      rod(mount, hue, a, d, r, 4, r * 0.74)
    }
    for (let i = 0; i < 7; i++) vein(0, i / 8, 0, (i + 1) / 8, length * 0.0078)
    for (const s of [-1, 1])
      for (let i = 1; i <= 3; i++) vein(0, i * 0.18, s * 0.76, i * 0.18 + 0.177, length * 0.0038)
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
    leaf(stem, 0, 0, 0, r * (0.53 + 0.11 * Math.sin(i * 28)), r * 0.25, 0x507616, [
      -0.08 - (i % 3) * 0.17,
      (i * TAU) / n,
      0.03,
    ])
  rod(stem, 0x456316, [0, -0.003, 0], [0.004, 0.016, -0.003], 0.0034, 7, 0.002)
}
function tomato(p, variant) {
  const rr = 0.051,
    shade = [0xe9240c, 0xd31b08, 0xfc4011, 0xe1270c][variant % 4]
  const g = new T.SphereGeometry(1, 32, 20)
  sculpt(g, (x, y, z) => {
    const f = Math.atan2(z, x)
    const b = 1 + 0.026 * Math.sin(7 * f) * Math.abs(y) + 0.011 * Math.cos(4 * f)
    const c = color(shade).lerp(color(0xff8605), 0.4 * Math.pow(Math.max(y, 0), 6))
    return [
      x * rr * b,
      rr *
        (0.91 * y - 0.181 * Math.pow(Math.max(0, y), 12) + 0.058 * Math.sin(f * 7) * (1 - Math.abs(y)) * y),
      z * rr * b,
      c.multiplyScalar(0.9 + 0.12 * Math.cos(f * 7) + 0.13 * y),
    ]
  })
  mesh(p, g, paint(shade, 'skin'), 0, 0.046, 0)
  const top = group(p, 0, 0.046, 0, variant * 0.89)
  calyx(top, rr)
}
function lemon(p) {
  const g = new T.SphereGeometry(1, 28, 18)
  sculpt(g, (x, y, z) => [
    x * (0.059 + 0.006 * x ** 10),
    y * 0.04,
    z * 0.039,
    color(0xffc60c).lerp(color(0xffed46), Math.max(0, y * 0.52)),
  ])
  mesh(p, g, paint(0xfdd32a, 'rind'), 0, 0.04, 0)
  ball(p, 0x799223, 0.062, 0.04, 0, 0.002, 0.004, 0.004, 8)
}
function onion(p) {
  const g = new T.SphereGeometry(1, 28, 17)
  sculpt(g, (x, y, z) => {
    const a = Math.atan2(x, z)
    const c = color(0x8f2455).lerp(
      color(0xe38898),
      Math.abs(Math.sin(14 * a)) ** 17 * 0.58 + Math.max(0, -y * 0.39),
    )
    return [
      x * 0.049 * (1 - 0.16 * y),
      0.044 * y + 0.018 * Math.max(0, y) ** 14,
      z * 0.049 * (1 - 0.16 * y),
      c,
    ]
  })
  mesh(p, g, paint(0x9d3152, 'skin'), 0, 0.044, 0)
  cylinder(p, 0x78342f, 0, 0.107, 0, 0.007, 0.017, 0.003, 8)
}
function garlic(p) {
  for (let i = 0; i < 8; i++) {
    const g = group(p, 0, 0, 0, i * PI * 0.25)
    ball(
      g,
      paint(i % 2 ? 0xffedce : 0xf3dfc5, 'rind'),
      0,
      0.021,
      0.014,
      0.0095,
      0.021,
      0.015,
      12,
      [-0.32, 0, 0],
    )
  }
  cylinder(p, 0xffe5c9, 0, 0.035, 0, 0.017, 0.041, 0.004, 12)
}
function eggs(p, n) {
  for (let i = 0; i < n; i++) {
    const g = new T.SphereGeometry(1, 18, 14)
    sculpt(g, (x, y, z) => [
      x * EGG_WIDTH * (1 - 0.15 * y),
      y * EGG_HALF,
      z * EGG_WIDTH * (1 - 0.15 * y),
      color([0xf0ba80, 0xd98b50, 0xffdeb2][i % 3]),
    ])
    mesh(p, g, paint(0xf7d6b2, 'rind'), (i - (n - 1) / 2) * 0.0495, EGG_HALF, 0, [0.09 * i, 0, -0.11])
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
      const green = [0x7eab35, 0x5c8526, 0x73952c, 0x7f9532, 0x89af4a][i]
      rod(one, paint(green, 'skin'), [cut ? -0.07 : -0.115, 0, 0], [0.089, 0, 0], 0.00695, 12, 0.0056)
      if (!cut) rod(one, 0xdde2a5, [-0.125, 0, 0], [-0.095, 0, 0], 0.0075, 10, 0.007)
      else {
        rod(one, 0xd8db87, [-0.071, 0, 0], [-0.069, 0, 0], 0.00616, 10)
        for (let j = 0; j < 6; j++)
          ball(one, j % 2 ? 0xb39444 : 0x515d1b, rnd() * 0.14 - 0.065, 0.006, 0, 0.0031, 0.00061, 0.0028, 7)
      }
      for (let j = 0; j < 6; j++) {
        const spur = group(one, -0.042 + j * 0.022, 0, 0, [i + j * 2.4, 0, 0])
        ball(spur, 0x4e7724, 0, 0.006, 0, 0.006, 0.002, 0.0034, 7, [0, 0, 0.17])
      }
      ball(one, 0x577629, 0.097, 0, 0, 0.021, 0.008, 0.008, 10)
      for (let j = 0; j < 9; j++) {
        const a = j * 2.4
        const m = group(one, 0.082 + j * 0.0032, 0, 0, [a, 0, 0])
        ball(m, j % 3 ? 0x7b9e44 : 0x514425, 0, 0.006, 0, 0.008, 0.003, 0.0038, 7, [0, 0, 0.24])
      }
    }
  } else if (kind === 'chives') {
    for (let i = 0; i < 20; i++) {
      const z = (rnd() - 0.5) * 0.038,
        y = rnd() * 0.016 + 0.003
      rod(
        p,
        [0x5d952a, 0x337924, 0x6e9f32][i % 3],
        [-0.08 - rnd() * 0.024, y, z],
        [0.091 + rnd() * 0.011, y + rnd() * 0.012, z + 0.022 * (rnd() - 0.5)],
        0.002,
        6,
        0.001,
      )
    }
  } else {
    for (let i = 0; i < 2; i++) {
      const a = group(p, 0, 0.01, 0.013 * i, 0.12 * i)
      rod(a, 0x846128, [-0.075, 0, 0], [0.057, 0.012, 0], 0.0016, 5)
      for (let k = 0; k < 51; k++) {
        const u = k / 51,
          t = k * 2.41,
          b = -0.061 + u * 0.115
        rod(
          a,
          [0x405b1d, 0x587e38, 0x4c7c3d][k % 3],
          [b, u * 0.012, 0],
          [b + 0.023, u * 0.012 + 0.013 * Math.sin(t), 0.02 * Math.cos(t)],
          0.0027,
          4,
          0.00004,
        )
      }
    }
  }
}

export function slice(p, kind, x, y, z, rot, r = 0.044, h = 0.01) {
  const obj = group(p, x, y, z, rot)
  const cheese = kind === 'mozzarella',
    citron = kind === 'lemon'
  const m = cheese ? paint(0xfff2d4, 'rind') : citron ? paint(0xffc402, 'rind') : paint(0xdf1e0a, 'skin')
  cylinder(obj, m, 0, h / 2, 0, r, h, r, 36)
  if (!cheese) {
    cylinder(
      obj,
      paint(citron ? 0xfff7cd : 0xff5945, 'skin'),
      0,
      h / 2,
      0,
      r * 0.941,
      h + 0.0003,
      r * 0.941,
      36,
    )
    const radius = r * (citron ? 0.832 : 0.908)
    for (const side of [-1, 1]) {
      const surface = new T.CircleGeometry(radius, 36)
      const name = citron ? 'lemon' : 'tomato'
      mesh(obj, surface, paint(0xffffff, name), 0, h / 2 + side * (h / 2 + 0.0003), 0, [-side * half, 0, 0])
    }
  } else {
    ring(obj, 0xfff8e6, 0, h - 0.001, 0, r - 0.001, 0.0016)
  }
  return obj
}
function cutFood(p, id, cuts, count) {
  const t = cuts / count
  if (['tomato', 'mozzarella', 'lemon'].includes(id)) {
    const r = id === 'lemon' ? 0.039 : 0.046
    const n = count + 1
    // Rounds fall open one at a time. The unsliced part stays beside the guide.
    for (let i = 0; i < cuts; i++) {
      slice(
        p,
        id,
        -0.086 + i * 0.032,
        0.006 + i * 0.003,
        0,
        [0.02, i * 1.21, 0.23],
        r * (i === 0 ? 0.85 : 1),
        0.011,
      )
    }
    if (t < 1) {
      const rest = group(p, 0.036 + 0.031 * t, 0, 0)
      rest.scale.x = 1 - t * 0.72
      if (id === 'tomato') tomato(rest, 0)
      else if (id === 'lemon') lemon(rest)
      else ball(rest, 0xfff4dd, 0, 0.043, 0, 0.051, 0.044, 0.046, 24)
      slice(rest, id, -r * 0.72, 0.045, 0, [0, 0, half], r * 0.87, 0.01)
    } else slice(p, id, -0.086 + (n - 1) * 0.032, 0.007 + cuts * 0.003, 0, [0.012, 0.4, 0.22], r * 0.84, 0.01)
  } else if (id === 'asparagus') greens(p, id, 0, true)
  else {
    if (t < 1) {
      const rest = group(p, 0.032, 0, 0)
      rest.scale.x = 1 - 0.71 * t
      if (id === 'onion') onion(rest)
      else if (id === 'garlic') garlic(rest)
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
    const h = rnd() * 0.01 * (1 - b / r)
    const dx = x + b * Math.cos(a),
      dz = z + b * Math.sin(a)
    if (id === 'chives')
      cylinder(p, [0x428915, 0x21651f, 0x619739][i % 3], dx, y + 0.003 + h, dz, 0.0026, 0.005, 0.0024, 6, [
        i * 0.7,
        a,
        0,
      ])
    else {
      const size = { onion: 0.012, garlic: 0.007, tomato: 0.02 }[id]
      const col = {
        onion: i % 4 === 0 ? 0x9b3658 : 0xffead5,
        garlic: 0xfce7ae,
        tomato: i % 3 ? 0xe12e11 : 0xff561b,
      }[id]
      box(p, col, dx, y + size * 0.4 + h, dz, size, size * 0.78, size * (0.83 + rnd() * 0.46), 0, [
        rnd() * 0.51,
        a,
        rnd() * 0.4,
      ])
    }
  }
}
function steak(p, stage, faces) {
  // Independent upper and lower surfaces let one side brown while the
  // other stays raw. The perimeter tapers toward the lean end of the strip.
  const fold = (n, e) => (Math.abs(n) < 1e-6 ? 0 : Math.sign(n) * Math.abs(n) ** e)
  for (const upper of [true, false]) {
    const side = upper ? 1 : 0,
      done = faces?.[side]
    const browned = faces ? done >= 1 : stage > 1 || (stage === 1 && !upper)
    const g = new T.SphereGeometry(1, 76, 20, 0, TAU, upper ? 0 : half, half)
    const map = g.attributes.uv
    sculpt(g, (x, y, z, i) => {
      const a = fold(x, 0.52),
        b = fold(z, 0.56),
        c = fold(y, 0.34)
      const grain =
        0.00094 * Math.sin(17 * a + 10 * b) +
        0.00079 * Math.sin(23 * b - 7 * a) +
        0.00051 * Math.sin(49 * a - 9 * b)
      const dx = a * (0.113 - 0.004 * b + 0.004 * Math.sin(6 * b)) + grain
      const dz = b * (0.058 - 0.008 * a + 0.004 * Math.cos(6 * a)) + 0.005 * a * a + grain
      const top = 0.0173 + 0.00168 * Math.cos(3 * a + b * 4) + grain * 0.76
      const tint = color(browned ? (stage > 2 ? 0x966745 : 0xf4c8a0) : 0xffe6dc)
      tint.multiplyScalar(0.59 + 0.42 * Math.abs(c) + grain * 44)
      if (done > 1) {
        const fleck = 0.48 + 0.25 * Math.sin(12 * a + 3 * b) + 0.23 * Math.cos(24 * b - 23 * a)
        tint.multiplyScalar(Math.max(0.019, 1 - (done - 1) * (0.29 + 0.17 * fleck)))
      }
      map.setXY(i, 0.49 + dx * 3.68, 0.5 + dz * 5.82 + y * 0.043)
      return [dx, 0.019 + c * top, dz, tint]
    })
    mesh(p, g, paint(0xffffff, browned ? 'crust' : 'beef'))
  }
  // A narrow, irregular fat cap takes color along the edge.
  const edge = [
    [-0.109, 0.014, 0.026],
    [-0.093, 0.024, 0.055],
    [-0.06, 0.025, 0.065],
    [-0.03, 0.023, 0.068],
    [0.004, 0.026, 0.066],
    [0.041, 0.021, 0.057],
    [0.073, 0.024, 0.052],
    [0.097, 0.019, 0.041],
  ]
  tube(p, paint(stage > 1 ? 0x9a4b21 : stage ? 0xc7844e : 0xe7bc99, 'rind'), edge, 0.0053, 8, 46)
  if (stage) {
    const rng = randomStream(572)
    for (let n = 0; n < 32; n++) {
      const x = rng() * 0.162 - 0.079
      const z = 0.058 - 0.065 * x + 0.004 * Math.cos(x * 49)
      ball(
        p,
        n % 4 ? 0x71361a : 0xb77136,
        x,
        0.025 + rng() * 0.006,
        z,
        0.004 + rng() * 0.003,
        0.0024,
        0.004,
        7,
      )
    }
  }
}
function salmon(p, stage) {
  const geometry = new T.BoxGeometry(2, 2, 2, 34, 6, 20)
  const material = stage ? 'roast' : 'fillet'
  const uvs = geometry.attributes.uv
  const outline = (x, z) => [
    0.085 * x + 0.008 * z - 0.0021 * Math.cos(z * 5) - 0.005 * x * Math.pow(z, 4),
    0.048 * z * (1 - 0.095 * x - 0.097 * x ** 2) + 0.0027 * Math.sin(5 * x),
  ]
  sculpt(geometry, (x, y, z, i) => {
    const [dx, dz] = outline(x, z)
    const top = 0.033 + 0.011 * (1 - z * z) - 0.004 * (x + 0.22) + 0.0013 * Math.sin(x * 31 - z * z * 6.45)
    const round = 0.0058 * (z ** 8 + x ** 12)
    const t = (y + 1) * 0.5
    const tint = color(stage === 1 ? 0xf9bea2 : stage ? 0xffe9ce : 0xffe8de).multiplyScalar(0.68 + t * 0.48)
    // The texture runs around the flanks of the fillet, following its taper.
    uvs.setXY(i, 0.5 + z * (0.36 + 0.116 * (1 - t)), 0.5 + x * (0.436 + 0.055 * (1 - t)))
    return [dx * (1 - 0.029 * y * y), 0.004 + t * (top - round), dz * (1 - 0.064 * y * y), tint]
  })
  mesh(p, geometry, paint(0xffffff, material))
  const skin = []
  for (const side of [-1, 1])
    for (let i = 0; i <= 12; i++) {
      const x = (i / 6 - 1) * side
      skin.push(outline(x, side * 0.961))
    }
  slab(p, paint(stage ? 0x64432e : 0x5c6166, 'rind'), skin, 0.0032, 0.0004, 0, 0.003, 0, [half, 0, 0])
  if (stage) {
    const rnd = randomStream(431)
    for (let i = 0; i < 38; i++) {
      const x = rnd() - 0.5,
        z = rnd() - 0.5
      ball(
        p,
        i % 3 ? 0xfbc788 : 0x522a1c,
        x * 0.142,
        0.048 - 0.045 * z * z - 0.005 * x,
        z * 0.085,
        0.0016,
        0.0011,
        0.001,
        6,
      )
    }
  }
}
export function curds(p, amount = 1, r = 0.09, seed = 37) {
  const rnd = randomStream(seed)
  for (let i = 0; i < Math.ceil(69 * amount); i++) {
    const a = 2.4 * i,
      rad = r * Math.sqrt(rnd())
    const g = new T.SphereGeometry(1, 11, 7)
    const amt = 0.8 + rnd() * 0.45
    sculpt(g, (x, y, z) => {
      const curl = Math.sin((x + z) * 6 + a)
      const k = 0.93 + 0.126 * curl
      return [
        x * 0.023 * k * amt,
        (y + 0.27 * curl) * 0.0101,
        z * 0.013 * k,
        color(i % 3 ? 0xfff4dc : 0xffe7ba),
      ]
    })
    const obj = mesh(
      p,
      g,
      paint(0xffffff, 'curds'),
      Math.cos(a) * rad,
      0.01 + rnd() * 0.029 * (1 - rad / r),
      Math.sin(a) * rad,
      [0, a, rnd() - 0.5],
    )
    uv(obj, 0.37, 0.37, rnd() * 0.6, rnd() * 0.6)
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
        lemon(p)
        break
      case 'onion':
        onion(p)
        break
      case 'garlic':
        garlic(p)
        break
      case 'cloves':
        for (let i = 0; i < (stage ? 2 : 3); i++) {
          const x = (i - (stage ? 0.5 : 1)) * 0.019
          ball(p, stage ? 0xba732d : 0xffe9b4, x, 0.008, 0, 0.009, 0.008, 0.016, 10, [0.12, i * 0.82, 0])
          if (stage) ball(p, 0x8d4821, x, 0.015, 0, 0.004, 0.001, 0.009, 8, [0.12, i * 0.82, 0])
        }
        break
      case 'eggs':
        eggs(p, n)
        break
      case 'mozzarella':
        ball(p, paint(0xfff4d9, 'rind'), 0, 0.042, 0, 0.049, 0.044, 0.048, 28)
        break
      case 'butter':
        box(p, 0xffdc69, 0, 0.013, 0, 0.061, 0.026, 0.038, 0.003)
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
