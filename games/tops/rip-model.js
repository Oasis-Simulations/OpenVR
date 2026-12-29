import * as THREE from 'three'
import { Parts, v } from './props.js'
import { clamp } from './parts.js'

const steel = 0x9badc6,
  shell = 0x293344,
  black = 0x090e19,
  gold = 0xffb118
const alongX = [0, 0, Math.PI / 2],
  alongZ = [Math.PI / 2, 0, 0]
const fairlead = v(0.969, 0.69, 0)
export const restGrip = v(1.38, 0.69, 0)

function housing(team, stripe) {
  const p = new Parts()
  // Lower spindle, toothed chuck, sprung retaining jaws.
  p.disc(black, 'metal', 0, 0.306, 0, 0.34, 0.128)
  p.disc(steel, 'metal', 0, 0.354, 0, 0.417, 0.075)
  p.disc(team, 'body', 0, 0.427, 0, 0.532, 0.126)
  p.disc(black, 'rubber', 0, 0.505, 0, 0.563, 0.097)
  const half = [
    [-1.49, 0.395],
    [-1.33, 0.49],
    [-0.72, 0.449],
    [-0.49, 0.481],
    [-0.23, 0.59],
    [0.15, 0.595],
    [0.45, 0.49],
    [0.772, 0.278],
    [0.879, 0.202],
  ]
  const outline = [...half, ...half.map(([x, y]) => [x, -y]).reverse()]
  p.plate(shell, 'body', outline, 0.498, 0.097, 0.044)
  p.plate(black, 'rubber', outline, 0.626, 0.052, 0.017)
  p.plate(0x1c2634, 'body', outline, 0.713, 0.109, 0.047)
  p.plate(
    0x394455,
    'metal',
    [
      [-1.44, -0.32],
      [-0.58, -0.35],
      [0.14, -0.46],
      [0.79, -0.15],
      [0.79, 0.15],
      [0.14, 0.46],
      [-0.58, 0.35],
      [-1.44, 0.32],
    ],
    0.842,
    0.057,
    0.026,
  )
  p.plate(
    black,
    'rubber',
    [
      [-1.4, -0.267],
      [-0.6, -0.292],
      [-0.6, 0.292],
      [-1.4, 0.267],
    ],
    0.92,
    0.014,
    0.008,
  )
  for (let j = 0; j < 8; j++) {
    p.box(0x202837, 'rubber', -1.331 + j * 0.087, 0.948, 0, 0.039, 0.028, 0.47, 0.011, [0, -0.19, 0])
  }
  for (const sign of [-1, 1]) {
    const point = (x, z) => [x, z * sign]
    p.plate(
      team,
      'body',
      [
        point(-1.425, 0.369),
        point(-1.343, 0.426),
        point(-0.53, 0.41),
        point(-0.305, 0.483),
        point(-0.513, 0.332),
        point(-1.201, 0.308),
      ],
      0.86,
      0.066,
      0.013,
    )
    p.plate(
      stripe,
      'light',
      [point(-1.34, 0.378), point(-0.64, 0.384), point(-0.791, 0.354), point(-1.33, 0.345)],
      0.943,
      0.002,
      0,
    )
    p.plate(
      team,
      'body',
      [point(0.1, 0.49), point(0.401, 0.42), point(0.83, 0.166), point(0.613, 0.179), point(0.33, 0.307)],
      0.865,
      0.047,
      0.01,
    )
    p.box(team, 'body', -0.12, 0.62, sign * 0.59, 0.47, 0.175, 0.05, 0.022)
    for (let j = 0; j < 3; j++) {
      p.box(black, 'rubber', -0.235 + j * 0.113, 0.62, sign * 0.618, 0.037, 0.115, 0.011, 0, [0, 0, 0.24])
    }
    for (const [x, z] of [
      [-1.322, 0.375],
      [0.536, 0.263],
    ]) {
      p.disc(steel, 'metal', x, 0.942, sign * z, 0.048, 0.022, 12)
      p.disc(black, 'body', x, 0.954, sign * z, 0.026, 0.004, 6)
    }
  }
  p.disc(black, 'rubber', 0, 0.901, 0, 0.446, 0.092)
  p.disc(team, 'body', 0, 0.951, 0, 0.413, 0.026)
  p.disc(steel, 'metal', 0, 0.97, 0, 0.367, 0.027)
  p.disc(black, 'rubber', 0, 0.987, 0, 0.349, 0.013)
  p.disc(black, 'rubber', 0.88, 0.69, 0, 0.183, 0.14, 16, alongX)
  p.disc(steel, 'metal', 0.951, 0.69, 0, 0.118, 0.054, 16, alongX)
  p.disc(black, 'rubber', 0.982, 0.69, 0, 0.078, 0.012, 16, alongX)
  return p.group()
}

function reel(team, stripe) {
  const p = new Parts()
  p.disc(0x243758, 'body', 0, 0.996, 0, 0.332, 0.026)
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6
    p.box(
      i % 3 === 0 ? stripe : team,
      'light',
      0.285 * Math.cos(a),
      1.017,
      0.285 * Math.sin(a),
      0.055,
      0.011,
      0.064,
      0,
      [0, -a + 0.27, 0],
    )
  }
  p.disc(steel, 'metal', 0, 1.02, 0, 0.21, 0.045, 6)
  p.disc(black, 'body', 0, 1.048, 0, 0.163, 0.034, 6)
  p.plate(
    gold,
    'light',
    [
      [0.047, -0.145],
      [-0.111, 0.021],
      [-0.005, 0.021],
      [-0.06, 0.14],
      [0.103, -0.035],
      [0.004, -0.035],
    ],
    1.07,
    0.004,
    0,
  )
  return p.group()
}

function handle(ink) {
  const p = new Parts()
  p.disc(black, 'rubber', -0.141, 0, 0, 0.066, 0.32, 16, alongX)
  p.disc(steel, 'metal', -0.242, 0, 0, 0.079, 0.071, 16, alongX)
  p.disc(ink, 'body', -0.166, 0, 0, 0.091, 0.096, 16, alongX)
  p.disc(black, 'rubber', 0, 0, 0, 0.108, 1.163, 24, alongZ)
  p.disc(ink, 'body', 0, 0, 0, 0.129, 0.246, 20, alongZ)
  for (const sign of [-1, 1]) {
    p.disc(ink, 'body', 0, 0, 0.585 * sign, 0.135, 0.107, 24, alongZ)
    p.disc(black, 'metal', 0, 0, 0.642 * sign, 0.091, 0.019, 12, alongZ)
    p.disc(steel, 'metal', 0, 0, 0.655 * sign, 0.041, 0.013, 6, alongZ)
    for (let i = 0; i < 5; i++) {
      p.disc(0x343b46, 'rubber', 0, 0, (0.17 + 0.079 * i) * sign, 0.119, 0.038, 16, alongZ)
    }
    p.box(ink, 'light', 0, 0.107, sign * 0.333, 0.048, 0.026, 0.357, 0.01)
  }
  return p.group()
}

// A flexible cord with alternating marker stitches. Deform one strip of
// geometry each frame to keep the cable attached to both ends in 3D.
function cable() {
  const segments = 36,
    sides = 6
  const geo = new THREE.CylinderGeometry(0.028, 0.028, 1, sides, segments, true)
  const attr = geo.attributes.position
  const rgb = new Float32Array(attr.count * 3)
  const ink = new THREE.Color()
  for (let i = 0; i < attr.count; i++) {
    ink.set(i % 11 < 4 ? 0xffbe28 : 0x212c41).toArray(rgb, i * 3)
  }
  geo.setAttribute('color', new THREE.BufferAttribute(rgb, 3))
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  )
  mesh.frustumCulled = false
  const direction = v(),
    center = v(),
    axis = v(),
    across = v()
  function set(to, tension) {
    direction.subVectors(to, fairlead).normalize()
    axis.set(0, 1, 0)
    if (Math.abs(direction.y) > 0.92) axis.set(0, 0, 1)
    across.crossVectors(direction, axis).normalize()
    axis.crossVectors(across, direction)
    for (let i = 0; i <= segments; i++) {
      const t = i / segments
      center.lerpVectors(fairlead, to, t)
      center.y -= (0.12 - 0.108 * clamp(tension)) * Math.sin(Math.PI * t)
      for (let j = 0; j <= sides; j++) {
        const a = (j * 2 * Math.PI) / sides
        const dx = 0.027 * Math.cos(a),
          dz = 0.027 * Math.sin(a)
        attr.setXYZ(
          i * (sides + 1) + j,
          center.x + axis.x * dx + across.x * dz,
          center.y + axis.y * dx + across.y * dz,
          center.z + axis.z * dx + across.z * dz,
        )
      }
    }
    attr.needsUpdate = true
  }
  return { mesh, set }
}

export function makeLauncher(id) {
  const team = id ? 0xdd1634 : 0x1265f7,
    stripe = id ? 0xff8470 : 0x54dfff
  const root = new THREE.Group(),
    wheel = reel(team, stripe),
    grip = handle(gold),
    cord = cable()
  const stop = v(-0.273, 0, 0),
    end = v()
  const jaws = [-1, 1].map((sign) => {
    const p = new Parts()
    p.box(black, 'body', 0, 0.287, 0, 0.092, 0.198, 0.137, 0.023)
    p.box(steel, 'metal', -sign * 0.03, 0.212, 0, 0.094, 0.058, 0.134, 0.016)
    return p.group()
  })
  root.add(housing(team, stripe), wheel, grip, cord.mesh, ...jaws)
  function set(target, length, open) {
    grip.position.copy(target)
    const { x, y, z } = end.subVectors(target, fairlead)
    grip.rotation.set(0.47, -Math.atan2(z, x), Math.atan2(y, Math.hypot(x, z)), 'YZX')
    end.copy(stop).applyQuaternion(grip.quaternion).add(target)
    cord.set(end, length)
    wheel.rotation.y = -length * 26
    jaws.forEach((jaw, i) => {
      jaw.position.x = (i ? 1 : -1) * (0.257 + 0.164 * open)
    })
  }
  set(restGrip, 0, 0)
  return { root, grip, set }
}
