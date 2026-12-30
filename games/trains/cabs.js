import * as T from 'three'
import { Cab, finish, lit } from './cabkit.js'
import { Kit, at, cushion, hex, keep, shape } from './mesher.js'
import { bent, coil, drum, oblong, prism, run, section, slab, turned } from './forms.js'
import { aspects, doorView, etcs, line, operating, readout, systems } from './displays.js'
import { enamel } from './metal.js'
import { loft } from './bodies.js'
import { air } from './air.js'
import { clamp, clock } from './util.js'

const UP = new T.Vector3(0, 0, 1)
const bind = (key) => ({ read: (st) => st.c[key], write: (st, v) => (st.c[key] = v) })
const act = (name, value) => ({ press: (st, down) => st.act(name, down, value) })
const percent = (v) => Math.round(v * 100) + '%'
const GRAY = '#b9bfc2', PALE = '#d3d6d6', CHAR = '#22262a', INK = '#e8e8e2'

/** Louvered air outlet on a board. */
function vent(board, x, y, w, h, color = '#1b1e20', n = Math.max(3, Math.round(h / 0.016))) {
  const kit = board.cab.kit.of(finish('plastic')), o = { color: hex(color) }, f = 0.009
  kit.add(run(oblong(w, h, 0.008).map((p) => [...p, 0]), section([[-f, 0], [-f, 0.004], [-f * 0.4, 0.009], [f * 0.5, 0.009], [f, 0.002], [f, 0]], 0.0015, 2), { closed: true, up: UP }), board.on(x, y), o)
  board.cab.kit.of(finish('matte')).add(slab(w - 0.004, h - 0.004, 0.001, 0.006, 0.0004), board.on(x, y, -0.0002), { color: [0.004, 0.004, 0.004] })
  for (let i = 0; i < n; i++) kit.add(shape.box(), board.on(x, y - h / 2 + ((i + 0.5) * h) / n, 0.004).multiply(at(0, 0, 0, 0, 0.6, 0, w - 0.012, 0.0022, 0.011)), o)
}
/** Mug of coffee, bottle, clipboard and other things people leave in a cab. */
const leave = {
  mug(cab, x, y, z, color = '#e4e1d8', turn = 0.7) {
    cab.add('plastic', color, keep('in-mug', () => turned([[0, 0.006], [0.036, 0.006], [0.036, 0], [0.039, 0.002], [0.0405, 0.012], [0.0405, 0.09], [0.0395, 0.0935], [0.0375, 0.0925], [0.037, 0.012], [0, 0.01]], 36)), at(x, y, z))
    cab.add('plastic', color, bent([[0.038, 0.076, 0], [0.066, 0.078, 0], [0.066, 0.02, 0], [0.036, 0.024, 0]], 0.0052, 0.018, 12), at(x, y, z, turn))
    cab.add('plastic', '#1d0e06', keep('in-coffee', () => new T.CircleGeometry(0.0372, 28).rotateX(-Math.PI / 2)), at(x, y + 0.078, z))
  },
  flask(cab, x, y, z, color = '#2f4a3a') {
    cab.add('paint', color, keep('in-flask', () => turned([[0, 0], [0.036, 0], [0.038, 0.004], [0.038, 0.2], [0.034, 0.212], [0.03, 0.216]], 32)), at(x, y, z))
    cab.add('metal', '#c9cdd0', keep('in-cup', () => turned([[0.03, 0.214], [0.034, 0.218], [0.0335, 0.268], [0.029, 0.274], [0, 0.274]], 32)), at(x, y, z))
  },
  board(cab, matrix, w = 0.23, h = 0.31, color = '#4a3524') {
    cab.kit.of(finish('matte')).add(slab(w, h, 0.004, 0.012, 0.001), matrix, { color: hex(color) })
    for (let i = 0; i < 3; i++) cab.kit.of(finish('plastic')).add(slab(w - 0.022, h - 0.04, 0.0006, 0.001, 0.0002), matrix.clone().multiply(at(i * 0.0012, -0.012, 0.004 + i * 0.0006, 0, 0, (i - 1) * 0.012)), { color: hex(['#efece2', '#f4efd9', '#f3f1ea'][i]) })
    cab.kit.of(finish('metal')).add(slab(0.11, 0.028, 0.009, 0.006, 0.003), matrix.clone().multiply(at(0, h / 2 - 0.018, 0.003)), { color: hex('#b9bdbf') })
    cab.atlas.add(matrix.clone().multiply(at(0.0024, -0.012, 0.0062)), w - 0.026, h - 0.046, (c, a, b) => {
      c.fillStyle = '#26282b'
      c.font = `800 ${b * 0.045}px Overpass`
      c.fillText('TRACK WARRANT', a * 0.06, b * 0.07)
      c.fillRect(a * 0.06, b * 0.09, a * 0.88, 2)
      for (let i = 0; i < 17; i++) c.globalAlpha = 0.55, c.fillRect(a * 0.06, b * (0.14 + i * 0.049), a * (0.5 + ((i * 37) % 40) / 100), Math.max(1, b * 0.008))
    }, 1500)
  },
  /** Radio handset on its hook with a coiled cord. */
  handset(cab, matrix, drop = 0.34) {
    const P = (x, y, z) => new T.Vector3(x, y, z).applyMatrix4(matrix).toArray()
    cab.kit.of(finish('plastic')).add(slab(0.062, 0.2, 0.024, 0.018, 0.006), matrix, { color: hex('#1a1c1e') })
    cab.kit.of(finish('plastic')).add(prism([[0.024, -0.105], [0.062, -0.105], [0.066, -0.06], [0.05, -0.045], [0.05, 0.045], [0.066, 0.06], [0.062, 0.105], [0.024, 0.105], [0.026, 0.05], [0.026, -0.05]], 0.05, 0.01), matrix, { color: hex('#0d0e0f') })
    for (const e of [-1, 1]) cab.kit.of(finish('matte')).add(keep('in-ear', () => turned([[0, 0.002], [0.017, 0.002], [0.019, 0]], 24).rotateX(Math.PI / 2)), matrix.clone().multiply(at(0, e * 0.083, 0.0655)), { color: [0.006, 0.006, 0.006] })
    cab.add('plastic', '#0d0e0f', coil(P(0, -0.108, 0.04), P(0.05, -0.12 - drop, 0.012), 24, 0.0085, 0.0024), at())
  },
}
/**
 * Walls, glass and trim for a closed cab. Everything is in vehicle meters.
 * The front pane runs from (y0, z0) at its foot to (y1, z1) at its head.
 */
function room(cab, s) {
  const { hw, floor, roof, z0, y0, z1, y1, zb, wall = GRAY, low = wall, side, front, lining = 'paint' } = s
  const tilt = Math.atan2(z1 - z0, y1 - y0), slope = Math.hypot(z1 - z0, y1 - y0), F = at(0, y0, z0, 0, tilt)
  if (s.corner) cab.corner = s.corner
  cab.sheet(lining, wall, [[-hw, 0], [hw, 0], [hw, slope], [-hw, slope]], front, F, 0.07)
  front.forEach((p, i) => cab.window(p, F, { wiper: s.wipers?.[i], frame: s.seal ?? 0.022, out: -0.03 }))
  cab.box(lining, low, hw * 2 + 0.05, y0 - floor, 0.05, 0, (y0 + floor) / 2, z0 - 0.02)
  if (roof - y1 > 0.02) cab.box(lining, wall, hw * 2 + 0.05, roof - y1 + 0.02, 0.05, 0, (roof + y1) / 2, z1 - 0.02)
  const outline = [[zb, floor], [z0, floor], [z0, y0], [z1, y1], [z1, roof], [zb, roof]]
  const seam = (x, y, z, h, d) => cab.box('matte', '#23272a', 0.0024, h, d, x, y, z)
  for (const e of [-1, 1]) {
    // Local x runs along +z on the right wall and -z on the left.
    const M = at(e * hw, 0, 0, (-e * Math.PI) / 2), map = (p) => p.map(([z, y]) => [e * z, y])
    cab.sheet(lining, wall, map(outline), side.map(map), M, 0.05)
    for (const p of side) cab.window(map(p), M, { frame: s.seal ?? 0.02, out: -0.03 })
    // Molded cover over the pillar where windshield meets wall.
    const w = s.pillar ?? 0.06, u = new T.Vector3(0, y1 - y0, z1 - z0).normalize(), cover = section([[-w * 1.2, -w * 0.5], [w * 1.2, -w * 0.5], [w * 1.2, 0], [w * 0.5, w * 0.75], [-w * 0.5, w * 0.75], [-w * 1.2, 0]], w * 0.32, 5)
    const g = run([[0, -0.02, 0], [0, Math.hypot(y1 - y0, z1 - z0) + 0.02, 0]], cover, { up: new T.Vector3(0, 0, 1) })
    cab.add(lining, s.post ?? wall, g, new T.Matrix4().makeRotationFromQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), u)).premultiply(at(e * (hw - 0.012), y0, z0)).multiply(at(0, 0, 0, -e * 0.78)))
    cab.box('rubber', '#1f2224', 0.022, 0.11, zb - z0 - 0.04, e * (hw - 0.009), floor + 0.055, (zb + z0) / 2)
    // Outside door, kick plate and fittings in the wall behind the side window.
    const from = Math.max(...side.flat().map((p) => p[0])) + 0.12, gap = zb - from
    const D = cab.board(e * (hw - 0.001), floor, 0, (-e * Math.PI) / 2)
    if (gap > 0.5) {
      const w = Math.min(0.72, gap - 0.14), z = zb - 0.1 - w / 2, q = e * z
      // Pressed door leaf in a rubber seal.
      cab.kit.of(finish('rubber')).add(run(oblong(w + 0.02, 1.95, 0.05).map((p) => [...p, 0]), section([[-0.011, 0], [-0.009, 0.012], [0.009, 0.012], [0.011, 0]], 0.004), { closed: true, up: UP }), D.on(q, 0.985), { color: hex('#121415') })
      cab.kit.of(finish(lining)).add(slab(w, 1.93, 0.008, 0.042, 0.005), D.on(q, 0.985), { color: hex(s.leaf ?? wall) })
      for (const [y, h] of [[1.33, 0.74], [0.6, 0.42]]) cab.kit.of(finish(lining)).add(run(oblong(w - 0.15, h, 0.04).map((p) => [...p, 0]), section([[-0.007, 0], [-0.004, 0.005], [0.004, 0.005], [0.007, 0]], 0.002), { closed: true, up: UP }), D.on(q, y, 0.0078), { color: hex(s.leaf ?? wall) })
      D.plate(q, 0.2, w - 0.06, 0.28, '#9ba1a4', 0.0102, 'brushed', { r: 0.012 }).screws(q, 0.2, w - 0.1, 0.24, 0.0101)
      D.plate(q - e * (w / 2 - 0.1), 0.99, 0.075, 0.19, '#aeb3b6', 0.013, 'brushed', { r: 0.02 })
      cab.kit.of(finish('metal')).add(bent([[0, 0, 0.01], [0, 0, 0.052], [e * 0.13, 0, 0.052], [e * 0.145, 0, 0.034]], 0.0085, 0.02, 16), D.on(q - e * (w / 2 - 0.1), 1.0), { color: hex('#d4d8da') })
      D.art(q, 1.76, w * 0.62, 0.066, (c, a, b) => {
        c.fillStyle = '#e8b820'
        c.beginPath()
        c.roundRect(0, 0, a, b, b * 0.14)
        c.fill()
        c.fillStyle = '#17191b'
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.font = `800 ${b * 0.36}px Overpass`
        c.fillText('KEEP DOOR CLOSED', a / 2, b * 0.34, a * 0.9)
        c.font = `600 ${b * 0.24}px Overpass`
        c.fillText('WHILE TRAIN IS MOVING', a / 2, b * 0.7, a * 0.9)
      }, 0.0088, 1500)
      for (const y of [0.35, 1.68]) cab.tube('metal', '#9ba1a4', 0.0115, 0.12, e * (hw - 0.012), floor + y, z + w / 2 + 0.018)
      seam(e * hw, floor + 0.98, z - w / 2 - 0.06, 1.95, 0.003)
    }
    // Rail and coat hook by the rear door.
    cab.pipe('metal', '#c4c8ca', [[e * (hw - 0.0), floor + 1.05, zb - 0.055], [e * (hw - 0.075), floor + 1.05, zb - 0.055], [e * (hw - 0.075), floor + 1.62, zb - 0.055], [e * (hw - 0.0), floor + 1.62, zb - 0.055]], 0.0125, 0.045)
    for (const y of [1.05, 1.62]) cab.add('metal', '#aeb3b6', keep('in-rose', () => turned([[0.03, 0], [0.03, 0.003], [0.026, 0.006], [0.013, 0.007]], 28)), at(e * (hw - 0.0005), floor + y, zb - 0.055, 0, 0, (e * Math.PI) / 2))
  }
  cab.box(s.deck ?? 'floor', s.carpet ?? '#3a3e41', hw * 2, 0.04, zb - z0, 0, floor - 0.02, (zb + z0) / 2)
  // Headliner panels with shadow gaps, air outlets and a recessed lamp.
  const deep = zb - z1 + 0.06, zc = (zb + z1) / 2
  cab.box('matte', '#15181a', hw * 2, 0.05, deep + 0.04, 0, roof + 0.034, zc)
  const lining2 = s.ceiling ?? PALE, cw = (hw * 2 - 0.02) / 3
  for (let i = -1; i <= 1; i++) if (i || deep < 0.9) cab.box(lining, lining2, cw - 0.012, 0.022, deep - 0.02, i * cw, roof, zc, 0, 0, 0, 0.006)
  if (deep >= 0.9) for (const q of [-1, 1]) cab.box(lining, lining2, cw - 0.012, 0.022, deep / 2 - 0.115, 0, roof, zc + q * (deep / 4 + 0.0525), 0, 0, 0, 0.006)
  const up = cab.board(0, roof - 0.011, zc, 0, Math.PI / 2)
  for (const q of [-1, 1]) {
    vent(up, q * cw, 0, 0.3, 0.14, '#2a2e31')
    up.screws(q * cw, 0, cw - 0.06, deep - 0.08, 0)
  }
  // Thick cap above the ceiling so sunlight cannot creep in along the wall tops.
  cab.box('matte', '#2b2f33', hw * 2 + 0.14, 0.14, zb - z1 + 0.42, 0, roof + 0.125, zc + 0.13)
  // Rear bulkhead with a door to the train.
  const dw = 0.34, dx = s.doorX ?? 0, B = cab.board(dx, floor, zb + 0.004, Math.PI), hole = [[-dx - dw, floor + 0.02], [-dx + dw, floor + 0.02], [-dx + dw, floor + 1.9], [-dx - dw, floor + 1.9]]
  cab.sheet(lining, wall, [[-hw, floor], [hw, floor], [hw, roof], [-hw, roof]], [hole], at(0, 0, zb, Math.PI), 0.05)
  cab.add('rubber', '#121415', run(oblong(dw * 2, 1.88, cab.corner).map((p) => [...p, 0]), section([[-0.014, -0.03], [-0.014, 0.008], [0.014, 0.008], [0.014, -0.03]], 0.004), { closed: true, up: UP }), at(dx, floor + 0.96, zb, Math.PI))
  B.plate(0, 0.96, dw * 2 - 0.02, 1.86, s.door ?? '#9aa1a5', 0.012, 'paint', { r: 0.045 })
  cab.kit.of(finish('rubber')).add(run(oblong(0.34, 0.62, 0.05).map((p) => [...p, 0]), section([[-0.014, 0], [-0.01, 0.009], [0.01, 0.009], [0.014, 0]], 0.004), { closed: true, up: UP }), B.on(0, 1.42, 0.0115), { color: hex('#101213') })
  cab.kit.of(finish('plastic')).add(slab(0.33, 0.61, 0.0014, 0.046, 0.0004), B.on(0, 1.42, 0.0115), { color: [0.006, 0.007, 0.008] })
  cab.kit.of(finish('glass')).add(slab(0.33, 0.61, 0.001, 0.046, 0.0004), B.on(0, 1.42, 0.0135))
  B.plate(0, 0.16, dw * 2 - 0.08, 0.22, '#9ba1a4', 0.0136, 'brushed', { r: 0.012 }).screws(0, 0.16, dw * 2 - 0.12, 0.18, 0.0135)
  B.plate(-0.25, 0.98, 0.055, 0.16, '#aeb3b6', 0.016, 'brushed', { r: 0.02 })
  cab.kit.of(finish('metal')).add(bent([[0, 0, 0.014], [0, 0, 0.055], [0.12, 0, 0.055], [0.13, 0, 0.04]], 0.008, 0.018, 16), B.on(-0.25, 0.99), { color: hex('#d4d8da') })
  cab.eye = [s.px, floor + (s.eye ?? 1.24), s.cz]
  cab.sill = s.px > 0 ? 1 : -1
  cab.bounds = { x: hw - 0.22, z0: z0 + 0.35, z1: zb - 0.2, floor }
  cab.space = [[-hw, floor, (z0 + z1) / 2], [hw, roof, zb]]
  cab.dome = [0, roof - 0.03, zc]
  cab.half = hw
  // Ribbed lens of the overhead lamp in its frame.
  cab.add('plastic', '#2a2e31', run(oblong(0.46, 0.17, 0.02).map((p) => [...p, 0]), section([[-0.013, -0.006], [-0.013, 0.006], [0.013, 0.012], [0.013, -0.006]], 0.004), { closed: true, up: UP }), at(0, roof - 0.011, zc, 0, Math.PI / 2))
  for (let i = 0; i < 24; i++) cab.box('plastic', '#f3f1e6', 0.0172, 0.012, 0.145, -0.207 + i * 0.018, roof - 0.012, zc, 0, 0, 0, 0.005)
  // Fire extinguisher on its bracket.
  const fx = dx > 0.2 ? -hw + 0.3 : hw - 0.28
  cab.add('paint', '#a81a14', keep('in-bottle', () => turned([[0, 0], [0.058, 0], [0.066, 0.006], [0.07, 0.02], [0.07, 0.36], [0.064, 0.392], [0.046, 0.415], [0.026, 0.426], [0.024, 0.44]], 40)), at(fx, floor + 0.14, zb - 0.09))
  cab.add('metal', '#9a9ea0', keep('in-valve', () => turned([[0.027, 0.438], [0.029, 0.446], [0.02, 0.456], [0.017, 0.49], [0, 0.492]], 24)), at(fx, floor + 0.14, zb - 0.09))
  cab.pipe('rubber', '#0d0e0f', [[fx, floor + 0.61, zb - 0.09], [fx + 0.055, floor + 0.63, zb - 0.1], [fx + 0.088, floor + 0.5, zb - 0.1], [fx + 0.084, floor + 0.3, zb - 0.1]], 0.009, 0.05)
  for (const y of [0.24, 0.47]) cab.add('metal', '#8f9598', keep('in-strap', () => turned([[0.0715, -0.012], [0.0735, -0.011], [0.0735, 0.011], [0.0715, 0.012]], 40)), at(fx, floor + y, zb - 0.09))
  const note = cab.board(fx, floor + 1.35, zb - 0.0005, Math.PI)
  note.plate(0, 0, 0.3, 0.4, '#6a4c30', 0.012, 'matte', { r: 0.01 })
  for (const [x, y, w, h, c, a] of [[-0.06, 0.08, 0.14, 0.19, '#f0ede2', 0.03], [0.075, 0.1, 0.11, 0.13, '#f2dd8a', -0.05], [0.05, -0.09, 0.17, 0.14, '#e9eef0', 0.02]]) note.art(x, y, w, h, (q, W, H) => {
    q.fillStyle = c
    q.fillRect(0, 0, W, H)
    q.fillStyle = '#2b2d30'
    q.font = `800 ${H * 0.09}px Overpass`
    q.fillText('NOTICE TO CREWS', W * 0.08, H * 0.14, W * 0.84)
    q.globalAlpha = 0.5
    for (let i = 0; i < 9; i++) q.fillRect(W * 0.08, H * (0.24 + i * 0.075), W * (0.45 + ((i * 29) % 40) / 100), Math.max(1, H * 0.014))
  }, 0.0132 + a * 0.01, 1100)
  return F
}
function seat(cab, x, y, z, { color = '#23282e', back = 0.62, face = 0, arms = true, base = 'post' } = {}) {
  const M = at(x, y, z, face), K = (n) => cab.kit.of(finish(n)), put = (n, col, g, m) => K(n).add(g, M.clone().multiply(m), { color: hex(col) })
  const pad = (col, w, h, d, a, q, b, rx = 0) => put('soft', col, cushion(), at(a, q, b, 0, rx, 0, w, h, d))
  // Pan with raised bolsters, stitched seams and a contoured back.
  pad(color, 0.4, 0.13, 0.5, 0, 0.465, 0)
  pad(color, 0.43, 0.1, 0.16, 0, 0.47, -0.2, -0.12)
  const lean = 0.13, by = 0.53 + back / 2
  for (const e of [-1, 1]) pad(color, 0.115, 0.145, 0.49, e * 0.2, 0.495, 0.005), pad(color, 0.11, back * 0.92, 0.155, e * 0.195, by, 0.245, lean)
  pad(color, 0.38, back * 0.52, 0.13, 0, 0.53 + back * 0.27, 0.262, lean)
  pad(color, 0.38, back * 0.46, 0.12, 0, 0.53 + back * 0.75, 0.302, lean)
  pad(color, 0.29, 0.18, 0.1, 0, 0.66 + back, 0.35, lean)
  for (const e of [-1, 1]) {
    put('metal', '#aeb3b6', drum(0.0065, 0.2, 0.001, 16), at(e * 0.07, 0.56 + back, 0.335, 0, lean))
    put('plastic', '#0d0e0f', bent([[e * 0.142, 0.531, -0.22], [e * 0.144, 0.534, 0.17], [e * 0.142, 0.6, 0.183], [e * 0.142, 0.5 + back, 0.255]], 0.0032, 0.05, 8), at())
  }
  put('plastic', '#141617', slab(0.47, back + 0.02, 0.05, 0.09, 0.02), at(0, by, 0.315, 0, lean))
  put('plastic', '#0f1112', cushion(), at(0, 0.395, 0.015, 0, 0, 0, 0.47, 0.07, 0.49))
  if (arms) for (const e of [-1, 1]) {
    pad('#16181a', 0.07, 0.055, 0.34, e * 0.295, 0.725, 0.05)
    put('metal', '#7b8184', bent([[e * 0.295, 0.7, 0.19], [e * 0.295, 0.58, 0.24], [e * 0.23, 0.56, 0.27]], 0.011, 0.05, 14), at())
  }
  if (base === 'post') {
    put('rubber', '#111314', turned([[0.11, 0.35], [0.085, 0.33], [0.105, 0.31], [0.08, 0.29], [0.1, 0.27], [0.076, 0.25], [0.095, 0.23], [0.07, 0.21]], 32), at())
    put('metal', '#6f7577', drum(0.05, 0.22, 0.002, 32), at(0, 0.12, 0))
    put('plastic', '#17191b', turned([[0.21, 0], [0.21, 0.012], [0.19, 0.026], [0.08, 0.044], [0.055, 0.075]], 48), at())
    put('metal', '#aeb3b6', bent([[0.2, 0.37, -0.1], [0.27, 0.36, -0.14], [0.27, 0.36, -0.2]], 0.006, 0.02, 10), at())
    put('plastic', '#0c0d0e', drum(0.011, 0.045, 0.004, 18), at(0.27, 0.36, -0.215, 0, Math.PI / 2))
  }
}
/** Molded desk with a sloping instrument panel. Returns its two boards. */
function desk(cab, { x = 0, w, y, front, back, top, topZ, floor, color = '#6f777c', panel = CHAR, legs = true, edge = '#1a1d20', cheeks = true, trim = '#dfe3e3' }) {
  const h = Math.hypot(top - y, topZ - back), lean = -Math.atan2(back - topZ, top - y), foot = topZ - 0.09
  const over = 0.05, body = [[foot, floor], [foot, top + 0.02], [topZ + over, top + 0.02], [topZ + over, top - 0.012], [topZ + 0.004, top - 0.022], [back, y], [front, y], [front, y - 0.04], [front - 0.05, y - 0.056], [back + 0.06, y - 0.075], [back - 0.02, floor]]
  cab.add('paint', color, prism(body, w - 0.004, 0.011), at(x, 0, 0))
  cab.kit.of(finish('soft')).add(keep('in-edge', () => new T.CapsuleGeometry(0.5, 1, 10, 24).rotateZ(Math.PI / 2)), at(x, y - 0.016, front + 0.002, 0, 0, 0, (w - 0.02) / 2, 0.05, 0.05), { color: hex(edge) })
  if (cheeks) for (const e of [-1, 1]) {
    // End panels stand proud of the desk and soften its silhouette.
    const line = [[foot - 0.012, floor], [foot - 0.012, top + 0.034], [topZ + over + 0.012, top + 0.034], [topZ + over + 0.018, top - 0.016], [back + 0.028, y + 0.022], [front + 0.004, y + 0.02], [front + 0.018, y - 0.03], [front - 0.04, y - 0.08], [back + 0.03, y - 0.13], [back - 0.0, floor]]
    cab.add('paint', color, prism(line, 0.032, 0.026, 6), at(x + e * (w / 2 - 0.002), 0, 0))
  }
  const P = cab.board(x, (y + top) / 2, (back + topZ) / 2, 0, lean)
  P.plate(0, -0.002, w - 0.075, h - 0.034, panel, 0.0045, 'matte', { r: 0.016, line: trim })
  for (const e of [-1, 1]) for (const q of [-1, 1]) P.screw(e * (w / 2 - 0.062), q * (h / 2 - 0.04), 0.0044, 0.0055)
  if (legs) cab.box('matte', '#17191b', w - 0.08, 0.05, 0.02, x, floor + 0.09, back + 0.004)
  return { panel: P, top: cab.board(x, y, (front + back) / 2, 0, -Math.PI / 2), h }
}
const shelf = (cab, w, y, za, zb, color, x = 0) => cab.box('matte', color, w, 0.03, Math.abs(zb - za), x, y, (za + zb) / 2, 0, 0, 0, 0.008)

const throttle = (t, o) => ({ slot: true, label: 'Throttle', steps: t.notches || 8, say: (v) => (v ? 'Notch ' + Math.round(v * (t.notches || 8)) : 'Idle'), read: (st) => st.c.throttle, write: (st, v) => ((st.c.throttle = v), v && (st.c.dynamic = 0)), ...o })
const dynamic = (t, o) => ({ slot: true, label: 'Dynamic brake', steps: 8, say: (v) => (v ? 'Step ' + Math.round(v * 8) : 'Off'), read: (st) => st.c.dynamic, write: (st, v) => ((st.c.dynamic = v), v && (st.c.throttle = 0)), ...o })
const train = (o) => ({ slot: true, label: 'Train brake', steps: 0, say: (v) => (v < 0.02 ? 'Release' : v > 0.99 ? 'Full service' : percent(v)), ...bind('brake'), ...o })
const loco = (o) => ({ slot: true, label: 'Locomotive brake', say: (v) => (v < 0.02 ? 'Release' : percent(v)), ...bind('loco'), ...o })
const reverser = (o) => ({ slot: true, label: 'Reverser', min: -1, max: 1, steps: 2, say: (v) => (v > 0 ? 'Forward' : v < 0 ? 'Reverse' : 'Neutral'), read: (st) => st.c.reverser, write: (st, v) => st.act('reverser', true, v), ...o })
/** One handle for power and braking, forward of center for power. */
const master = (t, o) => ({
  slot: true, label: 'Power and brake', min: -1, max: 1, steps: (t.notches || 8) * 2,
  say: (v) => (v > 0.02 ? 'Power ' + Math.round(v * (t.notches || 8)) : v < -0.02 ? 'Brake ' + Math.round(-v * (t.notches || 8)) : 'Coast'),
  read: (st) => (st.c.throttle > 0 ? st.c.throttle : -Math.max(t.dynamic ? st.c.dynamic * 0.55 : 0, st.c.brake ? (t.dynamic ? 0.45 : 0) + st.c.brake * (t.dynamic ? 0.55 : 1) : 0)),
  write: (st, v) => {
    st.c.throttle = Math.max(0, v)
    const b = Math.max(0, -v)
    st.c.dynamic = t.dynamic ? clamp(b / 0.55) : 0
    st.c.brake = t.dynamic ? clamp((b - 0.45) / 0.55) : b
  }, ...o,
})
const ALERT = { id: 'ack', label: 'Acknowledge alerter', color: '#e8a416', lit: (st) => st.t.alert > 0 && Math.floor(st.t.alert * 4) % 2 === 0, ...act('ack') }
const HORN = { id: 'horn', label: 'Horn', hold: true, ...act('horn') }

function switches(board, x, y, t, gap = 0.05) {
  const list = [
    { id: 'lights', label: 'Headlights', legend: 'HEAD LT', states: 3, say: (v) => ['Off', 'Dim', 'Bright'][v], ...bind('lights') },
    { id: 'wipers', label: 'Wipers', legend: 'WIPER', states: 4, say: (v) => ['Off', 'Slow', 'Medium', 'Fast'][v], ...bind('wipers') },
    { id: 'cabLight', label: 'Cab light', legend: 'CAB LT', say: (v) => (v ? 'On' : 'Off'), read: (st) => +st.c.cabLight, write: (st, v) => (st.c.cabLight = !!v) },
    { id: 'sand', label: 'Sanders', legend: 'SAND', say: (v) => (v ? 'On' : 'Off'), read: (st) => +st.c.sand, write: (st, v) => (st.c.sand = !!v) },
  ]
  if (t.bell || /k5|p3/.test(t.horn)) list.push({ id: 'bell', label: 'Bell', legend: 'BELL', say: (v) => (v ? 'Ringing' : 'Off'), read: (st) => +st.c.bell, write: (st, v) => (st.c.bell = !!v) })
  list.forEach((o, i) => board.toggle(x + i * gap, y, o))
}
function doors(board, x, y, gap = 0.07) {
  for (const s of [-1, 1]) board.button(x + s * gap * 0.5, y, { id: s < 0 ? 'doorL' : 'doorR', label: s < 0 ? 'Left doors' : 'Right doors', legend: s < 0 ? 'DOOR L' : 'DOOR R', color: '#2f9e5a', w: 0.03, h: 0.026, lit: (st) => st.service.platformSide === s && st.service.phase === 'board' && (st.service.doors > 0 || Math.floor(performance.now() / 400) % 2 === 0), press: (st, down) => st.act('doors', down, s) })
}
const emergency = (board, x, y, w = 0.045) => {
  board.art(x, y, w * 2.5, w * 2.5, (c, p) => {
    c.fillStyle = '#e9b91d'
    c.beginPath()
    c.arc(p / 2, p / 2, p / 2, 0, 7)
    c.fill()
    c.fillStyle = '#17191b'
    c.font = `800 ${p * 0.115}px Overpass`
    c.textAlign = 'center'
    c.fillText('EMERGENCY', p / 2, p * 0.15)
    c.fillText('BRAKE', p / 2, p * 0.95)
  }, 0.0125)
  board.button(x, y, { id: 'emergency', label: 'Emergency brake', round: true, w, color: '#c81f14', read: (st) => st.c.emergency, press: (st, down) => st.act('emergency', down) })
}
const tag = (board, text, x, y, w, h, bg = '#e8e6da', ink = '#17191b', z = 0.0135) =>
  board.art(x, y, w, h, (c, a, b) => {
    c.fillStyle = bg
    c.beginPath()
    c.roundRect(0, 0, a, b, b * 0.12)
    c.fill()
    c.fillStyle = ink
    const rows = text.split('\n')
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    rows.forEach((r, i) => {
      c.font = `${i ? 600 : 800} ${(b / rows.length) * 0.62}px Overpass`
      c.fillText(r, a / 2, (b * (i + 0.54)) / rows.length, a * 0.92)
    })
  }, z)
/** Printed timetable on a clip, redrawn as stops are made. */
function timetable(cab, board, x, y, w = 0.15, h = 0.21) {
  board.plate(x, y, w + 0.018, h + 0.03, '#2a2d30', 0.006, 'plastic', { r: 0.008 })
  board.cab.kit.of(finish('metal')).add(slab(0.07, 0.022, 0.012, 0.006, 0.003), board.on(x, y + h / 2 - 0.002, 0.004), { color: hex('#b9bdbf') })
  board.screen(x, y, w, h, (c, W, H, st) => {
    const v = st.service, u = W / 300
    c.fillStyle = '#f1ede0'
    c.fillRect(0, 0, W, H)
    c.fillStyle = '#23221e'
    c.textBaseline = 'middle'
    c.font = `800 ${21 * u}px Overpass`
    c.fillText(v.route.def.name.toUpperCase(), 14 * u, 26 * u, W - 28 * u)
    c.font = `600 ${15 * u}px Overpass`
    c.fillText(v.train.name + '  No. ' + (st.number ?? 100), 14 * u, 50 * u, W - 28 * u)
    c.fillRect(14 * u, 66 * u, W - 28 * u, 2 * u)
    v.stops.forEach((p, i) => {
      const b = (92 + i * 46) * u
      c.globalAlpha = i < v.first ? 0.35 : 1
      c.font = `700 ${18 * u}px Overpass`
      c.fillText(p.name, 14 * u, b, 170 * u)
      c.font = `400 ${16 * u}px B612`
      if (p.arrive || p.depart) c.fillText(clock(p.arrive ?? p.depart).slice(0, 5), 214 * u, b)
      if (p.served) c.fillRect(12 * u, b, 262 * u, 2 * u)
      c.globalAlpha = 1
    })
  }, { px: 800, paper: true })
}

const STYLES = {
  // --- Modern American passenger desk ---
  desk(cab, t, c, k) {
    const { floor, z: cz } = k, S = k.side, px = 0.62 * S, hw = 1.4, body = '#b4babd', dark = '#2f3438'
    const front = [[[0.085, 0.07], [1.23, 0.07], [1.12, 1.07], [0.085, 1.07]], [[-0.085, 0.07], [-0.085, 1.07], [-1.12, 1.07], [-1.23, 0.07]]]
    room(cab, {
      hw, floor, roof: 3.62, z0: -9.7, y0: 2.4, z1: -9.05, y1: 3.4, zb: -6.35, px, cz, wall: '#bcc3c7', post: '#c9cfd2', ceiling: '#d3d7d8', pillar: 0.085, doorX: -0.55, eye: 1.3, corner: 0.075, front, seal: 0.024,
      wipers: [{ x: 0.66, y: -0.02, len: 0.8, from: 0.95, to: -0.62 }, { x: -0.66, y: -0.02, len: 0.92, from: 0.62, to: -0.95 }],
      side: [[[-9.2, 2.36], [-8.1, 2.36], [-8.1, 3.18], [-8.78, 3.2]]],
    })
    // Center post with the cab-signal cabinet from the old coast lines.
    const up = new T.Vector3(0, 1, 0.65).normalize(), P = new T.Matrix4().makeRotationFromQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), up)).premultiply(at(0, 2.38, -9.69))
    cab.add('paint', '#c9cfd2', run([[0, 0, 0], [0, 1.24, 0]], section([[-0.07, -0.02], [0.07, -0.02], [0.062, 0.05], [0.028, 0.085], [-0.028, 0.085], [-0.062, 0.05]], 0.016, 5), { up: UP }), P)
    const post = cab.board(0.13 * -S, 2.93, -9.08, 0.16 * S, 0.02)
    cab.kit.of(finish('paint')).add(slab(0.235, 0.62, 0.17, 0.014, 0.006), post.on(0, 0, -0.13), { color: hex('#3a4046') })
    cab.box('paint', '#33383d', 0.1, 0.06, 0.12, 0.13 * -S, 3.28, -9.12)
    post.m = post.m.clone().multiply(at(0, 0, 0.0285))
    post.outline(0, 0, 0.222, 0.606, 0.01, '#23272b', 0.0118, 0.002).screws(0, 0, 0.2, 0.585, 0.0112)
    post.screen(0.05, 0.1, 0.075, 0.22, aspects, { bezel: 0.008, px: 700 })
    post.art(-0.058, 0.13, 0.09, 0.13, (x, w, h) => {
      x.fillStyle = '#f2f2ee'
      ;['Main', 'Line', 'Coast'].forEach((q, i) => {
        x.font = `italic 800 ${h * 0.25}px Overpass`
        x.fillText(q[0], 0, h * (0.26 + i * 0.32))
        const a = x.measureText(q[0]).width
        x.font = `italic 600 ${h * 0.18}px Overpass`
        x.fillText(q.slice(1), a + 1, h * (0.26 + i * 0.32))
      })
    }, 0.0125)
    vent(post, 0, -0.2, 0.17, 0.08, '#2a2f33')
    for (const e of [-0.03, 0.02]) cab.pipe('rubber', '#121415', [[0.13 * -S + e, 2.64, -9.13], [0.13 * -S + e, 2.5, -9.16], [0.13 * -S + e * 1.6 + 0.05 * S, 2.415, -9.05], [0.05 * S, 2.415, -8.92]], 0.0075, 0.05)
    // Deep molded ledge under the glass with a defroster slot.
    const y = floor + 0.76, top = floor + 1.03, topZ = cz - 0.98
    cab.add('paint', body, prism([[-9.72, 2.2], [-9.72, 2.405], [-9.6, 2.405], [-8.86, 2.392], [topZ - 0.07, top + 0.012], [topZ - 0.07, 2.2]], hw * 2 - 0.004, 0.02, 5), at())
    for (const e of [-1, 1]) vent(cab.board(e * 0.68, 2.4045, -9.48, 0, -Math.PI / 2 - 0.018), 0, 0, 0.86, 0.045, '#202427', 4)
    const d = desk(cab, { x: px + 0.04, w: 1.42, y, front: cz - 0.36, back: cz - 0.82, top, topZ, floor, color: body, panel: '#33393d', trim: '#33393d', cheeks: 'S' })
    // Gauges in a hinged black panel held by four captive screws.
    const p = d.panel
    p.plate(-0.41, 0.0, 0.5, 0.232, '#1c1f22', 0.012, 'matte', { r: 0.02, line: '#e6e9e8' })
    for (const x of [-0.625, -0.482, -0.338, -0.195]) p.thumb(x, 0.09, 0.012, 0.0125)
    const dial = (x, label, max, value) => p.gauge(x, -0.022, 0.06, { label, unit: 'PSI', min: 0, max, step: 20, value, rim: 'black' })
    dial(-0.56, 'MAIN RES', 160, (st) => st.t.res)
    dial(-0.41, 'BRAKE PIPE', 160, [(st) => st.t.pipe, (st) => st.t.pipe - 1])
    dial(-0.26, 'CYLINDER', 120, (st) => st.t.cyl)
    // Map screen in its own raised housing.
    cab.kit.of(finish('paint')).add(slab(0.37, 0.27, 0.03, 0.02, 0.008), p.on(0.045, 0.006, -0.008), { color: hex(dark) })
    const q0 = cab.board(0, 0, 0)
    q0.m = p.m.clone().multiply(at(0.045, 0.006, 0.0215))
    q0.screen(0, 0.004, 0.262, 0.2, operating, { px: 1300, bezel: 0.02, line: '#dfe3e3' })
    for (const e of [-1, 1]) for (const u of [-0.1, 0.1]) q0.screw(e * 0.172, u, 0.0004, 0.0052)
    // Speed and effort in square mounts.
    p.plate(0.34, 0.0, 0.185, 0.215, '#24282b', 0.014, 'matte', { r: 0.014, line: '#4a5054' }).screws(0.34, 0, 0.165, 0.195, 0.0135)
    p.gauge(0.34, 0.012, 0.076, { label: 'SPEED', unit: 'MPH', min: 0, max: 140, step: 20, minor: 5, value: (st) => st.t.speed, rim: 'black', ink: '#cfe8c9', z: 0.016 })
    p.plate(0.55, 0.0, 0.185, 0.215, '#24282b', 0.014, 'matte', { r: 0.014, line: '#4a5054' }).screws(0.55, 0, 0.165, 0.195, 0.0135)
    p.gauge(0.55, 0.022, 0.062, { label: 'EFFORT', unit: 'kN', min: 0, max: 320, step: 80, minor: 20, value: (st) => st.t.effort, rim: 'black', z: 0.016 })
    p.lamp(0.515, -0.075, 0.0075, '#ffb42a', (st) => st.t.slip > 0.12).lamp(0.55, -0.075, 0.0075, '#ff4b38', (st) => !!st.t.penalty).lamp(0.585, -0.075, 0.0075, '#5fe08a', () => true)
    // Handles in slotted gates on two dark plates.
    const u = d.top
    u.plate(0.03, 0.02, 0.32, 0.37, '#3a4044', 0.006, 'matte', { r: 0.018, line: '#565d61' })
    cab.lever('throttle', u.stick(-0.05, 0.06, 0.014), throttle(t, { len: 0.15, from: 0.55, to: -0.55, knob: 'tee', color: '#1b1d1f' }))
    cab.lever('dynamic', u.stick(0.08, 0.06, 0.014), dynamic(t, { len: 0.13, from: -0.5, to: 0.55, knob: 'bar', color: '#c08a12' }))
    cab.lever('reverser', u.stick(-0.05, -0.115, 0.014), reverser({ len: 0.07, from: 0.45, to: -0.45, knob: 'ball', color: '#7a1912', slot: [0.045, 0.1] }))
    const L = (text, x, y, size = 0.0095) => u.label(text, x, y, size, '#eceee9', { z: 0.0072 })
    L('THROTTLE', -0.05, 0.158), L('DYN BRAKE', 0.08, 0.158), L('REVERSER', 0.035, -0.115, 0.0085), L('IDLE', 0.004, 0.0, 0.0075), L('RUN 8', 0.006, 0.12, 0.0075), L('OFF', 0.132, 0.12, 0.0075), L('FULL', 0.134, 0.0, 0.0075)
    u.plate(0.385, 0.02, 0.27, 0.37, '#3a4044', 0.006, 'matte', { r: 0.018, line: '#565d61' })
    cab.lever('brake', u.stick(0.33, 0.06, 0.014), train({ len: 0.16, from: -0.55, to: 0.6, knob: 'tee', color: '#8e1a12' }))
    cab.lever('loco', u.stick(0.45, 0.06, 0.014), loco({ len: 0.13, from: -0.5, to: 0.55, knob: 'bar', color: '#2c4f86' }))
    L('AUTO BRAKE', 0.33, 0.158), L('INDEPENDENT', 0.452, 0.158), L('REL', 0.386, 0.12, 0.0075), L('SERV', 0.388, 0.0, 0.0075)
    u.button(0.6, 0.13, { ...HORN, legend: 'HORN', color: '#d8d4c6', w: 0.036, round: true })
    u.button(0.6, 0.045, { ...ALERT, legend: 'ALERTER', w: 0.036, round: true })
    emergency(u, 0.6, -0.085)
    // Side console swept toward the seat, with breaker row, key pads and door camera.
    const sx = px - 0.88 * S, turn = 0.72 * S, s = cab.board(sx, floor + 0.925, cz - 0.6, turn, -0.82)
    const SB = at(sx, floor, cz - 0.6, turn)
    cab.add('paint', body, prism([[-0.3, 0], [-0.3, 1.1], [-0.19, 1.1], [0.2, 0.755], [0.235, 0.755], [0.235, 0.7], [0.16, 0.66], [0.13, 0]], 0.6, 0.016, 5), SB)
    for (const e of [-1, 1]) cab.add('paint', body, prism([[-0.31, 0], [-0.31, 1.116], [-0.185, 1.116], [0.21, 0.772], [0.25, 0.768], [0.25, 0.69], [0.18, 0.64], [0.14, 0]], 0.03, 0.026, 6), SB.clone().multiply(at(e * 0.3, 0, 0)))
    s.plate(-0.13, 0.05, 0.31, 0.3, '#24282b', 0.012, 'matte', { r: 0.014, line: '#d9dddc' }).screws(-0.13, 0.05, 0.28, 0.27)
    switches(s, -0.25, 0.135, t, 0.06)
    s.plate(0.165, 0.085, 0.23, 0.185, '#24282b', 0.012, 'matte', { r: 0.014, line: '#d9dddc' }).screws(0.165, 0.085, 0.205, 0.16)
    doors(s, 0.165, 0.125, 0.1)
    const keys = [['ATC', '#c5281c', (st) => st.t.warning === 'speed'], ['PTC', '#e8a416', (st) => st.t.next != null], ['PCS', '#c5281c', (st) => !!st.t.penalty], ['HEP', '#2f9e5a', () => true], ['SLIP', '#e8a416', (st) => st.t.slip > 0.12], ['DOOR', '#e8e4d2', (st) => st.t.doors > 0]]
    keys.forEach(([label, color, lit], i) => s.button(-0.235 + (i % 3) * 0.045, 0.035 - Math.floor(i / 3) * 0.05, { id: 'k' + label, label, legend: label, color, w: 0.032, h: 0.024, lit, fixed: true, press() {} }))
    for (let i = 0; i < 3; i++) s.lamp(-0.06 + i * 0.026, 0.035, 0.0065, ['#5fe08a', '#ffb42a', '#ff4b38'][i], [(st) => !st.t.penalty, (st) => st.t.next != null, (st) => !!st.t.penalty][i])
    for (const [i, name] of ['VOL', 'DIM'].entries()) {
      cab.kit.of(finish('plastic')).add(keep('in-dialknob', () => turned([[0.0165, 0], [0.0165, 0.003], [0.0128, 0.005], [0.0118, 0.017], [0.0105, 0.0185], [0, 0.0185]], 28).rotateX(Math.PI / 2)), s.on(-0.056 + i * 0.048, -0.018, 0.012), { color: hex('#0e1011') })
      cab.kit.of(finish('paint')).add(shape.box(), s.on(-0.056 + i * 0.048, -0.0125, 0.0306).multiply(at(0, 0, 0, 0, 0, 0, 0.0018, 0.009, 0.0008)), { color: hex('#e8e8e2') })
      s.label(name, -0.056 + i * 0.048, -0.045, 0.0075)
    }
    s.screen(0.165, -0.095, 0.2, 0.14, doorView, { px: 700, bezel: 0.016 })
    // Radio on the ledge with an amber channel display.
    const r = cab.board(px - 1.0 * S, floor + 1.155, cz - 1.24, 0.5 * S, -0.1)
    cab.kit.of(finish('paint')).add(slab(0.44, 0.135, 0.25, 0.012, 0.007), r.on(0, 0, -0.238), { color: hex('#33393e') })
    r.plate(0, 0, 0.425, 0.12, '#24292d', 0.012, 'plastic', { r: 0.01 })
    r.screen(-0.04, -0.006, 0.13, 0.034, readout((st) => (st.t.stop ?? 'CH 24').toUpperCase()), { bezel: 0.007 })
    for (const q of [0.028, -0.032]) cab.kit.of(finish('plastic')).add(keep('in-dialknob', () => turned([[0.0165, 0], [0.0165, 0.003], [0.0128, 0.005], [0.0118, 0.017], [0.0105, 0.0185], [0, 0.0185]], 28).rotateX(Math.PI / 2)), r.on(0.165, q, 0.012), { color: hex('#0e1011') })
    r.label('VOL', 0.125, 0.028, 0.008).label('SQL', 0.125, -0.032, 0.008)
    for (let i = 0; i < 5; i++) for (let j = 0; j < 7; j++) cab.kit.of(finish('matte')).add(keep('in-hole', () => new T.CircleGeometry(0.0021, 10)), r.on(-0.19 + i * 0.0085, 0.026 - j * 0.0085, 0.0123), { color: [0.002, 0.002, 0.002] })
    leave.handset(cab, cab.board(px + 0.79 * S - 0.012 * S, floor + 1.0, cz - 0.62, (-S * Math.PI) / 2, 0).m, 0.25)
    timetable(cab, cab.board(px + 0.63 * S, floor + 1.2, cz - 1.0, -0.5 * S, -0.22), 0, 0)
    seat(cab, px, floor, cz + 0.12, {})
    seat(cab, -px - 0.1 * S, floor, cz + 0.12, {})
    // Second person's plain desk.
    const e = desk(cab, { x: -0.95 * S, w: 0.84, y: y - 0.01, front: cz - 0.62, back: cz - 0.98, top: floor + 0.98, topZ: cz - 1.08, floor, color: body, panel: '#33393d', trim: '#33393d' })
    e.panel.screen(-0.05, 0.0, 0.24, 0.13, line, { px: 1100 })
    leave.mug(cab, -0.78 * S, y - 0.01, cz - 0.78, '#2c4a63')
    leave.board(cab, at(-1.1 * S, y - 0.004, cz - 0.79, 0.25, -Math.PI / 2))
    leave.flask(cab, 1.3 * S, 2.395, -9.02)
    // Sun blinds rolled up over each pane.
    for (const q of [-1, 1]) {
      cab.add('metal', '#9ba1a4', drum(0.019, 1.02, 0.003, 24), at(q * 0.66, 3.405, -8.985, 0, 0, Math.PI / 2))
      cab.box('cloth', '#3a4046', 0.98, 0.09, 0.003, q * 0.66, 3.355, -8.995, 0, 0.55)
      cab.tube('metal', '#c4c8ca', 0.005, 0.99, q * 0.66, 3.314, -9.02, 0, 0, Math.PI / 2)
    }
    tag(cab.board(0.72 * S, 3.52, -9.02, 0, 0.0), 'LOOK, LISTEN, LIVE\nEXPECT A TRAIN ON ANY TRACK', 0, 0, 0.36, 0.07, '#d9a91b')
  },

  // --- Freight and cab-unit control stand ---
  stand(cab, t, c, k) {
    const { floor, z: cz } = k, wide = k.wide, nose = k.streamliner, S = k.side
    const hw = wide ? 1.48 : nose ? 1.38 : 1.44, px = (wide ? 0.78 : 0.76) * S, wall = nose ? '#7f8d80' : wide ? '#aeb3ad' : '#8c9a8a'
    const z0 = wide ? -8.2 : nose ? -6.22 : -6.06, z1 = wide ? -7.82 : nose ? -5.76 : -6.02, y0 = nose ? 3.3 : 3.08, y1 = nose ? 4.12 : 3.94, zb = wide ? -5.6 : nose ? -3.3 : -3.8
    const eye = nose ? 1.55 : 1.46
    room(cab, {
      hw, floor, roof: wide ? 4.34 : nose ? 4.28 : 4.24, z0, y0, z1, y1, zb, px, cz, wall, post: wall, ceiling: '#c9cdc4', pillar: 0.05, doorX: -0.62 * S, eye, seal: 0.02,
      front: wide || nose ? [[[0.06, 0.03], [1.16, 0.03], [1.08, y1 - y0], [0.06, y1 - y0]], [[-0.06, 0.03], [-0.06, y1 - y0], [-1.08, y1 - y0], [-1.16, 0.03]]]
        : [[[0.92, -0.0], [1.36, -0.0], [1.36, 0.82], [0.92, 0.82]], [[-0.92, -0.0], [-0.92, 0.82], [-1.36, 0.82], [-1.36, -0.0]], [[0.1, 0.12], [0.8, 0.12], [0.8, 0.8], [0.1, 0.8]], [[-0.1, 0.12], [-0.1, 0.8], [-0.8, 0.8], [-0.8, 0.12]]],
      wipers: wide || nose ? [{ x: 0.6, y: y1 - y0 - 0.02, len: 0.72, from: Math.PI - 0.75, to: Math.PI + 0.75 }, { x: -0.6, y: y1 - y0 - 0.02, len: 0.72, from: Math.PI - 0.75, to: Math.PI + 0.75 }]
        : [{ x: 1.14, y: 0.84, len: 0.7, park: 0.02, from: Math.PI - 0.3, to: Math.PI + 0.3 }, { x: -1.14, y: 0.84, len: 0.7, park: 0.02, from: Math.PI - 0.3, to: Math.PI + 0.3 }],
      side: wide ? [[[-7.18, 3.06], [-6.5, 3.06], [-6.5, 3.86], [-7.18, 3.86]], [[-6.42, 3.06], [-5.78, 3.06], [-5.78, 3.86], [-6.42, 3.86]]] : nose ? [[[-5.35, 3.12], [-4.25, 3.12], [-4.25, 3.86], [-5.2, 3.86]]] : [[[-5.4, 3.04], [-4.74, 3.04], [-4.74, 3.84], [-5.4, 3.84]], [[-4.66, 3.04], [-4.0, 3.04], [-4.0, 3.84], [-4.66, 3.84]]],
    })
    if (nose) {
      // The painted nose rolls away below the windshield.
      const m = new T.Mesh(loft([[-7.66, 0.86, 1.6, 1.66, 2.42, 2.3], [-7.46, 1.12, 1.6, 1.9, 2.8, 2.4], [-7.1, 1.33, 1.6, 2.2, 3.08, 2.5], [-6.6, 1.45, 1.6, 2.45, 3.26, 2.7], [-6.24, 1.49, 1.6, 2.62, 3.34, 2.8]].map(([z, b, a, ys, yt, n]) => ({ z, b, y0: a, ys, yt, n })), 0.9, { smooth: 0.16 }), enamel(c.pattern === 'bonnet' || c.pattern === 'split' ? c.band : c.body, { wear: c.wear }))
      m.receiveShadow = true
      cab.group.add(m)
    }
    // Shelf and gauge hood under the windshield.
    const hood = floor + eye - 0.42, hz = z0 + 0.42
    cab.box('matte', '#30352f', hw * 2, 0.03, 0.42, 0, y0 - 0.02, z0 + 0.2)
    const front = cab.board(px, hood, Math.min(hz, cz - 0.85), 0, -0.35)
    cab.box('paint', wall, 0.86, hood - floor, 0.18, px, (hood + floor) / 2 - 0.1, Math.min(hz, cz - 0.85) - 0.13)
    front.plate(0, 0, 0.82, 0.24, '#1b1f1d', 0.05).screws(0, 0, 0.78, 0.2, 0.052)
    front.m = front.m.clone().multiply(at(0, 0, 0.04))
    if (wide) {
      front.screen(-0.2, 0, 0.29, 0.2, operating, { px: 1150 })
      front.screen(0.17, 0, 0.29, 0.2, line, { px: 1150 })
    } else {
      front.gauge(-0.26, 0.0, 0.088, { label: 'SPEED', unit: 'MPH', min: 0, max: nose ? 120 : 80, step: nose ? 20 : 10, minor: nose ? 5 : 2, value: (st) => st.t.speed, rim: 'black', face: nose ? '#e9e4d2' : '#101213', ink: nose ? '#1b1c1b' : '#f1f1ea', needle: nose ? '#a31f16' : '#f4f4ee' })
      front.gauge(-0.06, 0.0, 0.075, { label: 'LOAD', unit: 'AMPS ×100', min: 0, max: 15, step: 3, minor: 1, value: (st) => st.t.load * 13 + st.t.dynNotch * 0.8, rim: 'black', band: [[10.5, 15, '#c5281c'], [0, 10.5, '#2f9e5a']] })
      front.screen(0.2, 0.015, 0.27, 0.15, line, { px: 1150 })
    }
    front.lamp(-0.385, 0.075, 0.011, '#ff4b38', (st) => !!st.t.penalty, 'PCS')
    front.lamp(-0.385, 0.02, 0.011, '#ffb42a', (st) => st.t.slip > 0.12, 'SLIP')
    front.lamp(-0.385, -0.035, 0.011, '#ffffff', (st) => st.t.alert > 0 && Math.floor(st.t.alert * 4) % 2 === 0, 'ALERT')
    // AAR stand at the engineer's side.
    const sx = px - S * 0.62, sz = cz - 0.6, top = floor + 1.2, body = nose ? '#5f6d61' : wide ? '#3b4043' : '#5a6759'
    cab.box('paint', body, 0.34, top - floor, 0.5, sx - S * 0.02, (top + floor) / 2, sz)
    cab.box('paint', body, 0.38, 0.03, 0.54, sx - S * 0.02, top, sz)
    const f = cab.board(sx + S * 0.155, top - 0.16, sz, (S * Math.PI) / 2)
    f.plate(0, 0.0, 0.46, 0.36, '#1d211f', 0.012).screws(0, 0, 0.43, 0.33)
    const dir = S // local +x points forward on the right-hand stand
    cab.lever('throttle', f.stick(0.0, 0.09, 0.0, 'side'), throttle(t, { len: 0.17, from: -0.75 * dir, to: 0.75 * dir, knob: 'ball', color: '#16181a' }))
    if (t.dynamic) cab.lever('dynamic', f.stick(0.0, -0.01, 0.0, 'side'), dynamic(t, { len: 0.15, from: -0.7 * dir, to: 0.7 * dir, knob: 'ball', color: '#c9a21a' }))
    cab.lever('reverser', f.stick(0.0, -0.11, 0.0, 'side'), reverser({ len: 0.13, from: -0.5 * dir, to: 0.5 * dir, knob: 'ball', color: '#8c1f16' }))
    f.label('THROTTLE', 0, 0.145, 0.014).label('REVERSER', 0, -0.155, 0.013)
    if (t.dynamic) f.label('DYNAMIC BRAKE', 0, 0.045, 0.012)
    // Air gauges on top of the stand, angled at the seat.
    const g = cab.board(sx + S * 0.02, top + 0.1, sz - 0.12, S * 0.55, -0.2)
    g.plate(0, 0, 0.29, 0.16, '#1b1f1d', 0.05)
    g.m = g.m.clone().multiply(at(0, 0, 0.038))
    g.gauge(-0.069, 0, 0.058, { label: 'EQ RES / MAIN', unit: 'PSI', min: 0, max: 160, step: 20, value: [(st) => st.t.pipe, (st) => st.t.res], rim: 'black' })
    g.gauge(0.069, 0, 0.058, { label: 'PIPE / CYL', unit: 'PSI', min: 0, max: 120, step: 20, value: [(st) => st.t.pipe, (st) => st.t.cyl], rim: 'black' })
    // Brake pedestal ahead of the stand.
    const bx = px - S * 0.3, bz = cz - 0.72, by = floor + 0.98
    cab.box('paint', body, 0.24, by - floor - 0.02, 0.2, bx, (by + floor) / 2 - 0.02, bz)
    // Cast valve bodies: a bolted flange, a waisted barrel and a worn brass cap.
    for (const [q, y, z] of [[1, by - 0.03, bz], [0.84, by - 0.155, bz + 0.12]]) {
      cab.add('paint', '#3c4143', keep('in-brakebody', () => turned([[0, 0], [0.078, 0], [0.08, 0.003], [0.08, 0.013], [0.077, 0.016], [0.06, 0.019], [0.054, 0.027], [0.053, 0.05], [0.058, 0.058], [0.067, 0.062], [0.069, 0.066], [0.069, 0.078], [0.066, 0.081], [0, 0.081]], 48)), at(bx, y, z, 0, 0, 0, q, q, q))
      cab.add('metal', '#86764f', keep('in-brakecap', () => turned([[0.046, 0.08], [0.046, 0.086], [0.043, 0.09], [0.026, 0.092], [0.022, 0.095], [0, 0.095]], 40)), at(bx, y, z, 0, 0, 0, q, q, q))
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3
        cab.add('metal', '#6c7072', keep('in-brakebolt', () => turned([[0, 0.022], [0.0062, 0.022], [0.0068, 0.02], [0.0068, 0.014], [0.009, 0.0135], [0.009, 0.012]], 6)), at(bx + Math.cos(a) * 0.069 * q, y, z + Math.sin(a) * 0.069 * q, a, 0, 0, q, q, q))
      }
    }
    const flat = cab.board(bx, by + 0.06, bz, 0, 0)
    cab.lever('brake', flat.stick(0, 0, 0, 'side'), train({ len: 0.2, from: -0.25 * dir, to: 1.15 * dir, knob: 'ball', arm: '#8d8f8c', color: '#a31f16', thick: 0.011, slot: false }))
    cab.lever('loco', cab.board(bx, by - 0.12, bz + 0.12).stick(0, 0, 0, 'side'), loco({ len: 0.17, from: -0.25 * dir, to: 1.1 * dir, knob: 'ball', arm: '#8d8f8c', color: '#3a5f9c', thick: 0.009, slot: false }))
    // Switch row, horn, alerter and emergency on the sloping top.
    const q = cab.board(px + S * 0.24, floor + eye - 0.62, cz - 0.72, 0, -1.05)
    cab.box('paint', body, 0.78, 0.05, 0.2, px + S * 0.24, floor + eye - 0.655, cz - 0.74, 0, 0.52)
    q.plate(0, 0, 0.74, 0.17, '#1d211f')
    switches(q, -0.32, 0.015, t, 0.058)
    q.button(0.02, 0.01, { ...HORN, legend: 'HORN', color: '#d8d4c6', w: 0.04, round: true })
    q.button(0.11, 0.01, { ...ALERT, legend: 'ALERTER', w: 0.038, round: true })
    if (!t.freight) doors(q, 0.205, 0.01, 0.06)
    emergency(q, 0.31, 0.0)
    timetable(cab, cab.board(S * (hw - 0.1), floor + eye - 0.2, cz - 0.78, (-S * Math.PI) / 2 + S * 0.75, -0.1), 0, 0)
    // Horn cord.
    cab.lever('cord', at(px + S * 0.42, wide ? 4.3 : 4.2, cz - 0.4, 0, Math.PI), { label: 'Horn', len: 0.34, from: 0, to: 0.35, knob: 'ring', spring: true, read: (st) => +st.c.horn, write: (st, v) => st.act('horn', v > 0.25), say: () => 'Pull' })
    seat(cab, px, floor + 0.22, cz + 0.14, { color: nose ? '#4a3325' : '#2a2320' })
    seat(cab, -px, floor + 0.22, cz + 0.14, { color: nose ? '#4a3325' : '#2a2320' })
    if (wide) {
      const e = desk(cab, { x: -px, w: 0.9, y: floor + 0.95, front: cz - 0.62, back: cz - 0.9, top: floor + 1.14, topZ: cz - 1.0, floor, color: '#8f958f', panel: '#24282a' })
      e.panel.screen(0, 0, 0.22, 0.13, systems, { px: 1000 })
    }
    // Conduit, sun visor and crew notices.
    for (const e of [-1, 1]) {
      cab.box('plastic', '#1f2421', 0.7, 0.16, 0.012, e * 0.68, y1 + 0.03, z1 + 0.13, 0, -0.9)
      cab.pipe('brushed', '#8b8f8c', [[e * (hw - 0.06), floor + 0.1, z0 + 0.12], [e * (hw - 0.06), y0 - 0.1, z0 + 0.12], [e * (hw - 0.06), y0 - 0.1, cz - 0.3]], 0.014)
    }
    tag(cab.board(0, y1 + 0.13, z1 + 0.03, 0, 0), t.name.toUpperCase() + ' ' + c.number + '\n' + t.power + ' kW   ' + t.mass + ' TONNES', 0, 0, 0.3, 0.075, '#b89a55')
    tag(cab.board(-0.3 * S, floor + 1.55, zb - 0.02, Math.PI), 'SAFETY FIRST\nTEST BRAKES BEFORE DEPARTURE', 0, 0, 0.4, 0.12, '#e8e6da')
  },

  // --- European desks: HST and modern electric ---
  eurodesk(cab, t, c, k) {
    const { floor, z: cz } = k, old = k.dark, hw = old ? 1.26 : 1.38, px = k.center ? 0 : 0.42 * k.side
    const wall = old ? '#c2bda9' : '#cfd4d6'
    const z0 = old ? -7.3 : -9.3, y0 = old ? 2.3 : 2.36, z1 = old ? -6.35 : -8.45, y1 = old ? 3.34 : 3.48
    room(cab, {
      hw, floor, roof: old ? 3.42 : 3.6, z0, y0, z1, y1, zb: old ? -4.6 : -6.6, px, cz, wall, ceiling: '#dcdcd4', pillar: 0.07, doorX: old ? 0.6 : 0, eye: 1.3,
      front: old ? [[[-1.04, 0.06], [1.04, 0.06], [0.96, 1.34], [-0.96, 1.34]]] : [[[-1.2, 0.05], [1.2, 0.05], [1.08, 1.36], [-1.08, 1.36]]],
      wipers: old ? [{ x: -0.3, y: -0.03, len: 1.12, from: -1.0, to: 0.42 }] : [{ x: px, y: -0.03, len: 1.2, from: 0.95, to: -0.85 }],
      side: old ? [[[-6.6, 2.3], [-5.5, 2.3], [-5.5, 2.98], [-6.2, 2.98]]] : [[[-8.5, 2.36], [-7.4, 2.36], [-7.4, 3.12], [-8.1, 3.14]]],
    })
    shelf(cab, hw * 2, y0 - 0.02, z0, cz - 1.05, old ? '#26292b' : '#2d3236')
    const y = floor + 0.76, d = desk(cab, { x: px * 0.7, w: old ? 1.7 : 1.9, y, front: cz - 0.36, back: cz - 0.84, top: floor + 1.03, topZ: cz - 1.01, floor, color: old ? '#3a3f42' : '#4b5459', panel: old ? '#1c1f21' : '#20262a' })
    const p = d.panel, q = d.top, o = px - px * 0.7
    if (old) {
      p.gauge(-0.52, 0, 0.082, { label: 'MAIN RES', unit: 'BAR', min: 0, max: 12, step: 2, value: [(st) => st.t.res * 0.069, (st) => st.t.pipe * 0.0465], rim: 'black' })
      p.gauge(-0.32, 0, 0.082, { label: 'BRAKE CYL', unit: 'BAR', min: 0, max: 6, step: 1, value: (st) => st.t.cyl * 0.069, rim: 'black' })
      p.gauge(-0.05, 0.01, 0.105, { label: 'SPEED', unit: 'MPH', min: 0, max: 140, step: 20, minor: 5, value: (st) => st.t.speed, rim: 'black' })
      p.gauge(0.2, 0, 0.082, { label: 'AMPS', unit: '×100', min: 0, max: 30, step: 5, minor: 1, value: (st) => st.t.load * 26, rim: 'black' })
      p.screen(0.5, 0.0, 0.3, 0.19, line, { px: 1150 })
      // Automatic warning system: sunflower disc and reset.
      p.lamp(-0.72, 0.05, 0.02, '#ffcf4a', (st) => st.t.aspect < 2 && st.t.signalAt < 900, 'AWS')
    } else {
      p.screen(o, 0.005, 0.38, 0.235, etcs, { px: 1250 })
      p.screen(o + 0.41, 0.005, 0.3, 0.22, systems, { px: 950 })
      p.gauge(o - 0.29, 0.03, 0.055, { label: 'PIPE', unit: 'BAR', min: 0, max: 10, step: 2, value: (st) => st.t.pipe * 0.0455, rim: 'black' })
      p.gauge(o - 0.42, 0.03, 0.055, { label: 'CYL', unit: 'BAR', min: 0, max: 6, step: 1, value: (st) => st.t.cyl * 0.069, rim: 'black' })
      doors(p, o - 0.36, -0.075, 0.08)
    }
    if (old) {
      q.plate(-0.42 + o, 0.02, 0.26, 0.36, '#262a2c')
      cab.lever('brake', q.stick(-0.42 + o, 0.05, 0.01), train({ len: 0.17, from: -0.6, to: 0.65, knob: 'pistol', color: '#16181a' }))
      q.label('BRAKE', -0.42 + o, 0.17, 0.013).label('OFF', -0.33 + o, 0.13, 0.009).label('FULL', -0.33 + o, -0.06, 0.009)
      q.plate(0.42 + o, 0.02, 0.26, 0.36, '#262a2c')
      cab.lever('throttle', q.stick(0.42 + o, 0.05, 0.01), throttle(t, { len: 0.17, from: 0.6, to: -0.65, knob: 'pistol', color: '#c9a21a' }))
      q.label('POWER', 0.42 + o, 0.17, 0.013)
      cab.lever('reverser', q.stick(0.63 + o, 0.05, 0.01), reverser({ len: 0.09, from: 0.45, to: -0.45, knob: 'ball', color: '#8c1f16' }))
      cab.lever('loco', q.stick(-0.62 + o, 0.05, 0.01), loco({ len: 0.11, from: -0.5, to: 0.5, knob: 'ball', color: '#3a5f9c' }))
      q.label('REV', 0.63 + o, 0.17, 0.011).label('LOCO', -0.62 + o, 0.17, 0.011)
      switches(q, -0.2 + o, 0.14, t, 0.062)
      doors(q, 0.18 + o, 0.12, 0.075)
    } else {
      // Wide armrest consoles either side of the driver.
      q.plate(-0.42 + o, 0.02, 0.28, 0.38, '#1e2327')
      q.plate(0.42 + o, 0.02, 0.28, 0.38, '#1e2327')
      cab.lever('throttle', q.stick(0.38 + o, 0.05, 0.01), throttle(t, { len: 0.15, from: 0.6, to: -0.65, knob: 'tee', color: '#16181a' }))
      cab.lever('dynamic', q.stick(-0.36 + o, 0.05, 0.01), dynamic(t, { len: 0.14, from: -0.55, to: 0.6, knob: 'bar', color: '#c9a21a', label: 'Regenerative brake' }))
      cab.lever('brake', q.stick(-0.48 + o, 0.05, 0.01), train({ len: 0.16, from: -0.55, to: 0.65, knob: 'tee', color: '#a31f16' }))
      cab.lever('reverser', q.stick(0.5 + o, 0.05, 0.01), reverser({ len: 0.08, from: 0.45, to: -0.45, knob: 'ball', color: '#8c1f16' }))
      cab.lever('loco', q.stick(-0.62 + o, 0.05, 0.01), loco({ len: 0.1, from: -0.5, to: 0.5, knob: 'ball', color: '#3a5f9c' }))
      q.label('POWER', 0.38 + o, 0.17, 0.012).label('REGEN', -0.36 + o, 0.17, 0.011).label('BRAKE', -0.48 + o, 0.17, 0.011).label('REV', 0.5 + o, 0.17, 0.011).label('LOCO', -0.62 + o, 0.17, 0.011)
      switches(q, -0.17 + o, 0.14, t, 0.062)
      q.plate(0.02 + o, -0.06, 0.3, 0.2, '#e9e6da', 0.004)
    }
    q.button(0.2 + o, -0.02, { ...HORN, legend: 'HORN', color: '#d8d4c6', w: 0.036, round: true })
    q.button(-0.2 + o, -0.02, { ...ALERT, legend: old ? 'DSD' : 'SIFA', w: 0.036, round: true })
    emergency(q, 0.75 + (old ? 0 : 0.02), -0.04, 0.05)
    timetable(cab, cab.board(px - 0.0, floor + 0.782, cz - 0.52, 0, -1.35), 0, 0, 0.13, 0.17)
    seat(cab, px, floor, cz + 0.14, { color: old ? '#24405c' : '#23282e' })
    seat(cab, old ? -0.8 : -px - 0.45, floor, cz + 0.55, { color: old ? '#24405c' : '#23282e', arms: false })
    tag(cab.board(px + 0.45, (y1 + (old ? 3.42 : 3.6)) / 2 + 0.005, z1 + 0.025), (old ? '43 ' : '') + c.number + '\nMAX ' + Math.round(t.vmax * (t.units === 'mph' ? 0.6214 : 1)) + ' ' + t.units, 0, 0, 0.18, 0.075)
    for (const e of [-1, 1]) cab.box('plastic', '#23272a', 0.6, 0.2, 0.01, px * 0.5 + e * 0.42, y1 - 0.02, z1 + 0.1, 0, -0.7)
  },

  // --- High-speed cockpits ---
  bullet(cab, t, c, k) {
    const { floor, z: cz } = k, low = k.low, hw = low ? 1.24 : 1.24
    const z0 = low ? -7.6 : -11.1, y0 = low ? 2.56 : 2.34, z1 = low ? -5.75 : -8.7, y1 = low ? 3.3 : 3.4
    room(cab, {
      hw, floor, roof: low ? 3.36 : 3.5, z0, y0, z1, y1, zb: cz + 1.05, px: 0, cz, wall: low ? '#d9dad3' : '#d6d9db', ceiling: '#e6e6e0', pillar: 0.09, doorX: 0, eye: low ? 1.24 : 1.26, day: 1.3,
      front: [low ? [[-0.98, 0.12], [0.98, 0.12], [1.02, 1.0], [0.86, 1.86], [-0.86, 1.86], [-1.02, 1.0]] : [[-0.94, 0.12], [0.94, 0.12], [1.02, 1.3], [0.84, 2.5], [-0.84, 2.5], [-1.02, 1.3]]],
      wipers: [{ x: low ? 0.0 : 0.25, y: 0.02, len: low ? 1.5 : 1.7, from: 0.62, to: -0.62 }],
      side: low ? [[[-5.55, 2.4], [-4.75, 2.34], [-4.75, 2.86], [-5.3, 2.92]]] : [[[-9.0, 2.3], [-7.4, 2.22], [-7.4, 2.92], [-8.4, 2.94]]],
    })
    // Long dark dash to the foot of the glass.
    cab.box('matte', '#1d2124', hw * 2, 0.03, cz - 1.0 - z0, 0, y0 - 0.02, (cz - 1.0 + z0) / 2, 0, low ? 0.0 : 0.0)
    const y = floor + (low ? 0.72 : 0.74), d = desk(cab, { w: 2.1, y, front: cz - 0.36, back: cz - 0.84, top: floor + (low ? 0.97 : 1.0), topZ: cz - 1.0, floor, color: low ? '#5d666b' : '#59636a', panel: '#1d2225' })
    const p = d.panel, q = d.top
    p.screen(0, 0.0, 0.36, 0.225, etcs, { px: 1300 })
    p.screen(0.38, 0.0, 0.3, 0.215, systems, { px: 950 })
    p.screen(-0.38, 0.0, 0.3, 0.215, line, { px: 950 })
    if (low) p.gauge(0.65, 0.02, 0.07, { label: 'PRESSURE', unit: 'kPa', min: 0, max: 1000, step: 200, value: [(st) => st.t.res * 6.9, (st) => st.t.cyl * 6.9], rim: 'black' })
    else p.gauge(0.65, 0.02, 0.07, { label: 'BRAKE', unit: 'BAR', min: 0, max: 10, step: 2, value: [(st) => st.t.pipe * 0.0455, (st) => st.t.cyl * 0.069], rim: 'black' })
    doors(p, -0.66, 0.03, 0.09)
    q.plate(0.42, 0.02, 0.3, 0.38, '#22282b')
    q.plate(-0.42, 0.02, 0.3, 0.38, '#22282b')
    if (low) {
      // Shinkansen layout: brake on the left, power on the right.
      cab.lever('brake', q.stick(-0.42, 0.04, 0.01, 'side'), { ...train({ label: 'Brake' }), steps: 8, len: 0.17, from: -0.75, to: 0.75, knob: 'grip', color: '#16181a', say: (v) => (v ? 'Step ' + Math.round(v * 8) : 'Release'), write: (st, v) => ((st.c.dynamic = clamp(v * 1.6)), (st.c.brake = clamp((v - 0.45) / 0.55)), v && (st.c.throttle = 0)), read: (st) => (st.c.brake ? 0.45 + st.c.brake * 0.55 : st.c.dynamic / 1.6) })
      cab.lever('throttle', q.stick(0.42, 0.04, 0.01), throttle(t, { len: 0.17, from: 0.7, to: -0.7, knob: 'grip', color: '#16181a' }))
      q.label('BRAKE', -0.42, 0.18, 0.014).label('POWER', 0.42, 0.18, 0.014)
    } else {
      cab.lever('master', q.stick(0.42, 0.04, 0.01), master(t, { len: 0.17, from: 0.75, to: -0.75, knob: 'tee', color: '#16181a' }))
      cab.lever('brake', q.stick(-0.42, 0.04, 0.01), train({ len: 0.15, from: -0.6, to: 0.65, knob: 'tee', color: '#a31f16' }))
      q.label('POWER', 0.42, 0.18, 0.013).label('COAST', 0.52, 0.04, 0.01).label('BRAKE', 0.42, -0.14, 0.013).label('AIR BRAKE', -0.42, 0.18, 0.012)
    }
    cab.lever('reverser', q.stick(0.66, 0.05, 0.01), reverser({ len: 0.08, from: 0.45, to: -0.45, knob: 'ball', color: '#8c1f16' }))
    q.label('F / N / R', 0.66, 0.15, 0.011)
    switches(q, -0.13, 0.15, t, 0.064)
    q.button(0.17, -0.03, { ...HORN, legend: 'HORN', color: '#d8d4c6', w: 0.036, round: true })
    q.button(-0.17, -0.03, { ...ALERT, legend: 'CONFIRM', w: 0.036, round: true })
    emergency(q, -0.68, 0.03, 0.05)
    timetable(cab, cab.board(0, floor + (low ? 0.742 : 0.762), cz - 0.52, 0, -1.4), 0, 0, 0.13, 0.17)
    // The conductor's watch slot, a small Japanese ritual.
    if (low) q.art(0.27, 0.08, 0.055, 0.055, (x, w) => {
      x.fillStyle = '#f4f1e6'; x.beginPath(); x.arc(w / 2, w / 2, w / 2, 0, 7); x.fill()
      x.strokeStyle = '#16181a'; x.lineWidth = w * 0.03
      for (let i = 0; i < 12; i++) { const a = (i * Math.PI) / 6; x.beginPath(); x.moveTo(w / 2 + Math.cos(a) * w * 0.38, w / 2 + Math.sin(a) * w * 0.38); x.lineTo(w / 2 + Math.cos(a) * w * 0.46, w / 2 + Math.sin(a) * w * 0.46); x.stroke() }
      x.beginPath(); x.moveTo(w / 2, w / 2); x.lineTo(w * 0.72, w * 0.36); x.moveTo(w / 2, w / 2); x.lineTo(w * 0.36, w * 0.2); x.stroke()
    })
    seat(cab, 0, floor, cz + 0.14, { color: low ? '#23457a' : '#23282e' })
    seat(cab, 0.82, floor, cz + 0.72, { color: low ? '#23457a' : '#23282e', arms: false })
    tag(cab.board(-0.62, floor + 1.34, zEnd(cz), Math.PI), t.name.toUpperCase() + '\nMAX ' + t.vmax + ' km/h', 0, 0, 0.26, 0.09)
  },

  // --- Subway cab ---
  metro(cab, t, c, k) {
    const { floor, z: cz } = k, hw = 1.36, px = 0.66 * k.side, wall = '#8f9aa0'
    room(cab, {
      hw, floor, roof: 3.3, z0: -9.0, y0: 2.0, z1: -8.98, y1: 3.12, zb: -7.0, px, cz, wall, low: '#6f7a80', ceiling: '#c5caca', pillar: 0.03, doorX: 0, eye: 1.4, day: 1.05,
      front: [[[0.38, 0.0], [1.27, 0.0], [1.27, 1.04], [0.38, 1.04]], [[-0.38, 0.0], [-0.38, 1.04], [-1.27, 1.04], [-1.27, 0.0]], [[-0.24, 0.02], [0.24, 0.02], [0.24, 1.0], [-0.24, 1.0]]],
      wipers: [{ x: 0.82, y: 1.02, len: 0.86, from: Math.PI - 0.42, to: Math.PI + 0.42 }, { x: -0.82, y: 1.02, len: 0.86, from: Math.PI - 0.42, to: Math.PI + 0.42 }],
      side: [[[-8.62, 2.0], [-7.75, 2.0], [-7.75, 2.86], [-8.62, 2.86]]],
    })
    // Storm door outline between the windows.
    for (const e of [-1, 1]) cab.box('brushed', '#9ba1a4', 0.03, 1.9, 0.03, e * 0.33, floor + 0.97, -8.94)
    cab.tube('metal', '#c4c8ca', 0.012, 0.12, 0.22, floor + 0.78, -8.92, 0, 0, Math.PI / 2)
    const y = floor + 0.92, d = desk(cab, { x: px + 0.02, w: 1.28, y, front: cz - 0.4, back: cz - 0.74, top: floor + 1.12, topZ: cz - 0.86, floor, color: '#4a5358', panel: '#1d2225' })
    const p = d.panel, q = d.top
    p.screen(-0.36, 0, 0.24, 0.16, line, { px: 1200 })
    p.gauge(-0.13, 0.0, 0.07, { label: 'AIR', unit: 'PSI', min: 0, max: 160, step: 20, value: [(st) => st.t.res, (st) => st.t.cyl], rim: 'black' })
    p.gauge(0.05, 0.0, 0.078, { label: 'SPEED', unit: 'MPH', min: 0, max: 60, step: 10, minor: 2, value: (st) => st.t.speed, rim: 'black' })
    p.screen(0.31, 0.02, 0.2, 0.13, doorView, { px: 800 })
    p.lamp(0.47, 0.05, 0.011, '#3fdc7c', (st) => !st.t.doors, 'DOORS')
    p.lamp(0.52, 0.05, 0.011, '#ff4b38', (st) => !!st.t.penalty, 'TRIP')
    q.plate(-0.33, 0.0, 0.3, 0.27, '#22282b')
    cab.lever('master', q.stick(-0.36, 0.03, 0.01), master(t, { len: 0.15, from: 0.75, to: -0.75, knob: 'tee', color: '#16181a' }))
    q.label('POWER', -0.27, 0.11, 0.011).label('COAST', -0.27, 0.03, 0.01).label('BRAKE', -0.27, -0.06, 0.011)
    cab.lever('reverser', q.stick(-0.1, 0.05, 0.01), reverser({ len: 0.08, from: 0.45, to: -0.45, knob: 'ball', color: '#8c1f16' }))
    q.label('F / N / R', -0.1, -0.05, 0.01)
    switches(q, 0.03, 0.06, t, 0.056)
    q.button(0.06, -0.07, { ...HORN, legend: 'HORN', color: '#d8d4c6', w: 0.034, round: true })
    q.button(0.16, -0.07, { ...ALERT, legend: 'ALERTER', w: 0.034, round: true })
    doors(q, 0.36, 0.05, 0.075)
    emergency(q, 0.5, -0.05, 0.045)
    // Folding seat and the door to the platform.
    seat(cab, px, floor + 0.2, cz + 0.2, { color: '#2a3036', arms: false, back: 0.4 })
    timetable(cab, cab.board(k.side * (hw - 0.09), floor + 1.3, cz - 0.62, (-k.side * Math.PI) / 2 + 0.6 * k.side), 0, 0)
    tag(cab.board(-0.8, 3.2, -8.95), 'STAND CLEAR OF THE CLOSING DOORS\nNEXT STOPS ON THE HOUR', 0, 0, 0.6, 0.09, '#17191b', '#f4f3ec')
    for (let i = 0; i < 2; i++) cab.box('paint', '#5b666c', 0.42, 0.62, 0.16, -1.1, floor + 0.55 + i * 0.75, -7.2)
  },

  footplate: steamCab,
}
const zEnd = (cz) => cz + 1.02

/** Flame bed seen through the open firehole. */
function flames(strength) {
  return new T.ShaderMaterial({
    uniforms: { time: air.time, heat: strength },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 vUv; uniform float time, heat;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main(){ vec2 p = vUv * vec2(5.0, 3.0); float f = n(p + vec2(0.0, -time * 2.6)) * 0.55 + n(p * 2.3 + vec2(1.7, -time * 4.4)) * 0.3 + n(p * 5.0 + vec2(0.0, -time * 7.0)) * 0.15;
        float bed = smoothstep(0.34, 0.1, vUv.y + (n(p * 4.0) - 0.5) * 0.16), k = f * (1.35 - vUv.y * 0.7) * (0.4 + heat);
        vec3 c = mix(vec3(0.5, 0.03, 0.0), vec3(1.0, 0.36, 0.05), smoothstep(0.2, 0.5, k)); c = mix(c, vec3(1.0, 0.82, 0.42), smoothstep(0.5, 0.95, k));
        c = mix(c * (0.7 + k * 2.4), vec3(1.0, 0.45, 0.12) * (0.7 + n(p * 6.0 + time * 0.4) * 1.6), bed); gl_FragColor = vec4(c * (0.35 + heat) * 1.7, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
}
const CABS = {
  pacific: { c0: 4.85, c1: 6.85, hw: 1.4, eave: 3.46, top: 3.92, axis: 2.62, r: 0.84, win: [[0.18, 2.6, 0.55, 0.7], [0.86, 2.6, 0.62, 0.7]], spec: [1.12, 3.02, 0.22, 0.38], hole: 0.92, seat: 1.14, eye: 1.5 },
  mallet: { c0: 10.5, c1: 12.8, hw: 1.68, eave: 4.3, top: 4.72, axis: 3.45, r: 1.0, win: [[0.22, 3.2, 0.8, 0.9], [1.12, 3.2, 0.9, 0.9]], spec: [1.42, 3.82, 0.2, 0.4], hole: 0.78, seat: 1.42, eye: 1.52 },
  tank: { c0: 1.73, c1: 3.83, hw: 1.2, eave: 3.05, top: 3.52, axis: 2.2, r: 0.66, win: [[0.3, 2.3, 0.86, 0.72]], spec: [0.86, 2.86, 0.23, 0.25], hole: 0.72, seat: 0.84, eye: 1.46 },
}
function steamCab(cab, t, c, k) {
  const { floor, side: S } = k, s = CABS[t.body.plan], { c0, c1, hw, r, axis } = s, L = c1 - c0, px = s.seat * S, green = '#' + new T.Color(t.body.plan === 'mallet' ? '#3f4a40' : c.body).lerp(new T.Color('#4a4438'), 0.62).multiplyScalar(0.72).getHexString(), back = '#211e1c'
  // Sheet-steel cab, open behind.
  const front = [[-hw, floor], [hw, floor], [hw, s.eave], [hw * 0.7, s.top - 0.1], [0, s.top], [-hw * 0.7, s.top - 0.1], [-hw, s.eave]], [sx, sy, sw, sh] = s.spec
  const oval = (e) => Array.from({ length: 64 }, (_, i) => [e * sx + Math.cos((i / 64) * Math.PI * 2) * sw, sy + Math.sin((i / 64) * Math.PI * 2) * sh])
  const F = at(0, 0, c0 + 0.05)
  cab.sheet('paint', green, front, [oval(1), oval(-1)], F, 0.04)
  for (const e of [-1, 1]) cab.window(oval(e), F, { frame: 0.012, color: '#8f733f', seal: 'metal', wiper: e === S ? { x: e * sx, y: sy + sh, len: sh * 1.8, from: Math.PI - 0.4, to: Math.PI + 0.4 } : null })
  for (const e of [-1, 1]) {
    const M = at(e * hw, 0, 0, (-e * Math.PI) / 2), map = (p) => p.map(([z, y]) => [e * z, y])
    const holes = s.win.map(([a, y, w, h]) => [[c0 + a, y], [c0 + a + w, y], [c0 + a + w, y + h], [c0 + a, y + h]])
    cab.sheet('paint', green, map([[c1 - (t.body.plan === 'pacific' ? 0.35 : 0), floor], [c0, floor], [c0, s.eave], [c1, s.eave], [c1 - (t.body.plan === 'pacific' ? 0.2 : 0), s.eave - 0.12]]), holes.map(map), M, 0.03)
    // Wooden armrest and beading round the side windows.
    for (const h of holes) {
      cab.box('wood', '#c9925c', 0.09, 0.035, h[1][0] - h[0][0] + 0.06, e * (hw - 0.02), h[0][1] - 0.01, (h[0][0] + h[1][0]) / 2)
      const p = h.map(([z, y]) => [e * (hw - 0.02), y, z])
      p.forEach((a, i) => cab.rod('metal', '#8f733f', a, p[(i + 1) % 4], 0.008, 6))
    }
    cab.rod('metal', '#c4c8ca', [e * (hw + 0.02), floor - 0.4, c1 - 0.04], [e * (hw + 0.02), s.win[0][1], c1 - 0.04], 0.016)
  }
  const n = 9, arc = Array.from({ length: n + 1 }, (_, i) => { const x = -hw + (i / n) * hw * 2; return [x, s.top - (s.top - s.eave) * Math.abs(x / hw) ** 2.3] })
  for (let i = 0; i < n; i++) {
    const [x0, ya] = arc[i], [x1, yb] = arc[i + 1]
    cab.box('paint', '#d8d2bd', Math.hypot(x1 - x0, yb - ya) + 0.01, 0.025, L + 0.3, (x0 + x1) / 2, (ya + yb) / 2 + 0.01, (c0 + c1) / 2 + 0.1, 0, 0, Math.atan2(yb - ya, x1 - x0))
  }
  for (const z of [c0 + 0.5, c1 - 0.3]) for (let i = 0; i < n; i++) cab.rod('paint', '#a9a38f', [arc[i][0], arc[i][1] - 0.02, z], [arc[i + 1][0], arc[i + 1][1] - 0.02, z], 0.016, 6)
  // Plank floor.
  for (let i = 0; i < 9; i++) cab.box('wood', i % 2 ? '#d9b48a' : '#c49c70', (hw * 2) / 9 - 0.008, 0.05, L + 0.35, -hw + ((i + 0.5) * hw * 2) / 9, floor - 0.02, (c0 + c1) / 2 + 0.15)

  // --- Backhead ---
  const bz = c0 + 0.42, by = floor + s.hole, plate = [], N = 72
  for (let i = 0; i <= N; i++) {
    const a = -0.25 + (i / N) * (Math.PI + 0.5)
    plate.push([Math.cos(a) * r, axis + Math.sin(a) * r])
  }
  plate.push([-r * 0.82, floor + 0.05], [r * 0.82, floor + 0.05])
  const hr = 0.2, hole = Array.from({ length: 56 }, (_, i) => [Math.cos((i / 56) * Math.PI * 2) * hr * 1.35, by + Math.sin((i / 56) * Math.PI * 2) * hr])
  cab.sheet('matte', back, plate, [hole], at(0, 0, bz), 0.42)
  for (let i = 0; i < plate.length - 2; i += 2) cab.kit.of(finish('metal')).add(shape.ball(8, 6), at(plate[i][0] * 0.95, axis + (plate[i][1] - axis) * 0.95, bz + 0.004, 0, 0, 0, 0.026), { color: [0.16, 0.16, 0.16] })
  cab.add('metal', '#5a5c5c', keep('in-firering', () => new T.TorusGeometry(hr * 1.02, 0.028, 18, 72).scale(1.35, 1, 1)), at(0, by, bz + 0.01))
  const heat = { value: 0.8 }
  const fire = new T.Mesh(new T.PlaneGeometry(1.1, 0.75), flames(heat))
  fire.position.set(0, by + 0.04, bz - 0.4)
  cab.group.add(fire)
  // Two sliding fire doors.
  const doorsM = [-1, 1].map((e) => {
    const m = new T.Mesh(keep('in-firedoor', () => new T.CylinderGeometry(0.5, 0.5, 1, 64, 1).rotateX(Math.PI / 2)), lit(new T.MeshStandardMaterial({ color: 0x35302c, roughness: 0.55, metalness: 0.7 })))
    m.scale.set(hr * 1.5, hr * 2.15, 0.03)
    m.position.set(0, by, bz + 0.03 + (e > 0 ? 0.012 : 0))
    cab.group.add(m)
    return [m, e]
  })
  for (const q of [-1, 1]) cab.box('metal', '#4d4f50', hr * 5.4, 0.03, 0.05, 0, by + q * (hr * 1.12), bz + 0.035)
  cab.lever('firedoor', at(hr * 1.9 * -S, by + 0.16, bz + 0.06, S > 0 ? Math.PI / 2 : -Math.PI / 2), { label: 'Fire door', len: 0.3, from: -0.35, to: 0.35, steps: 1, knob: 'ball', color: '#b9bcbd', say: (v) => (v > 0.5 ? 'Open' : 'Closed'), read: (st) => +st.c.firedoor, write: (st, v) => (st.c.firedoor = v > 0.5) })

  // --- Regulator across the backhead ---
  const ry = axis + r * 0.42, board = cab.board(0, axis, bz)
  cab.tube('metal', '#8f733f', 0.075, 0.09, 0, ry, bz + 0.05, 0, Math.PI / 2, 0, 24)
  cab.lever('regulator', at(0, ry, bz + 0.11, -Math.PI / 2, 0, 0), { label: 'Regulator', len: r * 0.62, from: (S > 0 ? -1 : 1) * 2.5, to: (S > 0 ? -1 : 1) * 1.1, knob: 'grip', color: '#8c1f16', thick: 0.014, say: (v) => (v < 0.02 ? 'Shut' : percent(v)), ...bind('regulator') })
  // Pressure, brake and steam-chest dials on brass.
  board.gauge(0, r * 0.76, 0.085, { z: 0.05, label: 'BOILER', unit: 'LB / SQ IN', min: 0, max: t.boiler > 250 ? 350 : t.boiler > 200 ? 280 : 200, step: t.boiler > 250 ? 50 : 40, minor: 10, value: (st) => st.d.steam.pressure, rim: 'brass', face: '#efe9d6', ink: '#1b1c1b', needle: '#17191b', band: [[t.boiler, t.boiler > 250 ? 350 : t.boiler > 200 ? 280 : 200, '#c5281c']] })
  const gx = S * (r * 0.56), gy = r * 0.66
  board.gauge(gx, gy, 0.068, { z: 0.05, label: 'STEAM CHEST', min: 0, max: t.boiler > 250 ? 350 : t.boiler > 200 ? 280 : 200, step: t.boiler > 250 ? 50 : 40, value: (st) => st.d.steam.chest * st.t.boiler, rim: 'brass', face: '#efe9d6', ink: '#1b1c1b', needle: '#17191b' })
  const bg = cab.board(px * 0.92, sy - sh - 0.2, c0 + 0.12, 0, 0)
  bg.gauge(0.0, 0.03, 0.07, { z: 0.02, label: t.region === 'United States' ? 'PIPE / CYL' : 'VACUUM / CYL', min: 0, max: 120, step: 20, value: [(st) => st.t.pipe, (st) => st.t.cyl], rim: 'brass', face: '#efe9d6', ink: '#1b1c1b', needle: '#17191b' })
  // Speed indicator above the driver's window.
  const sg = cab.board(px * 0.8, Math.min(s.eave - 0.04, sy + sh + 0.14), c0 + 0.1, 0, 0.25)
  sg.gauge(0, 0, 0.075, { z: 0.02, label: 'SPEED', unit: 'MPH', min: 0, max: t.vmax > 120 ? 100 : 60, step: t.vmax > 120 ? 20 : 10, minor: t.vmax > 120 ? 5 : 2, value: (st) => st.t.speed, rim: 'brass', face: '#101213', ink: '#f1f1ea' })
  // Gauge glasses with live water.
  const glasses = [-1, 1].map((e) => {
    const x = e * r * 0.36, y0 = axis + 0.0, h = 0.27
    for (const y of [y0 - 0.02, y0 + h + 0.02]) cab.tube('metal', '#8f733f', 0.022, 0.05, x, y, bz + 0.06), cab.tube('metal', '#8f733f', 0.013, 0.07, x, y, bz + 0.03, 0, Math.PI / 2)
    cab.box('plastic', '#e8e6da', 0.045, h, 0.004, x, y0 + h / 2, bz + 0.035)
    for (let i = 0; i < 5; i++) cab.box('plastic', '#17191b', 0.045, 0.008, 0.005, x, y0 + (h * (i + 0.5)) / 5, bz + 0.036, 0, 0, 0.6)
    const w = new T.Mesh(keep('in-water', () => new T.CylinderGeometry(0.0085, 0.0085, 1, 12).translate(0, 0.5, 0)), lit(new T.MeshStandardMaterial({ color: 0x2c6f86, roughness: 0.1, emissive: 0x0c2c38 })))
    w.position.set(x, y0, bz + 0.06)
    cab.group.add(w)
    const g = new T.Mesh(keep('in-tubeglass', () => new T.CylinderGeometry(0.013, 0.013, 1, 14, 1, true)), new T.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, roughness: 0.05 }))
    g.position.set(x, y0 + h / 2, bz + 0.06)
    g.scale.y = h
    cab.group.add(g)
    return [w, h]
  })
  // Valve wheels: blower and injector.
  cab.wheel('blower', at(-S * r * 0.62, axis + r * 0.12, bz + 0.09), { label: 'Blower', r: 0.05, color: '#2f6b46', say: (v) => (v < 0.03 ? 'Shut' : percent(v)), ...bind('blower') })
  cab.wheel('injector', at(S * r * 0.68, axis - r * 0.02, bz + 0.09), { label: 'Injector', r: 0.055, color: '#2a5f9c', steps: 1, say: (v) => (v > 0.5 ? 'Feeding water' : 'Shut'), read: (st) => +st.c.injector, write: (st, v) => (st.c.injector = v > 0.5) })
  board.m = board.m.clone().multiply(at(0, 0, 0.004))
  const brass = (text, x, y, w = 0.1) => tag(board, text, x, y, w, 0.022, '#80693c', '#1b1208', 0.002)
  brass('BLOWER', -S * r * 0.62, 0.12 * r - 0.08)
  brass('INJECTOR', S * r * 0.68, -0.02 * r - 0.085)
  brass(t.name.toUpperCase(), 0, r * 0.2 - 0.16, 0.24)
  // Copper pipe runs.
  const P = (p, w = 0.013) => cab.pipe('metal', '#84563f', p, w)
  for (const e of [-1, 1]) {
    P([[e * r * 0.36, axis + 0.3, bz + 0.03], [e * r * 0.36, axis + r * 0.55, bz + 0.05], [e * r * 0.1, axis + r * 0.62, bz + 0.05]])
    P([[e * r * 0.66, axis + r * 0.1, bz + 0.05], [e * r * 0.8, axis - r * 0.1, bz + 0.05], [e * r * 0.86, floor + 0.4, bz + 0.05], [e * r * 0.86, floor + 0.05, bz + 0.05]], 0.018)
    P([[e * r * 0.5, axis + r * 0.35, bz + 0.05], [e * r * 0.62, axis + r * 0.14, bz + 0.05]], 0.011)
  }
  P([[0, axis + r * 0.76 - 0.09, bz + 0.03], [0, axis + r * 0.55, bz + 0.03]], 0.009)
  P([[px * 0.92, sy - sh - 0.1, c0 + 0.1], [px * 0.92, floor + 0.1, c0 + 0.1]], 0.014)
  // Manifold over the firebox.
  cab.tube('metal', '#8f733f', 0.035, r * 1.1, 0, axis + r * 0.98, bz - 0.02, 0, 0, Math.PI / 2, 18)

  // --- Driver's own controls ---
  const dz = k.z - 0.52, dx = S * (hw - 0.2)
  cab.box('paint', back, 0.2, 0.74, 0.14, dx, floor + 0.37, dz)
  // Screw reverser: full forward gear to full reverse.
  cab.wheel('reverser', at(dx - S * 0.02, floor + 0.86, dz + 0.1), {
    label: 'Reverser and cutoff', r: 0.12, finish: 'metal', color: '#c4c8ca', crank: true, from: Math.PI * 2.5, to: -Math.PI * 2.5, min: -0.75, max: 0.75, rest: 0,
    say: (v) => (Math.abs(v) < 0.04 ? 'Mid gear' : percent(Math.abs(v)) + (v > 0 ? ' forward' : ' reverse')),
    read: (st) => (st.c.reverser ? st.c.reverser * st.c.cutoff : 0), write: (st, v) => st.act('gear', true, v),
  })
  const rs = cab.board(dx, floor + 1.03, dz + 0.06, 0, -0.5)
  rs.plate(0, 0, 0.16, 0.05, '#8f733f', 0.008, 'metal')
  rs.screen(0, 0, 0.13, 0.03, (x, w, h, st) => {
    x.fillStyle = '#efe9d6'
    x.fillRect(0, 0, w, h)
    const X = (v) => w / 2 + (v / 0.8) * w * 0.48
    x.fillStyle = '#17191b'
    for (let i = -7; i <= 7; i++) x.fillRect(X(i / 10) - 1, 0, 2, h * (i % 5 ? 0.35 : 0.6))
    x.fillStyle = '#c5281c'
    x.fillRect(X(st.c.reverser * st.c.cutoff) - 3, 0, 6, h)
  }, { paper: true })
  // Brake valve and locomotive steam brake.
  const vx = px - S * 0.36, vy = floor + (t.body.plan === 'tank' ? 0.98 : 1.06)
  cab.box('paint', back, 0.1, vy - floor, 0.1, vx, (vy + floor) / 2, c0 + 0.62)
  cab.tube('metal', '#8f733f', 0.055, 0.1, vx, vy, c0 + 0.62)
  cab.lever('brake', cab.board(vx, vy + 0.05, c0 + 0.62).stick(0, 0, 0, 'side'), train({ len: 0.24, from: -0.95, to: 0.8, knob: 'ball', arm: '#8f733f', color: '#16181a', thick: 0.012, slot: false }))
  cab.lever('loco', cab.board(vx, vy - 0.12, c0 + 0.66).stick(0, 0, 0, 'side'), loco({ slot: false, label: 'Engine brake', len: 0.19, from: -0.8, to: 0.7, knob: 'ball', arm: '#8f733f', color: '#3a5f9c' }))
  cab.lever('cocks', at(px + S * 0.1, floor + 0.02, c0 + 0.62), { label: 'Cylinder cocks', len: 0.4, from: -0.3, to: 0.35, steps: 1, knob: 'ball', color: '#2f6b46', say: (v) => (v > 0.5 ? 'Open' : 'Shut'), read: (st) => +st.c.cocks, write: (st, v) => (st.c.cocks = v > 0.5) })
  cab.lever('sand', at(px - S * 0.16, floor + 0.02, c0 + 0.6), { label: 'Sanders', len: 0.36, from: -0.3, to: 0.35, steps: 1, knob: 'ball', color: '#c9a21a', say: (v) => (v > 0.5 ? 'On' : 'Off'), read: (st) => +st.c.sand, write: (st, v) => (st.c.sand = v > 0.5) })
  // Whistle cord along the roof.
  cab.rod('soft', '#7a5a36', [-hw * 0.7, s.eave + 0.08, k.z - 0.35], [hw * 0.7, s.eave + 0.08, k.z - 0.35], 0.006)
  cab.lever('horn', at(px * 0.72, s.eave + 0.08, k.z - 0.35, 0, Math.PI), { label: 'Whistle', len: 0.3, from: 0, to: 0.4, knob: 'ring', arm: '#8a6a40', spring: true, say: () => 'Pull', read: (st) => +st.c.horn, write: (st, v) => st.act('horn', v > 0.2, v) })
  // Small lamp, wiper and door panel in reach.
  const panel = cab.board(S * (hw - 0.03), s.win[0][1] - 0.16, k.z - 0.35, (-S * Math.PI) / 2, 0)
  panel.plate(0, 0, 0.44, 0.12, '#26221c')
  switches(panel, -0.18, 0.015, t, 0.056)
  if (!t.freight || t.mixed) doors(panel, 0.15, 0.015, 0.07)
  timetable(cab, cab.board(-S * 0.0, s.eave - 0.02, c0 + 0.2, 0, 0.35), S * r * 0.62, 0.02, 0.13, 0.17)
  // Coal shovel and a heap on the footplate.
  const coal = [-S * hw * 0.55, floor + 0.02, c1 - 0.25]
  cab.add('coal', '#ffffff', keep('in-heap', () => {
    const g = new T.IcosahedronGeometry(0.5, 4), p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const j = 0.84 + 0.3 * Math.abs(Math.sin(p.getX(i) * 31 + p.getZ(i) * 17 + p.getY(i) * 23))
      p.setXYZ(i, p.getX(i) * j, Math.max(0, p.getY(i) * j), p.getZ(i) * j)
    }
    g.computeVertexNormals()
    return g
  }), at(...coal, 0, 0, 0, 0.85, 0.62, 0.62))
  const shovel = new T.Group(), sm = new T.Mesh(keep('in-shovel', () => {
    const kit = cabGeometry()
    kit.rod([0, 0.04, 0], [0, 0.18, 0.72], 0.016, { color: hex('#9c6b3c') }, 12)
    kit.box(0.13, 0.03, 0.03, 0, 0.19, 0.74, { color: hex('#9c6b3c') })
    kit.box(0.26, 0.012, 0.34, 0, 0.02, -0.16, { color: hex('#8b9093') })
    for (const e of [-1, 1]) kit.box(0.012, 0.06, 0.32, e * 0.13, 0.045, -0.15, { color: hex('#8b9093') })
    return kit.geometry()
  }), finish('brushed'))
  sm.castShadow = true
  shovel.add(sm)
  const lump = new T.Mesh(keep('in-lump', () => new T.IcosahedronGeometry(0.1, 1).scale(1.1, 0.6, 1.3)), finish('coal'))
  lump.position.set(0, 0.06, -0.16)
  shovel.add(lump)
  const rest = [coal[0] + S * 0.42, floor + 0.05, c1 - 0.62]
  shovel.position.set(...rest)
  shovel.rotation.set(0, S * 0.5, 0)
  cab.group.add(shovel)
  cab.control({ id: 'shovel', type: 'item', label: 'Shovel coal', node: shovel, base: at(...rest), grip: at(rest[0], rest[1] + 0.12, rest[2] + 0.2), reach: 0.22, say: () => 'Fire: ' + percent(clamp(cab.coal ?? 0.7)), press: (st, down) => down && st.act('shovel', true) })
  seat(cab, px, floor + 0.12, k.z + 0.1, { color: '#5b3a22', arms: false, back: 0.3, base: 'post' })
  seat(cab, -px, floor + 0.12, k.z + 0.1, { color: '#5b3a22', arms: false, back: 0.3 })
  // Tea can on the warming shelf.
  cab.box('metal', '#3a3c3c', 0.36, 0.015, 0.14, 0, by + hr + 0.12, bz + 0.07)
  cab.tube('paint', '#2a5f9c', 0.045, 0.11, -0.08, by + hr + 0.18, bz + 0.08, 0, 0, 0, 24)
  cab.tube('metal', '#c4c8ca', 0.03, 0.02, -0.08, by + hr + 0.243, bz + 0.08, 0, 0, 0, 20)

  cab.eye = [px, floor + s.eye, k.z]
  cab.half = hw
  cab.sill = S
  cab.bounds = { x: hw - 0.25, z0: bz + 0.3, z1: c1 + 0.2, floor }
  cab.space = [[-hw, floor, c0], [hw, s.eave + 0.2, c1 + 0.4]]
  cab.dome = [px * 0.4, s.eave, k.z]
  cab.toss = 0
  cab.furnace = { heat: 0, at: [0, by, bz + 0.05] }
  let open = 0
  cab.extra = (st, dt) => {
    const fire1 = st.d.steam
    cab.coal = fire1.coal
    cab.toss = Math.max(0, cab.toss - dt * 0.85)
    const u = 1 - cab.toss
    const wide = st.c.firedoor || (cab.toss > 0.15 && cab.toss < 0.8) ? 1 : 0
    open += clamp(wide - open, -dt * 5, dt * 5)
    for (const [m, e] of doorsM) m.position.x = e * (hr * 0.72 + open * hr * 1.35)
    heat.value = fire1.heat * (0.9 + 0.1 * Math.sin(air.time.value * 9))
    cab.furnace.heat = (0.03 + open * 0.97) * fire1.heat * (0.86 + 0.14 * Math.sin(air.time.value * 11 + Math.sin(air.time.value * 7) * 2))
    for (const [w, h] of glasses) w.scale.y = Math.max(0.01, h * clamp(fire1.water + Math.sin(air.time.value * 3) * 0.006 * Math.min(1, st.t.speed / 20)))
    lump.visible = cab.toss <= 0 || (u > 0.1 && u < 0.55)
    if (cab.toss > 0) {
      // Scoop, swing to the fire hole, tip, and return.
      const a = clamp(u / 0.5), b = clamp((u - 0.62) / 0.38), q = (a * a * (3 - 2 * a)) * (1 - b * b * (3 - 2 * b))
      shovel.position.set(rest[0] * (1 - q), rest[1] + (by - rest[1] - 0.05) * q, rest[2] + (bz + 0.22 - rest[2]) * q)
      shovel.rotation.set(u > 0.46 && u < 0.6 ? 0.45 : 0, S * 0.5 * (1 - q), 0)
    } else shovel.position.set(...rest), shovel.rotation.set(0, S * 0.5, 0)
  }
}
const cabGeometry = () => new Kit({ soft: true }).of(finish('brushed'))

export function buildCab(train, colors) {
  const cab = new Cab('cab-' + train.id), k = train.cab
  STYLES[k.style](cab, train, colors, k)
  cab.style = k.style
  return cab.seal()
}
