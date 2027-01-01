import { Quaternion, Vector3 } from 'three'
import { turnDelta } from './motion.js'

// Mesh coordinates in equipment.js. A ladle's shaft and the normal of
// its cup point in very different directions.
const cupAxis = new Vector3(0, Math.cos(1.92), Math.sin(1.92))
const axis = new Vector3(),
  slope = new Vector3()
export function lowestRim(out, pose, height, radius, ladle = false) {
  if (ladle) axis.copy(cupAxis).applyQuaternion(pose.orientation)
  else axis.copy(pose.up)
  out.copy(ladle ? pose.tip : pose.position).addScaledVector(axis, height)
  // Project gravity onto the plane of the lip. When exactly inverted,
  // there is no preferred side, so the stream falls from the center.
  slope.set(0, -1, 0).addScaledVector(axis, axis.y)
  if (slope.lengthSq() > 1e-8) out.addScaledVector(slope.normalize(), radius)
  return axis.y
}

// The strip is a rounded rectangle. The pan displays it at a slight angle
// about the center of its two faces (presentation.js).
const cos = Math.cos(-0.183),
  sin = Math.sin(-0.183)
export function onSteak(p, inPan = true, inset = 0) {
  const x = inPan ? p.x * cos - p.z * sin : p.x
  const z = inPan ? p.x * sin + p.z * cos : p.z
  return (x / (0.113 - inset)) ** 4 + (z / (0.061 - inset)) ** 4 <= 1
}

// The fillet occupies the back half of the tray. The probe belongs
// inside the thick flesh, clear of the skin and the taper at either end.
export function onFillet(p, inset = 0) {
  const z = p.z + 0.046
  return Math.abs(p.x - 0.16 * z) < 0.085 - inset && Math.abs(z) < 0.047 - inset
}
export function onSpears(p, margin = 0) {
  return Math.abs(p.x - 0.005) <= 0.098 + margin && Math.abs(p.z - 0.054) <= 0.044 + margin
}
export function inProtein(p, steak) {
  if (steak) return p.y >= 0.029 && p.y <= 0.056 && onSteak(p, true, 0.012)
  const top = 0.058 - 0.01 * ((p.z + 0.046) / 0.047) ** 2 - 0.004 * (p.x / 0.085)
  return p.y >= 0.029 && p.y <= top && onFillet(p, 0.01)
}

// The spoon bowl is an ellipsoid. Find its supporting point along gravity
// in spoon space, then transform back. Pitch moves that point toward the
// end of the spoon, and roll moves it across the bowl.
export function spoonBottom(pose, out) {
  const q = pose.orientation
  const side = axis.set(1, 0, 0).applyQuaternion(q).y
  const normal = axis.set(0, 0, 1).applyQuaternion(q).y
  const extent = Math.hypot(0.036 * side, 0.052 * pose.up.y, 0.009 * normal)
  axis.set(0.036 ** 2 * side, 0.052 ** 2 * pose.up.y, 0.009 ** 2 * normal)
  out
    .copy(pose.position)
    .addScaledVector(pose.up, 0.134)
    .addScaledVector(axis.applyQuaternion(q), -1 / extent)
  return normal
}

// A roll is relative to gravity, so turning to look around with the
// tongs pitched forward cannot turn the steak. At vertical, gravity no
// longer defines a bank angle. Use twist about the shaft there instead.
export class TongRoll {
  previous = new Quaternion()
  delta = new Quaternion()
  constructor() {
    this.reset()
  }
  reset() {
    this.engaged = this.flipped = false
    this.travel = 0
  }
  sample(q) {
    const side = axis.set(1, 0, 0).applyQuaternion(q).y
    const normal = axis.set(0, 0, 1).applyQuaternion(q).y
    const bank = Math.atan2(side, normal)
    const vertical = Math.hypot(side, normal) < 0.22
    if (this.engaged) {
      const d = this.delta.copy(this.previous).invert().multiply(q)
      const twist = turnDelta(0, 2 * Math.atan2(d.y, d.w))
      const change = turnDelta(this.bank, bank)
      // Pitching through straight down can reverse the gravity reference
      // by half a turn between samples with almost no actual wrist twist.
      this.travel +=
        vertical || this.vertical || (Math.abs(change) > 2 && Math.abs(twist) < 0.4) ? twist : change
    }
    this.engaged = true
    this.previous.copy(q)
    this.bank = bank
    this.vertical = vertical
    if (this.flipped || Math.abs(this.travel) <= 1.05) return false
    this.flipped = true
    return true
  }
}
