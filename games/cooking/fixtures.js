import * as T from 'three'
import {
  PI,
  TAU,
  half,
  group,
  box,
  ball,
  rod,
  cylinder,
  lathe,
  ring,
  tube,
  paint,
  metal,
  wood,
  ceramic,
  shade,
  sign,
  lettering,
  uv,
  batch,
  palette as c,
  randomStream,
  canvasTexture,
} from './geometry.js'
import { bowl, jar, cuttingBoard, teaTowel, tray, utensil } from './equipment.js'
import { food } from './food.js'
import { pull, stack, plant } from './room.js'
import { COUNTER as top, mounts, wells } from './layout.js'

const steel = () => paint(0xc3c8cb, 'steel'),
  chrome = () => paint(0xe3e8e9, 'chrome')
function basin(p, x, z) {
  const g = group(p, x, top, z)
  const steelSink = steel()
  box(g, steelSink, 0, -0.176, 0, 0.545, 0.022, 0.427, 0.01)
  for (const s of [-1, 1]) {
    box(g, steelSink, s * 0.264, -0.09, 0, 0.016, 0.183, 0.425, 0.008)
    box(g, steelSink, 0, -0.09, s * 0.204, 0.543, 0.185, 0.02, 0.008)
    box(g, steelSink, s * 0.265, 0, 0, 0.031, 0.01, 0.438, 0.004)
    box(g, steelSink, 0, 0, s * 0.207, 0.559, 0.01, 0.027, 0.004)
  }
  shade(g, 0, -0.164, 0, 0.661, 0.52, 0.67)
  cylinder(g, 0x362d2a, 0, -0.162, 0, 0.048, 0.005)
  ring(g, chrome(), 0, -0.16, 0, 0.047, 0.007)
  for (let i = 0; i < 8; i++)
    rod(
      g,
      metal(),
      [0, -0.155, 0],
      [Math.cos((i * PI) / 4) * 0.042, -0.155, Math.sin((i * PI) / 4) * 0.042],
      0.002,
      5,
    )
  cylinder(g, chrome(), 0, 0.033, -0.26, 0.033, 0.065)
  ring(g, metal(), 0, 0.019, -0.26, 0.031, 0.004)
  tube(
    g,
    chrome(),
    [
      [0, 0.043, -0.26],
      [0, 0.27, -0.26],
      [0, 0.358, -0.21],
      [0, 0.363, -0.096],
      [0, 0.319, -0.019],
      [0, 0.252, 0],
    ],
    0.015,
    14,
    33,
  )
  cylinder(g, metal(), 0, 0.244, 0, 0.024, 0.074, 0.021)
  cylinder(g, 0x383734, 0, 0.207, 0, 0.021, 0.006)
  rod(g, metal(), [0, 0.041, -0.26], [0.059, 0.041, -0.26], 0.018, 16)
  box(g, chrome(), 0.062, 0.102, -0.26, 0.017, 0.135, 0.022, 0.006, [0, 0, -0.12])
  const soap = group(g, 0.354, 0, -0.074)
  lathe(soap, paint(0x458076, 'ceramic'), 0, 0, 0, [
    [0, 0],
    [0.043, 0.002],
    [0.044, 0.109],
    [0.029, 0.124],
    [0.018, 0.129],
    [0.018, 0.144],
    [0, 0.144],
  ])
  cylinder(soap, chrome(), 0, 0.15, 0, 0.018, 0.024)
  box(soap, chrome(), -0.019, 0.17, 0, 0.06, 0.01, 0.017, 0.004)
  sign(soap, lettering('SOAP', '#fcf5db', '#365949', 91), 0, 0.07, 0.044, 0.061, 0.034)
  shade(soap, 0, 0, 0, 0.144, 0.144)
  for (let i = 0; i < 7; i++) box(g, steelSink, -0.31 - i * 0.018, 0, 0, 0.008, 0.006, 0.376, 0.002)
}
function well(p, id, stock) {
  const { x, z } = mounts[id]
  const g = group(p, x, top, z)
  const w = 0.211,
    d = 0.251
  box(g, metal(0x393534), 0, -0.031, 0, w, 0.014, d, 0.006)
  shade(g, 0, -0.043, 0, 0.286, 0.317, 0.69)
  for (const s of [-1, 1]) {
    box(g, steel(), s * 0.097, -0.021, 0, 0.012, 0.063, d - 0.01, 0.005, [0, 0, -s * 0.075])
    box(g, steel(), 0, -0.021, s * 0.116, w - 0.012, 0.063, 0.013, 0.005, [s * 0.075, 0, 0])
    box(g, chrome(), s * 0.101, 0.007, 0, 0.014, 0.008, d, 0.004)
    box(g, chrome(), 0, 0.007, s * 0.12, w, 0.008, 0.014, 0.004)
  }
  // Bulbs and greens here are stock. Pulling from the well creates a
  // single measured portion and leaves the other produce in place.
  const n = { onion: 5, tomato: 5, basil: 6, lemon: 4, garlic: 10 }[id]
  const rnd = randomStream(id.length)
  for (let i = 0; i < n; i++) {
    const item = food(id, { variant: i % 4 })
    const dx = (i % 2 ? 1 : -1) * 0.046,
      dz = i % 4 < 2 ? -0.055 : 0.054
    if (i < 4) item.position.set(dx, -0.029, dz)
    else
      item.position.set(
        (rnd() - 0.5) * 0.089,
        id === 'garlic' ? 0.007 : id === 'basil' ? 0.001 : 0.023,
        (rnd() - 0.5) * 0.116,
      )
    if (id === 'onion') {
      item.position.y = i < 4 ? -0.026 : 0.021
      item.rotation.z = 0
      item.scale.setScalar(0.935)
    }
    if (id === 'garlic')
      item.position.set(((i % 3) - 1) * 0.057, i < 9 ? -0.019 : 0.019, Math.floor((i % 9) / 3 - 1) * 0.065)
    if (id === 'lemon') item.rotation.z = 0.15
    item.rotateY(id === 'lemon' ? half : rnd() * TAU)
    if (id === 'tomato' || id === 'onion') item.rotation.z = (rnd() - 0.5) * 1.06
    if (i === n - 1) {
      // The top portion leaves the bin when the player takes it.
      item.position.add(g.position)
      stock[id] = item
    } else g.add(item)
  }
}
function island(root, stock) {
  const p = group(root)
  box(p, 0x183329, 0, 0.075, 0, 3.36, 0.15, 1.016)
  box(p, paint(0x27584b, 'lacquer'), 0, 0.392, 0, 3.431, 0.592, 1.036, 0.013)
  for (const z of [-0.488, 0.488]) box(p, 0x214d40, 0, 0.782, z, 3.421, 0.23, 0.061, 0.008)
  for (const s of [-1, 1]) {
    const row = group(p, 0, 0.1, 0.513 * s, s < 0 ? PI : 0)
    for (let i = 0; i < 6; i++) {
      const x = (i - 2.5) * 0.563
      for (let j = 0; j < 3; j++) {
        if (s === 1 && i === 3 && j === 2) continue
        const y = 0.136 + j * 0.245
        box(row, paint(0x214f43, 'lacquer'), x, y, 0, 0.55, 0.235, 0.021, 0.005)
        box(row, paint(0x295648, 'lacquer'), x, y, 0.012, 0.499, 0.186, 0.014, 0.006)
        pull(row, x, y, 0.019, 0.157)
      }
    }
    const side = group(p, 1.706 * s, 0, 0, s * half)
    for (let i = 0; i < 14; i++) box(side, wood(), (i - 6.5) * 0.072, 0.48, 0, 0.07, 0.746, 0.048, 0.008)
    pull(side, 0, 0.747, 0.026, 0.49, false, metal(c.brass))
  }
  const marble = paint(0xfffdf5, 'marble')
  // Split the stone slab around the real recessed basin and the prep rail.
  const section = (x1, x2, z1, z2) => {
    const w = x2 - x1,
      d = z2 - z1
    uv(
      box(p, marble, (x1 + x2) * 0.5, top - 0.031, (z1 + z2) * 0.5, w + 0.001, 0.062, d + 0.001, 0.002),
      w / 2.95,
      d / 2.95,
      (x1 + 1.74) / 2.95,
      (0.55 - z2) / 2.95,
    )
  }
  section(-1.74, 1.74, -0.56, -0.266)
  section(-1.74, -0.641, -0.266, -0.066)
  section(-1.74, -1.367, -0.066, 0.346)
  section(-1.367, -0.834, 0.346, 0.55)
  section(-1.74, -1.367, 0.346, 0.55)
  section(-0.834, -0.641, -0.066, 0.55)
  section(-0.641, 0.478, -0.028, 0.55)
  section(0.478, 1.74, -0.266, 0.55)
  box(p, steel(), -0.0815, top - 0.07, -0.147, 1.145, 0.059, 0.257, 0.008)

  for (const s of [-1, 1]) box(p, metal(c.brass), 0, top - 0.071, s * 0.524, 3.44, 0.016, 0.031, 0.002)
  for (const id of wells) well(p, id, stock)
  basin(p, -1.1, 0.139)
  cuttingBoard(p, mounts.board.x, top, mounts.board.z)
  const towel = teaTowel(p, -0.548, top, 0.269, 0x246274, -0.11, 0.209, 0.346)
  for (const x of [-0.024, 0.033]) {
    const item = food('tomato', { variant: x < 0 ? 1 : 0 })
    item.position.set(x, 0.025, x * 1.2)
    item.scale.setScalar(0.739)
    item.rotation.z = x < 0 ? 0.42 : -0.41
    towel.add(item)
    shade(towel, x, 0.023, x * 1.2, 0.122, 0.126, 0.47)
  }
  plant(p, -0.867, top, -0.371, 1.078, 871)
  plant(p, -1.415, top, -0.348, 0.87, 19, 'rosemary', 0x336654)
  stack(p, 1.368, top, -0.344, 0.137, 6)
  tray(p, mounts.prepMat.x, top, mounts.prepMat.z, 0.436, 0.384, ceramic(0xe6d9c3))
  for (let i = 0; i < 3; i++)
    jar(p, 0.33 + i * 0.132, top, -0.421, [0xb43717, 0xffb846, 0x5d6d26][i], 0.131 + i * 0.017)
  bowl(p, 0.761, top, -0.398, 0.088, 0.066, 0x325447)
  ball(p, 0xfff8e3, 0.761, top + 0.047, -0.398, 0.074, 0.019, 0.074, 19)
  for (let i = 0; i < 31; i++)
    box(
      p,
      i % 2 ? 0xfffdee : 0xffefd9,
      0.761 + 0.055 * Math.sin(11.4 * i),
      top + 0.062,
      -0.398 + 0.041 * Math.sin(5 * i),
      0.004,
      0.004,
      0.004,
      0,
      [0.13 * i, 0.03 * i, 0.214 * i],
    )
  crock(p, 0.932, top, -0.233, 0.188)
  utensilRack(p, 0.994, top, -0.251, [
    ['spoon', -0.044, -0.19],
    ['spatula', 0.025, 0.31],
  ])
  for (const x of [-1.53, -0.18, 1.48]) shade(p, x, 0, 0, 1.647, 1.96, 0.56)
  shade(p, 0, 0, 0, 5.04, 1.992, 0.61)
  return batch(p)
}
function drawer(root) {
  const p = group(root, 0.2815, 0.726, 0.513)
  box(p, paint(0x214f43, 'lacquer'), 0, 0, 0, 0.55, 0.235, 0.021, 0.005)
  box(p, paint(0x295648, 'lacquer'), 0, 0, 0.012, 0.499, 0.186, 0.014, 0.006)
  pull(p, 0, 0, 0.02, 0.157)
  const oak = wood(0xe5be88)
  uv(box(p, oak, 0, -0.047, -0.185, 0.524, 0.023, 0.358, 0.006), 0.7, 0.45)
  for (const s of [-1, 1]) box(p, oak, s * 0.252, 0.009, -0.188, 0.018, 0.122, 0.354, 0.004)
  for (const z of [-0.055, -0.245, -0.335]) box(p, oak, 0, -0.007, z, 0.508, 0.064, 0.013, 0.003)
  box(p, 0x295246, 0, -0.033, -0.15, 0.476, 0.008, 0.168, 0.004)
  for (const s of [-1, 1]) box(p, oak, s * 0.194, -0.009, -0.15, 0.012, 0.067, 0.181, 0.004)
  sign(p, lettering('PROBE', null, '#dfd3b4', 69), 0, -0.028, -0.083, 0.111, 0.027, [-half, 0, 0])
  // Inlaid holster and spare measuring spoons.
  for (let i = 0; i < 3; i++) {
    const x = -0.151 + 0.132 * i
    const r = 0.018 + 0.005 * i
    ball(p, steel(), x, 0.002, -0.291, r, 0.008, r, 12)
    rod(p, steel(), [x + r * 0.5, 0.003, -0.291], [x + 0.099, 0.013, -0.291], 0.005, 7)
  }
  return batch(p)
}
function crock(p, x, y, z, h) {
  const g = group(p, x, y, z)
  lathe(g, ceramic(0xe7dcbe), 0, 0, 0, [
    [0, 0],
    [0.058, 0.001],
    [0.064, 0.01],
    [0.066, h],
    [0.064, h + 0.003],
    [0.058, h + 0.003],
    [0.056, 0.012],
    [0, 0.012],
  ])
  cylinder(g, 0x483f2e, 0, h - 0.015, 0, 0.057, 0.002)
  ring(g, ceramic(0x32716a), 0, h - 0.012, 0, 0.065, 0.0029)
  shade(g, 0, 0, 0, 0.215, 0.235, 0.53)
}
function utensilRack(p, x, y, z, items) {
  for (const [id, offset, a] of items) {
    const g = group(p, x + offset, y + 0.208, z, [0.19, 0.16, a])
    utensil(g, id)
  }
}
export function digital(p, x, y, z, w, h, rotation) {
  const map = canvasTexture(384, 128, () => {})
  const display = sign(p, map, x, y, z, w, h, rotation, true)
  display.renderOrder = 3
  let last
  return (str, color = '#ff9f48') => {
    if (last === str + color) return
    last = str + color
    const c = map.image.getContext('2d')
    c.fillStyle = '#132024'
    c.fillRect(0, 0, 384, 128)
    c.font = 'bold 91px monospace'
    c.textAlign = 'center'
    c.fillStyle = color
    c.shadowColor = color
    c.shadowBlur = 7
    c.fillText(str, 192, 97, 357)
    map.needsUpdate = true
  }
}
function timer(root) {
  const { x, y, z } = mounts.timer
  const p = group(root, x, y, z, -0.204)
  box(p, paint(0xcc3c1d, 'lacquer'), 0, 0.06, 0, 0.132, 0.12, 0.075, 0.019)
  box(p, metal(c.brass), 0, 0.109, 0.003, 0.118, 0.012, 0.068, 0.005)
  box(p, 0x39211b, 0, 0.069, 0.037, 0.115, 0.058, 0.009, 0.004)
  for (let i = 0; i < 3; i++) {
    cylinder(p, ceramic(), (i - 1) * 0.036, 0.022, 0.038, 0.01, 0.008, 0.01, 14, [half, 0, 0])
    sign(
      p,
      lettering(['−', '▶', '+'][i], null, '#183429', 111),
      (i - 1) * 0.036,
      0.022,
      0.0425,
      0.052,
      0.013,
      undefined,
      true,
    )
  }
  for (const s of [-1, 1]) cylinder(p, 0x33302c, s * 0.039, 0.003, 0, 0.011, 0.01)
  const display = digital(p, 0, 0.07, 0.042, 0.105, 0.043)
  shade(p, 0, 0, 0, 0.243, 0.182, 0.51)
  return display
}
function fridge(root) {
  const p = group(root, -2.55, 0, -2.409)
  const inside = group(p)
  box(inside, 0xe5f1f2, 0, 1.15, -0.751, 1.048, 2.219, 0.169, 0.033)
  for (const s of [-1, 1]) {
    box(inside, steel(), s * 0.498, 1.148, -0.383, 0.071, 2.207, 0.776, 0.022)
    box(inside, 0xe9faff, s * 0.46, 1.182, -0.372, 0.021, 1.815, 0.751)
    box(inside, paint(0xc2f5ff, 'glow'), s * 0.443, 1.122, -0.194, 0.015, 1.685, 0.016)
  }
  box(inside, steel(), 0, 2.234, -0.372, 1.07, 0.219, 0.803, 0.027)
  box(inside, steel(), 0, 0.211, -0.372, 1.07, 0.397, 0.803, 0.025)
  box(inside, 0x222423, 0, 0.231, 0.028, 0.941, 0.202, 0.017, 0.008)
  for (let i = 0; i < 14; i++)
    box(inside, metal(), -0.427 + i * 0.065, 0.235, 0.043, 0.023, 0.17, 0.024, 0.003)
  const names = [
    ['STRIP STEAK', 'SALMON'],
    ['ASPARAGUS', 'ROSEMARY'],
    ['EGGS', 'CHIVES'],
    ['MOZZARELLA', 'BUTTER'],
  ]
  for (const [j, y] of [0.528, 0.791, 1.058, 1.347, 1.649].entries()) {
    box(inside, 0xb4c4c9, 0, y - 0.034, -0.341, 0.909, 0.028, 0.607, 0.009)
    box(inside, chrome(), 0, y - 0.031, -0.036, 0.911, 0.035, 0.019, 0.004)
    if (y < 1.5) {
      for (const s of [-1, 1]) {
        tray(inside, s * 0.195, y - 0.021, -0.201, 0.349, 0.292, ceramic(), true)
        sign(
          inside,
          lettering(names[j][s > 0 ? 1 : 0], '#eaf0e2', '#153627', 66),
          s * 0.195,
          y - 0.031,
          -0.025,
          0.179,
          0.033,
          undefined,
          true,
        )
      }
    }
  }
  for (let i = 0; i < 5; i++)
    jar(
      inside,
      (i - 2) * 0.153,
      1.653,
      -0.271,
      [0xd02c12, 0xcc8e42, 0xf3e6c7, 0x6b861e, 0x582626][i],
      0.222,
      0.056,
    )
  sign(inside, lettering('3°C', '#0c201e', '#9efce3', 96), 0, 2.228, 0.039, 0.198, 0.074, undefined, true)
  batch(inside)
  const pivot = group(p, -0.513, 0, 0.041)
  box(pivot, steel(), 0.517, 1.241, 0, 1.05, 1.812, 0.103, 0.027)
  box(pivot, paint(0x565c5d, 'steel'), 0.515, 1.243, -0.052, 0.953, 1.677, 0.029, 0.014)
  box(pivot, 0xfff8e8, 0.514, 1.25, -0.063, 0.919, 1.657, 0.025, 0.006)
  for (const y of [0.657, 1.07, 1.524]) {
    box(pivot, 0xd9e4df, 0.519, y, -0.128, 0.799, 0.032, 0.155, 0.012)
    box(pivot, 0xbacdc9, 0.519, y + 0.032, -0.191, 0.799, 0.103, 0.016, 0.007)
  }
  pull(pivot, 0.944, 1.251, 0.052, 0.945, true, chrome(), 0.019)
  for (let i = 0; i < 3; i++) box(pivot, metal(), 0.009, 0.521 + i * 0.733, 0.027, 0.048, 0.139, 0.078, 0.01)
  sign(pivot, lettering('F R E S C O', null, '#304348', 51), 0.511, 1.93, 0.053, 0.375, 0.078)
  // A couple of handwritten notes held by magnets.
  for (const [x, y, col, n] of [
    [0.299, 1.574, 0xffdfa0, 1],
    [0.438, 1.494, 0xfdfcf0, -1],
  ]) {
    const note = group(pivot, x, y, 0.055, [0, 0, n * 0.119])
    box(note, col, 0, 0, 0, 0.142, 0.184, 0.002)
    cylinder(note, n > 0 ? 0xbc271b : 0x23554b, 0, 0.082, 0.004, 0.016, 0.015, 0.016, 16, [half, 0, 0])
    for (let j = 0; j < 6; j++)
      box(note, 0x917665, 0, 0.041 - j * 0.017, 0.002, 0.075 + 0.027 * Math.sin(j * 3.49), 0.002, 0.001)
  }
  shade(p, 0, 0.001, 0, 1.807, 1.133, 0.52)
  return batch(pivot)
}
function burner(p, x, z) {
  const g = group(p, x, 0.933, z)
  cylinder(g, 0x211f1c, 0, -0.003, 0, 0.188, 0.016, 0.188, 38)
  ring(g, metal(), 0, 0.011, 0, 0.123, 0.009)
  cylinder(g, paint(0x242529, 'cast'), 0, 0.017, 0, 0.075, 0.033, 0.075, 28)
  for (let k = 0; k < 6; k++) {
    const sub = group(g, 0, 0, 0, (k * PI) / 3)
    box(sub, paint(0x2b2828, 'cast'), 0, 0.027, 0.128, 0.023, 0.036, 0.133, 0.005)
  }
}
function range(root) {
  const p = group(root)
  box(p, 0x282a29, 0.061, 0.107, -2.845, 1.68, 0.201, 0.897)
  box(p, steel(), 0.061, 0.514, -2.832, 1.684, 0.81, 0.875, 0.021)
  box(p, steel(), 0.06, 0.907, -2.817, 1.68, 0.055, 0.948, 0.015)
  box(p, steel(), 0.062, 0.785, -2.391, 1.668, 0.197, 0.095, 0.012)
  box(p, paint(0x201f22, 'lacquer'), 0.062, 0.413, -2.39, 1.451, 0.461, 0.077, 0.033)
  box(p, paint(0x161a19, 'liquid'), 0.061, 0.41, -2.348, 1.278, 0.293, 0.013, 0.006)
  pull(p, 0.064, 0.617, -2.32, 1.21, false, chrome(), 0.019)
  const knobs = {}
  for (const name of ['left', 'right']) {
    const x = mounts[name].x
    for (const z of [-2.582, -3.015]) burner(p, x, z)
    const knob = group(root, x, 0.82, -2.314)
    cylinder(p, 0x342d26, x, 0.82, -2.343, 0.076, 0.032, 0.076, 32, [half, 0, 0])
    cylinder(p, metal(c.copper), x, 0.82, -2.328, 0.071, 0.019, 0.071, 32, [half, 0, 0])
    cylinder(knob, paint(0x242021, 'cast'), 0, 0, 0, 0.055, 0.052, 0.054, 30, [half, 0, 0])
    box(knob, ceramic(c.enamel), 0, 0.031, 0.029, 0.006, 0.031, 0.004, 0.002)
    box(knob, 0x47423f, 0, 0, 0.027, 0.024, 0.091, 0.017, 0.008)
    box(knob, 0xffac54, 0, 0.035, 0.038, 0.005, 0.015, 0.004)
    for (let i = 0; i < 4; i++)
      ball(
        p,
        i ? 0x262626 : 0xdb3e1c,
        x + 0.085 * Math.sin(i * half),
        0.82 + 0.085 * Math.cos(i * half),
        -2.339,
        0.005,
        0.005,
        0.003,
        8,
      )
    knobs[name] = batch(knob)
  }
  sign(p, lettering('SKILLET', null, '#271b14', 64), -0.453, 0.817, -2.341, 0.213, 0.052)
  sign(p, lettering('STOCKPOT', null, '#271b14', 61), 0.105, 0.817, -2.341, 0.244, 0.052)
  tray(p, mounts.rest.x, top, mounts.rest.z, 0.401, 0.292, ceramic(0x89aea4), true)
  for (const x of [-0.831, -0.625]) crock(p, x, top, -2.809, 0.156)
  crock(p, 0.641, top, -2.867, 0.162)
  crock(p, 0.871, top, -2.511, 0.132)
  shade(p, 0, 0.001, -2.372, 2.8, 1.42, 0.56)
  batch(p)
  return knobs
}
function oven(root) {
  const p = group(root, 1.65, 0, -2.425)
  const m = steel(),
    black = paint(0x191d1e, 'cast')
  const fixed = group(p)
  box(fixed, m, 0, 0.312, -0.38, 1.068, 0.619, 0.866, 0.024)
  box(fixed, m, 0, 1.54, -0.38, 1.068, 0.193, 0.866, 0.022)
  box(fixed, m, 0.524, 1.093, -0.38, 0.204, 1.078, 0.864, 0.022)
  box(fixed, m, -0.455, 1.043, -0.38, 0.102, 0.898, 0.862, 0.017)
  box(fixed, black, 0, 1, -0.725, 0.91, 0.876, 0.221, 0.019)
  box(fixed, black, 0, 0.653, -0.346, 0.91, 0.091, 0.744, 0.017)
  for (const s of [-1, 1]) box(fixed, black, 0.409 * s, 1.051, -0.317, 0.057, 0.819, 0.686, 0.013)
  for (let i = 0; i < 6; i++) {
    const y = 0.744 + i * 0.112
    for (const s of [-1, 1]) rod(fixed, metal(), [s * 0.369, y, -0.569], [s * 0.369, y, -0.021], 0.009)
  }
  for (let i = 0; i < 15; i++) {
    const x = (i - 7) * 0.05
    rod(fixed, metal(), [x, 0.978, -0.567], [x, 0.978, -0.037], 0.0058)
  }
  rod(fixed, metal(), [-0.374, 0.978, -0.029], [0.374, 0.978, -0.029], 0.008)
  for (let i = 0; i < 5; i++) ring(fixed, metal(), 0, 1.106, -0.6, 0.047 + 0.033 * i, 0.006, [0, 0, 0])
  for (let i = 0; i < 9; i++)
    rod(
      fixed,
      metal(),
      [0, 1.109, -0.594],
      [0.176 * Math.cos(i * 0.698), 1.109 + 0.176 * Math.sin(i * 0.698), -0.595],
      0.006,
    )
  box(fixed, 0x121719, 0.523, 1.063, 0.062, 0.176, 0.721, 0.032, 0.014)
  cylinder(fixed, metal(), 0.523, 1.174, 0.105, 0.065, 0.074, 0.059, 32, [half, 0, 0])
  const knob = group(p, 0.523, 1.174, 0.144)
  knob.userData.dynamic = true
  box(knob, 0x1b2925, 0, 0.019, 0, 0.008, 0.06, 0.006, 0.002)
  box(knob, paint(0xff9b43, 'glow'), 0, 0.05, 0, 0.009, 0.014, 0.007, 0.002)
  for (let i = 0; i < 5; i++) {
    const a = (i * TAU) / 5
    const label = ['0', '160', '180', '200', '220'][i]
    sign(
      fixed,
      lettering(label, null, '#f6ebd4', 94),
      0.523 + 0.083 * Math.sin(a),
      1.174 + 0.097 * Math.cos(a),
      0.083,
      0.083,
      0.021,
      undefined,
      true,
    )
  }
  for (const x of [0.472, 0.523, 0.574]) box(fixed, 0x635b51, x, 0.874, 0.086, 0.041, 0.038, 0.026, 0.009)
  sign(
    fixed,
    lettering('−    ◇    +', null, '#ffffff', 82),
    0.523,
    0.874,
    0.101,
    0.156,
    0.042,
    undefined,
    true,
  )
  const temperature = digital(fixed, 0.524, 1.343, 0.081, 0.149, 0.065)
  const countdown = digital(fixed, 0.524, 0.983, 0.081, 0.157, 0.061)
  sign(fixed, lettering('TIMER', null, '#ffffff', 92), 0.522, 1.038, 0.084, 0.135, 0.033)
  pull(fixed, 0, 0.431, 0.066, 0.663, false, metal(), 0.017)
  for (let i = 0; i < 6; i++) box(fixed, 0x181716, 0, 0.178 + i * 0.027, 0.056, 0.781, 0.015, 0.014, 0.004)
  const glow = new T.MeshStandardMaterial({ color: 0x552312, emissive: 0xff7209, emissiveIntensity: 0 })
  for (let i = 0; i < 6; i++)
    rod(fixed, glow, [-0.365, 1.417, -0.062 - i * 0.092], [0.365, 1.417, -0.062 - i * 0.092], 0.01)
  for (const s of [-1, 1]) {
    box(fixed, metal(), s * 0.378, 1.261, -0.228, 0.02, 0.07, 0.137, 0.009)
    box(fixed, glow, s * 0.364, 1.261, -0.228, 0.012, 0.04, 0.101, 0.004)
  }
  const warmth = new T.PointLight(0xff8c39, 0, 1.35, 2)
  warmth.position.set(0.05, 1.267, -0.293)
  p.add(warmth)
  batch(fixed)
  const pivot = group(p, 0, 0.655, 0.063)
  for (const s of [-1, 1]) {
    box(pivot, m, 0, 0.392 + s * 0.336, 0, 0.905, 0.126, 0.085, 0.012)
    box(pivot, m, 0.395 * s, 0.392, 0, 0.099, 0.641, 0.083, 0.01)
    box(pivot, black, s * 0.336, 0.393, 0.012, 0.039, 0.59, 0.031, 0.009)
    box(pivot, black, 0, 0.393 + s * 0.271, 0.012, 0.737, 0.042, 0.031, 0.006)
  }
  box(
    pivot,
    new T.MeshStandardMaterial({
      color: 0x332e2c,
      transparent: true,
      opacity: 0.32,
      roughness: 0.17,
      metalness: 0.39,
      depthWrite: false,
    }),
    0,
    0.398,
    0,
    0.666,
    0.58,
    0.017,
  )
  pull(pivot, 0, 0.719, 0.047, 0.701, false, chrome(), 0.019)
  batch(pivot)
  return { pivot, temperature, countdown, glow, warmth, knob }
}
export function fixtures(root) {
  const stock = {}
  island(root, stock)
  for (const portion of Object.values(stock)) {
    portion.userData.dynamic = true
    root.add(portion)
  }
  const doors = { fridge: fridge(root), drawer: drawer(root) },
    knobs = range(root),
    stove = oven(root),
    display = timer(root)
  doors.oven = stove.pivot
  const water = group(root, -1.1, 1.142, 0.139)
  cylinder(
    water,
    new T.MeshStandardMaterial({ color: 0xc1e8f6, transparent: true, opacity: 0.67, roughness: 0.08 }),
    0,
    -0.177,
    0,
    0.007,
    0.362,
    0.012,
  )
  for (let i = 0; i < 14; i++)
    ball(
      water,
      paint(0xd1efff, 'glow'),
      Math.cos(3 * i) * 0.033,
      -0.31 + Math.cos(i * 7) * 0.023,
      Math.sin(3 * i) * 0.042,
      0.002,
      0.008,
      0.002,
      6,
    )
  const bell = group(root, 3.35, 1.047, 0.949)
  cylinder(bell, wood(0x5a3624), 0, 0.011, 0, 0.089, 0.021, 0.081)
  lathe(
    bell,
    metal(c.brass),
    0,
    0.02,
    0,
    [
      [0.078, 0],
      [0.078, 0.007],
      [0.072, 0.009],
      [0.069, 0.033],
      [0.059, 0.051],
      [0.047, 0.063],
      [0.022, 0.072],
      [0, 0.074],
    ],
    36,
  )
  rod(bell, chrome(), [0, 0.089, 0], [0, 0.119, 0], 0.008)
  cylinder(bell, chrome(), 0, 0.114, 0, 0.022, 0.009)
  shade(bell, 0, 0, 0, 0.281, 0.281, 0.5)
  batch(bell)
  for (const obj of [...Object.values(doors), water, bell, ...Object.values(knobs)])
    obj.userData.dynamic = true
  return { doors, knobs, stove, display, water, bell, stock }
}
