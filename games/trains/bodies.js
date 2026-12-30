import * as T from 'three'
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import { Kit, at, keep, shape } from './mesher.js'
import { metal, enamel } from './metal.js'
import { TALL, coat, mixed, skin } from './livery.js'
import { glow } from './world.js'
import { fan, fit, pod, shelter, undergear } from './fittings.js'
import { bent, drum, finesse, prism, soften, turned } from './forms.js'
import { random } from './util.js'
import { steamer, tender } from './steam.js'
import { axle, bogie, coupler, grab, hose, plow } from './running.js'

/** Closed cross-section: straight sides with a rounded roof. */
function ring({ b, y0, ys, yt, n = 3, tuck = 0.03, side = 6, roof = 18 }) {
  const out = []
  for (let i = 0; i <= side; i++) {
    const t = i / side, y = y0 + (ys - y0) * t
    out.push([-(b - tuck * (1 - t) ** 2 * 2), y])
  }
  for (let i = 1; i < roof; i++) {
    const a = Math.PI - (i / roof) * Math.PI, c = Math.cos(a), s = Math.sin(a)
    out.push([b * Math.sign(c) * Math.abs(c) ** (2 / n), ys + (yt - ys) * Math.abs(s) ** (2 / n)])
  }
  for (let i = side; i >= 0; i--) {
    const t = i / side, y = y0 + (ys - y0) * t
    out.push([b - tuck * (1 - t) ** 2 * 2, y])
  }
  return out
}
/** Skins a row of cross-sections, closing both ends. */
export function loft(sections, crease = 0.5, options = {}) {
  const rows = []
  // Subdivide long spans of a nose so highlights roll smoothly.
  const list = options.smooth ? spline(sections, options.smooth) : sections
  for (const s of list) rows.push({ z: s.z, p: ring({ ...options, ...s }) })
  const m = rows[0].p.length, pos = [], idx = []
  for (const r of rows) for (const [x, y] of r.p) pos.push(x, y, r.z)
  for (let r = 0; r < rows.length - 1; r++)
    for (let i = 0; i < m - 1; i++) {
      const a = r * m + i, b = a + 1, c = a + m, d = c + 1
      idx.push(a, c, b, b, c, d)
    }
  for (const [r, dir] of [[0, 1], [rows.length - 1, -1]]) {
    const row = rows[r], base = pos.length / 3
    let lo = 1e9, hi = -1e9
    for (const [, y] of row.p) (lo = Math.min(lo, y)), (hi = Math.max(hi, y))
    for (const [x, y] of row.p) pos.push(x, y, row.z)
    pos.push(0, (lo + hi) / 2, row.z)
    for (let i = 0; i < m; i++) {
      const a = base + i, b = base + ((i + 1) % m), c = base + m
      dir > 0 ? idx.push(a, b, c) : idx.push(a, c, b)
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  const c = toCreasedNormals(g, crease)
  c.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array((c.attributes.position.count) * 2), 2))
  return c
}
function spline(list, step) {
  const out = []
  const keys = ['b', 'y0', 'ys', 'yt', 'n']
  const val = (i, k) => list[Math.max(0, Math.min(list.length - 1, i))][k]
  for (let i = 0; i < list.length - 1; i++) {
    const a = list[i], b = list[i + 1], n = b.z - a.z > 4 ? 1 : Math.max(1, Math.ceil((b.z - a.z) / step))
    for (let j = 0; j < n; j++) {
      const t = j / n, s = { ...a, z: a.z + (b.z - a.z) * t }
      for (const k of keys) {
        if (a[k] == null) continue
        // Monotone cubic: no overshoot between stations.
        const dz = b.z - a.z, d = (val(i + 1, k) - val(i, k)) / dz
        const before = i ? (val(i, k) - val(i - 1, k)) / (list[i].z - list[i - 1].z) : d
        const after = i + 2 < list.length ? (val(i + 2, k) - val(i + 1, k)) / (list[i + 2].z - list[i + 1].z) : 0
        const m0 = before * d <= 0 ? 0 : (2 * before * d) / (before + d), m1 = after * d <= 0 ? 0 : (2 * after * d) / (after + d)
        const t2 = t * t, t3 = t2 * t
        s[k] = (2 * t3 - 3 * t2 + 1) * a[k] + (t3 - 2 * t2 + t) * m0 * dz + (3 * t2 - 2 * t3) * b[k] + (t3 - t2) * m1 * dz
      }
      out.push(s)
    }
  }
  out.push(list[list.length - 1])
  return out
}

function wheels(vehicle, bogies) {
  const n = bogies.reduce((s, b) => s + b.axles.length, 0)
  if (!n) return
  const byRadius = new Map()
  bogies.forEach((b) => b.axles.forEach((z) => (byRadius.get(b.r) ?? byRadius.set(b.r, []).get(b.r)).push([b, z])))
  vehicle.wheelsets = [...byRadius].map(([r, list]) => {
    const near = axle(r), mesh = new T.InstancedMesh(near, metal('wheel'), list.length)
    mesh.castShadow = true
    // The whole vehicle bounds its wheels, wherever they have turned to.
    mesh.boundingSphere = new T.Sphere(new T.Vector3(), vehicle.length / 2 + 1)
    vehicle.group.add(mesh)
    return { mesh, r, list, near }
  })
}

const rail = (k, name, points, r = 0.017) => {
  for (let i = 1; i < points.length; i++) k.of(metal(name)).rod(points[i - 1], points[i], r, {}, 8)
}
function ladder(k, x, z, y0, y1, w = 0.45, name = 'gray') {
  for (const s of [-w / 2, w / 2]) rail(k, name, [[x, y0, z + s], [x, y1, z + s]], 0.018)
  for (const y of [y0 + 0.35, (y0 + y1) / 2, y1 - 0.25]) for (const s of [-w / 2, w / 2]) rail(k, name, [[x, y, z + s], [x - Math.sign(x) * 0.09, y, z + s]], 0.012)
  for (let y = y0 + 0.08; y < y1; y += 0.32) rail(k, name, [[x, y, z - w / 2], [x, y, z + w / 2]], 0.013)
}
function horn(k, x, y, z, n = 5) {
  const b = k.of(metal('gray'))
  for (let i = 0; i < n; i++) {
    const l = 0.3 + 0.09 * ((i * 2) % 5), s = (i - (n - 1) / 2) * 0.13, back = i % 3 === 1 ? -1 : 1
    b.add(keep('trumpet', () => new T.LatheGeometry([[0.02, 0], [0.022, 0.5], [0.04, 0.82], [0.085, 1], [0.08, 1], [0.035, 0.82]].map((p) => new T.Vector2(...p)), 14).rotateX(-Math.PI / 2)), at(x + s, y + 0.14 + (i % 2) * 0.1, z, back > 0 ? 0 : Math.PI, 0, 0, 1, 1, l), {})
  }
  b.box(n * 0.13, 0.06, 0.09, x, y + 0.05, z, {})
}

class Vehicle {
  constructor(length) {
    this.length = length
    this.group = new T.Group()
    this.bogies = []
    this.shell = new T.Group() // hidden while the camera is inside
    this.group.add(this.shell)
    this.lamps = []
  }
  bogie(z, axles, r, style) {
    const b = bogie(axles, r, style)
    b.z = z
    b.group.position.z = z
    this.bogies.push(b)
    this.group.add(b.group)
    return b
  }
  /** Fits real seals, louvers and rails over the painted shell. */
  dress(k, mat, meshes) {
    fit(mat.userData.parts, meshes, k, this.length, quality() > 120)
  }
  finish() {
    shelter(this.group)
    wheels(this, this.bogies)
    this.group.traverse((o) => o.isMesh && ((o.matrixAutoUpdate = o === this.group), o.updateMatrix()))
    return this
  }
  addLamp(kind, x, y, z, size, r) {
    if (kind !== 'tail' && this.hull) {
      // Seat the lens on the actual nose surface.
      const hit = new T.Raycaster(new T.Vector3(x, y, -this.length), new T.Vector3(0, 0, 1)).intersectObject(this.hull)[0]
      if (hit) z = hit.point.z - 0.015
    }
    const lens = new T.Mesh(keep('lens' + r, () => new T.SphereGeometry(r, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 1, 0.45)), metal('lens'))
    lens.position.set(x, y, z)
    const halo = glow(kind === 'tail' ? '#ff2a14' : '#ffe9c4', size, kind === 'tail' ? 0.9 : 1.4)
    halo.position.set(x, y, z - (kind === 'tail' ? -0.06 : 0.06))
    halo.visible = false
    if (kind === 'tail') lens.rotation.y = Math.PI
    this.shell.add(lens, halo)
    this.lamps.push({ kind, lens, halo, size })
  }
  setLamps(level, tail) {
    for (const l of this.lamps) {
      const on = l.kind === 'tail' ? tail : l.kind === 'ditch' ? level > 1 : level > 0
      l.lens.material = on ? metal(l.kind === 'tail' ? 'tail' : 'lamp') : metal('lens')
      l.halo.visible = on
      l.halo.scale.setScalar(l.size * (level > 1 || l.kind === 'tail' ? 1 : 0.55))
    }
  }
}

const under = (k, half, y, from, to, seed) => undergear(k, y, from, to, half, seed)

const NOSE = {
  charger: [
    [-10.86, 1.02, 0.36, 1.5, 1.86, 6], [-10.6, 1.3, 0.34, 1.78, 2.12, 6], [-10.1, 1.41, 0.32, 1.98, 2.42, 6], [-9.75, 1.45, 0.32, 2.2, 2.78, 6], [-9.0, 1.48, 0.32, 2.86, 3.62, 6], [-8.55, 1.49, 0.32, 3.02, 3.84, 5],
  ],
  bulldog: [
    [-7.74, 0.5, 0.75, 1.5, 1.95, 2.3], [-7.66, 0.86, 0.6, 1.66, 2.42, 2.3], [-7.46, 1.12, 0.5, 1.9, 2.8, 2.4], [-7.1, 1.33, 0.46, 2.2, 3.08, 2.5], [-6.6, 1.45, 0.46, 2.45, 3.26, 2.7], [-6.2, 1.49, 0.46, 2.62, 3.42, 2.8], [-5.72, 1.51, 0.46, 3.22, 4.18, 2.7], [-5.25, 1.51, 0.46, 3.4, 4.45, 2.6],
  ],
  wedge: [
    [-8.9, 1.02, 0.42, 1.05, 1.3, 7], [-8.75, 1.2, 0.36, 1.2, 1.5, 7], [-8.2, 1.29, 0.34, 1.42, 1.86, 7], [-7.35, 1.34, 0.34, 1.9, 2.42, 7], [-6.2, 1.37, 0.34, 2.86, 3.55, 5], [-5.7, 1.37, 0.34, 3.0, 3.9, 3.2],
  ],
  duckbill: [
    [-13.66, 0.62, 0.42, 0.72, 0.98, 2.4], [-13.4, 0.98, 0.34, 0.86, 1.26, 2.4], [-12.6, 1.28, 0.3, 1.05, 1.62, 2.3], [-11.2, 1.48, 0.3, 1.3, 2.0, 2.2], [-9.4, 1.6, 0.3, 1.62, 2.4, 2.2], [-7.9, 1.65, 0.3, 1.9, 2.68, 2.3], [-6.9, 1.67, 0.3, 2.1, 2.95, 2.4], [-5.6, 1.68, 0.3, 2.35, 3.42, 2.4], [-4.4, 1.68, 0.3, 2.5, 3.6, 2.5],
  ],
  ogive: [
    [-12.84, 0.42, 0.62, 0.95, 1.3, 2], [-12.66, 0.82, 0.44, 1.08, 1.68, 2.05], [-12.0, 1.13, 0.36, 1.32, 2.16, 2.1], [-10.9, 1.32, 0.32, 1.66, 2.72, 2.15], [-9.6, 1.42, 0.32, 2.05, 3.22, 2.2], [-8.2, 1.465, 0.32, 2.42, 3.66, 2.3], [-6.8, 1.475, 0.32, 2.7, 3.89, 2.4],
  ],
  euro: [
    [-9.65, 1.18, 0.4, 1.78, 2.05, 7], [-9.45, 1.36, 0.36, 1.95, 2.3, 7], [-9.0, 1.45, 0.34, 2.35, 2.9, 7], [-8.35, 1.49, 0.34, 2.95, 3.66, 6], [-7.8, 1.5, 0.34, 3.15, 3.86, 5],
  ],
  box: [
    [-9.2, 1.4, 0.95, 2.75, 3.52, 3.4], [-9.06, 1.49, 0.92, 2.82, 3.7, 3.2],
  ],
}
const N = ([z, b, y0, ys, yt, n]) => ({ z, b, y0, ys, yt, n })
function hull(shapeName, L, twoEnded) {
  const s = NOSE[shapeName].map(N), last = s[s.length - 1]
  if (twoEnded) return [...s, ...s.map((v) => ({ ...v, z: -v.z })).reverse()]
  return [...s, { ...last, z: L / 2 - 0.08 }, { ...last, b: last.b - 0.06, yt: last.yt - 0.05, z: L / 2 }]
}

// Each drawing adds the seams, doors, glazing and lettering for one shape.
const DRAW = {
  charger(p, c, L) {
    coat(p, c, { y0: 0.35, y1: 3.84, mid: 2.1, nose: 4.6 })
    p.rect(0, 0, L, 0.62, c.under)
    p.door(2.72, 1.35, 0.72, 2.02, {})
    p.glassPoly([[1.42, 2.35], [2.42, 2.35], [2.42, 3.16], [2.12, 3.2]])
    for (const [a, w] of [[5.0, 2.3], [7.6, 2.3], [15.2, 2.3], [17.8, 2.0]]) p.grille(a, 2.45, w, 0.85, 0.075)
    p.grille(10.4, 1.05, 3.4, 0.62, 0.065, true)
    for (const a of [4.4, 7.45, 10.15, 14.9, 17.65, 20.1]) p.seam(a, 0.6, a, 3.35)
    p.seam(3.7, 0.95, L, 0.95)
    p.door(20.3, 1.35, 0.7, 2.0, {})
    p.text(c.title, 12.4, 2.62, 0.62, c.pattern === 'plain' ? c.line : ['swoosh', 'pinstripe', 'nose'].includes(c.pattern) ? c.band : c.line, { italic: true, weight: 900, spacing: 1 })
    p.text(c.number, 4.0, 1.12, 0.3, contrast(c.pattern === 'swoosh' ? c.band : c.body))
    p.view = 'front'
    p.poly([[-1.5, 2.28], [1.5, 2.28], [1.4, 3.42], [-1.4, 3.42]], '#101214')
    for (const s of [-1, 1]) p.rect(s > 0 ? 0.62 : -1.12, 1.26, 0.5, 0.3, '#15181a', 0.09)
    p.glassPoly([[-1.24, 2.42], [-0.07, 2.42], [-0.07, 3.3], [-1.06, 3.3]], { frame: 0.06 })
    p.glassPoly([[1.24, 2.42], [0.07, 2.42], [0.07, 3.3], [1.06, 3.3]], { frame: 0.06 })
    p.outline(-0.42, 0.72, 0.84, 1.25, 0.06)
    p.text(c.number, 0, 2.08, 0.24, contrast(c.pattern === 'swoosh' || c.pattern === 'split' ? c.band : c.body))
    p.rect(-1.5, 0, 3, 0.62, c.under)
  },
  bulldog(p, c, L) {
    const steel = c.pattern === 'bonnet'
    coat(p, c, { y0: 0.46, y1: 4.45, mid: 2.2, nose: 3.6 })
    if (steel) flutes(p, 5.2, L, 0.6, 1.6, c)
    p.door(2.78, 1.35, 0.66, 1.95, { color: null })
    p.glassPoly([[1.74, 2.72], [2.55, 2.72], [2.55, 3.36], [2.0, 3.36]])
    for (const a of [5.4, 8.1, 10.8]) p.porthole ? 0 : (p.glass(a, 2.45, 0.52, 0.52, { r: 0.26 }))
    p.grille(4.4, 3.3, 10.2, 0.6, 0.06, true, 0.4)
    for (const a of [3.8, 6.8, 9.5, 12.3, 14.3]) p.seam(a, 0.6, a, 3.3)
    p.rivets(3.8, 3.22, L - 0.2, 3.22, 0.08)
    p.text(c.title, 9.6, 1.78, 0.42, contrast(c.pattern === 'bands' ? c.band : c.body), { spacing: 22 })
    p.text(c.number, 13.4, 2.5, 0.3, contrast(c.body))
    p.view = 'front'
    for (const s of [-1, 1]) p.glassPoly([[s * 0.06, 3.42], [s * 0.98, 3.42], [s * 1.08, 3.62], [s * 0.86, 4.02], [s * 0.06, 4.02]], { frame: 0.05 })
    p.outline(-0.36, 1.2, 0.72, 1.4, 0.08)
    p.rect(-0.22, 2.42, 0.44, 0.44, '#15171a', 0.22)
    if (steel) {
      p.poly([[-0.62, 1.72], [0.62, 1.72], [0.5, 2.24], [-0.5, 2.24]], c.line)
      p.text('MAINLINE', 0, 1.87, 0.2, '#1b1c1d')
    } else p.text(c.number, 0, 1.75, 0.26, contrast(c.body))
  },
  wedge(p, c, L) {
    coat(p, c, { y0: 0.4, y1: 3.9, mid: 2.05, nose: 3.4 })
    if (c.pattern === 'split') p.poly([[-1, 0], [-1, 4], [2.4, 4], [4.1, 0]], c.band)
    p.rect(0, 0, L, 0.72, c.under)
    p.door(3.15, 1.28, 0.66, 2.0, {})
    p.glassPoly([[1.98, 2.0], [2.95, 2.0], [2.95, 2.72], [2.62, 2.72]])
    for (const [a, w] of [[4.9, 2.1], [7.4, 1.7]]) p.grille(a, 1.15, w, 1.85, 0.08)
    p.grille(11.8, 1.5, 1.5, 1.5, 0.08)
    p.grille(9.6, 2.5, 1.6, 0.6, 0.07)
    for (const a of [4.6, 9.3, 11.5, 14.9]) p.seam(a, 0.8, a, 3.2)
    p.door(15.9, 1.28, 0.7, 2.0, {})
    p.text(c.title, 14.3, 2.05, 0.4, contrast(c.pattern === 'bands' ? c.band : c.body), { italic: true, weight: 900 })
    p.text('43 ' + c.number, 4.35, 0.85, 0.17, contrast(c.pattern === 'split' ? c.band : c.body))
    p.view = 'front'
    const nose = c.pattern === 'split' ? c.band : '#f3c613'
    p.rect(-2, 0, 4, 2.2, nose)
    p.glassPoly([[-1.12, 2.28], [1.12, 2.28], [1.02, 3.22], [-1.02, 3.22]], { frame: 0.08 })
    p.rect(-0.98, 1.2, 1.96, 0.36, '#15181a', 0.08)
    p.seam(-1.1, 1.72, 1.1, 1.72)
  },
  duckbill(p, c, L) {
    coat(p, c, { y0: 0.3, y1: 3.6, mid: 1.72, nose: 9 })
    p.rect(0, 0, L, 0.68, c.under)
    p.seam(2, 0.68, L, 0.68)
    p.door(10.0, 1.2, 0.72, 1.9, {})
    p.glassPoly([[7.7, 2.42], [8.7, 2.34], [8.7, 2.72], [8.3, 2.8]])
    p.door(12.3, 1.2, 0.78, 1.95, { see: true })
    for (let a = 13.9; a < L - 2.2; a += 1.04) p.glass(a, 1.95, 0.62, 0.6, { r: 0.13, see: true, frame: 0.02 })
    p.door(L - 1.6, 1.2, 0.78, 1.95, { see: true })
    p.text(c.title, 11.45, 2.62, 0.2, c.band, { italic: true })
    p.text('N' + c.number, 11.45, 2.3, 0.2, c.band)
    p.view = 'front'
    p.glassPoly([[-0.98, 2.62], [0.98, 2.62], [0.9, 3.0, 0.7, 3.2, 0.5, 3.24], [-0.5, 3.24], [-0.7, 3.2, -0.9, 3.0, -0.98, 2.62]], { frame: 0.05 })
    p.stroke([[-0.5, 0.6], [-0.35, 1.5], [0.35, 1.5], [0.5, 0.6]], 'rgba(0,0,0,.35)', 0.02)
    for (const s of [-1, 1]) p.poly([[s * 0.72, 1.62], [s * 1.3, 1.82], [s * 1.18, 2.02], [s * 0.7, 1.78]], '#0e1114')
  },
  ogive(p, c, L) {
    coat(p, c, { y0: 0.32, y1: 3.89, mid: 2.3, nose: 7 })
    p.rect(0, 0, L, 0.7, c.under)
    p.glassPoly([[3.2, 2.42], [5.3, 2.2], [5.3, 2.95], [4.1, 2.98]])
    p.rect(6.4, 1.98, L - 8.6, 0.98, '#0c0f11', 0.16)
    p.glass(6.5, 2.02, L - 8.8, 0.9, { r: 0.14, see: true, trim: null })
    for (let a = 8.3; a < L - 3; a += 1.9) p.rect(a, 2.02, 0.12, 0.9, '#0a0c0d')
    p.door(L - 1.75, 1.05, 0.86, 2.0, { see: true })
    p.door(5.4, 1.05, 0.66, 1.95, { window: true })
    p.text(c.title, 9, 1.5, 0.28, c.line, { italic: true, weight: 900 })
    p.text(c.number, 4.7, 1.35, 0.2, '#5b636a')
    p.view = 'front'
    p.glassPoly([[-0.92, 2.32], [0.92, 2.32], [0.98, 2.8, 0.86, 3.2, 0.52, 3.42], [-0.52, 3.42], [-0.86, 3.2, -0.98, 2.8, -0.92, 2.32]], { frame: 0.07 })
    for (const s of [-1, 1]) p.poly([[s * 0.42, 1.42], [s * 0.95, 1.62], [s * 0.98, 1.84], [s * 0.42, 1.62]], '#0d1013')
    p.stroke([[-0.4, 0.75], [-0.34, 1.32], [0.34, 1.32], [0.4, 0.75]], 'rgba(0,0,0,.4)', 0.02)
  },
  euro(p, c, L) {
    coat(p, c, { y0: 0.4, y1: 3.86, mid: 2.1, nose: 4 })
    p.rect(0, 0, L, 0.66, c.under)
    for (const e of [0, 1]) {
      const f = (a, w = 0) => (e ? L - a - w : a)
      p.door(f(2.62, 0.7), 1.25, 0.7, 2.02, {})
      p.glassPoly([[f(1.35), 2.32], [f(2.3), 2.32], [f(2.3), 3.1], [f(1.92), 3.12]])
      p.text(c.number, f(3.9), 1.0, 0.26, contrast(c.body))
    }
    for (let i = 0; i < 4; i++) p.grille(4.6 + i * 2.62, 2.7, 2.4, 0.62, 0.07)
    for (const a of [4.35, 6.97, 9.6, 12.2, 14.9]) p.seam(a, 0.7, a, 3.4)
    p.text(c.title, L / 2, 1.5, 0.74, contrast(c.body), { weight: 900, italic: true })
    p.view = 'front'
    p.glassPoly([[-1.26, 2.3], [1.26, 2.3], [1.12, 3.32], [-1.12, 3.32]], { frame: 0.08 })
    p.rect(-0.02, 2.3, 0.04, 1.02, '#0a0b0c')
    p.rect(-1.5, 1.15, 3, 0.3, 'rgba(0,0,0,.82)', 0.05)
    p.text(c.number, 0, 1.72, 0.22, contrast(c.body))
    p.rect(-1.5, 0, 3, 0.66, c.under)
  },
  box(p, c, L, tail) {
    coat(p, c, { y0: 0.92, y1: 3.7, mid: c.pattern === 'bands' ? 1.55 : 2.1, nose: 1.4 })
    if (c.pattern === 'bands') {
      p.rect(0, 0.9, L, 2.9, c.body)
      p.rect(0, 1.18, L, 0.26, c.band)
      flutes(p, 0, L, 0.92, 1.16, c)
    }
    metroSide(p, c, L, 1.4)
    p.view = 'front'
    p.rect(-2, 0, 4, 5, '#14171a')
    p.rect(-1.5, 0.9, 3, 0.62, c.body)
    p.glassPoly([[-1.26, 2.05], [-0.42, 2.05], [-0.42, 3.05], [-1.26, 3.05]], { frame: 0.04 })
    p.glassPoly([[1.26, 2.05], [0.42, 2.05], [0.42, 3.05], [1.26, 3.05]], { frame: 0.04 })
    p.outline(-0.34, 1.05, 0.68, 2.05)
    p.glass(-0.24, 2.05, 0.48, 0.95, { r: 0.05 })
    p.rect(-0.95, 3.16, 1.9, 0.26, '#050505', 0.03)
    p.text('EXPRESS', 0.3, 3.215, 0.17, '#ffb42a', { font: 'B612' })
    p.rect(-0.9, 3.17, 0.36, 0.24, '#c3261f', 0.12)
    p.text(String(c.number % 7 || 7), -0.72, 3.215, 0.2, '#ffffff')
  },
}
export const contrast = (c) => {
  const k = new T.Color(c)
  return k.r * 0.3 + k.g * 0.59 + k.b * 0.11 > 0.22 ? '#16191c' : '#f4f3ec'
}
function flutes(p, a, b, y0, y1, c) {
  const n = Math.round((y1 - y0) / 0.075), h = (y1 - y0) / n
  p.relief((x) => {
    for (let i = 0; i < n; i++) {
      const g = x.createLinearGradient(0, y0 + i * h, 0, y0 + (i + 1) * h)
      g.addColorStop(0, 'rgb(60,60,0)')
      g.addColorStop(0.5, 'rgb(215,42,0)')
      g.addColorStop(1, 'rgb(60,60,0)')
      x.fillStyle = g
      x.fillRect(a, y0 + i * h, b - a, h)
    }
  })
  p.each((x) => {
    for (let i = 0; i < n; i++) {
      x.fillStyle = 'rgba(0,0,0,.2)'
      x.fillRect(a, y0 + i * h, b - a, h * 0.18)
      x.fillStyle = 'rgba(255,255,255,.16)'
      x.fillRect(a, y0 + (i + 0.45) * h, b - a, h * 0.25)
    }
  })
}
function metroSide(p, c, L, from) {
  const doors = [0.16, 0.39, 0.62, 0.85].map((t) => t * L)
  for (const a of doors) {
    for (const s of [0, 1]) {
      p.rect(a - 0.66 + s * 0.67, 1.15, 0.65, 1.98, mixed(c.body, '#8c9296', 0.45), 0.03)
      p.outline(a - 0.66 + s * 0.67, 1.15, 0.65, 1.98)
      p.glass(a - 0.55 + s * 0.67, 1.98, 0.43, 0.92, { r: 0.06, see: true })
    }
  }
  for (let i = 0; i < 3; i++) p.glass(doors[i] + 0.98, 1.95, doors[i + 1] - doors[i] - 1.96, 0.88, { r: 0.07, see: true })
  if (from) p.glassPoly([[0.45, 2.05], [1.25, 2.05], [1.25, 2.85], [0.45, 2.85]])
  p.text(c.number, 0.9, 1.6, 0.17, contrast(c.body))
}

function pantograph(vehicle, z, y, raised = true) {
  const k = new Kit({ soft: true }), d = k.of(metal('gray')), top = 5.42
  for (const s of [-1, 1]) for (const e of [-1, 1]) k.of(metal('porcelain')).add(keep('insulator', () => new T.LatheGeometry([[0.05, 0], [0.11, 0.03], [0.05, 0.07], [0.11, 0.1], [0.05, 0.14], [0.11, 0.17], [0.05, 0.21], [0.05, 0.25]].map((q) => new T.Vector2(...q)), 14)), at(s * 0.55, y, z + e * 0.6), {})
  d.box(1.3, 0.06, 0.08, 0, y + 0.27, z - 0.6, {})
  d.box(1.3, 0.06, 0.08, 0, y + 0.27, z + 0.6, {})
  for (const s of [-1, 1]) d.box(0.08, 0.06, 1.3, s * 0.45, y + 0.27, z, {})
  const knee = raised ? [0, y + 0.3 + (top - y) * 0.42, z + 1.15] : [0, y + 0.42, z + 1.2], head = raised ? [0, top - 0.09, z - 0.05] : [0, y + 0.5, z - 0.4]
  d.rod([0, y + 0.3, z - 0.55], knee, 0.05, {})
  d.rod([0.12, y + 0.3, z - 0.3], knee, 0.018, {})
  for (const s of [-1, 1]) d.rod(knee, [s * 0.32, head[1], head[2]], 0.026, {})
  for (const e of [-0.16, 0.16]) {
    k.of(metal('black')).box(1.2, 0.035, 0.045, 0, head[1] + 0.06, head[2] + e, {})
    for (const s of [-1, 1]) d.rod([s * 0.6, head[1] + 0.06, head[2] + e], [s * 0.86, head[1] - 0.12, head[2] + e], 0.014, {})
  }
  d.box(0.05, 0.05, 0.4, 0.32, head[1], head[2], {})
  d.box(0.05, 0.05, 0.4, -0.32, head[1], head[2], {})
  k.build(vehicle.shell)
}

const quality = () => Vehicle.px ?? 150
/** Lead unit, rebuilt whenever the livery changes. */
export function locomotive(train, c) {
  const { body } = train
  if (body.shape === 'steam') return steamer(train, c, { Vehicle, coupler, rail, ladder, axle })
  const L = body.length, v = new Vehicle(L), k = new Kit({ soft: true })
  if (body.shape === 'hood') return hood(train, c, v, k)
  const metalSkin = c.pattern === 'bonnet' || (train.id === 'metro' && c.pattern === 'bands')
  const top = body.height
  const mat = skin(L, body.width, quality(), (p) => DRAW[body.shape](p, c, L), {
    nose: { charger: 2.6, bulldog: 2.6, wedge: 3.4, duckbill: 9.4, ogive: 6.6, euro: 2, box: 0.6 }[body.shape],
    roof: c.roof, roofFrom: { charger: 3.42, bulldog: 4.02, wedge: 3.38, duckbill: 3.12, ogive: 3.35, euro: 3.44, box: 3.2 }[body.shape],
    cut: ['charger', 'wedge', 'euro', 'bulldog'].includes(body.shape) && body.bogies.length === 2 ? [...body.bogies, Math.max(...body.axles) + body.wheel + 0.32, body.wheel * 2 + 0.06] : null,
    wear: c.wear, metal: metalSkin ? 0.82 : 0, shine: metalSkin ? 0.34 : 0.3, floor: 1.2, ceiling: body.shape === 'duckbill' ? 3.25 : 3.35, seats: 1.04, seat: { duckbill: '#23457a', ogive: '#23344e', box: '#4a5560' }[body.shape],
  })
  v.free = mat.userData.free
  const rounded = ['duckbill', 'ogive', 'bulldog'].includes(body.shape)
  const shell = new T.Mesh(loft(hull(body.shape, L, body.shape === 'euro'), rounded ? 0.9 : 0.42, { smooth: rounded ? 0.18 : 0.35 }), mat)
  shell.castShadow = shell.receiveShadow = true
  v.shell.add(shell)
  v.hull = shell
  v.dress(k, mat, [shell])
  const dark = k.of(metal('chassis')), gray = k.of(metal('gray'))
  const [ax] = [body.axles], r = body.wheel
  for (const z of body.bogies) v.bogie(z, ax, r, ['duckbill', 'ogive', 'box'].includes(body.shape) ? 'coach' : 'power')
  dark.box(2.3, 0.3, L - 2.4, 0, 0.98, 0, {})
  under(k, 1.36, 1.02, body.bogies[0] + 2.2, body.bogies[1] - 2.2, L * 7)
  const z0 = -L / 2
  if (body.shape === 'charger') {
    // Coupler shroud, plow, steps, mirrors, roof gear.
    dark.box(2.3, 0.5, 0.22, 0, 0.42, z0 + 0.35, {}, 0, 0.25)
    coupler(k, z0 + 0.05, -1)
    coupler(k, L / 2, 1)
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) dark.box(0.32, 0.04, 0.6, s * 1.38, 0.42 + i * 0.32, z0 + 3.05, {})
      gray.box(0.1, 0.42, 0.24, s * 1.62, 2.75, z0 + 2.32, {})
      gray.rod([s * 1.48, 2.9, z0 + 2.36], [s * 1.6, 2.9, z0 + 2.34], 0.02, {})
    }
    for (const z of [-3.4, -1.2, 1, 3.2]) fan(k, 0, top - 0.03, z, 0.72, 0.1)
    pod(k, 1.5, 0.22, 2.2, 0, top + 0.05, 6.2)
    k.of(metal('black')).box(0.9, 0.3, 0.5, 0, top + 0.1, 8.6, {})
    horn(k, 0, top - 0.02, -6.7)
    pod(k, 1.5, 0.3, 0.7, 0, top + 0.02, -7.9)
    for (const s of [-1, 1]) {
      v.addLamp('head', s * 0.16, 3.56, z0 + 1.98, 3.2, 0.09)
      v.addLamp('ditch', s * 0.86, 1.42, z0 + 0.12, 2.6, 0.1)
      v.addLamp('tail', s * 1.1, 1.5, L / 2 + 0.02, 0.8, 0.06)
    }
    k.of(metal('black')).box(0.62, 0.26, 0.4, 0, 3.55, z0 + 2.18, {})
  } else if (body.shape === 'bulldog') {
    dark.box(2.0, 0.42, 0.3, 0, 0.42, z0 + 0.42, {}, 0, 0.3)
    coupler(k, z0 + 0.15, -1)
    coupler(k, L / 2, 1)
    v.addLamp('head', 0, 2.64, z0 + 0.42, 3.4, 0.16)
    k.of(metal('chrome')).add(keep('ring17', () => new T.TorusGeometry(0.2, 0.03, 8, 28)), at(0, 2.64, z0 + 0.44, 0, 0.12), {})
    for (const s of [-1, 1]) {
      v.addLamp('tail', s * 1.05, 2.4, L / 2 + 0.02, 0.8, 0.06)
      for (let i = 0; i < 3; i++) dark.box(0.3, 0.04, 0.55, s * 1.4, 0.45 + i * 0.32, z0 + 3.1, {})
      gray.box(0.36, 0.2, 0.16, s * 0.92, 3.02, z0 + 1.35, {}, s * -0.5, -0.2)
    }
    for (const z of [-0.6, 1, 2.6, 4.2]) fan(k, 0, top - 0.04, z, 0.5, 0.11)
    for (const z of [-2, 6]) k.of(metal('black')).box(0.55, 0.22, 0.9, 0, top + 0.06, z, {})
    horn(k, 0.55, top - 0.12, -4.4, 3)
  } else if (body.shape === 'wedge') {
    dark.box(2.1, 0.5, 0.3, 0, 0.5, z0 + 0.35, {}, 0, 0.3)
    coupler(k, L / 2, 1, 'buffers')
    for (const s of [-1, 1]) {
      v.addLamp('head', s * 0.72, 1.38, z0 + 0.14, 2.4, 0.11)
      v.addLamp('ditch', s * 0.42, 1.38, z0 + 0.12, 1.4, 0.07)
    }
    k.of(metal('black')).box(1.7, 0.2, 2.4, 0, top + 0.02, -1.2, {})
    k.of(metal('black')).box(0.8, 0.3, 1.1, 0, top + 0.08, 1.4, {})
    for (const z of [4.4, 5.9]) fan(k, 0, top - 0.04, z, 0.6, 0.11)
  } else if (body.shape === 'duckbill' || body.shape === 'ogive') {
    const duck = body.shape === 'duckbill'
    for (const s of [-1, 1]) {
      v.addLamp('head', s * (duck ? 1.0 : 0.72), duck ? 1.78 : 1.65, z0 + (duck ? 2.45 : 0.72), 2.6, 0.1)
      v.addLamp('ditch', s * (duck ? 0.86 : 0.55), duck ? 1.7 : 1.56, z0 + (duck ? 2.05 : 0.48), 1.6, 0.06)
    }
    dark.box(body.width - 0.35, 0.36, L - 7, 0, 0.62, 2.6, {})
    if (!duck) pantograph(v, 9.4, top)
    pod(k, 1.6, 0.22, 3, 0, top + 0.02, duck ? 7 : 4)
  } else if (body.shape === 'euro') {
    for (const e of [-1, 1]) coupler(k, (e * L) / 2 - e * 0.1, e, 'buffers')
    dark.box(2.2, 0.4, 0.2, 0, 0.42, z0 + 0.3, {}, 0, 0.25)
    pantograph(v, -5.6, top - 0.24, false)
    pantograph(v, 5.6, top - 0.24, true)
    pod(k, 1.9, 0.26, 5.6, 0, top - 0.16, 0)
    for (const z of [-2, 0, 2]) fan(k, 0, top - 0.02, z, 0.48, 0.09)
    rail(k, 'copper', [[0.6, top + 0.25, -4.9], [0.6, top + 0.32, 0], [0.6, top + 0.25, 4.9]], 0.02)
    for (const z of [-3.4, 0, 3.4]) k.of(metal('porcelain')).tube(0.07, 0.3, 0.6, top + 0.12, z, {}, 0, 0, 0, 10)
    for (const s of [-1, 1]) {
      v.addLamp('head', s * 0.98, 1.3, z0 + 0.06, 2.4, 0.1)
      v.addLamp('ditch', s * 0.7, 1.3, z0 + 0.04, 1.2, 0.065)
      v.addLamp('tail', s * 0.98, 1.3, L / 2 - 0.02, 0.9, 0.08)
      gray.box(0.1, 0.4, 0.22, s * 1.62, 2.72, z0 + 1.55, {})
    }
    v.addLamp('head', 0, 3.42, z0 + 1.18, 2.2, 0.09)
  } else {
    coupler(k, z0 + 0.1, -1)
    coupler(k, L / 2, 1)
    for (const s of [-1, 1]) {
      v.addLamp('head', s * 1.02, 1.32, z0 - 0.02, 2.2, 0.09)
      v.addLamp('tail', s * 1.05, 3.2, z0 - 0.01, 0.01, 0.05)
    }
    pod(k, 1.9, 0.3, 4, 0, top + 0.05, -3)
    pod(k, 1.9, 0.3, 4, 0, top + 0.05, 4)
    under(k, 1.38, 1.0, -4, 4, 9)
  }
  // Windshield wipers rest on the glass.
  const wiper = { charger: [[-0.55, 2.3, z0 + 1.02], [0.55, 2.3, z0 + 1.02]], euro: [[-0.5, 2.22, z0 + 0.4], [0.5, 2.22, z0 + 0.4]], wedge: [[-0.35, 2.2, z0 + 1.08]], box: [[0.8, 2.0, z0 - 0.03], [-0.8, 2.0, z0 - 0.03]], bulldog: [[-0.4, 3.4, z0 + 1.46], [0.4, 3.4, z0 + 1.46]] }[body.shape]
  for (const [x, y, z] of wiper ?? []) k.of(metal('black')).rod([x, y, z], [x + 0.3, y + 0.62, z + { charger: 0.52, euro: 0.42, wedge: 0.75, box: -0.01, bulldog: 0.42 }[body.shape]], 0.012, {})
  k.build(v.shell)
  return v.finish()
}

function hood(train, c, v, k) {
  const { body } = train, L = body.length, wide = body.wide, z0 = -L / 2, deck = 1.62, T0 = body.height
  const mat = skin(L, body.width, quality(), (p) => {
    coat(p, c, { y0: 1.0, y1: T0, mid: 2.7, nose: wide ? 4.2 : 5.6 })
    if (c.pattern === 'split') p.rect(wide ? 5.4 : 6.3, 0, L, 1.62, c.band)
    p.rect(0, 0, L, 1.0, c.under)
    // Engine room doors, radiators and dynamic brake grids.
    const from = wide ? 6.6 : 7.3
    for (let a = from; a < L - 6; a += 0.78) {
      p.outline(a, 1.75, 0.74, 1.62, 0.02)
      p.rect(a + 0.6, 2.5, 0.06, 0.13, 'rgba(0,0,0,.6)')
      if (!wide && Math.floor((a - from) / 0.78) % 3 === 1) p.grille(a + 0.1, 2.75, 0.5, 0.5, 0.06)
    }
    p.grille(L - 5.6, 2.35, 4.2, wide ? 1.7 : 1.35, 0.1, true)
    p.grille(from + 1.2, 3.5, 3.4, 0.5, 0.08, true)
    p.grille(from + 6, 3.5, 2.2, 0.45, 0.08)
    p.rivets(from, 1.7, L - 1, 1.7, 0.12)
    p.rivets(from, 3.42, L - 1, 3.42, 0.12)
    const bright = contrast(c.pattern === 'bands' ? c.band : c.body)
    p.text(c.title, L * 0.56, wide ? 2.42 : 2.3, wide ? 1.0 : 0.82, c.pattern === 'bands' ? c.line : c.pattern === 'split' ? c.line : bright, { weight: 900, spacing: 4 })
    const cab = wide ? 4.05 : 5.1
    p.glass(cab, 3.12, 0.62, 0.72, { r: 0.07, trim: '#83898b' })
    p.glass(cab + 0.74, 3.12, 0.62, 0.72, { r: 0.07, trim: '#83898b' })
    if (wide) p.glass(cab - 0.62, 3.14, 0.4, 0.66, { r: 0.07 })
    p.text(c.number, cab + 0.65, 2.45, 0.34, contrast(c.pattern === 'bands' ? c.band : c.pattern === 'split' ? c.band : c.body))
    p.view = 'front'
    if (wide) {
      p.glassPoly([[-1.08, 3.18], [-0.08, 3.18], [-0.08, 3.86], [-0.98, 3.86]], { frame: 0.05 })
      p.glassPoly([[1.08, 3.18], [0.08, 3.18], [0.08, 3.86], [0.98, 3.86]], { frame: 0.05 })
      p.door(-0.36, 1.75, 0.68, 1.2, { window: false })
      for (const s of [-1, 1]) {
        p.rect(s > 0 ? 0.42 : -1.02, 4.02, 0.6, 0.22, '#0b0c0d', 0.03)
        p.text(c.number, s * 0.72, 4.06, 0.2, '#e9e6d8')
      }
    } else {
      for (const s of [-1, 1]) {
        p.rect(s > 0 ? 0.34 : -0.86, 4.2, 0.52, 0.2, '#0b0c0d', 0.03)
        p.text(c.number, s * 0.6, 4.235, 0.18, '#e9e6d8')
      }
      for (const s of [-1, 1]) p.glassPoly([[s * 0.1, 3.3], [s * 0.62, 3.3], [s * 0.62, 3.92], [s * 0.1, 3.92]], { frame: 0.04, trim: '#83898b' })
      for (const s of [-1, 1]) p.glassPoly([[s * 0.78, 2.95], [s * 1.3, 2.95], [s * 1.26, 3.92], [s * 0.78, 3.92]], { frame: 0.04, trim: '#83898b' })
    }
  }, { nose: wide ? 3.6 : 5.4, roof: c.pattern === 'split' ? c.body : c.roof, roofFrom: wide ? 4.42 : 4.28, wear: c.wear, shine: 0.36 })
  v.free = mat.userData.free
  const parts = []
  const S = (z, b, y0, ys, yt, n = 7) => ({ z, b, y0, ys, yt, n, tuck: 0 })
  if (wide) {
    parts.push(loft([S(z0 + 1.35, 1.14, deck, 2.6, 2.86), S(z0 + 1.7, 1.28, deck, 2.75, 3.04), S(z0 + 2.45, 1.4, deck, 2.86, 3.14), S(z0 + 2.88, 1.44, deck, 2.9, 3.18)], 0.35))
    parts.push(loft([S(z0 + 2.9, 1.5, deck, 3.82, 4.1, 6), S(z0 + 3.4, 1.54, deck, 4.1, 4.62, 5), S(z0 + 5.6, 1.54, deck, 4.1, 4.66, 5)], 0.35))
  } else {
    parts.push(loft([S(z0 + 1.7, 0.82, deck, 2.6, 2.84, 6), S(z0 + 1.9, 0.86, deck, 2.7, 2.95, 6), S(z0 + 4.45, 0.86, deck, 2.7, 2.95, 6)], 0.35))
    parts.push(loft([S(z0 + 4.4, 1.48, deck, 4.05, 4.5, 5), S(z0 + 4.55, 1.52, deck, 4.1, 4.6, 5), S(z0 + 6.75, 1.52, deck, 4.1, 4.6, 5)], 0.35))
  }
  const cabEnd = wide ? z0 + 5.6 : z0 + 6.75, w = wide ? 0.98 : 0.86
  parts.push(loft([S(cabEnd - 0.05, w, deck, 3.95, 4.36, 5), S(L / 2 - 6, w, deck, 3.95, 4.36, 5)], 0.35))
  parts.push(loft([S(L / 2 - 6, wide ? 1.5 : 1.06, wide ? 2.2 : deck, 4.0, 4.5, 6), S(L / 2 - 1.35, wide ? 1.5 : 1.06, wide ? 2.2 : deck, 4.0, 4.5, 6)], 0.35))
  parts.push(loft([S(L / 2 - 6, 0.98, deck, 3.4, 3.6, 6), S(L / 2 - 0.95, 0.94, deck, 3.4, 3.7, 6)], 0.35))
  parts.forEach((g, i) => {
    const m = new T.Mesh(g, mat)
    m.castShadow = m.receiveShadow = true
    ;(i === 1 ? v.shell : v.group).add(m)
  })
  // Trim sits outside the paint, so it hides along with the shell.
  const trim = new Kit()
  v.dress(trim, mat, v.group.children.concat(v.shell.children).filter((m) => m.material === mat))
  trim.build(v.shell)
  const sill = k.of(enamel(c.pattern === 'split' ? c.band : c.body, { wear: c.wear * 1.6 })), dark = k.of(metal('chassis')), gray = k.of(metal('gray')), hand = c.pattern === 'plain' ? 'white' : 'yellow'
  // Walkway, sill, steps and fuel tank.
  dark.box(body.width - 0.05, 0.08, L - 1.6, 0, deck - 0.03, 0, {})
  for (const s of [-1, 1]) sill.box(0.05, 0.34, L - 3.6, s * (body.width / 2 - 0.05), deck - 0.2, 0, {})
  dark.box(1.6, 0.42, L - 1.2, 0, deck - 0.3, 0, {})
  dark.add(keep('tank' + wide, () => {
    const p = new T.Shape(), a = 1.36
    p.moveTo(-a, 0.62); p.lineTo(-a, -0.1); p.lineTo(-a + 0.35, -0.55); p.lineTo(a - 0.35, -0.55); p.lineTo(a, -0.1); p.lineTo(a, 0.62); p.closePath()
    return new T.ExtrudeGeometry(p, { depth: 6.2, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2 }).translate(0, 0, -3.1)
  }), at(0, 0.86, 0), {})
  for (const s of [-1, 1]) for (let i = 0; i < 2; i++) gray.tube(0.17, 4.4, s * 1.2, 1.42 - i * 0.02, i ? 0 : 0, {}, 0, Math.PI / 2, 0, 16)
  for (const z of body.bogies) v.bogie(z, body.axles, body.wheel, 'power')
  for (const e of [-1, 1]) {
    const z = (e * L) / 2
    const f = z - e * 0.56
    coupler(k, f, e)
    sill.box(body.width - 0.06, 0.66, 0.05, 0, 1.24, z - e * 0.59, { round: 0.012 })
    // Pilot plate: flame-cut edge, bolted patches and a lifting pad each side.
    dark.box(0.62, 0.46, 0.03, 0, 0.92, z - e * 0.565, { color: [1.1, 1.1, 1.1] })
    for (const s of [-1, 1]) {
      for (let i = 0; i < 6; i++) dark.tube(0.015, 0.018, s * 0.27, 0.74 + i * 0.075, z - e * 0.545, { color: [1.4, 1.4, 1.4] }, 0, Math.PI / 2, 0, 6)
      sill.box(0.2, 0.3, 0.09, s * 0.82, 1.38, z - e * 0.56, { round: 0.03 })
      dark.tube(0.05, 0.012, s * 0.82, 1.38, z - e * 0.51, { color: [0.3, 0.3, 0.3] }, 0, Math.PI / 2, 0, 18)
      gray.box(0.26, 0.16, 0.07, s * 0.6, 1.18, z - e * 0.55, { color: [0.7, 0.7, 0.7], round: 0.02 })
    }
    k.of(metal('black')).add(drum(0.075, 0.11, 0.012, 22), at(0.0, 1.42, z - e * 0.53, 0, Math.PI / 2), {})
    k.of(metal('rubber')).add(bent([[0, 1.42, z - e * 0.48], [0.06, 1.38, z - e * 0.38], [0.36, 1.1, z - e * 0.4], [0.6, 1.36, z - e * 0.5]], 0.024, 0.14, 9), at(), { color: [1.7, 1.7, 1.7] })
    plow(k, z - e * 0.42, e)
    for (const s of [-1, 1]) {
      // Step well: treads with raised edges between two cheek plates.
      for (let i = 0; i < 4; i++) {
        dark.box(0.5, 0.022, 0.27, s * 1.2, 0.42 + i * 0.32, z - e * 0.9, { color: [1.2, 1.2, 1.2] })
        dark.box(0.5, 0.05, 0.014, s * 1.2, 0.435 + i * 0.32, z - e * 0.765, {})
        k.of(metal(hand)).box(0.016, 0.034, 0.27, s * 1.455, 0.425 + i * 0.32, z - e * 0.9, {})
      }
      for (const d of [0.66, 1.06]) dark.box(0.5, 1.3, 0.022, s * 1.2, 0.98, z - e * d, { color: [0.9, 0.9, 0.9] })
      dark.box(0.022, 1.3, 0.4, s * 0.95, 0.98, z - e * 0.86, { color: [0.8, 0.8, 0.8] })
      const put = (points, r = 0.017) => k.of(metal(hand)).add(bent(points, r, 0.09, 9), at(), {})
      put([[s * 1.47, 0.62, z - e * 0.67], [s * 1.47, 2.66, z - e * 0.67], [s * 0.42, 2.66, z - e * 0.67], [s * 0.42, deck, z - e * 0.67]])
      put([[s * 0.95, 2.66, z - e * 0.67], [s * 0.95, deck, z - e * 0.67]])
      put([[s * 1.47, 0.62, z - e * 1.08], [s * 1.47, 2.62, z - e * 1.08]])
      grab(k, [s * 1.05, 0.86, z - e * 0.565], [s * 1.4, 0.86, z - e * 0.565], [0, 0, e], hand)
    }
    // Safety chains and the drop plate across the gangway.
    for (const y of [2.05, 2.5]) for (let i = 0; i < 15; i++) {
      const u = (i + 0.5) / 15
      k.of(metal('rods')).add(keep('safety-link', () => new T.TorusGeometry(0.02, 0.0045, 5, 10).scale(1.5, 1, 1)), at((u - 0.5) * 0.84, y - Math.sin(u * Math.PI) * 0.09, z - e * 0.67, 0, (i % 2) * 1.57), { color: [0.5, 0.5, 0.5] })
    }
    dark.box(0.66, 0.02, 0.3, 0, deck + 0.02, z - e * 0.5, { color: [1.3, 1.3, 1.3] })
  }
  // Side handrails with stanchions.
  for (const s of [-1, 1]) {
    const x = s * (body.width / 2 - 0.08)
    for (const [a, b] of [[z0 + 1.3, wide ? z0 + 1.9 : z0 + 4.2], [cabEnd + 0.2, wide ? L / 2 - 6.2 : L / 2 - 1.2]]) {
      if (wide && a < 0 && b < z0 + 3) continue
      k.of(metal(hand)).add(bent([[x, deck, a], [x, 2.62, a], [x, 2.62, b], [x, deck, b]], 0.018, 0.1, 10), at(), {})
      const n = Math.max(1, Math.round((b - a) / 1.7))
      for (let i = 1; i < n; i++) rail(k, hand, [[x, deck, a + ((b - a) * i) / n], [x, 2.62, a + ((b - a) * i) / n]], 0.016)
    }
  }
  // Roof: radiator fans, dynamic brake blister, exhaust, horns, bell.
  const black = k.of(metal('black'))
  for (let i = 0; i < 3; i++) {
    const z = L / 2 - 2.2 - i * 1.45
    fan(k, 0, 4.47, z, 0.64, 0.15)
  }
  if (!wide) for (const z of [-0.6, 0.9]) fan(k, 0, 4.33, z, 0.58, 0.17)
  black.box(0.42, 0.34, 1.0, 0, 4.46, 3.2, {})
  pod(k, 1.5, 0.2, 3.2, 0, 4.4, cabEnd + 2.6)
  horn(k, 0, wide ? 4.62 : 4.56, cabEnd - 0.9, train.horn === 'p3' ? 3 : 5)
  pod(k, 1.0, 0.34, 0.9, 0.2, 4.72, z0 + (wide ? 4.6 : 5.6))
  k.of(metal('brass')).add(shape.ball(16, 10), at(-0.55, 4.5, cabEnd + 0.6, 0, 0, 0, 0.32, 0.3, 0.32), {})
  for (const s of [-1, 1]) {
    gray.box(0.52, 0.05, 1.5, s * 1.68, 4.02, wide ? z0 + 4.7 : z0 + 5.8, {}, 0, 0, s * -0.12)
    v.addLamp('head', s * 0.13, wide ? 2.72 : 4.36, wide ? z0 + 1.36 : z0 + 4.36, 3, 0.1)
    v.addLamp('ditch', s * 1.05, 1.78, z0 + 0.62, 2.6, 0.1)
    v.addLamp('tail', s * 0.5, 3.6, L / 2 - 0.94, 0.8, 0.06)
    black.add(turned([[0.11, 0], [0.128, 0.0], [0.13, 0.02], [0.125, 0.12], [0.085, 0.17], [0, 0.18]], 28).rotateX(Math.PI / 2), at(s * 1.05, 1.78, z0 + 0.6), { color: [1.6, 1.6, 1.6] })
    dark.box(0.05, 0.12, 0.06, s * 1.05, 1.66, z0 + 0.7, {})
  }
  // Cab front: wipers, grab irons, headlight casting. Tank fillers and gauges below.
  const face = wide ? z0 + 2.9 : z0 + 4.4
  for (const s of [-1, 1]) {
    const x = wide ? s * 0.2 : s * 1.0, y = wide ? 3.2 : 2.98
    black.rod([x, y, face - 0.05], [x + s * 0.42 * (wide ? 1 : 0.3), y + 0.52, face - (wide ? 0.02 : 0.03)], 0.009, { color: [2, 2, 2] }, 8)
    black.box(0.02, 0.56, 0.02, x + s * 0.44 * (wide ? 1 : 0.3), y + 0.42, face - 0.035, {}, 0, 0, s * -0.12)
    black.add(drum(0.03, 0.05, 0.004, 14), at(x, y, face - 0.03, 0, Math.PI / 2), { color: [2, 2, 2] })
    if (wide) for (let i = 0; i < 4; i++) grab(k, [s * 1.02, 1.82 + i * 0.28, z0 + 1.4], [s * 0.62, 1.82 + i * 0.28, z0 + 1.4], [0, 0, -1], hand, 0.011, 0.075)
    else for (let i = 0; i < 4; i++) grab(k, [s * 0.72, 1.85 + i * 0.27, z0 + 1.72], [s * 0.36, 1.85 + i * 0.27, z0 + 1.72], [0, 0, -1], hand, 0.011, 0.075)
    for (const z of [-2.2, 1.9]) {
      gray.add(turned([[0, 0], [0.075, 0], [0.075, 0.05], [0.055, 0.06], [0.055, 0.1], [0.03, 0.11], [0, 0.11]], 20).rotateZ(-s * 1.1), at(s * 1.33, 1.28, z), {})
      k.of(metal('trim')).box(0.012, 0.3, 0.04, s * 1.42, 1.0, z + 0.4, { color: [0.6, 0.55, 0.3] })
    }
    k.of(metal('red')).box(0.014, 0.16, 0.22, s * 1.425, 1.02, 0, {})
    // Bolted lap joints and conduit along the sill.
    for (let z = z0 + 2; z < L / 2 - 1.8; z += 0.46) dark.tube(0.012, 0.014, s * (body.width / 2 - 0.022), deck - 0.31, z, { color: [1.5, 1.5, 1.5] }, 0, 0, Math.PI / 2, 6)
    gray.rod([s * 1.38, deck - 0.4, z0 + 1.6], [s * 1.38, deck - 0.4, L / 2 - 1.6], 0.024, { color: [0.7, 0.7, 0.7] }, 10)
    dark.rod([s * 1.32, deck - 0.44, z0 + 1.6], [s * 1.32, deck - 0.44, L / 2 - 1.6], 0.016, {}, 8)
  }
  black.add(prism(soften([[-0.19, -0.13], [0.19, -0.13], [0.19, 0.13], [-0.19, 0.13]], 0.05, 4), 0.1, 0.012, 2).rotateY(Math.PI / 2).scale(1.15, 1, 1), at(0, wide ? 2.72 : 4.36, wide ? z0 + 1.4 : z0 + 4.44), { color: [1.4, 1.4, 1.4] })
  k.build(v.group)
  return v.finish()
}

const COACH = {
  modern(p, c, L) {
    coat(p, c, { y0: 0.75, y1: 3.9, mid: 2.4, coach: true })
    p.rect(0, 0, L, 0.95, c.under)
    for (const e of [0, 1]) p.door(e ? L - 2.0 : 1.05, 1.15, 0.95, 2.1, { see: true })
    p.rect(3.1, 2.02, L - 6.2, 0.98, '#0e1113', 0.1)
    for (let a = 3.3; a < L - 4.4; a += 1.9) p.glass(a, 2.08, 1.62, 0.86, { r: 0.1, see: true, trim: null })
    p.seam(0, 1.1, L, 1.1)
    p.text(c.title, L / 2, 3.2, 0.26, contrast(c.pattern === 'split' ? c.roof : c.body), { italic: true })
    p.text(c.number, 2.55, 1.35, 0.18, contrast(c.pattern === 'swoosh' ? c.band : c.body))
  },
  fluted(p, c, L) {
    p.rect(0, 0, L, TALL, c.pattern === 'bonnet' ? c.body : '#c5c9cb')
    if (c.pattern !== 'bonnet') p.rect(0, 1.95, L, 1.15, c.pattern === 'plain' ? c.body : c.band)
    flutes(p, 0, L, 0.95, 1.85, c)
    flutes(p, 0, L, 3.22, 3.75, c)
    for (const e of [0, 1]) p.door(e ? L - 1.95 : 1.1, 1.2, 0.85, 2.05, { see: true })
    for (let a = 2.9; a < L - 4; a += 1.72) p.glass(a, 2.14, 1.32, 0.74, { r: 0.14, see: true, trim: '#8d9396' })
    p.rect(L / 2 - 2.6, 3.32, 5.2, 0.34, '#c9cdcf')
    p.bump(L / 2 - 2.6, 3.32, 5.2, 0.34, 0.6, 60)
    p.text(c.title, L / 2, 3.39, 0.24, '#23272a', { spacing: 26 })
    p.rivets(0, 1.9, L, 1.9, 0.08)
  },
  mark3(p, c, L) {
    coat(p, c, { y0: 0.7, y1: 3.8, mid: 2.35, coach: true })
    if (c.pattern === 'bands') p.rect(0, 1.9, L, 0.95, c.band)
    p.rect(0, 0, L, 0.9, c.under)
    for (const e of [0, 1]) p.door(e ? L - 1.4 : 0.65, 1.15, 0.75, 2.05, { see: true })
    for (let i = 0; i < 8; i++) p.glass(2.35 + i * 2.34, 1.98, 1.85, 0.8, { r: 0.09, see: true, trim: '#8a8f92', frame: 0.03 })
    p.text('A' + (c.number + 11000), 1.9, 1.35, 0.13, contrast(c.pattern === 'bands' ? c.body : c.body))
  },
  teak(p, c, L) {
    p.rect(0, 0, L, TALL, '#7a4420')
    // Book-matched planks with beading.
    p.each((x) => {
      for (let i = 0; i < 90; i++) {
        x.fillStyle = `rgba(${Math.random() < 0.5 ? '40,16,4' : '190,120,60'},${0.05 + Math.random() * 0.1})`
        x.fillRect(Math.random() * L, 0.9 + Math.random() * 2.7, 1 + Math.random() * 5, 0.01 + Math.random() * 0.03)
      }
    })
    p.rect(0, 0, L, 0.98, '#23180f')
    const n = 9, w = (L - 1.2) / n
    for (let i = 0; i < n; i++) {
      const a = 0.6 + i * w
      p.outline(a, 1.02, w, 0.85, 0.02)
      p.outline(a, 1.9, w, 0.98, 0.02)
      p.outline(a, 2.92, w, 0.36, 0.02)
      if (i === 0 || i === n - 1 || i === 4) {
        p.door(a + w / 2 - 0.36, 1.05, 0.72, 2.15, { see: true, window: false })
        p.glass(a + w / 2 - 0.24, 2.02, 0.48, 0.76, { r: 0.04, see: true, trim: '#4a2510' })
      } else p.glass(a + 0.32, 1.98, w - 0.64, 0.82, { r: 0.04, see: true, trim: '#4a2510' })
    }
    for (const y of [1.02, 1.88, 2.9, 3.28]) p.bump(0, y - 0.02, L, 0.04, 0.8, 80)
    p.text('MAINLINE', L / 2, 3.02, 0.19, '#e8c46a', { spacing: 60 })
    p.text(c.number % 90 + 1, 2.7, 1.38, 0.24, '#e8c46a')
  },
  heritage(p, c, L) {
    p.rect(0, 0, L, TALL, '#6f1320')
    p.rect(0, 1.92, L, 1.02, '#eadfbf')
    for (const y of [1.88, 2.94]) p.rect(0, y, L, 0.035, '#d9a63a')
    p.rect(0, 0, L, 0.95, '#1b1411')
    const n = 8, w = (L - 0.5) / n
    for (let i = 0; i < n; i++) {
      const a = 0.25 + i * w
      p.door(a + w / 2 - 0.33, 1.02, 0.66, 2.1, { window: false })
      for (const d of [-0.74, -0.24, 0.32]) p.glass(a + w / 2 + d, 2.05, d === -0.24 ? 0.48 : 0.42, 0.74, { r: 0.05, see: true, trim: '#5a2a12', frame: 0.03 })
      p.text(i > 1 && i < 4 ? '1' : '3', a + w / 2, 1.36, 0.26, '#d9a63a')
    }
    p.rivets(0, 1.1, L, 1.1, 0.12)
  },
  bullet(p, c, L) {
    coat(p, c, { y0: 0.4, y1: 3.6, mid: 1.72, coach: true })
    p.rect(0, 0, L, 0.68, c.under)
    p.seam(0, 0.68, L, 0.68)
    for (const e of [0, 1]) p.door(e ? L - 1.6 : 0.82, 1.2, 0.78, 1.95, { see: true })
    for (let a = 2.4; a < L - 2.6; a += 1.04) p.glass(a, 1.95, 0.62, 0.6, { r: 0.13, see: true, frame: 0.02 })
    p.text(String(c.number % 16 || 1), 2.0, 2.9, 0.2, c.band)
  },
  velaro(p, c, L) {
    coat(p, c, { y0: 0.4, y1: 3.89, mid: 2.3, coach: true })
    p.rect(0, 0, L, 0.7, c.under)
    p.rect(1.9, 1.98, L - 3.8, 0.98, '#0c0f11', 0.16)
    p.glass(2.0, 2.02, L - 4, 0.9, { r: 0.14, see: true, trim: null })
    for (let a = 3.8; a < L - 2.4; a += 1.9) p.rect(a, 2.02, 0.12, 0.9, '#0a0c0d')
    for (const e of [0, 1]) p.door(e ? L - 1.65 : 0.72, 1.05, 0.86, 2.0, { see: true })
  },
  metro(p, c, L) {
    coat(p, c, { y0: 0.92, y1: 3.7, mid: 2.1, coach: true })
    if (c.pattern === 'bands') {
      p.rect(0, 0.9, L, 2.9, c.body)
      p.rect(0, 1.18, L, 0.26, c.band)
    }
    metroSide(p, c, L)
  },
}
COACH.dome = COACH.fluted

/** Folded rubber walkway between two cars. */
function gangway(k, z, dir) {
  const rubber = k.of(metal('rubber')), dark = k.of(metal('chassis')), n = finesse.k < 1 ? 3 : 7
  for (let i = 0; i < n; i++) {
    const d = z + dir * (0.03 + (i * 0.44) / n), w = 1.12 - (i % 2) * 0.07
    rubber.box(w, 2.26 - (i % 2) * 0.07, 0.4 / n, 0, 2.2, d + (dir * 0.2) / n, { color: [1.9, 1.9, 1.9], round: 0.02 })
  }
  dark.box(1.16, 0.07, 0.42, 0, 1.05, z + dir * 0.2, {})
}
export function coach(car, c, train) {
  const L = car.length, v = new Vehicle(L), k = new Kit({ soft: true }), style = car.style
  const form = {
    modern: [1.5, 0.72, 3.05, 3.9, 4], fluted: [1.52, 0.85, 3.1, 4.1, 2.6], dome: [1.52, 0.85, 3.1, 4.1, 2.6], mark3: [1.37, 0.72, 2.95, 3.82, 2.5], teak: [1.4, 0.95, 3.12, 3.86, 2.3], heritage: [1.36, 0.92, 3.12, 3.75, 2.2],
    bullet: [1.68, 0.3, 2.5, 3.6, 2.5], velaro: [1.475, 0.32, 2.7, 3.89, 2.4], metro: [1.49, 0.92, 2.82, 3.7, 3.2],
  }[style]
  const shiny = style === 'fluted' || style === 'dome' || (style === 'metro' && c.pattern === 'bands')
  const wood = style === 'teak' || style === 'heritage'
  const roof = wood ? '#8d8f8c' : style === 'fluted' || style === 'dome' ? '#a9aeb1' : c.roof
  const from = { modern: 3.5, fluted: 3.78, dome: 3.78, mark3: 3.3, teak: 3.32, heritage: 3.3, bullet: 3.12, velaro: 3.35, metro: 3.2 }[style]
  const mat = skin(L, form[0] * 2, quality() * 0.8, (p) => COACH[style](p, c, L), {
    roof, roofFrom: from, wear: c.wear, metal: shiny ? 0.8 : 0, shine: shiny ? 0.36 : wood ? 0.22 : 0.3, floor: style === 'bullet' ? 1.15 : 1.22, ceiling: 3.35,
    seats: { bullet: 1.04, velaro: 0.95, metro: 1.9, modern: 0.95, mark3: 1.17 }[style] ?? 1.7, seat: { modern: '#2b3a52', fluted: '#6a2f2a', dome: '#6a2f2a', mark3: '#30558a', teak: '#5a1d22', heritage: '#4e1a1c', bullet: '#23457a', velaro: '#23344e', metro: '#4a5560' }[style],
  })
  v.free = mat.userData.free
  const [b, y0, ys, yt, n] = form, S = { b, y0, ys, yt, n }
  const shell = new T.Mesh(loft([{ ...S, z: -L / 2, b: b - 0.04, yt: yt - 0.04 }, { ...S, z: -L / 2 + 0.05 }, { ...S, z: L / 2 - 0.05 }, { ...S, z: L / 2, b: b - 0.04, yt: yt - 0.04 }], 0.5), mat)
  shell.castShadow = shell.receiveShadow = true
  v.shell.add(shell)
  v.dress(k, mat, [shell])
  const dark = k.of(metal('chassis')), gray = k.of(metal('gray')), black = k.of(metal('black'))
  const swing = Math.min(L * 0.36, 9), r = 0.45
  for (const s of [-1, 1]) {
    v.bogie(s * swing, wood ? [-1.22, 1.22] : [-1.25, 1.25], r)
    // Corridor connection and couplers.
    gangway(k, s * (L / 2 + 0.01), s)
    if (!['bullet', 'velaro', 'metro'].includes(style)) coupler(k, (s * L) / 2, s, wood || style === 'mark3' ? 'buffers' : '')
  }
  dark.box(2.2, 0.26, L - 1, 0, 1.0, 0, {})
  if (!['bullet', 'velaro'].includes(style)) under(k, b - 0.1, 1.0, -swing + 1.9, swing - 1.9, L * 3 + (car.index % 3))
  else dark.box(b * 2 - 0.3, 0.4, L - 0.6, 0, 0.6, 0, {})
  if (wood) {
    for (const s of [-1, 1]) {
      black.box(0.28, 0.05, L - 0.6, s * (b + 0.04), 0.86, 0, {})
      for (const q of [-1, 1]) dark.rod([s * 1.1, 0.95, q * swing * 0.62], [s * 1.1, 0.55, q * swing * 0.3], 0.03, {})
      dark.rod([s * 1.1, 0.55, -swing * 0.3], [s * 1.1, 0.55, swing * 0.3], 0.03, {})
    }
    for (let z = -L / 2 + 1.4; z < L / 2; z += 2.1) gray.add(shape.ball(12, 8), at(0.35 * (Math.round(z) % 2 ? 1 : -1), yt - 0.02, z, 0, 0, 0, 0.34, 0.16, 0.34), {})
  } else if (!['fluted', 'dome', 'bullet'].includes(style)) for (const z of [-L * 0.3, L * 0.3]) pod(k, 1.7, 0.24, 3.2, 0, yt + 0.02, z)
  if (style === 'velaro' && car.index === 3) pantograph(v, 0, yt)
  if (style === 'bullet' && (car.index === 2 || car.index === 4)) pantograph(v, 4, yt)
  if (style === 'dome') {
    const glass = k.of(metal('glass')), frame = k.of(metal('chrome'))
    glass.add(keep('dome', () => loft([{ z: -3.6, b: 0.7, y0: 3.8, ys: 4.0, yt: 4.15, n: 3 }, { z: -2.9, b: 1.15, y0: 3.8, ys: 4.45, yt: 4.95, n: 3 }, { z: 2.9, b: 1.15, y0: 3.8, ys: 4.45, yt: 4.95, n: 3 }, { z: 3.6, b: 0.7, y0: 3.8, ys: 4.0, yt: 4.15, n: 3 }], 0.4)), at(), {})
    for (let z = -2.9; z < 3; z += 0.97) frame.add(keep('hoop', () => new T.TorusGeometry(1, 0.022, 6, 24, Math.PI)), at(0, 4.02, z, 0, 0, 0, 1.18, 0.95, 1), {})
  }
  v.addLamp('tail', -0.95, 1.7, L / 2 + 0.02, 0.8, 0.06)
  v.addLamp('tail', 0.95, 1.7, L / 2 + 0.02, 0.8, 0.06)
  k.build(v.shell)
  v.interior = { b, y0: style === 'bullet' ? 1.15 : 1.22, style, L }
  return v.finish()
}

const FREIGHT = {
  boxcar: ['#7a2f22', '#8a5a2b', '#2f5a44', '#b98a2a', '#33506b'], tank: ['#17191b', '#d9dad6', '#2b2f33'], hopper: ['#a9a89c', '#8f9a9f', '#b5a788'], gondola: ['#1d2022', '#3a2a22', '#2a3540'], flat: ['#6d2b1f', '#8a6a1f'], well: ['#d8a21c', '#b3451f'], caboose: ['#9c231b', '#c9471f'],
}
const BOXES = ['#1f4f8c', '#9c2a20', '#d9dcdc', '#2c6e54', '#c9661f', '#55606a', '#d9b62a', '#123a5c']
const NAMES = ['MAINLINE', 'NORTHWAY', 'PACIFICA', 'HARBOR', 'EVERLOAD', 'BLUE CREST', 'SOLSTICE']
export function freight(car, c, train) {
  const L = car.length, v = new Vehicle(L), k = new Kit({ soft: true }), rnd = random(car.index * 991 + car.id.length * 37)
  const color = FREIGHT[car.id][Math.floor(rnd() * FREIGHT[car.id].length)], wear = 0.35 + rnd() * 0.45
  const dark = k.of(metal('chassis')), gray = k.of(metal('gray')), body = k.of(enamel(color, { wear, roughness: 0.55, clearcoat: 0.1 }))
  const id = car.id + car.index, swing = L / 2 - (car.id === 'caboose' ? 2 : 2.4)
  const paint = (draw, y0, yt, b, options) => {
    const mat = skin(L, b * 2, quality() * 0.55, draw, { wear, shine: 0.55, roof: color, roofFrom: 9, ...options })
    v.free = mat.userData.free
    return mat
  }
  const put = (g, mat) => {
    const m = new T.Mesh(g, mat)
    m.castShadow = m.receiveShadow = true
    v.shell.add(m)
  }
  const name = NAMES[Math.floor(rnd() * NAMES.length)], ink = contrast(color)
  if (car.id !== 'well') dark.box(0.7, 0.4, L - 0.6, 0, 0.98, 0, {})
  if (car.id === 'boxcar' || car.id === 'caboose') {
    const short = car.id === 'caboose', H = short ? 3.5 : 4.3, l = short ? L - 2.2 : L - 0.5
    const mat = paint((p) => {
      p.rect(0, 0, L, TALL, color)
      for (let a = 0.4; a < L; a += 0.42) p.seam(a, 1.2, a, H, 0.02), p.rivets(a, 1.25, a, H - 0.1, 0.13)
      if (short) {
        for (const a of [2.4, 4.4, 7.4]) p.glass(a, 2.2, 0.62, 0.7, { r: 0.04 })
        p.text(name, L / 2 + 0.7, 1.55, 0.36, ink, { spacing: 10 })
      } else {
        p.rect(L / 2 - 1.55, 1.25, 3.1, 2.75, mixed(color, '#000000', 0.14))
        p.outline(L / 2 - 1.55, 1.25, 3.1, 2.75)
        for (let i = 0; i < 6; i++) p.bump(L / 2 - 1.5, 1.4 + i * 0.43, 3, 0.1, 0.8, 110)
        p.rect(L / 2 + 0.9, 1.4, 0.05, 2.4, '#b9bcbd')
        p.text(name, L * 0.77, 3.1, 0.62, ink, { weight: 900 })
        p.text('MNLX ' + (20000 + car.index * 137), L * 0.2, 2.9, 0.3, ink)
        p.text('LD LMT 199400  LT WT 86600', L * 0.2, 2.5, 0.13, ink, { weight: 600 })
        if (rnd() < 0.6) graffiti(p, L * 0.6, 1.35, rnd)
      }
    }, 0, 0, 1.5)
    const S = { b: 1.5, y0: 1.12, ys: H, yt: H + 0.24, n: 2.6, tuck: 0 }
    put(loft([{ ...S, z: -l / 2 }, { ...S, z: l / 2 }], 0.5), mat)
    gray.box(0.7, 0.05, l, 0, H + 0.3, 0, {})
    if (finesse.k === 1) {
      const rod = k.of(metal('rods')), worn = { color: [0.5, 0.45, 0.4] }
      // Roof ribs, side sill and end posts.
      for (let z = -l / 2 + 0.5; z < l / 2; z += 1.02) for (const s of [-1, 1]) body.box(1.36, 0.03, 0.06, s * 0.72, H + 0.2, z, {}, 0, 0, s * -0.09)
      for (const s of [-1, 1]) {
        body.box(0.06, 0.2, l - 0.1, s * 1.5, 1.16, 0, {})
        body.box(0.06, 0.09, l - 0.02, s * 1.5, H - 0.02, 0, {})
        for (const e of [-1, 1]) body.box(0.07, H - 1.1, 0.07, s * 1.5, (H + 1.1) / 2, e * (l / 2 - 0.03), {})
      }
      for (const e of [-1, 1]) for (let i = 0; i < 7; i++) body.box(2.8, 0.13, 0.07, 0, 1.45 + i * 0.4, e * (l / 2 + 0.005), { round: 0.03 })
      // Sliding door: tracks, posts, lock rods and handles.
      if (!short) for (const s of [-1, 1]) {
        for (const y of [1.2, 4.05]) body.box(0.07, 0.07, 6.1, s * 1.535, y, 0.75, {})
        for (const z of [-1.55, 0, 1.55]) body.box(0.05, 2.72, 0.09, s * 1.52, 2.62, z, {})
        for (const z of [-1.0, -0.45, 0.45, 1.0]) {
          rod.rod([s * 1.55, 1.32, z], [s * 1.55, 3.9, z], 0.016, worn, 8)
          for (const y of [1.45, 2.6, 3.75]) rod.box(0.05, 0.07, 0.09, s * 1.53, y, z, worn)
          rod.box(0.025, 0.035, 0.34, s * 1.57, 2.2, z + 0.14, worn)
        }
      }
    }
    for (const e of [-1, 1]) for (const s of [-1, 1]) ladder(k, s * 1.54, e * (l / 2 - 0.35), 0.8, H, 0.4, 'gray')
    if (short) {
      body.box(1.9, 0.75, 2.4, 0, H + 0.5, 0.4, {})
      body.box(2.15, 0.08, 2.7, 0, H + 0.92, 0.4, {})
      for (const s of [-1, 1]) for (const z of [-0.3, 1.1]) k.of(metal('glass')).box(0.04, 0.42, 0.6, s * 0.95, H + 0.55, z, {})
      for (const e of [-1, 1]) {
        gray.box(2.7, 0.08, 1.05, 0, 1.1, e * (L / 2 - 0.65), {})
        rail(k, 'yellow', [[-1.3, 1.1, e * (L / 2 - 0.2)], [-1.3, 2.1, e * (L / 2 - 0.2)], [1.3, 2.1, e * (L / 2 - 0.2)], [1.3, 1.1, e * (L / 2 - 0.2)]], 0.02)
      }
    }
  } else if (car.id === 'tank') {
    const mat = paint((p) => {
      p.rect(0, 0, L, TALL, color)
      for (let i = 1; i < 6; i++) p.seam((L * i) / 6, 1, (L * i) / 6, 4.4, 0.03)
      p.text(name, L * 0.32, 2.7, 0.55, ink, { weight: 900 })
      p.text('MNLX ' + (70000 + car.index * 211), L * 0.7, 2.75, 0.32, ink)
      p.rect(L * 0.46, 1.1, 1.2, 3.6, 'rgba(20,14,8,.45)')
      p.poly([[L - 1.6, 1.85], [L - 1.28, 2.17], [L - 1.6, 2.49], [L - 1.92, 2.17]], '#d13b22')
    }, 0, 0, 1.5)
    const l = L - 1.5, R = 1.5, prof = [[0, -l / 2]]
    for (let i = 1; i <= 8; i++) { const t = (i / 8) * (Math.PI / 2); prof.push([Math.sin(t) * R, -l / 2 + (1 - Math.cos(t)) * 0.62]) }
    for (let i = 8; i >= 1; i--) { const t = (i / 8) * (Math.PI / 2); prof.push([Math.sin(t) * R, l / 2 - (1 - Math.cos(t)) * 0.62]) }
    prof.push([0, l / 2])
    put(new T.LatheGeometry(prof.map((p) => new T.Vector2(...p)), 40).rotateX(Math.PI / 2).translate(0, 2.68, 0), mat)
    gray.box(1.1, 0.4, 1.7, 0, 4.25, 0, {})
    gray.box(1.9, 0.05, 2.6, 0, 4.2, 0, {})
    rail(k, 'gray', [[-0.95, 4.2, -1.3], [-0.95, 4.95, -1.3], [-0.95, 4.95, 1.3], [-0.95, 4.2, 1.3]], 0.018)
    rail(k, 'gray', [[0.95, 4.2, -1.3], [0.95, 4.95, -1.3], [0.95, 4.95, 1.3], [0.95, 4.2, 1.3]], 0.018)
    for (const s of [-1, 1]) ladder(k, s * 1.52, 0, 1, 4.3, 0.45)
    for (const e of [-1, 1]) dark.box(2.6, 0.8, 1.1, 0, 1.45, e * swing, {})
  } else if (car.id === 'hopper') {
    const mat = paint((p) => {
      p.rect(0, 0, L, TALL, color)
      for (let a = 1.2; a < L - 1; a += 0.9) p.seam(a, 1.6, a, 4.3, 0.02)
      p.text(name, L / 2, 2.75, 0.85, ink, { weight: 900 })
      p.text('MNLX ' + (45000 + car.index * 97), L * 0.17, 3.7, 0.26, ink)
      if (rnd() < 0.5) graffiti(p, L * 0.35, 1.6, rnd)
    }, 0, 0, 1.55)
    const S = { b: 1.55, y0: 1.55, ys: 4.1, yt: 4.55, n: 3, tuck: 0.02 }
    put(loft([{ ...S, z: -L / 2 + 0.9, y0: 2.9 }, { ...S, z: -L / 2 + 2.6 }, { ...S, z: L / 2 - 2.6 }, { ...S, z: L / 2 - 0.9, y0: 2.9 }], 0.4), mat)
    for (let i = 0; i < 3; i++) body.add(keep('chute', () => new T.CylinderGeometry(1.75, 0.42, 1, 4, 1).rotateY(Math.PI / 4)), at(0, 1.05, (i - 1) * 4.1, 0, 0, 0, 1, 1, 1.35), {})
    for (let i = 0; i < 4; i++) gray.tube(0.32, 0.14, 0, 4.58, (i - 1.5) * 3.6, {}, 0, 0, 0, 18)
    gray.box(0.6, 0.04, L - 2.2, 0.75, 4.62, 0, {})
    for (const e of [-1, 1]) {
      body.box(2.9, 0.12, 1.6, 0, 1.25, e * (L / 2 - 1), {})
      for (const s of [-1, 1]) ladder(k, s * 1.5, e * (L / 2 - 0.85), 0.8, 4.3, 0.42), body.rod([s * 1.35, 1.25, e * (L / 2 - 0.3)], [s * 1.35, 3.3, e * (L / 2 - 1.6)], 0.07, {})
    }
  } else if (car.id === 'gondola') {
    const h = 3.35
    for (const s of [-1, 1]) {
      body.box(0.1, h - 1.2, L - 1.2, s * 1.5, (h + 1.2) / 2, 0, {})
      body.box(0.22, 0.16, L - 1.1, s * 1.5, h, 0, {})
      for (let i = 0; i <= 11; i++) body.box(0.16, h - 1.2, 0.14, s * 1.58, (h + 1.2) / 2, -L / 2 + 0.7 + (i * (L - 1.4)) / 11, {})
    }
    for (const e of [-1, 1]) body.box(3.05, h - 1.2, 0.12, 0, (h + 1.2) / 2, e * (L / 2 - 0.6), {})
    body.box(3, 0.14, L - 1.2, 0, 1.22, 0, {})
    k.of(metal('coal')).add(keep('coal-load', () => {
      const g = new T.PlaneGeometry(2.92, 14.8, 22, 90).rotateX(-Math.PI / 2), p = g.attributes.position, q = random(5)
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i) / 1.46, z = p.getZ(i)
        p.setY(i, (1 - x * x) * 0.75 * (0.8 + 0.25 * Math.sin(z * 1.9)) + (q() - 0.5) * 0.13)
      }
      g.computeVertexNormals()
      return g
    }), at(0, h - 0.35, 0), { tile: 0.7, color: [1, 1, 1] })
  } else if (car.id === 'flat') {
    body.box(2.9, 0.35, L - 0.6, 0, 1.18, 0, {})
    k.of(metal('wood')).box(2.8, 0.06, L - 0.8, 0, 1.38, 0, { tile: 0.5 })
    for (const e of [-1, 1]) body.box(2.9, 2.6, 0.18, 0, 2.6, e * (L / 2 - 0.9), {})
    const wood = k.of(metal('wood'))
    for (let i = 0; i < 4; i++) for (let j = 0; j < 7; j++) for (let r = 0; r < 6; r++) {
      const w = 0.4, off = (r % 2) * 0.2
      if (j === 6 && r % 2) continue
      wood.tube(0.185 + rnd() * 0.02, 3.95, -1.2 + j * w + off, 1.6 + r * 0.35, -L / 2 + 3.3 + i * 4.25, { color: [1.2 + rnd() * 0.4, 1 + rnd() * 0.25, 0.75], tile: 0.4 }, 0, Math.PI / 2, 0, 9)
    }
    for (const s of [-1, 1]) for (let i = 0; i < 12; i++) gray.box(0.07, 2.4, 0.1, s * 1.45, 2.5, -L / 2 + 1.6 + i * ((L - 3.2) / 11), {})
  } else if (car.id === 'well') {
    for (const s of [-1, 1]) {
      body.box(0.14, 0.95, 13.6, s * 1.45, 0.95, 0, {})
      body.box(0.26, 0.12, 13.6, s * 1.42, 1.42, 0, {})
      for (let i = 0; i < 10; i++) body.box(0.2, 0.9, 0.1, s * 1.5, 0.95, -6.3 + i * 1.4, {})
    }
    for (const e of [-1, 1]) {
      body.box(2.9, 0.4, 3.1, 0, 1.25, e * (L / 2 - 2.1), {})
      gray.box(2.4, 0.05, 2.6, 0, 1.48, e * (L / 2 - 1.9), {})
      body.box(2.9, 1.2, 0.2, 0, 1, e * 6.85, {})
      rail(k, 'gray', [[1.3, 1.45, e * (L / 2 - 0.5)], [1.3, 2.35, e * (L / 2 - 0.5)], [-1.3, 2.35, e * (L / 2 - 0.5)], [-1.3, 1.45, e * (L / 2 - 0.5)]], 0.02)
    }
    const two = rnd() < 0.8
    const levels = [[0.62, 12.19], ...(two ? [[3.3, rnd() < 0.5 ? 14.6 : 12.19]] : [])]
    const cols = levels.map(() => BOXES[Math.floor(rnd() * BOXES.length)]), names = levels.map(() => NAMES[1 + Math.floor(rnd() * 6)])
    const box = skin(L, 2.44, quality() * 0.55, (p) => {
      p.rect(0, 0, L, TALL, cols[0])
      if (two) p.rect(0, 3.28 * (TALL / 6), L, TALL, cols[1])
      // Corrugations.
      p.relief((x) => {
        for (let a = 0; a < L; a += 0.28) {
          const g = x.createLinearGradient(a, 0, a + 0.28, 0)
          g.addColorStop(0, 'rgb(60,130,0)'); g.addColorStop(0.3, 'rgb(200,120,0)'); g.addColorStop(0.7, 'rgb(200,120,0)'); g.addColorStop(1, 'rgb(60,130,0)')
          x.fillStyle = g
          x.fillRect(a, 0, 0.28, TALL)
        }
      })
      p.each((x) => {
        for (let a = 0; a < L; a += 0.28) (x.fillStyle = 'rgba(0,0,0,.16)'), x.fillRect(a, 0, 0.05, TALL)
      })
      levels.forEach(([y], i) => p.text(names[i], L / 2, (y + 0.9) * (TALL / 6), 1.05, contrast(cols[i]), { weight: 900 }))
    }, { wear: wear * 0.7, shine: 0.55, roofFrom: 9 })
    v.free = box.userData.free
    // Double stacks are taller than the artwork, so squeeze and restretch.
    for (const [y, l] of levels) {
      const g = new T.BoxGeometry(2.44, 2.62 * (TALL / 6), l).translate(0, (y + 1.31) * (TALL / 6), 0)
      const m = new T.Mesh(g, box)
      m.scale.y = 6 / TALL
      m.castShadow = m.receiveShadow = true
      v.shell.add(m)
      for (const s of [-1, 1]) for (const e of [-1, 1]) gray.box(0.1, 2.62, 0.12, s * 1.2, y + 1.31, e * (l / 2 - 0.02), { color: [0.7, 0.7, 0.7] })
    }
  }
  for (const s of [-1, 1]) {
    v.bogie(s * swing, [-0.88, 0.88], 0.46, 'freight')
    coupler(k, (s * L) / 2 - s * 0.15, s)
  }
  v.addLamp('tail', 0.6, 1.5, L / 2 + 0.03, 1, 0.07)
  k.build(v.shell)
  return v.finish()
}
function graffiti(p, a, y, rnd) {
  const c = ['#e0467a', '#3fb8c9', '#f2c12e', '#7bc043', '#9a5bd0'][Math.floor(rnd() * 5)], word = ['ZEPH', 'KORO', 'WAVE', 'NIMBUS', 'OTTO'][Math.floor(rnd() * 5)]
  p.each((x, side) => {
    if (side !== (rnd.side ??= rnd() < 0.5 ? 0 : 1)) return
    x.translate(a, y)
    x.scale((side ? 1 : -1) * 0.012, -0.012)
    x.font = 'italic 900 100px Overpass'
    x.lineJoin = 'round'
    x.strokeStyle = '#f4f3ec'; x.lineWidth = 26; x.strokeText(word, 0, 0)
    x.strokeStyle = '#17191b'; x.lineWidth = 14; x.strokeText(word, 0, 0)
    x.fillStyle = c; x.fillText(word, 0, 0)
  })
}

/** Builds every vehicle in a consist. */
export function buildVehicle(car, c, train) {
  finesse.k = quality() > 120 ? 1 : 0.5
  try {
    return assemble(car, c, train)
  } finally {
    finesse.k = 1
  }
}
function assemble(car, c, train) {
  if (car.lead || car.tail) return locomotive(train, c)
  if (car.tender) return tender(train, c, { Vehicle, coupler })
  return car.kind === 'coach' ? coach(car, { ...c, number: c.number + (car.index ?? 0) + 1 }, train) : freight(car, c, train)
}
export { Vehicle }
