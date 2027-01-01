// World units are metres. A positive yaw looks left, down the negative Z axis at zero.
export const COUNTER = 0.935,
  BOARD = 0.979,
  HOB = 0.978
export const stations = {
  prep: { name: 'Prep', x: 0, z: 1.1, yaw: 0, pitch: -0.388, eye: 1.53, xrZ: 0.78 },
  sink: { name: 'Sink', x: -1.12, z: 1.04, yaw: 0, pitch: -0.53, eye: 1.53, xrZ: 0.8 },
  fridge: { name: 'Fridge', x: -2.55, z: -1.26, yaw: 0, pitch: -0.28, eye: 1.5, xrZ: -1.94 },
  stove: { name: 'Stove', x: 0.04, z: -1.4, yaw: 0, pitch: -0.51, eye: 1.56, xrZ: -2.12 },
  oven: { name: 'Oven', x: 1.97, z: -1.23, yaw: 0, pitch: -0.396, eye: 1.5, xrZ: -1.92 },
  pass: { name: 'Serve', x: 2.17, z: 0.45, yaw: -Math.PI / 2, pitch: -0.2, eye: 1.55, xrX: 2.75 },
}
export const stationOrder = Object.keys(stations)
export const counterBounds = [-1.74, 1.74, -0.56, 0.55]
export const clamp = (n, a, b) => Math.min(b, Math.max(a, n))

// Room-scale tracking can put the starting point inside the island. Recover
// along the shortest way out before sweeping the requested step.
function clearIsland(pos, r) {
  const [l, h, b, f] = counterBounds
  const ox = pos.x - clamp(pos.x, l, h),
    oz = pos.z - clamp(pos.z, b, f)
  const distance = Math.hypot(ox, oz)
  if (distance >= r) return
  if (distance > 0) {
    pos.x += ox * (r / distance - 1)
    pos.z += oz * (r / distance - 1)
  } else {
    const nearest = Math.min(pos.x - l, h - pos.x, pos.z - b, f - pos.z)
    if (nearest === pos.x - l) pos.x = l - r
    else if (nearest === h - pos.x) pos.x = h + r
    else if (nearest === pos.z - b) pos.z = b - r
    else pos.z = f + r
  }
}

// Sweep the player's centre into the expanded box. In a corner square
// the first contact is on the quarter-circle, possibly mid-step.
function islandContact(x, z, ux, uz, r) {
  const [l, h, b, f] = counterBounds
  const entry = Math.max(
    0,
    ux ? ((ux > 0 ? l - r : h + r) - x) / ux : 0,
    uz ? ((uz > 0 ? b - r : f + r) - z) / uz : 0,
  )
  const px = x + entry * ux,
    pz = z + entry * uz
  const ox = px - clamp(px, l, h),
    oz = pz - clamp(pz, b, f)
  const approach = -(ox * ux + oz * uz)
  if (approach <= 0) return Infinity
  if (!ox || !oz) return entry
  const offset = ox * uz - oz * ux
  if (Math.abs(offset) >= r) return Infinity
  return entry + Math.max(0, approach - Math.sqrt(r * r - offset * offset))
}

// For a unit input u projected onto the changing tangent, q = normal · u
// obeys dq/distance = (1 - q²) / r. Thus atanh(q) advances by distance / r.
// Use the cross product to retain precision even for near head-on contact.
function arcProgress(nx, nz, ux, uz) {
  return Math.asinh((nx * ux + nz * uz) / Math.abs(nx * uz - nz * ux))
}

function slideIsland(pos, ux, uz, remaining, r) {
  const [l, h, b, f] = counterBounds
  // (cx, cz) is the point on the counter and (nx, nz) its outward normal.
  let cx = clamp(pos.x, l, h),
    cz = clamp(pos.z, b, f)
  let nx = (pos.x - cx) / r,
    nz = (pos.z - cz) / r
  // A glancing step can round a corner, follow one face and round its far end.
  while (remaining > 0) {
    const tangent = nx * uz - nz * ux
    if (Math.abs(tangent) < 1e-12) break
    if (!nx) {
      const slide = Math.min(remaining, ((ux > 0 ? h : l) - cx) / ux)
      cx += ux * slide
      remaining -= slide
    } else if (!nz) {
      const slide = Math.min(remaining, ((uz > 0 ? f : b) - cz) / uz)
      cz += uz * slide
      remaining -= slide
    }
    if (!remaining) break

    // At q = 0 we leave on the tangent and spend the rest in free space.
    const start = arcProgress(nx, nz, ux, uz)
    const end = Math.min(0, start + remaining / r)
    const dot = Math.tanh(end),
      cross = Math.sign(tangent) / Math.cosh(end)
    const ex = dot * ux + cross * uz,
      ez = dot * uz - cross * ux
    if (nx * ex >= 0 && nz * ez >= 0) {
      const free = Math.max(0, remaining + start * r)
      pos.x = cx + r * ex + free * ux
      pos.z = cz + r * ez + free * uz
      return
    }
    // The arc ended against a flat face before the input became tangent.
    nx = nx * ex < 0 ? 0 : Math.sign(nx)
    nz = nz * ez < 0 ? 0 : Math.sign(nz)
    remaining -= r * (arcProgress(nx, nz, ux, uz) - start)
  }
  pos.x = cx + r * nx
  pos.z = cz + r * nz
}

export function walk(pos, dx, dz, r = 0.195) {
  clearIsland(pos, r)
  const length = Math.hypot(dx, dz)
  if (length) {
    const ux = dx / length,
      uz = dz / length
    const hit = r > 0 ? islandContact(pos.x, pos.z, ux, uz, r) : Infinity
    if (hit < length) {
      pos.x += ux * hit
      pos.z += uz * hit
      slideIsland(pos, ux, uz, length - hit, r)
    } else {
      pos.x += dx
      pos.z += dz
    }
  }
  // The perimeter counters span the room. Clamp after the sweep so a long
  // diagonal step still approaches the island along the requested heading.
  pos.x = clamp(pos.x, Math.max(-3.42, -3.49 + r), Math.min(3.12, 3.16 - r))
  pos.z = clamp(pos.z, Math.max(-2.28, -2.33 + r), Math.min(2.72, 2.76 - r))
}
export function nearestStation({ x, z }) {
  return stationOrder.reduce((best, id) => {
    const d = (s) => Math.hypot(stations[s].x - x, stations[s].z - z)
    return d(id) < d(best) ? id : best
  })
}
// Move along the face of a counter for items at its far end. A caller
// holding something can also recover it from either of the side benches.
export function stationPose(id, goal, xr = false) {
  const s = stations[id]
  let x = xr ? (s.xrX ?? s.x) : s.x,
    z = xr ? (s.xrZ ?? s.z) : s.z,
    yaw = s.yaw
  const aim = (a, b) => (xr ? b : a + Math.sign(b - a) * Math.max(0, Math.abs(a - b) - 0.63))
  if (goal) {
    if (goal.id === 'drawer' || (goal.id === 'probe' && goal.station === 'prep' && goal.y < COUNTER)) {
      x = 0.277
      z = xr ? 1.22 : 1.492
    } else if (goal.z >= 2.76) {
      x = clamp(goal.x, -3.04, 2.81)
      z = xr ? 2.41 : 1.94
      yaw = Math.PI
    } else if (goal.x <= -3.49) {
      x = xr ? -3.16 : -2.56
      z = clamp(goal.z, -1.73, 2.19)
      yaw = Math.PI / 2
    } else if (id === 'prep' || id === 'sink') {
      x = clamp(aim(x, goal.x), -1.47, 1.52)
      // The far prep rail is reachable from the stove side of the island.
      // Don't ask someone standing at a virtual counter to lean through it.
      if (xr && goal.z < -0.05) {
        z = -0.73
        yaw = Math.PI
      }
    } else if (id === 'stove') x = clamp(aim(x, goal.x), -1.74, 1.05)
    else if (id === 'oven') {
      // Approach a loose tool to the right of the oven squarely, so the
      // temperature dial cannot sit between the eye and a low handle.
      x = goal.x > 2.3 && goal.y < 1.1 ? clamp(goal.x, 2.53, 2.84) : clamp(aim(x, goal.x), 1.56, 2.84)
    } else if (id === 'pass') z = clamp(aim(z, goal.z), 0.25, 1.17)
  }
  return { ...s, x, z, yaw }
}
// Mount centers are also used as the pivot for a grab, a teaching marker
// and the point for locating a specific object from the lesson.
const at = (station, x, y, z, w, h, d, label) => ({ station, x, y, z, w, h, d, label })
const P = (...a) => at('prep', ...a)
const S = (...a) => at('stove', ...a)
const O = (...a) => at('oven', ...a)
const F = (...a) => at('fridge', ...a)
// The display opens the full editor. The three smaller buttons below it
// change the same countdown without leaving the worktop.
export const timerButtons = ['timerMinus', 'timerPlay', 'timerPlus', 'ovenMinus', 'ovenPlay', 'ovenPlus']
export const mounts = {
  board: P(-0.045, BOARD, 0.226, 0.65, 0.055, 0.423, 'Cutting board'),
  sink: at('sink', -1.1, 0.936, 0.139, 0.52, 0.17, 0.408, 'Sink'),
  tap: at('sink', -1.1, 1.12, -0.066, 0.165, 0.35, 0.14, 'Faucet'),
  soap: at('sink', -0.747, 1.01, 0.055, 0.104, 0.18, 0.11, 'Hand soap'),
  mix: P(0.939, 0.935, 0.153, 0.237, 0.15, 0.245, 'Mixing bowl'),
  whisk: P(0.926, 1.042, -0.219, 0.107, 0.315, 0.1, 'Whisk'),
  knife: P(0.177, BOARD + 0.016, 0.246, 0.127, 0.07, 0.35, 'Chef’s knife'),
  tomato: P(-0.081, COUNTER + 0.032, -0.147, 0.195, 0.132, 0.216, 'Tomato'),
  basil: P(-0.307, COUNTER + 0.036, -0.147, 0.19, 0.138, 0.216, 'Basil'),
  onion: P(-0.536, COUNTER + 0.03, -0.147, 0.19, 0.132, 0.216, 'Onion'),
  garlic: P(0.148, COUNTER + 0.028, -0.147, 0.19, 0.125, 0.216, 'Garlic'),
  lemon: P(0.373, COUNTER + 0.032, -0.147, 0.19, 0.13, 0.216, 'Lemon'),
  oil: P(0.592, COUNTER, -0.176, 0.094, 0.283, 0.096, 'Olive oil'),
  salt: P(0.574, COUNTER, -0.004, 0.1, 0.128, 0.096, 'Sea salt'),
  pepper: P(0.72, COUNTER, -0.15, 0.101, 0.256, 0.1, 'Pepper mill'),
  timer: P(0.768, COUNTER, 0.349, 0.127, 0.134, 0.092, 'Kitchen timer'),
  timerMinus: P(0.724, 0.957, 0.383, 0.032, 0.034, 0.027, 'Kitchen timer'),
  timerPlay: P(0.759, 0.957, 0.391, 0.032, 0.034, 0.027, 'Kitchen timer'),
  timerPlus: P(0.795, 0.957, 0.399, 0.032, 0.034, 0.027, 'Kitchen timer'),
  plate: P(0.492, COUNTER, 0.252, 0.327, 0.069, 0.327, 'Serving plate'),
  prepMat: P(1.36, COUNTER, 0.16, 0.437, 0.076, 0.43, 'Prep tray'),
  drawer: P(0.2815, 0.743, 0.568, 0.524, 0.19, 0.104, 'Utensil drawer'),
  probe: P(0.29, 0.732, 0.715, 0.259, 0.067, 0.097, 'Thermometer'),
  fridge: F(-2.55, 1.14, -2.351, 1.009, 1.949, 0.107, 'Refrigerator'),
  mozzarella: F(-2.73, 1.347, -2.566, 0.265, 0.151, 0.315, 'Fresh mozzarella'),
  butter: F(-2.355, 1.347, -2.558, 0.253, 0.126, 0.304, 'Butter'),
  eggs: F(-2.731, 1.058, -2.568, 0.295, 0.155, 0.32, 'Eggs'),
  chives: F(-2.366, 1.058, -2.565, 0.24, 0.147, 0.295, 'Chives'),
  asparagus: F(-2.74, 0.791, -2.567, 0.291, 0.162, 0.29, 'Asparagus'),
  rosemary: F(-2.363, 0.791, -2.566, 0.24, 0.153, 0.286, 'Rosemary'),
  steak: F(-2.74, 0.528, -2.574, 0.3, 0.139, 0.278, 'Strip steak'),
  salmon: F(-2.363, 0.528, -2.574, 0.26, 0.14, 0.278, 'Salmon fillet'),
  pan: S(-0.211, HOB, -2.582, 0.371, 0.138, 0.36, 'Skillet'),
  pot: S(0.34, HOB, -2.59, 0.31, 0.19, 0.31, 'Stockpot'),
  panHandle: S(-0.491, 1.055, -2.426, 0.181, 0.086, 0.122, 'Skillet handle'),
  potHandle: S(0.528, 1.119, -2.59, 0.092, 0.072, 0.135, 'Stockpot handle'),
  frontPan: S(-0.211, 0.969, -2.582, 0.379, 0.097, 0.369, 'Front left burner'),
  rearPan: S(-0.211, 0.969, -3.015, 0.379, 0.097, 0.369, 'Rear left burner'),
  frontPot: S(0.34, 0.969, -2.59, 0.379, 0.097, 0.369, 'Front right burner'),
  rearPot: S(0.34, 0.969, -3.015, 0.379, 0.097, 0.369, 'Rear right burner'),
  left: S(-0.211, 0.834, -2.329, 0.161, 0.145, 0.115, 'Skillet burner'),
  right: S(0.34, 0.834, -2.329, 0.161, 0.145, 0.115, 'Pot burner'),
  stock: S(1.025, COUNTER, -2.485, 0.129, 0.24, 0.135, 'Vegetable stock'),
  searOil: S(-1.174, COUNTER, -2.771, 0.11, 0.273, 0.107, 'Sunflower oil'),
  stoveSalt: S(-1.015, COUNTER, -2.795, 0.104, 0.127, 0.108, 'Sea salt'),
  stoveOil: S(0.786, COUNTER, -2.855, 0.114, 0.298, 0.106, 'Olive oil'),
  spatula: S(-0.83, 1.094, -2.811, 0.119, 0.352, 0.123, 'Spatula'),
  tongs: S(-0.626, 1.094, -2.812, 0.134, 0.345, 0.119, 'Tongs'),
  spoon: S(0.629, 1.09, -2.863, 0.13, 0.34, 0.118, 'Wooden spoon'),
  ladle: S(0.86, 1.046, -2.52, 0.13, 0.38, 0.123, 'Ladle'),
  rest: S(-1.411, COUNTER, -2.565, 0.402, 0.068, 0.295, 'Seasoning tray'),
  towel: S(-1.662, COUNTER, -2.911, 0.177, 0.29, 0.155, 'Paper towel'),
  oven: O(1.645, 1.056, -2.394, 0.83, 0.724, 0.098, 'Oven door'),
  dial: O(2.175, 1.174, -2.341, 0.156, 0.149, 0.124, 'Oven temperature'),
  ovenTimer: O(2.175, 0.986, -2.341, 0.169, 0.152, 0.115, 'Oven timer'),
  ovenMinus: O(2.122, 0.874, -2.321, 0.046, 0.054, 0.04, 'Oven timer'),
  ovenPlay: O(2.173, 0.874, -2.321, 0.046, 0.054, 0.04, 'Oven timer'),
  ovenPlus: O(2.224, 0.874, -2.321, 0.046, 0.054, 0.04, 'Oven timer'),
  mitt: O(2.491, 1.32, -2.991, 0.163, 0.308, 0.12, 'Oven mitt'),
  sheetStand: O(2.716, COUNTER, -2.689, 0.522, 0.028, 0.376, 'Tray rest'),
  sheet: O(2.716, COUNTER, -2.689, 0.522, 0.073, 0.376, 'Baking tray'),
  counter: at('pass', 3.42, 1.045, 0.441, 0.445, 0.105, 0.622, 'Serving counter'),
  bell: at('pass', 3.35, 1.047, 0.949, 0.167, 0.167, 0.167, 'Service bell'),
  chef: at('pass', 4.098, 1.445, 0.439, 0.438, 0.867, 0.482, 'Chef Lucia'),
}
export const fridgeItems = [
  'mozzarella',
  'butter',
  'eggs',
  'chives',
  'asparagus',
  'rosemary',
  'steak',
  'salmon',
]
export const wells = ['onion', 'basil', 'tomato', 'garlic', 'lemon']
export const tools = ['knife', 'whisk', 'tongs', 'spatula', 'ladle', 'spoon', 'probe', 'mitt', 'towel']
export const seasonings = ['salt', 'stoveSalt', 'pepper', 'oil', 'stoveOil', 'searOil', 'stock']
export const pans = ['pan', 'pot']
export const movable = [...fridgeItems, ...wells, ...tools, ...seasonings, 'mix', 'plate', 'sheet', ...pans]
export const nameOf = (id) => mounts[id]?.label || id
export const homeOf = (id) => mounts[id]?.station || 'prep'
export const burnerOf = (id) => (id === 'pan' ? 'left' : 'right')
export const slotHeight = {
  board: BOARD,
  plate: COUNTER + 0.019,
  mix: COUNTER + 0.014,
  sheet: COUNTER + 0.023,
  rest: COUNTER + 0.023,
  prepMat: COUNTER + 0.019,
  pan: HOB + 0.019,
  pot: HOB + 0.017,
}
