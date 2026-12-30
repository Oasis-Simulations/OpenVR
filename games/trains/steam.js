import * as T from 'three'
import { Kit, at, hex, keep, shape } from './mesher.js'
import { enamel, metal } from './metal.js'
import { TALL, mixed, skin } from './livery.js'
import { scratch } from './art.js'
import { bent, block, drum, finesse, prism, run, section, slab, turned } from './forms.js'

// Distances run from the front of the engine, in meters.
const PLAN = {
  pacific: {
    drivers: [5.45, 7.66, 9.87], main: 1, crank: 0.33, cylinders: [{ a: 2.95, r: 0.42, y: 1.03, x: 1.04 }], groups: [[0, 1, 2]],
    lead: [1.95, 3.87], leadR: 0.48, trail: [12.25], trailR: 0.56, axis: 2.82, smoke: [1.72, 3.55], r0: 0.84, r1: 0.92, box: [9.3, 11.95], boxW: 0.92, boxTop: 3.86,
    chimney: 2.62, chimneyH: 3.99, dome: 6.65, deck: 1.42, cab: [11.95, 13.95], cabW: 1.42, cabTop: 3.96, spokes: 20, splashers: true, uk: true,
  },
  mallet: {
    drivers: [5.75, 7.51, 9.27, 11.03, 14.0, 15.76, 17.52, 19.28], crank: 0.4, cylinders: [{ a: 3.75, r: 0.52, y: 0.98, x: 1.18, to: 2 }, { a: 12.35, r: 0.52, y: 0.98, x: 1.18, to: 6 }], groups: [[0, 1, 2, 3], [4, 5, 6, 7]],
    lead: [2.0, 4.0], leadR: 0.46, trail: [21.3, 23.1], trailR: 0.53, axis: 3.18, smoke: [2.55, 6.4], r0: 1.18, r1: 1.24, box: [18.1, 23.6], boxW: 1.26, boxTop: 4.66,
    chimney: 5.2, chimneyH: 4.94, dome: 11.2, deck: 2.2, cab: [23.6, 25.9], cabW: 1.7, cabTop: 4.76, spokes: 16,
  },
  tank: {
    drivers: [2.35, 4.79, 7.3], crank: 0.29, cylinders: [], groups: [[0, 1, 2]], main: 1,
    axis: 2.16, smoke: [1.0, 2.0], r0: 0.68, r1: 0.7, box: [5.0, 6.5], boxW: 0.72, boxTop: 2.94, chimney: 1.55, chimneyH: 3.72, dome: 4.1, deck: 1.3, cab: [6.5, 8.6], cabW: 1.24, cabTop: 3.56, spokes: 14, tanks: [2.35, 6.5], uk: true,
  },
}

function driver(r, n, crank, color, white) {
  return keep(['driver', r, n, color, white].join(), () => {
    const k = new Kit(), m = metal('gray'), b = k.of(m), steel = [1.35, 1.31, 1.26], paint = hex(color).map((v) => v * 5 + 0.03)
    const spoke = turned([[0.034, 0], [0.027, 0.05], [0.022, 0.5], [0.024, 0.9], [0.04, 1]], 12), nut = turned([[0, 0.02], [0.03, 0.02], [0.036, 0.012], [0.036, 0]], 6)
    const tire = new T.LatheGeometry([[r - 0.075, -0.07], [r + 0.028, -0.07], [r + 0.028, -0.036], [r, -0.028], [r - 0.004, 0.07], [r - 0.075, 0.07], [r - 0.075, -0.07]].map((p) => new T.Vector2(...p)), rounds(88)).rotateZ(Math.PI / 2)
    const rim = new T.LatheGeometry([[r - 0.15, -0.05], [r - 0.073, -0.06], [r - 0.073, 0.06], [r - 0.15, 0.05], [r - 0.15, -0.05]].map((p) => new T.Vector2(...p)), rounds(88)).rotateZ(Math.PI / 2)
    for (const s of [-1, 1]) {
      const x = s * 0.7575, phase = s > 0 ? 0 : Math.PI / 2, out = s > 0 ? Math.PI : 0
      b.add(tire, at(x, 0, 0, out), { color: steel })
      b.add(rim, at(x, 0, 0, out), { color: white ? [2.6, 2.6, 2.5] : paint })
      b.add(turned([[0, 0.12], [0.1, 0.12], [0.13, 0.1], [0.165, 0.06], [0.185, 0.02], [0.185, -0.1], [0, -0.1]], 40), at(x, 0, 0, 0, 0, -s * Math.PI / 2), { color: paint })
      for (let i = 0; i < 6; i++) b.add(nut, at(x + s * 0.12, Math.cos(i * 1.047) * 0.065, Math.sin(i * 1.047) * 0.065, 0, 0, -s * Math.PI / 2, 0.45), { color: steel })
      b.tube(0.1, 0.26, x, 0, 0, { color: steel }, 0, 0, Math.PI / 2, 16)
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2
        b.add(spoke, at(x, Math.cos(a) * 0.13, Math.sin(a) * 0.13, 0, a, 0, 0.8, r - 0.27, 1.15), { color: paint })
      }
      // Crank boss and the balance weight opposite it.
      const cy = Math.cos(phase) * crank, cz = Math.sin(phase) * crank
      b.add(shape.box(), at(x, cy / 2, cz / 2, 0, phase, 0, 0.13, crank + 0.1, 0.2), { color: paint })
      b.tube(0.1, 0.18, x, cy, cz, { color: paint }, 0, 0, Math.PI / 2, 16)
      b.tube(0.062, 0.5, x + s * 0.2, cy, cz, { color: steel }, 0, 0, Math.PI / 2, 14)
      const w = new T.Shape(), span = 0.62
      w.absarc(0, 0, r - 0.12, -span, span)
      w.lineTo(Math.cos(span) * (r - 0.12), Math.sin(span) * (r - 0.12))
      b.add(new T.ExtrudeGeometry(w, { depth: 0.1, bevelEnabled: false, curveSegments: 40 }).translate(0, 0, -0.05).rotateY(Math.PI / 2).rotateX(Math.PI / 2), at(x, 0, 0, 0, phase + Math.PI / 2 + Math.PI / 2), { color: paint })
    }
    b.tube(0.1, 1.5, 0, 0, 0, { color: [0.5, 0.5, 0.5] }, 0, 0, Math.PI / 2, 14)
    return b.geometry()
  })
}

/** Forged rod with eyes, running along -z from the origin. */
function rodGeometry(eyes, h = 0.12, w = 0.045) {
  const s = new T.Shape(), first = eyes[0], last = eyes[eyes.length - 1]
  s.moveTo(first, -h / 2); s.lineTo(last, -h / 2); s.lineTo(last, h / 2); s.lineTo(first, h / 2); s.closePath()
  const k = new Kit(), b = k.of(metal('rods'))
  b.add(new T.ExtrudeGeometry(s, { depth: w, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 4 }).translate(0, 0, -w / 2).rotateY(Math.PI / 2), at(), {})
  for (const e of [-1, 1]) for (let i = 1; i < eyes.length; i++) b.box(0.004, h * 0.46, eyes[i] - eyes[i - 1] - 0.36, e * (w / 2 + 0.0125), 0, -(eyes[i] + eyes[i - 1]) / 2, { color: [0.3, 0.28, 0.25] })
  for (const e of eyes) {
    b.tube(0.115, w + 0.05, 0, 0, -e, {}, 0, 0, Math.PI / 2, 36)
    b.tube(0.066, w + 0.066, 0, 0, -e, { color: [0.8, 0.56, 0.3] }, 0, 0, Math.PI / 2, 28)
    b.tube(0.05, w + 0.085, 0, 0, -e, { color: [0.8, 0.8, 0.8] }, 0, 0, Math.PI / 2, 24)
    // Oil cup.
    b.tube(0.022, 0.05, 0, 0.13, -e, { color: [0.9, 0.66, 0.34] }, 0, 0, 0, 14)
    b.tube(0.028, 0.012, 0, 0.158, -e, { color: [0.9, 0.66, 0.34] }, 0, 0, 0, 6)
  }
  return b.geometry()
}
const part = (g, name = 'rods', cast = true) => {
  const m = new T.Mesh(g, metal(name))
  m.castShadow = cast
  m.matrixAutoUpdate = false
  return m
}
const unit = () => keep('unitrod', () => new Kit().of(metal('rods')).box(0.03, 0.07, 1, 0, 0, -0.5, {}).geometry())
/** Stretches a unit rod between two points in the same plane. */
function span(mesh, x, ay, az, by, bz) {
  const dy = by - ay, dz = bz - az, l = Math.hypot(dy, dz)
  mesh.position.set(x, ay, az)
  mesh.rotation.set(Math.atan2(dy, -dz), 0, 0)
  mesh.scale.set(1, 1, l)
  mesh.updateMatrix()
}

/** Working coupling rods, connecting rods and valve gear. */
function motion(v, plan, r, L) {
  const pieces = [], g = v.group
  plan.groups.forEach((group, n) => {
    const cyl = plan.cylinders[n], main = plan.drivers[cyl?.to ?? group[plan.main ?? 2]] - L / 2
    const offset = plan.uk ? 0 : n * 0.55
    for (const s of [-1, 1]) {
      const phase = s > 0 ? 0 : Math.PI / 2, x = s * 0.93
      const eyes = group.map((i) => main - (plan.drivers[i] - L / 2)).sort((a, b) => a - b)
      const couple = part(rodGeometry(eyes))
      g.add(couple)
      const p = { s, phase, x, main, couple, offset, cyl }
      if (cyl) {
        const cz = cyl.a - L / 2, l = main - cz - 1.55
        p.l = l
        p.rod = part(rodGeometry([0, l], 0.15, 0.055))
        const k = new Kit(), b = k.of(metal('rods'))
        b.box(0.12, 0.34, 0.34, 0, 0, 0, {})
        b.box(0.2, 0.08, 0.42, 0, 0.21, 0, {})
        b.box(0.2, 0.08, 0.42, 0, -0.21, 0, {})
        b.tube(0.045, 1.5, 0, 0, -0.85, {}, 0, Math.PI / 2, 0, 12)
        b.box(0.04, 0.42, 0.06, s * 0.09, -0.32, -0.02, {})
        p.cross = part(b.geometry())
        for (const q of ['ecc', 'link', 'radius', 'lever', 'arm']) g.add((p[q] = part(unit(), 'rods', false)))
        g.add(p.rod, p.cross)
      }
      pieces.push(p)
    }
  })
  const c = plan.crank
  return (dist) => {
    for (const p of pieces) {
      const t = p.phase - dist / r - p.offset, y = Math.cos(t) * c, z = Math.sin(t) * c
      p.couple.position.set(p.x, r + y, p.main + z)
      p.couple.updateMatrix()
      if (!p.cyl) continue
      const rx = p.x + p.s * 0.1, drop = p.cyl.y - (r + y), reach = Math.sqrt(p.l * p.l - drop * drop), hz = p.main + z - reach
      p.rod.position.set(rx, r + y, p.main + z)
      p.rod.rotation.set(Math.asin(drop / p.l), 0, 0)
      p.rod.updateMatrix()
      p.cross.position.set(p.cyl.x * p.s, p.cyl.y, hz)
      p.cross.updateMatrix()
      // Walschaerts gear: return crank, link, radius rod and lap lever.
      const ex = p.x + p.s * 0.2, e = t + 1.75, ey = r + Math.cos(e) * c * 0.55, ez = p.main + Math.sin(e) * c * 0.55
      const lz = p.main - p.l * 0.55, ly = p.cyl.y + 0.62, swing = (ez - p.main) * 0.75
      span(p.arm, ex, r + y, p.main + z, ey, ez)
      span(p.ecc, ex, ey, ez, ly - 0.42, lz + swing)
      span(p.link, ex, ly - 0.42, lz + swing, ly + 0.28, lz - swing * 0.66)
      const vz = p.cyl.a - v.length / 2 + 0.72 + swing * 0.25 + (hz - p.main + p.l) * 0.1
      span(p.radius, ex, ly + 0.12, lz - swing * 0.28, p.cyl.y + 0.5, vz)
      span(p.lever, ex - p.s * 0.05, p.cyl.y + 0.58, vz, p.cyl.y - 0.5, hz)
    }
  }
}

/** Lettering bent around a splasher. */
function nameplate(name) {
  return keep('plate-' + name, () => {
    const [c, x] = scratch(1024, 1024)
    const mid = 512 * 0.955
    x.fillStyle = '#2a0f0b'
    x.fillRect(0, 0, 1024, 1024)
    x.translate(512, 512)
    x.fillStyle = '#e9c069'
    x.font = '800 52px Overpass'
    x.textAlign = 'center'
    x.textBaseline = 'middle'
    const step = Math.min(0.1, 0.9 / name.length)
    ;[...name].forEach((q, i) => {
      x.save()
      x.rotate((i - (name.length - 1) / 2) * step)
      x.fillText(q, 0, -mid)
      x.restore()
    })
    const t = new T.CanvasTexture(c)
    t.colorSpace = T.SRGBColorSpace
    t.anisotropy = 8
    return new T.MeshStandardMaterial({ map: t, roughness: 0.4, metalness: 0.3 })
  })
}
/** Dome-headed rivet, one meter across. Its base sits on y = 0. */
const stud = () => keep('stud', () => (finesse.k < 1 ? new T.ConeGeometry(0.5, 0.38, 4, 1, true).translate(0, 0.19, 0) : turned([[0, 0.38], [0.24, 0.33], [0.42, 0.18], [0.5, 0]], 9)))
const rounds = (n) => Math.round(n * finesse.k)
const lathe = (points, n = 64) => new T.LatheGeometry(points.map((p) => new T.Vector2(...p)), rounds(n))
/** Tube along z between two stations. */
function barrel(b, a0, a1, r0, r1, y, L, o = {}, n = 96) {
  b.add(new T.CylinderGeometry(r0, r1, a1 - a0, rounds(n), 1).rotateX(-Math.PI / 2), at(0, y, (a0 + a1) / 2 - L / 2), o)
}
/** Upright plate cut from a sheet, extruded across the engine. */
function plate(points, holes, w) {
  const s = new T.Shape(points.map((p) => new T.Vector2(...p)))
  for (const h of holes) {
    const [a, y, l, t, r = 0.06] = h, q = new T.Path()
    q.moveTo(a + r, y); q.lineTo(a + l - r, y); q.quadraticCurveTo(a + l, y, a + l, y + r); q.lineTo(a + l, y + t - r); q.quadraticCurveTo(a + l, y + t, a + l - r, y + t); q.lineTo(a + r, y + t); q.quadraticCurveTo(a, y + t, a, y + t - r); q.lineTo(a, y + r); q.quadraticCurveTo(a, y, a + r, y)
    s.holes.push(q)
  }
  return new T.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, -w / 2).rotateY(-Math.PI / 2)
}

export function steamer(train, c, { Vehicle, coupler, rail, ladder }) {
  const { body } = train, plan = PLAN[body.plan], L = body.length, v = new Vehicle(L), k = new Kit({ soft: true }), shell = new Kit({ soft: true })
  const Z = (a) => a - L / 2, r = body.wheel, big = body.plan === 'mallet', small = body.plan === 'tank', uk = plan.uk
  const lined = c.pattern === 'lined', main = enamel(c.body, { wear: 0.12 + c.wear, roughness: 0.4, clearcoat: 0.2, clearcoatRoughness: 0.25 }), black = enamel('#0f1011', { wear: 0.3 + c.wear, roughness: 0.55, clearcoat: 0.12, clearcoatRoughness: 0.35 }), line = enamel(c.line, { wear: c.wear })
  const paint = k.of(main), dark = k.of(black), trim = k.of(line), steel = k.of(metal('rods')), brass = k.of(metal('brass')), copper = k.of(metal('copper')), frame = k.of(uk && !small ? enamel(c.band, { wear: c.wear * 1.5 }) : metal('chassis'))
  const soot = [0.75, 0.75, 0.75], y = plan.axis

  // --- Boiler, cladding bands and smokebox ---
  const [s0, s1] = plan.smoke, [b0, b1] = plan.box
  barrel(dark, s0 + 0.06, s1, plan.r0 - 0.01, plan.r0 - 0.01, y, L, { color: soot })
  barrel(paint, s1, b0 + 0.25, plan.r0, plan.r1, y, L)
  const bands = Math.round((b0 - s1) / (big ? 1.5 : 1.1))
  for (let i = 0; i <= bands; i++) {
    const a = s1 + 0.04 + ((b0 - s1 - 0.1) * i) / bands, rr = plan.r0 + ((plan.r1 - plan.r0) * (a - s1)) / (b0 - s1) + 0.006
    barrel(big ? paint : dark, a - 0.04, a + 0.04, rr, rr, y, L)
    if (lined && !big) for (const e of [-0.055, 0.055]) barrel(trim, a + e - 0.009, a + e + 0.009, rr + 0.001, rr + 0.001, y, L)
  }
  // Smokebox door, hinges, dart and rivets.
  dark.add(lathe([[0, 0.24], [plan.r0 * 0.3, 0.22], [plan.r0 * 0.62, 0.14], [plan.r0 * 0.84, 0.03], [plan.r0 * 0.86, 0], [plan.r0 * 0.94, 0], [plan.r0, -0.05], [plan.r0, -0.12]]).rotateX(-Math.PI / 2), at(0, y, Z(s0)), { color: soot })
  steel.tube(0.05, 0.12, 0, y, Z(s0) - 0.28, {}, 0, Math.PI / 2, 0, 14)
  for (const a of [0.4, -0.9]) steel.rod([0, y, Z(s0) - 0.32], [Math.sin(a) * 0.3, y + Math.cos(a) * 0.3, Z(s0) - 0.32], 0.016, {})
  for (const e of [-0.28, 0.28]) dark.box(plan.r0 * 1.5, 0.06, 0.04, -0.06, y + e * plan.r0, Z(s0) - 0.17, {})
  for (let i = 0; i < 28; i++) {
    const t = (i / 28) * Math.PI * 2
    dark.add(stud(), at(Math.cos(t) * plan.r0 * 0.9, y + Math.sin(t) * plan.r0 * 0.9, Z(s0) - 0.004, 0, -Math.PI / 2, 0, 0.032), {})
  }
  // Handrails on stanchions.
  for (const s of [-1, 1]) {
    const rr = plan.r1 + 0.09, hy = y + rr * 0.42, hx = s * rr * 0.9
    steel.rod([hx, hy, Z(s0 + 0.2)], [hx, hy, Z(plan.cab[0])], 0.018, {}, 8)
    for (let a = s0 + 0.4; a < plan.cab[0]; a += 1.3) steel.rod([hx, hy, Z(a)], [hx * 0.88, hy - 0.03, Z(a)], 0.014, {})
  }
  // --- Firebox: rounded top, sloping shoulders ---
  const fire = new T.Shape(), w = plan.boxW, fy0 = small ? 1.45 : big ? 1.7 : 1.55, fy = plan.boxTop
  fire.moveTo(-w, fy0); fire.lineTo(-w, y); fire.bezierCurveTo(-w, y + (fy - y) * 0.75, -w * 0.62, fy, 0, fy); fire.bezierCurveTo(w * 0.62, fy, w, y + (fy - y) * 0.75, w, y); fire.lineTo(w, fy0)
  paint.add(new T.ExtrudeGeometry(fire, { depth: b1 - b0 - 0.14, bevelEnabled: true, bevelSize: 0.045, bevelThickness: 0.06, bevelSegments: 5, curveSegments: 40 }), at(0, 0, Z(b0)), {})
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) for (let j = 0; j < 3; j++) steel.add(keep('washout', () => turned([[0, 0.022], [0.011, 0.022], [0.013, 0.012], [0.021, 0.01], [0.026, 0.003], [0.026, -0.03]], 24)), at(s * (w + 0.044) * (j === 2 ? 0.98 : 1), y - 0.1 + j * 0.26, Z(b0 + 0.35 + (i * (b1 - b0 - 0.6)) / 4), 0, 0, (-s * Math.PI) / 2), {})

  // --- Chimney, dome, safety valves, whistle ---
  const stack = (a) => {
    const base = y + plan.r0 - 0.03, h = plan.chimneyH - base, q = big ? 0.42 : small ? 0.24 : 0.3
    dark.add(lathe([[q * 1.55, -0.12], [q * 1.3, 0.02], [q * 1.02, 0.12], [q * 0.94, h * 0.55], [q, h - 0.1], [q * 1.16, h - 0.08], [q * 1.16, h - 0.02], [q * 1.02, h], [q * 0.86, h], [q * 0.8, h * 0.3]]), at(0, base, Z(a)), { color: soot })
    v.stacks.push([0, plan.chimneyH, Z(a)])
  }
  v.stacks = []
  stack(plan.chimney)
  if (big) stack(plan.chimney + 0.95)
  const domed = (a, q, h, m) => m.add(lathe([[q * 1.35, -0.18], [q * 1.12, 0], [q, 0.12], [q * 0.98, h * 0.6], [q * 0.8, h * 0.88], [q * 0.4, h * 0.99], [0, h]]), at(0, y + plan.r1 - 0.06, Z(a)), {})
  domed(plan.dome, big ? 0.52 : small ? 0.34 : 0.38, big ? 0.4 : small ? 0.62 : 0.26, paint)
  if (big) for (const a of [8.4, 14.6]) paint.box(1.15, 0.5, 1.9, 0, y + plan.r1 + 0.06, Z(a), {})
  for (const s of [-1, 1]) (uk ? brass : steel).add(lathe([[0.1, 0], [0.1, 0.05], [0.06, 0.07], [0.06, 0.24], [0.075, 0.26], [0.05, 0.3], [0, 0.3]], 16), at(s * 0.13, plan.boxTop - 0.01, Z(b0 + 0.5)), {})
  v.valve = [0, plan.boxTop + 0.3, Z(b0 + 0.5)]
  brass.tube(0.04, 0.24, small ? 0.2 : 0.42, plan.boxTop + (small ? 0.1 : 0.02), Z(b1 - 0.25), {}, 0, 0, 0, 12)
  v.whistle = [small ? 0.2 : 0.42, plan.boxTop + 0.2, Z(b1 - 0.25)]
  // Pipework down the flanks.
  for (const s of [-1, 1]) {
    const x = s * (plan.r1 + 0.035)
    copper.rod([x * 0.95, y - 0.32, Z(s1 - 0.3)], [x * 0.98, y - 0.3, Z(b0 + 0.6)], 0.032, {}, 8)
    copper.rod([x * 0.8, y - 0.62, Z(s1 + 1.2)], [x * 0.86, y - 0.6, Z(b0 + 1)], 0.022, {}, 8)
    copper.rod([x * 0.95, y - 0.32, Z(s1 - 0.3)], [x * 0.86, y - 0.02, Z(s1 - 0.42)], 0.032, {}, 8)
  }

  // --- Frames, running plate, buffer beam ---
  for (const s of [-1, 1]) frame.box(0.05, 0.62, L - 1.2, s * 0.6, r + 0.12, 0.1, {})
  const half = big ? 1.6 : small ? 1.22 : 1.3, deck = plan.deck
  if (!big) {
    dark.box(half * 2, 0.05, plan.cab[1] - 0.6, 0, deck, Z((plan.cab[1] + 0.6) / 2), {})
    for (const s of [-1, 1]) frame.box(0.04, 0.2, plan.cab[1] - 0.6, s * (half - 0.03), deck - 0.1, Z((plan.cab[1] + 0.6) / 2), {}), lined && trim.box(0.044, 0.018, plan.cab[1] - 0.7, s * (half - 0.028), deck - 0.15, Z((plan.cab[1] + 0.6) / 2), {})
    k.of(enamel('#a81d15', { wear: c.wear })).box(2.5, 0.42, 0.07, 0, 1.06, Z(0.56), {})
    for (let i = -4; i < 5; i++) dark.add(stud(), at(i * 0.28, 1.2, Z(0.525), 0, -Math.PI / 2, 0, 0.04), {}), dark.add(stud(), at(i * 0.28, 0.92, Z(0.525), 0, -Math.PI / 2, 0, 0.04), {})
  } else {
    // Air tanks, feed pumps, walkways, pilot and front deck.
    for (const s of [-1, 1]) {
      dark.box(0.62, 0.05, 15.5, s * 1.38, deck, Z(10.6), {})
      dark.box(0.04, 0.14, 15.5, s * 1.68, deck - 0.05, Z(10.6), {})
      steel.box(0.012, 0.03, 15.5, s * 1.704, deck + 0.01, Z(10.6), { color: [1.2, 1.2, 1.15] })
      for (const a of [8.4, 16.4]) dark.tube(0.32, 3.2, s * 1.25, deck - 0.42, Z(a), {}, 0, Math.PI / 2, 0, 24)
      for (let i = 0; i < 2; i++) dark.tube(0.2, 1.35, s * 0.72, 2.25, Z(1.7), {}, 0, 0, 0, 20), dark.tube(0.24, 0.3, s * 0.72, 2.9 - i * 0.92, Z(1.7), {}, 0, 0, 0, 20)
      for (let i = 0; i < 4; i++) dark.box(0.5, 0.04, 0.3, s * 1.22, 0.45 + i * 0.36, Z(0.95), {})
      steel.rod([s * 1.42, 0.8, Z(0.72)], [s * 1.42, 2.6, Z(0.72)], 0.02, {})
      steel.rod([s * 1.42, 2.6, Z(0.72)], [s * 0.9, 2.95, Z(2.2)], 0.02, {})
    }
    dark.box(3, 0.08, 2.6, 0, 1.55, Z(1.7), {})
    dark.box(2.9, 0.5, 0.12, 0, 1.28, Z(0.6), {})
    for (let i = -7; i < 8; i++) dark.rod([i * 0.2, 1.05, Z(0.58)], [i * 0.17, 0.16, Z(0.18 + Math.abs(i) * 0.07)], 0.03, {})
    for (let i = 0; i < 7; i++) dark.rod([-1.05, 2.02 + i * 0.13, Z(3.9 - i * 0.2)], [1.05, 2.02 + i * 0.13, Z(3.9 - i * 0.2)], 0.028, {})
  }
  // Ladders, sanding gear and brake hangers near each wheel.
  for (const a of plan.drivers) for (const s of [-1, 1]) {
    dark.box(0.09, 0.42, 0.1, s * 0.74, r * 0.86, Z(a) + r + 0.06, { color: [0.6, 0.6, 0.6] })
    copper.rod([s * 0.75, 0.12, Z(a) - r * 0.5], [s * 0.7, deck, Z(a) - r * 0.95], 0.012, {})
  }

  // --- Cylinders and slide bars ---
  v.cocks = []
  for (const cy of plan.cylinders) for (const s of [-1, 1]) {
    const m = big ? dark : paint, z = Z(cy.a), x = s * cy.x
    m.add(shape.tube(32), at(x, cy.y, z, 0, Math.PI / 2, 0, cy.r * 2, 1.05, cy.r * 2), {})
    m.add(shape.tube(24), at(x, cy.y + cy.r + 0.16, z, 0, Math.PI / 2, 0, cy.r * 1.15, 1.3, cy.r * 1.15), {})
    m.box(cy.r * 1.5, cy.r + 0.2, 0.95, x - s * 0.08, cy.y + 0.3, z, {})
    for (const e of [-1, 1]) {
      steel.add(shape.tube(28), at(x, cy.y, z + e * 0.54, 0, Math.PI / 2, 0, cy.r * 1.8, 0.05, cy.r * 1.8), {})
      steel.add(shape.tube(20), at(x, cy.y + cy.r + 0.16, z + e * 0.66, 0, Math.PI / 2, 0, cy.r * 0.95, 0.04, cy.r * 0.95), {})
      copper.rod([x, cy.y - cy.r, z + e * 0.4], [x, cy.y - cy.r - 0.14, z + e * 0.4 - 0.1], 0.02, {})
      v.cocks.push([x, cy.y - cy.r - 0.12, z + e * 0.45])
    }
    if (lined && !big) for (const e of [-0.4, 0.4]) trim.add(shape.tube(32), at(x, cy.y, z + e, 0, Math.PI / 2, 0, cy.r * 2 + 0.008, 0.018, cy.r * 2 + 0.008), {})
    for (const e of [-0.25, 0.25]) steel.box(0.12, 0.05, 1.6, x, cy.y + e, z + 1.35, { color: [0.8, 0.8, 0.8] })
    dark.box(0.2, 0.75, 0.1, x - s * 0.1, cy.y + 0.12, z + 2.16, {})
  }

  // --- Painted sheet: splashers, tanks, cab sides ---
  const [c0, c1] = plan.cab, cw = plan.cabW, top = plan.cabTop, sill = small ? 2.32 : big ? 3.1 : 2.55
  const art = skin(L, half * 2, (Vehicle.px ?? 150), (p) => {
    p.rect(0, 0, L, TALL, c.body)
    const box = (a, y0, l, h, q = 0.12) => {
      if (!lined) return
      for (const [w1, col] of [[0.05, uk ? '#0f1011' : c.body], [0.016, c.line]]) p.stroke([[a + q, y0], [a + l - q, y0], [a + l, y0, a + l, y0, a + l, y0 + q], [a + l, y0 + h - q], [a + l, y0 + h, a + l, y0 + h, a + l - q, y0 + h], [a + q, y0 + h], [a, y0 + h, a, y0 + h, a, y0 + h - q], [a, y0 + q], [a, y0, a, y0, a + q, y0]], col, w1)
    }
    box(c0 + 0.12, deck + 0.14, c1 - c0 - 0.24, sill - deck - 0.24)
    p.rivets(c0 + 0.05, deck + 0.05, c1 - 0.05, deck + 0.05, 0.07)
    p.rivets(c0 + 0.04, deck, c0 + 0.04, top, 0.07)
    p.text(c.number, (c0 + c1) / 2, deck + (sill - deck) * 0.36, big ? 0.46 : 0.36, c.line, { font: 'Overpass', weight: 800 })
    if (plan.tanks) {
      const [a, b] = plan.tanks
      box(a + 0.1, deck + 0.12, b - a - 0.2, 1.02)
      p.rivets(a + 0.04, deck + 0.05, b, deck + 0.05, 0.08)
      p.text(c.title, (a + b) / 2, deck + 0.44, 0.36, c.line, { weight: 800, spacing: 14 })
    }
  }, { wear: c.wear, shine: 0.24, roof: '#141617' })
  v.free = art.userData.free
  const sheet = (g, parent = v.group) => {
    const m = new T.Mesh(g, art)
    m.castShadow = m.receiveShadow = true
    parent.add(m)
    return m
  }
  if (plan.splashers) {
    for (const a of plan.drivers) for (const s of [-1, 1]) {
      const q = new T.Shape()
      q.absarc(0, r - deck, r + 0.1, Math.asin((deck - r) / (r + 0.1)), Math.PI - Math.asin((deck - r) / (r + 0.1)))
      sheet(new T.ExtrudeGeometry(q, { depth: 0.36, bevelEnabled: false, curveSegments: 28 }).rotateY(Math.PI / 2).translate(s > 0 ? 0.74 : -1.1, deck, Z(a)))
      if (lined) trim.add(keep('splash' + r, () => new T.TorusGeometry(r + 0.045, 0.009, 4, 40, Math.PI * 0.82).rotateZ(Math.PI * 0.09).rotateY(Math.PI / 2)), at(s * 1.103, r, Z(a)), {})
      if (a === plan.drivers[1]) {
        // Curved brass nameplate.
        const plate = keep('nameplate' + r, () => new T.RingGeometry(r + 0.1, r + 0.25, 30, 1, Math.PI / 2 - 0.55, 1.1).rotateY(Math.PI / 2))
        brass.add(plate, at(s * 1.112, r, Z(a), s > 0 ? 0 : Math.PI), {})
        const text = new T.Mesh(keep('namearc' + r, () => new T.RingGeometry(r + 0.115, r + 0.235, 30, 1, Math.PI / 2 - 0.53, 1.06).rotateY(Math.PI / 2)), nameplate(train.name.toUpperCase()))
        text.position.set(s * 1.116, r, Z(a))
        text.rotation.y = s > 0 ? 0 : Math.PI
        v.group.add(text)
      }
    }
  }
  if (plan.tanks) for (const s of [-1, 1]) {
    const [a, b] = plan.tanks
    sheet(new T.BoxGeometry(0.48, 1.24, b - a).translate(s * 0.96, deck + 0.63, Z((a + b) / 2)))
    dark.add(lathe([[0.17, 0], [0.17, 0.08], [0.13, 0.12], [0, 0.13]], 20), at(s * 0.96, deck + 1.25, Z(a + 0.7)), {})
    steel.rod([s * 1.22, deck + 0.4, Z(a - 0.03)], [s * 1.22, deck + 1.2, Z(a - 0.03)], 0.015, {})
  }
  // Cab: sides with real openings, spectacle plate and a curved roof.
  const eave = top - (big ? 0.42 : 0.48), win = big ? [[0.22, 3.24, 0.8, 0.86], [1.12, 3.24, 0.8, 0.86]] : small ? [[0.34, 2.36, 0.74, 0.62, 0.3]] : [[0.18, 2.62, 0.55, 0.62], [0.86, 2.62, 0.55, 0.62]]
  const cl = c1 - c0, side = small ? [[0, deck], [cl, deck], [cl, eave], [0, eave]] : big ? [[0, deck - 0.1], [cl, deck - 0.1], [cl, eave], [0, eave]] : [[0, deck], [cl - 0.35, deck], [cl - 0.35, sill - 0.1], [cl - 0.2, sill + 0.1], [cl - 0.2, eave - 0.1], [cl, eave], [0, eave]]
  for (const s of [-1, 1]) {
    // plate() mirrors its drawing, so run stations backwards.
    const g = plate(side.map(([a, h]) => [a, h]), win, 0.04)
    sheet(g.translate(s * cw, 0, Z(c0)), v.shell)
  }
  const sd = shell.of(black), sm = shell.of(main)
  const roofArc = new T.Shape(), rw = cw + 0.08
  roofArc.moveTo(-rw, eave - 0.04); roofArc.quadraticCurveTo(-rw * 0.8, top, 0, top); roofArc.quadraticCurveTo(rw * 0.8, top, rw, eave - 0.04); roofArc.lineTo(rw - 0.04, eave - 0.06); roofArc.quadraticCurveTo(rw * 0.78, top - 0.05, 0, top - 0.05); roofArc.quadraticCurveTo(-rw * 0.78, top - 0.05, -rw + 0.04, eave - 0.06)
  sd.add(new T.ExtrudeGeometry(roofArc, { depth: cl + 0.35, bevelEnabled: false, curveSegments: 20 }), at(0, 0, Z(c0) - 0.1), { color: soot })
  const front = new T.Shape()
  front.moveTo(-cw, deck); front.lineTo(-cw, eave); front.quadraticCurveTo(-cw * 0.8, top - 0.05, 0, top - 0.05); front.quadraticCurveTo(cw * 0.8, top - 0.05, cw, eave); front.lineTo(cw, deck)
  for (const s of [-1, 1]) {
    const q = new T.Path(), ox = s * (cw - (big ? 0.2 : 0.24)), oy = big ? 3.85 : small ? 2.95 : 3.15
    small ? q.absarc(ox - s * 0.14, oy, 0.21, 0, 7) : q.absellipse(ox - s * 0.06, oy, 0.17, 0.32, 0, 7)
    front.holes.push(q)
  }
  sm.add(new T.ExtrudeGeometry(front, { depth: 0.04, bevelEnabled: false, curveSegments: 16 }), at(0, 0, Z(c0)), {})
  sd.box(cw * 2, 0.06, cl, 0, deck - 0.02, Z((c0 + c1) / 2), {})
  sd.box(1.5, 1.6, 0.35, 0, deck + 0.85, Z(c0 + 0.2), {})
  for (const s of [-1, 1]) for (const a of [c1 - 0.32, c1 - 0.02]) shell.of(metal('rods')).rod([s * (cw + 0.045), deck + 0.1, Z(a)], [s * (cw + 0.045), sill, Z(a)], 0.0145, {}, 14), [deck + 0.1, sill].forEach((h) => shell.of(metal('rods')).tube(0.022, 0.05, s * (cw + 0.025), h, Z(a), {}, 0, 0, Math.PI / 2, 16))
  for (const s of [-1, 1]) for (let i = 0; i < 2; i++) {
    dark.box(0.3, 0.018, 0.46, s * (half - 0.14), 0.42 + i * 0.42, Z(c1 - 0.3), {}), dark.box(0.012, 0.07, 0.46, s * (half + 0.004), 0.45 + i * 0.42, Z(c1 - 0.3), {}), dark.box(0.3, 0.09, 0.012, s * (half - 0.14), 0.46 + i * 0.42, Z(c1 - 0.07), {})
    if (!i) for (const e of [-0.2, 0.2]) dark.box(0.016, deck - 0.36, 0.07, s * (half - 0.28), (deck + 0.4) / 2, Z(c1 - 0.3) + e, {})
  }
  if (small) {
    // Coal bunker behind the cab.
    sheet(new T.BoxGeometry(half * 2 - 0.02, 1.36, L - c1 - 0.55).translate(0, deck + 0.68, Z((c1 + L - 0.55) / 2)))
    k.of(metal('coal')).add(shape.ball(14, 9), at(0, deck + 1.3, Z((c1 + L - 0.55) / 2), 0, 0, 0, 2.1, 0.6, 0.66), { tile: 0.7 })
    k.of(enamel('#a81d15', { wear: c.wear })).box(2.4, 0.4, 0.06, 0, 1.06, Z(L - 0.54), {})
    coupler(k, L / 2 - 0.55, 1, 'buffers')
  }
  // Driver-side reverser rod.
  steel.rod([train.cab.side * (half - 0.16), deck + 0.34, Z(plan.cab[0])], [train.cab.side * (half - 0.2), deck + 0.2, Z(plan.drivers[0] + (big ? 4 : 0.6))], 0.022, {})

  coupler(k, Z(0.6), -1, uk ? 'buffers' : '')
  if (big) {
    dark.tube(0.3, 0.06, 0, y - 0.55, Z(s0) - 0.2, {}, 0, Math.PI / 2, 0, 28)
    brass.tube(0.24, 0.07, 0, y - 0.55, Z(s0) - 0.21, {}, 0, Math.PI / 2, 0, 28)
    v.addLamp('head', 0, y + 0.05 + plan.r0 * 0.62, Z(s0) - 0.36, 4, 0.17)
    dark.tube(0.21, 0.3, 0, y + 0.05 + plan.r0 * 0.62, Z(s0) - 0.2, {}, 0, Math.PI / 2, 0, 24)
    k.of(metal('brass')).add(lathe([[0, 0.3], [0.08, 0.28], [0.12, 0.14], [0.2, 0], [0.18, 0]], 24), at(0, y + 1.42, Z(3.1)), {})
    for (const s of [-1, 1]) v.addLamp('ditch', s * 0.95, 1.78, Z(0.72), 1.2, 0.07)
  } else {
    // Oil lamps on the buffer beam.
    for (const s of [-1, 1]) {
      const lx = s * 0.78, z = Z(0.72)
      // Tin body on an iron bracket, with a chimney, a bezel and a carrying loop.
      k.of(metal('white')).add(slab(0.15, 0.19, 0.14, 0.022, 0.006), at(lx, deck + 0.175, z - 0.07), { color: [0.62, 0.61, 0.56] })
      dark.box(0.045, 0.1, 0.012, lx, deck + 0.05, z + 0.02, {})
      dark.add(turned([[0.058, 0], [0.058, 0.02], [0.044, 0.028], [0.044, 0.06], [0.054, 0.064], [0.054, 0.078], [0.03, 0.092], [0, 0.094]], 28), at(lx, deck + 0.268, z), {})
      dark.add(turned([[0.056, 0], [0.066, 0], [0.069, 0.012], [0.064, 0.03], [0.058, 0.032]], 32), at(lx, deck + 0.18, z - 0.07, 0, -Math.PI / 2), {})
      dark.add(bent([[lx - 0.055, deck + 0.27, z], [lx - 0.055, deck + 0.42, z], [lx + 0.055, deck + 0.42, z], [lx + 0.055, deck + 0.27, z]], 0.005, 0.03, 8), at(), {})
      v.addLamp('head', lx, deck + 0.18, z - 0.085, 1.0, 0.06)
    }
  }
  if (small) for (const s of [-1, 1]) v.addLamp('tail', s * 0.78, 1.55, L / 2 - 0.45, 0.7, 0.05)
  extras({ k, shell, plan, Z, L, c, y, r, half, deck, big, small, uk, lined, dark, steel, brass, copper, paint, trim, black, main, w, sill, eave, win })
  k.build(v.group)
  shell.build(v.shell)

  // --- Wheels and motion ---
  if (plan.lead) v.bogie(Z((plan.lead[0] + plan.lead[1]) / 2), plan.lead.map((a) => a - (plan.lead[0] + plan.lead[1]) / 2), plan.leadR, 'bare')
  if (plan.trail) {
    const mid = plan.trail.reduce((s, a) => s + a, 0) / plan.trail.length
    v.bogie(Z(mid), plan.trail.map((a) => a - mid), plan.trailR, big ? 'inside' : 'bare')
  }
  v.finish()
  const fixed = { fixed: true, z: 0 }
  const set = new T.InstancedMesh(driver(r, plan.spokes, plan.crank, uk && !small ? c.body : '#17191b', big), metal('gray'), plan.drivers.length)
  set.castShadow = true
  set.boundingSphere = new T.Sphere(new T.Vector3(), v.length / 2 + 1)
  v.group.add(set)
  v.wheelsets ??= []
  v.wheelsets.push({ mesh: set, r, list: plan.drivers.map((a, i) => [fixed, Z(a), !uk && i > 3 ? 0.55 : 0]) })
  v.motion = motion(v, plan, r, L)
  v.motion(0)
  v.pivots = [Z(plan.drivers[0]), Z(plan.drivers[plan.drivers.length - 1])]
  return v
}

/** The many smaller parts that make an engine look like a machine. */
function extras({ k, shell, plan, Z, L, c, y, r, half, deck, big, small, uk, lined, dark, steel, brass, copper, paint, trim, black, main, w, sill, eave, win }) {
  const [s0, s1] = plan.smoke, [b0, b1] = plan.box, [c0, c1] = plan.cab, iron = k.of(metal('chassis')), rubber = k.of(metal('rubber')), pipe = (b, points, q, bend = q * 4) => b.add(bent(points, q, bend, 10), null, {})
  const around = (a, q, from, to, n, size, b) => {
    for (let i = 0; i <= n; i++) { const t = from + ((to - from) * i) / n; b.add(stud(), at(Math.sin(t) * q, y + Math.cos(t) * q, Z(a), 0, 0, -t, size), {}) }
  }
  // Rows of rivets around the smokebox and along the running plate edge.
  for (const a of [s0 + 0.12, s0 + 0.18, s1 - 0.1, s1 - 0.04]) around(a, plan.r0 - 0.011, -2.2, 2.2, big ? 60 : 44, 0.026, dark)
  for (const s of [-1, 1]) for (let a = 0.9; a < c1 - 0.6; a += 0.16) if (!big) k.of(uk && !small ? enamel(c.band, { wear: c.wear * 1.5 }) : metal('chassis')).add(stud(), at(s * (half - 0.009), deck - 0.06, Z(a), 0, 0, (-s * Math.PI) / 2, 0.022), {})
  // Smokebox door ring, clamps and saddle.
  dark.add(new T.TorusGeometry(plan.r0 * 0.875, 0.02, 10, 80), at(0, y, Z(s0) - 0.02), {})
  if (big) for (let i = 0; i < 16; i++) { const t = (i / 16) * Math.PI * 2; dark.box(0.05, 0.13, 0.035, Math.sin(t) * plan.r0 * 0.88, y + Math.cos(t) * plan.r0 * 0.88, Z(s0) - 0.05, {}, 0, 0, -t), steel.tube(0.017, 0.05, Math.sin(t) * plan.r0 * 0.88, y + Math.cos(t) * plan.r0 * 0.88, Z(s0) - 0.08, {}, 0, Math.PI / 2, 0, 6) }
  for (const e of [-0.28, 0.28]) dark.tube(0.03, 0.14, -plan.r0 * 0.83, y + e * plan.r0, Z(s0) - 0.05, {}, 0, 0, 0, 16)
  const low = big ? deck - 0.55 : deck
  dark.add(prism([[-(s1 - s0) * 0.36, low], [(s1 - s0) * 0.36, low], [(s1 - s0) * 0.3, y - plan.r0 * 0.7], [-(s1 - s0) * 0.3, y - plan.r0 * 0.7]], plan.r0 * 1.2, 0.03, 4), at(0, 0, Z((s0 + s1) / 2)), {})
  // Lagging joints, clips and a few pipes that follow the boiler.
  if (!big) for (const s of [-1, 1]) for (let a = s1 + 0.6; a < b0; a += 1.1) dark.box(0.012, 0.05, 0.03, s * (plan.r1 + 0.008) * 0.998, y + 0.03, Z(a), {})
  for (const s of [-1, 1]) {
    const R = (plan.r0 + plan.r1) / 2 + 0.05, spot = (t, q = R) => [s * Math.sin(t) * q, y + Math.cos(t) * q]
    // Exhaust pipe from the ejector, sweeping into the smokebox.
    if (s > 0 && !small) {
      const [px, py] = spot(1.3, R + 0.02)
      pipe(dark, [[px, py, Z(c0 + 0.02)], [px, py, Z(s1 - 0.15)], [px * 0.86, py + 0.02, Z(s1 - 0.35)]], big ? 0.06 : 0.045, 0.2)
      for (let a = s1 + 0.3; a < c0; a += 0.95) dark.box(0.05, 0.016, 0.03, px * 0.965, py - 0.055, Z(a), {}), dark.add(drum(big ? 0.074 : 0.058, 0.05, 0.006, 24), at(px, py, Z(a + 0.4), 0, Math.PI / 2), {})
    }
    // Boiler feed: valve body on the flank and the delivery pipe down to the injector.
    const fa = big ? 9.4 : small ? 3.4 : 6.0, [fx, fy] = spot(1.05, R - 0.03)
    brass.add(keep('clack', () => turned([[0, 0.17], [0.03, 0.165], [0.045, 0.14], [0.045, 0.06], [0.06, 0.05], [0.06, 0.03], [0.05, 0.02], [0.05, -0.04], [0, -0.05]], 28)), at(fx, fy, Z(fa), 0, 0, -s * 0.5), {})
    if (!small) pipe(copper, [[fx * 1.03, fy, Z(fa + 0.03)], [s * (R + 0.05), y - 0.1, Z(fa + 0.1)], [s * (R + 0.02), y - 0.55, Z(fa + 0.1)], [s * (R - 0.1), deck + 0.1, Z(fa + 0.3)]], 0.026, 0.12)
    // Mechanical lubricator with its small pipes.
    const la = big ? 7.4 : small ? 1.6 : 4.35
    dark.add(block(0.2, 0.2, 0.32, 0.015, 2), at(s * (half - 0.24), deck + 0.14, Z(la)), {})
    dark.add(block(0.215, 0.02, 0.335, 0.008, 2), at(s * (half - 0.24), deck + 0.25, Z(la)), {})
    steel.tube(0.05, 0.02, s * (half - 0.12), deck + 0.14, Z(la), {}, 0, 0, Math.PI / 2, 28)
    for (let i = 0; i < 6; i++) pipe(copper, [[s * (half - 0.34), deck + 0.1 + (i % 2) * 0.07, Z(la - 0.12 + i * 0.05)], [s * (half - 0.46), deck + 0.12 + (i % 2) * 0.07, Z(la - 0.12 + i * 0.05)], [s * (half - 0.5), deck + 0.04, Z(la - 0.3 - i * 0.02)], [s * (half - 0.5), deck + 0.03, Z(la - 1)]], 0.0065, 0.05)
    // Injector, overflow and water pipes under the cab.
    const ix = s * (half - 0.2), iz = Z(c0 + 0.35), iy = small ? 0.86 : 0.98
    brass.add(keep('injector', () => turned([[0, -0.2], [0.035, -0.2], [0.035, -0.16], [0.05, -0.15], [0.05, -0.04], [0.036, -0.02], [0.036, 0.05], [0.055, 0.06], [0.055, 0.12], [0.03, 0.15], [0.03, 0.22], [0, 0.22]], 28).rotateX(Math.PI / 2)), at(ix, iy, iz), {})
    pipe(copper, [[ix, iy, iz - 0.2], [ix, iy + 0.02, iz - 0.5], [ix, deck - 0.12, iz - 0.7], [ix, deck - 0.12, iz - 1.6]], 0.024, 0.12)
    pipe(copper, [[ix, iy - 0.04, iz], [ix, iy - 0.3, iz], [ix, iy - 0.42, iz + 0.12]], 0.018, 0.08)
    pipe(copper, [[ix, iy, iz + 0.2], [ix, iy, iz + 0.6], [ix * 0.7, iy - 0.05, iz + 1]], 0.028, 0.14)
    // Handrail stanchions with ball ends.
    const rr = plan.r1 + 0.09, hy = y + rr * 0.42, hx = s * rr * 0.9
    for (let a = s0 + 0.4; a < c0; a += 1.3) steel.add(keep('knob', () => turned([[0, 0.03], [0.014, 0.027], [0.027, 0.012], [0.03, 0], [0.026, -0.014], [0.012, -0.028], [0.011, -0.07], [0.022, -0.085]], 18)), at(hx, hy, Z(a), 0, 0, -s * 1.15), {})
  }
  // Running-plate sheets with rubbed bolt heads.
  if (!big) for (let a = 1.4; a < c0; a += 1.5) for (const s of [-1, 1]) {
    dark.box(half - 0.72, 0.003, 0.012, s * (half + 0.72) / 2, deck + 0.0262, Z(a), { color: [0.4, 0.4, 0.4] })
    for (let i = 0; i < 5; i++) dark.add(stud(), at(s * (0.8 + i * (half - 0.88) / 4), deck + 0.025, Z(a + 0.06), 0, 0, 0, 0.018), { color: [1.6, 1.55, 1.5] })
  }
  // Springs, hangers, axle boxes, brake shoes and rigging at every driving wheel.
  for (const [i, a] of plan.drivers.entries()) for (const s of [-1, 1]) {
    const z = Z(a), x = s * 0.55
    iron.add(block(0.18, 0.36, 0.34, 0.015, 2), at(x, r, z), {})
    if (r > 0.75) for (let q = 0; q < 6; q++) iron.box(0.09, 0.014, 0.95 - q * 0.13, x, r - 0.3 - q * 0.0145, z, {})
    else for (let q = 0; q < 6; q++) iron.box(0.09, 0.014, 0.95 - q * 0.13, x, r + 0.42 + q * 0.0145, z, {})
    const side = i === plan.drivers.length - 1 && !big ? -1 : 1
    if (big && i % 4 === 3) continue
    // Cast shoe hugging the tread.
    const shoe = keep('shoe' + r, () => { const q = new T.Shape(); q.absarc(0, 0, r + 0.012, -0.42, 0.42); q.absarc(0, 0, r + 0.075, 0.42, -0.42, true); return new T.ExtrudeGeometry(q, { depth: 0.09, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2, curveSegments: 16 }).translate(0, 0, -0.045).rotateY(-Math.PI / 2) })
    iron.add(shoe, at(s * 0.757, r, z, side > 0 ? 0 : Math.PI, side > 0 ? 0.12 : -0.12), {})
    iron.box(0.03, r * 0.95, 0.06, s * 0.835, r + 0.16, z + side * (r + 0.1), {}, 0, side * 0.06)
    steel.tube(0.026, 0.14, s * 0.8, r - 0.03, z + side * (r + 0.07), { color: [0.5, 0.5, 0.5] }, 0, 0, Math.PI / 2, 16)
    if (s > 0) iron.tube(0.028, 1.6, 0, 0.36, z + side * (r + 0.06), {}, 0, 0, Math.PI / 2, 14)
    iron.box(0.02, 0.05, 1.5, s * 0.42, 0.36, z + r + 0.5, {})
  }
  // Outside frame over the trailing wheels.
  if (plan.trail && !big) for (const s of [-1, 1]) {
    const z = Z(plan.trail[0]), x = s * 1.0, q = plan.trailR
    iron.add(prism([[-1.15, 0.95], [-1.0, 1.2], [1.2, 1.2], [1.2, 0.98], [0.42, 0.9], [0.27, 0.4], [-0.27, 0.4], [-0.42, 0.9]], 0.035, 0.05, 4), at(x, 0, z), {})
    iron.add(block(0.2, 0.33, 0.33, 0.02, 3), at(x + s * 0.06, q, z), {})
    iron.add(turned([[0, 0.03], [0.09, 0.03], [0.1, 0.022], [0.1, 0]], 28), at(x + s * 0.16, q, z, 0, 0, (-s * Math.PI) / 2), {})
    for (let i = 0; i < 9; i++) iron.box(0.1, 0.014, 1.12 - i * 0.11, x + s * 0.08, q + 0.27 + i * 0.0146, z, {}, 0, 0)
    iron.box(0.13, 0.17, 0.09, x + s * 0.08, q + 0.31, z, {})
    for (const e of [-0.54, 0.54]) steel.rod([x + s * 0.08, q + 0.24, z + e], [x + s * 0.08, 1.16, z + e], 0.016, { color: [0.5, 0.5, 0.5] }, 14), iron.add(block(0.1, 0.05, 0.08, 0.008), at(x + s * 0.08, 1.16, z + e), {})
    for (let i = 0; i < 8; i++) iron.add(stud(), at(x + s * 0.0175, 1.1, z - 0.9 + i * 0.27, 0, 0, (-s * Math.PI) / 2, 0.028), {})
  }
  // Cylinder covers: studs around the ends, relief valves and lagging bands.
  for (const cy of plan.cylinders) for (const s of [-1, 1]) {
    const x = s * cy.x, z = Z(cy.a)
    for (const e of [-1, 1]) {
      for (let i = 0; i < 14; i++) { const t = (i / 14) * Math.PI * 2; steel.tube(0.013, 0.026, x + Math.cos(t) * cy.r * 0.8, cy.y + Math.sin(t) * cy.r * 0.8, z + e * 0.57, { color: [0.65, 0.65, 0.65] }, 0, Math.PI / 2, 0, 6) }
      steel.add(turned([[0, 0.05], [cy.r * 0.35, 0.045], [cy.r * 0.5, 0.02], [cy.r * 0.52, 0]], 40), at(x, cy.y, z + e * 0.565, 0, (e * Math.PI) / 2), {})
      brass.add(turned([[0, 0.09], [0.02, 0.09], [0.026, 0.07], [0.026, 0.02], [0.034, 0.01], [0.034, 0]], 18), at(x + s * cy.r * 0.4, cy.y - cy.r * 0.4, z + e * 0.57, 0, (e * Math.PI) / 2), {})
      dark.add(drum(cy.r + 0.01, 0.05, 0.004, 64), at(x, cy.y, z + e * 0.49, 0, Math.PI / 2), {})
    }
    pipe(dark, [[x - s * 0.1, cy.y + cy.r * 1.3, z], [x - s * 0.18, cy.y + cy.r * 2.2, z], [s * plan.r0 * 0.75, y - plan.r0 * 0.55, z]], cy.r * 0.3, 0.25)
    pipe(steel, [[x + s * 0.02, cy.y - cy.r - 0.06, z - 0.42], [x + s * 0.02, cy.y - cy.r - 0.06, z + 1.1], [x - s * 0.2, cy.y - cy.r + 0.1, z + 1.4]], 0.011, 0.08)
  }
  // Safety-valve seat, whistle stand and sand boxes with their pipes.
  dark.add(block(0.5, 0.05, 0.3, 0.02, 3), at(0, plan.boxTop + 0.008, Z(b0 + 0.5)), {})
  if (small) for (const s of [-1, 1]) dark.add(block(0.3, 0.34, 0.26, 0.03, 3), at(s * 0.92, deck + 0.18, Z(1.5)), {}), dark.add(drum(0.07, 0.04, 0.008, 28), at(s * 0.92, deck + 0.37, Z(1.5)), {})
  // Front end: vacuum or air standpipe, lamp irons, guard irons and coupling hook.
  if (!big) {
    pipe(dark, [[0.34, 0.86, Z(0.5)], [0.34, 0.86, Z(0.34)], [0.34, 1.55, Z(0.34)], [0.34, 1.62, Z(0.24)], [0.34, 1.5, Z(0.18)]], 0.034, 0.1)
    pipe(rubber, [[0.34, 1.5, Z(0.18)], [0.35, 1.28, Z(0.16)], [0.31, 1.0, Z(0.22)], [0.24, 0.96, Z(0.4)]], 0.038, 0.12)
    for (let i = 0; i < 9; i++) rubber.add(new T.TorusGeometry(0.038, 0.006, 8, 20), at(0.345, 1.46 - i * 0.022, Z(0.175), 0, Math.PI / 2), {})
    for (const s of [-1, 1]) {
      iron.box(0.03, 0.62, 0.09, s * 0.7, 0.45, Z(0.95), {}, 0, -0.2)
      for (const q of [0, 1]) dark.add(drum(0.18 - q * 0.05, 0.02, 0.004, 40), at(s * 0.87, 1.06, Z(0.51) - q * 0.02, 0, Math.PI / 2), {})
    }
  }
  // Cab: beading around the windows, roof ribs, ventilator, rain strip and works plate.
  const cs = shell.of(metal('brass')), cd = shell.of(black), wood = shell.of(metal('wood'))
  for (const s of [-1, 1]) {
    const x = s * (plan.cabW + 0.024)
    for (const [a, h, l, t] of win) {
      const P = [[a, h], [a + l, h], [a + l, h + t], [a, h + t]].map(([p, q]) => [x, q, Z(c0) + p]), mid = P.map((p, i) => p.map((v, j) => (v + P[(i + 1) % 4][j]) / 2))
      const loop = [mid[3], P[0], mid[0], P[1], mid[1], P[2], mid[2], P[3], mid[3]]
      ;(big ? cd : cs).add(bent(loop, 0.011, 0.06, 8), null, {})
      wood.add(block(0.09, 0.03, l + 0.04, 0.01, 2), at(x, h - 0.012, Z(c0) + a + l / 2), {})
    }
    shell.of(metal('brass')).add(block(0.008, 0.13, 0.26, 0.003), at(x - s * 0.002, deck + 0.24, Z(c0 + 0.34)), {})
    shell.of(metal('trim')).add(block(0.006, 0.1, 0.23, 0.002), at(x + s * 0.0015, deck + 0.24, Z(c0 + 0.34)), { color: [0.12, 0.012, 0.01] })
    cd.box(0.02, 0.035, c1 - c0 + 0.2, s * (plan.cabW * 0.86), eave + 0.17, Z((c0 + c1) / 2), {}, 0, 0, -s * 0.6)
  }
  for (let i = 0; i < 3; i++) cd.add(block(0.62, 0.05, 0.42, 0.018, 3), at(0, plan.cabTop + 0.005 + (i === 1 ? 0.02 : 0), Z(c0 + 0.55 + i * ((c1 - c0 - 0.9) / 2))), {})
  if (big) {
    // Pipes from the sand domes, bell frame, headlight visor, number boards and firebox stays.
    for (const a of [8.4, 14.6]) for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
      const z = Z(a - 0.7 + i * 0.46), t = (q) => [s * Math.sin(q) * (plan.r1 + 0.02), y + Math.cos(q) * (plan.r1 + 0.02), z]
      pipe(dark, [t(0.4), t(0.8), t(1.2), t(1.6), t(1.95), [s * 1.0, deck - 0.3, z + (i - 1.5) * 0.2]], 0.017, 0.2)
      dark.add(drum(0.13, 0.05, 0.01, 32), at(0, y + plan.r1 + 0.33, Z(a - 0.45 + (i % 2) * 0.9)), {})
    }
    for (const s of [-1, 1]) for (let i = 0; i < 20; i++) for (let j = 0; j < 6; j++) paint.add(stud(), at(s * (w + 0.044), y - 1.1 + j * 0.2, Z(b0 + 0.25 + i * ((b1 - b0 - 0.6) / 19)), 0, 0, (-s * Math.PI) / 2, 0.03), {})
    for (const s of [-1, 1]) {
      steel.box(0.03, 0.42, 0.05, s * 0.2, y + 1.34, Z(3.1), {})
      for (let i = 0; i < 13; i++) for (const q of [2.25, 2.9 - 0.92 * 0]) dark.add(drum(q === 2.25 ? 0.214 : 0.256, 0.012, 0.002, 40), at(s * 0.72, q - (q === 2.25 ? 0.5 : 0.12) + i * (q === 2.25 ? 0.078 : 0.02), Z(1.7)), {})
      pipe(copper, [[s * 0.72, 3.05, Z(1.7)], [s * 0.72, 3.3, Z(1.75)], [s * 0.95, 3.4, Z(2.4)], [s * 1.15, 3.35, Z(3.2)]], 0.035, 0.15)
      pipe(dark, [[s * 0.9, 2.6, Z(1.8)], [s * 1.2, 2.5, Z(2.1)], [s * 1.3, deck + 0.1, Z(2.9)], [s * 1.3, deck - 0.15, Z(6.7)]], 0.03, 0.2)
    }
    steel.rod([-0.2, y + 1.52, Z(3.1)], [0.2, y + 1.52, Z(3.1)], 0.018, {}, 14)
    for (let i = 0; i < 6; i++) dark.add(new T.TorusGeometry(plan.r0 + 0.004, 0.012, 8, 96), at(0, y, Z(s0 + 0.3 + i * 0.68)), {})
    // Walkway treads and edge rail.
    for (const s of [-1, 1]) for (let a = 3; a < 18.2; a += 0.3) dark.box(0.56, 0.004, 0.02, s * 1.38, deck + 0.027, Z(a), { color: [1.5, 1.5, 1.5] })
  }
  if (lined && !big) for (const s of [-1, 1]) for (const e of [0.05, 0.13]) trim.box(0.003, 0.006, c1 - 1, s * (half - 0.0085), deck - e, Z((c1 + 0.6) / 2), {})
  void main
}

/** Coal and water behind the engine. */
export function tender(train, c, { Vehicle, coupler }) {
  const { body } = train, L = body.tender, v = new Vehicle(L), k = new Kit({ soft: true }), big = body.plan === 'mallet', b = big ? 1.62 : 1.3
  const deck = 1.3, top = big ? 4.1 : 3.05, dark = k.of(metal('chassis')), steel = k.of(metal('steel'))
  const lined = c.pattern === 'lined'
  const art = skin(L, b * 2, Vehicle.px ?? 150, (p) => {
    p.rect(0, 0, L, TALL, c.body)
    if (lined) for (const [w, col] of [[0.05, big ? c.body : '#0f1011'], [0.016, c.line]]) p.stroke([[0.25, deck + 0.2], [L - 0.25, deck + 0.2], [L - 0.25, top - 0.2], [0.25, top - 0.2], [0.25, deck + 0.2]], col, w)
    p.rivets(0.06, deck + 0.06, L - 0.06, deck + 0.06, 0.07)
    p.rivets(0.06, top - 0.08, L - 0.06, top - 0.08, 0.07)
    for (let a = big ? 2.4 : 9; a < L; a += 2.4) p.rivets(a, deck, a, top, 0.07)
    p.text(big ? c.title : c.title, L / 2, deck + (top - deck) * 0.4, big ? 0.62 : 0.5, c.line, { weight: 800, spacing: big ? 26 : 40 })
  }, { wear: c.wear, shine: 0.24 })
  v.free = art.userData.free
  const s = new T.Shape(), curl = 0.16
  s.moveTo(-b, deck); s.lineTo(-b, top - curl); s.quadraticCurveTo(-b, top, -b + curl * (big ? 3 : 0.2), top + (big ? 0.2 : 0)); s.lineTo(b - curl * (big ? 3 : 0.2), top + (big ? 0.2 : 0)); s.quadraticCurveTo(b, top, b, top - curl); s.lineTo(b, deck)
  const m = new T.Mesh(new T.ExtrudeGeometry(s, { depth: L - 0.9, bevelEnabled: false, curveSegments: 8 }).translate(0, 0, -L / 2 + 0.35), art)
  m.castShadow = m.receiveShadow = true
  v.group.add(m)
  // Coal space, planks and the load itself.
  const cl = L * (big ? 0.42 : 0.55), z = -L / 2 + 0.55 + cl / 2, y = top + (big ? 0.2 : 0)
  for (const e of [-1, 1]) k.of(enamel(c.body, { wear: c.wear })).box(0.05, 0.42, cl + 0.3, e * (b - (big ? 0.5 : 0.1)), y + 0.2, z, {})
  k.of(metal('coal')).add(keep('tender-coal', () => {
    const g = new T.PlaneGeometry(1, 1, 60, 90).rotateX(-Math.PI / 2), p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) * 2, q = p.getZ(i) * 2, n = Math.sin(i * 91.7) * 43758.5
      p.setY(i, (1 - x * x) * (1 - q ** 4) * 0.8 + (n - Math.floor(n)) * 0.14)
    }
    g.computeVertexNormals()
    return g
  }), at(0, y - 0.02, z, 0, 0, 0, (b - (big ? 0.52 : 0.12)) * 2, 1, cl), { tile: 0.7 })
  dark.add(lathe([[0.28, 0], [0.28, 0.16], [0.22, 0.22], [0, 0.24]], 24), at(0, y, L / 2 - 1.5), {})
  for (const e of [-1, 1]) {
    steel.rod([e * (b + 0.04), 1.4, -L / 2 + 0.3], [e * (b + 0.04), top - 0.3, -L / 2 + 0.3], 0.018, {})
    for (let i = 0; i < 6; i++) dark.rod([e * 0.5 - 0.2, 1.2 + i * 0.32, L / 2 - 0.5], [e * 0.5 + 0.2, 1.2 + i * 0.32, L / 2 - 0.5], 0.014, {})
    dark.box(0.07, 0.5, L - 0.9, e * 1.02, 1.02, 0, {})
    dark.box(0.3, 0.05, 0.5, e * (b - 0.1), 0.5, -L / 2 + 0.5, {})
  }
  dark.box(b * 2 - 0.1, 0.18, L - 0.7, 0, deck - 0.08, 0, {})
  const r = big ? 0.53 : 0.635, n = big ? 7 : 4, gap = big ? 1.75 : 1.46, axles = Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * gap)
  const gray = k.of(metal('gray')), rust = { color: [0.75, 0.72, 0.68] }
  for (const e of [-1, 1]) {
    // Plate or cast frame with an opening at each axle and between them.
    dark.add(keep('tender-frame' + [L, big], () => {
      const lo = r - 0.12, hi = deck - 0.1, line = [[-L / 2 + 0.55, hi], [-L / 2 + 0.55, hi - 0.3]]
      for (const a of axles) line.push([a - 0.36, hi - 0.34], [a - 0.27, lo], [a - 0.185, lo], [a - 0.18, r + 0.19], [a + 0.18, r + 0.19], [a + 0.185, lo], [a + 0.27, lo], [a + 0.36, hi - 0.34])
      line.push([L / 2 - 0.55, hi - 0.3], [L / 2 - 0.55, hi])
      return prism(line, big ? 0.1 : 0.035, 0.03, finesse.k < 1 ? 1 : 3)
    }), at(e * 1.07), {})
    // Angle iron, studs and grab rails around the tank.
    dark.box(0.05, 0.05, L - 0.92, e * (b + 0.008), deck + 0.02, -0.05, { color: [1.2, 1.2, 1.2] })
    if (finesse.k === 1) for (let q = -L / 2 + 0.5; q < L / 2 - 0.65; q += 0.14) dark.add(stud(), at(e * (b + 0.032), deck + 0.026, q, 0, 0, (-e * Math.PI) / 2, 0.02), { color: [1.3, 1.3, 1.3] })
    for (const q of [L / 2 - 0.75]) steel.add(bent([[e * b, 1.5, q], [e * (b + 0.06), 1.5, q], [e * (b + 0.06), top - 0.3, q], [e * b, top - 0.3, q]], 0.014, 0.05, 8), null, {})
    for (let i = 0; i < 3; i++) dark.box(0.32, 0.025, 0.3, e * (b - 0.12), 0.42 + i * 0.3, L / 2 - 0.7, rust)
    for (const d of [-0.14, 0.14]) dark.box(0.02, 0.8, 0.03, e * (b + 0.02), 0.8, L / 2 - 0.7 + d, rust)
    // Brake rigging and pipes under the edge.
    gray.rod([e * 0.86, 0.34, axles[0] - 0.4], [e * 0.86, 0.34, axles[n - 1] + 0.4], 0.02, rust, 8)
    gray.rod([e * 1.18, deck - 0.2, -L / 2 + 0.7], [e * 1.18, deck - 0.2, L / 2 - 0.7], 0.018, rust, 8)
  }
  for (const a of axles) for (const e of [-1, 1]) {
    dark.box(0.2, 0.32, 0.33, e * 1.09, r, a, { round: 0.03 })
    gray.add(lathe([[0.125, 0], [0.125, 0.025], [0.1, 0.045], [0.05, 0.055], [0, 0.056]], 26), at(e * 1.19, r, a, 0, 0, (-e * Math.PI) / 2), { color: [0.7, 0.7, 0.7] })
    dark.box(0.06, 0.05, 0.12, e * 1.2, r + 0.13, a, {})
    // Leaf spring with its buckle and hangers.
    for (let i = 0; i < 6; i++) dark.add(keep('leaf' + i, () => { const l = 1.02 - i * 0.14, p = Array.from({ length: 9 }, (_, j) => [0, 0.07 * ((j / 4 - 1) * l) ** 2 * 4, ((j / 4 - 1) * l) / 2]); return run(p, section([[-0.045, -0.008], [0.045, -0.008], [0.045, 0.008], [-0.045, 0.008]]), { up: new T.Vector3(0, 1, 0) }) }), at(e * 1.15, r + 0.24 - i * 0.017 + (0.1 - i * 0.004), a), { color: [0.9, 0.88, 0.85] })
    dark.box(0.12, 0.15, 0.1, e * 1.15, r + 0.29, a, { round: 0.015 })
    for (const d of [-0.5, 0.5]) dark.rod([e * 1.15, r + 0.24, a + d], [e * 1.15, r + 0.52, a + d], 0.016, {}, 8)
    // Brake hanger and block.
    dark.rod([e * 0.78, r + 0.5, a + r + 0.1], [e * 0.78, r - 0.2, a + r + 0.07], 0.022, {}, 8)
    dark.box(0.1, 0.34, 0.07, e * 0.78, r, a + r + 0.045, { color: [0.6, 0.58, 0.55] })
  }
  coupler(k, L / 2 - 0.4, 1, big ? '' : 'buffers')
  if (!big) k.of(enamel('#a81d15', { wear: c.wear })).box(2.4, 0.4, 0.06, 0, 1.06, L / 2 - 0.42, {})
  v.addLamp('tail', 0.8, 1.6, L / 2 - 0.42, 0.8, 0.06)
  k.build(v.group)
  // Only the wheels of the first bogie matter here: all axles share one frame.
  const only = v.bogie(0, axles, r, 'none')
  v.finish()
  only.fixed = true
  v.pivots = [axles[0], axles[n - 1]]
  return v
}
export { mixed }
