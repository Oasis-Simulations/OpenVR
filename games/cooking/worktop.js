import { COUNTER, clamp, mounts, nearestStation } from './layout.js'

// Worktop rectangles in world coordinates, [left, right, back, front].
// Include the narrow strip of marble in front of the cutting board.
const island = [-1.68, 1.68, -0.51, 0.52, 'prep']
const sink = [-1.44, -0.8, -0.096, 0.38]
const counters = [
  island,
  [-1.94, -0.81, -3.22, -2.355, 'stove'],
  [0.91, 1.1, -3.22, -2.355, 'stove'],
  [2.31, 3.118, -3.22, -2.355, 'oven'],
  [-4.09, -3.49, -2.659, 2.659],
  [-3.53, 3.53, 2.76, 3.37],
]
const inside = ({ x, z }, [l, r, b, f]) => x > l && x < r && z > b && z < f
export function surfacePoint(p, margin = 0) {
  if (!p || !Number.isFinite(p.x + p.z) || inside(p, sink)) return
  let best
  for (const [l, r, b, f, station] of counters) {
    const x = clamp(p.x, l + 0.0001, r - 0.0001)
    const z = clamp(p.z, b + 0.0001, f - 0.0001)
    const d = Math.hypot(x - p.x, z - p.z)
    if (!d) return { x, y: COUNTER, z, station: station || nearestStation(p) }
    if (d < margin) {
      best = { x, y: COUNTER, z, station: station || nearestStation(p) }
      margin = d
    }
  }
  return best
}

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

// Half width, tip and handle lengths from the mesh origin, and height
// above the worktop when lying flat. A knife's origin is at its bolster.
export const flatSize = {
  knife: [0.03, 0.218, 0.164, 0.012],
  tongs: [0.038, 0.179, 0.144, 0.021],
  probe: [0.023, 0.175, 0.085, 0.011],
  spoon: [0.037, 0.187, 0.135, 0.011],
  spatula: [0.037, 0.189, 0.158, 0.014],
  ladle: [0.05, 0.229, 0.158, 0.041],
  whisk: [0.032, 0.19, 0.158, 0.03],
  mitt: [0.11, 0.169, 0.105, 0.032],
}
function clearance({ x, z, w, d }) {
  return [x - w / 2 - 0.008, x + w / 2 + 0.008, z - d / 2 - 0.008, z + d / 2 + 0.008]
}
// Each resting footprint must fit wholly on one side of each obstacle.
// Keep overlapping strips so a long tool can straddle two clear areas.
function exclude([l, r, b, f], [x1, x2, z1, z2]) {
  if (x1 >= r || x2 <= l || z1 >= f || z2 <= b) return [[l, r, b, f]]
  return [
    [l, x1, b, f],
    [x2, r, b, f],
    [l, r, b, z1],
    [l, r, z2, f],
  ].filter(([l, r, b, f]) => r > l && f > b)
}
const clearIsland = [
  sink,
  clearance(mounts.board),
  clearance(mounts.prepMat),
  [-0.65, 0.48, -0.259, -0.036],
].reduce((areas, obstacle) => areas.flatMap((area) => exclude(area, obstacle)), [island])

// Dynamic obstacles are rebuilt with the picking volumes, not per eye or
// per frame. A high shelf, a drawer below the worktop and the burner knobs
// must not steal landing space.
export function worktopObstacles(objects) {
  const blocked = []
  for (const o of objects) {
    if (o.y - o.h / 2 > COUNTER + 0.075 || o.y + o.h / 2 < COUNTER - 0.01) continue
    if (['board', 'prepMat', 'sink', 'drawer', 'fridge', 'oven'].includes(o.id)) continue
    if (o.turn?.place === 'board' || o.turn?.place === 'prepMat') continue
    const angle = o.turn?.yaw || 0
    const c = Math.abs(Math.cos(angle)),
      s = Math.abs(Math.sin(angle))
    blocked.push(clearance({ x: o.x, z: o.z, w: c * o.w + s * o.d, d: c * o.d + s * o.w }))
  }
  return blocked
}

export function footprint(id, sliced = false) {
  if (flatSize[id]) {
    const [radius, tip, handle] = flatSize[id]
    return { w: 2 * radius, d: tip + handle, offset: (handle - tip) / 2 }
  }
  if (sliced && ['tomato', 'mozzarella', 'lemon'].includes(id)) return { w: 0.226, d: 0.126, shift: -0.017 }
  const round = id === 'plate' || id === 'mix'
  if (round) {
    const w = Math.max(mounts[id].w, mounts[id].d)
    return { round, w, d: w }
  }
  const w = widths[id] ?? mounts[id].w
  const d = depths[id] ?? (widths[id] ? Math.min(0.157, mounts[id].d) : mounts[id].d)
  return { w, d }
}

// Preserve the wrist angle when possible. By an edge, try laying the
// tool parallel to it before returning it to its original holder.
export function supportedRest(id, p, angle, adjust = true, blocked = [], sliced = false) {
  if (!p || !Number.isFinite(p.x + p.z + angle)) return
  const counter = counters.find((rect) => inside(p, rect))
  if (!counter || inside(p, sink)) return
  const shape = footprint(id, sliced)
  const { w, d, round, offset = 0, shift = 0 } = shape
  let best,
    cost = adjust ? 0.185 : 1e-7
  for (const yaw of adjust && flatSize[id] ? [angle, Math.PI / 2, 0] : [angle]) {
    const s = Math.sin(yaw),
      c = Math.cos(yaw)
    const hx = (round ? w : Math.abs(c) * w + Math.abs(s) * d) / 2
    const hz = (round ? d : Math.abs(s) * w + Math.abs(c) * d) / 2
    const dx = s * offset + c * shift,
      dz = c * offset - s * shift
    // Clamp to the nearest possible centre. Split only if that candidate
    // actually collides, pruning branches farther than the best fit.
    function seek(l, r, b, f) {
      if (l > r || b > f) return
      const x = clamp(p.x + dx, l, r),
        z = clamp(p.z + dz, b, f)
      const distance = Math.hypot(x - dx - p.x, z - dz - p.z) + (yaw === angle ? 0 : 0.025)
      if (distance >= cost) return
      for (const [x1, x2, z1, z2] of blocked) {
        if (x <= x1 - hx || x >= x2 + hx || z <= z1 - hz || z >= z2 + hz) continue
        seek(l, x1 - hx, b, f)
        seek(x2 + hx, r, b, f)
        seek(l, r, b, z1 - hz)
        seek(l, r, z2 + hz, f)
        return
      }
      cost = distance
      best = { point: { ...p, x: x - dx, z: z - dz }, yaw, center: { x, y: COUNTER, z }, shape }
    }
    for (const [l, r, b, f] of counter === island ? clearIsland : [counter]) {
      seek(l + hx, r - hx, b + hz, f - hz)
      if (!cost) return best
    }
  }
  return best
}
