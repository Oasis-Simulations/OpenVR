import * as T from 'three'
import { TAU, randomSource } from './catalog.js'
import { geometry, box, mesh, rod, cylinder, batchSteps } from './mesh.js'

function island(g, m, rng, x, z, r, h) {
  const n = 59,
    phase = rng() * 6.28
  const coast = []
  g.userData.coasts.push(coast)
  const waviness = (a) =>
    Math.sin(a * 3 + phase) * 0.067 + Math.sin(a * 8.0 - 0.74) * 0.048 + Math.sin(a * 5 + 3.8) * 0.04
  const outlines = Array.from({ length: n }, () => rng() * 0.104)
  function layer(mat, bands, repeat, vertical) {
    const xyz = [],
      uv = [],
      idx = []
    for (let i = 0; i < bands.length; i++) {
      const [radius, y, noise] = bands[i]
      for (let j = 0; j <= n; j++) {
        const k = xyz.length / 3,
          a = (j / n) * TAU
        const f = waviness(a)
        const d =
          (1 + f + outlines[j % n] + 0.043 * Math.sin(i * 1.4 + a * 5) + 0.025 * Math.cos(27 * a + 2 * i)) * r * radius
        const rise =
          y + noise * (Math.sin(a * 2 + phase) + f * 3 + Math.sin(a * 7.0 + 0.3) + 0.34 * Math.sin(a * 24 + 1)) * 0.35
        const px = x + d * Math.sin(a) + y * 0.077,
          pz = z + d * Math.cos(a) - y * 0.12
        xyz.push(px, rise, pz)
        if (mat === m.sand && i === 1 && j < n) coast.push([px, pz])
        uv.push((j / n) * repeat, (rise + radius * 4) * vertical)
        if (i && j) idx.push(k - n - 2, k - n - 1, k, k - n - 2, k, k - 1)
      }
    }
    mesh(g, geometry(xyz, idx, uv), mat)
  }
  layer(
    m.sand,
    [
      [1.1, -4, 0.2],
      [0.975, 0.096, 0.45],
      [0.81, 1.73, 0.76],
      [0.52, 2.5, 0.78],
      [0.001, 3, 0.25],
    ],
    10,
    0.2,
  )
  const thicket = (a, reach, height, w, plant) => {
    const o = mesh(
      g,
      new T.PlaneGeometry(w, w * 0.51),
      m.leaves[plant],
      x + reach * Math.sin(a) + height * 0.077,
      height,
      z + reach * Math.cos(a) - height * 0.12,
    )
    o.rotation.y = a
  }
  const plants = randomSource((x * 32421 + z * 831) | 0)
  for (let i = 0; i < 33; i++) {
    const a = (i / 33) * TAU
    const width = 13 + plants() * 13
    thicket(a, r * (0.767 + waviness(a) * 0.74), 0.68 + width * 0.215, width, i % 4 ? 1 : 0)
  }
  if (h < 6) return
  layer(
    m.rock,
    [
      [0.72, 0.12, 0.67],
      [0.71, 2.6, 1.2],
      [0.73, 0.22 * h, 1.6],
      [0.69, 0.35 * h, 3.1],
      [0.65, 0.52 * h, 4],
      [0.63, 0.67 * h, 5],
      [0.62, 0.81 * h, 0.15 * h],
      [0.59, 0.9 * h, 0.17 * h],
      [0.5, h, 0.18 * h],
      [0.4, h * 1.062, 0.2 * h],
      [0.32, h * 1.11, 0.18 * h],
      [0, h * 1.13, 0.12 * h],
    ],
    Math.ceil(r * 0.19),
    0.038,
  )
  for (let i = 0; i < 71; i++) {
    const a = i * 0.53,
      height = (0.73 + plants() * 0.31) * h
    const f = waviness(a)
    const reach = (0.63 + f * 0.65 - (height / h - 0.75) * 0.37 + plants() * 0.05) * r
    thicket(a, reach, height, 11 + plants() * r * 0.47, 0)
  }
  for (let j = 0; j < 14; j++) {
    const a = (j / 14) * TAU
    const tree = mesh(
      g,
      new T.SphereGeometry(1, 7, 5),
      m.jungle,
      x + r * 0.414 * Math.sin(a) + h * 0.08,
      h * (0.95 + 0.117 * rng()),
      z + r * 0.43 * Math.cos(a) - h * 0.12,
    )
    tree.scale.set(r * (0.07 + rng() * 0.13), h * (0.06 + 0.146 * rng()), r * (0.09 + rng() * 0.12))
    tree.rotation.y = a
  }
  for (let j = 0; j < 10; j++) {
    const a = rng() * TAU,
      size = rng() * 0.094 + 0.086
    const rock = mesh(
      g,
      new T.SphereGeometry(1, 6, 5),
      m.rock,
      x + r * 0.81 * Math.sin(a),
      0.85,
      z + r * 0.81 * Math.cos(a),
    )
    rock.scale.set(r * size, r * (0.085 + rng() * 0.225), r * size * 1.4)
    rock.rotation.set(rng() * 0.62, a, rng() * 0.54)
  }
}

function coconut(g, m, x, z, y, size, rotation, style) {
  const mat = m.plants[style % 3]
  const palm = mesh(g, new T.PlaneGeometry(size * 0.654, size), mat, x, y + size * 0.475, z)
  palm.rotation.y = rotation
  if (style % 2) palm.scale.x = -1
}

function stiltHut(g, m, x, z, scale) {
  const s = scale
  for (const i of [-1, 1])
    for (const j of [-1, 1]) cylinder(g, m.wood, x + i * 3 * s, 0.92 * s, z + j * 2.45 * s, 0.26 * s, 6 * s, 7)
  box(g, m.wood, x, 1.93 * s, z, 9 * s, 0.41 * s, 8 * s)
  box(g, m.wall, x, 3.74 * s, z, 6.6 * s, 3.55 * s, 5.65 * s)
  box(g, m.shadow, x, 4.14 * s, z, 6.68 * s, 1.72 * s, 5.68 * s)
  for (const i of [-1, 0, 1])
    for (const j of [-1, 1]) {
      box(g, m.wood, x + 3.54 * i * s, 4.1 * s, z + 2.9 * j * s, 0.22 * s, 4.25 * s, 0.22 * s)
      box(g, m.wood, x + 3.52 * j * s, 4.1 * s, z + 2.9 * i * s, 0.22 * s, 4.25 * s, 0.22 * s)
    }
  cylinder(g, m.roof, x, 7.47 * s, z, 0.44 * s, 4 * s, 4, 6.71 * s).rotation.y = 0.785
  cylinder(g, m.roof, x, 5.44 * s, z, 6.66 * s, 0.43 * s, 4, 6.92 * s).rotation.y = 0.785
}
function lighthouse(g, m, x, z) {
  cylinder(g, m.stone, x, 1, z, 6, 7, 16, 8)
  for (let j = 0; j < 5; j++)
    cylinder(g, j % 2 ? m.red : m.white, x, 7 + j * 5, z, 4.55 - j * 0.38, 5, 16, 4.93 - j * 0.38)
  cylinder(g, m.dark, x, 29.8, z, 4.15, 0.78)
  cylinder(g, m.shadow, x, 32, z, 2.55, 4)
  cylinder(g, m.light, x, 32, z, 2.69, 2.4)
  for (let i = 0; i < 8; i++)
    cylinder(g, m.dark, x + 2.79 * Math.cos(i * 0.785), 32, z + 2.79 * Math.sin(i * 0.785), 0.17, 4.3, 5)
  cylinder(g, m.red, x, 35, z, 0.24, 3.45, 12, 3.54)
  cylinder(g, m.white, x, 37, z, 0.092, 5, 5)
}

function ropeBridge(g, m, p, w) {
  const count = 34
  const at = (u, y, f) => [
    p.x + u * w * Math.cos(p.heading) + f * Math.sin(p.heading),
    y + 14 + 6 * u * u,
    p.z + u * w * Math.sin(p.heading) - f * Math.cos(p.heading),
  ]
  for (let i = 0; i < count; i++) {
    const a = (i * 2) / count - 1,
      b = ((i + 1) * 2) / count - 1
    const o = box(g, m.wood, ...at((a + b) * 0.5, 0, 0), (1.89 * w) / count, 0.31, 4.51)
    o.rotation.order = 'YXZ'
    o.rotation.y = -p.heading
    o.rotation.z = Math.atan2(12 * a, w)
    for (const f of [-2, 2]) {
      rod(g, m.wood, at(a, 0.02, f), at(a, 2.12, f), 0.091, 5)
      rod(g, m.rope, at(a, 1.92, f), at(b, 1.92, f), 0.084, 5)
      rod(g, m.rope, at(a, -0.2, f), at(b, -0.2, f), 0.184, 5)
    }
  }
}

function bridgeIsland(g, m, rng, course, d, style) {
  const p = course.at(d),
    dist = p.width + 26
  for (const sign of [-1, 1]) {
    const q = course.at(d, dist * sign)
    island(g, m, rng, q.x, q.z, 34, style === 0 ? 27 : 42)
    for (let i = 0; i < 4; i++) {
      const a = course.at(d + i * 6 - 9, sign * (dist - 21))
      coconut(g, m, a.x, a.z, 2.3, 13 + rng() * 11, -a.heading + 0.34, i)
    }
  }
  if (style === 0) ropeBridge(g, m, p, dist)
  else {
    // Strata forming a natural arch. Anchor the feet outside the lane.
    for (let i = 0; i < 13; i++) {
      const u = i / 6 - 1
      const o = mesh(
        g,
        new T.SphereGeometry(1, 10, 7),
        m.rock,
        p.x + Math.cos(p.heading) * u * dist,
        30 + 11 * (1 - u * u) + rng() * 6,
        p.z + Math.sin(p.heading) * u * dist,
      )
      o.scale.set(15, 13 + rng() * 6, 18 + rng() * 9)
      o.rotation.order = 'YXZ'
      o.rotation.y = -p.heading
      o.rotation.z = u * -0.61
      o.geometry.attributes.uv.array.forEach((v, j, a) => (a[j] = v * 2))
      const top = mesh(g, new T.SphereGeometry(1, 8, 5), m.jungle, o.position.x, o.position.y + 13, o.position.z)
      top.scale.set(16, 6 + rng() * 4, 16)
    }
  }
}

export function* islands(course, assets) {
  const g = new T.Group(),
    rng = randomSource(741)
  g.userData.coasts = []
  const surface = (color, map) => new T.MeshLambertMaterial({ color, map: map ?? null })
  const m = {
    sand: surface(0xe1c49e, assets.maps[2]),
    rock: surface(0xdfddd5, assets.maps[0]),
    jungle: surface(0xc1cd98, assets.maps[1]),
    stone: surface(0x807975, assets.maps[2]),
    wood: surface(0x735543, assets.maps[3]),
    wall: surface(0xd4b69a, assets.maps[3]),
    roof: surface(0xb48a58, assets.maps[3]),
    shadow: surface(0x263039),
    rope: surface(0x3e3029),
    red: surface(0xe63214),
    white: surface(0xdfe7e8),
    dark: surface(0x283347),
    light: new T.MeshBasicMaterial({ color: 0xffebba }),
    plants: assets.plants.map((map) => new T.MeshBasicMaterial({ map, side: T.DoubleSide, alphaTest: 0.52 })),
    leaves: assets.leaves.map((map) => new T.MeshBasicMaterial({ map, side: T.DoubleSide, alphaTest: 0.5 })),
  }
  const wind = (g.userData.clock = { value: 0 })
  for (const mat of m.plants)
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.wind = wind
      shader.vertexShader =
        'uniform float wind;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
      #include <begin_vertex>
      float phase=wind*1.66+dot(position.xz, vec2(.09,.017));
      float gust=sin(phase)+.31*sin(phase*2.27);
      transformed.xz+=vec2(.43,-.25)*gust*uv.y*uv.y;
    `,
        )
    }
  m.rock.onBeforeCompile = (shader) => {
    shader.uniforms.canopy = { value: assets.maps[1] }
    shader.fragmentShader =
      'uniform sampler2D canopy;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
      vec3 cliff=texture2D(map,vMapUv).rgb;
      vec3 shrub=texture2D(canopy,vMapUv*.62+.25*cliff.rb).rgb;
      float shade=.28+clamp(cliff.r*2.2,.17,1.14);
      float moss=smoothstep(.31,.47,shrub.g+sin(vMapUv.x*6.)*.13+vMapUv.y*.068);
      diffuseColor.rgb*=mix(cliff,shrub*vec3(1.08,1.2,.72),moss)*shade;
    `,
      )
  }
  m.sand.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 point;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n point=position;')
    shader.fragmentShader =
      'varying vec3 point;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
      float grain=texture2D(map,point.xz*.073).r;
      float shore=smoothstep(.2,.76,point.y+.64*(grain-.37));
      diffuseColor.rgb*=.67+.65*grain;
      diffuseColor.rgb*=mix(vec3(.57,.58,.55),vec3(1.),shore);
      diffuseColor.rgb*=1.-.6*smoothstep(1.,3.4,point.y+grain);
    `,
      )
  }
  function clear(q, r) {
    return !course.points.some((p) => (p.x - q.x) ** 2 + (p.z - q.z) ** 2 < (p.width + r) ** 2)
  }
  const occupied = []
  const lap = course.length
  for (const [frac, type] of [[0.204, 0], ...(course.arch ? [[course.arch.d / lap, 1]] : [])]) {
    const d = frac * lap
    if ([-1, 1].every((s) => clear(course.at(d, (course.width + 26) * s), 17))) {
      bridgeIsland(g, m, rng, course, d, type)
      occupied.push(d)
      yield
    }
  }
  let light = false
  for (let d = 34; d < lap; d += 77 + rng() * 47) {
    if (occupied.some((n) => Math.abs(n - d) < 50)) continue
    for (const side of [-1, 1]) {
      const resort = rng() < 0.34 || (d === 34 && side === 1)
      if (!resort && rng() < 0.31) continue
      const r = 29 + rng() * 52
      const p = course.at(d)
      const q = course.at(d, side * (p.width + r * 1.13 + 9 + rng() * 22))
      if (!clear(q, r * 1.09)) continue
      const height = resort ? 4 : r * (0.53 + rng() * 1.31)
      island(g, m, rng, q.x, q.z, r, height)
      yield
      if (!light && resort) {
        lighthouse(g, m, q.x, q.z)
        light = true
      }
      for (let i = 0; i < (resort ? 18 : 11); i++) {
        const a = rng() * TAU
        const reach = (0.85 + rng() * 0.08) * r
        coconut(
          g,
          m,
          q.x + Math.sin(a) * reach,
          q.z + Math.cos(a) * reach,
          0.7,
          10 + rng() * 17,
          -p.heading + (rng() - 0.5) * 2.1,
          i,
        )
      }
      if (resort) {
        for (let i = 0; i < 4; i++) {
          const loc = course.at(d + (i - 1.5) * 19, side * (p.width + 14 + rng() * 11))
          if (clear(loc, 7)) stiltHut(g, m, loc.x, loc.z, 0.87 + rng() * 0.47)
        }
      }
    }
  }
  return yield* batchSteps(g)
}
