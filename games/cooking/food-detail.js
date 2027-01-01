import * as T from 'three'
import { mesh, paint, randomStream, TAU } from './geometry.js'

const { sin, cos, abs, max } = Math
const color = (c) => new T.Color(c)

// A grid or a stack of closed rings. A single vertex closes a pole so that
// highlights are continuous and no zero-area triangles enter the batch.
export function surface(cols, rows, sample, { loop, start, end, flip } = {}) {
  const xyz = [],
    rgb = [],
    uv = [],
    faces = []
  let prev
  for (let j = 0; j <= rows; j++) {
    const pole = (j === 0 && start) || (j === rows && end)
    const row = []
    for (let i = 0; i <= cols; i++) {
      if (i && (pole || (loop && i === cols))) row.push(row[0])
      else {
        const [x, y, z, c, u = i / cols, v = j / rows] = sample(i, j)
        row.push(xyz.length / 3)
        xyz.push(x, y, z)
        rgb.push(c.r, c.g, c.b)
        uv.push(u, v)
      }
      if (!i || !j) continue
      const a = prev[i - 1],
        b = prev[i],
        c = row[i - 1],
        d = row[i]
      // On an open grid, run the diagonal into each corner. Otherwise a
      // triangle lies entirely on the shared rim of the two steak faces.
      if (!loop && ((i === 1 && j === 1) || (i === cols && j === rows))) {
        faces.push(a, flip ? d : b, flip ? b : d, a, flip ? c : d, flip ? d : c)
      } else {
        if (a !== b) faces.push(a, flip ? c : b, flip ? b : c)
        if (c !== d) faces.push(d, flip ? b : c, flip ? c : b)
      }
    }
    prev = row
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(rgb, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(faces)
  g.computeVertexNormals()
  return g
}

function detailMap(data, n) {
  const tex = new T.DataTexture(new Uint8Array(data.buffer), n, n)
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.magFilter = T.LinearFilter
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.colorSpace = T.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

// Wavy fibres and shallow pits break up large highlights on fresh curd and fat.
function fibres() {
  const n = 128,
    data = new Uint8ClampedArray(n * n * 4),
    rnd = randomStream(382)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = (x * TAU) / n,
        v = (y * TAU) / n
      const curl = sin(u + 2 * v) + 0.4 * cos(3 * u - 2 * v)
      const line = (0.5 + 0.5 * cos(18 * v + 2 * u + curl * 4)) ** 4
      const value = 253 - 5 * rnd() - line * (3 + 3 * curl) - 1.8 * cos(3 * u + v)
      const k = 4 * (y * n + x)
      data[k] = data[k + 1] = data[k + 2] = value
      data[k + 3] = 255
    }
  for (let i = 0; i < 57; i++) {
    const x = Math.floor(rnd() * n),
      y = Math.floor(rnd() * n),
      r = 0.85 + 1.7 * rnd()
    for (let a = -3; a <= 3; a++)
      for (let b = -3; b <= 3; b++) {
        const depth = max(0, 1 - ((a - 0.51 * b) ** 2 + 1.76 * b * b) / (r * r))
        const k = 4 * (((y + b + n) % n) * n + ((x + a + n) % n))
        data[k] -= 22 * depth
        data[k + 1] -= 30 * depth
        data[k + 2] -= 40 * depth
      }
  }
  return detailMap(data, n)
}

// The UV grid follows the curl and taper of the blade. Painted capillaries
// continue from the raised veins without adding geometry to the herb beds.
function veins() {
  const n = 128,
    data = new Uint8ClampedArray(n * n * 4),
    rnd = randomStream(904)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const s = abs((2 * x + 1) / n - 1),
        t = (y + 0.5) / n
      const a = (t - 0.125 - 0.25 * s - 0.047 * s ** 3) * 4
      const dist = abs(a - Math.round(a))
      const rib = max(0, 1 - dist * 17) * (1 - 0.69 * s)
      const secondary = max(0, 1 - abs(s * 7 - Math.round(s * 7) - dist * 0.58) * 10)
      const value = 235 - 12 * cos(TAU * a) + 6 * secondary + rnd() * 7 - 14 * s
      const k = 4 * (y * n + x)
      data[k] = value + 64 * rib
      data[k + 1] = value + 46 * rib
      data[k + 2] = value - 12 * rib
      data[k + 3] = 255
    }
  return detailMap(data, n)
}

// Stagger the edges of the scales. This is visible when lifting the fish
// from its tray, where the thin strip of skin turns under the belly.
function scales() {
  const n = 64,
    data = new Uint8ClampedArray(n * n * 4),
    rnd = randomStream(297)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const row = Math.floor(y / 8)
      const u = ((x + 4 * (row % 2)) % 8) / 8 - 0.5
      const lip = (y / 8 + 1.35 * u * u) % 1
      const value = 211 + rnd() * 22 + 14 * cos(TAU * lip) - 37 * lip ** 9
      const k = 4 * (y * n + x)
      data[k] = data[k + 1] = data[k + 2] = value
      data[k + 3] = 255
    }
  return detailMap(data, n)
}

// Reuse each food map for fine relief under the room lights, leaving the
// kitchen's shared paints untouched.
const finishes = new Map()
export function flesh(name) {
  if (!finishes.has(name)) {
    const [roughness, scale] = {
      beef: [0.32, 0.00043],
      crust: [0.31, 0.0011],
      fillet: [0.27, 0.00047],
      roast: [0.35, 0.00088],
      tomato: [0.235, 0.00038],
      lemon: [0.26, 0.00036],
      curds: [0.3, 0.0005],
      fibres: [0.305, 0.00062],
      leaf: [0.38, 0],
      scales: [0.34, 0.00035],
    }[name]
    const makeMap = { fibres, leaf: veins, scales }[name]
    const m = paint(0xffffff, makeMap && name !== 'leaf' ? 'skin' : name).clone()
    m.userData.finish = name
    if (makeMap) m.map = makeMap()
    if (name === 'scales') m.metalness = 0.16
    m.roughness = roughness
    m.bumpMap = scale ? m.map : null
    m.bumpScale = scale
    finishes.set(name, m)
  }
  return finishes.get(name)
}

// Concentrate samples at the rolled edge of the cut. Both sides of the
// strip end on the same outline, at the 19 mm turning pivot.
const along = [-1, -0.998, -0.977, ...Array.from({ length: 39 }, (_, i) => (i - 19) * 0.049), 0.977, 0.998, 1]
const across = [-1, -0.997, -0.974, ...Array.from({ length: 22 }, (_, i) => -0.92 + i * 0.08)]
const fat = [0, 0.16, 0.52, 0.79, 0.95, 0.989, 0.999, 1]

export function steak(p, stage, faces) {
  for (const side of [-1, 1]) {
    const upper = side > 0
    const done = faces ? faces[+upper] : stage > 2 ? stage : Number(stage > 1 || (stage === 1 && !upper))
    // The seam runs into the meat at the thick end. Share its coordinates
    // between lean tissue and the cap, including after one side has seared.
    function point(i, j, cap) {
      const u = along[i]
      const seam = 0.83 + 0.042 * u + 0.033 * sin(6 * u + 1) + 0.016 * cos(21 * u)
      const v = cap ? seam + (1 - seam) * fat[j] : j === across.length ? seam : across[j]
      const wave = sin(11 * u + 7 * v) + 0.66 * sin(17 * v - 9 * u) + 0.39 * cos(38 * u + 11 * v)
      const ripple = 0.0011 * wave * (1 - 0.58 * u ** 4 - 0.28 * v ** 4)
      const x = u * (0.114 - 0.016 * v * v + 0.0027 * sin(5 * v)) + 0.003 * v + ripple
      const z =
        v * (0.062 - 0.007 * u - 0.011 * u * u - 0.004 * u ** 4 + 0.0022 * cos(8 * u)) +
        0.004 * u * u +
        ripple
      const roll = ((1 - u ** 14) * (1 - v ** 10)) ** 0.32
      const grain = sin(41 * u + 8 * v) * cos(23 * v - 7 * u + side * roll)
      const seamDip = 0.0012 * max(0, 1 - abs(v - seam) * 13)
      const thickness =
        0.0178 - 0.00065 * u + 0.00072 * cos(4 * u + 3 * v) + 0.00047 * wave + 0.00052 * grain - seamDip
      const y = 0.019 + side * roll * Math.min(0.019, thickness)
      let tint
      if (cap) {
        // Pink connective tissue shows through the raw fat. Butter takes
        // the raised lobes from gold to a mottled deep brown during searing.
        const streak = 0.5 + 0.17 * wave + 0.14 * grain
        tint = done
          ? color(0xffcd9d)
              .lerp(color(0xfff4d5), streak)
              .multiplyScalar(1.25 + streak)
          : color(0xd79581).lerp(color(0xfff6df), streak)
        if (!j) tint.multiplyScalar(0.64)
      } else tint = color(done ? 0xffe7cd : 0xfff4ef)
      tint.multiplyScalar(0.64 + 0.36 * roll + 0.047 * wave + 0.051 * grain)
      if (done > 1) {
        const patch = 0.31 + 0.058 * wave + 0.043 * sin(28 * u - 13 * v)
        tint.multiplyScalar(max(0.018, 1 - (done - 1) * patch))
      }
      // Let the map continue down the flanks instead of stretching the
      // outermost texels vertically. The two faces have different grain.
      const s = 0.5 + x * 3.67 + u * (1 - roll) * 0.063 + side * roll * 0.021
      const t = 0.5 - z * 5.9 - v * (1 - roll) * 0.06 + side * roll * 0.038
      return [x, y, z, tint, s, t]
    }
    for (const cap of [false, true]) {
      const rows = cap ? fat.length - 1 : across.length
      const geo = surface(along.length - 1, rows, (i, j) => point(i, j, cap), { flip: upper })
      mesh(p, geo, flesh(done ? 'crust' : cap ? 'fibres' : 'beef'))
    }
  }
}

// Across the fillet the tall loin rolls down to a thinner, pale belly flap.
// The cross section continues round the skin, so it also reads from below
// when picked up. The cooked flakes open slightly at the curved fat lines.
export function salmon(p, stage) {
  const cooked = stage >= 2,
    nx = 40,
    nz = 18
  const finish = flesh(cooked ? 'roast' : 'fillet')
  function section(u, v, t) {
    const spine = abs(v + 0.4 - 0.054 * sin(3 * u))
    const bend = spine - 2 * max(0, v - 0.44)
    const phase = 2.95 * u + 1.19 * bend + 0.065 * sin(9 * u + 3 * v)
    const fold = cos(TAU * (phase + 0.38 * (1 - t)))
    const split = (0.5 + fold * 0.5) ** 4
    const belly = max(0, v)
    const dome = 0.042 - 0.0043 * u - 0.01 * v * v - 0.011 * belly * belly
    const top = dome - 0.0038 * u ** 8 + 0.00074 * sin(14 * v + 5 * u)
    const curl = 1 - 0.037 * t ** 5 - 0.028 * (1 - t) ** 4
    const x = (0.085 * u - 0.005 * u * v ** 6) * curl + 0.0078 * v - 0.0019 * cos(5 * v)
    const z = (0.048 * v * (1 - 0.105 * u - 0.099 * u * u) + 0.0025 * sin(5 * u)) * curl
    const y = 0.004 + t * (top - (cooked ? 0.0022 : 0.00088) * split)
    return [x, y, z, split, fold]
  }
  const top = surface(
    nx,
    nz,
    (i, j) => {
      const u = (2 * i) / nx - 1,
        v = (2 * j) / nz - 1
      const [x, y, z, split, fold] = section(u, v, 1)
      const tint = stage === 1 ? new T.Color(1.03, 1.6, 2.27) : color(cooked ? 0xffedd2 : 0xfff1ed)
      tint.multiplyScalar(1.03 + 0.043 * fold - 0.17 * split - 0.095 * (u ** 8 + v ** 8))
      return [x, y, z, tint, 0.5 + 0.372 * v, 0.5 + 0.434 * u + 0.012 * sin(6 * v + 2 * u)]
    },
    { flip: true },
  )
  mesh(p, top, finish)

  // The flanks continue the grain of the loin. At the two knife cuts
  // expose shorter stacked muscle bands, each with its own UV seam.
  const boundary = []
  const levels = [1, 0.94, 0.84, 0.72, 0.59, 0.48, 0.35, 0.22, 0.13, 0.07, 0]
  const sides = stage ? flesh('roast') : finish
  for (const side of [1, -1]) {
    for (const end of [false, true]) {
      const n = end ? nz : nx
      const wall = surface(n, levels.length - 1, (i, j) => {
        const k = side * ((2 * i) / n - 1)
        const u = end ? side : k,
          v = end ? k : -side,
          t = levels[j]
        if (j === 0 && i < n) boundary.push([u, v])
        const [x, y, z, split] = section(u, v, t)
        const band = end ? (0.5 + 0.5 * cos(TAU * (3.8 * t + v * v - 0.29 * v))) ** 3 : split
        const seam = max(0, 1 - t * 9)
        const white = band * 0.45 + seam * 0.22 + (1 - t) * (stage ? 0.31 : 0.09)
        const c = new T.Color(1.05 + white * 0.16, 1.08 + white * 1.49, 1.2 + white * 2.15)
        c.multiplyScalar(0.87 + 0.13 * t - 0.15 * seam)
        const s = end ? 0.31 + v * 0.185 : 0.5 + v * (0.18 + 0.192 * t)
        const q = end ? 0.49 + 0.47 * (t - 0.5) + 0.12 * v : 0.5 + u * 0.434 + 0.012 * sin(6 * v + 2 * u)
        return [x, y, z, c, s, q]
      })
      mesh(p, wall, sides)
    }
  }
  const skin = surface(
    boundary.length,
    4,
    (i, j) => {
      const [u, v] = boundary[i]
      const [dx, , dz] = section(u, v, 0)
      const k = [1, 1.002, 0.982, 0.89, 0][j]
      const x = dx * k,
        z = dz * k
      const fleck =
        j < 2
          ? 0.49 + 0.27 * sin(i * 5 + j) + 0.21 * cos(i * 1.8)
          : 0.44 + z * 7 + 0.046 * sin(42 * x + 16 * z)
      const c = stage
        ? color(0x593523).lerp(color(0xbe804a), fleck)
        : color(0x273339).lerp(color(0xc0d2cb), fleck)
      return [x, j === 0 ? 0.004 : j === 1 ? 0.0028 : 0.0006, z, c, 23 * x, 23 * z]
    },
    { loop: true, end: true },
  )
  mesh(p, skin, flesh('scales'))
}
