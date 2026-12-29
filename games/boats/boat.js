import * as T from 'three'
import { hulls, colors, mix } from './catalog.js'
import { packRival, variant } from './rival.js'
import { livery } from './livery.js'
import { mesh, geometry, batch, box, rod, cylinder } from './mesh.js'

// Sections are [distance forward, half beam, deck height, keel height, offset].
// Smooth the stations in the longitudinal direction. Split the surface along
// chines so a glossy hull gets crisp reflections at its hard edges.
function stations(section, steps) {
  const list = []
  for (let i = 0; i < section.length - 1; i++) {
    const a = section[Math.max(i - 1, 0)],
      b = section[i],
      c = section[i + 1],
      d = section[Math.min(i + 2, section.length - 1)]
    for (let j = 0; j < steps; j++) {
      const t = j / steps
      list.push(
        b.map((x, k) => {
          if (k === 0) return mix(x, c[k], t)
          const m = (c[k] - a[k]) / (c[0] - a[0]),
            n = (d[k] - x) / (d[0] - b[0])
          return mix(x, c[k], t * t * (3 - 2 * t)) + (c[0] - b[0]) * t * (1 - t) * (m * (1 - t) - n * t)
        }),
      )
    }
  }
  list.push(section.at(-1))
  return list
}

function loft(parent, sections, panels, steps = 3) {
  const rows = stations(sections, steps)
  const point = ([f, w, top, keel, x = 0], [s, v]) => [x + w * s, mix(keel, top, v), -f]
  const s0 = sections[0][0],
    len = sections.at(-1)[0] - s0
  for (const [mat, path, projection] of panels) {
    const xyz = [],
      uv = [],
      idx = [],
      n = path.length
    for (const row of rows) {
      const u = (row[0] - s0) / len
      for (let j = 0; j < n; j++) {
        const pos = path[j],
          i = xyz.length / 3
        xyz.push(...point(row, pos))
        if (projection === 'top') uv.push(u, 0.5 - 0.5 * pos[0])
        else if (projection === 'left') uv.push(1 - u, j / (n - 1))
        else uv.push(u, 1 - j / (n - 1))
        if (j > 0 && i >= n) idx.push(i - n - 1, i - n, i - 1, i - n, i, i - 1)
      }
    }
    mesh(parent, geometry(xyz, idx, uv), mat)
  }
  for (const row of [rows[0], rows.at(-1)]) {
    const path = panels.flatMap((p) => p[1].slice(0, -1)),
      n = path.length
    const xyz = point(row, [0, 0.55]),
      uv = [0.5, 0.5],
      idx = []
    for (let j = 0; j < n; j++) {
      xyz.push(...point(row, path[j]))
      uv.push(0.5 + path[j][0] * 0.5, path[j][1])
      if (row === rows[0]) idx.push(0, ((j + 1) % n) + 1, j + 1)
      else idx.push(0, j + 1, ((j + 1) % n) + 1)
    }
    mesh(parent, geometry(xyz, idx, uv), panels.at(-1)[0])
  }
}

export function buildBoat(build, low = false) {
  const root = new T.Group()
  const spec = hulls[build.id],
    base = colors[build.paint][1],
    stealth = build.pattern === 2
  const standard = (color, metalness = 0.18, roughness = 0.28, map = null) =>
    new T.MeshStandardMaterial({ color, metalness, roughness, map })
  const paint = (color, map = null) =>
    low
      ? standard(color, 0.11, 0.27, map)
      : new T.MeshPhysicalMaterial({
          color,
          map,
          roughness: 0.24,
          metalness: 0.2,
          clearcoat: 1,
          clearcoatRoughness: 0.14,
        })
  const maps = {}
  function decorated(key) {
    if (!maps[key]) {
      const mat = paint(0xffffff, livery(build, key, low))
      mat.map.name = key
      maps[key] = mat
    }
    return maps[key]
  }
  const yellow = paint(base),
    dark = standard(0x111922, 0.56, 0.25),
    rubber = standard(0x090e14, 0.12, 0.71)
  const titanium = standard(0x8695a5, 0.85, 0.29),
    chrome = standard(0xe3ebf0, 0.93, 0.16)
  const black = paint(0x141c28),
    red = paint(0xf22410)
  const glass = new T.MeshPhysicalMaterial({
    color: 0x21374a,
    metalness: 0.87,
    roughness: 0.092,
    clearcoat: 1,
    clearcoatRoughness: 0.07,
    envMapIntensity: 1.5,
  })
  const lights = new T.MeshBasicMaterial({ color: 0xefffff }),
    tail = new T.MeshBasicMaterial({ color: 0xff3016 })
  const active = stealth ? black : yellow,
    accent = stealth ? yellow : black
  const sides = [-1, 1]
  const cat = build.id === 0,
    mono = build.id === 1,
    hydro = build.id === 2,
    tri = build.id === 3
  const tube = (mat, x, y, z, r, len, rear = r, segments = low ? 10 : 28) => {
    const o = cylinder(root, mat, x, y, z, rear, len, segments, r)
    o.rotation.x = Math.PI / 2
    return o
  }
  const rect = (mat, x, y, z, w, h, d, angle = 0) => {
    const o = box(root, mat, x, y, z, w, h, d)
    o.rotation.x = angle
    return o
  }
  const steps = low ? 1 : 4
  function hull(section, deck, side, keel = dark) {
    const f = 0.48
    loft(
      root,
      section,
      [
        [
          deck,
          [
            [-0.92, 0.89],
            [-0.86, 0.94],
            [-0.66, 0.98],
            [0, 1],
            [0.66, 0.98],
            [0.86, 0.94],
            [0.92, 0.89],
          ],
          'top',
        ],
        [
          active,
          [
            [0.92, 0.89],
            [0.982, 0.84],
            [1, 0.8],
          ],
        ],
        [
          side,
          [
            [1, 0.8],
            [0.984, f],
          ],
        ],
        [
          rubber,
          [
            [0.984, f],
            [0.991, f - 0.031],
            [0.96, f - 0.064],
          ],
        ],
        [
          keel,
          [
            [0.96, f - 0.064],
            [0.79, 0.15],
            [0.72, 0.12],
          ],
        ],
        [
          accent,
          [
            [0.72, 0.12],
            [0.46, 0.05],
            [0, 0],
            [-0.46, 0.05],
            [-0.72, 0.12],
          ],
        ],
        [
          keel,
          [
            [-0.72, 0.12],
            [-0.79, 0.15],
            [-0.96, f - 0.064],
          ],
        ],
        [
          rubber,
          [
            [-0.96, f - 0.064],
            [-0.991, f - 0.031],
            [-0.984, f],
          ],
        ],
        [
          side,
          [
            [-0.984, f],
            [-1, 0.8],
          ],
          'left',
        ],
        [
          active,
          [
            [-1, 0.8],
            [-0.982, 0.84],
            [-0.92, 0.89],
          ],
        ],
      ],
      steps,
    )
  }

  const lengths = [
    [
      [-3.82, 1.43, 0.86, -0.31],
      [-3.3, 1.52, 1.02, -0.34],
      [-1.4, 1.65, 1.11, -0.29],
      [0.25, 1.71, 1.05, -0.07],
      [1.7, 1.57, 0.93, 0.16],
      [2.8, 1.32, 0.8, 0.3],
      [3.42, 1.05, 0.69, 0.4],
      [3.52, 0.92, 0.61, 0.44],
    ],
    [
      [-4.22, 1.37, 0.98, -0.5],
      [-3.77, 1.48, 1.12, -0.56],
      [-1.6, 1.61, 1.14, -0.72],
      [0.76, 1.59, 1.07, -0.8],
      [2.42, 1.39, 1.04, -0.51],
      [3.83, 0.86, 0.93, 0.04],
      [4.78, 0.19, 0.8, 0.55],
      [4.94, 0.028, 0.74, 0.66],
    ],
    [
      [-3.92, 0.61, 0.55, -0.26],
      [-3.28, 0.71, 0.8, -0.39],
      [-1.3, 0.83, 0.99, -0.44],
      [0.63, 0.99, 0.96, -0.32],
      [1.6, 0.98, 0.8, -0.19],
      [2.71, 0.77, 0.61, 0.02],
      [3.4, 0.35, 0.54, 0.19],
      [3.63, 0.062, 0.47, 0.28],
    ],
    [
      [-4.1, 1.52, 0.94, -0.32],
      [-3.6, 1.6, 1.05, -0.44],
      [-1.4, 1.58, 1.21, -0.53],
      [0.3, 1.54, 1.15, -0.61],
      [1.48, 1.32, 0.99, -0.41],
      [3.32, 0.87, 0.91, 0.02],
      [4.33, 0.39, 0.72, 0.34],
      [4.54, 0.08, 0.67, 0.48],
    ],
  ][build.id]
  hull(lengths, decorated('deck'), mono || hydro ? decorated('side') : accent)
  if (!mono)
    for (const sign of sides) {
      const pod = cat
        ? [
            [-3.79, 0.39, 0.81, -0.52, 1.22],
            [-3.38, 0.46, 0.98, -0.58, 1.29],
            [-1.9, 0.49, 1.06, -0.57, 1.37],
            [0.28, 0.49, 1.02, -0.55, 1.45],
            [2, 0.49, 0.9, -0.42, 1.46],
            [3.36, 0.4, 0.8, -0.17, 1.36],
            [4.31, 0.26, 0.68, 0.17, 1.21],
            [4.75, 0.071, 0.56, 0.38, 1.12],
            [4.8, 0.026, 0.52, 0.42, 1.11],
          ]
        : hydro
          ? [
              [-1.42, 0.38, 0.53, -0.49, 1.58],
              [-1.17, 0.56, 0.76, -0.54, 1.58],
              [0.36, 0.7, 0.93, -0.53, 1.67],
              [1.78, 0.66, 0.81, -0.35, 1.75],
              [3.22, 0.45, 0.65, -0.04, 1.76],
              [4.1, 0.23, 0.52, 0.17, 1.72],
              [4.5, 0.046, 0.42, 0.29, 1.62],
            ]
          : [
              [-3.83, 0.52, 0.95, -0.4, 1.64],
              [-2.97, 0.66, 1.22, -0.53, 1.65],
              [-1, 0.62, 1.15, -0.54, 1.67],
              [0.84, 0.52, 0.93, -0.38, 1.76],
              [1.78, 0.43, 0.76, -0.16, 1.8],
              [3.53, 0.14, 0.61, 0.21, 1.75],
              [3.72, 0.038, 0.51, 0.29, 1.7],
            ]
      hull(
        pod.map(([a, b, c, d, x]) => [a, b, c, d, x * sign]),
        decorated('pod'),
        decorated('side'),
        accent,
      )
      if (hydro || tri) {
        rect(black, 1.12 * sign, 0.46, 0.12, 1.25, 0.18, 1.8)
        rect(titanium, sign * 1.3, 0.57, -1.54, 1.5, 0.1, 0.16)
        rect(active, sign * 1.18, 0.58, 0.44, 1.13, 0.18, 0.76, 0.08)
        rod(root, chrome, [sign * 0.6, 0.45, 2.89], [sign * 1.88, 0.45, 0.32], 0.074)
      }
    }

  // The wrap-around windscreen sits in a separate coaming. The curved
  // vertical ribs meet the roof and side rails at the glass boundary.
  const cabin = new T.Group()
  root.add(cabin)
  const cabinWidth = mono ? 0.91 : hydro ? 0.69 : tri ? 0.88 : 0.82
  const cabinY = hydro ? 0.87 : tri ? 1.1 : mono ? 1.047 : 1
  const cabinF = hydro ? 0.6 : mono ? -0.59 : tri ? -0.07 : -0.18
  const cabinScale = hydro ? 0.83 : tri ? 1.05 : 0.92
  const cabinSections = [
    [-1.7, 0.44, 0.61, -0.15],
    [-1.23, 0.79, 0.88, -0.08],
    [-0.62, 0.88, 1, -0.07],
    [0.07, 0.9, 0.94, -0.07],
    [0.76, 0.86, 0.72, -0.11],
    [1.41, 0.71, 0.34, -0.16],
    [1.66, 0.53, 0.15, -0.13],
    [1.75, 0.31, 0.05, -0.11],
  ]
  const canopy = [
    [-1, 0.16],
    [-0.986, 0.31],
    [-0.89, 0.64],
    [-0.76, 0.858],
    [-0.61, 0.964],
    [-0.35, 0.992],
    [0, 1],
    [0.35, 0.992],
    [0.61, 0.964],
    [0.76, 0.858],
    [0.89, 0.64],
    [0.986, 0.31],
    [1, 0.16],
  ]
  function bubble(sections, mat, scale = 1, offset = 0) {
    loft(
      cabin,
      sections.map(([f, w, y, b]) => [f, w * scale, y * scale + offset, b + offset]),
      [
        [mat, canopy],
        [
          rubber,
          [
            [1, 0.16],
            [0.92, 0],
            [-0.92, 0],
            [-1, 0.16],
          ],
        ],
      ],
      steps,
    )
  }
  bubble(cabinSections, glass)
  bubble(
    cabinSections.map(([s, w, h, b]) => [s, w * 1.04, 0.18 * h, b - 0.04]),
    accent,
    1.08,
  )
  bubble(cabinSections.slice(0, 3).concat([[-0.42, 0.894, 0.997, -0.08]]), active, 1.025)
  bubble(
    [
      [-0.47, 0.899, 0.997, -0.08],
      [-0.385, 0.899, 0.998, -0.06],
    ],
    rubber,
    1.035,
  )
  bubble(
    [
      [-0.399, 0.893, 0.995, -0.06],
      [-0.357, 0.895, 0.99, -0.06],
    ],
    chrome,
    1.033,
  )
  for (const sign of sides) {
    const ribs = [
      [0.865, 0.41, 0.37],
      [0.866, 0.59, 0.28],
      [0.8, 0.76, 0.16],
      [0.68, 0.86, 0.029],
      [0.49, 0.93, -0.12],
      [0.28, 0.956, -0.17],
      [0, 0.978, -0.19],
    ]
    if (!low)
      for (let j = 0; j < ribs.length - 1; j++) {
        const ends = ribs.slice(j, j + 2).map(([x, y, z]) => [sign * x, y, z])
        rod(cabin, black, ...ends, 0.028)
      }
    rod(cabin, titanium, [sign * 0.91, 0.16, 0.84], [sign * 0.87, 0.11, -0.62], 0.039)
    rod(cabin, accent, [sign * 0.89, 0.16, 0.23], [sign * 1.12, 0.47, 0.13], 0.036)
    const mirror = mesh(cabin, new T.SphereGeometry(1, 12, 8), active, sign * 1.15, 0.49, 0.13)
    mirror.scale.set(0.155, 0.087, 0.23)
    box(cabin, rubber, sign * 1.15, 0.47, 0.296, 0.226, 0.105, 0.027)
  }
  cabin.position.set(0, cabinY, -cabinF)
  cabin.scale.set(cabinWidth / 0.9, cabinScale, cabinScale)
  cabin.updateMatrix()
  for (const child of [...cabin.children]) {
    child.applyMatrix4(cabin.matrix)
    root.add(child)
  }
  root.remove(cabin)

  // Fuel fairing, intake scoops and the exhaust turbines.
  const housingY = cabinY + 0.04,
    housingWidth = hydro ? 0.54 : tri ? 0.92 : 0.73
  const hoodHeight = [0.57, 0.44, 0.71][build.tank]
  loft(
    root,
    [
      [-3.79, housingWidth * 0.81, housingY + 0.12, housingY - 0.31],
      [-3.49, housingWidth, housingY + hoodHeight * 0.87, housingY - 0.21],
      [-2.6, housingWidth, housingY + hoodHeight, housingY - 0.13],
      [-1.72, housingWidth * 0.83, housingY + hoodHeight * 0.85, housingY - 0.2],
      [-1.2, housingWidth * 0.77, housingY + 0.33, housingY - 0.15],
    ],
    [
      [
        active,
        [
          [-1, 0.24],
          [-0.94, 0.71],
          [-0.76, 0.96],
          [0, 1],
          [0.76, 0.96],
          [0.94, 0.71],
          [1, 0.24],
        ],
      ],
      [
        dark,
        [
          [1, 0.24],
          [0.75, 0],
          [-0.75, 0],
          [-1, 0.24],
        ],
      ],
    ],
    steps,
  )
  rect(rubber, 0, housingY + hoodHeight - 0.015, 2.73, housingWidth * 1.23, 0.09, 1.24)
  for (let i = 0; i < 7; i++)
    rect(
      i === 0 ? active : dark,
      0,
      housingY + hoodHeight + 0.042,
      2.22 + i * 0.17,
      housingWidth * 1.26,
      0.053,
      0.125,
      -0.28,
    )
  for (const sign of sides) {
    const x = sign * (tri ? 1.53 : mono ? 1.09 : hydro ? 1.64 : 1.294)
    const f = hydro ? -0.15 : 2.48,
      y = hydro ? 0.86 : tri ? 1.137 : mono ? 1 : 1.014
    const height = [0.36, 0.47, 0.28][build.engine]
    loft(
      root,
      [
        [-f - 1.08, 0.18, y + 0.01, y - 0.25, x],
        [-f - 0.61, 0.35, y + height * 0.8, y - 0.15, x],
        [-f + 0.36, 0.34, y + height, y - 0.16, x],
        [-f + 0.76, 0.29, y + height * 0.94, y - 0.09, x],
      ],
      [
        [
          accent,
          [
            [-1, 0],
            [-0.99, 0.63],
            [-0.84, 0.94],
            [0, 1],
            [0.84, 0.94],
            [0.99, 0.63],
            [1, 0],
          ],
        ],
        [
          rubber,
          [
            [1, 0],
            [-1, 0],
          ],
        ],
      ],
      steps,
    )
    rect(rubber, x, y + height * 0.46, f - 0.76, 0.501, height * 0.82, 0.036)
    for (let i = -1; i <= 1; i++)
      rect(titanium, x + i * 0.137, y + height * 0.4, f - 0.785, 0.013, height * 0.66, 0.025)
    rect(active, x, y + height + 0.005, f - 0.05, 0.059, 0.028, 0.69)
    if (!low)
      for (let i = 0; i < 6; i++) {
        const z = hydro ? -1.24 - i * 0.093 : 1.2 - i * 0.114
        rect(i === 0 ? chrome : rubber, x, hydro ? 0.843 + 0.011 * i : y + 0.045, z, 0.39, 0.049, 0.066, -0.17)
      }
    if (!low) {
      const lx = sign * (mono ? 1.39 : tri ? 2 : hydro ? 2.04 : 1.78)
      const z = mono ? -0.91 : -1.59
      const o = rect(rubber, lx, mono ? 0.844 : tri ? 0.57 : hydro ? 0.615 : 0.711, z, 0.088, 0.113, 0.7)
      o.rotation.y = sign * 0.113
      const strip = rect(lights, lx + sign * 0.029, o.position.y + 0.011, z, 0.062, 0.038, 0.578)
      strip.rotation.y = sign * 0.113
      if (!hydro) for (let i = 0; i < 3; i++) rect(red, x + 0.061 * sign, 0.386, 3.77 - i * 0.08, 0.09, 0.046, 0.054)
    }
  }

  const nozzles = spec.jets === 1 ? [0] : spec.jets === 2 ? [-0.71, 0.71] : [-1.4, 0, 1.4]
  const stern = mono ? 4.17 : hydro ? 3.89 : tri ? 4.04 : 3.76
  for (const x of nozzles) {
    const r = (spec.jets === 1 ? 0.48 : 0.36) * [1, 1.08, 0.92][build.engine],
      y = hydro ? 0.22 : 0.354
    tube(dark, x, y, stern - 0.12, r * 1.28, 0.58)
    tube(chrome, x, y, stern + 0.13, r * 1.21, 0.184)
    tube(dark, x, y, stern + 0.37, r * 1.179, 0.376, r * 0.94)
    tube(titanium, x, y, stern + 0.56, r, 0.142, r * 0.88)
    tube(rubber, x, y, stern + 0.63, r * 0.77, 0.035)
    tube(chrome, x, y, stern + 0.653, r * 0.31, 0.045, r * 0.215)
    if (!low)
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6
        rect(
          titanium,
          x + Math.sin(a) * r * 0.982,
          y + Math.cos(a) * r * 0.982,
          stern + 0.385,
          r * 0.115,
          0.046,
          0.249,
        ).rotation.z = -a
        rect(
          dark,
          x + Math.sin(a) * r * 0.49,
          y + Math.cos(a) * r * 0.49,
          stern + 0.65,
          r * 0.12,
          r * 0.53,
          0.012,
        ).rotation.z = -a + 0.45
      }
  }

  // Jet pump mounting plates, transom badge and the brake light clusters.
  // The flat transom is a little farther aft than the nozzle origins.
  const transom = -lengths[0][0],
    twin = spec.jets === 2
  const badgeZ = twin ? transom + 0.046 : hydro ? 3.831 : transom + 0.046
  const badgeY = twin ? 0.511 : hydro ? 0.892 : 0.834
  rect(rubber, 0, badgeY, badgeZ - 0.024, 0.54, 0.37, 0.063)
  rect(decorated('transom'), 0, badgeY, badgeZ + 0.016, 0.506, 0.336, 0.019)
  if (twin) {
    rect(dark, 0, 0.189, transom + 0.004, 0.54, 0.315, 0.095)
    for (const side of sides) {
      const x = side * 0.697
      rect(dark, x, 0.315, transom + 0.009, 0.884, 0.968, 0.046)
      rect(titanium, x, 0.306, transom + 0.028, 0.814, 0.891, 0.052)
      if (!low)
        for (const u of [-0.36, 0.36])
          for (const v of [-0.399, 0.399]) {
            tube(rubber, x + u, 0.31 + v, transom + 0.061, 0.037, 0.029)
            tube(chrome, x + u, 0.31 + v, transom + 0.08, 0.025, 0.02, 0.025, 6)
          }
    }
  }
  if (!low) {
    const ventY = hydro ? 0.916 : mono ? 0.806 : tri ? 1.05 : 0.93
    const sideX = hydro ? 0.397 : tri ? 0.53 : 0.412
    for (const side of sides) {
      const x = side * sideX
      const z = mono ? transom + 0.036 : 3.82
      rect(rubber, x, ventY, z, 0.22, 0.239, 0.046)
      for (let j = 0; j < 4; j++) rect(titanium, x, ventY - 0.082 + j * 0.053, z + 0.033, 0.194, 0.017, 0.055, 0.34)
    }
    if (!mono) {
      rect(dark, 0, housingY + 0.063, 3.817, housingWidth * 1.36, 0.094, 0.081)
      rect(tail, 0, housingY + 0.071, 3.863, housingWidth * 1.19, 0.042, 0.017)
    }
  }
  // Rudders, brass fasteners, high wing and end plates.
  const wingY = (hydro ? 2.1 : cat ? 1.87 : tri ? 1.73 : 1.04) + [0, 0.19, -0.18][build.fins]
  const wingW = hydro ? 3.71 : tri ? 4.16 : mono ? 2.42 : 3.57
  const wingZ = hydro ? 3.23 : mono ? 3.84 : 3.32
  for (const sign of sides) {
    const x = sign * (hydro ? 0.54 : tri ? 1.86 : 1.18)
    rect(titanium, x, 0.12, stern, 0.093, 0.885, 0.38, -0.17)
    rect(dark, x, -0.28, stern + 0.19, 0.061, [0.65, 0.96, 0.49][build.fins], 0.51, -0.17)
    const lampX = sign * (hydro ? 1.56 : tri ? 1.805 : mono ? 1.115 : 1.284)
    const lampZ = hydro ? 1.47 : tri ? 3.91 : transom + 0.082
    const lampY = hydro ? 0.372 : tri ? 0.71 : mono ? 0.774 : 0.627
    rect(rubber, lampX, lampY, lampZ - 0.065, 0.452, 0.153, 0.112)
    rect(titanium, lampX, lampY - 0.061, lampZ - 0.012, 0.408, 0.023, 0.021)
    rect(tail, lampX, lampY + 0.017, lampZ, 0.389, 0.065, 0.027)
    if (!low)
      for (let i = -1; i <= 1; i++) rect(rubber, lampX + i * 0.093, lampY + 0.017, lampZ + 0.019, 0.012, 0.073, 0.015)
    if (!low)
      for (const dx of [-0.13, 0.13]) rod(root, chrome, [x + dx, 0.45, stern + 0.06], [x, 0.18, stern + 0.29], 0.028)
    if (!mono) {
      const wx = sign * (hydro ? 0.51 : tri ? 1.29 : 1.04)
      const height = wingY - (hydro ? 0.51 : 0.85)
      rect(black, wx, wingY - height / 2, wingZ - 0.24, 0.101, height * 1.11, 0.46, 0.43)
      rect(chrome, wx + sign * 0.049, wingY - height / 2, wingZ - 0.23, 0.014, height * 1.09, 0.064, 0.43)
      const end = wingW * 0.5
      const a = sign * end
      const verts = [
        a,
        wingY - 0.45,
        wingZ - 0.71,
        a,
        wingY + 0.18,
        wingZ + 0.04,
        a,
        wingY + 0.195,
        wingZ + 0.48,
        a,
        wingY - 0.34,
        wingZ + 0.49,
      ]
      const mat = decorated('fin')
      mat.side = T.DoubleSide
      mesh(
        root,
        geometry(verts, [0, 1, 2, 0, 2, 3], sign > 0 ? [1, 0, 0.49, 1, 0, 1, 0, 0] : [0, 0, 0.51, 1, 1, 1, 1, 0]),
        mat,
      )
      rod(root, accent, verts.slice(0, 3), verts.slice(3, 6), 0.023)
    }
  }
  if (!mono) {
    rect(accent, 0, wingY - 0.061, wingZ, wingW, 0.115, 0.71, 0.104)
    rect(decorated('wing'), 0, wingY, wingZ, wingW, 0.021, 0.687, 0.104)
    rect(chrome, 0, wingY - 0.106, wingZ + 0.348, wingW, 0.032, 0.015)
  } else {
    for (const sign of sides) {
      for (let i = 0; i < 3; i++) {
        const x = sign * (0.59 + i * 0.272)
        tube(chrome, x, 1.44, 3.6, 0.116, 0.97).rotation.x = 1.34
        tube(rubber, x, 1.55, 4.08, 0.096, 0.03).rotation.x = 1.34
      }
    }
  }
  if (!low) {
    rod(root, black, [0.2, housingY + 0.35, 2.07], [0.2, 2.14, 2.31], 0.012, 8, 0.037)
    for (const sign of sides)
      for (const z of [-1.94, 1.65]) {
        const x = sign * (hydro ? 0.77 : mono ? 1.177 : 1.23)
        const y = z < 0 ? (mono ? 0.97 : hydro ? 0.73 : 0.91) : hydro ? 0.87 : 1.089
        for (const dz of [-0.118, 0.118]) cylinder(root, chrome, x, y + 0.027, z + dz, 0.048, 0.086, 10)
        rect(chrome, x, y + 0.075, z, 0.058, 0.038, 0.42)
      }
  }
  root.userData = { nozzles, stern, tail }
  batch(root)
  if (low) packRival(root, build, yellow, tail)
  else for (const mesh of root.children) mesh.castShadow = mesh.receiveShadow = true
  return root
}

// Rivals with matching hardware use the same hull geometry. Only their
// individual texture sheets and brake lights differ.
export function* buildFleet(builds, group) {
  const templates = new Map()
  for (const build of builds) {
    const { id, engine, tank, fins, pattern } = build
    const key = [id, engine, tank, fins, pattern === 2].join('/')
    const template = templates.get(key)
    const root = template ? variant(template, build) : buildBoat(build, true)
    if (!template) templates.set(key, root)
    group.add(root)
    yield
  }
}
