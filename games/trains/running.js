import * as T from 'three'
import { Kit, at, keep, shape } from './mesher.js'
import { metal } from './metal.js'
import { bent, drum, finesse, loft, prism, ring, run, soften, turned } from './forms.js'

// Wheels, trucks, couplers and snowplows. Everything here sits close to the
// player in the yard, so it is built from the parts a real truck has.

const GAUGE = 0.7525
const tone = (v) => ({ color: [v, v, v * 0.97] })

/** Rolled steel wheel: hub, curved plate, rim, tread and flange. Points run [radius, across]. */
const wheelProfile = (r) => [
  [0, -0.075], [r * 0.24, -0.075], [r * 0.27, -0.05], [r * 0.36, -0.018], [r * 0.6, -0.002], [r * 0.74, -0.012], [r * 0.79, -0.052], [r * 0.81, -0.062], [r + 0.014, -0.064],
  [r + 0.024, -0.06], [r + 0.028, -0.052], [r + 0.024, -0.042], [r + 0.006, -0.03], [r, -0.02], [r - 0.003, 0.05], [r - 0.006, 0.062], [r - 0.014, 0.067], [r * 0.82, 0.067], [r * 0.79, 0.058], [r * 0.75, 0.02], [r * 0.6, 0.024],
  [r * 0.36, 0.03], [r * 0.28, 0.07], [r * 0.25, 0.092], [r * 0.14, 0.094], [r * 0.13, 0.08], [0, 0.08],
]
/** Only the band that touches the rail is polished. */
function worn(g, r) {
  const p = g.attributes.position, c = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) {
    const d = Math.hypot(p.getY(i), p.getZ(i)), x = Math.abs(p.getX(i))
    const bright = d > r - 0.0075 && d < r + 0.026 && x < 0.058, rim = d > r * 0.8
    c.set(bright ? [0.7, 0.69, 0.68] : rim ? [0.17, 0.135, 0.108] : d < r * 0.3 ? [0.1, 0.088, 0.076] : [0.135, 0.108, 0.088], i * 3)
  }
  g.setAttribute('color', new T.BufferAttribute(c, 3))
  return g
}
/** Lighter wheelset for trains further away. */
export const plainAxle = (r) =>
  keep('plain-axle' + r, () => {
    const k = new Kit({ soft: true }), m = metal('wheel'), wheel = new T.LatheGeometry([[0, -0.07], [r + 0.028, -0.06], [r, -0.02], [r, 0.066], [0, 0.06]].map((p) => new T.Vector2(...p)), 14).rotateZ(Math.PI / 2)
    for (const s of [-1, 1]) k.of(m).add(wheel, at(s * (GAUGE + 0.005), 0, 0, s > 0 ? Math.PI : 0), { color: [0.17, 0.14, 0.115] })
    k.of(m).tube(0.075, 1.5, 0, 0, 0, { color: [0.16, 0.14, 0.12] }, 0, 0, Math.PI / 2, 6)
    return k.of(m).geometry()
  })
export const axle = (r) =>
  keep('axle' + r, () => {
    const k = new Kit({ soft: true }), m = k.of(metal('wheel')), wheel = worn(turned(wheelProfile(r), 56).rotateZ(Math.PI / 2), r), dull = { color: [0.13, 0.112, 0.096] }
    for (const s of [-1, 1]) {
      m.add(wheel, at(s * (GAUGE + 0.005), 0, 0, s > 0 ? Math.PI : 0), {})
      // Holes and balance marks show the wheel turning.
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2
        m.add(shape.tube(16), at(s * (GAUGE + 0.03), Math.sin(a) * r * 0.55, Math.cos(a) * r * 0.55, 0, 0, Math.PI / 2, r * 0.17, 0.014, r * 0.17), { color: [0.03, 0.026, 0.023] })
      }
      if (finesse.k === 1) for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; m.add(shape.tube(8), at(s * (GAUGE + 0.1), Math.sin(a) * r * 0.19, Math.cos(a) * r * 0.19, 0, 0, Math.PI / 2, 0.026, 0.016, 0.026), { color: [0.2, 0.18, 0.16] }) }
    }
    m.add(turned([[0.078, -0.7], [0.095, -0.66], [0.095, -0.5], [0.078, -0.46], [0.078, 0.46], [0.095, 0.5], [0.095, 0.66], [0.078, 0.7]], 18).rotateZ(Math.PI / 2), at(), dull)
    // Vented brake discs between the wheels.
    if (r < 0.5) for (const x of [-0.34, 0.34]) m.add(turned([[0.12, -0.06], [r * 0.72, -0.05], [r * 0.72, -0.025], [r * 0.5, -0.02], [r * 0.5, 0.02], [r * 0.72, 0.025], [r * 0.72, 0.05], [0.12, 0.06]], 28).rotateZ(Math.PI / 2), at(x), { color: [0.3, 0.27, 0.25] })
    return m.geometry()
  })

/** Upright helical spring of height 1. */
const helix = (r, wire, turns) => keep('helix' + [r, wire, turns], () => {
  const out = [], per = finesse.k < 1 ? 6 : 10, n = turns * per
  for (let i = 0; i <= n; i++) { const a = (i / per) * Math.PI * 2; out.push(new T.Vector3(Math.cos(a) * r, i / n - 0.5, Math.sin(a) * r)) }
  const g = run(out, ring(wire, finesse.k < 1 ? 4 : 6))
  g.computeVertexNormals()
  return g
})
const spring = (b, x, y, z, r, h, turns = 4, wire = r * 0.24, v = 1) => {
  b.add(helix(r, wire / h, turns), at(x, y, z, 0, 0, 0, 1, h, 1), tone(v))
  for (const e of [-1, 1]) b.add(shape.tube(16), at(x, y + (e * h) / 2, z, 0, 0, 0, r * 2.7, 0.022, r * 2.7), tone(v * 0.8))
}
const bolts = (b, x, y, z, R, n, s, size = 0.02) => {
  for (let i = 0; i < n; i++) { const a = ((i + 0.5) / n) * Math.PI * 2; b.add(shape.tube(6), at(x, y + Math.sin(a) * R, z + Math.cos(a) * R, 0, 0, Math.PI / 2, size * 1.7, size, size * 1.7), tone(0.8)) }
}

/** Fabricated or cast side frame with a pedestal at every axle. */
const sideFrame = (axles, r, low) => keep('side-frame' + [axles, r, low], () => {
  const a = axles[0], z = axles[axles.length - 1], mid = (a + z) / 2, two = axles.length === 2, top = r + 0.36, foot = r - 0.06
  const line = [[a - 0.62, top - 0.12], [a - 0.42, top]]
  if (two) line.push([a + 0.38, top], [mid - 0.42, top - 0.12 - low], [mid + 0.42, top - 0.12 - low], [z - 0.38, top])
  line.push([z + 0.42, top], [z + 0.62, top - 0.12], [z + 0.62, top - 0.26], [z + 0.33, top - 0.3])
  for (let i = axles.length - 1; i >= 0; i--) {
    const c = axles[i]
    line.push([c + 0.3, foot], [c + 0.2, foot], [c + 0.19, r + 0.15], [c - 0.19, r + 0.15], [c - 0.2, foot], [c - 0.3, foot])
    if (i) { const p = axles[i - 1], m = (c + p) / 2; line.push([c - 0.36, r + 0.06], [m + 0.2, r - 0.02 - low], [m - 0.2, r - 0.02 - low], [p + 0.36, r + 0.06]) }
  }
  line.push([a - 0.33, top - 0.3], [a - 0.62, top - 0.26])
  return prism(line, 0.11, 0.035, finesse.k < 1 ? 1 : 3)
})
/** Powered or coach truck with springs, dampers and brakes. */
function truck(k, axles, r, heavy) {
  const dark = k.of(metal('chassis')), gray = k.of(metal('gray')), steel = k.of(metal('rods')), rubber = k.of(metal('rubber'))
  const a = axles[0], z = axles[axles.length - 1], mid = (a + z) / 2, x = 1.03, two = axles.length === 2, low = two ? 0.08 : 0, fine = finesse.k === 1
  for (const s of [-1, 1]) {
    dark.add(sideFrame(axles, r, low), at(s * x), tone(1.05))
    // Rolled lip along the top edge of the frame.
    for (const c of axles) dark.box(0.17, 0.028, 0.72, s * x, r + 0.362, c, tone(1.15))
    for (const c of axles) {
      // Journal box, bearing cap and its bolts, liners and a grounding strap.
      dark.box(0.2, 0.3, 0.33, s * (x + 0.01), r, c, { ...tone(0.95), round: 0.03 })
      gray.add(turned([[0, 0], [0.15, 0], [0.15, 0.035], [0.135, 0.05], [0.105, 0.055], [0.1, 0.075], [0.085, 0.085], [0, 0.088]], 30).rotateZ(-s * Math.PI / 2), at(s * (x + 0.105), r, c), tone(0.62))
      if (fine) bolts(steel, s * (x + 0.157), r, c, 0.12, 6, s, 0.017)
      for (const d of [-1, 1]) {
        dark.box(0.18, 0.05, 0.16, s * x, r - 0.03, c + d * 0.255, tone(0.9))
        spring(gray, s * (x + 0.005), r + 0.085, c + d * 0.255, 0.058, 0.2, 4, 0.015, 0.75)
      }
      // Vertical damper.
      const d = c < mid ? -1 : 1
      gray.rod([s * (x + 0.12), r + 0.34, c + d * 0.4], [s * (x + 0.12), r + 0.12, c + d * 0.4], 0.033, tone(0.8), 12)
      steel.rod([s * (x + 0.12), r + 0.12, c + d * 0.4], [s * (x + 0.12), r - 0.06, c + d * 0.4], 0.014, tone(0.7), 8)
      dark.box(0.13, 0.05, 0.08, s * (x + 0.07), r - 0.07, c + d * 0.38, tone(0.9))
      // Tread brake: hanger, block and slack rod.
      for (const e of heavy ? [-1, 1] : []) {
        const q = c + e * (r + 0.045)
        dark.add(keep('shoe' + r + e, () => {
          const p = []
          for (let i = 0; i <= 6; i++) { const t = -0.42 + (i / 6) * 0.84; p.push([-e * (r + 0.045) + e * Math.cos(t) * (r + 0.006), Math.sin(t) * (r + 0.006)]) }
          return prism([...p, [e * 0.045, 0.14], [e * 0.045, -0.14]], 0.085, 0.004, 1)
        }), at(s * (GAUGE + 0.02), r, q), tone(0.75))
        dark.rod([s * (GAUGE + 0.02), r + 0.02, q + e * 0.05], [s * (GAUGE + 0.02), r + 0.4, q + e * 0.08], 0.021, tone(0.9), 8)
      }
      if (heavy && fine) {
        // Sand pipe aimed at the rail.
        const e = c < mid ? -1 : 1
        gray.add(bent([[s * 0.98, r + 0.34, c + e * (r + 0.2)], [s * 0.94, r - 0.08, c + e * (r + 0.17)], [s * GAUGE, 0.07, c + e * (r - 0.1)]], 0.014, 0.12, 8), at(), tone(0.7))
      }
    }
    // Secondary suspension: rubber stacks or an air spring over the middle.
    if (heavy) for (const d of [-0.21, 0.21]) {
      for (let i = 0; i < 4; i++) rubber.add(drum(0.115, 0.034, 0.01, 22), at(s * (x - 0.02), r + 0.36 + i * 0.05, mid + d), { color: [2.4, 2.4, 2.4] })
      for (let i = 0; i < 5; i++) gray.add(drum(0.122, 0.014, 0.003, 22), at(s * (x - 0.02), r + 0.337 + i * 0.05, mid + d), tone(0.7))
    } else {
      rubber.add(turned([[0, 0], [0.2, 0], [0.25, 0.04], [0.265, 0.09], [0.25, 0.14], [0.2, 0.18], [0, 0.18]], 32), at(s * (x - 0.02), r + 0.2, mid), { color: [2.6, 2.6, 2.6] })
      gray.add(drum(0.27, 0.03, 0.006, 32), at(s * (x - 0.02), r + 0.39, mid), tone(0.7))
    }
    // Yaw damper along the frame, swing links and bump stops.
    gray.rod([s * (x + 0.17), r + 0.3, mid - 0.62], [s * (x + 0.17), r + 0.3, mid - 0.12], 0.045, tone(0.85), 16)
    steel.rod([s * (x + 0.17), r + 0.3, mid - 0.12], [s * (x + 0.17), r + 0.3, mid + 0.36], 0.02, tone(0.75), 10)
    for (const d of [-0.66, 0.4]) dark.box(0.16, 0.12, 0.07, s * (x + 0.11), r + 0.3, mid + d, tone(0.95))
    // Brake cylinders and the pipes that feed them.
    for (const c of two ? [mid] : [(axles[0] + axles[1]) / 2, (axles[1] + axles[2]) / 2]) {
      const y = r + 0.1 - low * 1.3
      gray.add(turned([[0, -0.15], [0.07, -0.15], [0.088, -0.13], [0.088, 0.09], [0.1, 0.1], [0.1, 0.13], [0.06, 0.15], [0, 0.16]], 24).rotateX(Math.PI / 2), at(s * (x + 0.13), y, c), tone(0.72))
      steel.rod([s * (x + 0.13), y, c - 0.14], [s * (x + 0.13), y, c - 0.42], 0.015, tone(0.7), 8)
      dark.box(0.1, 0.16, 0.05, s * (x + 0.06), y, c + 0.02, tone(0.9))
      if (fine) rubber.add(bent([[s * (x + 0.13), y + 0.08, c + 0.06], [s * (x + 0.16), r + 0.42, c + 0.12], [s * (x - 0.05), r + 0.56, c + 0.2]], 0.013, 0.1, 7), at(), { color: [2, 2, 2] })
    }
    dark.rod([s * (x + 0.075), r + 0.395, a - 0.5], [s * (x + 0.075), r + 0.395, z + 0.5], 0.013, tone(0.9), 6)
    dark.rod([s * (x + 0.075), r + 0.42, a - 0.3], [s * (x + 0.075), r + 0.42, z + 0.3], 0.009, tone(1.2), 6)
  }
  // Cross members, bolster and traction motors.
  for (const c of [a - 0.56, z + 0.56]) dark.box(2.02, 0.14, 0.1, 0, r + 0.2, c, tone(0.8))
  dark.box(1.95, 0.24, 0.46, 0, r + 0.2, mid, tone(0.8))
  if (heavy) axles.forEach((c, i) => {
    const e = i === axles.length - 1 ? -1 : 1
    dark.add(turned([[0, -0.36], [0.2, -0.36], [0.27, -0.3], [0.27, 0.3], [0.2, 0.36], [0, 0.36]], 20).rotateZ(Math.PI / 2), at(-0.1, r + 0.06, c + e * 0.5), tone(0.65))
    dark.box(0.14, 0.36, 0.95, 0.52, r - 0.04, c + e * 0.24, { ...tone(0.7), round: 0.05 })
  })
}
/** Three-piece freight truck: two cast frames, a sprung bolster, roller bearings. */
function castTruck(k, axles, r) {
  const dark = k.of(metal('chassis')), gray = k.of(metal('gray')), a = axles[0], z = axles[axles.length - 1], x = 1.0, rough = finesse.k < 1
  const g = keep('cast-frame' + [axles, r], () => {
    const y = r - 0.02, p = new T.Shape()
    const line = [[a - 0.2, y + 0.02], [a - 0.17, y + 0.14], [a + 0.1, y + 0.2], [-0.5, y + 0.37], [0.5, y + 0.37], [z - 0.1, y + 0.2], [z + 0.17, y + 0.14], [z + 0.2, y + 0.02], [z + 0.15, y - 0.07], [z + 0.09, y + 0.09], [z - 0.09, y + 0.09], [z - 0.15, y - 0.06], [0.44, y - 0.29], [-0.44, y - 0.29], [a + 0.15, y - 0.06], [a + 0.09, y + 0.09], [a - 0.09, y + 0.09], [a - 0.15, y - 0.07]]
    soften(line, 0.05, rough ? 1 : 4).forEach(([u, v], i) => (i ? p.lineTo(u, v) : p.moveTo(u, v)))
    const hole = (pts, R) => { const h = new T.Path(); soften(pts, R, rough ? 1 : 4).forEach(([u, v], i) => (i ? h.lineTo(u, v) : h.moveTo(u, v))); h.closePath(); p.holes.push(h) }
    for (const s of [-1, 1]) hole([[s * 0.36, y + 0.24], [s * 0.36, y - 0.18], [s * (z - 0.24), y + 0.03], [s * (z - 0.24), y + 0.1]], 0.05)
    hole([[-0.23, y + 0.24], [0.23, y + 0.24], [0.23, y - 0.19], [-0.23, y - 0.19]], 0.025)
    return new T.ExtrudeGeometry(p, { depth: 0.09, bevelEnabled: true, bevelSize: 0.022, bevelThickness: 0.022, bevelSegments: rough ? 1 : 3 }).translate(0, 0, -0.045).rotateY(-Math.PI / 2)
  })
  for (const s of [-1, 1]) {
    dark.add(g, at(s * x), tone(1))
    for (const d of [-0.155, 0, 0.155]) spring(gray, s * x, r - 0.1, d, 0.062, 0.2, 3, 0.016, 0.7)
    dark.box(0.26, 0.17, 0.4, s * x, r + 0.1, 0, { ...tone(0.95), round: 0.025 })
    for (const c of axles) {
      gray.add(turned([[0, 0], [0.1, 0], [0.105, 0.03], [0.092, 0.06], [0.072, 0.07], [0.066, 0.1], [0, 0.104]], rough ? 14 : 26).rotateZ(-s * Math.PI / 2), at(s * (x + 0.03), r, c), tone(0.6))
      dark.box(0.16, 0.07, 0.22, s * x, r + 0.09, c, tone(0.9))
      if (!rough) for (let i = 0; i < 3; i++) { const q = (i / 3) * Math.PI * 2; gray.add(shape.tube(6), at(s * (x + 0.13), r + Math.sin(q) * 0.042, c + Math.cos(q) * 0.042, 0, 0, Math.PI / 2, 0.026, 0.02, 0.026), tone(0.9)) }
    }
  }
  dark.box(2, 0.22, 0.38, 0, r + 0.12, 0, { ...tone(0.8), round: 0.02 })
  for (const c of axles) {
    const e = c < 0 ? 1 : -1
    dark.rod([-0.78, r - 0.02, c + e * (r + 0.09)], [0.78, r - 0.02, c + e * (r + 0.09)], 0.03, tone(0.8), 8)
    for (const s of [-1, 1]) dark.box(0.09, 0.26, 0.07, s * GAUGE, r, c + e * (r + 0.05), tone(0.7))
  }
}
const plainTruck = (k, axles, r) => {
  const dark = k.of(metal('chassis')), a = axles[0], z = axles[axles.length - 1]
  for (const s of [-1, 1]) dark.box(0.08, 0.2, z - a + 0.7, s * 0.56, r + 0.12, (a + z) / 2, {})
  dark.box(2, 0.24, 0.5, 0, r + 0.22, (a + z) / 2, {})
}
/** Truck for one end of a vehicle. */
export function bogie(axles, r, style = 'coach') {
  const group = new T.Group(), k = new Kit({ soft: true })
  if (style === 'none') return { group, axles, r }
  if (style === 'bare') plainTruck(k, axles, r)
  else if (style === 'freight') castTruck(k, axles, r)
  else truck(k, axles, r, style === 'power')
  k.build(group)
  return { group, axles, r }
}

/** Flexible air hose with a metal glad hand, hanging from (x, y, z). */
export function hose(k, x, y, z, dir, { drop = 0.5, r = 0.022, lean = 0, color } = {}) {
  k.of(metal('rubber')).add(bent([[x, y, z - dir * 0.06], [x, y, z + dir * 0.1], [x + lean * 0.4, y - drop * 0.6, z + dir * 0.2], [x + lean, y - drop, z + dir * 0.06]], r, 0.16, 9), at(), { color: color ?? [1.8, 1.8, 1.8] })
  const s = k.of(metal('rods'))
  s.tube(r * 1.45, 0.05, x, y, z + dir * 0.02, tone(0.55), 0, Math.PI / 2, 0, 10)
  s.box(0.035, 0.09, 0.055, x + lean, y - drop - 0.02, z + dir * 0.05, { ...tone(0.55), round: 0.012 })
}
/** Knuckle or screw coupling with hoses. `dir` is -1 at the front. */
export function coupler(k, z, dir, style) {
  const dark = k.of(metal('chassis')), steel = k.of(metal('rods')), gray = k.of(metal('gray'))
  const turn = dir > 0 ? Math.PI : 0
  if (style === 'buffers') {
    for (const s of [-1, 1]) {
      dark.add(turned([[0.17, 0], [0.17, 0.03], [0.125, 0.035], [0.115, 0.06], [0.105, 0.3], [0.118, 0.31], [0.118, 0.34], [0.07, 0.345], [0, 0.345]], 28).rotateX((dir * Math.PI) / 2), at(s * 0.87, 1.06, z - dir * 0.02), tone(1.1))
      steel.add(turned([[0.07, 0.3], [0.07, 0.52], [0.09, 0.545], [0.235, 0.555], [0.245, 0.565], [0.24, 0.578], [0.15, 0.59], [0, 0.596]], 40).rotateX((dir * Math.PI) / 2), at(s * 0.87, 1.06, z - dir * 0.02), tone(0.42))
      for (const u of [-1, 1]) for (const v of [-1, 1]) steel.tube(0.017, 0.03, s * 0.87 + u * 0.1, 1.06 + v * 0.1, z + dir * 0.02, tone(0.4), 0, Math.PI / 2, 0, 6)
    }
    // Drawhook with a screw coupling hanging from it.
    dark.box(0.3, 0.26, 0.05, 0, 1.03, z + dir * 0.02, tone(1.1))
    dark.add(keep('drawhook', () => prism(soften([[0, -0.05], [-0.26, -0.06], [-0.36, -0.02], [-0.4, 0.06], [-0.36, 0.15], [-0.29, 0.16], [-0.32, 0.08], [-0.28, 0.03], [-0.2, 0.05], [0, 0.05]], 0.02, 3), 0.06, 0.004, 1)), at(0, 1.03, z, turn), tone(0.9))
    const link = keep('chain-link', () => { const p = [[-0.035, -0.12, 0], [0.035, -0.12, 0], [0.035, 0.12, 0], [-0.035, 0.12, 0], [-0.035, -0.11, 0]]; return bent(p, 0.015, 0.03, 8) })
    for (let i = 0; i < 3; i++) steel.add(link, at(0, 0.96 - i * 0.2, z + dir * (0.3 - i * 0.03), i % 2 ? 1.57 : 0), tone(0.4))
    for (const s of [-1, 1]) hose(k, s * 0.3, 0.95, z, dir, { drop: 0.46, lean: s * 0.05 }), hose(k, s * 0.46, 0.95, z, dir, { drop: 0.4, r: 0.017, lean: s * 0.04 })
    return
  }
  // Draft gear pocket, shank and a type E head with its hinged knuckle.
  dark.box(0.46, 0.34, 0.06, 0, 0.88, z + dir * 0.02, tone(1.1))
  dark.box(0.15, 0.17, 0.62, 0, 0.88, z + dir * 0.12, { ...tone(1), round: 0.02 })
  const plan = (points, h, r) => prism(soften(points, r, finesse.k < 1 ? 1 : 4), h, 0.004, 1).rotateZ(Math.PI / 2)
  dark.add(keep('coupler-head', () => plan([[-0.36, 0.08], [-0.46, 0.2], [-0.62, 0.23], [-0.72, 0.19], [-0.7, 0.13], [-0.58, 0.09], [-0.55, 0.02], [-0.56, -0.08], [-0.63, -0.12], [-0.6, -0.2], [-0.46, -0.18], [-0.36, -0.08]], 0.3, 0.035)), at(0, 0.88, z, turn), tone(0.95))
  steel.add(keep('knuckle', () => plan([[-0.55, -0.2], [-0.66, -0.19], [-0.76, -0.11], [-0.78, -0.02], [-0.73, 0.04], [-0.67, 0.03], [-0.68, -0.05], [-0.62, -0.1], [-0.55, -0.1]], 0.22, 0.03)), at(0, 0.88, z, turn), { color: [0.42, 0.36, 0.31] })
  steel.tube(0.028, 0.38, dir < 0 ? 0.15 : -0.15, 0.88, z + dir * 0.6, tone(0.5), 0, 0, 0, 12)
  dark.box(0.11, 0.12, 0.09, 0, 0.7, z + dir * 0.52, tone(0.9))
  // Uncoupling lever across the end.
  for (const s of [-1, 1]) {
    steel.add(bent([[s * 0.02, 0.62, z + dir * 0.52], [s * 0.05, 0.6, z + dir * 0.3], [s * 0.5, 0.98, z + dir * 0.11], [s * 1.25, 0.98, z + dir * 0.11], [s * 1.33, 0.78, z + dir * 0.16]], 0.013, 0.07, 8), at(), tone(0.45))
    gray.box(0.04, 0.07, 0.1, s * 0.95, 0.98, z + dir * 0.06, tone(0.6))
  }
  hose(k, 0.33, 0.8, z, dir, { drop: 0.42, r: 0.027, lean: -0.05 })
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) hose(k, s * (0.6 + i * 0.085), 1.03, z, dir, { drop: 0.3 + i * 0.02, r: 0.0155, lean: s * 0.03 })
}

/** Curved snowplow in two swept halves. */
export function plow(k, z, dir, { wide = 1.42, top = 0.74, name = 'chassis', color } = {}) {
  const b = k.of(metal(name)), turn = dir > 0 ? Math.PI : 0
  for (const s of [-1, 1]) b.add(keep('plow' + [s, wide, top], () => {
    const rings = [], n = finesse.k < 1 ? 4 : 10
    for (let i = 0; i <= n; i++) {
      const u = i / n, x = s * u * wide, back = 0.06 - 0.46 * (1 - u ** 1.25), hi = top - 0.07 * u, face = [], rear = []
      for (let j = 0; j <= 6; j++) { const t = j / 6, y = 0.115 + (hi - 0.115) * t, f = back - 0.17 * (1 - t) ** 2 - 0.05 * t ** 3; face.push([x, y, f]); rear.unshift([x, y, f + 0.028]) }
      rings.push([...face, ...rear])
    }
    return loft(rings)
  }), at(0, 0, z, turn), color ?? tone(1.1))
  // Wear strip, braces and lifting holes.
  for (const s of [-1, 1]) {
    k.of(metal('rods')).rod([0, 0.115, z + dir * 0.57], [s * wide, 0.115, z + dir * 0.12], 0.012, tone(0.5), 6)
    for (const u of [0.35, 0.75]) k.of(metal('chassis')).rod([s * u * wide, 0.3, z + dir * (0.4 - u * 0.4)], [s * u * wide * 0.9, 0.95, z - dir * 0.35], 0.028, tone(0.8), 8)
  }
}
/** Bent grab iron standing off a panel. n points out of the panel. */
export function grab(k, a, b, n, name = 'gray', r = 0.0125, off = 0.07) {
  const o = n.map((v) => v * off), up = (p) => p.map((v, i) => v + o[i])
  k.of(metal(name)).add(bent([a, up(a), up(b), b], r, 0.035, 8), at(), {})
}
