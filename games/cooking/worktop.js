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
export function surfacePoint(p) {
  const area = counters.find((rect) => inside(p, rect))
  if (!area || inside(p, sink)) return
  return { x: p.x, y: COUNTER, z: p.z, station: area[4] || nearestStation(p) }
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

// Preserve the wrist angle when possible. By an edge, try laying the
// tool parallel to it before returning it to its original holder.
export function supportedRest(id, p, angle, adjust = true) {
  const flat = flatSize[id]
  const round = id === 'plate' || id === 'mix'
  if (!flat && !round && id !== 'sheet') return { point: { ...p }, yaw: angle }
  const counter = counters.find((rect) => inside(p, rect))
  if (!counter || inside(p, sink)) return
  const [width, tip, handle] = flat || [mounts[id].w / 2, mounts[id].d / 2, mounts[id].d / 2]
  const reach = (tip + handle) / 2,
    offset = (handle - tip) / 2
  let best,
    cost = adjust ? 0.12 : 1e-7
  for (const yaw of adjust && flat ? [angle, Math.PI / 2, 0] : [angle]) {
    const s = Math.sin(yaw),
      c = Math.cos(yaw)
    const hx = round ? width : Math.abs(c) * width + Math.abs(s) * reach
    const hz = round ? reach : Math.abs(s) * width + Math.abs(c) * reach
    for (const [l, r, b, f] of counter === island ? clearIsland : [counter]) {
      if (2 * hx > r - l || 2 * hz > f - b) continue
      const x = clamp(p.x, l + hx - s * offset, r - hx - s * offset)
      const z = clamp(p.z, b + hz - c * offset, f - hz - c * offset)
      const distance = Math.hypot(x - p.x, z - p.z) + (yaw === angle ? 0 : 0.025)
      if (distance >= cost) continue
      cost = distance
      best = { point: { ...p, x, z }, yaw }
    }
  }
  return best
}
