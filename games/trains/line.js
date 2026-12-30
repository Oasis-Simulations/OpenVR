import * as T from 'three'
import { painted } from './art.js'
import { Batch, at, hex, keep, shape } from './mesher.js'
import { L } from './facades.js'
import { CHUNK, TRACKS } from './routes.js'
import { building, car, person } from './folk.js'
import { clamp, lerp } from './util.js'

const GAUGE = 0.7525
const HEAD = [[-0.036, -0.042], [-0.036, -0.01], [-0.031, 0], [0.031, 0], [0.036, -0.01], [0.036, -0.042]]
const WEB = [[0.036, -0.042], [0.009, -0.056], [0.009, -0.142], [0.074, -0.16], [0.074, -0.174]]
const conc = (c = [0.82, 0.8, 0.75]) => ({ layer: L.concrete, color: c, tile: 0.25 })
const steel = (c = [0.42, 0.45, 0.47]) => ({ layer: L.plain, color: c, tile: 0.4 })

function sweep(route, from, to, origin, d0, lines, step = 4) {
  const pos = [], nor = [], idx = [], q = {}
  const rows = Math.round((to - from) / step) + 1
  let base = 0
  for (const line of lines) {
    for (let r = 0; r < rows; r++) {
      const s = from + r * step
      for (let i = 0; i < line.length; i++) {
        const [x, y] = line[i], a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)]
        route.pose(s, d0 + x, q)
        pos.push(q.x - origin.x, q.y - origin.y + y + route.cant(d0 + x, q.roll), q.z - origin.z)
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l
        nor.push(Math.cos(q.h) * nx, ny, Math.sin(q.h) * nx)
      }
    }
    for (let r = 0; r < rows - 1; r++)
      for (let i = 0; i < line.length - 1; i++) {
        const a = base + r * line.length + i, b = a + 1, c = a + line.length, d = c + 1
        idx.push(a, b, c, b, d, c)
      }
    base += rows * line.length
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3))
  g.setIndex(idx)
  return g
}

export function rails(x) {
  const { route, batch, from, origin } = x
  const to = Math.min(route.length, from + CHUNK)
  if (to - from < 8) return
  const heads = [], webs = []
  for (const d of [0, route.def.side * TRACKS])
    for (const g of [-GAUGE, GAUGE]) {
      heads.push(HEAD.map(([a, b]) => [d + g + a, b]))
      webs.push(WEB.map(([a, b]) => [d + g + a, b]), WEB.map(([a, b]) => [d + g - a, b]).reverse())
    }
  batch.add(sweep(route, from, to, origin, 0, heads), null, { layer: L.steel, color: [0.62, 0.61, 0.6], tile: 0.5 })
  batch.add(sweep(route, from, to, origin, 0, webs), null, { layer: L.rust, color: [0.36, 0.27, 0.24], tile: 0.8 })
}

/** Detail 2 has every clip, 1 keeps the rail plates and 0 is a plain block. */
export const sleeperGeometry = (style, detail = 2) =>
  keep('sleeper' + style + detail, () => {
    const b = new Batch()
    if (detail < 2) {
      if (style === 'wood') b.box(2.6, 0.18, 0.23, 0, -0.265, 0, { layer: L.planks, color: [0.62, 0.58, 0.55], tile: 0.4 })
      else b.box(2.53, 0.2, 0.26, 0, -0.277, 0, conc([0.62, 0.64, 0.68]))
      if (detail) for (const s of [-1, 1]) b.box(0.34, 0.04, 0.17, s * GAUGE, -0.166, 0, { layer: L.rust, color: [0.38, 0.31, 0.29], tile: 2 })
      return b.geometry()
    }
    if (style === 'wood') b.box(2.6, 0.18, 0.23, 0, -0.265, 0, { layer: L.planks, color: [0.62, 0.58, 0.55], tile: 0.4 })
    else {
      for (const s of [-1, 1]) b.box(0.95, 0.2, 0.27, s * 0.79, -0.275, 0, conc([0.62, 0.64, 0.68]))
      b.box(0.75, 0.16, 0.24, 0, -0.29, 0, conc([0.58, 0.6, 0.64]))
    }
    for (const s of [-1, 1]) {
      b.box(0.34, 0.02, 0.17, s * GAUGE, -0.172, 0, { layer: L.rust, color: [0.4, 0.33, 0.3], tile: 2 })
      for (const k of [-1, 1]) b.box(0.05, 0.045, 0.1, s * GAUGE + k * 0.105, -0.15, 0, { layer: L.rust, color: [0.36, 0.3, 0.28], tile: 2 })
    }
    return b.geometry()
  })
export function sleepers(x, material) {
  const { route, from, origin } = x
  const wood = route.def.sign === 'us' && route.def.biome === 'desert'
  const gap = wood ? 0.52 : 0.62, n = Math.floor(CHUNK / gap)
  const style = wood ? 'wood' : 'concrete', mesh = new T.InstancedMesh(sleeperGeometry(style, 0), material, n * 2)
  mesh.userData.style = style
  const m = new T.Matrix4(), q = {}, color = new T.Color(), e = new T.Euler(0, 0, 0, 'YXZ'), quat = new T.Quaternion(), one = new T.Vector3(1, 1, 1), v = new T.Vector3()
  let k = 0
  for (const d of [0, route.def.side * TRACKS])
    for (let i = 0; i < n; i++) {
      const s = from + (i + 0.5) * gap
      if (s > route.length) continue
      route.pose(s, d, q)
      e.set(q.pitch, -q.h + (x.rnd() - 0.5) * 0.012, -q.roll)
      m.compose(v.set(q.x - origin.x, q.y - origin.y, q.z - origin.z), quat.setFromEuler(e), one)
      mesh.setMatrixAt(k, m)
      const t = 0.8 + x.rnd() * 0.35
      mesh.setColorAt(k++, color.setRGB(t, t * 0.985, t * 0.96))
    }
  mesh.count = k
  mesh.computeBoundingSphere()
  mesh.receiveShadow = true
  return mesh
}

/** Matrix for something standing beside the track, -z pointing along it. */
export function beside(x, s, d, y = 0, ry = 0, ground = false) {
  const q = x.route.pose(s, d, {})
  if (ground) q.y = x.route.ground(s, d, q.x, q.z)
  return at(q.x - x.origin.x, q.y - x.origin.y + y, q.z - x.origin.z, -q.h + ry)
}

export function bridges(x) {
  const { route, batch: b, from, rnd } = x, def = route.def, end = from + CHUNK
  const mid = (def.side * TRACKS) / 2, half = 4.95
  for (const l of route.structures) {
    if (l.kind === 'tunnel' || l.to < from || l.from > end) continue
    const style = def.biome === 'highland' || def.biome === 'alpine' ? 'stone' : def.biome === 'desert' ? 'steel' : 'beam'
    const span = style === 'stone' ? 16 : style === 'steel' ? 20 : 25
    const paint = style === 'stone' ? { layer: L.stone, color: def.biome === 'alpine' ? [0.72, 1.05, 1.6] : [0.5, 0.8, 1.25], tile: 0.09 } : style === 'steel' ? { layer: L.rust, color: [0.42, 0.24, 0.2], tile: 0.2 } : conc([0.95, 0.93, 0.88])
    const start = l.from - 12, count = Math.ceil((l.to + 12 - start) / span)
    for (let i = 0; i < count; i++) {
      const s = start + (i + 0.5) * span
      if (s < from || s >= end) continue
      const q = route.pose(s, mid), foot = route.pose(s - span / 2, mid), depth = q.y - route.ground(s - span / 2, mid, foot.x, foot.z)
      const m = beside(x, s, mid)
      const tall = clamp(depth + 4, 5, 80)
      b.within(m.multiply(at(0, 0, 0, 0, q.pitch)), () => {
        // Parapet, walkway and handrail on each side.
        for (const k of [-1, 1]) {
          if (style === 'stone') {
            b.box(0.45, 1.25, span + 0.05, k * half, 0.1, 0, paint)
            b.box(0.62, 0.16, span + 0.05, k * half, 0.76, 0, conc())
            b.box(0.7, 0.35, span + 0.05, k * (half + 0.05), -0.75, 0, conc([0.7, 0.7, 0.68]))
          } else if (def.vmax > 250) {
            b.box(0.22, 1.9, span + 0.05, k * half, 0.35, 0, conc([1, 0.98, 0.94]))
            for (let j = 0; j < 5; j++) b.box(0.3, 1.9, 0.18, k * (half + 0.03), 0.35, (j - 2) * 5, conc([0.9, 0.88, 0.84]))
          } else {
            b.box(0.12, 0.3, span + 0.05, k * half, -0.42, 0, conc())
            for (let j = 0; j < 8; j++) b.box(0.05, 1.05, 0.05, k * half, 0.2, (j - 3.5) * (span / 8), steel([0.5, 0.52, 0.53]))
            for (const y of [0.35, 0.72]) b.box(0.04, 0.04, span + 0.05, k * half, y, 0, steel([0.5, 0.52, 0.53]))
          }
        }
        b.box(half * 2, 0.42, span + 0.05, 0, -0.83, 0, style === 'stone' ? paint : conc([0.8, 0.78, 0.74]))
        if (style === 'stone') {
          const r = span / 2 - 1.35, top = -0.95, h = Math.round(tall)
          const arch = keep('arch' + h, () => {
            const p = new T.Shape()
            p.moveTo(-span / 2, top); p.lineTo(span / 2, top); p.lineTo(span / 2, -h); p.lineTo(r, -h); p.lineTo(r, top - 1.1 - r)
            p.absarc(0, top - 1.1 - r, r, 0, Math.PI, false)
            p.lineTo(-r, -h); p.lineTo(-span / 2, -h); p.closePath()
            return new T.ExtrudeGeometry(p, { depth: half * 2 - 0.5, bevelEnabled: false, curveSegments: 14 }).translate(0, 0, -half + 0.25).rotateY(Math.PI / 2)
          })
          b.add(arch, at(), paint)
          b.box(half * 2 + 0.3, 0.4, 3.1, 0, top - 1.1 - r, -span / 2, conc([0.72, 0.72, 0.7]))
        } else if (style === 'steel') {
          b.box(0.5, 2.2, span + 0.02, -2.6, -2, 0, paint)
          b.box(0.5, 2.2, span + 0.02, 2.6, -2, 0, paint)
          const base = -tall, z = -span / 2
          for (const u of [-1, 1]) for (const w of [-1, 1]) b.rod([u * 2.5, -3, z + w * 2.2], [u * (2.5 + tall * 0.13), base, z + w * 3], 0.2, paint, 8)
          for (let y = -3; y > base + 3; y -= 7) {
            const e = Math.max(base, y - 7), w0 = 2.5 + -y * 0.13, w1 = 2.5 + -e * 0.13
            for (const w of [-1, 1]) {
              b.rod([-w0, y, z + w * 2.4], [w1, e, z + w * 2.7], 0.07, paint)
              b.rod([w0, y, z + w * 2.4], [-w1, e, z + w * 2.7], 0.07, paint)
              b.rod([-w1, e, z + w * 2.7], [w1, e, z + w * 2.7], 0.1, paint)
            }
            for (const u of [-1, 1]) b.rod([u * w0, y, z - 2.4], [u * w1, e, z + 2.7], 0.07, paint)
          }
          b.box(9 + tall * 0.12, 2.5, 8, 0, base + 0.6, z, conc())
        } else {
          for (const u of [-1, 1]) b.box(1.3, 1.7, span - 0.1, u * 2.5, -1.8, 0, conc([0.86, 0.84, 0.8]))
          b.box(8.4, 1.1, 2.1, 0, -3.1, -span / 2, conc())
          for (const u of def.vmax > 250 ? [0] : [-1, 1]) b.box(def.vmax > 250 ? 3.6 : 1.5, tall, def.vmax > 250 ? 2 : 1.5, u * 2.6, -3.4 - tall / 2, -span / 2, conc([0.9, 0.88, 0.84]))
        }
      })
    }
  }
}

const mouth = (r, wall) => {
  const s = new T.Shape(), w = r + wall
  s.moveTo(-w, -1.2); s.lineTo(-w, 9.4); s.lineTo(w, 9.4); s.lineTo(w, -1.2); s.lineTo(r, -1.2); s.lineTo(r, 2.4)
  s.absarc(0, 2.4, r, 0, Math.PI, false)
  s.lineTo(-r, -1.2); s.closePath()
  return s
}
export function tunnels(x) {
  const { route, batch: b, from, origin } = x, def = route.def, mid = (def.side * TRACKS) / 2, R = 4.75
  for (const l of route.structures) {
    if (l.kind !== 'tunnel' || l.to < from - 8 || l.from > from + CHUNK + 8) continue
    const a = Math.max(from, l.from - 8), z = Math.min(from + CHUNK, l.to + 8)
    if (z - a >= 4) {
      const ring = [[-R, -1.2], [-R, 1], [-R, 2.4]]
      for (let i = 1; i < 16; i++) ring.push([-Math.cos((i / 16) * Math.PI) * R, 2.4 + Math.sin((i / 16) * Math.PI) * R])
      ring.push([R, 2.4], [R, 1], [R, -1.2])
      const g = sweep(route, a, z, origin, mid, [ring.reverse()])
      b.add(g, null, { layer: L.concrete, color: [0.21, 0.18, 0.175], tile: 0.2 })
      b.add(sweep(route, a, z, origin, mid, [[[-R, -0.35], [R, -0.35]]]), null, { layer: L.concrete, color: [0.1, 0.1, 0.095], tile: 0.4 })
      for (let s = Math.ceil(a / 40) * 40; s < z; s += 40)
        for (const k of [-1, 1]) b.within(beside(x, s, mid + k * (R - 0.08), 2.7), () => {
          b.box(0.12, 0.16, 1.1, 0, 0, 0, { layer: L.lamp, color: [1.6, 1.35, 1] })
          b.box(0.06, 0.05, 40, k * 0.02, -0.6, 0, { layer: L.plain, color: [0.05, 0.05, 0.05] })
        })
    }
    for (const [s, dir] of [[l.from - 8, 1], [l.to + 8, -1]]) {
      if (s < from || s >= from + CHUNK) continue
      const color = def.biome === 'highland' ? { layer: L.brick, color: [0.42, 0.46, 0.46], tile: 0.32 } : def.biome === 'alpine' ? conc([0.62, 0.62, 0.6]) : conc([0.85, 0.83, 0.78])
      b.within(beside(x, s, mid, 0, dir > 0 ? 0 : Math.PI), () => {
        b.add(keep('portal', () => new T.ExtrudeGeometry(mouth(R, 4.5), { depth: 1.1, bevelEnabled: false, curveSegments: 20 }).translate(0, 0, -0.9)), at(), color)
        b.box((R + 4.5) * 2 + 0.6, 0.5, 1.7, 0, 9.5, -0.35, conc())
        // Dressed stones around the mouth, a keystone, pilasters and a string course.
        const stones = 19, wide = ((R + 0.42) * Math.PI) / stones
        for (let i = 0; i < stones; i++) {
          const t = ((i + 0.5) / stones) * Math.PI, key = i === (stones - 1) / 2, v = 0.62 + 0.12 * Math.sin(i * 12.9)
          b.box(wide * 1.035, key ? 1.15 : 0.8, key ? 0.46 : 0.34, -Math.cos(t) * (R + (key ? 0.55 : 0.4)), 2.4 + Math.sin(t) * (R + (key ? 0.55 : 0.4)), 0.2, conc([v, v * 0.98, v * 0.93]), 0, 0, Math.PI / 2 - t)
        }
        for (const k of [-1, 1]) {
          for (let i = 0; i < 6; i++) { const v = 0.62 + 0.1 * Math.sin(i * 7.3 + k); b.box(i % 2 ? 0.8 : 1.12, 0.585, 0.34, k * (R + (i % 2 ? 0.4 : 0.56)), -0.82 + i * 0.6, 0.2, conc([v, v * 0.98, v * 0.93])) }
          b.box(1.1, 11, 0.6, k * (R + 3.7), 4.1, 0.25, color)
          b.box(1.4, 0.45, 0.9, k * (R + 3.7), 9.75, 0.25, conc([0.72, 0.7, 0.66]))
        }
        b.box((R + 4.5) * 2, 0.22, 0.36, 0, 8.55, 0.28, conc([0.7, 0.68, 0.64]))
        // Roof over the gap where the cutting meets the hillside.
        b.box((R + 4.5) * 2, 1.4, 10, 0, 9.3, -5.4, { ...color, color: color.color.map((v) => v * 0.6) })
        for (const k of [-1, 1]) b.box(4.2, 11, 9, k * (R + 2.35), 4.3, -5.2, { ...color, color: color.color.map((v) => v * 0.7) })
      })
    }
  }
}

export function catenary(x) {
  const { route, batch: b, from, lines, origin } = x, def = route.def
  const gap = 50, other = def.side * TRACKS, gray = steel([0.5, 0.53, 0.54])
  const top = 5.45
  for (let s = from; s < from + CHUNK; s += gap) {
    if (s > route.length) break
    const tunnel = route.kindAt(s) === 2
    for (const [track, out] of [[0, -def.side], [other, def.side]]) {
      const d = track + out * 3.25
      const stagger = ((s / gap) % 2 ? 1 : -1) * 0.22
      if (!tunnel) b.within(beside(x, s, d), () => {
        const deep = route.kindAt(s) === 1 ? 0.6 : 1.3
        if (def.biome === 'japan') b.tube(0.17, 7.9 + deep, 0, 3.95 - deep / 2, 0, conc([0.92, 0.9, 0.86]), 0, 0, 0, 12)
        else {
          for (const k of [-1, 1]) b.box(0.05, 7.7 + deep, 0.22, k * 0.1, 3.85 - deep / 2, 0, gray)
          for (let y = 0.6; y < 7.4; y += 0.55) b.rod([-0.1, y, 0], [0.1, y + 0.5, 0], 0.016, gray, 4)
        }
        // Cantilever arm, registration arm and insulators.
        b.rod([0, 6.9, 0], [-out * 3.25, 6.85, 0], 0.035, gray)
        b.rod([0, 5.7, 0], [-out * 3.0, 6.82, 0], 0.03, gray)
        b.rod([-out * 1.1, 6.05, 0], [-out * 3.1, 5.75, 0], 0.02, gray)
        for (const y of [6.9, 5.72]) b.tube(0.075, 0.42, -out * 0.35, y, 0, { layer: L.plain, color: [0.35, 0.16, 0.1] }, 0, 0, Math.PI / 2, 8)
      })
      const p0 = route.pose(s, track + stagger), p1 = route.pose(Math.min(route.length, s + gap), track - stagger)
      const local = (p, y) => [p.x - origin.x, p.y - origin.y + y, p.z - origin.z]
      const A = local(p0, top), B = local(p1, top)
      lines.push(...A, ...B)
      const m0 = local(route.pose(s, track), 6.85), m1 = local(route.pose(Math.min(route.length, s + gap), track), 6.85)
      let last = m0
      for (let i = 1; i <= 8; i++) {
        const t = i / 8, sag = 4 * t * (1 - t) * 0.95
        const c = [lerp(m0[0], m1[0], t), lerp(m0[1], m1[1], t) - sag, lerp(m0[2], m1[2], t)]
        lines.push(...last, ...c)
        if (i < 8) lines.push(...c, lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t))
        last = c
      }
    }
  }
}

/** Telegraph or distribution poles on the quieter routes. */
export function poles(x) {
  const { route, batch: b, from, lines, origin } = x
  if (route.def.wires || route.def.biome === 'highland') return
  const d = route.def.side * TRACKS + route.def.side * 11, gap = 50
  const wood = { layer: L.planks, color: [0.7, 0.62, 0.56], tile: 0.5 }
  const foot = (s) => {
    const q = route.pose(s, d, {})
    return [q.x - origin.x, route.ground(s, d, q.x, q.z) - origin.y, q.z - origin.z, -q.h]
  }
  for (let s = from; s < from + CHUNK; s += gap) {
    if (route.kindAt(s) || route.kindAt(s + gap)) continue
    const a = foot(s), c = foot(s + gap)
    b.within(at(a[0], a[1], a[2], a[3]), () => {
      b.tube(0.15, 11.5, 0, 4.75, 0, wood, 0, 0, 0, 8)
      b.box(2.4, 0.12, 0.1, 0, 9.7, 0, wood)
      b.box(1.8, 0.1, 0.1, 0, 8.6, 0, wood)
      for (const k of [-1.1, -0.45, 0.45, 1.1]) b.tube(0.05, 0.18, k, 9.85, 0, { layer: L.glass, color: [0.8, 1, 0.95] }, 0, 0, 0, 6)
    })
    for (const k of [-1.1, -0.45, 0.45, 1.1]) {
      const u = (f) => [f[0] + Math.cos(f[3]) * k, f[1] + 9.92, f[2] - Math.sin(f[3]) * k]
      const p = u(a), q = u(c)
      let last = p
      for (let i = 1; i <= 6; i++) {
        const t = i / 6, e = [lerp(p[0], q[0], t), lerp(p[1], q[1], t) - 4 * t * (1 - t) * 0.7, lerp(p[2], q[2], t)]
        lines.push(...last, ...e)
        last = e
      }
    }
  }
}

export const HIGH = { us: 1.18, uk: 0.95, jp: 1.22, eu: 0.72 }
const SIGNAGE = { us: ['#123a5c', '#ffffff'], uk: ['#f4f2ea', '#16233f'], jp: ['#ffffff', '#16233f'], eu: ['#1c3f8f', '#ffffff'] }
export function plate(text, [bg, fg], options = {}) {
  const { w = 1024, h = 192, size = 112, band } = options
  return painted('plate/' + text + bg + w + 'x' + h, w, h, (c) => {
    c.fillStyle = bg
    c.fillRect(0, 0, w, h)
    if (band) (c.fillStyle = band), c.fillRect(0, h * 0.82, w, h * 0.18)
    c.strokeStyle = fg
    c.lineWidth = 6
    if (!band) c.strokeRect(12, 12, w - 24, h - 24)
    c.fillStyle = fg
    c.font = `800 ${size}px Overpass`
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillText(text, w / 2, h * (band ? 0.45 : 0.55), w - 70)
  })
}

export function stations(x) {
  const { route, batch: b, from, rnd, group, sign } = x, def = route.def, end = from + CHUNK
  for (const p of def.stations) {
    const a = p.at - 100, z = p.at + 176
    if (z < from || a > end) continue
    const high = HIGH[def.sign]
    for (const side of [-def.side, def.side]) {
      const track = side === def.side ? def.side * TRACKS : 0
      const edge = track + side * 1.72, deep = 6.4
      for (let s = Math.max(a, from + 4); s < Math.min(z, end); s += 8) {
        if (s < from) continue
        b.within(beside(x, s, edge), () => {
          const f = side, len = 8.04
          b.box(deep, 0.28, len, (f * deep) / 2, high - 0.14, 0, { layer: L.paving, color: [1.25, 1.2, 1.14], tile: 0.22 })
          b.box(0.4, high + 0.9, len, f * 0.42, (high - 0.9) / 2 - 0.1, 0, conc([0.62, 0.6, 0.56]))
          b.box(0.4, high + 1.8, len, f * (deep - 0.2), (high - 1.8) / 2 - 0.1, 0, conc([0.62, 0.6, 0.56]))
          b.box(0.32, 0.022, len, f * 0.16, high + 0.008, 0, conc([1.2, 1.2, 1.18]))
          b.box(0.42, 0.026, len, f * 0.82, high + 0.008, 0, { layer: L.plain, color: [0.72, 0.5, 0.05] })
        })
      }
      // Canopy over the middle of the platform.
      const c0 = p.at - 60, c1 = p.at + 130
      for (let s = c0; s < c1; s += 10) {
        if (s < from || s >= end) continue
        b.within(beside(x, s, edge + side * 3.7, high), () => {
          const paint = steel(def.sign === 'uk' ? hex('#1f4a3a') : def.sign === 'us' ? hex('#dfe3e5') : hex('#5d666c'))
          b.tube(0.11, 3.5, 0, 1.75, 0, paint, 0, 0, 0, 12)
          b.box(0.4, 0.05, 0.4, 0, 0.03, 0, paint)
          for (const k of [-1, 1]) {
            b.rod([0, 2.9, 0], [k * 2.1, 3.62 + 0.14, 0], 0.05, paint)
            b.box(2.75, 0.1, 10.04, k * 1.35, 3.72 + 0.09, 0, { layer: L.corrugated, color: def.sign === 'us' ? [2.2, 2.3, 2.3] : [1.5, 1.55, 1.55], tile: 0.4 }, 0, 0, k * 0.07)
            b.box(0.08, 0.34, 10.04, k * 2.7, 3.86, 0, paint)
          }
          b.box(0.2, 0.07, 2.4, -side * 1.3, 3.55, 0, { layer: L.lamp, color: [1, 1, 1] })
          if ((s - c0) % 20 === 0) {
            // Slatted bench.
            for (const k of [-0.16, 0, 0.16]) b.box(0.12, 0.045, 1.9, -side * 0.55 + k, 0.46, 0, { layer: L.planks, color: [1.2, 0.95, 0.75], tile: 0.5 })
            for (const k of [0.62, 0.78]) b.box(0.04, 0.12, 1.9, -side * 0.3, k, 0, { layer: L.planks, color: [1.2, 0.95, 0.75], tile: 0.5 })
            for (const k of [-0.8, 0.8]) b.box(0.44, 0.44, 0.06, -side * 0.5, 0.22, k, steel([0.1, 0.1, 0.1]))
          } else if ((s - c0) % 40 === 10) {
            b.tube(0.24, 0.85, -side * 0.55, 0.42, 0, steel([0.13, 0.16, 0.18]), 0, 0, 0, 12)
          }
        })
        if ((s - c0) % 30 === 10) {
          const m = new T.Mesh(shape.plane(), sign(plate(p.name, SIGNAGE[def.sign], { band: def.sign === 'jp' ? '#e0662a' : null })))
          m.applyMatrix4(beside(x, s, edge + side * 3.7 - side * 0.62, high + 2.75, side > 0 ? -Math.PI / 2 : Math.PI / 2))
          m.scale.set(3.2, 0.6, 1)
          group.add(m)
          b.within(beside(x, s, edge + side * 3.7 - side * 0.58, high + 2.75), () => b.box(0.05, 0.66, 3.26, 0, 0, 0, steel([0.12, 0.13, 0.14])))
        }
      }
      // Lamps toward the ends.
      for (let s = a + 6; s < z; s += 22) {
        if (s < from || s >= end || (s > c0 && s < c1)) continue
        b.within(beside(x, s, edge + side * 5.2, high), () => {
          b.tube(0.06, 5, 0, 2.5, 0, steel([0.2, 0.22, 0.23]), 0, 0, 0, 8)
          b.rod([0, 4.95, 0], [-side * 1.4, 5.15, 0], 0.035, steel([0.2, 0.22, 0.23]))
          b.box(0.62, 0.09, 0.26, -side * 1.55, 5.12, 0, steel([0.2, 0.22, 0.23]))
          b.box(0.5, 0.03, 0.2, -side * 1.55, 5.065, 0, { layer: L.lamp, color: [1, 1, 1] })
        })
      }
      const crowd = side === -def.side ? 34 : 15
      for (let i = 0; i < crowd; i++) {
        const s = p.at - 85 + rnd() * 240
        if (s < from || s >= end) continue
        const d = edge + side * (1.5 + rnd() ** 1.4 * 3.6)
        if (Math.abs(d - edge - side * 3.7) < 0.35) continue
        person(b, rnd, beside(x, s, d, high, (side > 0 ? Math.PI / 2 : -Math.PI / 2) + (rnd() - 0.5) * 2.4))
      }
      // Fence along the back.
      for (let s = Math.ceil(Math.max(a, from) / 4) * 4; s < Math.min(z, end); s += 4) {
        if (side === -def.side && Math.abs(s - p.at - 30) < 19) continue
        b.within(beside(x, s, edge + side * (deep - 0.15), high), () => {
          b.box(0.05, 1.2, 0.05, 0, 0.6, -2, steel([0.16, 0.19, 0.2]))
          for (const y of [0.2, 1.12]) b.box(0.035, 0.035, 4.02, 0, y, 0, steel([0.16, 0.19, 0.2]))
          for (let k = 0; k < 13; k++) b.box(0.02, 0.92, 0.02, 0, 0.66, -1.85 + k * 0.31, steel([0.16, 0.19, 0.2]))
        })
      }
    }
    // Station house behind the platform.
    const s = p.at + 30, side = -def.side
    if (s >= from && s < end) {
      const kind = { us: 'shops', uk: 'terrace', jp: 'office', eu: 'houses' }[def.sign]
      const m = beside(x, s, side * (1.72 + 6.4 + 6.2), 0.1, Math.PI / 2)
      const dims = { us: [44, 7, 11], uk: [36, 6, 12], jp: [48, 14, 16], eu: [32, 12, 12] }[def.sign]
      building(b, rnd, m, kind, ...dims, { us: hex('#f4efe2'), uk: hex('#e8c9a8'), jp: hex('#dfe6ea'), eu: hex('#f0dfb4') }[def.sign], def.sign === 'jp' || def.sign === 'us' ? 'flat' : 'gable')
      x.avoid.push([s, side * 20, 42])
      // Forecourt with parked cars.
      for (let i = 0; i < 12; i++) car(b, rnd, beside(x, s - 34 + i * 5.4, side * 30, 0.02, rnd() < 0.5 ? 0 : Math.PI, true))
    }
  }
}

/** Road crossing with barriers. Returns moving parts for the world to animate. */
export function crossing(x, s) {
  const { route, batch: b, rnd, group, sign } = x, def = route.def
  const road = { layer: L.asphalt, color: [0.72, 0.72, 0.72], tile: 0.2 }, mid = (def.side * TRACKS) / 2
  const base = beside(x, s, mid)
  b.within(base, () => {
    for (const d of [-3.55, -2.15, 0, 2.15, 3.55]) b.box(d === 0 ? 2.7 : 1.3, 0.12, 8.4, d, -0.075, 0, { layer: L.planks, color: [0.4, 0.4, 0.42], tile: 0.3 })
  })
  const q = {}
  for (const k of [-1, 1])
    for (let i = 0; i < 26; i++) {
      const d0 = 4.4 + i * 8, d = mid + k * (d0 + 4)
      route.pose(s, mid + k * d0, q)
      const y0 = i ? route.ground(s, mid + k * d0, q.x, q.z) + 0.07 : route.pose(s).y - 0.03
      route.pose(s, mid + k * (d0 + 8), q)
      const y1 = route.ground(s, mid + k * (d0 + 8), q.x, q.z) + 0.07
      const c = route.pose(s, d, {})
      const slope = Math.atan2(y1 - y0, 8) * k
      b.within(at(c.x - x.origin.x, (y0 + y1) / 2 - x.origin.y, c.z - x.origin.z, -c.h, 0, slope), () => {
        b.box(8.25 / Math.cos(slope), 0.5, 7.6, 0, -0.25, 0, road)
        b.box(8.25, 0.51, 0.14, 0, -0.248, 0, { layer: L.plain, color: [0.75, 0.55, 0.08] })
        for (const e of [-3.5, 3.5]) b.box(8.25, 0.51, 0.12, 0, -0.248, e, { layer: L.plain, color: [0.8, 0.8, 0.8] })
      })
    }
  const out = { s, arms: [], lamps: [[], []] }
  for (const k of [-1, 1]) {
    const d = mid + k * 7.2, lane = k > 0 ? 1 : -1, m = beside(x, s + lane * 4.6, d, 0, k > 0 ? -Math.PI / 2 : Math.PI / 2, true)
    // Local -z looks at the waiting drivers' side of the track.
    b.within(m, () => {
      b.tube(0.07, 3.6, 0, 1.8, 0, steel([0.75, 0.76, 0.76]), 0, 0, 0, 10)
      b.box(0.55, 1.0, 0.5, 0, 0.5, 0, steel([0.55, 0.57, 0.58]))
      for (const e of [-1, 1]) b.box(1.5, 0.17, 0.03, 0, 3.4, 0.09, { layer: L.plain, color: [0.9, 0.9, 0.9] }, 0, 0, e * 0.72)
      b.box(1.3, 0.08, 0.08, 0, 2.6, 0.05, steel([0.1, 0.1, 0.1]))
      for (const e of [-1, 1]) b.tube(0.24, 0.05, e * 0.42, 2.6, 0.1, steel([0.02, 0.02, 0.02]), 0, Math.PI / 2, 0, 18)
    })
    const pivot = new T.Group()
    pivot.applyMatrix4(m.clone().multiply(at(0, 1.05, 0.32)))
    const arm = new T.Mesh(keep('gate', () => {
      const g = new Batch()
      for (let i = 0; i < 9; i++) g.box(0.62, 0.11, 0.04, -0.3 - i * 0.62, 0, 0, { layer: L.plain, color: i % 2 ? [0.75, 0.05, 0.04] : [0.9, 0.9, 0.9] })
      g.box(0.7, 0.3, 0.16, 0.45, 0, 0, steel([0.2, 0.2, 0.2]))
      return g.geometry()
    }), x.material)
    arm.castShadow = true
    pivot.add(arm)
    pivot.userData.k = lane
    group.add(pivot)
    out.arms.push(arm)
    for (const e of [0, 1]) {
      const lamp = new T.Mesh(shape.tube(16), x.lampOff)
      lamp.applyMatrix4(m.clone().multiply(at((e - 0.5) * 0.84, 2.6, 0.135, 0, Math.PI / 2, 0, 0.2, 0.02, 0.2)))
      group.add(lamp)
      out.lamps[e].push(lamp)
    }
    if (rnd() < 0.85) for (let i = 0; i < 1 + Math.floor(rnd() * 3); i++) car(b, rnd, beside(x, s + lane * 1.9, mid + k * (12 + i * 6.4), 0.09, k > 0 ? 0 : Math.PI, true))
  }
  // Whistle board for the engineer, ahead of the crossing.
  x.avoid.push([s, 0, 7, true])
  return out
}

export function details(x) {
  const { route, batch: b, from, rnd, group, sign } = x, def = route.def, out = -def.side
  for (let s = Math.ceil(from / 1000) * 1000; s < from + CHUNK; s += 1000) {
    if (route.kindAt(s)) continue
    b.within(beside(x, s, out * 3.4, -0.4), () => {
      b.tube(0.045, 2, 0, 1, 0, steel([0.7, 0.7, 0.7]), 0, 0, 0, 8)
    })
    const m = new T.Mesh(shape.plane(), sign(plate(String(s / 1000), ['#f5f4ee', '#15181a'], { w: 128, h: 160, size: 84 })))
    m.applyMatrix4(beside(x, s, out * 3.4, 1.55, 0).multiply(at(0, 0, 0.06)))
    m.scale.set(0.4, 0.5, 1)
    group.add(m)
  }
  for (const l of route.limits) {
    if (l.at < from || l.at >= from + CHUNK || l.at < 100) continue
    const text = String(Math.round(def.sign === 'us' || def.sign === 'uk' ? l.kmh / 1.609344 : l.kmh))
    const style = { us: ['#f3f2ea', '#15181a'], uk: ['#ffffff', '#111111'], jp: ['#f5d327', '#15181a'], eu: ['#f5f4ee', '#15181a'] }[def.sign]
    const d = out * (def.wires ? 2.75 : 3.3)
    b.within(beside(x, l.at, d, -0.6), () => b.tube(0.05, 3.1, 0, 1.55, 0, steel([0.6, 0.6, 0.6]), 0, 0, 0, 8))
    const m = new T.Mesh(shape.plane(), sign(plate(text, style, { w: 224, h: 192, size: 124 })))
    m.applyMatrix4(beside(x, l.at, d, 2.2, 0).multiply(at(0, 0, 0.06)))
    m.scale.set(0.95, 0.8, 1)
    group.add(m)
  }
  // Relay cabinets, cable troughs and spare rail, which every line collects.
  for (let i = 0; i < 2; i++) {
    const s = from + rnd() * CHUNK
    if (route.kindAt(s) || rnd() < 0.5) continue
    b.within(beside(x, s, out * (4.9 + rnd()), 0, 0, true), () => {
      if (rnd() < 0.6) {
        b.box(0.8, 1.5, 1.3, 0, 0.75, 0, steel([0.55, 0.58, 0.57]))
        b.box(0.95, 0.12, 1.45, 0, 1.55, 0, steel([0.5, 0.52, 0.52]))
        b.box(1.1, 0.3, 1.6, 0, 0, 0, conc())
      } else for (let k = 0; k < 5; k++) b.box(0.24, 0.18, 2.5, (k % 3) * 0.3, 0.12 + (k > 2 ? 0.18 : 0), 0, { layer: L.planks, color: [0.5, 0.45, 0.42], tile: 0.4 }, 0.03 * k)
    })
  }
  if (def.biome === 'highland' || def.biome === 'alpine') {
    // Post and wire fence.
    for (let s = from; s < from + CHUNK; s += 5) {
      if (route.kindAt(s) || def.stations.some((p) => Math.abs(p.at + 40 - s) < 160) || def.crossings.some((c) => Math.abs(c - s) < 8)) continue
      const d = out * 11
      b.within(beside(x, s, d, 0, 0, true), () => b.box(0.09, 1.5, 0.09, 0, 0.45, 0, { layer: L.planks, color: [0.8, 0.76, 0.7], tile: 0.6 }))
      const a = beside(x, s, d, 0, 0, true).elements, c = beside(x, s + 5, d, 0, 0, true).elements
      if (route.kindAt(s + 5)) continue
      for (const y of [0.45, 0.8, 1.1]) x.lines.push(a[12], a[13] + y, a[14], c[12], c[13] + y, c[14])
    }
  }
}

const TOWN = {
  coast: { near: [['houses', 14, 6, 9, 'gable'], ['shops', 22, 7, 14, 'flat'], ['flats', 26, 24, 14, 'flat']], tints: ['#f7e3c4', '#cfe3e0', '#f3c9b2', '#fbf6ea', '#d8e2c2', '#f0b9a0'] },
  highland: { near: [['terrace', 12, 6, 7, 'gable'], ['houses', 10, 6, 8, 'gable']], tints: ['#e9e4d8', '#c9c2b4', '#d9cbb0'] },
  desert: { near: [['shops', 18, 7, 12, 'flat'], ['shed', 24, 7, 14, 'gable'], ['houses', 10, 6, 8, 'gable']], tints: ['#e3c7a0', '#d9a983', '#efe4d0'] },
  japan: { near: [['flats', 20, 24, 12, 'flat'], ['houses', 9, 6, 8, 'gable'], ['shops', 15, 14, 11, 'flat'], ['office', 24, 28, 16, 'flat'], ['tower', 26, 52, 26, 'flat']], tints: ['#e6e3dc', '#d3d7d9', '#e8d9c4', '#c8cfd2', '#f0ede6'] },
  alpine: { near: [['houses', 14, 6, 12, 'gable'], ['houses', 16, 9, 12, 'gable']], tints: ['#f3ead8', '#e9d3a8', '#f7f3ea', '#dcc7a8'] },
}
export function towns(x) {
  const { route, batch: b, from, rnd } = x, def = route.def, set = TOWN[def.biome]
  const density = route.sample(route.city, from + CHUNK / 2)
  const lone = density < 0.1
  const count = lone ? (rnd() < (def.biome === 'desert' ? 0.12 : 0.3) ? 1 : 0) : Math.round(density * (def.biome === 'japan' ? 30 : 15))
  for (let i = 0; i < count; i++) {
    const s = from + rnd() * CHUNK, side = rnd() < 0.5 ? -1 : 1
    let [kind, w, h, d, roof] = set.near[Math.floor(rnd() ** 1.3 * set.near.length)]
    const e = (lone ? 45 : 24) + rnd() ** 1.5 * 190 + d / 2 + (kind === 'tower' ? 60 : 0), dist = side > 0 ? Math.max(0, def.side * TRACKS) + 4 + e : Math.min(0, def.side * TRACKS) - 4 - e
    if (route.kindAt(s) === 2) continue
    if (def.crossings.some((c) => Math.abs(c - s) < 13)) continue
    const q = route.pose(s, dist, {}), y = route.ground(s, dist, q.x, q.z)
    if (def.biome === 'coast' && y < 1.2) continue
    const wet = route.sample(route.hillL, s) < 0.5 && side < 0 || route.sample(route.hillR, s) < 0.5 && side > 0
    if (wet && route.kindAt(s) !== 1) continue
    if (x.avoid.some((a) => !a[3] && Math.hypot(a[0] - s, a[1] - dist) < a[2] + w * 0.7)) continue
    const tint = hex(set.tints[Math.floor(rnd() * set.tints.length)])
    const m = at(q.x - x.origin.x, y - x.origin.y + 0.2, q.z - x.origin.z, -q.h + Math.PI / 2 + (rnd() < 0.8 ? 0 : (rnd() - 0.5) * 0.5))
    const r = building(b, rnd, m, kind, w, h * (0.8 + rnd() * 0.6), d, kind === 'tower' || kind === 'office' ? [1, 1, 1] : tint, roof)
    x.avoid.push([s, dist, r + 1.5])
    if (rnd() < 0.5 && !lone) car(b, rnd, at(q.x - x.origin.x, y - x.origin.y + 0.15, q.z - x.origin.z, -q.h).multiply(at(0, 0, r * 0.8 + 3, rnd() * 3)))
  }
}
