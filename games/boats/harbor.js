import * as T from 'three'
import { box, rod, cylinder, batchSteps } from './mesh.js'
import { randomSource } from './catalog.js'

function tile(o, u, v) {
  const attr = o.geometry.attributes.uv
  for (let i = 0; i < attr.count; i++) attr.setXY(i, attr.getX(i) * u, attr.getY(i) * v)
  return o
}
function place(g, at) {
  g.position.set(at.x, 0, at.z)
  g.rotation.y = -at.heading
  g.updateMatrix()
  const children = [...g.children]
  for (const child of children) child.applyMatrix4(g.matrix)
  return children
}

function bridge(g, m, p, width) {
  const b = new T.Group(),
    w = width + 25
  const d = 24
  for (const s of [-1, 1]) {
    const x = s * w
    box(b, m.quay, x, 1.5, 0, 16, 8, 34)
    for (const z of [-11, 11]) {
      box(b, m.red, x, 44, z, 4.5, 92, 4.5)
      box(b, m.scarlet, x - 2.29 * s, 44, z, 0.25, 90, 4.6)
      box(b, m.ruby, x, 90.6, z, 2, 1.4, 2)
      box(b, m.red, x, 8, z, 6.7, 6, 6.7)
      for (const off of [-1, 1]) box(b, m.ruby, x + off * 2, 51, z + 2.3, 0.24, 76, 0.25)
    }
    for (let i = 0; i < 4; i++) {
      const y = 31 + i * 16
      box(b, m.red, x, y, 0, 4.5, 4.1, 26)
      rod(b, m.red, [x, y, 11], [x, y + 16, -11], 0.88, 6)
      rod(b, m.red, [x, y, -11], [x, y + 16, 11], 0.88, 6)
    }
    for (let i = -20; i < 40; i++) {
      const pos = (t) => [s * w * (1 + t / 20), 32 + Math.cos((t * Math.PI) / 40) ** 3 * 58, 10.2]
      const a = pos(i),
        z = pos(i + 1)
      if (i > 20) {
        a[1] = 32
        z[1] = 32
      }
      rod(b, m.red, a, z, 0.42, 8)
      rod(b, m.red, [a[0], a[1], -10.2], [z[0], z[1], -10.2], 0.42, 8)
      if (i % 2 === 0 && i < 20) {
        for (const f of [-10.2, 10.2]) {
          rod(b, m.steel, [a[0], a[1], f], [a[0], d, f], 0.115, 5)
          box(b, m.warm, a[0], a[1], f, 0.89, 0.74, 0.88)
        }
      }
    }
  }
  tile(box(b, m.quay, 0, d, 0, 6 * w, 3.4, 20), 14, 1)
  for (const z of [-10.2, 10.2]) {
    box(b, m.red, 0, d, z, w * 6, 3.11, 0.72)
    box(b, m.warm, 0, d + 1.7, z, w * 6, 0.22, 0.81)
    box(b, m.scarlet, 0, d - 1.6, z, w * 6, 0.38, 0.83)
    for (let i = -23; i <= 23; i++) {
      cylinder(b, m.dark, i * 9, d + 3.8, z, 0.112, 7.5, 6)
      box(b, m.warm, i * 9, d + 7.5, z, 1.4, 0.65, 0.68)
    }
  }
  g.add(...place(b, p))
}

function crane(g, m, at, scale) {
  const c = new T.Group()
  for (const x of [-9, 9])
    for (const z of [-7, 7]) {
      box(c, m.yellow, x, 3, z, 2.76, 5, 4.5)
      rod(c, m.orange, [x, 5, z], [x * 0.44, 32, z], 1.13, 6)
      rod(c, m.orange, [x, 5, z], [x, 5, -z], 0.77, 6)
      rod(c, m.orange, [x * 0.44, 32, z], [x * 0.44, 32, -z], 0.82, 6)
    }
  for (const z of [-6, 6]) {
    box(c, m.orange, 3, 33, z, 52, 2.57, 1.1)
    rod(c, m.orange, [-8, 33, z], [0, 46, z], 0.93, 6)
    rod(c, m.orange, [7, 33, z], [0, 46, z], 0.93, 6)
    rod(c, m.dark, [0, 46, z], [26, 33, z], 0.21)
    rod(c, m.dark, [0, 46, z], [-19, 33, z], 0.21)
    box(c, m.ruby, 0, 46, z, 0.93, 0.88, 0.94)
    for (let i = -3; i < 5; i++) box(c, m.warm, i * 6, 31.63, z, 0.8, 0.64, 0.8)
  }
  box(c, m.orange, 0, 46, 0, 1.5, 1.5, 13.7)
  box(c, m.dark, -9, 34, 0, 9, 4.81, 10)
  box(c, m.warm, 6, 31, 0, 4, 2.5, 4)
  for (const f of [-2, 2]) rod(c, m.dark, [18, 33, f], [18, 18, f], 0.117)
  box(c, m.yellow, 18, 18, 0, 3, 1.3, 6)
  c.scale.setScalar(scale)
  g.add(...place(c, at))
}

function freight(g, m, at) {
  const b = new T.Group()
  tile(box(b, m.dark, 0, 2, 0, 82, 10, 17), 4, 1)
  box(b, m.red, 0, 0.43, 0, 82.2, 3, 17.3)
  for (const x of [-32, -17, -2, 13]) {
    tile(box(b, m.cargo, x, 12, 0, 14.78, 10, 16), 1, 1)
    tile(box(b, m.cargo, x, 19.5, 0, 14.73, 5, 15), 1, 0.5)
  }
  box(b, m.silver, 28, 14, 0, 11, 14, 14)
  box(b, m.warm, 28, 20, 0, 11.36, 1.75, 16)
  box(b, m.dark, 28, 21.45, 0, 12, 1.1, 16)
  cylinder(b, m.silver, 29, 24.5, 1, 0.35, 15)
  box(b, m.ruby, 29, 32, 1, 0.89, 0.77, 0.91)
  for (let i = 0; i < 12; i++) box(b, m.warm, -37 + i * 6.36, 6.43, 8.55, 0.72, 0.72, 0.26)
  g.add(...place(b, at))
}

function tunnel(g, m, course, center) {
  const d = course.length * center
  const mid = course.at(d)
  const signal = new T.MeshBasicMaterial()
  signal.onBeforeCompile = (shader) => {
    shader.uniforms.clock = g.userData.clock
    shader.uniforms.axis = { value: new T.Vector2(Math.sin(mid.heading), -Math.cos(mid.heading)) }
    shader.vertexShader =
      'varying float progress; uniform vec2 axis;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nprogress=dot(position.xz,axis);')
    shader.fragmentShader =
      'varying float progress; uniform float clock;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
      float phase=sin(progress*.061-clock*2.75);
      float glow=smoothstep(-.3,1.,phase);
      diffuseColor.rgb=mix(vec3(.02,.26,.87),vec3(.63,1.,1.),glow);
    `,
      )
  }
  const parts = 14,
    length = 12,
    w = course.width
  for (let i = 0; i < parts; i++) {
    const section = new T.Group()
    const p = course.at(d + (i - parts / 2) * length)
    const beam = (x, y, z, a, b, c, mat, tilt = 0) => {
      const o = box(section, mat, x, y, z, a, b, c)
      o.rotation.z = tilt
      return o
    }
    for (const side of [-1, 1]) {
      const x = (w + 2.7) * side
      tile(beam(x, 4, 0, 3, 16, 15, m.shed), 1, 1)
      beam(x - side * 1.8, 2, 0, 0.37, 0.26, 15, signal)
      beam(x - side * 1.6, 7, 0, 1.24, 18, 1, m.dark)
      beam(x - side * 2, 15, 0, 4, 10, 15, m.steel, side * 0.55)
      beam(x - side * 5, 16, 0, 2, 12, 1, m.dark, side * 0.81)
      beam(x - side * 6, 16, 0, 0.41, 0.68, 8, m.warm)
      beam(x - side * 2, 8, 0, 0.45, 0.32, 8, m.ruby)
      beam(x - side * 22, 19, 0, 5.23, 0.3, 1.22, signal)
    }
    beam(0, 21, 0, w * 2, 2, 15, m.steel)
    beam(0, 19.72, 0, w * 2, 1.2, 0.9, m.dark)
    if (i % 3 === 0) beam(0, 18.6, 0, 10, 0.38, 0.64, m.warm)
    if (!i || i === parts - 1) {
      const z = i ? -6 : 6
      tile(beam(0, 23, z, w * 2 + 6, 6, 3, m.shed), 4, 1)
      beam(0, 20, z, w * 2 + 6, 0.44, 3.5, m.cyan)
      beam(0, 26, z, w * 2 + 6, 0.45, 3.5, m.ruby)
    }
    g.add(...place(section, p))
  }
}

export function* harbor(course, assets) {
  const g = new T.Group(),
    rng = randomSource(901)
  const flat = (color, map) => new T.MeshBasicMaterial({ color, map: map ?? null })
  const lit = (color, map) => new T.MeshLambertMaterial({ color, map: map ?? null })
  const [, , concrete, , tower, shed, cargo, lofts] = assets.maps
  const m = {
    dark: lit(0x242838),
    steel: lit(0x4e5668),
    silver: lit(0xaaa9ae),
    orange: lit(0xff702f),
    yellow: lit(0xffad23),
    red: lit(0xc52f22),
    scarlet: flat(0xee3922),
    ruby: flat(0xff3447),
    warm: flat(0xffefa1),
    cyan: flat(0x30faff),
    white: flat(0xe5f3ff),
    pink: flat(0xff51a3),
    quay: lit(0x727389, concrete),
    tower: flat(0xc9d3fa, tower),
    loft: flat(0xb8c5f3, lofts),
    cargo: lit(0xf6fbff, cargo),
    shed: flat(0xdfcbcc, shed),
  }
  g.userData.clock = { value: 0 }
  const length = course.length
  bridge(g, m, course.at(length * 0.045), course.width)
  yield
  bridge(g, m, course.at(length * 0.79), course.width + 15)
  yield
  // Place the industrial covered channel on a long stretch without jumps.
  const count = Math.round(length / 21),
    step = length / count
  const clear = (at, r) => !course.points.some((p) => (p.x - at.x) ** 2 + (p.z - at.z) ** 2 < (p.width + r) ** 2)
  let best = Infinity,
    entrance = 0
  for (let i = 0; i < count; i++) {
    const f = i / count
    if (f < 0.15 || f > 0.92 || Math.abs(f - 0.79) < 0.06 || course.ramps.some((p) => Math.abs(p.d - f * length) < 174))
      continue
    let curve = 0
    for (let j = -8; j <= 8; j++) curve += Math.abs(course.at(f * length + j * 11).curve)
    if (curve < best) {
      best = curve
      entrance = f
    }
  }
  if (entrance) tunnel(g, m, course, entrance)
  let ships = 0
  for (let i = 0; i < count; i++) {
    if (i % 3 === 0) yield
    const d = step * i,
      p = course.at(d),
      frac = i / count
    const city = frac < 0.14 || frac > 0.68
    for (const side of [-1, 1]) {
      const yaw = -p.heading - (side * Math.PI) / 2
      const shore = p.width + 9 + Math.abs(Math.sin(d * 0.009 + side * 1.5)) * 9
      if (entrance && Math.abs(d - entrance * length) < 84) continue
      const citySide = side === 1 ? city : !city && frac < 0.43
      const quay = course.at(d, side * shore)
      if (!clear(quay, 5)) continue
      const gap = Math.sin(d * 0.011 + side) > 0.77
      if (!gap) {
        const pier = new T.Group()
        const len = step * (1.23 + 0.79 * shore * Math.abs(p.curve))
        tile(box(pier, m.quay, 0, -0.8, -5, len, 8, 13), 2, 1)
        box(pier, m.steel, 0, 3.35, -5, len, 0.32, 14)
        box(pier, citySide ? m.cyan : m.warm, 0, 3, 0.0, len, 0.16, 3.4)
        for (const x of [-7, 0, 7]) {
          cylinder(pier, m.dark, x, 1.37, 1.51, 1.17, 0.56, 12).rotation.x = Math.PI / 2
          cylinder(pier, m.steel, x, 1.37, 1.83, 0.59, 0.11, 12).rotation.x = Math.PI / 2
        }
        if (i % 2 === 0) {
          cylinder(pier, m.silver, 0, 7.4, 0, 0.162, 8.5, 6)
          box(pier, m.warm, 0, 11.63, 0.26, 1.1, 0.38, 1.67)
        }
        g.add(...place(pier, { ...quay, heading: -yaw }))
        if (!citySide && i % 3 !== 1) {
          const at = course.at(d, side * (shore + 14))
          if (clear(at, 11)) tile(box(g, m.cargo, at.x, 7.52, at.z, 25.3, 8, 9), 2, 1).rotation.y = yaw
        }
      }
      if (!citySide && gap && ships < 4 && i % 6 === 0) {
        const at = course.at(d, side * (shore + 40))
        if (clear(at, 43)) {
          freight(g, m, { ...at, heading: -yaw })
          ships++
        }
      }
      if (!citySide && i % 5 === 0 && !gap) {
        const at = course.at(d, side * (shore + 29))
        if (clear(at, 23)) crane(g, m, { ...at, heading: p.heading + (side > 0 ? Math.PI : 0) }, 1.1 + rng() * 0.6)
      }
      if (i % 2 === 0) {
        const at = course.at(d, side * (shore + 65 + rng() * 16))
        if (!clear(at, 37)) continue
        if (citySide) {
          const height = 31 + rng() ** 1.85 * 144
          const w = 22 + rng() * 17
          tile(box(g, rng() > 0.47 ? m.tower : m.loft, at.x, height / 2, at.z, w, height, w), 2, Math.ceil(height / 20))
          box(g, m.steel, at.x, height + 0.8, at.z, w + 0.36, 2, w + 0.36)
          box(g, [m.cyan, m.white, m.warm, m.ruby, m.pink][i % 5], at.x, height + 0.11, at.z, w + 0.8, 0.53, w + 0.8)
          box(g, m.dark, at.x, height + 2.6, at.z, w * 0.54, 5.33, w * 0.54)
          if (height > 102) {
            cylinder(g, m.dark, at.x, height + 11, at.z, 0.49, 19, 6)
            box(g, m.ruby, at.x, height + 20, at.z, 1.25, 1.2, 1.25)
          }
        } else if (rng() < 0.59) {
          tile(box(g, m.shed, at.x, 9.49, at.z, 46, 19, 43), 3, 1).rotation.y = yaw
          box(g, m.steel, at.x, 19.3, at.z, 47, 1.03, 44).rotation.y = yaw
        } else {
          const y = 12 + rng() * 12
          cylinder(g, m.silver, at.x, y / 2, at.z, 16, y, 22)
          for (let j = 0; j < 4; j++) cylinder(g, m.steel, at.x, (y * (j + 1)) / 4, at.z, 16.1, 0.3, 22)
          cylinder(g, m.red, at.x, y - 0.77, at.z, 16.22, 1.5, 22)
          cylinder(g, m.white, at.x, y + 1.45, at.z, 5, 3, 22, 16)
        }
      }
    }
  }
  g.userData.tunnel = entrance ? entrance * length : null
  return yield* batchSteps(g)
}
