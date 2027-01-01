import { Vector3 } from 'three'
import { BOARD, clamp, mounts } from './layout.js'
import { cutCount } from './recipes.js'
import { cutPoint, positionOf, cutPlanes, roundEnd } from './targets.js'
import { Blade } from './motion.js'

// The knife in equipment.js is turned 90° about Y. Coordinates are [length
// toward the handle, rise] relative to toolTip.knife on the straight edge.
const edge = [
  [0.122, 0],
  [-0.039, 0],
  [-0.096, 0.009],
  [-0.123, 0.019],
]
// Measure a draw along the bevel, including the rise to the point.
const heel = edge[0][0]
const [endZ, endRise] = edge.at(-1)
const arc = [heel]
for (let i = 1; i < edge.length; i++) {
  const [a, y] = edge[i - 1],
    [b, h] = edge[i]
  arc.push(arc[i - 1] - Math.hypot(b - a, h - y))
}
const reach = Math.max(heel, -arc.at(-1))
const spine = [
  [0.122, 0.051],
  [-0.016, 0.044],
  [-0.087, 0.031],
  [-0.123, 0.019],
]
function heightAt(profile, z) {
  let i = 1
  while (i < profile.length - 1 && z < profile[i][0]) i++
  const [a, low] = profile[i - 1],
    [b, high] = profile[i]
  return low + ((z - a) / (b - a)) * (high - low)
}

// Half extents of the food itself, in metres. The larger picking volumes
// include room for a hand, loose slices and the shadow under each pile.
const portions = {
  tomato: [0.051, 0.051],
  mozzarella: [0.05, 0.047],
  lemon: [0.065, 0.039],
  onion: [0.05, 0.049],
  chives: [0.102, 0.022],
  asparagus: [0.125, 0.043],
  garlic: [0.033, 0.016],
}
export function overFood(g, id, x) {
  let [radius] = portions[id]
  let center = 0
  const n = g.items[id].cuts
  // Match the unsliced remainder in food.js and the two smaller tomatoes
  // in dishes.js. Allow 12 mm at the outline for hand tracking.
  if (id === 'tomato' && g.id === 'soup') {
    const side = n < 2 ? -1 : 1
    const t = n < 2 ? n / 2 : (n - 2) / 3
    center = side * 0.046 + 0.025 * t
    radius *= 0.86 - 0.68 * t
  } else if (id === 'garlic') {
    center = n * 0.009
    radius *= 1 - n * 0.26
  } else if (n && (id === 'onion' || id === 'chives')) {
    center = 0.032
    radius *= 1 - (0.71 * n) / cutCount[id]
  } else if (n && (id === 'lemon' || id === 'mozzarella' || id === 'tomato')) {
    // Only the standing remainder can take another cut. The exposed
    // face stays fixed at the previous plane as a round tips away.
    const face = cutPlanes[id][n - 1]
    radius = (roundEnd(id) - face) * 0.5
    center = face + radius
  }
  return Math.abs(x - center) <= radius + 0.012
}

export function knifeContacts(g, volumes, pose) {
  const stroke = new Blade(),
    axis = new Vector3(),
    normal = new Vector3(),
    point = new Vector3(),
    chosen = new Vector3(),
    previous = new Vector3(),
    center = new Vector3(0, BOARD, 0)
  let current = '',
    lastCut = -Infinity,
    lastYaw,
    lastAim,
    lastSpread
  function reset() {
    stroke.reset()
    current = ''
  }
  // Intersect each segment with the vertical plane through the guide's
  // midpoint, perpendicular to the guide. Pitch and roll move the curved
  // part along the guide as well as lifting it off the board.
  function edgePoint(at, s, c) {
    const { tip, up } = pose
    const aligned = axis.z * c + axis.x * s
    if (Math.abs(aligned) < 0.64 * Math.hypot(axis.x, axis.z)) return
    const toward = (up.z * c + up.x * s) / aligned
    const z = ((at.z - tip.z) * c + (at.x - tip.x) * s) / aligned
    if (z > heel + 0.006 || z < endZ + endRise * toward - 0.006) return
    for (let i = 1; i < edge.length; i++) {
      const [a, y] = edge[i - 1],
        [b, h] = edge[i]
      const start = a + y * toward,
        end = b + h * toward
      if (z < end && i < edge.length - 1) continue
      const f = clamp((z - start) / (end - start), 0, 1)
      const length = a + f * (b - a)
      point
        .copy(tip)
        .addScaledVector(axis, length)
        .addScaledVector(up, y + f * (h - y))
      return arc[i - 1] + f * (arc[i] - arc[i - 1])
    }
  }
  // Solve for the point on either broad face above a clove. The face
  // narrows near the tip, so a clove beside the bevel can miss the steel.
  function pressPoint(garlic, yaw) {
    const { tip, up } = pose
    const det = axis.z * up.x - axis.x * up.z
    if (Math.abs(det) < 0.88) return
    let best = Infinity
    const c = Math.cos(yaw),
      s = Math.sin(yaw)
    for (let i = -1; i <= 1; i += 2) {
      const dx = garlic.x + i * (0.012 * c + 0.0018 * s) - tip.x
      const dz = garlic.z + i * (0.0018 * c - 0.012 * s) - tip.z
      const length = (dz * up.x - dx * up.z) / det
      const across = (dx * axis.z - dz * axis.x) / det
      if (length < -0.104 || length > 0.126) continue
      const z = Math.min(length, heel)
      const low = heightAt(edge, z),
        high = heightAt(spine, z)
      if (across < low - 0.011 || across > high + 0.011) continue
      const gap = Math.abs(across - (low + high) / 2) + 0.05 * Math.abs(z)
      if (gap >= best) continue
      best = gap
      chosen
        .copy(tip)
        .addScaledVector(axis, z)
        .addScaledVector(up, clamp(across, low, high))
    }
    return best < Infinity
  }
  function sample(t) {
    const { tip, up, orientation } = pose
    if (!tip || !up || !orientation || pose.tracked === false || !Number.isFinite(t)) return reset()
    const norm = orientation.x ** 2 + orientation.y ** 2 + orientation.z ** 2 + orientation.w ** 2
    if (
      !Number.isFinite(tip.x + tip.y + tip.z + up.x + up.y + up.z + norm) ||
      Math.abs(norm - 1) > 0.005 ||
      axis.set(0, 1, 0).applyQuaternion(orientation).distanceToSquared(up) > 0.0001
    )
      return reset()
    const flat = Math.abs(up.y) < 0.34
    axis.set(0, 0, 1).applyQuaternion(orientation)
    if (Math.abs(axis.y) > 0.72 || (up.y < 0.59 && !flat)) return reset()
    normal.crossVectors(up, axis)
    let best = Infinity,
      id,
      aim,
      low = false,
      cross = 0,
      length = 0,
      spread = 0
    for (const o of volumes.all()) {
      if (g.loc(o.id) !== 'board' || g.chopped(o.id) || !portions[o.id]) continue
      const crush = g.id === 'steak' && o.id === 'garlic'
      if ((flat && !crush) || (g.handsOn && crush && !flat)) continue
      const yaw = g.items[o.id].yaw
      if (!Number.isFinite(yaw)) continue
      if (flat) {
        aim = positionOf(g, o.id)
        if (pressPoint(aim, yaw)) id = o.id
        break
      }
      const s = Math.sin(yaw),
        c = Math.cos(yaw)
      const at = cutPoint(g, o.id)
      const z = edgePoint(at, s, c)
      if (z === undefined) continue
      const dx = (point.x - at.x) * c - (point.z - at.z) * s
      const range = o.id === 'garlic' ? 0.038 : o.id === 'chives' || o.id === 'asparagus' ? 0.058 : 0.064
      const board = mounts.board
      if (
        Math.abs(dx) > range ||
        Math.abs(point.x - board.x) > board.w / 2 ||
        Math.abs(point.z - board.z) > board.d / 2
      )
        continue
      const base = positionOf(g, o.id)
      if (!overFood(g, o.id, (point.x - base.x) * c - (point.z - base.z) * s)) continue
      const score = Math.abs(dx) + Math.abs(z) * 0.023 - (current === o.id ? 0.004 : 0)
      if (score >= best) continue
      best = score
      id = o.id
      aim = at
      cross = dx
      length = z
      low = at.y - BOARD < 0.05
      chosen.copy(point)
      // A skewed blade can be on the line in the middle and well off it
      // at both ends. Estimate the deviation across the food and its height.
      spread = Math.hypot(
        ((normal.z * c + normal.x * s) * portions[id][1]) / Math.sqrt(3),
        normal.y * (at.y - BOARD) * 0.5,
      )
    }
    if (!id) return reset()
    const contact = flat ? 'press' : id
    const { yaw } = g.items[id]
    if (current !== contact || yaw !== lastYaw || aim.x !== lastAim.x || aim.z !== lastAim.z) stroke.reset()
    current = contact
    lastYaw = yaw
    lastAim = aim
    // In this frame X is guide error, Y is world height and Z tracks
    // which part of the edge is passing through the food during a draw.
    const hit = stroke.sample(
      point.set(cross, chosen.y, length),
      t,
      center,
      0,
      0.064,
      reach,
      flat ? 0.018 : low ? 0.022 : 0.064,
      flat ? 0.013 : low ? 0.012 : 0.019,
      flat ? 0.011 : 0.043,
      flat ? 0 : Math.asin(axis.y),
    )
    if (t < lastCut) lastCut = -Infinity
    if (hit && t - lastCut >= 0.075) {
      lastCut = t
      const { speed, offset, draw, fraction } = hit
      const error = Math.hypot(offset, lastSpread + (spread - lastSpread) * fraction)
      const accuracy = clamp(1 - Math.max(0, error - 0.002) / 0.072, 0, 1)
      return { id, accuracy, speed, offset, draw, cutPoint: previous.clone().lerp(chosen, fraction) }
    }
    previous.copy(chosen)
    lastSpread = spread
  }
  return { sample, reset }
}
