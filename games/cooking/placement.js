import { COUNTER, fridgeItems, wells, mounts, pans } from './layout.js'
import { cutCount } from './recipes.js'
import { ruined } from './cooking.js'
import { positionOf } from './targets.js'
import { footprint, footprintCenter, supportedRest, surfacePoint } from './worktop.js'

// The same plan drives the landing outline and the eventual release.
// A set-down never substitutes for an egg tap, knife stroke, dip or pour.
export function counterPlan(g, volumes, hand, point, heading) {
  if (!g.canRest(hand) || !Number.isFinite(point?.y) || point.y > COUNTER + 0.36 || point.y < COUNTER - 0.09)
    return
  const p = surfacePoint(point, 0.105)
  if (!p) return
  const id = g.hands[hand],
    item = g.items[id]
  const fit = supportedRest(id, p, heading ?? item.yaw, true, volumes.blocked, item.cuts, g)
  if (!fit) return
  return { id, hand, target: 'surface', ...fit }
}

function acceptsDrop(g, id, target) {
  if (!id || !mounts[target] || g.washing || g.paused || target === id) return false
  if (pans.includes(id))
    return id === 'pan'
      ? target === 'frontPan' || target === 'rearPan'
      : target === 'frontPot' || target === 'rearPot'
  if (ruined(g.cook)) return false
  if (id === 'plate') return target === 'counter'
  if (id === 'sheet') return target === 'sheetStand' || (target === 'oven' && g.open.oven)
  if (g.load[id])
    return g.load[id] === 'raw' ? target === 'pan' || target === 'rest' : id !== 'ladle' && target === 'plate'
  if (id === 'towel') return target === 'rest' || target === 'sheet'
  if (id === 'eggs' || !(wells.includes(id) || fridgeItems.includes(id))) return false
  if (target === 'board') return !!cutCount[id]
  if (target === 'prepMat') return id !== 'salmon' && id !== 'steak'
  return ['plate', 'sheet', 'rest', 'pan', 'pot'].includes(target)
}

// Ask the recipe itself about readiness, hygiene and the exact free slot.
// Copy the fields a drop can change, including displaced portions, a
// returned mitt, the pot temperature and the Caprese sequence. Heat,
// hygiene and hand poses can change between frames without a revision.
function tryTransfer(g, target, hand) {
  const { hands, items, cook, load } = g
  const trial = Object.assign(Object.create(g), {
    hands: hands.slice(),
    items: { ...items },
    cook: {
      ...cook,
      degrees: { ...cook.degrees },
      plate: { ...cook.plate, sequence: cook.plate.sequence.slice() },
    },
    load: { ...load },
    open: { ...g.open },
    faults: {},
    events: [],
  })
  for (const key in items) trial.items[key] = { ...items[key] }
  if (!trial.use(target, hand, { dropping: true })) return
  const id = hands[hand]
  if (trial.hands[hand] === id && trial.load[id] === load[id]) return
  if ((target === 'board' || target === 'prepMat') && trial.loc(id) !== target) return
  return trial
}

export function transferPlan(g, hand, target) {
  const id = g.hands[hand]
  const place = g.loc(target)
  if (place === 'board' || place === 'prepMat' || place === 'rest') target = place
  if (!acceptsDrop(g, id, target) || !Number.isFinite(g.items[id].yaw)) return
  const trial = tryTransfer(g, target, hand)
  if (!trial) return
  const plan = { id, hand, target, yaw: trial.items[id].yaw }
  if (target === 'rest') {
    const { x, y, z, w, d } = mounts.rest
    return { ...plan, center: { x, y: y + 0.032, z }, yaw: 0, shape: { w, d } }
  }
  if (['sheet', 'plate', 'pan', 'pot'].includes(target)) {
    // Follow a receiving vessel even when it is in the other hand.
    const lift = { sheet: 0.036, plate: g.id === 'soup' ? 0.096 : 0.04, pan: 0.07, pot: 0.18 }[target]
    return { ...plan, vessel: target, lift, yaw: g.items[target].yaw, shape: footprint(target) }
  }
  const shape = footprint(id, trial.items[id].cuts, trial)
  const center = footprintCenter(positionOf(trial, id), plan.yaw, shape)
  return { ...plan, center, shape }
}

export function rayPlan(g, volumes, hand, hit, reach) {
  if (
    !hit ||
    hit.distance > reach ||
    hit.distance < 0 ||
    (hit.distance != null && !Number.isFinite(hit.distance))
  )
    return
  if (hit.point && !Number.isFinite(hit.point.x + hit.point.y + hit.point.z)) return
  return hit.id === 'surface' ? counterPlan(g, volumes, hand, hit.point) : transferPlan(g, hand, hit.id)
}
