import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { colors, metals, wheels, tracks, axleHeight } from './parts.js'

const TAU = 2 * Math.PI
const gun = '#292e44',
  black = '#090e20',
  gold = '#ffbd28',
  silver = '#e9f3ff'
const radial = (r, a) => new THREE.Vector2(r * Math.cos(a), r * Math.sin(a))

// Blend the normals across the tiny bevels, then crown the upper surfaces.
// Each vane catches a strip of the sky as it turns under the floodlights.
function polish(geo, strength) {
  const { position, normal } = geo.attributes
  const corners = new Map(),
    vertices = []
  const p = new THREE.Vector3(),
    n = new THREE.Vector3()
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i)
    const key = Math.round(p.x * 10000) + 30000 * Math.round(p.y * 10000) + 9e8 * Math.round(p.z * 10000)
    if (!corners.has(key)) corners.set(key, new THREE.Vector3())
    vertices[i] = corners.get(key)
    vertices[i].add(n.fromBufferAttribute(normal, i))
  }
  for (const corner of corners.values()) corner.normalize()
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i)
    n.fromBufferAttribute(normal, i)
    const top = Math.max(n.y, 0)
    n.lerp(vertices[i], strength)
    const r = Math.hypot(p.x, p.z)
    if (r > 0.4) {
      const t = (r - 0.61) * 1.1 * top
      n.x += p.x * t
      n.z += p.z * t
    }
    n.normalize()
    normal.setXYZ(i, n.x, n.y, n.z)
  }
  return geo
}

export function finishes(crests) {
  return {
    chrome: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.24, metalness: 0.9 }),
    resin: new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.2,
      metalness: 0.45,
      clearcoat: 0.62,
      clearcoatRoughness: 0.18,
    }),
    trim: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.39, metalness: 0.36 }),
    crest: new THREE.MeshBasicMaterial({ map: crests, toneMapped: false }),
  }
}

// The assembly has four independently movable layers. Bake the bevels,
// cutouts, fasteners and inlays into one draw per finish in each layer.
class Layer {
  constructor() {
    this.batches = new Map()
  }
  add(geometry, finish, color) {
    const geo = geometry.index ? geometry.toNonIndexed() : geometry
    const tint = new THREE.Color(color)
    const channels = new Float32Array(geo.attributes.position.count * 3)
    const shade = new THREE.Color()
    const { position, normal } = geo.attributes
    for (let i = 0; i < position.count; i++) {
      const radius = Math.hypot(position.getX(i), position.getZ(i))
      const ao = 0.6 + 0.4 * Math.max(0, normal.getY(i))
      const rim = radius > 0.4 ? 0.53 + 0.62 * radius : 1
      shade
        .copy(tint)
        .multiplyScalar(ao * rim)
        .toArray(channels, i * 3)
    }
    geo.setAttribute('color', new THREE.BufferAttribute(channels, 3))
    if (!this.batches.has(finish)) this.batches.set(finish, [])
    this.batches.get(finish).push(geo)
  }
  build(materials) {
    const group = new THREE.Group()
    for (const [key, objects] of this.batches) {
      const geo = mergeGeometries(objects)
      group.add(new THREE.Mesh(geo, materials[key]))
    }
    return group
  }
  turned(finish, color, profile, steps = 64) {
    const points = profile.map(([r, y]) => new THREE.Vector2(r, y))
    this.add(new THREE.LatheGeometry(points, steps), finish, color)
  }
  disc(finish, color, r, y, h, n = 48, a = 0, d = 0) {
    const geo = new THREE.CylinderGeometry(r, r, h, n)
    geo.rotateY(a).translate(Math.cos(a) * d, y, -Math.sin(a) * d)
    this.add(geo, finish, color)
  }
  ridge(finish, color, r, y, t, steps = 64) {
    const geo = new THREE.TorusGeometry(r, t, 6, steps)
    geo.rotateX(-Math.PI / 2).translate(0, y, 0)
    this.add(geo, finish, color)
  }
  plate(finish, color, points, y, h, bevel) {
    const geo = new THREE.ExtrudeGeometry(new THREE.Shape(points), {
      depth: h,
      bevelEnabled: bevel > 0,
      bevelSize: bevel,
      bevelThickness: bevel,
      bevelSegments: 1,
    })
    geo.rotateX(-Math.PI / 2).translate(0, y, 0)
    this.add(polish(geo, bevel ? 0.54 : 0.06), finish, color)
  }
  // In polar coordinates, u runs along one tooth from 0 to 1. This lets
  // a profile sweep around a three-lobed wheel as well as a toothed rim.
  blade(finish, color, a, arc, profile, y, h, bevel = 0.008) {
    this.plate(
      finish,
      color,
      profile.map(([u, r]) => radial(r, a + u * arc)),
      y,
      h,
      bevel,
    )
  }
}

function tip(build, paint) {
  const layer = new Layer()
  const profiles = [
    [
      [0, 0],
      [0.096, 0],
      [0.115, 0.016],
      [0.117, 0.088],
      [0.152, 0.108],
    ],
    [
      [0, 0],
      [0.042, 0.009],
      [0.086, 0.04],
      [0.11, 0.075],
      [0.12, 0.12],
    ],
    [
      [0, 0],
      [0.024, 0.005],
      [0.09, 0.116],
    ],
    [
      [0, 0],
      [0.058, 0],
      [0.128, 0.104],
    ],
    [
      [0, 0],
      [0.056, 0.015],
      [0.073, 0.059],
      [0.073, 0.083],
      [0.135, 0.089],
      [0.146, 0.12],
    ],
    [
      [0, 0],
      [0.027, 0.008],
      [0.055, 0.035],
      [0.088, 0.09],
      [0.133, 0.122],
    ],
    [
      [0, 0],
      [0.089, 0],
      [0.098, 0.007],
      [0.099, 0.061],
      [0.134, 0.09],
    ],
    [
      [0, 0],
      [0.012, 0.002],
      [0.064, 0.073],
      [0.121, 0.105],
    ],
  ]
  const metal = [1, 2, 4, 6].includes(build.tip)
  const tipColor = metal ? silver : [3, 7].includes(build.tip) ? '#eaeaf9' : black
  layer.turned(metal ? 'chrome' : 'trim', tipColor, profiles[build.tip])
  layer.turned(
    'resin',
    paint.color,
    [
      [0, 0.084],
      [0.146, 0.084],
      [0.185, 0.145],
      [0.204, 0.208],
      [0, 0.211],
    ],
    12,
  )
  layer.ridge('chrome', metal ? gun : gold, 0.16, 0.118, 0.014, 24)
  layer.disc('chrome', gun, 0.224, 0.187, 0.041, 12)
  layer.disc('trim', black, 0.169, 0.209, 0.01, 16)
  layer.disc('resin', paint.dark, 0.146, 0.217, 0.029, 8)
  layer.disc('chrome', silver, 0.091, 0.226, 0.031, 6)
  layer.disc('trim', black, 0.059, 0.243, 0.006, 6)
  for (let i = 0; i < 12; i++) {
    const a = (i * TAU) / 12
    layer.disc('resin', i % 3 ? paint.color : paint.light, 0.016, 0.154, 0.035, 6, a, 0.19)
  }
  if (build.tip === 4) {
    layer.ridge('chrome', silver, 0.128, 0.098, 0.019, 24)
    for (let i = 0; i < 8; i++) layer.disc('chrome', gold, 0.015, 0.088, 0.021, 8, (i * TAU) / 8, 0.123)
  }
  for (let i = 1; i < build.levels?.tip; i++) layer.ridge('chrome', gold, 0.224, 0.161 + 0.014 * i, 0.006, 12)
  return layer
}

function track(build, paint, y) {
  const layer = new Layer()
  const width = [0.41, 0.6, 0.36, 0.43][build.track]
  layer.turned(
    'resin',
    paint.dark,
    [
      [0, 0.313],
      [0.215, 0.313],
      [0.266, 0.37],
      [width, y - 0.044],
      [width, y],
      [0.15, y + 0.015],
      [0, y],
    ],
    16,
  )
  layer.disc('chrome', gold, 0.258, 0.358, 0.022, 24)
  for (let i = 1; i < build.levels?.track; i++)
    layer.ridge('chrome', gold, width + 0.035, y - 0.079 + 0.018 * i, 0.008, 8)
  const n = build.track === 3 ? 2 : 8
  const r = build.track === 3 ? 0.63 : width + 0.035
  for (let i = 0; i < n; i++) {
    layer.blade(
      'resin',
      paint.color,
      (i * TAU) / n,
      TAU / n,
      [
        [0, width * 0.66],
        [0.11, r * 0.95],
        [0.26, r],
        [0.48, r],
        [0.6, width * 0.9],
        [0.37, width * 0.59],
      ],
      y - 0.074,
      0.065,
      0.012,
    )
  }
  layer.disc('trim', black, 0.946 * width, y - 0.002, 0.015, 16)
  layer.ridge('resin', paint.light, width * 0.85, y + 0.007, 0.012, 16)
  layer.disc('chrome', gun, 0.229, y + 0.016, 0.058, 12)
  layer.ridge('chrome', silver, 0.196, y + 0.042, 0.021, 16)
  layer.disc('trim', black, 0.163, y + 0.043, 0.019, 8)
  for (let i = 0; i < 4; i++) {
    const a = (TAU * i) / 4
    layer.disc('chrome', gold, 0.036, y + 0.049, 0.092, 8, a, 0.164)
    layer.disc('trim', black, 0.026, y + 0.014, 0.017, 6, a + 0.46, 0.7 * width)
  }
  if (build.track === 1) layer.ridge('chrome', silver, 0.565, y - 0.08, 0.026)
  if (build.track === 2) {
    for (let i = 0; i < 3; i++)
      layer.ridge('chrome', i === 1 ? gold : silver, 0.296 + i * 0.018, 0.425 + i * 0.049, 0.021, 16)
  }
  return layer
}

const rimProfiles = [
  // Swept Storm blades with a notch where the next wing meets the wheel.
  [
    [-0.04, 0.68],
    [0, 0.91],
    [0.1, 0.995],
    [0.22, 1],
    [0.32, 0.98],
    [0.5, 0.93],
    [0.62, 0.89],
    [0.78, 0.8],
    [0.61, 0.73],
    [0.55, 0.57],
    [0.33, 0.53],
    [0.17, 0.62],
  ],
  [
    [0, 0.68],
    [-0.09, 0.87],
    [0, 0.986],
    [0.2, 1],
    [0.4, 0.966],
    [0.44, 0.9],
    [0.58, 0.88],
    [0.76, 0.95],
    [0.91, 0.9],
    [0.8, 0.7],
    [0.4, 0.57],
  ],
  [
    [0, 0.68],
    [0.03, 0.92],
    [0.24, 1],
    [0.78, 0.97],
    [0.91, 0.9],
    [0.94, 0.79],
    [0.72, 0.62],
  ],
  [
    [-0.07, 0.73],
    [0.02, 0.86],
    [0.22, 0.96],
    [0.44, 1],
    [0.62, 1],
    [0.72, 0.98],
    [0.85, 0.94],
    [0.89, 0.85],
    [0.62, 0.66],
    [0.36, 0.58],
  ],
  [
    [-0.02, 0.7],
    [0.01, 0.95],
    [0.15, 0.99],
    [0.6, 1],
    [0.94, 0.97],
    [0.9, 0.76],
    [0.55, 0.61],
  ],
  [
    [0.02, 0.68],
    [0.02, 0.92],
    [0.13, 1],
    [0.73, 1],
    [0.94, 0.94],
    [0.94, 0.8],
    [0.61, 0.63],
    [0.24, 0.59],
  ],
  [
    [0, 0.67],
    [0, 0.86],
    [0.2, 0.97],
    [0.38, 1],
    [0.73, 0.98],
    [0.65, 0.9],
    [0.86, 0.86],
    [0.7, 0.66],
    [0.36, 0.59],
  ],
  [
    [0, 0.62],
    [-0.05, 0.79],
    [0.05, 0.9],
    [0.28, 0.975],
    [0.41, 0.94],
    [0.8, 0.93],
    [0.92, 0.81],
    [0.7, 0.65],
    [0.44, 0.5],
  ],
]

function wheel(build, paint, y) {
  const layer = new Layer()
  const alloy = metals[build.metal].color
  const n = wheels[build.wheel].teeth,
    arc = TAU / n
  layer.turned('chrome', gun, [
    [0.26, y + 0.15],
    [0.26, y],
    [0.54, y],
    [0.64, y + 0.017],
    [0.79, y + 0.085],
    [0.79, y + 0.159],
    [0.71, y + 0.177],
    [0.26, y + 0.15],
  ])
  layer.ridge('chrome', alloy, 0.577, y + 0.012, 0.024)
  layer.ridge('chrome', alloy, 0.777, y + 0.14, 0.037)
  // An open axle bore and separate splines are visible when the four
  // assemblies are pulled apart. Shoulders nest under the face bolt.
  layer.turned('trim', black, [
    [0.258, y + 0.15],
    [0.711, y + 0.15],
    [0.711, y + 0.186],
    [0.26, y + 0.186],
    [0.258, y + 0.15],
  ])
  layer.ridge('chrome', alloy, 0.276, y + 0.181, 0.018)
  layer.ridge('chrome', silver, 0.528, y + 0.177, 0.014)
  layer.ridge('resin', paint.dark, 0.587, y + 0.185, 0.023)
  layer.ridge('chrome', gun, 0.43, y + 0.018, 0.023)
  layer.ridge('chrome', silver, 0.302, y + 0.001, 0.017, 20)
  for (let i = 0; i < 12; i++) {
    const a = (TAU * i) / 12
    layer.blade(
      'chrome',
      i % 3 ? alloy : gold,
      a,
      TAU / 12,
      [
        [0, 0.32],
        [0.09, 0.465],
        [0.462, 0.501],
        [0.82, 0.46],
        [0.35, 0.394],
        [0.23, 0.317],
      ],
      y + 0.186,
      0.009,
      0.004,
    )
    layer.blade(
      'resin',
      i % 3 ? paint.dark : paint.color,
      a,
      TAU / 12,
      [
        [0, 0.56],
        [0.1, 0.67],
        [0.65, 0.671],
        [0.72, 0.586],
        [0.45, 0.582],
      ],
      y + 0.186,
      0.007,
      0.004,
    )
    layer.disc('chrome', alloy, 0.03, y + 0.194, 0.014, 6, a + 0.162, 0.627)
    layer.disc('trim', gun, 0.015, y + 0.202, 0.004, 6, a + 0.162, 0.627)
    layer.disc('trim', black, 0.058, y - 0.001, 0.019, 8, a, 0.485)
    layer.disc('chrome', alloy, 0.034, y - 0.01, 0.014, 6, a, 0.485)
  }
  for (let i = 0; i < n; i++) {
    const a = i * arc - 0.19
    const profile = rimProfiles[build.wheel]
    const blade = (f, color, shape, level, h, bevel) =>
      layer.blade(f, color, a, arc, shape, y + level, h, bevel)
    blade(
      'chrome',
      alloy,
      profile.map(([u, r]) => [u - 0.02, r * 0.955]),
      0.017,
      0.046,
      0.016,
    )
    blade(
      'trim',
      black,
      profile.map(([u, r]) => [u, r * 0.966]),
      0.063,
      0.031,
      0.005,
    )
    blade('chrome', alloy, profile, 0.107, 0.074, 0.024)
    if (build.wheel === 0) {
      blade(
        'chrome',
        alloy,
        [
          [0.043, 0.87],
          [0.109, 0.953],
          [0.208, 0.976],
          [0.36, 0.945],
          [0.545, 0.878],
          [0.357, 0.888],
          [0.22, 0.818],
          [0.13, 0.744],
        ],
        0.201,
        0.025,
        0.013,
      )
      blade(
        'trim',
        gun,
        [
          [0.062, 0.873],
          [0.127, 0.934],
          [0.2, 0.932],
          [0.34, 0.911],
          [0.208, 0.877],
          [0.117, 0.792],
        ],
        0.239,
        0.004,
        0,
      )
      blade(
        'resin',
        paint.light,
        [
          [0.098, 0.869],
          [0.143, 0.915],
          [0.25, 0.91],
          [0.163, 0.891],
          [0.117, 0.842],
        ],
        0.244,
        0.004,
        0,
      )
      // Secondary claw between each of the primary blades.
      blade(
        'chrome',
        alloy,
        [
          [0.596, 0.678],
          [0.64, 0.89],
          [0.7, 0.938],
          [0.83, 0.919],
          [0.904, 0.856],
          [0.826, 0.781],
          [0.766, 0.665],
        ],
        0.071,
        0.116,
        0.02,
      )
      for (let j = 0; j < 3; j++) {
        const u = 0.681 + j * 0.043
        blade(
          'trim',
          gun,
          [
            [u, 0.896],
            [u + 0.018, 0.9],
            [u + 0.06, 0.826],
            [u + 0.041, 0.815],
          ],
          0.209,
          0.002,
          0,
        )
      }
    } else {
      blade(
        'chrome',
        alloy,
        [
          [0.071, 0.817],
          [0.153, 0.938],
          [0.29, 0.966],
          [0.45, 0.93],
          [0.39, 0.852],
          [0.195, 0.757],
        ],
        0.196,
        0.02,
        0.012,
      )
      blade(
        'trim',
        gun,
        [
          [0.095, 0.824],
          [0.177, 0.927],
          [0.305, 0.935],
          [0.252, 0.89],
          [0.18, 0.8],
        ],
        0.23,
        0.003,
        0,
      )
      blade(
        'resin',
        paint.color,
        [
          [0.135, 0.831],
          [0.19, 0.907],
          [0.26, 0.915],
          [0.218, 0.885],
        ],
        0.234,
        0.004,
        0,
      )
    }
    if (build.wheel === 7) {
      blade(
        'trim',
        black,
        [
          [0.28, 0.88],
          [0.36, 1],
          [0.54, 1.013],
          [0.715, 1],
          [0.93, 0.913],
          [0.79, 0.81],
        ],
        0.066,
        0.139,
        0.022,
      )
      for (let j = 0; j < 4; j++) {
        const u = 0.37 + j * 0.108
        blade(
          'resin',
          j === 0 ? '#e193ff' : '#903cff',
          [
            [u, 0.986],
            [u + 0.034, 0.993],
            [u + 0.119, 0.89],
            [u + 0.09, 0.891],
          ],
          0.228,
          0.004,
        )
      }
    }
    const theta = a + arc * (build.wheel === 0 ? 0.551 : 0.69)
    layer.disc('trim', black, 0.049, y + 0.207, 0.012, 16, theta, 0.833)
    layer.disc(
      'chrome',
      i < build.levels?.wheel - 1 ? gold : silver,
      0.034,
      y + 0.216,
      0.012,
      6,
      theta,
      0.833,
    )
    layer.disc('trim', gun, 0.016, y + 0.223, 0.006, 6, theta, 0.833)
  }
  return layer
}

function core(build, paint, y) {
  const layer = new Layer()
  const { color, light, dark } = paint
  const lobes = [3, 4, 5, 8, 4, 6, 6, 3][build.core]
  const arc = TAU / lobes
  layer.turned('resin', dark, [
    [0, y],
    [0.635, y],
    [0.73, y + 0.018],
    [0.74, y + 0.072],
    [0.66, y + 0.099],
    [0, y + 0.099],
  ])
  layer.ridge('resin', color, 0.713, y + 0.057, 0.045)
  layer.ridge('resin', color, 0.644, y - 0.004, 0.014, 32)
  layer.disc('trim', gun, 0.441, y - 0.007, 0.022, 16)
  layer.ridge('chrome', metals[build.metal].color, 0.355, y - 0.031, 0.026)
  layer.disc('resin', dark, 0.214, y - 0.047, 0.094, 8)
  layer.disc('chrome', gun, 0.156, y - 0.094, 0.013, 8)
  layer.disc('trim', black, 0.109, y - 0.103, 0.007, 8)
  for (let i = 0; i < 8; i++) {
    const a = (TAU * i) / 8
    layer.disc('chrome', silver, 0.042, y - 0.008, 0.029, 8, a, 0.548)
    layer.disc('trim', gun, 0.022, y - 0.023, 0.005, 6, a, 0.548)
    layer.disc('chrome', silver, 0.022, y - 0.019, 0.022, 8, a + 0.38, 0.266)
  }
  layer.ridge('chrome', gold, 0.444, y + 0.124, 0.027)
  for (let i = 0; i < lobes; i++) {
    const a = arc * i + 0.19
    const wing = (f, c, profile, level, depth, bevel = 0) =>
      layer.blade(f, c, a, arc, profile, y + level, depth, bevel)
    // Overlapping vanes form the molded energy ring. Small changes to
    // the profile keep the horned, feathered and round cores distinct.
    const nose = [0.888, 0.868, 0.838, 0.79, 0.918, 0.877, 0.741, 0.793][build.core]
    wing(
      'resin',
      color,
      [
        [-0.07, 0.54],
        [-0.097, 0.72],
        [0.065, nose],
        [0.206, 0.86],
        [0.32, 0.808],
        [0.49, 0.728],
        [0.524, 0.657],
        [0.696, 0.594],
        [0.837, 0.49],
        [0.51, 0.477],
        [0.3, 0.413],
        [0.117, 0.453],
      ],
      0.054,
      0.085,
      0.022,
    )
    wing(
      'resin',
      dark,
      [
        [-0.014, 0.673],
        [0.056, nose - 0.04],
        [0.16, 0.815],
        [0.34, 0.729],
        [0.467, 0.671],
        [0.38, 0.654],
        [0.21, 0.692],
        [0.172, 0.615],
        [0.14, 0.53],
      ],
      0.162,
      0.004,
    )
    wing(
      'resin',
      light,
      [
        [0.009, 0.67],
        [0.072, nose - 0.064],
        [0.175, 0.786],
        [0.352, 0.704],
        [0.229, 0.73],
        [0.128, 0.711],
        [0.071, 0.628],
      ],
      0.167,
      0.003,
    )
    wing(
      'resin',
      color,
      [
        [0.045, 0.687],
        [0.121, 0.76],
        [0.219, 0.742],
        [0.183, 0.698],
        [0.125, 0.605],
      ],
      0.169,
      0.012,
      0.005,
    )
    wing(
      'chrome',
      build.core === 1 ? gold : silver,
      [
        [0.122, 0.548],
        [0.198, 0.643],
        [0.295, 0.659],
        [0.473, 0.651],
        [0.649, 0.566],
        [0.468, 0.587],
        [0.379, 0.56],
        [0.326, 0.503],
        [0.238, 0.534],
      ],
      0.16,
      0.016,
      0.006,
    )
    wing(
      'resin',
      dark,
      [
        [0.206, 0.604],
        [0.28, 0.628],
        [0.468, 0.619],
        [0.353, 0.593],
        [0.269, 0.575],
      ],
      0.183,
      0.004,
    )
    wing(
      'resin',
      light,
      [
        [0.361, 0.769],
        [0.515, 0.732],
        [0.739, 0.614],
        [0.581, 0.674],
        [0.503, 0.685],
      ],
      0.123,
      0.018,
      0.003,
    )
    wing(
      'resin',
      color,
      [
        [0.427, 0.774],
        [0.61, 0.809],
        [0.827, 0.767],
        [0.959, 0.64],
        [0.802, 0.559],
        [0.648, 0.56],
        [0.607, 0.647],
      ],
      0.056,
      0.063,
      0.016,
    )
    wing(
      'chrome',
      gold,
      [
        [0.545, 0.738],
        [0.628, 0.791],
        [0.721, 0.754],
        [0.68, 0.735],
        [0.799, 0.625],
        [0.636, 0.666],
      ],
      0.135,
      0.015,
      0.004,
    )
    for (let j = 0; j < 3; j++) {
      const u = 0.715 + j * 0.06
      wing(
        'trim',
        dark,
        [
          [u, 0.714],
          [u + 0.025, 0.704],
          [u + 0.063, 0.648],
          [u + 0.04, 0.636],
        ],
        0.138,
        0.002,
      )
    }
  }

  // A chamfered hexagonal face bolt sits above a recessed toothed hub.
  layer.disc('trim', black, 0.446, y + 0.155, 0.077, 24)
  layer.ridge('chrome', silver, 0.412, y + 0.189, 0.018)
  for (const [radius, level, c, f] of [
    [0.405, 0.182, dark, 'resin'],
    [0.391, 0.207, color, 'resin'],
    [0.369, 0.237, gun, 'chrome'],
  ]) {
    const points = Array.from({ length: 6 }, (_, i) => radial(radius, (i * TAU) / 6))
    layer.plate(f, c, points, y + level, 0.021, 0.012)
  }
  layer.ridge('chrome', gold, 0.309, y + 0.275, 0.015)
  for (let i = 1; i < build.levels?.core; i++) {
    for (const a of [0, Math.PI])
      layer.disc('chrome', gold, 0.017, y + 0.271, 0.01, 8, a + ((i - 2) * TAU) / 6, 0.352)
  }
  layer.disc('trim', black, 0.306, y + 0.268, 0.011)
  const sticker = new THREE.CircleGeometry(0.3, 64).rotateX(-Math.PI / 2).translate(0, y + 0.28, 0)
  const uv = sticker.attributes.uv
  for (let i = 0; i < uv.count; i++) {
    const x = (build.core % 4) + 0.5 + (uv.getX(i) - 0.5) * 0.89
    const v = Math.floor(build.core / 4) + 0.5 + (0.5 - uv.getY(i)) * 0.89
    uv.setXY(i, x / 4, 1 - v / 2)
  }
  layer.add(sticker, 'crest', '#ffffff')
  return layer
}

export function component(part, build, materials) {
  const paint = colors[build.color]
  const y = 0.33 + tracks[build.track].height
  const layer = { core, wheel, track, tip }[part](build, paint, part === 'core' ? y + 0.202 : y)
  const mesh = layer.build(materials)
  const bounds = new THREE.Box3()
  for (const child of mesh.children) {
    child.geometry.computeBoundingSphere()
    const sphere = child.geometry.boundingSphere
    bounds.expandByPoint(sphere.center)
    mesh.userData.radius = Math.max(mesh.userData.radius ?? 0, sphere.radius)
  }
  mesh.userData.height = bounds.getCenter(new THREE.Vector3()).y
  if (part === 'tip') mesh.scale.y = 1.5
  mesh.name = part
  return mesh
}

export function createTop(build, materials) {
  const center = axleHeight(build)
  const pivot = new THREE.Group()
  const rotor = new THREE.Group()
  pivot.add(rotor)
  const layers = {}
  for (const name of ['core', 'wheel', 'track', 'tip']) {
    const part = (layers[name] = component(name, build, materials))
    rotor.add(part)
    part.position.y = -center
  }
  return {
    pivot,
    rotor,
    layers,
    center,
    build,
    locate(name, point) {
      const layer = layers[name]
      point.set(0, layer.userData.height * layer.scale.y, 0).add(layer.position)
      point.applyQuaternion(rotor.quaternion).multiplyScalar(pivot.scale.x)
      point.applyQuaternion(pivot.quaternion).add(pivot.position)
    },
    spread(t) {
      for (const layer of rotor.children) {
        layer.rotation.y = 0
        layer.scale.set(1, layer.name === 'tip' ? 1.5 : 1, 1)
      }
      layers.core.position.y = -center + 0.52 * t
      layers.wheel.position.y = -center + 0.09 * t
      layers.track.position.y = -center - 0.32 * t
      layers.tip.position.y = -center - 0.65 * t
    },
    dispose() {
      pivot.removeFromParent()
      rotor.traverse((child) => child.geometry?.dispose())
    },
  }
}
