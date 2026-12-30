import * as T from 'three'
import { scratch } from './art.js'
import { atmosphere } from './air.js'
import { bent, oblong, run, section, slab, soften, turned } from './forms.js'
import { adopt, baked, cabin, finish, forget, lit } from './interior.js'
import { Kit as Parts, at, dispose, hex, keep, shape } from './mesher.js'
import { unwrap } from './unwrap.js'
import { clamp, damp } from './util.js'

export { cabin, finish, lit }
/** Colored grips, dulled by years of hands and grease. */
const handled = (color) => {
  const c = hex(color), y = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11
  return c.map((v) => (y + (v - y) * 0.62) * 0.55)
}

class Kit extends Parts {
  constructor() {
    super({ soft: true })
  }
}
const store = new Map()
const hot = new Map()
/** A brighter twin of a finish, shown under the pointer. */
function warm(material) {
  if (!hot.has(material)) {
    const m = material.clone()
    m.onBeforeCompile = material.onBeforeCompile
    m.customProgramCacheKey = material.customProgramCacheKey
    m.emissive = new T.Color(0xff9a2e)
    m.emissiveIntensity = 0.34
    adopt(m)
    hot.set(material, m)
  }
  return hot.get(material)
}
export const lampOn = (color, power = 3) => {
  const key = 'on' + color + power
  if (!store.has(key)) store.set(key, lit(new T.MeshStandardMaterial({ color: new T.Color(color).multiplyScalar(0.5), roughness: 0.3, emissive: new T.Color(color).multiplyScalar(power) }), { plain: true }, 'lens'))
  return store.get(key)
}
const lampOff = (color) => {
  const key = 'off' + color
  if (!store.has(key)) store.set(key, lit(new T.MeshStandardMaterial({ color: new T.Color(color).multiplyScalar(0.3), roughness: 0.25 }), { plain: true }, 'lens'))
  return store.get(key)
}

/** Packs dials, legends and warning plates into one texture. */
class Atlas {
  constructor(size = 2048) {
    this.size = size
    ;[this.canvas, this.x] = scratch(size, size)
    this.cx = this.cy = this.row = 0
    this.quads = []
  }
  add(matrix, w, h, draw, ppm = 2300) {
    let pw = Math.ceil(w * ppm), ph = Math.ceil(h * ppm)
    const fit = Math.min(1, 1400 / pw, 900 / ph)
    ;(pw = Math.ceil(pw * fit)), (ph = Math.ceil(ph * fit))
    if (this.cx + pw + 4 > this.size) (this.cx = 0), (this.cy += this.row + 4), (this.row = 0)
    if (this.cy + ph > this.size) return console.warn('Label atlas is full')
    const x = this.x
    x.save()
    x.translate(this.cx, this.cy)
    x.beginPath()
    x.rect(0, 0, pw, ph)
    x.clip()
    draw(x, pw, ph)
    x.restore()
    this.quads.push([matrix, w, h, this.cx, this.cy, pw, ph])
    this.cx += pw + 4
    this.row = Math.max(this.row, ph)
  }
  build(parent) {
    const pos = [], uv = [], nor = [], idx = [], v = new T.Vector3(), n = new T.Matrix3(), S = this.size
    for (const [m, w, h, x, y, pw, ph] of this.quads) {
      const base = pos.length / 3
      n.getNormalMatrix(m)
      for (const [a, b] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
        v.set(a * w, b * h, 0).applyMatrix4(m)
        pos.push(v.x, v.y, v.z)
        v.set(0, 0, 1).applyMatrix3(n).normalize()
        nor.push(v.x, v.y, v.z)
        uv.push((x + (a + 0.5) * pw) / S, 1 - (y + (0.5 - b) * ph) / S)
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
    }
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
    g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    g.setIndex(idx)
    const map = new T.CanvasTexture(this.canvas)
    map.colorSpace = T.SRGBColorSpace
    map.anisotropy = 16
    this.map = map
    const m = lit(new T.MeshStandardMaterial({ map, transparent: true, roughness: 0.5, alphaTest: 0.02, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), {
      plain: true,
      emissive: 'totalEmissiveRadiance += diffuseColor.rgb * cabNight * 0.55 * smoothstep(0.25, 0.7, max(diffuseColor.r, diffuseColor.g));',
    }, 'decal')
    this.material = m
    const mesh = new T.Mesh(g, m)
    mesh.renderOrder = 1
    mesh.receiveShadow = true
    mesh.userData.decal = mesh.userData.own = true
    parent.add(mesh)
  }
  free() {
    this.map?.dispose()
    this.material?.dispose()
  }
}

/** Instruments laid out on a flat surface. x is right, y is up, z is outward. */
export class Board {
  constructor(cab, matrix) {
    this.cab = cab
    this.m = matrix
  }
  on(x, y, z = 0, rz = 0) {
    return this.m.clone().multiply(at(x, y, z, 0, 0, rz))
  }
  /**
   * Mount for a lever that sticks out of the board. `mode` is the way a
   * positive angle leans: side (right), up, or pull (toward the driver).
   */
  stick(x, y, z = 0, mode = 'pull') {
    const lean = { side: [1, 0, 0], up: [0, 1, 0], pull: [0, -1, 0] }[mode], Y = new T.Vector3(0, 0, 1), Z = new T.Vector3(...lean), X = new T.Vector3().crossVectors(Y, Z)
    return this.on(x, y, z).multiply(new T.Matrix4().makeBasis(X, Y, Z))
  }
  plate(x, y, w, h, color = '#17191c', depth = 0.012, name = 'matte', { r = Math.min(0.012, Math.min(w, h) * 0.2), line } = {}) {
    this.cab.kit.of(finish(name)).add(slab(w, h, depth, r, Math.min(0.0028, depth * 0.45)), this.on(x, y), { color: hex(color) })
    if (line) this.outline(x, y, w - 0.012, h - 0.012, Math.max(0.004, r - 0.004), line, depth + 0.0008)
    return this
  }
  /** Painted border line. */
  outline(x, y, w, h, r = 0.01, color = '#e4e7e6', z = 0.0128, thick = 0.0016) {
    const sect = section([[-thick / 2, -0.0003], [thick / 2, -0.0003], [thick / 2, 0.0003], [-thick / 2, 0.0003]])
    this.cab.kit.of(finish('paint')).add(run(oblong(w, h, r).map((p) => [...p, 0]), sect, { closed: true, up: UP }), this.on(x, y, z), { color: hex(color) })
    return this
  }
  screw(x, y, z = 0.012, r = 0.0046, color = '#9b9fa1') {
    const cab = this.cab, k = keep('in-screw', () => turned([[0, 0.34], [0.5, 0.31], [0.82, 0.2], [0.97, 0.06], [1, 0]], 20).rotateX(Math.PI / 2)), a = (x * 91 + y * 57) % 3
    cab.kit.of(finish('metal')).add(k, this.on(x, y, z, a).multiply(at(0, 0, 0, 0, 0, 0, r)), { color: hex(color) })
    for (const q of [0, Math.PI / 2]) cab.kit.of(finish('matte')).add(keep('in-slot', () => new T.PlaneGeometry(1.1, 0.2)), this.on(x, y, z + r * 0.325, a + q).multiply(at(0, 0, 0, 0, 0, 0, r)), { color: [0.012, 0.012, 0.013] })
    return this
  }
  screws(x, y, w, h, z = 0.0118) {
    for (const i of [-1, 1]) for (const j of [-1, 1]) this.screw(x + (i * w) / 2, y + (j * h) / 2, z)
    return this
  }
  /** Knurled captive screw, as used on hinged gauge panels. */
  thumb(x, y, z = 0.012, r = 0.013) {
    const kit = this.cab.kit.of(finish('metal'))
    kit.add(keep('in-thumb', () => turned([[0, 0.72], [0.7, 0.72], [0.8, 0.66], [0.84, 0.5], [0.84, 0.2], [1.12, 0.17], [1.16, 0.1], [1.16, 0]], 36).rotateX(Math.PI / 2)), this.on(x, y, z).multiply(at(0, 0, 0, 0, 0, 0, r)), { color: hex('#c9cdcf') })
    this.cab.kit.of(finish('matte')).add(keep('in-slot', () => new T.PlaneGeometry(1.1, 0.2)), this.on(x, y, z + r * 0.728, 0.6).multiply(at(0, 0, 0, 0, 0, 0, r * 1.2)), { color: [0.02, 0.02, 0.02] })
    return this
  }
  label(text, x, y, size = 0.009, color = '#e8e8e2', { z = 0.0135, font = '700', w } = {}) {
    const width = w ?? size * (text.length * 0.72 + 0.6)
    this.cab.atlas.add(this.on(x, y, z), width, size * 1.5, (c, pw, ph) => {
      c.fillStyle = color
      c.font = `${font} ${ph * 0.66}px Overpass`
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillText(text, pw / 2, ph * 0.54, pw)
    })
    return this
  }
  art(x, y, w, h, draw, z = 0.0135, ppm) {
    this.cab.atlas.add(this.on(x, y, z), w, h, draw, ppm)
    return this
  }
  /** Round instrument with a printed face and live needles. */
  gauge(x, y, r, spec) {
    const { cab } = this, z = spec.z ?? 0.014, o = { from: -135, to: 135, face: '#111315', ink: '#f1f1ea', rim: 'black', ...spec }
    const [k0, col] = { black: ['plastic', '#0a0b0c'], chrome: ['metal', '#dfe3e5'], brass: ['metal', '#9c8050'] }[o.rim]
    const bezel = keep('in-bezel', () => turned([[1.2, 0], [1.2, 0.1], [1.19, 0.15], [1.17, 0.19], [1.14, 0.215], [1.1, 0.235], [1.05, 0.235], [1.02, 0.215], [1.005, 0.17], [0.985, 0.02]], 56).rotateX(Math.PI / 2))
    cab.kit.of(finish(k0)).add(bezel, this.on(x, y, z - 0.004).multiply(at(0, 0, 0, 0, 0, 0, r)), { color: hex(col) })
    cab.kit.of(finish('glass')).add(keep('in-watch', () => new T.CircleGeometry(1.01, 40)), this.on(x, y, z - 0.004 + r * 0.175).multiply(at(0, 0, 0, 0, 0, 0, r)))
    cab.atlas.add(this.on(x, y, z), r * 2, r * 2, (c, w) => dial(c, w, o), 2600)
    const needles = (Array.isArray(o.value) ? o.value : [o.value]).map((get, i) => {
      const color = i ? '#d8392b' : (o.needle ?? '#f4f4ee')
      const g = keep('in-needle' + color, () => {
        const b = new Kit().of(finish('plastic')), c = hex(color)
        b.add(new T.CylinderGeometry(0.011, 0.036, 0.84, 4, 1).scale(1, 1, 0.3).translate(0, 0.4, 0), at(), { color: c })
        b.add(new T.CylinderGeometry(0.04, 0.052, 0.24, 4, 1).scale(1, 1, 0.3).translate(0, -0.13, 0), at(), { color: [0.02, 0.02, 0.02] })
        b.add(turned([[0, 0.07], [0.05, 0.068], [0.085, 0.05], [0.095, 0.02], [0.095, 0]], 28).rotateX(Math.PI / 2), at(), { color: [0.03, 0.03, 0.03] })
        return b.geometry()
      })
      const m = new T.Mesh(g, finish('plastic'))
      m.castShadow = m.userData.plain = true
      m.matrixAutoUpdate = false
      cab.group.add(m)
      return { m, get, at: this.on(x, y, z + 0.005 + i * 0.003), v: o.min, r }
    })
    cab.gauges.push({ ...o, needles })
    return this
  }
  screen(x, y, w, h, draw, { px = 900, bezel = 0.014, glow = 1.15, paper = false, line } = {}) {
    const { cab } = this
    let z = 0.0082
    if (!paper) {
      // Molded surround with a raised lip and the glass set slightly back.
      const f = Math.max(0.006, bezel), kit = cab.kit.of(finish('plastic')), color = hex('#101214')
      kit.add(slab(w + f * 2, h + f * 2, 0.012, f * 0.9, 0.002), this.on(x, y), { color })
      const e = f * 0.5
      kit.add(run(oblong(w + f, h + f, f * 0.55).map((p) => [...p, 0]), section([[-e, 0], [-e * 0.86, 0.008], [e * 0.9, 0.0085], [e, 0]], f * 0.2), { closed: true, up: UP }), this.on(x, y, 0.0115), { color })
      if (line) this.outline(x, y, w + f * 0.8, h + f * 0.8, f * 0.5, line, 0.0201, 0.0018)
      z = 0.0128
    }
    const pw = Math.round(w * px * 2.2), ph = Math.round(h * px * 2.2)
    const [c, ctx] = scratch(pw, ph), map = new T.CanvasTexture(c)
    map.colorSpace = T.SRGBColorSpace
    map.anisotropy = 8
    const mat = paper
      ? lit(new T.MeshStandardMaterial({ map, roughness: 0.85 }), { plain: true }, 'print', 0.6)
      : lit(new T.MeshStandardMaterial({ color: 0x030405, roughness: 0.13, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: glow }), { plain: true }, 'panel', 0.5)
    const m = new T.Mesh(keep('in-plane', () => new T.PlaneGeometry(1, 1)), mat)
    m.userData.plain = !paper
    m.receiveShadow = true
    m.matrixAutoUpdate = false
    m.matrix.copy(this.on(x, y, z).multiply(at(0, 0, 0, 0, 0, 0, w, h, 1)))
    cab.group.add(m)
    cab.screens.push({ ctx, map, mat, draw, w: pw, h: ph, glow: paper ? 0 : glow, mesh: m })
    return this
  }
  /** Indicator lamp driven by a state function. */
  lamp(x, y, r, color, on, label) {
    const m = new T.Mesh(keep('in-lens', () => new T.SphereGeometry(1, 16, 8, 0, 7, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, 0.5)), lampOff(color))
    m.matrixAutoUpdate = false
    m.matrix.copy(this.on(x, y, 0.0135).multiply(at(0, 0, 0, 0, 0, 0, r)))
    this.cab.kit.of(finish('metal')).add(keep('in-collar', () => turned([[1, 0.1], [1.02, 0.34], [1.12, 0.38], [1.26, 0.3], [1.32, 0]], 32).rotateX(Math.PI / 2)), this.on(x, y, 0.012).multiply(at(0, 0, 0, 0, 0, 0, r)), { color: hex('#a9adb0') })
    this.cab.group.add(m)
    this.cab.lamps.push({ m, color, on, was: false })
    if (label) this.label(label, x, y - r - 0.009, 0.0065)
    return this
  }
  button(x, y, spec) {
    const { cab } = this, o = { w: 0.024, h: 0.024, color: '#30343a', round: false, ...spec }
    const node = new T.Group()
    node.matrixAutoUpdate = false
    const base = this.on(x, y, 0.012)
    node.matrix.copy(base)
    const kit = cab.kit.of(finish('plastic')), guard = hex(o.guard ?? '#0c0d0e')
    if (o.round) kit.add(keep('in-guard', () => turned([[1.42, 0], [1.42, 0.09], [1.36, 0.15], [1.2, 0.17], [1.13, 0.15], [1.1, 0.02]], 40).rotateX(Math.PI / 2)), this.on(x, y, 0.0115).multiply(at(0, 0, 0, 0, 0, 0, o.w / 2, o.w / 2, 0.04)), { color: guard })
    else {
      const f = 0.0042, sect = section([[-f / 2, 0], [-f / 2, 0.0075], [f / 2, 0.0075], [f / 2, 0]], 0.0014, 2)
      kit.add(run(oblong(o.w + 0.0075, o.h + 0.0075, 0.004, 3).map((p) => [...p, 0]), sect, { closed: true, up: UP }), this.on(x, y, 0.0118), { color: guard })
    }
    const cap = new T.Mesh(
      o.round ? keep('in-mushroom', () => turned([[0, 1], [0.35, 0.985], [0.62, 0.93], [0.82, 0.82], [0.95, 0.64], [1, 0.45], [0.97, 0.3], [0.88, 0.2], [0.6, 0.14], [0.58, -0.6]], 44).rotateX(Math.PI / 2)) : slab(o.w, o.h, 0.0105, 0.0032, 0.0019, 3),
      o.lit ? lampOff(o.color) : keep('in-cap' + o.color, () => lit(new T.MeshStandardMaterial({ color: o.color, roughness: 0.36 }), { plain: true }, 'lens', 0.7)),
    )
    cap.castShadow = cap.receiveShadow = true
    if (o.round) cap.scale.set(o.w / 2, o.w / 2, 0.02), (cap.position.z = 0.012)
    node.add(cap)
    if (o.legend) {
      // Printed just above the cap so it always reads.
      cab.atlas.add(this.on(x, y + (o.round ? o.w * 0.9 : o.h / 2 + 0.0085), 0.0136), Math.max(o.w * 1.7, o.legend.length * 0.0058), 0.0105, legend(o.legend, '#e8e8e2'))
    }
    cab.group.add(node)
    const c = cab.control({ type: 'button', node, cap, base, color: o.color, sink: 0, reach: Math.max(0.02, o.w * 0.75), grip: base, ...o })
    if (o.lit) cab.lamps.push({ m: cap, color: o.color, on: o.lit, was: false })
    return c
  }
  toggle(x, y, spec) {
    const { cab } = this, o = { states: 2, color: '#cfd3d5', size: 1, ...spec }
    const base = this.on(x, y, 0.012)
    cab.kit.of(finish('metal')).add(keep('in-nut', () => turned([[0.0112, 0], [0.0112, 0.0012], [0.0092, 0.0016], [0.0092, 0.0044], [0.0084, 0.0052], [0.0062, 0.0055], [0.006, 0.0085], [0.0048, 0.0092], [0.0036, 0.006]], 24).rotateX(Math.PI / 2)), this.on(x, y, 0.0118).multiply(at(0, 0, 0, 0, 0, 0, o.size)), { color: [0.55, 0.56, 0.58] })
    const node = new T.Group(), bat = new T.Mesh(keep('in-bat', () => {
      const b = new Kit().of(finish('metal'))
      b.add(turned([[0.0031, 0], [0.0033, 0.008], [0.0052, 0.026], [0.006, 0.033], [0.0056, 0.0375], [0.0038, 0.0402], [0, 0.0412]], 20).rotateX(Math.PI / 2), at(), { color: [0.78, 0.79, 0.8] })
      return b.geometry()
    }), finish('metal'))
    node.matrixAutoUpdate = false
    bat.scale.setScalar(o.size)
    bat.castShadow = true
    node.add(bat)
    cab.group.add(node)
    if (o.legend) cab.atlas.add(this.on(x, y - 0.026 * o.size, 0.0136), Math.max(0.03, o.legend.length * 0.0062), 0.0105, legend(o.legend, '#e8e8e2'))
    return cab.control({ type: 'toggle', node, bat, base, reach: 0.022 * o.size, grip: base, tilt: 0, ...o })
  }
}
const legend = (text, color) => (c, w, h) => {
  c.fillStyle = color
  c.font = `700 ${h * 0.72}px Overpass`
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillText(text, w / 2, h * 0.55, w)
}
function dial(c, w, o) {
  const R = w / 2, rad = (v) => (((o.from + ((v - o.min) / (o.max - o.min)) * (o.to - o.from)) - 90) * Math.PI) / 180
  c.fillStyle = o.face
  c.beginPath()
  c.arc(R, R, R, 0, 7)
  c.fill()
  c.strokeStyle = c.fillStyle = o.ink
  if (o.band) for (const [a, b, col] of o.band) {
    c.strokeStyle = col
    c.lineWidth = R * 0.07
    c.beginPath()
    c.arc(R, R, R * 0.88, rad(a), rad(b))
    c.stroke()
  }
  c.strokeStyle = o.ink
  const n = Math.round((o.max - o.min) / (o.minor ?? o.step / 5))
  for (let i = 0; i <= n; i++) {
    const v = o.min + ((o.max - o.min) * i) / n, big = Math.abs(v / o.step - Math.round(v / o.step)) < 0.01, a = rad(v)
    c.lineWidth = R * (big ? 0.03 : 0.013)
    c.beginPath()
    c.moveTo(R + Math.cos(a) * R * 0.93, R + Math.sin(a) * R * 0.93)
    c.lineTo(R + Math.cos(a) * R * (big ? 0.78 : 0.85), R + Math.sin(a) * R * (big ? 0.78 : 0.85))
    c.stroke()
    if (big) {
      c.font = `700 ${R * (o.text ?? 0.19)}px Overpass`
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillText(String(Math.round(v)), R + Math.cos(a) * R * 0.6, R + Math.sin(a) * R * 0.6)
    }
  }
  c.font = `800 ${R * 0.115}px Overpass`
  c.textAlign = 'center'
  c.fillText(o.label ?? '', R, R * 1.33, R * 0.62)
  c.font = `600 ${R * 0.1}px Overpass`
  c.fillText(o.unit ?? '', R, R * 1.47, R * 0.5)
}

const UP = new T.Vector3(0, 0, 1)
const V = new T.Vector3(), W = new T.Vector3(), M = new T.Matrix4(), RX = new T.Matrix4()
/** One finished cab: static shell, live instruments and controls. */
export class Cab {
  constructor(id = '') {
    this.id = id
    this.corner = 0.055 // radius of window corners
    this.group = new T.Group()
    this.kit = new Kit()
    this.atlas = new Atlas()
    this.controls = []
    this.gauges = []
    this.screens = []
    this.lamps = []
    this.panes = []
    this.openings = []
    this.wipers = []
    this.parts = []
    this.turn = 0
    this.wipe = 0
    this.bounds = null
  }
  control(o) {
    // Position of the handle in cab space, used for touch and hover.
    o.where = new T.Vector3()
    if (o.grip?.isMatrix4) o.where.setFromMatrixPosition(o.grip)
    o.reach ??= 0.05
    this.controls.push(o)
    return o
  }
  by(id) {
    return this.controls.find((c) => c.id === id)
  }
  board(x, y, z, ry = 0, rx = 0, rz = 0) {
    return new Board(this, at(x, y, z, ry, rx, rz))
  }
  box(name, color, w, h, d, x, y, z, ry = 0, rx = 0, rz = 0, round) {
    this.kit.of(finish(name)).box(w, h, d, x, y, z, { color: hex(color), round }, ry, rx, rz)
    return this
  }
  /** Molded part with generous edges. */
  mold(name, color, w, h, d, x, y, z, round, ry = 0, rx = 0, rz = 0) {
    return this.box(name, color, w, h, d, x, y, z, ry, rx, rz, round)
  }
  tube(name, color, r, h, x, y, z, ry = 0, rx = 0, rz = 0, n = 18) {
    this.kit.of(finish(name)).tube(r, h, x, y, z, { color: hex(color), tile: 1.6 }, ry, rx, rz, n)
    return this
  }
  rod(name, color, a, b, r, n = 10) {
    this.kit.of(finish(name)).rod(a, b, r, { color: hex(color), tile: 1.6 }, n)
    return this
  }
  pipe(name, color, points, r, bend) {
    return this.add(name, color, bent(points, r, bend), at())
  }
  add(name, color, geometry, matrix) {
    this.kit.of(finish(name)).add(geometry, matrix, { color: hex(color), tile: 1.6 })
    return this
  }
  /** Sheet with openings. Points are in the plane of `matrix`. */
  sheet(name, color, points, holes, matrix, thick = 0.04) {
    const s = new T.Shape(points.map((p) => new T.Vector2(...p)))
    for (const h of holes) s.holes.push(new T.Path(this.shapely(h).map((p) => new T.Vector2(...p))))
    const g = new T.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false }).translate(0, 0, -thick)
    this.add(name, color, g, matrix)
    return this
  }
  /** Openings with a few corners get them rounded. */
  shapely(points) {
    return points.length < 9 ? soften(points, this.corner, this.tiny ? 4 : 7) : points
  }
  /** Rubber seal and glass in an opening. */
  window(points, matrix, { frame = 0.022, color = '#0c0d0e', wiper = null, out = -0.02, seal = 'plastic' } = {}) {
    points = this.shapely(points)
    // Outer flange, then a rounded lip gripping the glass.
    const f = frame, path = points.map((p) => [...p, 0]), key = points.length > 12 && seal === 'metal'
    const sect = key ? section([[-f, -0.03], [f, -0.03], [f, f], [-f, f]], f * 0.8, this.tiny ? 2 : 4) : section([[-f * 1.5, -0.045], [f * 1.5, -0.045], [f * 1.5, 0.004], [f * 0.95, 0.012], [0, 0.015], [-f * 0.95, 0.012], [-f * 1.5, 0.004]], 0.006, this.tiny ? 1 : 3)
    this.add(seal === 'plastic' ? 'rubber' : seal, color, run(path, sect, { closed: true, up: UP }), matrix)
    this.openings.push([matrix, points])
    const g = new T.ShapeGeometry(new T.Shape(points.map((p) => new T.Vector2(...p)))), uv = g.attributes.uv, q = g.attributes.position
    for (let i = 0; i < q.count; i++) uv.setXY(i, q.getX(i), q.getY(i))
    const u = { wiper: { value: new T.Vector4(...(wiper ? [wiper.x, wiper.y, wiper.len, wiper.on ?? 1] : [0, 0, 0, 0])) }, sweep: { value: new T.Vector4(...(wiper ? [wiper.from, wiper.to, 0, 1] : [0, 1, 0, 1])) } }
    const m = new T.Mesh(g, pane(u))
    m.matrixAutoUpdate = false
    m.matrix.copy(matrix).multiply(at(0, 0, out))
    m.renderOrder = 5
    this.group.add(m)
    this.panes.push({ m, u })
    if (wiper) {
      const arm = new T.Mesh(keep('in-wiper', () => {
        const b = new Kit().of(finish('plastic')), c = [0.02, 0.02, 0.022]
        b.rod([0, 0, 0], [0.004, 0.66, 0], 0.0045, { color: c }, 10)
        b.rod([-0.014, 0, 0], [-0.004, 0.62, 0], 0.0035, { color: c }, 8)
        for (const [y, h] of [[0.68, 0.6], [0.5, 0.22], [0.86, 0.22]]) b.box(0.007, h, h > 0.3 ? 0.013 : 0.006, 0.008, y, h > 0.3 ? 0.014 : 0.002, { color: c })
        b.tube(0.03, 0.03, 0, 0, 0, { color: c }, 0, Math.PI / 2, 0, 14)
        return b.geometry()
      }), finish('plastic'))
      arm.matrixAutoUpdate = false
      arm.userData.plain = arm.castShadow = true
      this.group.add(arm)
      this.wipers.push({ arm, base: matrix.clone().multiply(at(wiper.x, wiper.y, out - 0.03)), ...wiper, u })
    }
    return this
  }
  /**
   * Hinged handle. In its own frame the arm points up (+y) and swings about x;
   * a positive angle leans toward +z.
   */
  lever(id, matrix, spec) {
    const o = { len: 0.2, from: -0.6, to: 0.6, min: 0, max: 1, knob: 'ball', color: '#16181a', arm: '#a9adaf', thick: 0.009, ...spec }
    const node = new T.Group(), k = new Kit(), metal = k.of(finish('metal')), plastic = k.of(finish(o.wooden ? 'wood' : 'plastic')), c = handled(o.color)
    node.matrixAutoUpdate = false
    const [bx, bz] = o.bend ?? [0, 0], arm = { color: hex(o.arm) }, put = (kit, g, y = o.len, color = c) => kit.add(g, at(bx, y, bz), { color })
    metal.add(o.bend ? bent([[0, 0, 0], [0, o.len * 0.5, 0], [bx, o.len, bz]], o.thick * 0.86, 0.05, 16) : turned([[o.thick * 1.15, 0], [o.thick, o.len * 0.3], [o.thick * 0.78, o.len]], 20), at(), arm)
    metal.tube(o.thick * 2.1, o.thick * 4, 0, 0, 0, arm, 0, 0, Math.PI / 2, 24)
    if (o.knob !== 'ring') put(metal, keep('in-ferrule', () => turned([[0.0085, -0.034], [0.0125, -0.031], [0.0135, -0.026], [0.0135, -0.018], [0.012, -0.012]], 24)), o.len, hex(o.arm))
    if (o.knob === 'ball') put(plastic, keep('in-knob', () => turned([[0.0085, -0.021], [0.011, -0.019], [0.0165, -0.014], [0.0207, -0.006], [0.0218, 0.002], [0.0206, 0.0095], [0.0165, 0.0165], [0.0095, 0.0212], [0, 0.0228]], 36)))
    if (o.knob === 'bar') put(plastic, keep('in-bar', () => turned([[0, -0.06], [0.007, -0.0592], [0.0112, -0.056], [0.013, -0.05], [0.0138, -0.034], [0.0128, 0], [0.0138, 0.034], [0.013, 0.05], [0.0112, 0.056], [0.007, 0.0592], [0, 0.06]], 28).rotateZ(Math.PI / 2)))
    if (o.knob === 'tee') {
      // Broad palm grip on a tapered neck.
      put(plastic, keep('in-palm', () => turned([[0, -0.047], [0.009, -0.0462], [0.0148, -0.0425], [0.0176, -0.035], [0.0186, -0.018], [0.0178, 0], [0.0186, 0.018], [0.0176, 0.035], [0.0148, 0.0425], [0.009, 0.0462], [0, 0.047]], 32).rotateZ(Math.PI / 2).scale(1, 0.86, 1.12)))
      put(plastic, keep('in-neck', () => turned([[0.0125, -0.056], [0.0132, -0.05], [0.0128, -0.03], [0.0165, -0.008]], 28)))
      metal.add(keep('in-capring', () => turned([[0.0128, -0.0015], [0.0136, 0], [0.0128, 0.0015]], 28)), at(bx, o.len - 0.057, bz), arm)
    }
    if (o.knob === 'pistol') put(plastic, keep('in-pistol', () => turned([[0, -0.028], [0.0125, -0.0265], [0.0148, -0.02], [0.0142, 0], [0.0168, 0.022], [0.0172, 0.046], [0.0155, 0.062], [0.0105, 0.071], [0, 0.074]], 32)))
    if (o.knob === 'grip') {
      put(plastic, keep('in-grip', () => turned([[0, -0.106], [0.012, -0.105], [0.0142, -0.099], [0.0138, -0.07], [0.0162, -0.04], [0.0158, -0.012], [0.0132, 0.014], [0.011, 0.022]], 32)))
      metal.add(shape.ball(20, 14), at(bx, o.len + 0.035, bz, 0, 0, 0, 0.026), arm)
    }
    if (o.knob === 'ring') metal.add(keep('in-ringgrip', () => new T.TorusGeometry(0.035, 0.0065, 16, 48)), at(bx, o.len + 0.03, bz), arm)
    if (o.slot) {
      // Slotted gate the handle rides in, with ribbed edges.
      const [w, l] = o.slot === true ? [0.052, 0.15] : o.slot, flat = matrix.clone().multiply(at(0, -0.006, 0, 0, -Math.PI / 2)), kit = this.kit.of(finish('plastic'))
      kit.add(slab(w, l, 0.012, 0.009, 0.003), flat, { color: hex('#121416') })
      this.kit.of(finish('matte')).add(slab(o.thick * 2.4, l - 0.024, 0.0008, o.thick * 1.1, 0.0003), flat.clone().multiply(at(0, 0, 0.0116)), { color: [0.004, 0.004, 0.005] })
      this.kit.of(finish('metal')).add(run(oblong(o.thick * 2.4 + 0.004, l - 0.02, o.thick * 1.3).map((p) => [...p, 0]), section([[-0.0014, 0], [-0.0014, 0.0018], [0.0014, 0.0018], [0.0014, 0]], 0.0006, 1), { closed: true, up: UP }), flat.clone().multiply(at(0, 0, 0.0118)), { color: hex('#8e9396') })
      for (let i = -4; i <= 4; i++) for (const e of [-1, 1]) kit.add(shape.box(), flat.clone().multiply(at(e * w * 0.39, (i * (l - 0.036)) / 8, 0.0122, 0, 0, 0, w * 0.09, i % 4 ? 0.0012 : 0.0022, 0.001)), { color: hex('#d9dcdb') })
    }
    k.build(node)
    this.group.add(node)
    const c2 = this.control({ id, type: 'lever', node, base: matrix, tip: new T.Vector3(bx, o.len + (o.knob === 'ring' ? 0.03 : 0), bz), reach: 0.055, angle: null, ...o })
    this.pose(c2, o.rest ?? o.min)
    return c2
  }
  /** Round hand wheel turning about its own z axis. */
  wheel(id, matrix, spec) {
    const o = { r: 0.09, from: 0, to: -Math.PI * 3, min: 0, max: 1, color: '#8c1f16', wheel: true, ...spec }
    const node = new T.Group(), k = new Kit(), b = k.of(finish(o.finish ?? 'plastic')), c = handled(o.color)
    node.matrixAutoUpdate = false
    b.add(new T.TorusGeometry(o.r, o.r * 0.1, 18, 56), at(), { color: c })
    for (let i = 0; i < 5; i++) { const a = (i * Math.PI * 2) / 5; b.add(turned([[o.r * 0.1, 0], [o.r * 0.065, o.r * 0.5], [o.r * 0.09, o.r * 0.95]], 14), at(0, 0, 0, 0, 0, a), { color: c }) }
    b.add(turned([[0, 0.24], [0.16, 0.22], [0.24, 0.12], [0.26, 0], [0.24, -0.12]], 28).rotateX(Math.PI / 2), at(0, 0, 0, 0, 0, 0, o.r), { color: c })
    k.of(finish('metal')).tube(o.r * 0.12, 0.05, 0, 0, -0.01, { color: [0.6, 0.6, 0.6] }, 0, Math.PI / 2, 0, 14)
    if (o.crank) k.of(finish('metal')).tube(0.013, 0.08, 0, o.r, 0.05, { color: [0.8, 0.8, 0.8] }, 0, Math.PI / 2, 0, 14)
    k.build(node)
    this.group.add(node)
    const w = this.control({ id, type: 'lever', node, base: matrix, tip: new T.Vector3(0, o.r, 0.03), reach: o.r + 0.03, angle: null, ...o })
    this.pose(w, o.rest ?? o.min)
    return w
  }
  pose(c, value) {
    const a = c.from + ((value - c.min) / (c.max - c.min)) * (c.to - c.from)
    if (c.angle === a) return
    c.angle = a
    c.wheel ? RX.makeRotationZ(a) : RX.makeRotationX(a)
    c.node.matrix.multiplyMatrices(c.base, RX)
    c.node.matrixWorldNeedsUpdate = true
    c.wheel ? c.where.setFromMatrixPosition(c.base) : c.where.copy(c.tip).applyMatrix4(c.node.matrix)
  }
  /** Lever value for a point in cab space, for a hand or pointer. */
  valueAt(c, point, last = c.angle) {
    V.copy(point).applyMatrix4(M.copy(c.base).invert())
    let a = c.wheel ? Math.atan2(-V.x, V.y) : Math.atan2(V.z, V.y) - Math.atan2(c.tip.z, c.tip.y)
    if (c.wheel) a += Math.round((last - a) / (Math.PI * 2)) * Math.PI * 2
    else if (a > Math.PI) a -= Math.PI * 2
    else if (a < -Math.PI) a += Math.PI * 2
    return clamp(c.min + ((a - c.from) / (c.to - c.from)) * (c.max - c.min), Math.min(c.min, c.max), Math.max(c.min, c.max))
  }
  hover(c, on) {
    if (!c || c.warm === on) return
    c.warm = on
    c.node.traverse((o) => {
      if (!o.isMesh) return
      if (on) (o.userData.cool = o.material), !o.material.isMeshBasicMaterial && (o.material = warm(o.material))
      else if (o.userData.cool) o.material = o.userData.cool
    })
  }
  seal() {
    this.kit.build(this.group)
    this.atlas.build(this.group)
    this.group.traverse((o) => {
      if (o.isMesh && o.material.transparent && !o.userData.decal) o.renderOrder = Math.max(o.renderOrder, 4), (o.receiveShadow = false)
    })
    if (this.id) this.layout = unwrap(this.group, this.space, this.tiny)
    // Fit the light once it has loaded. Until then every surface gets an even share.
    this.ready = this.id ? baked(this) : Promise.resolve()
    this.group.traverse((o) => {
      if (o.isMesh && !o.matrixAutoUpdate) o.matrixWorldNeedsUpdate = true
    })
    return this
  }
  update(st, dt, { rain = 0, snow = 0, rate = 1 } = {}) {
    for (const c of this.controls) {
      if (c.type === 'lever') {
        const v = c.held ? c.raw ?? c.read(st) : c.read(st)
        c.shown = c.shown == null ? v : damp(c.shown, v, c.held ? 40 : 14, dt)
        if (Math.abs(c.shown - v) < 0.0005) c.shown = v
        this.pose(c, c.shown)
      } else if (c.type === 'button') {
        const down = c.down || c.read?.(st) ? 1 : 0
        c.sink = damp(c.sink, down, 30, dt)
        const z = -0.0055 * c.sink
        if (c.z !== z) (c.z = z), c.node.matrix.multiplyMatrices(c.base, M.makeTranslation(0, 0, z)), (c.node.matrixWorldNeedsUpdate = true)
      } else if (c.type === 'toggle') {
        const v = c.read(st) / (c.states - 1), a = 0.42 - v * 0.84
        c.tilt = damp(c.tilt, a, 24, dt)
        c.node.matrix.multiplyMatrices(c.base, RX.makeRotationX(c.tilt))
        c.node.matrixWorldNeedsUpdate = true
      }
    }
    for (const g of this.gauges)
      for (const n of g.needles) {
        n.v = damp(n.v, clamp(n.get(st), g.min - (g.max - g.min) * 0.01, g.max * 1.02), 9, dt)
        if (Math.abs(n.v - (n.last ?? 1e9)) < (g.max - g.min) * 0.0003) continue
        n.last = n.v
        const a = (-(g.from + ((n.v - g.min) / (g.max - g.min)) * (g.to - g.from)) * Math.PI) / 180
        n.m.matrix.copy(n.at).multiply(RX.makeRotationZ(a)).scale(V.setScalar(n.r))
        n.m.matrixWorldNeedsUpdate = true
      }
    for (const l of this.lamps) {
      const on = !!l.on(st)
      if (on !== l.was) {
        l.was = on
        l.m.material = l.m.userData.cool = on ? lampOn(l.color, 2.6) : lampOff(l.color)
      }
    }
    // Screens share one redraw slot per frame.
    this.wait = (this.wait ?? 0) - dt
    if (this.screens.length && this.wait <= 0) {
      this.wait = 0.11 / this.screens.length
      this.redraw(this.screens[(this.turn = (this.turn + 1) % this.screens.length)], st)
    }
    // Wipers share one phase with the shader that clears the drops.
    const speed = [0, 0.42, 0.75, 1.15][st.c.wipers] ?? 0
    if (speed || this.wipe % 1 > 0.02) this.wipe += dt * (speed || 0.6)
    if (!speed && this.wipe % 1 < 0.03) this.wipe = 0
    const f = this.wipe % 1, pos = f < 0.5 ? f * 2 : 2 - f * 2, ease = pos * pos * (3 - 2 * pos)
    for (const w of this.wipers) {
      const rest = w.from + Math.sign(w.from - w.to) * (w.park ?? 0.55), lift = Math.min(1, (this.wipe % 1) * 12, (1 - (this.wipe % 1)) * 12, this.wipe ? 1 : 0)
      const a = speed ? w.from + (w.to - w.from) * ease : rest + (w.from + (w.to - w.from) * ease - rest) * lift
      w.arm.matrix.copy(w.base).multiply(RX.makeRotationZ(a)).scale(V.set(1, w.len, 1))
      w.arm.matrixWorldNeedsUpdate = true
      w.u.sweep.value.set(w.from, w.to, ease, f < 0.5 ? 1 : -1)
      w.u.wiper.value.w = speed ? 1 : 0
    }
    drops.rain.value = damp(drops.rain.value, rain, 0.35, dt)
    drops.snow.value = damp(drops.snow.value, snow, 0.35, dt)
    drops.rush.value = rate
    this.extra?.(st, dt)
  }
  redraw(s, st) {
    s.ctx.save()
    s.draw(s.ctx, s.w, s.h, st)
    s.ctx.restore()
    s.map.needsUpdate = true
  }
  brighten(night) {
    for (const s of this.screens) s.mat.emissiveIntensity = s.glow * (night ? 0.42 : 1)
  }
  free() {
    this.atlas.free()
    forget(this.id)
    for (const s of this.screens) s.map.dispose(), s.mat.dispose()
    for (const p of this.panes) p.m.material.dispose()
    dispose(this.group)
  }
}

const drops = { rain: { value: 0 }, snow: { value: 0 }, rush: { value: 0 } }
/** Window glass with running rain. Drops thin out where the wiper passes. */
function pane(u) {
  const m = new T.MeshPhysicalMaterial({ color: 0x0a0d0f, transparent: true, opacity: 0.05, roughness: 0.04, side: T.DoubleSide, depthWrite: false })
  return atmosphere(m, {
    uniforms: { ...u, dropRain: drops.rain, dropSnow: drops.snow, dropRush: drops.rush },
    vertexHead: 'varying vec2 vPane;', vertexEnd: 'vPane = uv;',
    head: `varying vec2 vPane; uniform vec4 wiper, sweep; uniform float dropRain, dropSnow, dropRush;
      vec3 dh(vec2 p){ uvec2 q = uvec2(ivec2(p) + 4096) * uvec2(1597334673u, 3812015801u); uint n = (q.x ^ q.y) * 1597334673u; return vec3(uvec3(n, n * 48271u, n * 16807u) >> 8) / 16777215.0; }
      // One layer of beads: xy = lens offset, z = coverage.
      vec3 beads(vec2 p, float cell, float keep, float run) {
        vec2 g = p / cell; g.y += run; vec2 i = floor(g), f = fract(g) - 0.5; vec3 h = dh(i);
        float r = (0.12 + 0.28 * h.z) * step(h.x, keep); vec2 o = (vec2(fract(h.y * 7.1), fract(h.y * 13.7)) - 0.5) * 0.45; vec2 d = (f - o) * vec2(1.0, 0.82 + 0.2 * h.z);
        float l = length(d); return vec3(d / max(r, 0.001), smoothstep(r, r * 0.72, l) * step(0.001, r));
      }`,
    color: `
      float since = 3.0;
      if (wiper.z > 0.0 && wiper.w > 0.5) {
        vec2 w = vPane - wiper.xy; float a = (atan(-w.x, w.y) - sweep.x) / (sweep.y - sweep.x), p = sweep.z, l = length(w);
        if (a > 0.0 && a < 1.0 && l < wiper.z && l > wiper.z * 0.3) since = (sweep.w > 0.0 ? (a < p ? p - a : p + a) : (a > p ? a - p : 2.0 - a - p)) * 0.8;
      }
      float fresh = smoothstep(0.02, 2.0, since), wet = max(dropRain, dropSnow * 0.7);
      vec3 b1 = beads(vPane, 0.011, wet * 0.62 * fresh, 0.0), b2 = beads(vPane + 3.7, 0.026, wet * 0.42 * smoothstep(0.4, 2.4, since), 0.0);
      float lane = dh(vec2(floor(vPane.x / 0.034), 3.0)).x;
      vec3 b3 = beads(vPane * vec2(1.0, 0.42), 0.034, dropRain * 0.4 * fresh, airTime * (0.25 + lane) * (1.0 + dropRush * 0.03) * (dropRush > 14.0 ? -1.0 : 1.0));
      vec3 bead = b2.z > 0.1 ? b2 : b1.z > 0.1 ? b1 : b3; float cover = max(max(b1.z, b2.z), b3.z);
      // Each bead shows an upside-down view: bright below, dark on top.
      vec3 inside = mix(airFog * 0.42 * vec3(0.8, 0.95, 0.75), airFog * 1.25, smoothstep(0.5, -0.6, bead.y)) + airFog * 0.8 * smoothstep(0.35, 0.0, length(bead.xy - vec2(-0.35, 0.4)));
      float flake = dropSnow * smoothstep(0.3, 1.0, fresh) * smoothstep(0.55, 0.75, dh(floor(vPane / 0.004)).x) * 0.25;`,
    emissive: 'totalEmissiveRadiance += inside * cover * 0.8 + airFog * flake;',
    end: 'gl_FragColor.a = clamp(gl_FragColor.a + cover * 0.62 + flake + wet * 0.05 * fresh, 0.0, 1.0);',
    clear: true,
  }, 'pane')
}
export { V as tmp, W as tmp2 }
