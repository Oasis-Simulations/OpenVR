import { COUNTER, fridgeItems, wells, mounts, pans } from './layout.js'
import { ruined } from './cooking.js'
import { positionOf } from './targets.js'
import { footprint, supportedRest, surfacePoint } from './worktop.js'

// The same plan drives the landing outline and the eventual release.
// A set-down never substitutes for an egg tap, knife stroke, dip or pour.
export function counterPlan(g, volumes, hand, point, heading) {
  if (!g.canRest(hand) || !Number.isFinite(point?.y) || point.y > COUNTER + 0.36 || point.y < COUNTER - 0.09)
    return
  const p = surfacePoint(point, 0.105)
  if (!p) return
  const id = g.hands[hand],
    item = g.items[id]
  const fit = supportedRest(id, p, heading ?? item.yaw, true, volumes.blocked, item.cuts)
  if (!fit) return
  return { id, hand, target: 'surface', ...fit }
}

function acceptsDrop(g, id, target) {
  if (!id || !target || g.washing || g.paused || target === id) return false
  if (pans.includes(id)) return target.toLowerCase() === 'front' + id || target.toLowerCase() === 'rear' + id
  if (ruined(g.cook)) return false
  if (id === 'plate') return target === 'counter'
  if (id === 'sheet') return target === 'oven' && g.open.oven
  if (g.load[id])
    return g.load[id] === 'raw' ? target === 'pan' || target === 'rest' : id !== 'ladle' && target === 'plate'
  if (id === 'towel') return target === 'rest' || target === 'sheet'
  if (id === 'eggs' || !(wells.includes(id) || fridgeItems.includes(id))) return false
  return ['board', 'prepMat', 'plate', 'sheet', 'rest', 'pan', 'pot'].includes(target)
}

// Ask the recipe itself about readiness, hygiene and the exact free slot.
// Only try physical transfers, on an isolated copy of the mutable kitchen
// state. No real items, scores, sound or controller events change on hover.
function tryTransfer(g, target, hand) {
  const { hands, items, cook, load, open } = g
  const trial = Object.assign(Object.create(g), structuredClone({ hands, items, cook, load, open }), {
    faults: {},
    events: [],
  })
  if (!trial.use(target, hand, { dropping: true })) return
  const id = hands[hand]
  if (trial.hands[hand] === id && trial.load[id] === load[id]) return
  return trial
}

export function transferPlan(g, hand, target) {
  const id = g.hands[hand]
  if (g.loc(target) === 'board') target = 'board'
  if (g.loc(target) === 'prepMat') target = 'prepMat'
  if (!acceptsDrop(g, id, target)) return
  const trial = tryTransfer(g, target, hand)
  if (!trial) return
  const plan = { id, hand, target, yaw: g.items[id].yaw }
  if (target === 'rest') {
    const { x, y, z, w, d } = mounts.rest
    return { ...plan, center: { x, y: y + 0.032, z }, yaw: 0, shape: { w, d } }
  }
  if (['sheet', 'plate', 'pan', 'pot'].includes(target)) {
    // Follow a receiving vessel even when it is in the other hand.
    const { w, d } = mounts[target]
    const lift = { sheet: 0.036, plate: 0.049, pan: 0.065, pot: 0.149 }[target]
    return { ...plan, vessel: target, lift, shape: { w, d, round: target !== 'sheet' } }
  }
  const center = positionOf(trial, id)
  const shape = footprint(id, g.items[id].cuts)
  if (pans.includes(id)) shape.round = true
  if (shape.shift) {
    center.x += shape.shift * Math.cos(plan.yaw)
    center.z -= shape.shift * Math.sin(plan.yaw)
  }
  return { ...plan, center, shape }
}

export function rayPlan(g, volumes, hand, hit, reach) {
  if (!hit || hit.distance > reach) return
  return hit.id === 'surface' ? counterPlan(g, volumes, hand, hit.point) : transferPlan(g, hand, hit.id)
}
