import * as T from 'three'
import {
  half,
  PI,
  TAU,
  group,
  ball,
  cylinder,
  box,
  rod,
  tube,
  slab,
  lathe,
  ring,
  paint,
  metal,
  wood,
  ceramic,
  shade,
  palette as c,
  canvasTexture,
  sign,
  uv,
  randomStream,
} from './geometry.js'

export function plate(p, x, y, z, r = 0.158, deep = false, n = 48) {
  const obj = group(p, x, y, z)
  const s = r / 0.158
  obj.scale.setScalar(s)
  const h = deep ? 0.087 : 0.031
  lathe(
    obj,
    ceramic(),
    0,
    0,
    0,
    [
      [0, 0.005],
      [0.082, 0.005],
      [0.084, 0.001],
      [0.089, 0.001],
      [0.09, 0.006],
      [0.113, 0.008],
      [0.14, h * 0.61],
      [0.155, h - 0.005],
      [0.158, h],
      [0.157, h + 0.003],
      [0.151, h + 0.004],
      [0.143, h + 0.002],
      [0.116, 0.021],
      [0.098, 0.016],
      [0, 0.016],
    ],
    n,
  )
  ring(obj, ceramic(c.green), 0, h + 0.0039, 0, 0.151, 0.00175, undefined, n)
  if (n > 32) ring(obj, ceramic(0x9e8137), 0, h + 0.0038, 0, 0.147, 0.00045, undefined, 64)
  return obj
}
export function bowl(p, x, y, z, r, h, col = 0xf8eedb) {
  const obj = group(p, x, y, z)
  lathe(
    obj,
    ceramic(col),
    0,
    0,
    0,
    [
      [0, 0.003],
      [r * 0.41, 0.002],
      [r * 0.47, 0],
      [r * 0.77, h * 0.26],
      [r * 0.93, h * 0.6],
      [r, h - 0.005],
      [r, h],
      [r - 0.004, h + 0.001],
      [r - 0.007, h - 0.004],
      [r * 0.89, h * 0.58],
      [r * 0.73, h * 0.31],
      [r * 0.45, 0.011],
      [0, 0.011],
    ],
    40,
  )
  ring(obj, ceramic(0xe6cba3), 0, h, 0, r - 0.002, 0.0019)
  return obj
}
export function tray(p, x, y, z, w, d, material = metal(), liner = false) {
  const g = group(p, x, y, z)
  box(g, material, 0, 0.009, 0, w, 0.017, d, 0.008)
  if (liner) box(g, paint(0xe7c79b, 'cloth'), 0, 0.018, 0, w - 0.029, 0.002, d - 0.03, 0.001)
  for (const side of [-1, 1]) {
    box(g, material, side * (w - 0.012) * 0.5, 0.018, 0, 0.012, 0.028, d - 0.014, 0.005)
    box(g, material, 0, 0.018, side * (d - 0.012) * 0.5, w - 0.014, 0.028, 0.012, 0.005)
  }
  return g
}
export function skillet(p, x, y, z, isPot = false, angle = -0.33) {
  const g = group(p, x, y, z, angle)
  const r = isPot ? 0.146 : 0.169,
    h = isPot ? 0.172 : 0.061
  const copper = metal(0xe68048)
  lathe(
    g,
    copper,
    0,
    0,
    0,
    [
      [0, 0.002],
      [0.115, 0.002],
      [0.13, 0.008],
      [0.136, 0.018],
      [r - 0.003, h - 0.008],
      [r, h - 0.004],
      [r, h],
      [r - 0.009, h],
      [r - 0.011, h - 0.005],
      [0.124, 0.014],
      [0, 0.014],
    ],
    48,
  )
  ring(g, metal(0xe4e7e4), 0, h, 0, r - 0.003, 0.0045, undefined, 52)
  lathe(
    g,
    isPot ? paint(0xa2acb3, 'steel') : paint(0x282828, 'cast'),
    0,
    0,
    0,
    [
      [r - 0.006, h],
      [r - 0.01, h - 0.007],
      [0.125, 0.025],
      [0.117, 0.016],
      [0, 0.016],
    ],
    48,
  )
  cylinder(g, metal(0x8b7771), 0, 0.006, 0, 0.129, 0.009, 0.129, 40)
  if (isPot) {
    for (const s of [-1, 1]) {
      tube(
        g,
        metal(),
        [
          [r * s, h * 0.74, -0.047],
          [(r + 0.042) * s, h * 0.81, -0.051],
          [(r + 0.048) * s, h * 0.86, 0],
          [(r + 0.042) * s, h * 0.81, 0.051],
          [r * s, h * 0.74, 0.047],
        ],
        0.009,
      )
      for (const j of [-1, 1])
        ball(g, metal(0xffe8d1), s * (r - 0.017), h * 0.76, 0.047 * j, 0.004, 0.008, 0.008, 10)
    }
  } else {
    box(g, metal(), 0, 0.052, r + 0.017, 0.046, 0.018, 0.081, 0.006, [-0.22, 0, 0])
    box(g, paint(0x231f1b, 'cast'), 0, 0.078, r + 0.129, 0.042, 0.026, 0.184, 0.011, [-0.205, 0, 0])
    ring(g, metal(), 0, 0.098, r + 0.226, 0.012, 0.004)
    for (const s of [-1, 1]) ball(g, metal(), s * 0.015, 0.044, r - 0.024, 0.006, 0.006, 0.005, 10)
  }
  return g
}
export function cuttingBoard(p, x, y, z) {
  const sub = group(p, x, y, z, -0.017)
  const w = 0.651,
    d = 0.426
  uv(box(sub, wood(0xffdfb6), 0, 0.021, 0, w, 0.042, d, 0.017), 0.44, 0.77, 0.13, 0.02, true)
  // End-grain strips, knife scratches and a routed juice groove.
  const rnd = randomStream(45)
  const pat = canvasTexture(1024, 674, (ctx, W, H) => {
    for (let i = 0; i < 11; i++) {
      ctx.fillStyle = 'rgba(107,42,11,' + (0.015 + rnd() * 0.15) + ')'
      ctx.fillRect(7, 5 + i * 60, W - 14, 60)
      ctx.fillStyle = '#33130522'
      ctx.fillRect(9, 5 + i * 60, W - 18, 1)
    }
    ctx.lineWidth = 1.1
    for (let i = 0; i < 325; i++) {
      const x = (rnd() + rnd()) * 0.38 * W + W * 0.12,
        y = (rnd() + rnd()) * 0.38 * H + H * 0.12
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x + (rnd() - 0.54) * 169, y + (rnd() - 0.5) * 237)
      ctx.strokeStyle = i % 3 ? 'rgba(80,29,8,.061)' : 'rgba(255,251,214,.17)'
      ctx.stroke()
    }
    for (const [offset, col, width] of [
      [2, '#ffe2aa98', 9],
      [-2, '#47180093', 9],
      [0, '#60270577', 6],
    ]) {
      ctx.beginPath()
      ctx.roundRect(28, 27 + offset, W - 56, H - 55, 28)
      ctx.strokeStyle = col
      ctx.lineWidth = width
      ctx.stroke()
    }
    ctx.font = 'bold italic 26px Fraunces'
    ctx.fillStyle = '#4f21088f'
    ctx.fillText('Cucina', 61, H - 54)
  })
  sign(sub, pat, 0, 0.0424, 0, w - 0.007, d - 0.008, [-half, 0, 0])
  for (const s of [-1, 1]) {
    box(sub, wood(0xd4a069), s * 0.312, 0.019, 0, 0.027, 0.039, 0.416, 0.008)
    for (const j of [-1, 1])
      cylinder(sub, metal(c.brass), s * 0.312, 0.0419, j * 0.172, 0.004, 0.001, 0.004, 12)
  }
  shade(sub, 0, 0.001, 0, 1.03, 0.701, 0.54)
  for (const side of [-1, 1]) shade(sub, 0, 0.001, 0.191 * side, 0.871, 0.144, 0.38)
}
export function knife(p) {
  const blade = group(p, 0, 0, 0, [0, half, 0])
  const points = [
    [-0.028, -0.022],
    [0.133, -0.022],
    [0.19, -0.013],
    [0.217, -0.003],
    [0.181, 0.009],
    [0.11, 0.022],
    [-0.028, 0.029],
  ]
  slab(blade, paint(0xeaf4fa, 'steel'), points, 0.003, 0.0007, 0, 0, 0)
  slab(
    blade,
    metal(0xfaffff),
    [
      [-0.026, -0.022],
      [0.133, -0.022],
      [0.188, -0.013],
      [0.213, -0.003],
      [0.174, -0.012],
      [0.115, -0.016],
      [-0.025, -0.017],
    ],
    0.004,
    0.0001,
    0,
    0,
    0,
  )
  const handle = [
    [-0.158, -0.018],
    [-0.143, -0.018],
    [-0.13, -0.013],
    [-0.074, -0.011],
    [-0.045, -0.013],
    [-0.026, -0.015],
    [-0.026, 0.017],
    [-0.146, 0.016],
    [-0.162, 0.014],
  ]
  slab(blade, metal(), handle, 0.019, 0.0015, 0, 0, 0)
  slab(blade, paint(0x242221, 'lacquer'), handle, 0.019, 0.0019, 0, 0.0001, 0)
  box(blade, metal(), -0.031, 0.003, 0, 0.019, 0.036, 0.024, 0.004)
  box(blade, metal(), -0.156, 0.001, 0, 0.011, 0.035, 0.023, 0.004)
  for (const x of [-0.134, -0.095, -0.055])
    cylinder(blade, metal(0xffca79), x, 0.001, 0, 0.0035, 0.024, 0.0035, 14, [half, 0, 0])
  for (let i = 0; i < 8; i++)
    ball(blade, metal(0xa0aab2), 0.005 + i * 0.017, 0.001, 0.002, 0.005, 0.009, 0.0003, 9)
  return blade
}
const labels = new Map()
function bottleLabel(id) {
  if (labels.has(id)) return labels.get(id)
  const olive = id === 'oil',
    stock = id === 'stock',
    salt = id === 'salt'
  const texture = canvasTexture(768, 384, (ctx, w, h) => {
    ctx.fillStyle = stock ? '#174d39' : '#fff1cd'
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = stock ? '#fff4d9' : '#234730'
    ctx.textAlign = 'center'
    ctx.font = '800 30px Manrope'
    ctx.fillText('C U C I N A', w / 2, 56)
    ctx.font = 'italic bold 72px Fraunces'
    ctx.fillText(olive ? 'Olio' : stock ? 'Stock' : salt ? 'Sale' : 'Girasole', w / 2, 169)
    ctx.fillStyle = '#cf7e33'
    ctx.fillRect(w / 2 - 56, 193, 112, 4)
    ctx.font = 'bold 23px Manrope'
    ctx.fillText(olive ? 'EXTRA VIRGIN' : stock ? 'VEGETABLE' : salt ? 'SEA SALT' : 'SUNFLOWER', w / 2, 247)
    if (olive)
      for (let i = 0; i < 5; i++) {
        ctx.beginPath()
        ctx.ellipse(w / 2 + ((i % 2) * 2 - 1) * 19, 283 + 12 * i, 21, 7, -0.36 + i * 0.24, 0, TAU)
        ctx.fillStyle = i % 2 ? '#606a2e' : '#36542d'
        ctx.fill()
      }
    else {
      ctx.font = 'bold 23px Manrope'
      ctx.fillText(stock ? '250 ml' : salt ? 'FINE' : 'OIL', w / 2, 321)
    }
  })
  const material = new T.MeshStandardMaterial({ map: texture, roughness: 0.55 })
  labels.set(id, material)
  return material
}
export function bottle(p, id, x, y, z) {
  const g = group(p, x, y, z)
  if (id === 'stock') {
    box(g, bottleLabel(id), 0, 0.096, 0, 0.11, 0.19, 0.084, 0.009)
    box(g, 0xebd799, 0, 0.192, 0, 0.107, 0.009, 0.082, 0.004)
    cylinder(g, 0xd33717, 0.016, 0.207, 0, 0.017, 0.025)
  } else if (id === 'salt') {
    cylinder(g, ceramic(), 0, 0.046, 0, 0.036, 0.091, 0.035, 32)
    cylinder(g, bottleLabel(id), 0, 0.044, 0, 0.0365, 0.065, 0.0365, 32, [0, PI, 0])
    lathe(g, metal(), 0, 0.091, 0, [
      [0.036, 0],
      [0.036, 0.008],
      [0.026, 0.02],
      [0, 0.022],
    ])
    for (let i = 0; i < 7; i++)
      cylinder(g, 0x161811, Math.sin(i) * 0.014, 0.113, Math.cos(i) * 0.014, 0.00165, 0.001, 0.00165, 6)
  } else if (id === 'pepper') {
    lathe(
      g,
      wood(0x86472d),
      0,
      0,
      0,
      [
        [0, 0],
        [0.038, 0],
        [0.039, 0.008],
        [0.036, 0.017],
        [0.043, 0.033],
        [0.04, 0.051],
        [0.024, 0.094],
        [0.023, 0.128],
        [0.037, 0.158],
        [0.035, 0.17],
        [0.04, 0.176],
        [0.04, 0.182],
        [0, 0.182],
      ],
      28,
    )
    ball(g, wood(0x9c5231), 0, 0.205, 0, 0.041, 0.036, 0.041, 24)
    for (const h of [0.012, 0.171, 0.185]) ring(g, metal(c.brass), 0, h, 0, 0.036, 0.0028)
    cylinder(g, metal(), 0, 0.243, 0, 0.01, 0.012)
  } else {
    const olive = id === 'oil'
    const glass = paint(olive ? 0x3c5016 : 0xe4a425, 'liquid')
    lathe(
      g,
      glass,
      0,
      0,
      0,
      [
        [0, 0],
        [0.034, 0.001],
        [0.04, 0.007],
        [0.04, 0.169],
        [0.038, 0.181],
        [0.021, 0.203],
        [0.015, 0.211],
        [0.014, 0.269],
        [0.013, 0.271],
        [0, 0.271],
      ],
      36,
    )
    cylinder(g, bottleLabel(id), 0, 0.098, 0, 0.0404, 0.104, 0.0404, 40, [0, PI, 0])
    cylinder(g, metal(0xd8af63), 0, 0.263, 0, 0.017, 0.028, 0.017, 24)
    for (let i = 0; i < 4; i++) ring(g, metal(0xfbe6ae), 0, 0.255 + i * 0.004, 0, 0.017, 0.0008)
    cylinder(g, metal(), 0, 0.283, 0, 0.006, 0.019, 0.004)
    ring(g, glass, 0, 0.011, 0, 0.039, 0.001)
  }
  return g
}
export function utensil(p, id) {
  const chrome = paint(0xe5ecf4, 'chrome'),
    dark = paint(0x232626, 'cast')
  if (id === 'knife') return knife(p)
  if (id === 'tongs') {
    for (const s of [-1, 1]) {
      const side = group(p, 0, -0.135, 0, [0, 0, s * 0.099])
      box(side, metal(), 0, 0.128, 0, 0.008, 0.258, 0.018, 0.003)
      box(side, dark, 0, 0.103, 0, 0.012, 0.112, 0.023, 0.005)
      for (let i = 0; i < 3; i++) ball(side, dark, 0, 0.276, i * 0.009 - 0.009, 0.006, 0.036, 0.012, 10)
    }
    cylinder(p, chrome, 0, -0.13, 0, 0.013, 0.031, 0.013, 16, [half, 0, 0])
  } else if (id === 'probe') {
    box(p, paint(0xcf3422, 'lacquer'), 0, -0.018, 0, 0.045, 0.132, 0.022, 0.009)
    box(p, 0x201e1e, 0, -0.017, 0.012, 0.036, 0.057, 0.002, 0.001)
    cylinder(p, metal(), 0, 0.105, 0, 0.0026, 0.137, 0.0017, 12)
    cylinder(p, 0xe4c690, 0, -0.066, 0.013, 0.007, 0.004, 0.007, 12, [half, 0, 0])
  } else if (id === 'spoon') {
    rod(p, wood(), [0, -0.134, 0], [0, 0.118, 0], 0.011, 14, 0.008)
    ball(p, wood(), 0, 0.134, 0, 0.036, 0.052, 0.009, 18)
    ball(p, wood(0xbf8144), 0, 0.137, -0.005, 0.025, 0.036, 0.0048, 14)
  } else if (id === 'mitt') {
    box(p, paint(0xb43f21, 'cloth'), 0, 0.016, 0, 0.135, 0.227, 0.058, 0.027)
    ball(p, 0xb84723, 0.066, 0.009, 0, 0.032, 0.066, 0.031, 12, [0, 0, -0.49])
    box(p, 0xf2e7ca, 0, -0.091, 0, 0.14, 0.026, 0.063, 0.012)
    for (let i = 0; i < 5; i++) box(p, 0xf48148, 0, -0.057 + i * 0.033, 0.03, 0.119, 0.002, 0.001)
    ring(p, 0x79432c, 0, 0.145, 0, 0.018, 0.005, [0, 0, 0])
  } else if (id === 'towel') {
    cylinder(p, paint(0xf8f3e5, 'cloth'), 0, 0.127, 0, 0.069, 0.248, 0.069, 32)
    cylinder(p, 0x876a43, 0, 0.251, 0, 0.016, 0.002)
    box(p, 0xffffee, 0.044, 0.127, 0.061, 0.09, 0.245, 0.003, 0.001, 0.32)
  } else {
    cylinder(p, dark, 0, -0.067, 0, 0.014, 0.157, 0.011, 16)
    ring(p, metal(), 0, -0.144, 0, 0.011, 0.0028)
    cylinder(p, chrome, 0, 0.051, 0, 0.006, 0.106, 0.006, 16)
    cylinder(p, metal(c.brass), 0, 0.014, 0, 0.012, 0.009, 0.011, 16)
    if (id === 'spatula') {
      box(p, paint(0xd55627, 'lacquer'), 0, 0.131, 0, 0.072, 0.114, 0.014, 0.007)
      box(p, 0xbb4119, 0, 0.103, -0.007, 0.021, 0.068, 0.009, 0.004)
    } else if (id === 'whisk') {
      for (let i = 0; i < 7; i++) {
        const g = group(p, 0, 0, 0, (PI * i) / 7)
        tube(
          g,
          chrome,
          [
            [-0.003, 0.051, 0],
            [-0.028, 0.127, 0],
            [-0.027, 0.165, 0],
            [0, 0.186, 0],
            [0.027, 0.165, 0],
            [0.028, 0.127, 0],
            [0.003, 0.051, 0],
          ],
          0.0018,
          6,
          23,
        )
      }
    } else if (id === 'ladle') {
      rod(p, chrome, [0, 0.077, 0], [0, 0.152, -0.014], 0.006, 12)
      lathe(
        p,
        chrome,
        0,
        0.178,
        -0.016,
        [
          [0, 0],
          [0.023, 0.004],
          [0.042, 0.018],
          [0.049, 0.039],
          [0.048, 0.042],
          [0.045, 0.04],
          [0.039, 0.02],
          [0.023, 0.008],
          [0, 0.004],
        ],
        32,
        [1.92, 0, 0],
      )
    }
  }
}
export function teaTowel(p, x, y, z, col = 0x21574d, angle = 0.1, w = 0.23, d = 0.34) {
  const towel = group(p, x, y, z, angle)
  const m = paint(0xfff2d1, 'cloth')
  for (let i = 0; i < 3; i++) box(towel, m, i * 0.003, 0.004 + i * 0.007, 0, w, 0.008, d, 0.004, 0.012 * i)
  for (const s of [-1, 1]) {
    for (const [offset, W] of [
      [0.018, 0.007],
      [0.027, 0.002],
      [0.035, 0.003],
    ])
      box(
        towel,
        paint(col, 'cloth'),
        0.006 + s * (w * 0.5 - offset),
        0.0222,
        0,
        W,
        0.0005,
        d - 0.004,
        0,
        0.019,
      )
    for (let i = 0; i < 27; i++)
      rod(
        towel,
        m,
        [(i / 27 - 0.46) * w, 0.012, s * d * 0.495],
        [(i / 27 - 0.46) * w + 0.004 * Math.cos(i * 7), 0.009, s * (d * 0.5 + 0.004)],
        0.0013,
        4,
      )
  }
  shade(towel, 0, 0, 0, w * 1.62, d * 1.53, 0.38)
  return towel
}
export function jar(p, x, y, z, fill = 0x964622, h = 0.134, r = 0.044) {
  const g = group(p, x, y, z)
  cylinder(g, paint(fill, 'rind'), 0, h * 0.431, 0, r, h * 0.83, r, 22)
  for (const a of [0.03, 0.79]) ring(g, metal(0xe8efe2), 0, h * a, 0, r, 0.0028)
  cylinder(g, wood(), 0, h * 0.914, 0, r + 0.003, h * 0.143, r + 0.003, 20)
  box(g, ceramic(), 0, h * 0.462, r - 0.001, r * 0.92, h * 0.233, 0.003, 0.001)
  for (const k of [-1, 1])
    box(g, 0x5c442f, 0, h * (0.462 + k * 0.032), r + 0.0009, r * (k > 0 ? 0.69 : 0.45), h * 0.017, 0.001)
  shade(g, 0, 0, 0, r * 3.1, r * 3.1, 0.46)
  return g
}
