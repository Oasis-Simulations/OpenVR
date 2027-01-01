import { Matrix4, Quaternion, Vector3 } from 'three'
import { EGG_HALF, EGG_WIDTH, RIM_HEIGHT, RIM_RADIUS } from './eggs.js'
import { clamp } from './layout.js'
import { cutCount } from './recipes.js'

// Millimetres in the grip frame. Each row runs from the knuckle to the
// centre of the fingertip pad. The thumb starts inside the heel of the palm.
function free(grip, trigger) {
  // Roll the palm inward about the pointing finger, keeping it on the ray.
  const p = (x, y, z) => [0.8 * x + 0.6 * y, 0.8 * y - 0.6 * x, z]
  const fingers = [0, 21, 41, 59].map((x, i) => {
    const z = [-31, -35, -31, -23][i]
    const curl = i === 0 ? (trigger ? 1 : 0) : grip ? 1 : 0.34 + i * 0.07
    const a = curl * (1.14 + i * 0.06)
    const path = [p(x, 0, z)]
    let y = 0,
      depth = z
    const step = (length, angle) => {
      y -= Math.sin(angle) * length
      depth -= Math.cos(angle) * length
      x += i * (1 - curl) * 0.7
      path.push(p(x, y, depth))
    }
    const len = [16, 18, 16.5, 13][i]
    step(len, a)
    step(len, a)
    step(len * 1.31, a + curl * 1.37)
    step(len * 0.91, a + curl * 2.08)
    return path
  })
  const thumb = grip
    ? [p(6, -14, 12), p(-8, -26, 12), p(-13, -44, 7), p(-6, -60, -3), p(14, -67, -16)]
    : [p(10, -9, 12), p(-6, -19, 3), p(-18, -25, -10), p(-25, -29, -25), p(-28, -29, -39)]
  return [p(24, 0, 46), ...fingers, thumb]
}

// Half-width at each finger along the taper or the diverging tong arms.
// The tool models in equipment.js run along local Y, the grip along -Z.
function handleWidth(id, z) {
  if (id === 'knife') return 11.5
  if (id === 'pan') return 21
  if (id === 'pot') return 9
  if (id === 'tongs') return 6 + (64 - z) * 0.099
  if (id === 'spoon') return 11 - ((63 - z) * 3) / 252
  return 14 - ((74.5 - z) * 3) / 157
}
function handle(id) {
  const knife = id === 'knife',
    pan = id === 'pan',
    pot = id === 'pot',
    tongs = id === 'tongs'
  const round = !knife && !pan && !tongs
  const fingers = [-32, -11, 9, 28].map((z, i) => {
    if (tongs) z -= 20
    if (knife) z -= 5
    if (pot) z *= 0.91
    const w = handleWidth(id, z)
    const top = knife ? 18 : pan ? 13 : tongs ? 11.5 : w
    const bottom = knife ? 13 : top
    const r = 10 - 0.5 * Math.max(i - 1, 0)
    const end = [6, 11, 7, pot ? 3 : -1][i] - (pan ? 5 : 0)
    const drop = pot ? 8 * (z / 51) ** 2 : 0
    return [
      [w + 5, top + 14, z],
      [w + r + 0.5, top - 4, z],
      [w + r - 0.5, -bottom + 2, z - 1],
      [w * (round ? 0.75 : 0.89), -bottom - r + (round ? 2 : 1.5) - drop, z - 2],
      [-end, -bottom - r + 0.8 + (round ? end ** 2 / 42 : 0) - drop, z - 3],
    ]
  })
  const x = { pan: 32, tongs: 29, pot: 20, spoon: 21 }[id] ?? 23
  const z = pot ? -24 : tongs ? -60 : -45
  const y = knife ? 49 : pot ? 54 : 42
  return [
    [-36, y, tongs ? 24 : 41],
    ...fingers,
    [
      [-24, y - 7, z + 56],
      [-x - 5, pot ? 36 : 28, z + 40],
      [-x - 6, 17, z + 25],
      [-x - 4, 9, z + 11],
      [-x, 3, z],
    ],
  ]
}

function probe() {
  // Leave the LCD on the upper face uncovered. Reach under the red housing
  // from its right edge, opposing the thumb just forward of the display.
  const fingers = [-42, -21, -1, 18].map((z, i) => [
    [42, -4, z],
    [31, -15, z],
    [11, -21, z],
    [-10, -21, z - 2],
    [i === 3 ? -17 : -26, -18, z - 3],
  ])
  return [
    [47, 27, 51],
    ...fingers,
    [
      [45, 14, -5],
      [38, 21, -24],
      [32, 23, -42],
      [27, 22, -56],
      [13, 22, -62],
    ],
  ]
}

function upright(id) {
  const stock = id === 'stock',
    pepper = id === 'pepper'
  const radius = id === 'towel' ? 69 : id === 'salt' ? 36.5 : pepper ? 25 : 40
  const fingers = [29, 8, -12, -31].map((y, i) => {
    const reach = [70, 78, 72, 58][i]
    if (stock)
      return [
        [72, y, -9],
        [65, y, -27],
        [60, y, -47],
        [43, y, -52],
        [100 - reach, y - 2, -51],
      ]
    // Follow the waist of the mill and the flare below it.
    const r = (pepper ? [28, 24, 24, 30][i] : radius) + 10 - 0.5 * Math.max(0, i - 1)
    return [0, 0.31, 0.59, 0.81, 1].map((t) => {
      const angle = 0.24 + (reach * t) / r
      return [Math.cos(angle) * r + 6 * (1 - t) ** 3, y - 3 * t, -Math.sin(angle) * r]
    })
  })
  const r = stock ? 55 : radius
  const thumb = stock
    ? [
        [72, 19, 28],
        [63, 23, 49],
        [44, 22, 55],
        [25, 19, 55],
        [10, 14, 53],
      ]
    : id === 'towel'
      ? [
          [82, 18, 26],
          [73, 24, 45],
          [62, 22, 59],
          [46, 18, 68],
          [31, 10, 74],
        ]
      : [
          [r + 15, 18, 29],
          [r, 23, r * 0.83 + 8],
          [r * 0.61, 22, r + (pepper ? 12 : 9)],
          [r * 0.2, 18, r + 13],
          [-10, 12, r + 10],
        ]
  return [[r + 31, -6, 63], ...fingers, thumb]
}

function egg() {
  // Raise the little finger and draw the thumb around the near side.
  // This exposes the shell to the cook and the lower pole to the rim.
  const r = EGG_WIDTH * 1000
  return [
    [46, 33, 106],
    [
      [15, 39, 38],
      [18, 38, 15],
      [17, 36, -4],
      [13, 30, -18],
      [8, 13, -r - 4],
    ],
    [
      [34, 26, 37],
      [39, 21, 12],
      [37, 11, -9],
      [31, 5, -20],
      [21, 0, -r - 1],
    ],
    [
      [51, 12, 43],
      [56, 12, 20],
      [54, 5, 1],
      [45, -2, -11],
      [r + 7, -7, -9],
    ],
    [
      [59, -3, 55],
      [65, -3, 39],
      [62, -4, 21],
      [50, -5, 14],
      [35, -5, 11],
    ],
    [
      [18, 13, 61],
      [0, 2, 50],
      [-18, -5, 39],
      [-31, -6, 24],
      [-r - 11, -4, 5],
    ],
  ]
}

function support(id) {
  // Origin at the outside edge, y measured up from the base. Cradle the
  // curved wall of a deep vessel instead of stretching a thumb from its foot.
  const mix = id === 'mix',
    soup = id === 'bowl',
    sheet = id === 'sheet'
  const h = mix ? RIM_HEIGHT * 1000 : soup ? 91 : sheet ? 32 : 35
  const lift = mix ? 72 : soup ? 41 : 0
  const fingers = [-28, -7, 13, 32].map((z, i) => {
    const tip = [-62, -70, -64, -48][i]
    if (mix) {
      const pad = [i === 3 ? -26 : tip + 32, [22, 13, 19, 31][i], z]
      return [[16, 68, z], [6, 51, z], [-6, 36, z], [-17, 29, z], pad]
    }
    if (soup) {
      const pad = [i === 3 ? -38 : tip + 16, [1, -2, -1, 10][i], z]
      return [[16, 37, z], [1, 28, z], [-14, 14, z], [-25, 5, z], pad]
    }
    if (sheet)
      return [
        [16, -7, z],
        [-6, -10, z],
        [-23, -10, z],
        [-39, -9, z],
        [tip, -8, z],
      ]
    return [
      [16, -4, z],
      [-6, -2, z],
      [-23, -3, z],
      [-39, -2, z],
      [tip, [-2, -8, -4, -1][i], z - 3 + i * 2],
    ]
  })
  return [
    [79, lift - 15, 30],
    ...fingers,
    [
      [46, lift + 8, -8],
      [36, lift + (h - lift) * 0.52, -18],
      [22, h - 4, -27],
      [9, h + 12, -29],
      [-7, h + (mix ? 12 : 11), -24],
    ],
  ]
}

// Whole and cut food share a base plane. Support it from below so even a
// thin Caprese slice stays in contact and its top remains visible.
function food(id) {
  const round = id === 'fruit' || id === 'lemon',
    small = id === 'small'
  const offset = id === 'chives' ? 8 : id === 'sprig' ? 5 : id === 'asparagus' ? 1 : 0
  const fingers = [30, 9, -11, -30].map((x, i) => {
    const reach = [65, 73, 68, 54][i]
    return [
      [x, -13, 18],
      [x, -10, 0],
      [x, -10, -reach * 0.28],
      [x, round ? -5 : -10, -reach * 0.55],
      [x * 0.95, round ? 8 : -8, -reach * 0.77],
    ].map(([x, y, z]) => [x, y + offset, z])
  })
  let thumb
  if (id === 'lemon') {
    thumb = [
      [41, -15, 58],
      [55, 0, 48],
      [62, 13, 34],
      [76, 24, 16],
      [76, 34, 2],
    ]
  } else if (round) {
    // On the soup lesson two tomatoes sit side by side along x.
    thumb = [
      [35, -14, 66],
      [49, 0, 64],
      [50, 17, 61],
      [38, 31, 59],
      [21, 34, 56],
    ]
  } else if (id === 'slice') {
    thumb = [
      [36, -14, 62],
      [46, 3, 51],
      [42, 20, 44],
      [32, 26, 34],
      [17, 22, 23],
    ]
  } else if (id === 'asparagus') {
    thumb = [
      [35, -13, 63],
      [45, 3, 58],
      [45, 17, 54],
      [35, 28, 43],
      [21, 28, 27],
    ]
  } else if (id === 'steak' || id === 'salmon') {
    const edge = id === 'steak' ? 80 : 62
    const y = id === 'steak' ? 47 : 49
    thumb = [
      [35, -12, 73],
      [42, 7, edge],
      [43, y - 14, edge],
      [35, y, edge - 10],
      [21, y, edge - 29],
    ]
  } else {
    const h = id === 'butter' || id === 'chives' || id === 'sprig' ? 37 : 27
    thumb = [
      [37, -14, 59],
      [45, 4, 55],
      [43, h - 10, 48],
      [33, h, 33],
      [19, h, small ? 9 : 18],
    ]
  }
  return [[11, -28, 89], ...fingers, thumb]
}

const aliases = {
  stoveOil: 'oil',
  searOil: 'oil',
  stoveSalt: 'salt',
  spatula: 'whisk',
  ladle: 'whisk',
  tomato: 'fruit',
  mozzarella: 'fruit',
  onion: 'fruit',
  rosemary: 'sprig',
  basil: 'sprig',
  garlic: 'small',
}
const rims = new Set(['plate', 'bowl', 'sheet', 'mix'])
const shafts = new Set(['whisk', 'spoon', 'tongs', 'probe'])
// Safe centre travel on a handoff, leaving room for all four fingers
// between the base and shoulder. The mill has one narrow waist.
const gripHeight = {
  salt: [0.046, 0.052],
  oil: [0.048, 0.132],
  pepper: [0.109, 0.109],
  stock: [0.047, 0.143],
  towel: [0.047, 0.202],
}
const fits = new Map()
export function glovePose(id, grip, trigger, cuts = 0) {
  let key = id ? aliases[id] || id : (grip ? 2 : 0) + (trigger ? 1 : 0)
  if (cuts && (key === 'fruit' || key === 'lemon' || key === 'chives')) {
    key = (id === 'tomato' || id === 'mozzarella') && cuts === cutCount[id] ? 'slice' : 'pieces'
  }
  if (fits.has(key)) return fits.get(key)
  let points
  if (!id) points = free(grip, trigger)
  else if (key === 'probe') points = probe()
  else if (shafts.has(key) || key === 'knife' || key === 'pan' || key === 'pot') points = handle(key)
  else if (rims.has(key)) points = support(key)
  else if (gripHeight[key]) points = upright(key)
  else if (key === 'eggs') points = egg()
  else points = food(key)

  // Interpolate in palm space. Turning from palm-up support to pointing
  // rotates the whole hand, without folding the palm through itself.
  const [wrist, ...digits] = points
  const fingers = digits.map((row) => row.map((p) => new Vector3(...p)))
  const position = fingers[0][0].clone().lerp(fingers[3][0], 0.5)
  const z = new Vector3(...wrist).sub(position)
  const length = z.length()
  const x = fingers[3][0].clone().sub(fingers[0][0])
  const y = new Vector3().crossVectors(z.normalize(), x).normalize()
  const rotation = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x.crossVectors(y, z), y, z))
  const inverse = rotation.clone().invert()
  for (const finger of fingers) for (const p of finger) p.sub(position).applyQuaternion(inverse)
  const pose = { key, length, fingers, position, rotation, squeezed: !id && grip }
  fits.set(key, pose)
  return pose
}

const up = new Vector3(0, 1, 0)
const shaft = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2)
const pan = new Quaternion().setFromAxisAngle(up, -1.04)
const tilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.205)

// Place the grip in item space, including a handoff or a retained off-centre
// pickup. The caller supplies the controller position in that same space.
export function contactFrame(key, p, q, sign) {
  q.identity()
  if (rims.has(key)) {
    if (key === 'sheet') {
      // Keep an exact corner pickup on the same side through wrist turns.
      const alongX = Math.abs(p.x) / 0.257 + 1e-6 >= Math.abs(p.z) / 0.1845
      const side = Math.sign(alongX ? p.x : p.z) || sign
      if (alongX) p.set(side * 0.257, 0, clamp(p.z, -0.134, 0.134))
      else p.set(clamp(p.x, -0.207, 0.207), 0, side * 0.1845)
      q.setFromAxisAngle(up, alongX ? (side === sign ? 0 : Math.PI) : (-sign * side * Math.PI) / 2)
    } else {
      p.y = 0
      if (p.lengthSq() < 1e-8) p.x = sign
      p.setLength(key === 'mix' ? RIM_RADIUS : 0.157)
      q.setFromAxisAngle(up, Math.atan2(-sign * p.z, sign * p.x))
    }
  } else if (key === 'knife') p.set(0, 0, clamp(p.z, 0.09, 0.12))
  else if (shafts.has(key)) {
    // The probe case and tong pads fix the grip. Slide along an unbroken
    // handle when the other hand takes the tool closer to its end.
    const y = key === 'probe' ? -0.034 : key === 'tongs' ? -0.071 : clamp(p.y, -0.094, -0.049)
    p.set(0, y, 0)
    q.copy(shaft)
  } else if (key === 'pan') {
    p.set(0, 0.081, 0.315).applyQuaternion(pan)
    q.copy(pan).multiply(tilt)
  } else if (key === 'pot') p.set(0.194, 0.147, 0)
  else if (gripHeight[key]) {
    const range = gripHeight[key]
    p.set(0, clamp(p.y, range[0], range[1]), 0)
  } else p.set(0, key === 'eggs' ? EGG_HALF : 0, 0)
}
