import { Box3, Vector3 } from 'three'
import { mounts, wells, tools, fridgeItems, BOARD, COUNTER, nearestStation, timerButtons } from './layout.js'

const v = (x, y, z) => new Vector3(x, y, z)
const flatTools = tools.filter((id) => id !== 'towel')
const baseCentered = [
  'soap',
  'tap',
  'fridge',
  'oven',
  'dial',
  'ovenTimer',
  'left',
  'right',
  'chef',
  'counter',
  'sink',
  'board',
  'knife',
  'mitt',
  'whisk',
  'spoon',
  'spatula',
  'ladle',
  'tongs',
  'probe',
  'drawer',
  'panHandle',
  'potHandle',
  'frontPot',
  'rearPot',
  'frontPan',
  'rearPan',
]
const hiddenPlaces = ['pan', 'pot', 'mix', 'sheet', 'plate']
const widths = {
  tomato: 0.126,
  onion: 0.117,
  garlic: 0.115,
  basil: 0.16,
  lemon: 0.139,
  rosemary: 0.166,
  eggs: 0.172,
  asparagus: 0.251,
  chives: 0.194,
  butter: 0.095,
  mozzarella: 0.116,
  steak: 0.252,
  salmon: 0.184,
}
const depths = { asparagus: 0.109, chives: 0.092, rosemary: 0.084, eggs: 0.105, steak: 0.163, garlic: 0.087 }
const boardSlots = [
  [-0.164, 0.16],
  [0.008, 0.319],
  [-0.201, 0.351],
]
const prepSlots = [
  [1.273, 0.058],
  [1.447, 0.068],
  [1.259, 0.245],
  [1.467, 0.232],
]
// Offsets along the still-uncut portion, in metres from the board slot.
// Share this point between the knife, its visual guide and the accuracy test.
const cutPlanes = {
  tomato: [-0.022, 0.023, 0.044],
  mozzarella: [-0.022, 0.023, 0.044],
  lemon: [-0.031, 0.024, 0.045],
  asparagus: [-0.081],
  chives: [-0.069, -0.026, 0.005, 0.032, 0.056],
  onion: [-0.022, 0.012, 0.031, 0.042],
  garlic: [-0.012, 0, 0.012],
}
const twinTomatoes = [-0.056, -0.033, 0.017, 0.043, 0.067]
export function cutPoint(g, id, n = g.items[id].cuts) {
  const { x, y, z } = positionOf(g, id)
  const offsets = id === 'tomato' && g.id === 'soup' ? twinTomatoes : cutPlanes[id]
  const height = { onion: 0.105, garlic: 0.022, asparagus: 0.02, chives: 0.026, lemon: 0.08 }[id] || 0.092
  return { x: x + (offsets?.[n] ?? 0), y: y + height, z }
}
export function loosePose(id, point) {
  const low = flatTools.includes(id)
  return { x: point.x, y: point.y + (low ? 0.019 : 0), z: point.z, flat: low }
}
export function positionOf(g, id, override) {
  const m = mounts[id]
  if (!m) return
  const item = g.items[id],
    place = override ?? item?.place
  if (place === 'board') {
    const [x, z] = boardSlots[item.slot] || boardSlots[0]
    return { x, y: BOARD + 0.002, z }
  }
  if (place === 'prepMat') {
    const [x, z] = prepSlots[item.slot] || prepSlots[0]
    return { x, y: COUNTER + 0.018, z }
  }
  if (place === 'rest') return { x: mounts.rest.x, y: COUNTER + 0.023, z: mounts.rest.z }
  if (place === 'oven') return { x: 1.65, y: 0.988, z: -2.684 }
  if (place === 'rear') return { x: m.x, y: m.y, z: -3.015 }
  if (id === 'drawer' && g.open.drawer) return { x: m.x, y: m.y, z: m.z + 0.349 }
  if (id.endsWith('Handle') && g.loc(id.slice(0, 3)) === 'rear')
    return { x: m.x, y: m.y, z: m.z - (3.015 + mounts[id.slice(0, 3)].z) }
  if (place === 'pass') return { x: 3.414, y: 1.046, z: 0.428 }
  if (place === 'loose') return loosePose(id, item.loose)
  return { x: m.x, y: m.y, z: m.z }
}
function dims(g, id) {
  const m = mounts[id],
    loc = g.loc(id),
    item = g.items[id]
  let { w, h, d } = m
  let { x, y, z, flat } = positionOf(g, id)
  let centered = baseCentered.includes(id) || wells.includes(id) || timerButtons.includes(id)
  if (loc === 'board' || loc === 'prepMat' || loc === 'loose' || loc === 'rest') {
    w = widths[id] || w
    d = depths[id] || Math.min(d, 0.157)
    if (id === 'mix' || id === 'plate' || id === 'sheet') d = m.d
    if (widths[id]) h = 0.092
    if (item.cuts && ['tomato', 'mozzarella', 'lemon'].includes(id)) {
      w = 0.226
      d = 0.126
      x -= 0.017
      if (g.chopped(id)) h = 0.061
    }
    if (flat) {
      w = 0.116
      d = 0.345
      h = 0.064
    }
    centered = flat
  }
  if (id === 'fridge' && g.open.fridge) {
    x = -3.056
    y = 1.213
    z = -1.865
    w = 0.154
    h = 1.848
    d = 1.045
  }
  if (id === 'oven' && g.open.oven) {
    x = 1.65
    y = 0.669
    z = -1.976
    w = 0.906
    h = 0.124
    d = 0.815
    if (g.held('sheet') && g.cook.degrees.oven >= 170) {
      y = 1.063
      z = -2.481
      w = 0.77
      h = 0.276
      d = 0.367
    }
  }
  if (id === 'board') {
    y = BOARD - 0.023
    h = 0.052
  }
  if (id === 'knife' && loc === 'home') {
    z += 0.004
  }
  if (id === 'sheet' && loc === 'oven') h = 0.158
  if (id === 'plate' && g.id === 'soup') h = 0.111
  if (id === 'mix') h = 0.131
  if (id === 'pan' || id === 'pot') h += 0.011
  if (!centered) y += h * 0.48
  return { id, x, y, z, w, h, d, station: g.stationOf(id) }
}
export function surfacePoint(p) {
  const { x, z } = p
  if (x > -1.68 && x < 1.68 && z > -0.51 && z < 0.497) {
    if (x < -0.8 && x > -1.44 && z > -0.096 && z < 0.38) return
    return { x, y: COUNTER, z, station: 'prep' }
  }
  if (z < -2.355 && z > -3.22 && x > -1.94 && x < 3.118 && (x < -0.81 || x > 2.31 || (x > 0.91 && x < 1.1)))
    return { x, y: COUNTER, z, station: x > 2 ? 'oven' : 'stove' }
  if ((x < -3.49 && x > -4.09 && Math.abs(z) < 2.659) || (z >= 2.76 && z < 3.37 && Math.abs(x) < 3.53))
    return { x, y: COUNTER, z, station: nearestStation(p) }
}
// The same physical volumes drive direct hand contact, rays and desktop
// hit testing. A door occludes its contents until it has swung clear.
export function targets(g) {
  const volumes = new Map(),
    temp = v(),
    hit = v(),
    cursor = v()
  // Extra stock is available at the sink and in the island utensil crock.
  // Each one supplies the same portion or tool as its primary location.
  const stock = [
    ['tomato', -0.548, 1.001, 0.269, 0.151, 0.095, 0.17],
    ['salt', 0.761, 0.975, -0.398, 0.161, 0.084, 0.16],
    ['spoon', 0.89, 1.197, -0.231, 0.087, 0.254, 0.115],
    ['spatula', 1.077, 1.179, -0.235, 0.117, 0.261, 0.133],
  ]
  const contact = []
  function refresh() {
    volumes.clear()
    contact.length = 0
    for (const id of Object.keys(mounts)) {
      const loc = g.loc(id)
      if (g.held(id) || hiddenPlaces.includes(loc)) continue
      if (fridgeItems.includes(id) && loc === 'home' && !g.open.fridge) continue
      if (id === 'probe' && loc === 'home' && !g.open.drawer) continue
      if (id.endsWith('Handle') && g.held(id.slice(0, 3))) continue
      if ((id.startsWith('front') || id.startsWith('rear')) && !g.held(id.slice(-3).toLowerCase())) continue
      if (loc === 'oven' && !g.open.oven) continue
      if (id === 'steak' && g.load.tongs === 'raw') continue
      const o = dims(g, id)
      o.center = v(o.x, o.y, o.z)
      o.bounds = new Box3().setFromCenterAndSize(o.center, v(o.w, o.h, o.d))
      volumes.set(id, o)
      contact.push(o)
    }
    for (const [id, x, y, z, w, h, d] of stock) {
      if (g.loc(id) !== 'home') continue
      const center = v(x, y, z)
      contact.push({
        id,
        station: 'prep',
        x,
        y,
        z,
        w,
        h,
        d,
        center,
        bounds: new Box3().setFromCenterAndSize(center, v(w, h, d)),
      })
    }
  }
  function raycast(ray, hand = 0, max = 5.4) {
    let answer,
      best = max
    const held = g.hands[hand]
    const guide = g.guide()
    for (const o of contact) {
      if (!ray.intersectBox(o.bounds, temp)) continue
      const d = temp.distanceTo(ray.origin)
      const bias = timerButtons.includes(o.id) ? 0.042 : o.id === guide.target ? 0.026 : 0
      if (d - bias < best) {
        answer = { ...o, distance: d, point: temp.clone() }
        best = d - bias
      }
    }
    if (g.open.oven && ray.intersectBox(ovenMouth, hit)) {
      const d = hit.distanceTo(ray.origin)
      if (
        d < max &&
        (!answer || answer.id === 'oven' || answer.id === 'sheet') &&
        (held === 'sheet' || (!answer && g.loc('sheet') !== 'oven'))
      ) {
        answer = { ...volumes.get('oven'), point: hit.clone(), distance: d }
      }
    }
    if (held && ray.direction.y < -0.01) {
      const d = (COUNTER - ray.origin.y) / ray.direction.y
      if (d > 0.025 && d < best) {
        const point = surfacePoint(ray.at(d, cursor))
        if (point) return { ...point, point, id: 'surface', distance: d }
      }
    }
    return answer
  }
  const ovenMouth = new Box3(v(1.258, 0.69, -2.65), v(2.039, 1.4, -2.257))
  function near(pos, r = 0.072, exclude = null) {
    let answer,
      best = r
    for (const o of contact) {
      if (exclude === o.id) continue
      const d = o.bounds.distanceToPoint(pos)
      // Prefer the object on top of a work surface, even when both volumes
      // touch the palm and the larger surface is closer to the wrist.
      const movable = !!g.items[o.id]
      const score = d + o.center.distanceTo(pos) * 0.082 - (movable && d < 0.025 ? 0.016 : 0)
      if (score < best) {
        best = score
        answer = o
      }
    }
    return answer
  }
  function relative(id, point) {
    if (!point) return
    if (id === 'surface') return point
    const vol = volumes.get(id)
    if (vol) return { x: point.x - vol.x, z: point.z - vol.z }
  }
  refresh()
  return {
    refresh,
    raycast,
    near,
    relative,
    get: (id) => volumes.get(id),
    all: () => volumes.values(),
    ovenMouth,
  }
}
