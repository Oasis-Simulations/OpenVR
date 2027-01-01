import { clamp } from './layout.js'
import { turnDelta } from './motion.js'

const STEP = Math.PI / 4
const RADIUS = 0.069
const quantize = (x, units) => Math.round(x * units) / units

// The lesson teaches an overlapping ring. Aim the first slice anywhere
// around the rim, then work either way. Aiming at the middle asks for the
// next regular position. Near that position a small adjustment in radius
// and angle stays with this particular slice, even after turning the plate.
export function sliceAim(plate, point) {
  const i = plate.sequence.length
  const r = point && Math.hypot(point.x, point.z)
  const aimed = Number.isFinite(r) && r > 0.014
  const a = aimed ? Math.atan2(point.x, point.z) : 0
  const start = i ? plate.angle || 0 : a
  const dir = i === 1 && aimed ? (turnDelta(start, a) < 0 ? -1 : 1) : plate.dir || 1
  const delta = turnDelta(start + dir * i * STEP, a)
  // Aiming well away from the next overlap should not fold a round back
  // onto its neighbour. The range keeps its outer edge on the flat ceramic.
  const near = aimed && Math.abs(delta) < STEP
  const radius = near ? quantize(clamp(r, 0.056, 0.081), 1000) : RADIUS
  const shift = i && near ? quantize(clamp(delta * dir, -0.115, 0.115), 1000) : 0
  const bearing = start + dir * (i * STEP + shift)
  return { start, dir, radius, shift, x: Math.sin(bearing) * radius, z: Math.cos(bearing) * radius }
}

export function arrangeSlice(plate, item, point) {
  const { start, dir, radius, shift } = sliceAim(plate, point)
  plate.angle = start
  plate.dir = dir
  const spin = quantize(turnDelta(item.restYaw ?? item.yaw, item.yaw), 100)
  // A transfer preview makes a shallow copy. Never mutate a shared layout.
  plate.layout = [...(plate.layout || []), { radius, shift, spin }]
  plate.layoutKey = (plate.layoutKey || '') + '/' + [radius, shift, spin].join(',')
}

export function sliceGuide(g, plan, point) {
  if (plan?.target !== 'plate' || g.id !== 'caprese' || !['tomato', 'mozzarella'].includes(plan.id))
    return plan
  const plate = g.cook.plate
  const { x, z } = sliceAim(plate, point)
  const i = plate[plan.id]
  const w = i === 0 || i === 3 ? 0.082 : 0.094
  return { ...plan, offset: { x, z }, lift: 0.05, shape: { w, d: w, round: true } }
}
