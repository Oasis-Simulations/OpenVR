import { BOARD, COUNTER, clamp, mounts, nearestStation, seasonings } from './layout.js'
import { RIM_RADIUS } from './eggs.js'

// Metres in the model's resting frame. The much more generous picking
// volumes stay easy to grab even for a single clove or a thin handle.
export const widths = {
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
export const depths = {
  asparagus: 0.109,
  chives: 0.092,
  rosemary: 0.084,
  eggs: 0.105,
  steak: 0.163,
  garlic: 0.087,
}

// Half width, tip and handle lengths from the grip, and the height of
// the grip when rolled flat. The ladle rests on the underside of its cup.
export const flatSize = {
  knife: [0.03, 0.218, 0.165, 0.012],
  tongs: [0.035, 0.176, 0.143, 0.021],
  probe: [0.023, 0.174, 0.084, 0.011],
  spoon: [0.036, 0.186, 0.134, 0.011],
  spatula: [0.036, 0.188, 0.147, 0.014],
  ladle: [0.049, 0.212, 0.147, 0.021],
  whisk: [0.032, 0.186, 0.147, 0.031],
  mitt: [0.089, 0.168, 0.104, 0.032],
}
const disc = (r) => ({ w: 2 * r, d: 2 * r, round: true })
const box = (w, d, shift = 0, offset = 0) => ({ w, d, shift, offset })
const whole = {
  tomato: disc(0.053),
  onion: disc(0.051),
  mozzarella: disc(0.051),
  lemon: box(0.134, 0.08),
  garlic: box(0.044, 0.021),
  butter: box(0.044, 0.028),
  basil: box(0.144, 0.152, -0.011, 0.006),
  rosemary: box(0.152, 0.059, 0, 0.009),
  chives: box(0.206, 0.054),
  asparagus: box(0.256, 0.093, -0.003),
  salmon: box(0.182, 0.104, 0.001),
  steak: box(0.236, 0.134),
  eggs: box(0.152, 0.052),
  towel: box(0.157, 0.147, 0.009, 0.004),
  stock: box(0.11, 0.084),
  salt: disc(0.037),
  stoveSalt: disc(0.037),
  oil: disc(0.041),
  stoveOil: disc(0.041),
  searOil: disc(0.041),
  pepper: disc(0.043),
  plate: disc(0.157),
  mix: disc(RIM_RADIUS),
  sheet: box(0.514, 0.369),
  pan: disc(0.171),
  pot: disc(0.148),
}
for (const [id, [radius, tip, handle]] of Object.entries(flatSize))
  whole[id] = box(2 * radius, tip + handle, id === 'mitt' ? 0.019 : 0, (handle - tip) / 2)

// A remaining stack, a partly cut vegetable and a finished pile have
// different extents. Use the same local origin as itemModel in dishes.js.
export function footprint(id, cuts = 0, g) {
  if (id === 'tomato' && g?.id === 'soup') {
    if (cuts >= 5) return box(0.192, 0.094, -0.003)
    if (cuts >= 2) return box(0.188, 0.09, -0.003)
    return cuts ? box(0.199, 0.094, -0.008) : box(0.182, 0.09)
  }
  if (id === 'butter' && g?.id === 'steak') return box(0.055, 0.034)
  if (id === 'garlic' && g?.id === 'steak') return cuts ? box(0.057, 0.052) : box(0.048, 0.045)
  if (cuts) {
    if (id === 'tomato' || id === 'mozzarella') {
      if (g?.id === 'caprese' && cuts >= 3) {
        // Plating lifts the leftmost slice. The others stay where they
        // were, so both the width and the centre of the row change.
        const first = Math.min(3, g.cook.plate[id])
        const left = (first - 1.5) * 0.041 - (first === 1 || first === 2 ? 0.048 : 0.042)
        return box(0.1035 - left, first === 3 ? 0.085 : 0.096, (0.1035 + left) / 2)
      }
      return cuts >= 3 ? box(0.207, 0.096) : box(0.155, 0.096, -0.0255)
    }
    if (id === 'lemon') return cuts >= 3 ? box(0.164, 0.082, -0.039) : box(0.187, 0.082, -0.0265)
    if (id === 'asparagus') return box(0.202, 0.09, 0.023)
    if (id === 'onion') {
      if (cuts >= 4) return box(0.132, 0.141, 0.007)
      if (cuts === 1) return box(0.168, 0.121, -0.01, -0.01)
      const right = 0.083 - 0.009 * cuts
      return box(0.094 + right, 0.141, (right - 0.094) / 2)
    }
    if (id === 'chives') {
      if (cuts >= 5) return box(0.126, 0.129, -0.003, -0.003)
      const right = 0.135 - 0.0145 * cuts
      return box(0.102 + right, cuts === 1 ? 0.091 : cuts < 4 ? 0.113 : 0.124, (right - 0.102) / 2)
    }
    if (id === 'garlic') {
      if (cuts >= 3) return box(0.076, 0.082, 0.004)
      return cuts === 1 ? box(0.072, 0.044, -0.013, -0.009) : box(0.076, 0.07, -0.015)
    }
  }
  return whole[id]
}

export function footprintCenter(point, yaw, { shift = 0, offset = 0 }) {
  const c = Math.cos(yaw),
    s = Math.sin(yaw)
  return { x: point.x + c * shift + s * offset, y: point.y, z: point.z - s * shift + c * offset }
}

// A disc has zero rectangular extent. Keep world extents for a cheap
// rejection before testing the local axes of two rotated objects.
function body(x, z, { w, d, round }, yaw = 0) {
  const c = round ? 1 : Math.cos(yaw),
    s = round ? 0 : Math.sin(yaw)
  const r = round ? w / 2 : 0,
    u = round ? 0 : w / 2,
    v = round ? 0 : d / 2
  const hx = Math.abs(c) * u + Math.abs(s) * v + r
  const hz = Math.abs(s) * u + Math.abs(c) * v + r
  return { x, z, c, s, u, v, r, hx, hz }
}
const circle = (x, z, r) => body(x, z, disc(r))
const rect = (x, z, w, d, yaw) => body(x, z, box(w, d), yaw)

// The permanent fixtures remain even when the last grabbable item has
// been lifted from a well, utensil crock, towel or stack of plates.
const sink = rect(-1.12, 0.142, 0.64, 0.476)
const island = [
  sink,
  // Keep the two dirty-utensil return slots free of clean dishes and food.
  rect(-1.595, 0.181, 0.19, 0.389),
  rect(-1.08, -0.121, 0.12, 0.07),
  circle(-0.746, 0.065, 0.045),
  rect(mounts.board.x, mounts.board.z, 0.651, 0.426, -0.017),
  rect(mounts.prepMat.x, mounts.prepMat.z, 0.436, 0.384),
  rect(-0.0815, -0.147, 1.145, 0.257),
  rect(-0.548, 0.269, 0.223, 0.356, -0.11),
  circle(-0.867, -0.371, 0.102),
  circle(-1.415, -0.348, 0.082),
  circle(1.368, -0.344, 0.137),
  ...[0.33, 0.462, 0.594].map((x) => circle(x, -0.421, 0.047)),
  circle(0.761, -0.398, 0.088),
  circle(0.932, -0.233, 0.068),
  rect(mounts.timer.x, mounts.timer.z, 0.132, 0.086, -0.204),
]
const range = [
  rect(mounts.rest.x, mounts.rest.z, 0.401, 0.292),
  circle(-0.831, -2.809, 0.068),
  circle(-0.848, -3.138, 0.061),
  circle(0.871, -2.511, 0.068),
  circle(0.989, -3.102, 0.116),
]
const oven = [
  ...[0, 1, 2].map((i) => rect(2.58 + i * 0.189, -3.178 + i * 0.061, 0.284, 0.058)),
  circle(3.101, -2.948, 0.088),
]
const west = [
  ...[2.36, 1.5, 0.4, -0.064, -1.08, -1.907, -2.25].map((z, i) =>
    circle(-3.79, z, 0.094 * [1.4, 1, 0.8, 0.95, 1.29, 0.82, 1][i]),
  ),
  circle(-3.695, -0.6, 0.151),
  circle(-3.695, 1.045, 0.151),
]
const south = [
  ...[0, 1, 2].map((i) => rect(1.335 - i * 0.189, 3.243 - i * 0.061, 0.284, 0.058)),
  ...[2.31, 1.954, -2.386, -2.024, -1.67].map((x) => circle(x, 2.954, 0.145)),
  ...[2.934, 1.745, -1.08, -2.938].map((x) => circle(x, 3.108, 0.11)),
  ...[0, 1, 2, 3, 4, 5].map((i) => circle(0.326 - i * 0.144, 3.21, 0.041)),
  rect(-0.392, 2.959, 0.354, 0.27, 0.11),
]
// Flat tools can slide under the wooden window sills. Upright bottles
// and bowls need clearance above the stone as well as on it.
const westSill = rect(-4.04, 0, 0.166, 5.4)
const rangeSill = rect(-1.427, -3.14, 1.465, 0.081)
function restingHeight(id, cuts, g) {
  if (id === 'sheet') return g?.loc('salmon') === 'sheet' ? 0.076 : 0.032
  if (id === 'plate') return g?.id === 'soup' || g?.cook.plate.main ? 0.092 : 0.036
  if (id === 'ladle') return 0.061
  if (flatSize[id]) return 2 * flatSize[id][3]
  if (['asparagus', 'chives', 'rosemary', 'butter', 'garlic'].includes(id)) return 0.034
  if (g && cuts && g.chopped(id)) return 0.037
  return mounts[id].h
}

// Worktop rectangles in world coordinates, [left, right, back, front].
// Include the narrow strip of marble in front of the cutting board.
const counters = [
  [-1.68, 1.68, -0.51, 0.52, island, 'prep'],
  [-1.94, -0.81, -3.18, -2.37, range, 'stove'],
  [0.91, 1.1, -3.18, -2.37, range, 'stove'],
  [2.31, 3.118, -3.18, -2.37, oven, 'oven'],
  [-4.09, -3.49, -2.659, 2.659, west],
  [-3.53, 3.53, 2.76, 3.37, south],
]
const inSink = (p) => Math.abs(p.x - sink.x) < sink.hx && Math.abs(p.z - sink.z) < sink.hz
export function surfacePoint(p, margin = 0) {
  if (!Number.isFinite(p?.x) || !Number.isFinite(p.z) || inSink(p)) return
  let best
  for (const [l, r, b, f, , station] of counters) {
    const x = clamp(p.x, l, r),
      z = clamp(p.z, b, f)
    const d = Math.hypot(x - p.x, z - p.z)
    if (!d) return { x, y: COUNTER, z, station: station || nearestStation(p) }
    if (d < margin) {
      best = { x, y: COUNTER, z, station: station || nearestStation(p) }
      margin = d
    }
  }
  return best
}

const onCounter = new Set(['plate', 'mix', 'sheet', 'towel', ...seasonings])
const revisions = new WeakMap()
function obstacle(id, p, yaw, shape) {
  const { x, z } = footprintCenter(p, yaw, shape)
  return { ...body(x, z, shape, yaw), id }
}

// Rebuild once with the picking volumes. A held object's previous
// support stays available for a cancelled grab by the other hand.
export function worktopObstacles(objects = [], g) {
  const blocked = []
  if (g) {
    for (const item of Object.values(g.items)) {
      const { id, cuts } = item
      const held = g.held(id) || (id === 'mitt' && g.items[item.place]?.withMitt)
      const place = held ? item.from : item.place
      const loose = place === 'loose'
      // A hot tray always needs a clear heatproof spot by the oven,
      // even if the player carried the cold tray over to the island.
      if (id === 'sheet' && (loose || held || item.yaw !== 0))
        blocked.push(obstacle(id, mounts.sheet, 0, footprint(id)))
      if (!loose && !(onCounter.has(id) && place === 'home') && !(id === 'sheet' && place === 'oven'))
        continue
      const yaw = held ? (item.restYaw ?? item.yaw) : item.yaw
      blocked.push(obstacle(id, loose ? item.loose : mounts[id], yaw, footprint(id, cuts, g)))
    }
    revisions.set(blocked, g.revision)
  }
  for (const o of objects) {
    if (o.y - o.h / 2 > COUNTER + 0.075 || o.y + o.h / 2 < COUNTER - 0.01) continue
    if (mounts[o.id]) {
      // Fixed fixtures and their controls are represented above. The
      // backup salt bowl and tomatoes don't move with the main portion.
      if (g || !whole[o.id] || (!o.turn && !onCounter.has(o.id))) continue
      if (['board', 'prepMat', 'oven'].includes(o.turn?.place)) continue
      if (o.id === 'salt' && o.w > 0.15) continue
      const shape = footprint(o.id, o.turn?.cuts)
      blocked.push(obstacle(o.id, o.turn?.loose || o, o.turn?.yaw || 0, shape))
    } else blocked.push(body(o.x, o.z, o, o.turn?.yaw))
  }
  return blocked
}

const epsilon = 1e-8
// Support distance along an arbitrary unit normal in the XZ plane.
function reach(a, x, z) {
  return a.u * Math.abs(x * a.c - z * a.s) + a.v * Math.abs(x * a.s + z * a.c) + a.r
}
function overlaps(a, b) {
  const gap = b.gap ?? 0.012
  const x = a.x - b.x,
    z = a.z - b.z
  if (Math.abs(x) >= a.hx + b.hx + gap - epsilon || Math.abs(z) >= a.hz + b.hz + gap - epsilon) return false
  if (a.r || b.r) {
    // Distance from a circle to the nearest point of a rotated box.
    // For two circles the box collapses to its centre.
    const rect = a.r ? b : a
    const u = Math.max(0, Math.abs(x * rect.c - z * rect.s) - rect.u)
    const v = Math.max(0, Math.abs(x * rect.s + z * rect.c) - rect.v)
    return u * u + v * v < (a.r + b.r + gap - epsilon) ** 2
  }
  // Separating axes of both rectangles. Parallel utensils can be laid
  // side by side even when their world-aligned bounding boxes overlap.
  return (
    Math.abs(x * a.c - z * a.s) < a.u + reach(b, a.c, -a.s) + gap - epsilon &&
    Math.abs(x * a.s + z * a.c) < a.v + reach(b, a.s, a.c) + gap - epsilon &&
    Math.abs(x * b.c - z * b.s) < b.u + reach(a, b.c, -b.s) + gap - epsilon &&
    Math.abs(x * b.s + z * b.c) < b.v + reach(a, b.s, b.c) + gap - epsilon
  )
}

// Generate adjacent clear positions only for the first actual contact.
// For a rounded corner the shortest exit is along its outward normal.
function separate(a, b, add) {
  const gap = b.gap ?? 0.012
  const x = a.x - b.x,
    z = a.z - b.z
  function push(nx, nz, range) {
    const d = range - x * nx - z * nz
    add(a.x + nx * d, a.z + nz * d, nx, nz)
  }
  function axis(nx, nz) {
    const range = reach(a, nx, nz) + reach(b, nx, nz) + gap
    push(nx, nz, range)
    push(-nx, -nz, range)
  }
  if (a.r || b.r) {
    const rect = a.r ? b : a
    const u = clamp(x * rect.c - z * rect.s, -rect.u, rect.u)
    const v = clamp(x * rect.s + z * rect.c, -rect.v, rect.v)
    const dx = x - u * rect.c - v * rect.s,
      dz = z + u * rect.s - v * rect.c
    const length = Math.hypot(dx, dz)
    if (length > epsilon) {
      const radius = a.r + b.r + gap
      const dist = radius / length - 1
      add(a.x + dx * dist, a.z + dz * dist)
      // If the normal points over an edge, slide *along* that edge
      // to the circle intersection rather than inching towards it.
      if (a.r && b.r) {
        const side = Math.sqrt(Math.max(0, radius * radius - dz * dz))
        const depth = Math.sqrt(Math.max(0, radius * radius - dx * dx))
        add(b.x + side, a.z)
        add(b.x - side, a.z)
        add(a.x, b.z + depth)
        add(a.x, b.z - depth)
      }
    }
    axis(rect.c, -rect.s)
    axis(rect.s, rect.c)
    return
  }
  axis(a.c, -a.s)
  axis(a.s, a.c)
  axis(b.c, -b.s)
  axis(b.s, b.c)
}

function fit(counter, origin, shape, yaw, obstacles, limit) {
  const { x, z } = footprintCenter(origin, yaw, shape)
  const a = body(x, z, shape, yaw)
  const l = counter[0] + a.hx,
    r = counter[1] - a.hx,
    b = counter[2] + a.hz,
    f = counter[3] - a.hz
  if (l > r || b > f) return
  // Explore in order of distance from the hand. Bound both the travel
  // and the work per frame, including completely occupied surfaces.
  const candidates = []
  function add(cx, cz, nx = 0, nz = 0) {
    // When a diagonal slide reaches the rim, try the intersection
    // between that rim and the obstacle face.
    if ((cx < l || cx > r) && Math.abs(nz) > epsilon) {
      cz += ((cx - clamp(cx, l, r)) * nx) / nz
      cx = clamp(cx, l, r)
    } else if ((cz < b || cz > f) && Math.abs(nx) > epsilon) {
      cx += ((cz - clamp(cz, b, f)) * nz) / nx
      cz = clamp(cz, b, f)
    }
    if (cx < l - epsilon || cx > r + epsilon || cz < b - epsilon || cz > f + epsilon) return
    cx = clamp(cx, l, r)
    cz = clamp(cz, b, f)
    const distance = Math.hypot(cx - x, cz - z)
    if (distance > limit) return
    for (const q of candidates) if (Math.abs(q.x - cx) < epsilon && Math.abs(q.z - cz) < epsilon) return
    candidates.push({ x: cx, z: cz, distance })
  }
  add(clamp(x, l, r), clamp(z, b, f))
  for (let i = 0; i < candidates.length && i < 24; i++) {
    let next = i
    for (let k = i + 1; k < candidates.length; k++)
      if (candidates[k].distance < candidates[next].distance) next = k
    const q = candidates[next]
    candidates[next] = candidates[i]
    candidates[i] = q
    a.x = q.x
    a.z = q.z
    const hit = obstacles.find((o) => overlaps(a, o))
    if (!hit) {
      return {
        distance: q.distance,
        // Revalidating an assisted release must return the same pivot,
        // even when floating-point roundoff puts it a hair over a rim.
        x: q.distance < epsilon ? origin.x : origin.x + (a.x - x),
        z: q.distance < epsilon ? origin.z : origin.z + (a.z - z),
        center: { x: a.x, y: COUNTER, z: a.z },
      }
    }
    if (limit <= epsilon) return
    separate(a, hit, add)
  }
}

export const boardSlots = [
  [-0.164, 0.16],
  [0.008, 0.319],
  [-0.201, 0.351],
]
const prepSlots = [
  [1.24, 0.053],
  [1.48, 0.053],
  [1.24, 0.267],
  [1.48, 0.267],
]
// The prep tray's raised lip is inside its picking volume. Keep the
// *entire* portion inside it, including the ends of turned spears.
const slotBounds = {
  prepMat: [1.155, 1.565, -0.019, 0.339],
  board: [-0.354, 0.264, 0.03, 0.422],
}
const boardKnife = obstacle('knife', mounts.knife, 0.209, whole.knife)
// Reserve the room that the next cuts need. Slices fan out beside the
// remaining piece, but the pivot under the knife must stay fixed.
function portion(g, item, place) {
  const shape = footprint(item.id, item.cuts, g)
  const cuts = place === 'board' ? g.cutsNeeded(item.id) : 0
  if (item.cuts >= cuts) return shape
  let l = Infinity,
    r = -Infinity,
    b = Infinity,
    f = -Infinity
  for (let i = item.cuts; i <= cuts; i++) {
    const { w, d, shift = 0, offset = 0 } = footprint(item.id, i, g)
    l = Math.min(l, shift - w / 2)
    r = Math.max(r, shift + w / 2)
    b = Math.min(b, offset - d / 2)
    f = Math.max(f, offset + d / 2)
  }
  return box(r - l, f - b, (l + r) / 2, (b + f) / 2)
}

export function slotPoint(g, id, place) {
  const { slot, anchor, yaw, cuts } = g.items[id]
  const y = place === 'board' ? BOARD + 0.002 : COUNTER + 0.018
  if (anchor?.place === place && anchor.slot === slot) return { x: anchor.x, y, z: anchor.z }
  const slots = place === 'board' ? boardSlots : prepSlots
  const [x, z] = slots[slot] || slots[0]
  const rest = fit(slotBounds[place], { x, z }, footprint(id, cuts, g), yaw, [], Infinity)
  return { x: rest.x, y, z: rest.z }
}

// Only move the incoming portion. Keeping the allocated pivot also
// prevents its neighbours from jumping back when a hand lifts a slice.
export function slotRest(g, item, place, angle = item.yaw, adjust = true) {
  if (!Number.isFinite(angle) || !slotBounds[place]) return
  const slots = place === 'board' ? boardSlots : prepSlots
  const occupied = []
  if (place === 'board' && g.loc('knife') !== 'loose') occupied.push(boardKnife)
  const taken = new Set()
  for (const other of Object.values(g.items)) {
    if (other.id === item.id) continue
    let yaw = other.yaw
    if (other.place !== place) {
      // A Caprese pickup lifts just one round. The rest of the row
      // still occupies this slot while the other hand places food.
      const leftBehind =
        g.id === 'caprese' &&
        other.from === place &&
        g.held(other.id) &&
        g.chopped(other.id) &&
        g.cook.plate[other.id] < 3
      if (!leftBehind) continue
      yaw = other.restYaw ?? yaw
    }
    taken.add(other.slot)
    const point = slotPoint(g, other.id, place)
    // A few millimetres separate prepared portions. Leave more space
    // beside hard rims, knife edges and objects on the open counter.
    const pile = obstacle(other.id, point, yaw, portion(g, other, place))
    pile.gap = 0.005
    occupied.push(pile)
  }
  const shape = portion(g, item, place)
  const order = slots.map((_, i) => i)
  if (item.slot > 0 && item.slot < slots.length) order.unshift(...order.splice(item.slot, 1))
  for (const slot of order) {
    if (taken.has(slot) || (!adjust && item.slot !== slot)) continue
    const [x, z] = slots[slot]
    const p = item.anchor?.place === place && item.anchor.slot === slot ? item.anchor : { x, z }
    const rest = alignedFit(slotBounds[place], p, shape, angle, occupied, adjust ? 0.23 : 0.065, adjust)
    if (rest) return { slot, place, yaw: rest.yaw, anchor: { x: rest.x, z: rest.z, place, slot } }
  }
}

// Try the original angle first. Near an edge, align the long axis while
// keeping the handle on the same side as the wrist.
function alignedFit(counter, p, shape, angle, obstacles, limit, adjust) {
  const angles = [angle]
  const half = Math.PI / 2
  if (adjust && !shape.round) {
    const along = Math.cos(angle) < 0 ? Math.sign(angle) * Math.PI : 0
    const across = Math.sin(angle) < 0 ? -half : half
    if (Math.abs(angle - along) > epsilon) angles.push(along)
    if (Math.abs(angle - across) > epsilon) angles.push(across)
  }
  let best,
    cost = Infinity
  for (const yaw of angles) {
    // Turning a long knife through an angle moves its tip much farther
    // than turning a clove. Prefer a small slide in the original pose.
    const penalty =
      yaw === angle ? 0 : 0.015 + Math.max(shape.w, shape.d) * 0.27 * Math.acos(Math.cos(yaw - angle))
    if (penalty >= cost) continue
    const result = fit(counter, p, shape, yaw, obstacles, Math.min(limit, cost - penalty))
    if (!result) continue
    best = { ...result, yaw }
    cost = result.distance + penalty
    if (cost <= 0.015) break
  }
  return best
}

export function supportedRest(id, p, angle, adjust = true, blocked = [], cuts = 0, g) {
  if (!Number.isFinite(p?.x) || !Number.isFinite(p.z) || !Number.isFinite(angle) || inSink(p)) return
  const counter = counters.find(([l, r, b, f]) => p.x >= l && p.x <= r && p.z >= b && p.z <= f)
  const shape = footprint(id, cuts, g)
  if (!counter || !shape) return
  const obstacles = [...counter[4]]
  if (counter[4] === west && restingHeight(id, cuts, g) > 0.038) obstacles.push(westSill)
  if (counter[4] === range && restingHeight(id, cuts, g) > 0.067) obstacles.push(rangeSill)
  // The other hand may have released something since the previous
  // contact pass. Rebuild only if that snapshot is stale or missing.
  if (g && (!blocked.length || (revisions.has(blocked) && revisions.get(blocked) !== g.revision)))
    blocked = worktopObstacles([], g)
  for (const o of blocked) {
    if (o.id === id) continue
    if (Array.isArray(o)) {
      const [l, r, b, f] = o
      obstacles.push(rect((l + r) / 2, (b + f) / 2, r - l, f - b))
    } else obstacles.push(o)
  }

  const limit = adjust ? (id === 'sheet' ? 0.225 : 0.185) : epsilon
  const fit = alignedFit(counter, p, shape, angle, obstacles, limit, adjust)
  if (!fit) return
  const { x, z, center, yaw } = fit
  const point = { x, y: COUNTER, z, station: counter[5] || nearestStation(center) }
  return { point, yaw, center, shape }
}
