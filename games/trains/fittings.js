import * as T from 'three'
import { at, hex } from './mesher.js'
import { metal } from './metal.js'
import { random } from './util.js'
import { drum, prism, turned } from './forms.js'

// Real parts laid over the painted shell: window seals, louvers, hand rails,
// hinges and handles, placed wherever the livery artwork drew them.

/** Finds the outermost surface along one axis. axis 0 looks at a side, 2 at the front. */
class Probe {
  constructor(meshes, axis, sign) {
    this.axis = axis
    this.sign = sign
    this.cells = new Map()
    const [u, v] = axis ? [0, 1] : [2, 1]
    for (const m of meshes) {
      const p = m.geometry.attributes.position, n = m.geometry.attributes.normal, idx = m.geometry.index, count = idx ? idx.count : p.count
      for (let i = 0; i < count; i += 3) {
        const t = [0, 1, 2].map((k) => {
          const j = idx ? idx.getX(i + k) : i + k, q = [p.getX(j), p.getY(j), p.getZ(j)], r = [n.getX(j), n.getY(j), n.getZ(j)]
          return { u: q[u], v: q[v], w: q[axis] * sign, r }
        })
        if (t[0].r[axis] * sign + t[1].r[axis] * sign + t[2].r[axis] * sign < 0.06) continue
        const a = Math.floor(Math.min(t[0].u, t[1].u, t[2].u)), b = Math.floor(Math.max(t[0].u, t[1].u, t[2].u))
        for (let c = a; c <= b; c++) (this.cells.get(c) ?? this.cells.set(c, []).get(c)).push(t)
      }
    }
  }
  at(u, v) {
    let best = null
    for (const [a, b, c] of this.cells.get(Math.floor(u)) ?? []) {
      const d = (b.v - c.v) * (a.u - c.u) + (c.u - b.u) * (a.v - c.v)
      if (Math.abs(d) < 1e-9) continue
      const s = ((b.v - c.v) * (u - c.u) + (c.u - b.u) * (v - c.v)) / d, t = ((c.v - a.v) * (u - c.u) + (a.u - c.u) * (v - c.v)) / d, q = 1 - s - t
      if (s < -1e-4 || t < -1e-4 || q < -1e-4) continue
      const w = a.w * s + b.w * t + c.w * q
      if (!best || w > best.w) best = { w, r: [0, 1, 2].map((k) => a.r[k] * s + b.r[k] * t + c.r[k] * q) }
    }
    if (!best) return null
    const n = new T.Vector3(...best.r).normalize()
    return { p: this.axis ? new T.Vector3(u, v, best.w * this.sign) : new T.Vector3(best.w * this.sign, v, u), n }
  }
}

const curve = (points, closed, step) => {
  const out = [], line = (a, b) => {
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step))
    for (let i = 1; i <= n; i++) out.push([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n])
  }
  let last = points[0].slice(-2)
  out.push(last)
  for (const p of closed ? [...points.slice(1), points[0].slice(-2)] : points.slice(1)) {
    if (p.length > 2) for (let i = 1; i <= 8; i++) {
      const t = i / 8, s = 1 - t
      out.push([0, 1].map((k) => s ** 3 * last[k] + 3 * s * s * t * p[k] + 3 * s * t * t * p[2 + k] + t ** 3 * p[4 + k]))
    } else line(last, p)
    last = p.slice(-2)
  }
  if (closed) out.pop()
  return out
}
const box = (a, y, w, h, r) => {
  r = Math.min(r, w * 0.49, h * 0.49)
  const out = []
  for (const [cx, cy, from] of [[a + w - r, y + r, -90], [a + w - r, y + h - r, 0], [a + r, y + h - r, 90], [a + r, y + r, 180]])
    for (let i = 0; i <= 4; i++) { const t = ((from + i * 22.5) * Math.PI) / 180; out.push([cx + Math.cos(t) * r, cy + Math.sin(t) * r]) }
  return out
}
/** A strip with a given profile, following points on a surface. */
function ribbon(spots, profile, closed) {
  const n = spots.length, m = profile.length, pos = [], nor = [], idx = [], t = new T.Vector3(), b = new T.Vector3()
  const edge = profile.map((q, i) => {
    const a = profile[Math.max(0, i - 1)], c = profile[Math.min(m - 1, i + 1)], l = Math.hypot(c[0] - a[0], c[1] - a[1])
    return [-(c[1] - a[1]) / l, (c[0] - a[0]) / l]
  })
  spots.forEach(({ p, n: up }, i) => {
    const before = spots[closed ? (i + n - 1) % n : Math.max(0, i - 1)].p, after = spots[closed ? (i + 1) % n : Math.min(n - 1, i + 1)].p
    t.subVectors(after, before).normalize()
    b.crossVectors(t, up).normalize()
    profile.forEach(([x, y], k) => {
      pos.push(p.x + b.x * x + up.x * y, p.y + b.y * x + up.y * y, p.z + b.z * x + up.z * y)
      const [e, f] = edge[k]
      nor.push(b.x * e + up.x * f, b.y * e + up.y * f, b.z * e + up.z * f)
    })
  })
  for (let i = 0; i < (closed ? n : n - 1); i++) for (let k = 0; k < m - 1; k++) {
    const a = i * m + k, c = ((i + 1) % n) * m + k
    idx.push(a, a + 1, c, c, a + 1, c + 1)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2))
  // Wind each strip to match its normals.
  const A = new T.Vector3(pos[0], pos[1], pos[2]), B = new T.Vector3(...pos.slice(3, 6)), C = new T.Vector3(...pos.slice(m * 3, m * 3 + 3))
  if (B.sub(A).cross(C.sub(A)).dot(t.set(nor[0] + nor[3], nor[1] + nor[4], nor[2] + nor[5])) < 0) for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]]
  g.setIndex(idx)
  return g
}
const seal = (w, h) => [[-w, 0], [-w * 0.86, h * 0.72], [-w * 0.35, h], [w * 0.35, h], [w * 0.86, h * 0.72], [w, 0]]
const flat = (w, h) => [[-w, 0], [-w * 0.8, h], [w * 0.8, h], [w, 0]]

/** Adds every recorded part to a kit. meshes: the painted shell, untransformed. */
export function fit(parts, meshes, k, length, fine = true) {
  const front = parts.some((p) => p.view === 'front') ? new Probe(meshes, 2, -1) : null
  const sides = [-1, 1].map((s) => new Probe(meshes, 0, s)), step = fine ? 0.22 : 0.6
  const trim = k.of(metal('trim')), steel = k.of(metal('steel')), put = (b, g, color) => b.add(g, null, { color })
  const lay = (part, probe, points, closed) => {
    const out = []
    for (const [a, y] of curve(points, closed, step)) {
      const q = part.view === 'front' ? probe.at(-a, y) : probe.at(a - length / 2, y)
      if (!q) return null
      out.push(q)
    }
    return out.length > 1 ? out : null
  }
  const strip = (part, probe, points, closed, profile, color, b = trim) => {
    const s = lay(part, probe, points, closed)
    if (s) put(b, ribbon(s, profile, closed), color)
    return s
  }
  const bar = (part, probe, a, y0, y1) => {
    const p = [y0, y1].map((y) => (part.view === 'front' ? probe.at(-a, y) : probe.at(a - length / 2, y)))
    if (!p[0] || !p[1]) return
    const [u, v] = p.map(({ p: q, n }) => q.clone().addScaledVector(n, 0.055)), dir = v.clone().sub(u).normalize().multiplyScalar(0.03)
    const path = [p[0].p, u.clone().sub(dir).addScaledVector(p[0].n, -0.02), u.clone().add(dir), v.clone().sub(dir), v.clone().add(dir).addScaledVector(p[1].n, -0.02), p[1].p]
    const g = new T.TubeGeometry(new T.CatmullRomCurve3(path, false, 'centripetal'), 20, 0.0125, 7)
    put(steel, g, [0.95, 0.95, 0.94])
  }
  for (const part of parts) for (const probe of part.view === 'front' ? [front] : sides) {
    const { a, y, w, h } = part
    if (part.kind === 'glass') {
      const c = part.trim ? hex(part.trim) : [0.012, 0.012, 0.013], bright = c[0] > 0.15
      strip(part, probe, part.points ?? box(a, y, w, h, part.r), true, seal(bright ? 0.02 : 0.026, bright ? 0.012 : 0.016), c.map((v) => v + 0.006))
      if (bright && fine) strip(part, probe, part.points ?? box(a + 0.012, y + 0.012, w - 0.024, h - 0.024, part.r), true, seal(0.012, 0.009), [0.012, 0.012, 0.012])
    } else if (part.kind === 'grille') {
      const n = Math.floor((part.vertical ? w : h) / part.step), s = part.step, tone = [0.05, 0.053, 0.056]
      // Blades lean out at the bottom to shed rain.
      const blade = [[-s * 0.5, 0.002], [-s * 0.46, 0.03], [s * 0.1, 0.017], [s * 0.5, 0.002]]
      for (let i = 0; i < n; i++) {
        const m = (i + 0.5) * s
        const line = part.vertical ? [[a + m, y + h], [a + m, y]] : [[a, y + m], [a + w, y + m]]
        const spots = lay(part, probe, line, false)
        if (!spots) continue
        const g = ribbon(spots, blade, false)
        put(trim, g, tone)
      }
      strip(part, probe, box(a, y, w, h, 0.02), true, flat(0.026, 0.034), tone.map((v) => v * 1.5))
    } else if (part.kind === 'door') {
      strip(part, probe, box(a, y, w, h, 0.05), true, seal(0.009, 0.006), [0.014, 0.014, 0.014])
      for (const e of [-0.112, w + 0.108]) bar(part, probe, a + e, y + 0.25, y + 0.25 + h * 0.72)
      if (!fine) continue
      strip(part, probe, [[a - 0.08, y + h + 0.075], [a + w + 0.08, y + h + 0.075]], false, flat(0.011, 0.024), [0.3, 0.31, 0.32])
      strip(part, probe, [[a - 0.02, y - 0.035], [a + w + 0.02, y - 0.035]], false, flat(0.026, 0.03), [0.32, 0.33, 0.33])
      for (const t of [0.12, 0.5, 0.88]) strip(part, probe, [[a + 0.004, y + h * t - 0.055], [a + 0.004, y + h * t + 0.055]], false, seal(0.014, 0.018), [0.2, 0.2, 0.21])
      strip(part, probe, [[a + w * 0.85, y + h * 0.42], [a + w * 0.85, y + h * 0.42 + 0.14]], false, seal(0.022, 0.026), [0.5, 0.51, 0.52])
    } else if (part.kind === 'panel' && fine && w > 0.5 && h > 1) {
      for (const t of [0.14, 0.86]) strip(part, probe, [[a + 0.03, y + h * t - 0.05], [a + 0.03, y + h * t + 0.05]], false, seal(0.013, 0.02), [0.22, 0.22, 0.22])
      strip(part, probe, [[a + w * 0.9, y + h * 0.5 - 0.06], [a + w * 0.9, y + h * 0.5 + 0.06]], false, seal(0.016, 0.026), [0.35, 0.35, 0.35])
    }
  }
}

/** Darkens parts tucked under the frame, where little sky reaches. */
export function shelter(root, floor = 1.15) {
  root.traverse((m) => {
    const c = m.isMesh && !m.isInstancedMesh && m.userData.own && m.geometry.attributes.color
    if (!c || m.userData.sheltered) return
    m.userData.sheltered = true
    const p = m.geometry.attributes.position, base = m.position
    for (let i = 0; i < c.count; i++) {
      const x = Math.abs(p.getX(i) + base.x), y = p.getY(i) + base.y
      if (y > floor + 0.1) continue
      const out = Math.min(1, Math.max(0, (x - 0.75) / 0.75)), low = Math.min(1, Math.max(0, (floor - y) / 0.5)), k = 1 - (1 - out * 0.65) * (0.45 + 0.3 * low)
      c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k)
    }
  })
}

const tank = (r, l) => turned([[0, -l / 2], [r * 0.55, -l / 2 + 0.012], [r * 0.88, -l / 2 + 0.05], [r, -l / 2 + 0.11], [r, l / 2 - 0.11], [r * 0.88, l / 2 - 0.05], [r * 0.55, l / 2 - 0.012], [0, l / 2]], 26).rotateX(Math.PI / 2)
/** Equipment slung under the floor: lockers, air tanks, compressors, pipes. */
export function undergear(k, y, from, to, half, seed = 3) {
  const r = random(seed), dark = k.of(metal('chassis')), gray = k.of(metal('gray')), steel = k.of(metal('steel')), one = [0.8, 0.8, 0.8]
  for (let z = from; z < to - 0.5; ) {
    const l = Math.min(to - z, 0.9 + r() * 1.7), h = 0.42 + r() * 0.2, c = z + l / 2, kind = r(), tone = 0.55 + r() * 0.5, color = [tone, tone, tone * 0.98]
    if (kind < 0.42) {
      // Locker with latched doors.
      const m = r() < 0.6 ? dark : gray
      m.box(half * 2 - 0.12, h, l - 0.14, 0, y - h / 2 - 0.04, c, { color })
      const n = Math.max(1, Math.round((l - 0.14) / 0.62)), w = (l - 0.2) / n
      for (const s of [-1, 1]) for (let i = 0; i < n; i++) {
        const q = z + 0.1 + (i + 0.5) * w
        m.box(0.018, h - 0.09, w - 0.05, s * (half - 0.055), y - h / 2 - 0.04, q, { color: color.map((v) => v * 1.12) })
        for (const e of [-0.28, 0.28]) steel.box(0.022, 0.05, 0.028, s * (half - 0.04), y - h * 0.24, q + e * w, { color: [0.4, 0.4, 0.4] })
        for (const e of [-0.3, 0.3]) dark.tube(0.009, 0.09, s * (half - 0.043), y - h + 0.02, q + e * w, { color: one }, 0, 0, 0, 8)
      }
    } else if (kind < 0.7) {
      for (const s of [-1, 1]) for (let i = 0; i < 2; i++) {
        const x = s * (half - 0.24 - i * 0.42), R = 0.185
        gray.add(tank(R, l - 0.24), at(x, y - R - 0.1, c), { color: [0.75, 0.77, 0.78] })
        for (const e of [-0.32, 0.32]) dark.add(drum(R + 0.012, 0.045, 0.003, 26), at(x, y - R - 0.1, c + e * l, 0, Math.PI / 2), { color: one })
        for (const e of [-0.32, 0.32]) dark.box(0.05, 0.14, 0.05, x, y - 0.06, c + e * l, { color: one })
        steel.tube(0.016, 0.1, x, y - R * 2 - 0.12, c + l * 0.3, { color: [0.6, 0.45, 0.2] }, 0, 0, 0, 8)
      }
    } else if (kind < 0.88) {
      // Fan-cooled machine with fins.
      dark.box(half * 2 - 0.5, h, l - 0.3, 0, y - h / 2 - 0.05, c, { color })
      for (const s of [-1, 1]) {
        for (let i = 0; i < 9; i++) gray.box(0.12, 0.012, l - 0.36, s * (half - 0.2), y - 0.11 - i * (h - 0.1) / 9, c, { color })
        dark.add(drum(0.13, 0.1, 0.008, 24), at(s * (half - 0.13), y - h / 2 - 0.05, c, 0, 0, Math.PI / 2), { color: one })
      }
    } else for (const s of [-1, 1]) dark.box(0.07, 0.3, 0.07, s * (half - 0.3), y - 0.16, c, { color: one })
    for (const s of [-1, 1]) dark.box(0.05, 0.1, 0.09, s * (half - 0.09), y - 0.03, z + 0.02, { color: one })
    z += l
  }
  // Brake pipe, conduit and cable runs along both edges.
  for (const s of [-1, 1]) [[0.03, 0.05, 0.02], [0.018, 0.12, 0.05], [0.012, 0.155, 0.045]].forEach(([q, dx, dy], i) => {
    const pipe = i ? dark : gray
    pipe.rod([s * (half - dx), y + dy, from - 0.6], [s * (half - dx), y + dy, to + 0.6], q, { color: one }, 8)
    for (let z = from; z < to; z += 1.5) dark.box(0.05, 0.05, 0.03, s * (half - dx), y + dy, z, { color: one })
  })
}

/** Roof fan with a guard. */
export function fan(k, x, y, z, r, high = 0.1) {
  const black = k.of(metal('black')), gray = k.of(metal('gray')), steel = k.of(metal('trim')), c = [0.16, 0.165, 0.17]
  black.add(turned([[r * 0.92, 0], [r, 0], [r, high * 0.8], [r * 0.985, high], [r * 0.95, high], [r * 0.93, high * 0.8], [r * 0.9, 0.012], [0, 0.012]], 40), at(x, y, z), { color: [1.6, 1.6, 1.6] })
  black.add(drum(r * 0.24, high * 0.6, 0.01, 24), at(x, y + high * 0.35, z), { color: [2, 2, 2] })
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2
    gray.box(r * 0.66, 0.008, r * 0.26, x + Math.cos(a) * r * 0.57, y + high * 0.4, z - Math.sin(a) * r * 0.57, { color: [0.35, 0.35, 0.36] }, a, 0.45)
  }
  for (let i = 1; i < 7; i++) steel.add(new T.TorusGeometry((r * 0.94 * i) / 6.4, 0.005, 5, 40).rotateX(Math.PI / 2), at(x, y + high + 0.004, z), { color: c })
  for (let i = 0; i < 6; i++) steel.box(r * 1.9, 0.008, 0.02, x, y + high, z, { color: c }, (i * Math.PI) / 6)
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; steel.add(drum(0.013, 0.012, 0.003, 8), at(x + Math.cos(a) * r * 0.965, y + high + 0.004, z + Math.sin(a) * r * 0.965), { color: [0.3, 0.3, 0.3] }) }
}
/** Low roof housing with chamfered ends, louvers and lifting eyes. */
export function pod(k, w, h, l, x, y, z, color = [0.9, 0.9, 0.9]) {
  const gray = k.of(metal('gray')), steel = k.of(metal('trim')), e = Math.min(0.35, l * 0.16)
  gray.add(prism([[-l / 2, 0], [-l / 2 + e, h], [l / 2 - e, h], [l / 2, 0]], w, 0.02, 3), at(x, y - h / 2, z), { color })
  const n = Math.floor((l - e * 2 - 0.2) / 0.09)
  if (h > 0.12) for (const s of [-1, 1]) for (let i = 0; i < n; i++) steel.box(0.02, h * 0.55, 0.05, x + s * (w / 2 + 0.002), y, z - l / 2 + e + 0.14 + i * 0.09, { color: [0.12, 0.12, 0.125] }, 0.5 * s)
  for (const s of [-1, 1]) for (const q of [-1, 1]) steel.add(new T.TorusGeometry(0.035, 0.009, 6, 14), at(x + s * w * 0.4, y + h / 2 + 0.02, z + q * (l / 2 - e - 0.08), Math.PI / 2), { color: [0.4, 0.4, 0.4] })
}
