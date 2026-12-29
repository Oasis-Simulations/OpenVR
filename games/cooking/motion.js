import { clamp } from './layout.js'

// Real metres and real seconds. Every chop must clear the board before it
// can register another downstroke. Clipping a corner of the box isn't a cut.
export class Blade {
  constructor() {
    this.reset()
  }
  reset() {
    this.high = null
    this.last = null
  }
  sample(point, t, center, cutX = center.x) {
    const dx = point.x - center.x,
      dz = point.z - center.z,
      dy = point.y - center.y
    if (Math.abs(dx) > 0.147 || Math.abs(dz) > 0.131 || dy > 0.38) {
      this.reset()
      return
    }
    if (this.last !== null && t - this.last > 0.24) this.reset()
    this.last = t
    if (dy > 0.068 && (!this.high || dy >= this.high.y)) this.high = { y: dy, t }
    if (!this.high || dy > 0.032) return
    const speed = (this.high.y - dy) / Math.max(0.008, t - this.high.t)
    this.high = null
    if (speed < 0.063 || dy < -0.088) return
    return { speed, accuracy: clamp(1 - Math.abs(point.x - cutX) / 0.091, 0, 1) }
  }
}

// Count travel along the bottom of a vessel, including broad folds across
// the pan. A stationary controller or a vibrating thumbstick scores nothing.
export class Sweep {
  constructor() {
    this.reset()
  }
  reset() {
    this.prev = null
    this.arc = 0
    this.travel = 0
  }
  sample(x, z, t, radius = 1) {
    x /= radius
    z /= radius
    const r = Math.hypot(x, z)
    if (r > 1.38) {
      this.reset()
      return false
    }
    const p = this.prev
    if (!p || t - p.t > 0.28 || t < p.t) {
      this.reset()
      this.prev = { x, z, t }
      return false
    }
    const d = Math.hypot(x - p.x, z - p.z)
    if (d < 0.048) return false
    this.prev = { x, z, t }
    if (d > 1.8) return false
    this.arc += Math.abs(Math.atan2(x * p.z - z * p.x, x * p.x + z * p.z)) * Math.min(1, 2 * r)
    this.travel += d
    if ((this.arc > 1.92 && this.travel > 0.94) || this.travel >= 2.14) {
      this.arc = this.travel = 0
      return true
    }
    return false
  }
}
export class Tilt {
  constructor() {
    this.reset()
  }
  reset() {
    this.started = null
    this.complete = false
  }
  sample(up, t, active = true) {
    if (!active || up > 0.715) {
      this.reset()
      return 0
    }
    if (up > 0.415 || this.complete) return 0
    this.started ??= t
    const amount = clamp((t - this.started) / 0.46, 0, 1)
    if (amount === 1) this.complete = true
    return amount
  }
}

// Pointer equivalents use the distance and direction in the projected object,
// with a separate short press for keyboard, touch and limited-mobility play.
export function pointerMotion(kind, x, y, radius, t) {
  const motion = { kind, x, y, sy: y, lifted: true, radius, sweep: new Sweep(), first: t, did: 0 }
  motion.sample = (px, py, now) => {
    if (kind === 'cut') {
      if (py < motion.sy - radius * 0.46) {
        motion.lifted = true
        motion.sy = py
      }
      if (py < motion.sy && motion.lifted) motion.sy = py
      if (motion.lifted && py > motion.sy + radius * 0.58) {
        motion.lifted = false
        motion.sy = py
        return true
      }
      if (!motion.lifted) motion.sy = Math.max(py, motion.sy)
    } else if (kind === 'stir') return motion.sweep.sample(px - motion.x, py - motion.y, now, radius)
    else if (kind === 'pour') return !motion.did && (now - t > 0.57 || py > y + radius * 0.7)
    else if (kind === 'flip') return !motion.did && py < y - radius * 0.57
    return false
  }
  return motion
}
