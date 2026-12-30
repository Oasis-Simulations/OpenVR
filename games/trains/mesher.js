import * as T from 'three'
import { block, drum, finesse } from './forms.js'

const M = new T.Matrix4(),
  Q = new T.Quaternion(),
  E = new T.Euler(0, 0, 0, 'YXZ'),
  P = new T.Vector3(),
  S = new T.Vector3()
/** Quick matrix from position, YXZ rotation and scale. Returns a fresh one. */
export function at(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  return new T.Matrix4().compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S.set(sx, sy, sz))
}

const store = new Map()
const tagged = (g, kind, n) => ((g.userData[kind] = n), g)
const fine = new Map()
const kept = (key, make) => {
  if (!fine.has(key)) fine.set(key, make())
  return fine.get(key)
}
/** Swaps hard-edged primitives for real-size ones with softened edges. */
function refine(geo, matrix, round) {
  const box = geo === store.get('box'), { tube, ball } = geo.userData
  if ((!box && !tube && !ball) || matrix.determinant() <= 0) return [geo, matrix]
  const [w, h, d] = S.setFromMatrixScale(matrix).toArray()
  if (ball) return finesse.k < 1 || ball >= 20 || Math.max(w, h, d) < 0.012 ? [geo, matrix] : [shape.ball(22, 15), matrix]
  const name = (v) => Math.round(v * 1e4)
  let g
  if (box) {
    const least = Math.min(w, h, d), r = round ?? Math.min(least * 0.24, 0.005), n = r > 0.024 ? 4 : r > 0.007 ? 2 : 0
    if (least < 0.0012) return [geo, matrix]
    g = kept('b' + [w, h, d, r].map(name) + n, () => block(w, h, d, r, n))
  } else {
    if (Math.abs(w - d) > 1e-4) return [geo, matrix]
    const n = finesse.k < 1 ? Math.max(6, Math.min(tube, 24)) : Math.max(tube, w > 0.12 ? 40 : w > 0.05 ? 28 : w > 0.016 ? 16 : 8)
    g = kept('t' + [w, h].map(name) + n, () => drum(w / 2, h, round ?? Math.min(w * 0.12, 0.0025), n))
  }
  return [g, matrix.clone().scale(S.set(1 / w, 1 / h, 1 / d))]
}
/** Shared, cached primitive geometry. */
export const shape = {
  box: () => keep('box', () => new T.BoxGeometry(1, 1, 1)),
  tube: (n = 10) => keep('tube' + n, () => tagged(new T.CylinderGeometry(0.5, 0.5, 1, n, 1), 'tube', n)),
  pipe: (n = 10) => keep('pipe' + n, () => new T.CylinderGeometry(0.5, 0.5, 1, n, 1, true)),
  cone: (n = 10) => keep('cone' + n, () => new T.CylinderGeometry(0.02, 0.5, 1, n, 1)),
  ball: (a = 12, b = 8) => keep('ball' + a + b, () => tagged(new T.SphereGeometry(0.5, a, b), 'ball', a)),
  plane: () => keep('plane', () => new T.PlaneGeometry(1, 1)),
  gable: () =>
    keep('gable', () => {
      const s = new T.Shape([new T.Vector2(-0.5, 0), new T.Vector2(0.5, 0), new T.Vector2(0, 1)])
      return new T.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5)
    }),
}
export function keep(key, make) {
  if (finesse.k < 1) key += '~'
  if (!store.has(key)) store.set(key, make())
  return store.get(key)
}

/**
 * Collects transformed geometry into one buffer. `tile` maps meters to
 * texture repeats using each face's dominant axis.
 */
export class Batch {
  constructor(layered = true) {
    this.layered = layered
    this.parts = []
    this.count = 0
  }
  add(geo, matrix, { layer = 0, color = [1, 1, 1], tile = 0.25, uv = null, round } = {}) {
    if (this.base) matrix = this.base.clone().multiply(matrix)
    if (this.soft) (tile = 1), !uv && ([geo, matrix] = refine(geo, matrix, round))
    this.parts.push([geo, matrix, layer, color, tile, uv])
    this.count += (geo.index ?? geo.attributes.position).count
    return this
  }
  /** Runs `draw` with every part placed relative to `matrix`. */
  within(matrix, draw) {
    const old = this.base
    this.base = old ? old.clone().multiply(matrix) : matrix
    draw(this)
    this.base = old
    return this
  }
  box(w, h, d, x, y, z, o, ry = 0, rx = 0, rz = 0) {
    return this.add(shape.box(), at(x, y, z, ry, rx, rz, w, h, d), o)
  }
  tube(r, h, x, y, z, o, ry = 0, rx = 0, rz = 0, n = 10) {
    return this.add(shape.tube(n), at(x, y, z, ry, rx, rz, r * 2, h, r * 2), o)
  }
  /** A thin rod between two points. */
  rod(a, b, r, o, n = 6) {
    const d = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]),
      l = d.length()
    const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize())
    return this.add(shape.tube(n), new T.Matrix4().compose(new T.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, new T.Vector3(r * 2, l, r * 2)), o)
  }
  geometry() {
    const n = this.count
    if (!n) return null
    const pos = new Float32Array(n * 3),
      nor = new Float32Array(n * 3),
      uv = new Float32Array(n * 2),
      col = new Float32Array(n * 3),
      lay = this.layered ? new Float32Array(n) : null
    let k = 0
    const N = new T.Matrix3(),
      v = new T.Vector3(),
      m = new T.Vector3(),
      s = new T.Vector3()
    for (const [geo, matrix, layer, color, tile, fit] of this.parts) {
      const p = geo.attributes.position,
        q = geo.attributes.normal,
        t = geo.attributes.uv,
        c = geo.attributes.color,
        index = geo.index
      const e = matrix ?? M.identity()
      N.getNormalMatrix(e)
      s.setFromMatrixScale(e)
      const flip = e.determinant() < 0
      const total = index ? index.count : p.count
      for (let i = 0; i < total; i++) {
        // Mirrored parts need their winding reversed to stay front-facing.
        const o = flip ? i - (i % 3) + (2 - (i % 3)) : i
        const j = index ? index.getX(o) : o
        v.fromBufferAttribute(p, j)
        m.fromBufferAttribute(q, j)
        const ax = Math.abs(m.x) * s.y * s.z,
          ay = Math.abs(m.y) * s.x * s.z,
          az = Math.abs(m.z) * s.x * s.y
        if (fit) {
          uv[k * 2] = t.getX(j) * fit[0]
          uv[k * 2 + 1] = t.getY(j) * fit[1]
        } else if (ay >= ax && ay >= az) (uv[k * 2] = v.x * s.x * tile), (uv[k * 2 + 1] = v.z * s.z * tile)
        else if (ax >= az) (uv[k * 2] = v.z * s.z * tile), (uv[k * 2 + 1] = v.y * s.y * tile)
        else (uv[k * 2] = v.x * s.x * tile), (uv[k * 2 + 1] = v.y * s.y * tile)
        v.applyMatrix4(e)
        m.applyMatrix3(N).normalize()
        pos[k * 3] = v.x
        pos[k * 3 + 1] = v.y
        pos[k * 3 + 2] = v.z
        nor[k * 3] = m.x
        nor[k * 3 + 1] = m.y
        nor[k * 3 + 2] = m.z
        col[k * 3] = color[0] * (c ? c.getX(j) : 1)
        col[k * 3 + 1] = color[1] * (c ? c.getY(j) : 1)
        col[k * 3 + 2] = color[2] * (c ? c.getZ(j) : 1)
        if (lay) lay[k] = layer
        k++
      }
    }
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.BufferAttribute(pos, 3))
    g.setAttribute('normal', new T.BufferAttribute(nor, 3))
    g.setAttribute('uv', new T.BufferAttribute(uv, 2))
    g.setAttribute('color', new T.BufferAttribute(col, 3))
    if (lay) g.setAttribute('aLayer', new T.BufferAttribute(lay, 1))
    this.parts = []
    this.count = 0
    return g
  }
}

/** Sorts parts by material and builds one mesh for each. */
export class Kit {
  constructor({ soft = false } = {}) {
    this.groups = new Map()
    this.soft = soft
  }
  of(material) {
    if (!this.groups.has(material)) {
      const b = new Batch(false)
      b.soft = this.soft
      this.groups.set(material, b)
    }
    return this.groups.get(material)
  }
  build(parent = new T.Group(), { cast = true, receive = true } = {}) {
    for (const [material, batch] of this.groups) {
      const g = batch.geometry()
      if (!g) continue
      const m = new T.Mesh(g, material)
      m.castShadow = cast && !material.transparent
      m.receiveShadow = receive
      m.userData.own = true
      parent.add(m)
    }
    this.groups.clear()
    fine.clear()
    return parent
  }
}
export const hex = (c) => {
  const k = new T.Color(c)
  return [k.r, k.g, k.b]
}
export function dispose(root) {
  root.traverse((o) => {
    if (o.isInstancedMesh) o.dispose()
    if (o.geometry && ![...store.values()].includes(o.geometry)) o.geometry.dispose()
  })
  root.removeFromParent()
}
/** Unit block with soft, evenly shaded edges for upholstery. */
export const cushion = (d = 7) =>
  keep('cushion' + d, () => {
    // Rounded block with soft edges, evenly divided so highlights stay smooth.
    const g = new T.BoxGeometry(1, 1, 1, d, d, d), p = g.attributes.position, n = g.attributes.normal, v = new T.Vector3(), e = 5
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).multiplyScalar(2)
      const [x, y, z] = [v.x, v.y, v.z].map((q) => Math.sin((q * Math.PI) / 4) / Math.SQRT1_2)
      const k = 0.5 / (Math.abs(x) ** e + Math.abs(y) ** e + Math.abs(z) ** e) ** (1 / e)
      p.setXYZ(i, x * k, y * k, z * k)
      v.set(...[x, y, z].map((q) => Math.sign(q) * Math.abs(q) ** (e - 1))).normalize()
      n.setXYZ(i, v.x, v.y, v.z)
    }
    return g
  })
