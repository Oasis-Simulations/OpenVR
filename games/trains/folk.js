import * as T from 'three'
import { Batch, at, hex, keep, shape } from './mesher.js'
import { L } from './facades.js'

const SKIN = ['#f0c8a4', '#d9a077', '#a86f48', '#6d4329', '#eab990'].map(hex)
const TOP = ['#2c3e55', '#8b2f2a', '#c9c4b8', '#3c5a45', '#1f2326', '#b98a3a', '#5e6f7d', '#7a4a63', '#dfe3e5'].map(hex)
const LEG = ['#22282f', '#3a4a63', '#6b5d4a', '#1a1b1d', '#7c7f80'].map(hex)
const HAIR = ['#1b1512', '#3b2a1e', '#6d4e30', '#8f8b84', '#b08a52'].map(hex)

const limb = (r0, r1) => keep('limb' + r0 + r1, () => new T.CylinderGeometry(r0, r1, 1, 8, 1))
/** A standing figure, about 1.72 m tall, facing -z. */
export function person(b, rnd, matrix) {
  const pick = (a) => a[Math.floor(rnd() * a.length)]
  const o = (color) => ({ layer: L.plain, color, tile: 1 })
  const skin = o(pick(SKIN)), top = o(pick(TOP)), leg = o(pick(LEG)), hair = o(pick(HAIR)), shoe = o([0.03, 0.03, 0.03])
  const k = 0.93 + rnd() * 0.13, stance = 0.02 + rnd() * 0.06, skirt = rnd() < 0.2
  b.within(matrix.clone().multiply(at(0, 0, 0, 0, 0, 0, k)), () => {
    for (const s of [-1, 1]) {
      const z = s * stance
      b.rod([s * 0.095, 0.86, 0], [s * 0.1, 0.46, z * 0.6], 0.072, leg, 8)
      b.rod([s * 0.1, 0.48, z * 0.6], [s * 0.1, 0.07, z], 0.05, skirt ? skin : leg, 8)
      b.add(shape.ball(8, 6), at(s * 0.1, 0.045, z - 0.045, 0, 0, 0, 0.1, 0.1, 0.27), shoe)
      const swing = rnd() * 0.35, bent = rnd() < 0.35
      const elbow = [s * 0.27, 1.12, 0.04], hand = bent ? [s * 0.12, 1.14, -0.24] : [s * 0.27, 0.86, -0.05 - swing * 0.3]
      b.rod([s * 0.2, 1.4, 0], elbow, 0.046, top, 8)
      b.rod(elbow, hand, 0.037, top, 8)
      b.add(shape.ball(8, 6), at(hand[0], hand[1] - 0.03, hand[2], 0, 0, 0, 0.075, 0.12, 0.07), skin)
    }
    b.add(keep('torso', () => new T.LatheGeometry([[0, 0], [0.155, 0.01], [0.165, 0.12], [0.145, 0.28], [0.175, 0.46], [0.19, 0.55], [0.13, 0.63], [0.055, 0.66], [0, 0.66]].map((p) => new T.Vector2(...p)), 12)), at(0, 0.83, 0, 0, 0, 0, 1.12, 1, 0.68), top)
    if (skirt) b.add(limb(0.16, 0.24), at(0, 0.68, 0, 0, 0, 0, 1, 0.42, 0.75), leg)
    b.rod([0, 1.44, 0], [0, 1.55, -0.01], 0.05, skin, 8)
    b.add(shape.ball(12, 10), at(0, 1.63, -0.015, 0, 0, 0, 0.165, 0.235, 0.2), skin)
    b.add(shape.ball(12, 8), at(0, 1.665, 0.018, 0, 0, 0, 0.185, 0.21, 0.2), hair)
    if (rnd() < 0.35) b.box(0.29, 0.42, 0.14, 0, 1.2, 0.18, o(pick(TOP)))
    else if (rnd() < 0.3) b.box(0.36, 0.52, 0.22, 0.42, 0.3, 0.02, o(pick(TOP)))
  })
}

const side = (points) => {
  const s = new T.Shape()
  points.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)))
  return s
}
const body = () => keep('car-body', () => new T.ExtrudeGeometry(side([[-2.2, 0.32], [-2.24, 0.62], [-2.1, 0.86], [-1.05, 0.98], [1.5, 1.0], [2.12, 0.94], [2.2, 0.6], [2.16, 0.32]]), { depth: 1.64, bevelEnabled: true, bevelSize: 0.07, bevelThickness: 0.08, bevelSegments: 2 }).translate(0, 0, -0.82))
const cabin = () => keep('car-cabin', () => new T.ExtrudeGeometry(side([[-1.12, 0.95], [-0.42, 1.42], [0.85, 1.45], [1.62, 0.98]]), { depth: 1.34, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.1, bevelSegments: 2 }).translate(0, 0, -0.67))
/** A parked or waiting car with its nose toward -x. */
export function car(b, rnd, matrix) {
  const paint = ['#d8dad9', '#1c1f22', '#8b1c1c', '#23436b', '#7e878d', '#b7b09e', '#2e4a3c'][Math.floor(rnd() * 7)]
  b.within(matrix, () => {
    const c = { layer: L.steel, color: hex(paint).map((v) => v * 0.9), tile: 0.3 }
    b.add(body(), at(), { ...c, layer: L.plain })
    b.add(cabin(), at(), { layer: L.glass, color: [0.35, 0.38, 0.42], tile: 0.4 })
    b.box(1.15, 0.05, 1.42, 0.2, 1.485, 0, { ...c, layer: L.plain })
    for (const x of [-1.35, 1.32]) for (const z of [-0.8, 0.8]) {
      b.tube(0.32, 0.2, x, 0.32, z, { layer: L.plain, color: [0.02, 0.02, 0.02] }, 0, Math.PI / 2, 0, 14)
      b.tube(0.2, 0.22, x, 0.32, z, { layer: L.steel, color: [0.6, 0.6, 0.6] }, 0, Math.PI / 2, 0, 12)
    }
    for (const z of [-0.62, 0.62]) {
      b.box(0.06, 0.13, 0.32, -2.27, 0.68, z, { layer: L.lamp, color: [0.9, 0.9, 0.9] })
      b.box(0.06, 0.13, 0.3, 2.26, 0.74, z, { layer: L.plain, color: [0.5, 0.02, 0.02] })
    }
  })
}

const UNIT = { houses: [8, 6], terrace: [6, 6], flats: [13, 12], office: [16, 14], shops: [11, 7], shed: [12, 7], tower: [26, 26], brick: [4, 4] }
/** Adds walls, and a roof, for one building with its footprint centered. */
export function building(b, rnd, matrix, kind, w, h, d, tint, roof = 'flat') {
  const [uw, uh] = UNIT[kind]
  w = Math.max(1, Math.round((w / uw) * 2) / 2) * uw
  d = Math.max(1, Math.round((d / uw) * 2) / 2) * uw
  h = Math.max(1, Math.round((h / uh) * 2) / 2) * uh
  const layer = L[kind]
  b.within(matrix, () => {
    for (let i = 0; i < 4; i++) {
      const long = i % 2 ? d : w, deep = i % 2 ? w : d
      b.add(shape.plane(), at(0, h / 2, 0, (i * Math.PI) / 2).multiply(at(0, 0, deep / 2, 0, 0, 0, long, h, 1)), { layer, color: tint, uv: [long / uw, h / uh] })
    }
    b.box(w + 0.1, 3, d + 0.1, 0, -1.45, 0, { layer: L.concrete, color: [0.7, 0.68, 0.64] })
    if (roof === 'gable') {
      const rise = Math.min(w, d) * 0.36, along = w > d
      b.add(shape.gable(), at(0, h, 0, along ? Math.PI / 2 : 0, 0, 0, (along ? d : w) - 0.02, rise - 0.02, (along ? w : d) - 0.02), { layer: L.plain, color: tint.map((v) => v * 0.85) })
      const run = (along ? d : w) / 2 + 0.45, slope = Math.atan2(rise, (along ? d : w) / 2), len = run / Math.cos(slope)
      b.within(at(0, h, 0, along ? Math.PI / 2 : 0), () => {
        for (const s of [-1, 1]) b.box(len, 0.16, (along ? w : d) + 0.7, s * (run / 2), rise - (run / 2) * Math.tan(slope) + 0.06, 0, { layer: L.tiles, color: [0.75, 0.62, 0.55], tile: 0.33 }, 0, 0, -s * slope)
      })
      if (rnd() < 0.6) b.box(0.8, 1.8, 0.6, w * 0.22, h + rise * 0.85, 0, { layer: L.brick, color: [0.8, 0.75, 0.7], tile: 0.4 })
    } else {
      b.box(w + 0.5, 0.7, d + 0.5, 0, h + 0.2, 0, { layer: L.concrete, color: tint.map((v) => v * 0.8) })
      for (let i = 0; i < 3; i++) b.box(1.5 + rnd() * 3, 1 + rnd() * 1.6, 1.5 + rnd() * 2, (rnd() - 0.5) * w * 0.6, h + 1.2, (rnd() - 0.5) * d * 0.6, { layer: L.corrugated, color: [1.4, 1.4, 1.4] })
    }
  })
  return Math.hypot(w, d) / 2
}
