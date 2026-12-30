import * as T from 'three'
import { Cab, finish, lampOn } from './cabkit.js'
import { bent, block, loft, oblong, prism, run, section, slab, strip, turned } from './forms.js'
import { at, hex, keep, shape } from './mesher.js'
import { far, line } from './displays.js'
import { clock } from './util.js'

const TAU = Math.PI * 2
// b: inner half width, windows: [first, pitch, sill, width, height]
const LOOK = {
  modern: { b: 1.4, wall: '#cfd1cd', low: '#5d656a', seat: '#24324a', crown: '#1b2027', trim: '#1d2226', floor: '#33393f', pitch: 0.95, row: 'two', head: '#9aa3a8', table: '#bdb8aa', surround: '#b9bdba', runner: '#23272c', blind: '#8f8d85' },
  fluted: { b: 1.42, wall: '#cbc3af', low: '#6e5c44', seat: '#5c2622', trim: '#b9bdbf', floor: '#41342c', pitch: 1.1, row: 'two', head: '#d8d2c2', table: '#7a4c2c', metal: true, curtain: '#8a6c48', surround: '#a9adad', runner: '#4b221f', shell: '#4a3b30' },
  dome: { b: 1.42, wall: '#cbc3af', low: '#6e5c44', seat: '#5c2622', trim: '#b9bdbf', floor: '#41342c', pitch: 1.1, row: 'two', head: '#d8d2c2', table: '#7a4c2c', metal: true, curtain: '#8a6c48', surround: '#a9adad', runner: '#4b221f', shell: '#4a3b30' },
  mark3: { b: 1.27, wall: '#cdc7b6', low: '#7d6f58', seat: '#27466f', crown: '#27466f', trim: '#3a3f42', floor: '#453c34', pitch: 1.17, row: 'bay', head: '#c9c1ad', table: '#b9b19e', surround: '#a79f8d', runner: '#2f3a48', blind: '#8a7c5e' },
  teak: { b: 1.28, wall: '#8f5228', low: '#6f3c1b', seat: '#561b20', trim: '#9c8050', floor: '#43191c', pitch: 1.95, row: 'bay', head: '#e4dac4', table: '#74401f', wood: true, lamp: true, curtain: '#7d5a34', runner: '#5a2024' },
  heritage: { b: 1.24, wall: '#97602f', low: '#744322', seat: '#48181a', trim: '#9c8050', floor: '#362820', pitch: 1.95, row: 'bay', head: '#e4dac4', table: '#74401f', wood: true, lamp: true, curtain: '#5a2a22', runner: '#4a1c1c' },
  bullet: { b: 1.56, wall: '#dcdcd5', low: '#a9aeae', seat: '#1f3c69', crown: '#1a2a44', trim: '#6b7276', floor: '#434b55', pitch: 1.04, row: 'three', head: '#e6e4dc', table: '#d8d5cc', surround: '#c8cac5', runner: '#2f3742', blind: '#cfcabb' },
  velaro: { b: 1.36, wall: '#d6d7d1', low: '#5b4a35', seat: '#1f2e46', crown: '#17202f', trim: '#2a2f33', floor: '#323946', pitch: 0.95, row: 'two', head: '#b39c6f', table: '#9a7146', surround: '#c2c2ba', runner: '#232a36', blind: '#9a937f' },
  metro: { b: 1.36, wall: '#c4c9ca', low: '#a5acae', seat: '#6e3d22', trim: '#c4c8ca', floor: '#4e5458', pitch: 1.9, row: 'bench', head: '#fff', table: '#fff', surround: '#8f9698' },
}
function windows(style, L) {
  const out = []
  if (style === 'modern') for (let a = 3.3; a < L - 4.4; a += 1.9) out.push([a, 2.08, 1.62, 0.86])
  else if (style === 'fluted' || style === 'dome') for (let a = 2.9; a < L - 4; a += 1.72) out.push([a, 2.14, 1.32, 0.74])
  else if (style === 'mark3') for (let i = 0; i < 8; i++) out.push([2.35 + i * 2.34, 1.98, 1.85, 0.8])
  else if (style === 'teak') for (let i = 0; i < 9; i++) { const w = (L - 1.2) / 9; i % 4 && out.push([0.6 + i * w + 0.32, 1.98, w - 0.64, 0.82]) }
  else if (style === 'heritage') for (let i = 0; i < 8; i++) { const w = (L - 0.5) / 8, a = 0.25 + i * w + w / 2; out.push([a - 0.74, 2.05, 0.42, 0.74], [a - 0.24, 2.05, 0.48, 0.74], [a + 0.32, 2.05, 0.42, 0.74]) }
  else if (style === 'bullet') for (let a = 2.4; a < L - 2.6; a += 1.04) out.push([a, 1.95, 0.62, 0.6])
  else if (style === 'velaro') for (let a = 2.05; a < L - 3.6; a += 1.9) out.push([a, 2.02, 1.72, 0.9])
  else {
    const d = [0.16, 0.39, 0.62, 0.85].map((t) => t * L)
    for (let i = 0; i < 3; i++) out.push([d[i] + 0.98, 1.95, d[i + 1] - d[i] - 1.96, 0.88])
    for (const a of d) out.push([a - 0.55, 1.98, 0.43, 0.92], [a + 0.12, 1.98, 0.43, 0.92])
  }
  return out
}
const lerp = (a, b, t) => a + (b - a) * t
/** Rounded cross-section with half sizes a and b. */
const pill = (n, a, b, p = 3) => Array.from({ length: n }, (_, i) => {
  const q = (i / n) * TAU, c = Math.cos(q), s = Math.sin(q)
  return [Math.sign(c) * Math.abs(c) ** (2 / p) * a, Math.sign(s) * Math.abs(s) ** (2 / p) * b]
})
/** How far a pad has filled out, near either end of its length. */
const swell = (d, r) => (d >= r ? 1 : Math.sqrt(Math.max(0.0004, 1 - (1 - d / r) ** 2)))
/** Distances along a pad, closer together where the ends curve in. */
const steps = (len, r, n, e = 4) => {
  const out = []
  for (let i = 0; i <= e; i++) out.push(r * (1 - Math.cos((i / e) * (Math.PI / 2))))
  for (let i = 1; i < n; i++) out.push(lerp(r, len - r, i / n))
  for (let i = e; i >= 0; i--) out.push(len - r * (1 - Math.cos((i / e) * (Math.PI / 2))))
  return out
}
// Seats: [half width, cushion half depth, back height, side support, pleats, lean]
const SEATS = {
  modern: [0.222, 0.062, 0.7, 0.045, 0, 0.17],
  fluted: [0.235, 0.085, 0.68, 0.012, 6, 0.2],
  mark3: [0.222, 0.075, 0.69, 0.022, 0, 0.14],
  teak: [0.245, 0.092, 0.72, 0.02, -5, 0.11],
  bullet: [0.215, 0.066, 0.7, 0.03, 0, 0.18],
  metro: [0.222, 0.036, 0.44, 0.022, 0, 0.12],
}
const seatOf = (style) => ({ dome: 'fluted', heritage: 'teak', velaro: 'modern' })[style] ?? style
/** Upholstered parts of one seat, facing -z with its middle over the origin and the floor at y = 0. */
function seatParts(kind, near) {
  return keep(`seat-${kind}-${near}`, () => {
    const [w, thick, tall, side, pleats, lean] = SEATS[kind], n = near ? 36 : 12, m = near ? 14 : 3, e = near ? 4 : 1, r = 0.05
    const sag = (x, z) => -0.012 * Math.exp(-((x / 0.13) ** 2) - ((z - 0.02) / 0.16) ** 2)
    const fold = (x, t) => (!pleats || !near ? 0 : pleats > 0 ? 0.009 * Math.abs(Math.sin(t * Math.PI * pleats)) : 0.007 * Math.abs(Math.cos((x / w) * Math.PI * 0.5 * -pleats)))
    const pan = loft(steps(0.5, r, m, e).map((d) => {
      const k = swell(d, r), z = d - 0.29, t = d / 0.5
      return pill(n, w * (0.94 + 0.06 * k), thick * k).map(([x, h]) => {
        const top = h > 0 ? (h / thick) * k : 0
        return [x, 0.405 + h + 0.018 * t * -1 + top * (side * 0.6 * Math.abs(x / w) ** 3 + sag(x, z) + fold(x, t)) - (d < 0.13 ? ((0.13 - d) / 0.13) ** 2 * 0.03 : 0), z]
      })
    }))
    const back = (y0, y1, grow) => loft(steps(y1 - y0, r * 0.8, y1 - y0 < 0.3 ? Math.ceil(m / 2) : m, e).map((d) => {
      const k = swell(d, r * 0.8), y = y0 + d, t = (y - 0.42) / tall, head = Math.max(0, t - 0.76) / 0.24
      const W = w * (0.97 + 0.05 * Math.sin(Math.min(1, t) * Math.PI) - head * 0.1) + grow, deep = 0.052 - 0.008 * t + grow
      const mid = 0.215 + (y - 0.42) * lean - 0.022 * Math.exp(-(((y - 0.6) / 0.11) ** 2)) + 0.012 * Math.exp(-(((y - 0.86) / 0.12) ** 2))
      return pill(n, W * (0.95 + 0.05 * k), deep * k).map(([x, h]) => {
        const front = h < 0 ? (-h / deep) : 0
        return [x, y, mid + h - front * (side * (0.8 + head * 1.1) * Math.abs(x / W) ** 4 + fold(x, t) - head * 0.004)]
      })
    }))
    const full = 0.42 + tall
    return { pan, back: back(0.42, kind === 'metro' ? full : full - 0.2, 0), head: kind === 'metro' ? null : back(full - 0.215, full, 0.002), cloth: kind === 'metro' || !near ? null : back(full - 0.13, full + 0.004, 0.005) }
  })
}
/** Hard back shell that follows the seat's curve. */
const shellOf = (kind, near) => keep('seat-shell-' + kind + near, () => {
  const [w, , tall, , , lean] = SEATS[kind]
  return loft(steps(tall + 0.02, 0.05, near ? 6 : 2, near ? 4 : 1).map((d) => {
    const k = swell(d, 0.05), y = 0.36 + d, t = d / tall
    return pill(near ? 24 : 12, (w + 0.014 - 0.02 * t) * (0.9 + 0.1 * k), 0.024 * k, 4).map(([x, h]) => [x, y, 0.262 + (y - 0.36) * lean + h - 0.03 * Math.abs(x / w) ** 5])
  }))
})
/** Hanging curtain gathered by a tie. */
const drape = (tall, wide) => keep(`drape-${tall}-${wide}`, () => {
  const pos = [], nor = [], uv = [], idx = [], N = 32, R = 9
  for (const f of [1, -1]) for (let j = 0; j <= R; j++) for (let i = 0; i <= N; i++) {
    const t = j / R, u = i / N, tie = Math.exp(-(((t - 0.68) / 0.16) ** 2)), pull = 1 - tie * 0.62
    pos.push((u - 0.15) * wide * pull, -t * tall, Math.sin(u * 32) * 0.013 * (0.7 + t * 0.5) * (1 - tie * 0.4) + 0.02)
    nor.push(0, 0, 1)
    uv.push(0, 0)
    void f
  }
  for (const f of [0, 1]) for (let j = 0; j < R; j++) for (let i = 0; i < N; i++) {
    const a = f * (R + 1) * (N + 1) + j * (N + 1) + i, b = a + N + 1
    f ? idx.push(a, a + 1, b, a + 1, b + 1, b) : idx.push(a, b, a + 1, a + 1, b, b + 1)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
})
const rand = (i) => { const v = Math.sin(i * 127.1 + 3.7) * 43758.5453; return v - Math.floor(v) }
/** A furnished coach with real openings, built only when someone sits in it. */
export function buildCoach(car, colors) {
  const cab = new Cab('coach-' + car.style), o = LOOK[car.style], L = car.length, y = car.style === 'bullet' ? 1.15 : 1.22, top = car.style === 'bullet' ? 3.24 : 3.38, wins = windows(car.style, L), b = o.b, Z = (a) => a - L / 2
  const bench = o.row === 'bench', wall = o.wood ? 'veneer' : 'paint', bright = o.wood ? '#94794a' : '#aeb3b5', chrome = o.wood ? '#9c8050' : '#c9cdcf', curve = 2.86, end = L - 0.24, brass = o.wood ? 'metal' : 'brushed'
  const kind = seatOf(car.style), put = (name, color, g, m) => cab.kit.of(finish(name)).add(g, m, { color: hex(color) })
  const along = (name, color, sect, x, h, z0, z1) => put(name, color, run([[0, 0, z0], [0, 0, z1]], section(sect.map(([p, q]) => [-p, q]), 0.008, 4), { up: new T.Vector3(0, 1, 0) }), at(x, h, 0))
  const pane = (a, h, w, t) => [[Z(a), h], [Z(a + w), h], [Z(a + w), h + t], [Z(a), h + t]]
  cab.tiny = 0.08
  cab.corner = o.wood ? 0.03 : car.style === 'bullet' ? 0.09 : 0.07

  // --- Side walls ---
  for (const e of [-1, 1]) {
    const M = at(e * b, 0, 0, (-e * Math.PI) / 2), map = (p) => p.map(([z, h]) => [e * z, h]), holes = wins.map((w) => map(pane(...w)))
    cab.sheet(wall, o.wall, [[-end / 2, 1.76], [end / 2, 1.76], [end / 2, top + 0.05], [-end / 2, top + 0.05]], holes, M, 0.09)
    cab.box(o.wood ? 'veneer' : bench ? 'paint' : 'carpet', o.low, 0.05, 1.77 - y, end, e * (b + 0.02), (1.77 + y) / 2, 0)
    // Ledge under the windows, then a warm-air duct along the floor.
    along('plastic', o.wood ? '#6b3f20' : o.ledge ?? o.trim, [[0.02, -0.03], [-0.035, -0.022], [-0.035, 0.008], [0.02, 0.014]].map(([p, q]) => [p * e, q]), e * b, 1.775, -end / 2, end / 2)
    along(o.wood ? 'metal' : 'brushed', o.wood ? '#7d6236' : '#8b9194', [[0.01, 0], [-0.07, 0], [-0.07, 0.085], [-0.045, 0.12], [0.01, 0.125]].map(([p, q]) => [p * e, q]), e * b, y + 0.005, -end / 2 + 1.7, end / 2 - 1.7)
    for (let a = 2; a < L - 2; a += 0.06) put('matte', '#0b0c0d', keep('in-slit', () => new T.PlaneGeometry(1, 1)), at(e * (b - 0.0708), y + 0.045, Z(a), (-e * Math.PI) / 2, 0, 0, 0.014, 0.05, 1))
    for (const [i, w] of wins.entries()) {
      const p = cab.shapely(map(pane(...w))), mid = Z(w[0] + w[2] / 2), hi = w[1] + w[3]
      cab.window(map(pane(...w)), M, { frame: 0.013, color: o.wood || o.metal ? chrome : '#0f1112', seal: o.metal || o.wood ? 'metal' : 'plastic', out: -0.07 })
      // Molded surround.
      const f = o.wood ? 0.03 : 0.036
      put(o.wood ? 'veneer' : 'plastic', o.wood ? '#6b3818' : o.surround ?? o.wall, run(p.map((q) => [...q, 0]), section([[-f, -0.004], [f, -0.004], [f, 0.008], [f * 0.55, 0.018], [-f * 0.55, 0.018], [-f, 0.008]], 0.006, 1), { closed: true, up: new T.Vector3(0, 0, 1) }), M.clone().multiply(at(0, 0, 0.001)))
      // Panel joint and coat hook between windows.
      const next = wins[i + 1], gap = next ? next[0] - w[0] - w[2] : 0
      if (gap > 0.16) {
        const z = Z(w[0] + w[2] + gap / 2)
        if (!o.wood) cab.box('matte', '#15171a', 0.004, curve - 1.8, 0.004, e * (b - 0.0005), (curve + 1.8) / 2, z, 0, 0, 0, 0.0005)
        else for (const q of [-1, 1]) cab.box('veneer', '#7a4520', 0.02, curve - 1.8, 0.05, e * (b - 0.008), (curve + 1.8) / 2, z + q * Math.min(0.12, gap / 2 - 0.06), 0, 0, 0, 0.006)
        if (!bench) {
          put(brass, chrome, turned([[0, 0.006], [0.017, 0.006], [0.02, 0], [0, 0]], 20).rotateZ((e * Math.PI) / 2), at(e * (b - 0.002), 2.62, z))
          cab.pipe(brass, chrome, [[e * (b - 0.004), 2.62, z], [e * (b - 0.045), 2.615, z], [e * (b - 0.055), 2.65, z]], 0.0055, 0.02)
        }
      }
      if (bench) continue
      if (o.curtain) {
        cab.rod('metal', chrome, [e * (b - 0.045), hi + 0.03, mid - w[2] / 2 - 0.03], [e * (b - 0.045), hi + 0.03, mid + w[2] / 2 + 0.03], 0.007, 12)
        for (const q of w[2] > 0.6 ? [-1, 1] : [q0(i)]) put('cloth', o.curtain, drape(+(w[3] + 0.05).toFixed(2), +Math.min(0.3, w[2] * 0.42).toFixed(2)), at(e * (b - 0.03), hi + 0.035, mid + q * (w[2] / 2 + 0.03), (-e * Math.PI) / 2, 0, 0, -q * e, 1, 1))
      } else {
        // Roller blind, some of them drawn part way.
        const drop = Math.abs(mid) > 3 && rand(i * 2 + (e > 0 ? 1 : 0)) > 0.72 ? 0.16 + rand(i) * 0.2 : 0.02
        cab.box('plastic', o.surround ?? o.wall, 0.05, 0.055, w[2] - 0.02, e * (b + 0.022), hi - 0.03, mid, 0, 0, 0, 0.018)
        cab.box('cloth', o.blind ?? '#b9b4a6', 0.002, drop, w[2] - 0.06, e * (b + 0.024), hi - 0.05 - drop / 2, mid, 0, 0, 0, 0.0008)
        cab.box('brushed', '#9da2a4', 0.012, 0.014, w[2] - 0.05, e * (b + 0.024), hi - 0.052 - drop, mid, 0, 0, 0, 0.004)
      }
    }
    if (!bench) rack(e)
  }
  function q0(i) { return i % 3 === 0 ? -1 : 1 }

  // --- Ceiling: one smooth sheet from wall to wall ---
  const half = []
  for (let i = 0; i <= 14; i++) { const q = (i / 14) * (Math.PI / 2); half.push([b + 0.002 - (1 - Math.cos(q)) * 0.62, curve + Math.sin(q) * (top - curve)]) }
  const arch = [...half, ...half.map(([p, q]) => [-p, q]).reverse()]
  put('paint', o.wood ? '#e9e3d0' : '#e4e4de', strip(arch, end, 4), at())
  cab.box('matte', '#4a4d4f', b * 2 + 0.18, 0.03, end, 0, top + 0.06, 0)
  const bay = o.wood ? 1.95 : 1.9
  for (let a = 1.72; a < L - 1.6; a += bay) {
    if (o.wood) put('veneer', '#7a4520', run(arch.map((p) => [...p, 0]), section([[-0.025, -0.02], [0.025, -0.02], [0.025, 0.012], [-0.025, 0.012]].map(([p, q]) => [p, -q]), 0.006, 3), { up: new T.Vector3(0, 0, 1) }), at(0, 0, Z(a), 0, 0, 0))
    else put('matte', '#4c4f50', run(arch.map((p) => [...p, 0]), section([[-0.002, -0.004], [0.002, -0.004], [0.002, 0.0015], [-0.002, 0.0015]].map(([p, q]) => [q, p])), { up: new T.Vector3(0, 0, 1) }), at(0, 0, Z(a)))
  }
  // --- Floor ---
  cab.box(bench ? 'floor' : 'carpet', o.floor, b * 2, 0.04, end, 0, y - 0.02, 0)
  const aisle = o.row === 'three' ? [0.08, 0.6] : [0, 0.5]
  if (!bench) {
    cab.box('carpet', o.runner ?? '#2a2e33', aisle[1], 0.006, end - 3.2, aisle[0], y + 0.003, 0, 0, 0, 0, 0.002)
    for (const q of [-1, 1]) cab.box('brushed', chrome, 0.016, 0.004, end - 3.2, aisle[0] + q * (aisle[1] / 2 + 0.004), y + 0.004, 0, 0, 0, 0, 0.0015)
  } else for (let a = 0.6; a < L; a += 1.2) cab.box('matte', '#3c4144', b * 2, 0.0015, 0.004, 0, y + 0.0006, Z(a), 0, 0, 0, 0.0004)
  for (const e of [-1, 1]) cab.box(bench ? 'floor' : 'tread', bench ? '#3e4448' : '#8d9294', b * 2, 0.004, 1.5, 0, y + 0.002, e * (L / 2 - 0.93), 0, 0, 0, 0.001)

  // --- Lights ---
  cab.lampPanels = []
  const glow = cab.kit.of(lampOn(o.lamp ? '#ffd9a0' : o.wood ? '#ffe2b8' : '#fff1dc', o.lamp ? 1.5 : 1.25))
  if (o.lamp) for (let a = 1.6; a < L - 1; a += 1.95) {
    glow.add(keep('in-globe', () => turned([[0, -0.1], [0.05, -0.094], [0.09, -0.07], [0.112, -0.035], [0.112, 0], [0.1, 0.03], [0.07, 0.05]], 36)), at(0, top - 0.09, Z(a)), {})
    put('metal', chrome, turned([[0, -0.012], [0.075, -0.012], [0.082, -0.03], [0.09, -0.03], [0.1, 0.0], [0.13, 0.018], [0.14, 0.05], [0, 0.05]], 36), at(0, top - 0.05, Z(a)))
    put('metal', chrome, turned([[0, -0.022], [0.007, -0.018], [0.01, -0.01], [0.005, 0], [0.016, 0.004], [0, 0.01]], 18), at(0, top - 0.19, Z(a)))
    cab.lampPanels.push([0, top - 0.2, Z(a), 0.2, 0.2])
  } else for (const x of o.strip ?? [-0.42, 0.42]) {
    for (let a = 1.75; a < L - 2.4; a += bay) {
      glow.box(0.085, 0.012, bay - 0.05, x, top - 0.008, Z(a + bay / 2 - 0.02), { round: 0.005 })
      cab.lampPanels.push([x, top - 0.02, Z(a + bay / 2), 0.09, bay - 0.05])
    }
    for (const q of [-1, 1]) cab.box('brushed', '#c3c7c8', 0.014, 0.018, end - 3.4, x + q * 0.052, top - 0.008, 0, 0, 0, 0, 0.004)
  }
  // Air outlet down the middle, smoke detectors and speakers.
  if (!o.wood) {
    cab.box('paint', '#d6d7d2', 0.3, 0.012, end - 3.4, 0, top - 0.005, 0, 0, 0, 0, 0.004)
    for (let a = 1.9; a < L - 1.9; a += 0.042) for (const x of [-0.07, 0.07]) if (Math.abs(((a - 1.72) % bay) - bay / 2) < bay * 0.42) put('matte', '#141618', keep('in-slit', () => new T.PlaneGeometry(1, 1)), at(x, top - 0.0116, Z(a), 0, Math.PI / 2, 0, 0.1, 0.011, 1))
    for (let a = 1.72; a < L - 1.7; a += bay * 2) {
      put('plastic', '#eceae2', turned([[0, -0.034], [0.03, -0.034], [0.036, -0.028], [0.04, -0.016], [0.052, -0.014], [0.055, 0]], 32), at(0, top - 0.011, Z(a)))
      put('matte', '#1a1c1e', turned([[0, -0.004], [0.05, -0.004], [0.056, 0]], 32), at(0, top - 0.011, Z(a + 0.22)))
    }
  }

  // --- Ends ---
  for (const e of [-1, 1]) {
    const M = at(0, 0, e * (L / 2 - 1.75), e > 0 ? Math.PI : 0), W = 0.38, H = 1.95
    if (!bench) {
      const door = [[-W, y + 0.005], [W, y + 0.005], [W, y + H], [-W, y + H]], face = [[-b, y], [b, y], [b, curve], ...half.slice(1), ...half.slice(1).map(([p, q]) => [-p, q]).reverse(), [-b, curve]]
      const was = cab.corner
      cab.corner = 0.025
      cab.sheet(wall, o.wall, face, [door], M, 0.06)
      cab.corner = was
      put(o.wood ? 'veneer' : 'brushed', o.wood ? '#6b3818' : '#b7bbbc', run([[-W, y, 0], [-W, y + H, 0], [W, y + H, 0], [W, y, 0]], section([[-0.03, -0.065], [0.03, -0.065], [0.03, 0.012], [-0.03, 0.012]], 0.008, 3), { up: new T.Vector3(0, 0, 1) }), M)
      // Door leaf, slid most of the way across.
      const D = M.clone().multiply(at(-e * 0.02, y + 0.98, -0.035)), leaf = oblong(W * 2, 1.93, 0.03), hole = oblong(W * 2 - 0.2, 1.5, 0.05).map(([p, q]) => [p, q + 0.1])
      cab.sheet(o.wood ? 'veneer' : 'brushed', o.wood ? '#7a4520' : '#a9aeb0', leaf, [hole], D, 0.03)
      cab.kit.of(finish('glass')).add(slab(W * 2 - 0.18, 1.52, 0.006, 0.05, 0.001), D.clone().multiply(at(0, 0.1, -0.02)), {})
      cab.pipe(brass, chrome, [[0, 0, 0], [0, 0, 0.05], [0, 0.34, 0.05], [0, 0.34, 0]].map(([p, q, r]) => new T.Vector3(p + W - 0.055, q - 0.2, r).applyMatrix4(D).toArray()), 0.01, 0.03)
      // Dado, luggage stand and signs.
      for (const s of [-1, 1]) {
        put(o.wood ? 'veneer' : 'carpet', o.low, slab(b - W - 0.09, 0.52, 0.012, 0.02, 0.004), M.clone().multiply(at(s * (b + W + 0.03) / 2, y + 0.3, 0)))
      }
      const S = cab.board(0, y + H + 0.11, e * (L / 2 - 1.8) - e * 0.02, e > 0 ? Math.PI : 0)
      if (!o.wood) S.screen(0, 0, 0.62, 0.13, info, { px: 420 })
      const sign = cab.board(e * -(b + W) / 2, y + 1.62, e * (L / 2 - 1.752), e > 0 ? Math.PI : 0)
      sign.plate(0, 0, 0.2, 0.2, o.wood ? '#4a2712' : '#e8e8e2', 0.004, 'plastic', { r: 0.012 })
      sign.art(0, 0, 0.19, 0.19, (x, w, h) => {
        x.fillStyle = o.wood ? '#d8b05a' : '#1b3f73'
        x.textAlign = 'center'
        x.textBaseline = 'middle'
        x.font = `800 ${h * 0.42}px Overpass`
        x.fillText('ABCDE'[(L | 0) % 5], w / 2, h * 0.36)
        x.font = `700 ${h * 0.13}px Overpass`
        x.fillText('COACH', w / 2, h * 0.68)
        x.font = `400 ${h * 0.085}px Overpass`
        x.fillText('Please keep the aisle clear', w / 2, h * 0.86, w * 0.92)
      }, 0.0045)
      // Fire extinguisher in its bracket.
      const F = M.clone().multiply(at(b - 0.13, y + 0.62, 0.085))
      put('paint', '#a3170f', turned([[0, 0], [0.05, 0], [0.056, 0.008], [0.056, 0.3], [0.05, 0.33], [0.03, 0.352], [0.018, 0.36], [0.018, 0.375], [0, 0.375]], 32), F)
      put('metal', '#3b3e40', turned([[0, 0.372], [0.02, 0.372], [0.02, 0.4], [0, 0.4]], 20), F)
      put('plastic', '#0e0f10', slab(0.1, 0.02, 0.016, 0.006, 0.003), F.clone().multiply(at(0.02, 0.418, -0.008, 0, 0, 0.12)))
      put('rubber', '#121314', bent([[0.015, 0.39, 0], [0.07, 0.37, 0.01], [0.074, 0.2, 0.02], [0.066, 0.08, 0.02]], 0.008, 0.04), F)
      put('metal', '#8a8f91', run(ringAt(0.0585, 0.21), section([[-0.012, -0.001], [0.012, -0.001], [0.012, 0.001], [-0.012, 0.001]].map(([p, q]) => [q, p])), { closed: true, up: new T.Vector3(0, 1, 0) }), F)
      // Side doors of the vestibule beyond.
      for (const s of [-1, 1]) {
        const V = at(s * (b - 0.002), 0, e * (L / 2 - 0.93), (-s * Math.PI) / 2)
        put('paint', o.low, slab(0.92, 1.96, 0.02, 0.05, 0.006), V.clone().multiply(at(0, y + 0.99, 0)))
        cab.pipe('metal', '#d7b51e', [[0.56, y + 0.7, 0], [0.56, y + 0.7, 0.06], [0.56, y + 1.5, 0.06], [0.56, y + 1.5, 0]].map((p) => new T.Vector3(...p).applyMatrix4(V).toArray()), 0.016, 0.04)
      }
    }
    // Gangway: flexible bellows around the end door.
    cab.sheet('paint', o.low, [[-b, y], [b, y], [b, top + 0.03], [-b, top + 0.03]], [[[-0.42, y + 0.01], [0.42, y + 0.01], [0.42, y + 1.98], [-0.42, y + 1.98]]], at(0, 0, e * (L / 2 - 0.12), e > 0 ? Math.PI : 0), 0.04)
    for (let i = 0; i < 4; i++) put('rubber', i % 2 ? '#0c0d0e' : '#1d2022', run([[-0.44, y, 0], [-0.44, y + 2, 0], [0.44, y + 2, 0], [0.44, y, 0]], section([[-0.035, -0.02], [0.035, -0.02], [0.02, 0.02], [-0.02, 0.02]], 0.006, 1), { up: new T.Vector3(0, 0, 1) }), at(0, 0, e * (L / 2 - 0.1 + i * 0.03)))
    cab.box('matte', '#0e1011', 1, 2.1, 0.02, 0, y + 1, e * (L / 2 + 0.02))
  }

  /** Luggage rack with lamps underneath and what people have put on it. */
  function rack(e) {
    const z0 = -L / 2 + 2, z1 = L / 2 - 2, h = 2.965, deep = 0.46
    if (o.wood || o.metal) {
      for (const d of [0.05, 0.13, 0.21, 0.29, 0.37]) cab.rod(brass, chrome, [e * (b - d), h - d * 0.06, z0], [e * (b - d), h - d * 0.06, z1], 0.007, 12)
      cab.rod(brass, chrome, [e * (b - deep), h + 0.01, z0], [e * (b - deep), h + 0.01, z1], 0.014, 16)
      for (let a = 2; a < L - 1.9; a += (L - 4) / 11) cab.pipe(brass, chrome, [[e * b, h - 0.12, Z(a)], [e * (b - 0.1), h - 0.035, Z(a)], [e * (b - deep + 0.02), h - 0.035, Z(a)], [e * (b - deep), h + 0.05, Z(a)]], 0.011, 0.06)
    } else {
      along('plastic', o.surround ?? o.wall, [[0.01, -0.06], [-0.12, -0.03], [-deep + 0.03, -0.012], [-deep, 0.002], [-deep, 0.022], [-deep + 0.03, 0.026], [0.01, 0.02]].map(([p, q]) => [p * e, q]), e * b, h, z0, z1)
      for (let a = 2; a < L - 1.99; a += (L - 4) / 11) cab.pipe('brushed', chrome, [[e * (b - deep + 0.02), h + 0.01, Z(a)], [e * (b - deep + 0.012), h + 0.085, Z(a)]], 0.008)
      cab.rod('brushed', chrome, [e * (b - deep + 0.012), h + 0.085, z0], [e * (b - deep + 0.012), h + 0.085, z1], 0.011, 16)
      cab.kit.of(finish('glass')).add(shape.box(), at(e * (b - deep + 0.012), h + 0.05, 0, 0, 0, 0, 0.004, 0.06, z1 - z0), { round: 0 })
    }
    for (let i = 0; i < 11; i++) {
      const s = rand(i * 3.1 + e), z = Z(2.7 + i * ((L - 5.4) / 10) + s * 0.5), c = ['#1c2126', '#26364a', '#5b2a22', '#3a3f43', '#6f6146', '#2f4236', '#14161a'][(s * 7) | 0], x = e * (b - 0.23), t = h + 0.03
      if (s > 0.78) continue
      if (i % 3 === 0) {
        // Hard case lying down.
        const m = at(x, t + 0.12, z, (s - 0.4) * 0.3)
        put('plastic', c, block(0.36, 0.22, 0.54, 0.045, 3), m)
        for (let k = -3; k <= 3; k++) put('plastic', c, block(0.018, 0.226, 0.5, 0.006), m.clone().multiply(at(k * 0.042, 0, 0)))
        put('rubber', '#0e0f10', bent([[-0.182, 0.0, -0.07], [-0.2, 0, -0.06], [-0.2, 0, 0.06], [-0.182, 0, 0.07]], 0.008, 0.02), m)
      } else if (i % 3 === 1) put('cloth', c, keep('in-pack', () => loft(steps(0.46, 0.09, 8).map((d) => { const k = swell(d, 0.09), t2 = d / 0.46; return pill(28, 0.15 * k * (1 - t2 * 0.12), 0.115 * k * (1.05 - t2 * 0.35), 2.7).map(([p, q]) => [p + Math.sin(d * 21) * 0.004, q + 0.11 + Math.sin(d * 17 + p * 9) * 0.006, d - 0.23]) }))), at(x, t, z, (s - 0.4) * 0.6))
      else {
        const m = at(x, t, z, s * 0.4 - 0.2)
        put('soft', c, keep('in-hold', () => loft(steps(0.52, 0.07, 10).map((d) => { const k = swell(d, 0.07); return pill(30, 0.145 * k, 0.12 * k, 2.4).map(([p, q]) => [p, q * (1 - 0.1 * Math.cos(d * 12)) + 0.118, d - 0.26]) }))), m)
        for (const q of [-1, 1]) put('cloth', '#0f1012', bent([[q * 0.05, 0.22, -0.13], [q * 0.05, 0.3, -0.05], [q * 0.05, 0.3, 0.05], [q * 0.05, 0.22, 0.13]], 0.007, 0.05), m)
      }
    }
  }

  // --- Furniture ---
  let spot = [b - 0.42, 0]
  const seats = []
  const from = wins[0][0] + wins[0][2] / 2 + 0.32, to = L - 2.55
  const plan = (x, z, face, look = {}) => seats.push({ x, z, face, ...look })
  const tables = [], arms = [], ends = []
  if (bench) {
    const d = [0.16, 0.39, 0.62, 0.85].map((t) => t * L)
    for (const e of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const a = d[i] + 0.85, w = d[i + 1] - d[i] - 1.7, n = Math.floor(w / 0.47), pitch = w / n
        for (let q = 0; q < n; q++) plan(e * (b - 0.3), Z(a + (q + 0.5) * pitch), e > 0 ? 'left' : 'right', { odd: q % 4 === 2 })
        cab.box('brushed', '#8b9194', 0.4, 0.27, w, e * (b - 0.2), y + 0.145, Z(a + w / 2), 0, 0, 0, 0.02)
        cab.box('plastic', '#33383c', 0.5, 0.05, w + 0.02, e * (b - 0.27), y + 0.345, Z(a + w / 2), 0, 0, 0, 0.02)
        for (const q of [a - 0.05, a + w + 0.05]) {
          cab.pipe('brushed', '#d5d8d9', [[e * (b - 0.03), y + 0.95, Z(q)], [e * (b - 0.52), y + 0.95, Z(q)], [e * (b - 0.52), top - 0.01, Z(q)]], 0.0165, 0.08)
          cab.pipe('brushed', '#d5d8d9', [[e * (b - 0.52), y + 1, Z(q)], [e * (b - 0.52), y + 0.004, Z(q)]], 0.0165)
          cab.kit.of(finish('glass')).add(slab(0.44, 0.84, 0.01, 0.04, 0.002), at(e * (b - 0.27), y + 0.5, Z(q), 0), {})
          for (const h of [y + 0.004, top - 0.02]) put('brushed', '#b9bdbf', turned([[0, 0], [0.034, 0], [0.034, 0.006], [0.022, 0.014], [0, 0.014]], 28), at(e * (b - 0.52), h, Z(q), 0, h > 2 ? Math.PI : 0))
        }
      }
      cab.rod('brushed', '#d5d8d9', [e * 0.62, top - 0.26, -L / 2 + 0.5], [e * 0.62, top - 0.26, L / 2 - 0.5], 0.0165, 20)
      for (let a = 1; a < L - 1; a += 1.86) cab.rod('brushed', '#d5d8d9', [e * 0.62, top - 0.26, Z(a)], [e * 0.62, top, Z(a)], 0.011, 14)
      for (let a = 1.3; a < L - 1; a += 0.62) {
        put('plastic', '#1b1e21', slab(0.026, 0.24, 0.003, 0.006, 0.001), at(e * 0.62, top - 0.38, Z(a), Math.PI / 2))
        put('plastic', '#e2dfd2', keep('in-grip', () => run(oblong(0.13, 0.115, 0.04, 7).map((p) => [...p, 0]), section([[-0.008, -0.011], [0.008, -0.011], [0.008, 0.011], [-0.008, 0.011]], 0.006, 4), { closed: true, up: new T.Vector3(0, 0, 1) })), at(e * 0.62, top - 0.55, Z(a), Math.PI / 2))
      }
      // Sliding doors with rubber edges and a lit strip over each.
      for (const a of d) for (const q of [-1, 1]) {
        const q0 = q < 0 ? a - 0.55 : a + 0.12, F = at(e * (b - 0.027), 0, 0, (-e * Math.PI) / 2), side = (p) => p.map(([z, h]) => [e * z, h]), glass = pane(q0, 1.98, 0.43, 0.92)
        cab.sheet('brushed', '#a4a9ab', side(pane(a + q * 0.325 - 0.31, y + 0.005, 0.62, 1.95)), [side(glass)], F, 0.02)
        cab.sheet('paint', '#8f9698', side(pane(a + q * 0.325 - 0.31, y + 0.02, 0.62, 0.2)), [], F.clone().multiply(at(0, 0, 0.002)), 0.002)
        cab.box('rubber', '#0c0d0e', 0.034, 1.95, 0.018, e * (b - 0.012), y + 0.98, Z(a + q * 0.009), 0, 0, 0, 0.004)
        cab.box('paint', '#d9b52a', 0.002, 1.7, 0.02, e * (b - 0.028), y + 1, Z(a + q * 0.035), 0, 0, 0, 0.0006)
      }
      for (const a of d) cab.box('plastic', '#dfe2e1', 0.1, 0.22, 1.5, e * (b - 0.05), y + 2.02, Z(a), 0, 0, 0, 0.03)
    }
    for (const a of d) cab.rod('brushed', '#d5d8d9', [0, y, Z(a)], [0, top, Z(a)], 0.0185, 24)
    const B = cab.board(b - 0.06, 2.98, 0, -Math.PI / 2, 0.35)
    B.screen(0, 0, 0.95, 0.17, info, { px: 380 })
    for (const e of [-1, 1]) for (let i = 0; i < 6; i++) poster(cab.board(e * (b - 0.02 - 0.05), 3.0, Z(3 + i * ((L - 6) / 5)), (-e * Math.PI) / 2, 0.42), i + (e > 0 ? 6 : 0))
    spot = [b - 0.3, Z(d[1] + 1.6)]
    cab.view = -0.7
  } else if (o.row === 'bay') {
    const unit = car.style === 'teak' ? (L - 1.2) / 9 : o.wood ? (L - 0.5) / 8 : 2.34, first = (car.style === 'teak' ? 0.6 : o.wood ? 0.25 : 0.01) + unit
    for (let a = first; a + unit < L - 1.6; a += unit) for (const e of [-1, 1]) {
      const m = Z(a + unit / 2), xs = [e * (b - 0.27), e * (b - 0.77)]
      for (const x of xs.slice(0, b > 1.25 ? 2 : 1)) plan(x, m - 0.68, -1), plan(x, m + 0.68, 1)
      const out = e * (b - (b > 1.25 ? 1.03 : 0.54))
      if (o.wood) ends.push([out, m - 0.68, -1], [out, m + 0.68, 1])
      else arms.push([out, m - 0.68, -1], [out, m + 0.68, 1])
      if (b > 1.25) arms.push([e * (b - 0.52), m - 0.68, -1], [e * (b - 0.52), m + 0.68, 1])
      tables.push([e, m])
    }
    spot = [b - 0.36, Z(first + (o.wood ? 4 : 3) * unit + unit / 2) + 0.5]
  } else {
    for (let a = from; a < to; a += o.pitch) {
      const z = Z(a), left = o.row === 'three' ? [-(b - 0.26), -(b - 0.75), -(b - 1.24)] : [-(b - 0.27), -(b - 0.78)]
      for (const x of [...left, b - 0.27, b - 0.78]) plan(x, z, 1, { tray: true })
      for (const x of [b - 1.04, b - 0.525, left.at(-1) + 0.26, ...left.slice(0, -1).map((v) => v + 0.25)]) arms.push([x, z, 1])
    }
    const w = wins.reduce((m, q) => (Math.abs(Z(q[0]) + q[2] / 2) < Math.abs(Z(m[0]) + m[2] / 2) ? q : m)), z = Z(w[0]) + w[2] / 2
    spot = [b - 0.3, Z(from) + Math.round((z + 0.15 - Z(from)) / o.pitch) * o.pitch]
  }
  const heads = o.wood || o.metal ? 'cloth' : 'soft', turnOf = { 1: 0, '-1': Math.PI, left: Math.PI / 2, right: -Math.PI / 2 }
  for (const [i, s] of seats.entries()) {
    const near = Math.hypot(s.x - spot[0], s.z - spot[1]) < 2.7, M = at(s.x, y, s.z, turnOf[s.face]), p = seatParts(kind, near), on = (name, color, g, m = at()) => put(name, color, g, M.clone().multiply(m))
    const fabric = s.odd ? '#5c4a22' : o.seat
    on('moquette', fabric, p.pan)
    on('moquette', fabric, p.back)
    if (p.head) near ? on(o.wood || o.metal ? 'moquette' : 'soft', o.wood || o.metal ? o.seat : o.crown ?? o.seat, p.head) : on(heads, o.head, p.head)
    if (p.cloth) on(heads, o.head, p.cloth)
    if (bench) continue
    on(o.wood ? 'veneer' : 'plastic', o.wood ? '#5f3216' : o.shell ?? '#3a3f44', shellOf(kind, near))
    on('plastic', '#141619', block(0.42, 0.05, 0.44, 0.014), at(0, 0.33, -0.03))
    if (o.wood) {
      on('veneer', '#5f3216', block(0.48, 0.1, 0.035, 0.01), at(0, 0.29, -0.25))
      for (const e of [-1, 1]) on('veneer', '#5f3216', block(0.045, 0.3, 0.045, 0.008), at(e * 0.2, 0.15, -0.24))
    } else {
      // Beam on a cast foot.
      on('brushed', '#7d8386', block(0.05, 0.27, 0.26, 0.014), at(0.12, 0.16, 0))
      on('brushed', '#7d8386', block(0.075, 0.025, 0.36, 0.01), at(0.12, 0.014, 0))
    }
    if (near) {
      // Piped seam under the headrest and along the cushion.
      const [w, , tall, , , lean] = SEATS[kind], h = 0.42 + tall - 0.208, z = 0.215 + (h - 0.42) * lean
      on('plastic', '#0f1113', bent([[-w * 0.98, h, z - 0.035], [-w * 0.6, h, z - 0.052], [w * 0.6, h, z - 0.052], [w * 0.98, h, z - 0.035]], 0.0028, 0.05, 8))
    }
    if (s.tray) {
      const lean = SEATS[kind][5], T0 = at(0, 0, 0.262 + 0.03, 0, 0, 0).multiply(at(0, 0, 0)), B = T0.multiply(at(0, 0, 0, 0, lean))
      on('plastic', o.tray ?? '#3b4247', slab(0.36, 0.23, 0.018, 0.018, 0.005, near ? 5 : 2), B.clone().multiply(at(0, 0.79, -0.052)))
      if (near) on('metal', '#8d9294', slab(0.05, 0.014, 0.012, 0.005, 0.003), B.clone().multiply(at(0, 0.915, -0.045)))
      on('cloth', '#15181b', slab(0.34, 0.2, 0.014, 0.014, 0.006, 1), B.clone().multiply(at(0, 0.5, -0.045)))
      on('plastic', ['#7d2a1e', '#c9c5b8', '#234f66', '#57683a'][(i * 5) % 4], block(0.19, 0.25, 0.006, 0.001), B.clone().multiply(at(((i * 7) % 5) * 0.012 - 0.03, 0.545, -0.047, 0, 0, 0.03)))
      if (near) on('brushed', '#aab0b2', slab(0.05, 0.02, 0.002, 0.004, 0.0006), B.clone().multiply(at(0, 0.98, -0.045)))
    }
  }
  for (const [x, z, face] of arms) {
    const M = at(x, y, z, face > 0 ? 0 : Math.PI), near = Math.abs(z - spot[1]) < 2.7
    put('soft', o.wood ? '#3a2114' : '#15181b', block(0.052, 0.046, 0.36, 0.02, near ? 4 : 1), M.clone().multiply(at(0, 0.64, -0.02)))
    put('brushed', '#7d8386', block(0.03, 0.05, 0.05, 0.012), M.clone().multiply(at(0, 0.615, 0.15)))
    put('plastic', '#1c2024', block(0.04, 0.32, 0.09, 0.015), M.clone().multiply(at(0, 0.46, 0.2)))
    // Grab loop on the corner of the seat.
    if (!o.wood && Math.abs(x) < 0.62) put('brushed', '#c9cdcf', bent([[0, 0.98, 0.33], [0, 1.03, 0.27], [0, 1.14, 0.29], [0, 1.15, 0.4], [0, 1.02, 0.41]], 0.009, 0.03, near ? 12 : 6), M)
  }
  // Shaped wooden end panels.
  for (const [x, z, face] of ends) put('veneer', '#6b3818', keep('in-end', () => prism([[-0.27, 0], [-0.27, 0.55], [-0.24, 0.66], [0.05, 0.69], [0.14, 0.8], [0.18, 1.16], [0.24, 1.24], [0.36, 1.25], [0.42, 1.2], [0.42, 0]], 0.036, 0.03, 5)), at(x, y, z, face > 0 ? 0 : Math.PI))
  for (const [i, [e, z]] of tables.entries()) {
    const wide = b > 1.25 ? 0.86 : 0.52, X = (d) => e * (b - d), h = y + 0.72, near = Math.abs(z - spot[1]) < 3
    put(o.wood ? 'veneer' : 'plastic', o.table, block(wide, 0.026, 0.62, 0.012, 3), at(X(wide / 2), h, z))
    put(brass, chrome, run(oblong(wide + 0.004, 0.624, 0.02).map(([p, q]) => [p, 0, q]), section([[-0.004, -0.009], [0.003, -0.009], [0.003, 0.009], [-0.004, 0.009]], 0.002, 2), { closed: true, up: new T.Vector3(0, 1, 0) }), at(X(wide / 2), h, z))
    cab.pipe(brass, chrome, [[X(wide - 0.18), y, z], [X(wide - 0.18), h - 0.02, z]], 0.021)
    put(brass, chrome, turned([[0, 0], [0.07, 0], [0.072, 0.008], [0.04, 0.02], [0.022, 0.03]], 32), at(X(wide - 0.18), y, z))
    const t = h + 0.013
    if (o.lamp) {
      put('metal', '#947745', turned([[0, 0], [0.062, 0], [0.064, 0.008], [0.05, 0.016], [0.018, 0.026], [0.01, 0.05], [0.014, 0.075], [0.009, 0.1], [0.007, 0.19], [0, 0.19]], 32), at(X(0.2), t, z))
      cab.kit.of(lampOn('#ffc074', 1.1)).add(keep('in-shade', () => turned([[0.088, 0], [0.084, 0.03], [0.066, 0.09], [0.046, 0.125], [0.044, 0.125], [0.064, 0.088], [0.082, 0.03], [0.086, 0]], 36)), at(X(0.2), t + 0.175, z), {})
    }
    if (o.wood) {
      if (near) for (const s of [-1, 1]) {
        const C = at(X(0.42), t, z + s * 0.18, s)
        put('plastic', '#ece8dc', turned([[0, 0.004], [0.03, 0], [0.034, 0.004], [0.068, 0.014], [0.069, 0.017], [0.034, 0.008], [0, 0.008]], 36), C)
        put('plastic', '#ece8dc', turned([[0, 0.009], [0.02, 0.009], [0.024, 0.016], [0.036, 0.045], [0.039, 0.062], [0.037, 0.062], [0.033, 0.045], [0.021, 0.018], [0, 0.015]], 32), C)
        put('plastic', '#2a1408', turned([[0, 0.052], [0.035, 0.052]], 28), C)
        put('plastic', '#ece8dc', bent([[0.036, 0.052, 0], [0.056, 0.05, 0], [0.054, 0.028, 0], [0.03, 0.026, 0]], 0.0035, 0.012, 8), C)
      }
      put('plastic', '#efe9d8', block(0.13, 0.002, 0.2, 0.0008), at(X(0.62), t + 0.002, z + 0.05, 0.4))
    } else if (near) {
      const C = at(X(0.3), t, z + 0.13)
      put('paint', '#e6e2d6', turned([[0, 0], [0.028, 0], [0.029, 0.003], [0.039, 0.1], [0, 0.1]], 32), C)
      put('plastic', '#17191b', turned([[0.041, 0.097], [0.0425, 0.1], [0.0415, 0.106], [0.036, 0.11], [0.034, 0.106], [0, 0.105]], 32), C)
      put('cloth', '#6e5a40', turned([[0.0325, 0.03], [0.0335, 0.03], [0.038, 0.075], [0.037, 0.076]], 32), C)
      put('plastic', '#c9c5b8', block(0.21, 0.007, 0.28, 0.003), at(X(0.45), t + 0.004, z - 0.1, 0.35))
      put('plastic', '#0d0f11', block(0.074, 0.008, 0.15, 0.0035, 2), at(X(0.2), t + 0.005, z - 0.13, -0.2))
    }
  }
  // Seat numbers under the rack.
  if (!bench) {
    const rows = [...new Set(seats.map((s) => +s.z.toFixed(2)))].sort((p, q) => p - q)
    for (const e of [-1, 1]) rows.forEach((z, i) => {
      const B = cab.board(e * (b - 0.012), 2.8, z, (-e * Math.PI) / 2)
      B.plate(0, 0, 0.13, 0.045, o.wood ? '#4a2712' : '#2a2f33', 0.004, 'plastic', { r: 0.006 })
      B.label(`${i + 1}${e > 0 ? 'A  B' : 'C  D'}`, 0, 0, 0.018, o.wood ? '#e2be6c' : '#eceae0', { z: 0.0045 })
    })
  }
  cab.eye = [spot[0], y + 1.25, spot[1] + 0.06]
  cab.half = b
  cab.sill = 1
  cab.view ??= 0.5
  cab.bounds = { x: 0.42, z0: -L / 2 + 0.6, z1: L / 2 - 0.6, floor: y, aisle: true }
  cab.space = [[-b, y, -L / 2 + (bench ? 0.14 : 0.14)], [b, top, L / 2 - 0.14]]
  cab.dome = [0, top - 0.2, spot[1]]
  cab.style = 'coach'
  void colors
  cab.seal()
  // Small fittings throw no shadow worth drawing again for every map.
  const solid = new Set(['paint', 'veneer', 'carpet', 'moquette', 'matte', 'brushed'].map(finish))
  cab.group.traverse((m) => m.isMesh && !solid.has(m.material) && (m.castShadow = false))
  return cab
}
const ringAt = (r, h, n = 32) => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * TAU) * r, h, Math.sin((i / n) * TAU) * r])
/** Card above the windows. */
function poster(B, i) {
  const c = [['#0f3d5c', '#f2c14e', 'Mind the gap'], ['#7a1f1f', '#f5e6c8', 'City museum\nopen late'], ['#1f4d36', '#e8efe0', 'Stand right\nwalk left'], ['#e9e4d4', '#1c2b4a', 'Tap in\nTap out'], ['#2b2b33', '#ff8b3d', 'Night line\nevery 10 min'], ['#d9b52a', '#17191b', 'Offer your seat']][i % 6]
  B.plate(0, 0, 0.72, 0.24, '#8b9194', 0.006, 'brushed', { r: 0.008 })
  B.art(0, 0, 0.7, 0.22, (x, w, h) => {
    x.fillStyle = c[0]
    x.fillRect(0, 0, w, h)
    x.fillStyle = c[1]
    x.globalAlpha = 0.16
    for (let k = 0; k < 5; k++) x.beginPath(), x.arc(w * (0.72 + k * 0.05), h * (0.4 + k * 0.1), h * (0.6 - k * 0.09), 0, 7), x.fill()
    x.globalAlpha = 1
    x.font = `800 ${h * 0.27}px Overpass`
    x.textBaseline = 'middle'
    const lines = c[2].split('\n')
    lines.forEach((t, k) => x.fillText(t, h * 0.25, h * (0.5 + (k - (lines.length - 1) / 2) * 0.32)))
  }, 0.0065, 900)
}
/** Passenger information display. */
function info(x, w, h, st) {
  const t = st.t
  x.fillStyle = '#0b1014'
  x.fillRect(0, 0, w, h)
  x.textBaseline = 'middle'
  x.fillStyle = '#f4f1e4'
  x.font = `800 ${h * 0.36}px Overpass`
  const at = st.service.phase !== 'run'
  x.fillText((at ? 'This is ' : 'Next: ') + (t.stop ?? st.service.route.def.name), h * 0.22, h * 0.32, w * 0.68)
  x.fillStyle = '#ffc24a'
  x.font = `700 ${h * 0.28}px Overpass`
  x.fillText(at || t.gap == null ? 'Welcome aboard ' + st.service.train.name : far(Math.max(0, t.gap), t.unit) + '   ' + Math.round(t.speed) + ' ' + t.unit, h * 0.22, h * 0.73, w * 0.7)
  x.fillStyle = '#9fb4c4'
  x.textAlign = 'right'
  x.font = `400 ${h * 0.3}px B612`
  x.fillText(clock(t.clock).slice(0, 5), w - h * 0.2, h * 0.5)
}
export { line }
