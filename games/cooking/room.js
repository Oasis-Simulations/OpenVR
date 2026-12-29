import * as T from 'three'
import {
  PI,
  half,
  group,
  mesh,
  box,
  ball,
  rod,
  cylinder,
  lathe,
  ring,
  paint,
  metal,
  wood,
  ceramic,
  shade,
  sign,
  lettering,
  uv,
  textures,
  batch,
  palette as c,
  randomStream,
} from './geometry.js'
import { plate, bowl, jar, skillet, teaTowel, bottle } from './equipment.js'
import { herbPlant, fullBowl } from './food.js'
import { COUNTER as top } from './layout.js'

const trim = 0xeee2ca,
  wall = 0xf2e7ce
const brass = () => metal(0xd4a051),
  walnut = () => wood(0x96532d)
const worktop = () => paint(0xfffcf3, 'marble')
export function pull(p, x, y, z, l, vertical = false, m = brass(), r = 0.008) {
  const g = group(p, x, y, z, vertical ? [0, 0, half] : null)
  rod(g, m, [-l * 0.5, 0, 0.039], [l * 0.5, 0, 0.039], r, 12)
  for (const s of [-1, 1]) {
    rod(g, m, [s * (l / 2 - 0.016), 0, 0], [s * (l / 2 - 0.016), 0, 0.039], r * 0.74, 10)
    cylinder(g, m, s * (l / 2 - 0.016), 0, 0.005, r * 1.51, 0.009, r * 1.51, 12, [half, 0, 0])
  }
}
function cabinet(p, x, y, z, w, h, drawer = false, col = c.green) {
  const face = paint(col, 'lacquer')
  box(p, face, x, y, z, w - 0.009, h - 0.009, 0.036, 0.005)
  const a = 0.055
  for (const s of [-1, 1]) {
    box(p, face, x + (s * (w - a - 0.008)) / 2, y, z + 0.018, a, h - 0.012, 0.024, 0.004)
    box(p, face, x, y + (s * (h - a - 0.008)) / 2, z + 0.018, w - 0.009 - a * 2, a, 0.024, 0.004)
  }
  if (drawer) pull(p, x, y, z + 0.022, 0.171)
  else pull(p, x, y + h * 0.5 - 0.116, z + 0.025, 0.133)
}
export function cupboards(p, x, z, w, n, rotation = 0, drawers = false) {
  const g = group(p, x, 0, z, rotation)
  box(g, 0x182421, 0, 0.054, -0.051, w, 0.106, 0.63)
  box(g, 0x12443b, 0, 0.5, -0.023, w, 0.783, 0.694)
  box(g, brass(), 0, 0.857, 0.341, w, 0.013, 0.009)
  for (let i = 0; i < n; i++) {
    const mid = w * (i / n - 0.5 + 0.5 / n)
    if (drawers) for (let j = 0; j < 3; j++) cabinet(g, mid, 0.238 + j * 0.251, 0.34, w / n, 0.25, true)
    else cabinet(g, mid, 0.481, 0.339, w / n, 0.748)
  }
  uv(box(g, worktop(), 0, top - 0.031, 0, w + 0.009, 0.062, 0.815, 0.008), w / 2, 0.408, 0.07, 0.11)
  box(g, brass(), 0, top - 0.066, 0.36, w, 0.009, 0.025)
  shade(g, 0, 0.001, 0.2, w * 1.62, 0.83, 0.52)
  return g
}
function tiles(p, w, h, y, colors, seed = 58) {
  const rand = randomStream(seed)
  box(p, 0xaca399, 0, y + h / 2, -0.036, w, h, 0.067)
  const rows = Math.round(h / 0.128),
    cols = Math.round(w / 0.249)
  for (let j = 0; j < rows; j++)
    for (let k = 0; k < cols + (j % 2); k++) {
      const width = w / cols
      const left = Math.max(0, (k - (j % 2) * 0.5) * width),
        right = Math.min(w, (k + 1 - (j % 2) * 0.5) * width)
      const a = (right - left - 0.003) / 2,
        b = (h / rows - 0.003) / 2
      const geo = new T.PlaneGeometry(a * 2, b * 2, 3, 3)
      for (let i = 0; i < 16; i++) {
        const [u, v] = [i % 4, Math.floor(i / 4)]
        geo.attributes.position.setXYZ(
          i,
          [-a, -a + 0.004, a - 0.004, a][u],
          [b, b - 0.004, -b + 0.004, -b][v],
          u > 0 && u < 3 && v > 0 && v < 3 ? 0.003 : 0,
        )
      }
      geo.computeVertexNormals()
      mesh(
        p,
        geo,
        ceramic(colors[Math.floor(rand() * colors.length)]),
        -w / 2 + (left + right) * 0.5,
        y + ((j + 0.5) * h) / rows,
        0.005 + rand() * 0.002,
      )
    }
}
const lightTiles = [0xe8e6d8, 0xe1e3d2, 0xf0ebda, 0xedecdf, 0xdce0ce, 0xeaecdf]
const greenTiles = [0x2f7061, 0x337966, 0x4b8d76, 0x477f72, 0x3e816e]
function windowWall(p, x, y, z, w, h, n, rotation, viewOffset = 0) {
  const g = group(p, x, y, z, rotation)
  const dark = paint(0x25322c, 'lacquer')
  box(g, wood(), 0, -0.055, 0.063, w + 0.28, 0.103, 0.319, 0.009)
  for (let j = 0; j <= n; j++) {
    const thick = j === 0 || j === n ? 0.073 : 0.037
    box(g, dark, (j / n - 0.5) * w, h / 2, 0, thick, h + 0.03, 0.099, 0.005)
  }
  for (const k of [0, 0.626, 1]) box(g, dark, 0, h * k, 0.014, w, k === 0.626 ? 0.034 : 0.066, 0.092, 0.004)
  for (const s of [-1, 1]) {
    box(g, wood(0xffdda2), s * (w / 2 + 0.08), h / 2, 0, 0.104, h + 0.24, 0.169, 0.008)
    box(g, trim, s * (w / 2 - 0.023), h / 2, -0.061, 0.023, h, 0.061)
  }
  const vista = mesh(
    g,
    new T.PlaneGeometry(28, 11.2),
    new T.MeshBasicMaterial({ map: textures.coast, toneMapped: false, color: new T.Color(1.25, 1.25, 1.16) }),
    viewOffset,
    -0.14,
    -7,
  )
  vista.castShadow = false
  for (let j = 1; j < n; j += 2) pull(g, (j / n - 0.5) * w, 0.69, 0.061, 0.124, true)
}
export function plant(p, x, y, z, size = 1, seed = 24, kind = 'basil', col = 0xb85127) {
  const g = group(p, x, y, z)
  g.scale.setScalar(size)
  lathe(
    g,
    paint(col, 'matte'),
    0,
    0,
    0,
    [
      [0, 0],
      [0.064, 0],
      [0.086, 0.13],
      [0.094, 0.13],
      [0.094, 0.161],
      [0.089, 0.163],
      [0.082, 0.16],
      [0.081, 0.114],
    ],
    28,
  )
  ring(g, ceramic(0xe19261), 0, 0.133, 0, 0.091, 0.003)
  cylinder(g, 0x3d2719, 0, 0.145, 0, 0.082, 0.014)
  herbPlant(g, 0, 0.146, 0, 1, seed, kind)
  shade(g, 0, 0, 0, 0.308, 0.316, 0.52)
  return g
}
export function stack(p, x, y, z, r, n) {
  const profile = [
    [0, 0],
    [r * 0.62, 0],
  ]
  for (let i = 0; i < n - 1; i++)
    profile.push(
      [r * 0.96, 0.016 * i + 0.019],
      [r, 0.016 * i + 0.025],
      [r * 0.99, 0.016 * i + 0.03],
      [r * 0.85, 0.016 * i + 0.031],
    )
  profile.push([0, 0.016 * n])
  lathe(p, ceramic(), x, y, z, profile, 24)
  plate(p, x, y + (n - 1) * 0.016, z, r, false, 26)
  shade(p, x, y, z, r * 3.1, r * 3.1, 0.5)
}
function shelf(p, x, y, z, w, type) {
  const g = group(p, x, y, z)
  uv(box(g, wood(0xd08a50), 0, -0.029, 0, w, 0.06, 0.312, 0.009), 0.42, w * 0.71, 0, 0.13, true)
  for (const s of [-1, 1]) {
    const h = (w * 0.5 - 0.143) * s
    box(g, brass(), h, -0.196, -0.132, 0.04, 0.32, 0.032, 0.006)
    box(g, brass(), h, -0.08, 0.009, 0.04, 0.033, 0.287, 0.005)
    rod(g, brass(), [h, -0.283, -0.135], [h, -0.076, 0.096], 0.008)
  }
  if (type === 'plates') {
    stack(g, -w * 0.33, 0, 0, 0.132, 8)
    stack(g, -w * 0.13, 0, 0, 0.114, 5)
    for (let i = 0; i < 4; i++) bowl(g, w * 0.108, 0.023 * i, 0, 0.116, 0.086)
    plant(g, w * 0.337, 0, -0.03, 0.95, 22, 'basil', 0xf2e4cc)
  } else {
    const hues = [0x9b4727, 0xcca456, 0xe6c27a, 0xb44517, 0xe5aa41, 0x4d623a, 0xdfbf80]
    const rng = randomStream(Math.round(w * 100))
    const n = Math.max(3, Math.floor(w / 0.167) - 2)
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * 0.17 - w * 0.5 + 0.02
      const h = 0.151 + rng() * 0.145
      jar(g, x, 0, 0.002, hues[i % 7], h, 0.061)
    }
    for (let i = 0; i < 3; i++)
      bottle(g, i === 1 ? 'searOil' : 'oil', w * 0.5 - 0.088 - i * 0.103, 0, i * 0.046 - 0.044)
  }
  box(g, paint(0xffeeb2, 'glow'), 0, -0.062, 0.053, w - 0.22, 0.009, 0.024, 0.004)
}

function panRack(p, x, y, z, w, n = 4) {
  const rail = group(p, x, y, z)
  rod(rail, brass(), [-w / 2, 0, 0], [w / 2, 0, 0], 0.016, 18)
  for (const s of [-1, 1]) {
    rod(rail, brass(), [s * w * 0.467, 0, 0], [s * w * 0.467, 0, -0.151], 0.013)
    ball(rail, brass(), (s * w) / 2, 0, 0, 0.021)
  }
  for (let i = 0; i < n; i++) {
    const dx = (i / (n - 1) - 0.5) * (w - 0.292)
    ring(rail, metal(), dx, -0.018, 0, 0.035, 0.005, [0, half, 0], 18)
    const t = group(rail, dx, -0.41 + 0.02 * (i % 3), 0, [0, i % 2 ? -0.16 : 0.13, 0.052 * Math.sin(i * 7)])
    const scale = i % 2 ? 0.71 : 0.87
    t.scale.setScalar(scale)
    const pan = skillet(t, 0, 0, 0, false, 0)
    pan.rotation.set(-half, 0, 0)
    if (i === 1) ((pan.rotation.x = half), (pan.rotation.z = PI))
    cylinder(t, metal(i === 2 ? 0xc35825 : 0xbb642f), 0, 0, 0.017, 0.119, 0.039, 0.109, 32, [half, 0, 0])
    ring(t, metal(0xffbf75), 0, 0, 0.036, 0.101, 0.003, [0, 0, 0])
    rod(t, 0x463125, [0, 0.132, 0.011], [0, 0.44 / scale - 0.087, 0], 0.017, 9)
  }
}
function wallBoards(p, x, y, z) {
  for (let i = 0; i < 3; i++) {
    const g = group(p, x + i * 0.189, y, z + i * 0.061, [-0.114 - i * 0.058, 0.063, i === 1 ? -0.118 : 0.06])
    const m = wood([0xffd695, 0xc78f67, 0xf9c784][i])
    const h = [0.43, 0.338, 0.277][i]
    if (i === 2) cylinder(g, m, 0, h * 0.5, 0, h * 0.5, 0.039, h * 0.5, 32, [half, 0, 0])
    else box(g, m, 0, h * 0.5, 0, 0.281, h, 0.038, 0.017)
    box(g, m, 0, h + 0.046, 0, 0.074, 0.152, 0.04, 0.019)
    cylinder(g, 0x644331, 0, h + 0.087, 0.021, 0.013, 0.004, 0.013, 12, [half, 0, 0])
  }
}
function pendant(p, x, y, z, s = 1, shadeCol = 0x26544a) {
  const g = group(p, x, y, z)
  rod(g, 0x30261f, [0, 0.32 * s, 0], [0, 3.51 - y, 0], 0.009, 8)
  g.scale.setScalar(s)
  cylinder(g, brass(), 0, 0.31, 0, 0.037, 0.128, 0.026)
  lathe(
    g,
    metal(shadeCol),
    0,
    0,
    0,
    [
      [0.229, 0],
      [0.224, 0.027],
      [0.202, 0.037],
      [0.201, 0.083],
      [0.18, 0.144],
      [0.142, 0.203],
      [0.072, 0.247],
      [0.055, 0.281],
      [0, 0.281],
    ],
    36,
  )
  ring(g, brass(), 0, 0, 0, 0.226, 0.009)
  cylinder(g, paint(0xffedbe, 'glow'), 0, 0.014, 0, 0.219, 0.002, 0.219, 36)
  ball(g, paint(0xfff3ce, 'glow'), 0, 0.023, 0, 0.064, 0.064, 0.064)
}
function hood(p) {
  const g = group(p, 0.046, 0, -2.903)
  const steel = paint(0xcccacf, 'steel')
  box(g, steel, 0, 2.038, 0, 1.751, 0.161, 1.014, 0.019)
  box(g, 0x343434, 0, 1.95, 0, 1.694, 0.036, 0.923, 0.014)
  box(g, metal(0xd38043), 0, 2.102, 0.512, 1.739, 0.021, 0.015, 0.005)
  box(g, metal(0x3a322c), 0, 1.971, 0.509, 1.715, 0.015, 0.012)
  box(g, paint(0xffdf99, 'glow'), 0, 1.931, 0.344, 1.438, 0.013, 0.07)
  for (let i = 0; i < 37; i++)
    box(g, metal(), -0.787 + i * 0.0438, 1.925, -0.097, 0.024, 0.022, 0.68, 0, [0, 0, -0.39])
  box(g, steel, 0, 2.823, -0.172, 0.857, 1.352, 0.607, 0.022)
  box(g, steel, 0, 2.305, -0.028, 1.39, 0.06, 1.066, 0.019, [-0.58, 0, 0])
  for (const side of [-1, 1])
    box(g, steel, 0.631 * side, 2.334, -0.159, 0.075, 0.633, 0.649, 0.019, [0, 0, side * 0.615])
  for (let i = 0; i < 5; i++)
    ball(
      g,
      i === 3 ? paint(0xffcc61, 'glow') : metal(0x554e40),
      0.512 + i * 0.056,
      2.029,
      0.51,
      0.015,
      0.013,
      0.003,
      8,
    )
  sign(g, lettering('C U C I N A', null, '#302820', 64), 0, 2.04, 0.512, 0.338, 0.074)
  const rail = group(g, 0, 1.644, -0.274)
  rod(rail, brass(), [-0.837, 0, 0], [0.844, 0, 0], 0.013, 18)
  for (const x of [-0.78, 0.78]) rod(rail, brass(), [x, 0, 0], [x, 0, -0.15], 0.012)
  for (const i of [0, 1, 2, 3, 4, 5]) {
    const x = i < 3 ? -0.661 + i * 0.127 : 0.431 + (i - 3) * 0.13
    ring(rail, metal(), x, -0.034, 0, 0.041, 0.006, [0, half, 0], 16)
    rod(rail, metal(), [x, -0.049, 0], [x, -0.277, 0.021], 0.008)
    rod(rail, paint(0x342d26, 'cast'), [x, -0.069, 0], [x, -0.181, 0.01], 0.013)
    if (i % 2 === 0) {
      box(rail, metal(), x, -0.316, 0.026, 0.071, 0.112, 0.012, 0.006)
      for (let k = 0; k < 3; k++) box(rail, 0x252521, x + 0.017 * (k - 1), -0.329, 0.032, 0.006, 0.058, 0.002)
    } else ball(rail, metal(), x, -0.333, 0.019, 0.041, 0.064, 0.023, 14)
  }
}
function makeBackWall(p) {
  box(p, wall, 0, 0.56, -3.405, 8.42, 1.12, 0.13)
  box(p, wall, 0, 3.267, -3.405, 8.42, 0.535, 0.13)
  box(p, wall, -3.106, 2.0, -3.405, 2.21, 2.21, 0.13)
  box(p, wall, 1.703, 2.0, -3.405, 5.061, 2.21, 0.13)
  windowWall(p, -1.427, 1.109, -3.322, 1.185, 1.942, 2, 0, 2.6)
  tiles(group(p, 1.74, 0, -3.323), 5.14, 2.056, 0.91, lightTiles)
  tiles(group(p, -3.494, 0, -3.323), 1.424, 2.038, 0.93, lightTiles)
  cupboards(p, -1.401, -2.774, 1.259, 2)
  cupboards(p, -3.583, -2.774, 0.983, 2)
  cupboards(p, 1.019, -2.774, 0.231, 1, 0, true)
  cupboards(p, 2.924, -2.774, 1.314, 2)
  hood(p)
  wallBoards(p, 2.58, top, -3.178)
  shelf(p, 2.999, 1.958, -3.145, 1.287, 'jars')
  shelf(p, 3.03, 2.46, -3.145, 1.315, 'plates')
  plant(p, -1.633, 1.161, -3.225, 0.88, 31)
  plant(p, -1.222, 1.161, -3.225, 0.74, 82, 'rosemary', 0xeac593)
  plant(p, 3.101, top, -2.948, 0.93, 144)
  stack(p, 0.989, top, -3.102, 0.116, 7)
  for (let i = 0; i < 4; i++)
    jar(p, -0.848 + i * 0.144, top, -3.138, [0x732911, 0xa78138, 0xc99751, 0x587135][i], 0.183, 0.058)
  for (let i = 0; i < 5; i++)
    jar(p, 0.359 + i * 0.14, top, -3.149, [0x785330, 0x8a2417, 0x98773e, 0x526537, 0x813320][i], 0.138, 0.047)
  panRack(p, -3.53, 1.782, -3.149, 1.235, 3)
}
function makeWestWall(p) {
  const g = group(p, -4.18, 0, 0, half)
  box(g, wall, 0, 0.54, -0.064, 6.93, 1.08, 0.13)
  box(g, wall, 0, 3.294, -0.064, 6.93, 0.58, 0.13)
  for (const s of [-1, 1]) box(g, wall, 3.11 * s, 2.08, -0.064, 0.818, 2.141, 0.13)
  windowWall(g, 0, 1.08, 0, 5.394, 1.938, 8, 0, 0)
  cupboards(g, 0, 0.327, 5.421, 9)
  for (const [i, x] of [-2.36, -1.5, -0.4, 0.064, 1.08, 1.907, 2.25].entries())
    plant(
      g,
      x,
      top,
      0.39,
      [1.4, 1, 0.8, 0.95, 1.29, 0.82, 1][i],
      49 + i,
      i % 3 === 0 ? 'rosemary' : 'basil',
      i % 2 ? 0x2c726a : 0xb66a34,
    )
  for (let i = 0; i < 2; i++) {
    const x = [0.6, -1.045][i]
    bowl(g, x, top, 0.485, 0.151, 0.098, i ? 0x317065 : 0xffe2a5)
    fullBowl(g, x, top, 0.485, i ? 'tomato' : 'lemon', 8)
  }
  for (const x of [-2.52, 2.52]) pendant(g, x, 2.259, 0.725, 0.8)
}
function makeSouthWall(p) {
  const g = group(p, 0, 0, 3.434, PI)
  box(g, wall, 0, 1.75, -0.057, 8.4, 3.5, 0.122)
  tiles(g, 8.33, 1.655, 0.88, lightTiles)
  cupboards(g, 0, 0.31, 7.269, 11, 0, true)
  shelf(g, 1.961, 1.728, 0.208, 2.361, 'plates')
  shelf(g, 1.961, 2.276, 0.208, 2.361, 'jars')
  shelf(g, -2.038, 1.726, 0.208, 2.378, 'jars')
  shelf(g, -2.038, 2.256, 0.208, 2.378, 'plates')
  panRack(g, 0, 1.777, 0.16, 1.481, 4)
  wallBoards(g, -1.335, top, 0.191)
  for (const [i, x] of [-2.31, -1.954, 2.386, 2.024, 1.67].entries()) stack(g, x, top, 0.48, 0.145, 3 + i)
  for (const x of [-2.934, -1.745, 1.08, 2.938]) plant(g, x, top, 0.326, 1.16, 49 + x * 13)
  for (let i = 0; i < 6; i++) bottle(g, i % 2 ? 'oil' : 'searOil', -0.326 + i * 0.144, top, 0.224)
  teaTowel(g, 0.392, top, 0.475, 0x974432, 0.11, 0.34, 0.26)
  sign(g, lettering('Cucina', null, '#204834', 106, true), 0, 2.175, 0.063, 1.459, 0.46)
}
function dining(p) {
  const g = group(p, 4.06, 0, 0.45, -half)
  const sage = 0x366b57
  box(g, wall, 0, 2.911, -0.052, 7.83, 1.199, 0.157)
  for (const side of [-1, 1]) {
    const ext = group(g, side * 2.345, 0, 0)
    box(ext, wall, 0, 1.406, -0.052, 2.54, 2.811, 0.157)
    tiles(ext, 2.536, 1.19, 0, greenTiles)
    box(ext, wood(), side * -1.189, 1.69, 0.143, 0.11, 1.47, 0.176, 0.009)
    cupboards(ext, 0, 0.495, 2.45, 4)
    shelf(ext, 0, 1.91, 0.191, 2.105, side < 0 ? 'jars' : 'plates')
    wallBoards(ext, -0.5, top, 0.224)
    plant(ext, 0.566, top, 0.541, 1.03, 145)
  }
  box(g, walnut(), 0, 2.34, 0.052, 2.506, 0.14, 0.26, 0.008)
  box(g, paint(sage, 'lacquer'), 0, 0.49, 0.458, 2.457, 0.98, 0.839, 0.019)
  uv(box(g, worktop(), 0, 0.997, 0.42, 2.576, 0.096, 1.03, 0.011), 1.5, 0.67)
  box(g, brass(), 0, 0.951, 0.939, 2.526, 0.018, 0.01)
  box(g, 0x213730, 0, 0.59, 0.88, 1.143, 0.365, 0.033, 0.01)
  sign(g, lettering('Cucina', null, '#f5d896', 103, true), 0, 0.588, 0.9, 0.951, 0.27)
  for (const s of [-1, 1]) {
    pendant(g, 0.785 * s, 1.874, 0.468, 0.77, 0xc77336)
    box(g, brass(), s * 1.112, 1.64, 0.79, 0.029, 1.201, 0.029, 0.006)
    stack(g, s * 0.88, 1.045, 0.366, 0.132, s < 0 ? 7 : 4)
    bowl(g, s * 0.867, 1.045, 0.666, 0.11, 0.062, s < 0 ? 0xe6c29d : 0x497861)
  }
  box(g, wood(), 0, 2.218, 0.781, 2.32, 0.062, 0.081, 0.007)
  const rng = randomStream(134)
  for (let i = 0; i < 6; i++) {
    const x = i * 0.138 - 0.387
    box(g, 0xe8ddc2, x, 2.132, 0.787, 0.112, 0.151, 0.004, 0.001, [0, 0, 0.125 * (rng() - 0.5)])
    box(g, metal(), x, 2.206, 0.794, 0.038, 0.021, 0.011, 0.003)
    for (let j = 0; j < 6; j++)
      box(g, 0x90755f, x, 2.171 - j * 0.017, 0.791, 0.048 + rng() * 0.032, 0.004, 0.002)
  }
  // The dining room continues beyond the service window.
  box(g, 0x9f6341, 0, 0.01, -2.108, 6, 0.063, 4.67)
  box(g, 0xeabf8c, 0, 2.499, -3.911, 6, 5, 0.128)
  for (let i = -2; i <= 2; i++) {
    box(g, 0x6a4225, i * 1.32, 1.785, -3.82, 0.175, 3.75, 0.33)
    if (i < 2) {
      const x = i * 1.32 + 0.665
      const landscape = mesh(
        g,
        new T.PlaneGeometry(1.107, 1.884),
        new T.MeshBasicMaterial({
          map: textures.coast,
          toneMapped: false,
          color: new T.Color(1.26, 1.14, 0.95),
        }),
        x,
        1.762,
        -3.817,
      )
      uv(landscape, 0.185, 0.796, 0.09 + (i + 2) * 0.185, 0.05)
      for (const k of [-1, 1]) {
        box(g, walnut(), x + k * 0.556, 1.762, -3.74, 0.049, 1.927, 0.096, 0.006)
        box(g, walnut(), x, 1.762 + k * 0.929, -3.74, 1.143, 0.066, 0.097, 0.006)
      }
      box(g, walnut(), x, 2.106, -3.766, 1.112, 0.036, 0.084, 0.004)
      box(g, wood(), x, 0.726, -3.608, 1.24, 0.108, 0.371, 0.022)
    }
    const x = i * 1.169
    cylinder(g, wood(0xc58c61), x, 0.824, -1.97, 0.482, 0.082, 0.482, 28)
    plant(g, x, 0.873, -1.97, 0.791, 9 + i)
    pendant(g, x, 1.898, -1.899, 0.656)
    for (const side of [-1, 1]) {
      const a = group(g, x + side * 0.44, 0, -1.716, side > 0 ? -0.83 : 0.83)
      box(a, paint(0x245745, 'cloth'), 0, 0.775, 0.153, 0.324, 0.37, 0.06, 0.028, [-0.123, 0, 0])
      box(a, wood(), 0, 0.492, 0, 0.347, 0.05, 0.361, 0.019)
      for (const sx of [-1, 1])
        for (const sz of [-1, 1]) box(a, walnut(), sx * 0.146, 0.239, sz * 0.143, 0.025, 0.474, 0.03, 0.006)
    }
  }
}
export function makeRoom(root) {
  const p = group(root)
  const f = uv(box(p, paint(0xd2b9a5, 'stone'), 0, -0.044, 0, 8.42, 0.088, 6.97), 3.7, 3.06)
  f.castShadow = false
  box(p, 0xffefd9, 0, 3.56, 0, 8.42, 0.12, 6.97).castShadow = false
  for (const z of [-2.74, -0.96, 0.96, 2.74]) box(p, walnut(), 0, 3.41, z, 8.4, 0.207, 0.173, 0.014)
  for (const x of [-1.31, 0, 1.31]) pendant(p, x, 2.302, -0.271)
  batch(p)
  // Frustum-cull the four walls (and their smaller props) independently.
  for (const build of [makeBackWall, makeWestWall, makeSouthWall, dining]) {
    const wall = group(p)
    build(wall)
    batch(wall)
  }
  return p
}
