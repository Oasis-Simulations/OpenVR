import { clamp } from './layout.js'

// Signed shortest angle between samples. Neither pointer twist nor a wrist
// crossing the -π/π seam should suddenly turn a dish a whole revolution.
export const turnDelta = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from))
export const turnable = (id) => id === 'plate' || id === 'mix' || id === 'sheet'
export function localPoint(point, yaw = 0) {
  const c = Math.cos(yaw),
    s = Math.sin(yaw)
  return { x: point.x * c - point.z * s, z: point.z * c + point.x * s }
}

// Contact is measured in metres at the edge of the blade. Lifting the
// blade clears the previous stroke. Dropped tracking never connects cuts.
export class Blade {
  constructor() {
    this.reset()
  }
  reset() {
    this.high = null
    this.last = null
  }
  sample(
    point,
    t,
    center,
    cutX = center.x,
    w = 0.115,
    d = 0.102,
    lift = 0.068,
    contact = 0.025,
    minSpeed = 0.043,
  ) {
    const dx = point.x - center.x,
      dz = point.z - center.z,
      dy = point.y - center.y
    if (
      !Number.isFinite(dx + dy + dz + t + cutX) ||
      Math.abs(dx) > w ||
      Math.abs(dz) > d ||
      dy > 0.38 ||
      dy < -0.05
    ) {
      this.reset()
      return
    }
    if (this.last !== null && (t - this.last > 0.24 || t < this.last)) this.reset()
    this.last = t
    if (dy > lift && (!this.high || dy >= this.high.y - 0.002 || t - this.high.t > 0.38))
      this.high = { x: dx, y: dy, z: dz, t }
    if (!this.high || dy > contact) return
    const high = this.high
    this.high = null
    const speed = (high.y - dy) / Math.max(0.008, t - high.t)
    if (
      t - high.t > 0.98 ||
      speed < minSpeed ||
      Math.hypot(dx - high.x, dz - high.z) > Math.max(0.09, (high.y - dy) * 1.75)
    )
      return
    return { speed, accuracy: clamp(1 - Math.abs(point.x - cutX) / 0.072, 0, 1) }
  }
}

// Integrate signed angular travel for circular stirring. A broad sweep
// across the bottom also counts for folding curds or scraping a pot.
// Tiny reversals no longer accumulate into a whole stir.
export class Sweep {
  constructor() {
    this.reset()
  }
  reset() {
    this.prev = null
    this.seen = null
    this.arc = 0
    this.start = null
    this.lastHit = -Infinity
  }
  sample(x, z, t, radius = 1) {
    x /= radius
    z /= radius
    const r = Math.hypot(x, z)
    if (!Number.isFinite(r + t) || r > 1.17) {
      this.reset()
      return false
    }
    const p = this.prev
    if (!p || t - this.seen > 0.28 || t < this.seen) {
      this.reset()
      this.seen = t
      this.prev = this.start = { x, z, t, r }
      return false
    }
    this.seen = t
    const dist = Math.hypot(x - p.x, z - p.z)
    if (dist < 0.036) return false
    this.prev = { x, z, t, r }
    if (dist > 1.98) {
      this.start = this.prev
      this.arc = 0
      return false
    }
    if (r > 0.22 && p.r > 0.22) {
      const delta = Math.atan2(x * p.z - z * p.x, x * p.x + z * p.z)
      if (Math.abs(delta) < 1.56) this.arc += delta * Math.min(1, (r + p.r) / 0.94)
    } else this.arc = 0
    // Follow the outward leg of a fold to the actual turning point.
    // A sweep that started at the center can then span the full bowl.
    const a = this.start
    if (r > 0.42 && (a.r < 0.39 || (r > a.r && x * a.x + z * a.z > r * a.r * 0.965))) this.start = this.prev
    const across = Math.hypot(x - this.start.x, z - this.start.z) > 1.21
    if ((Math.abs(this.arc) > 2.03 || across) && t - this.lastHit > 0.08) {
      this.start = this.prev
      this.arc = 0
      this.lastHit = t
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
    this.target = null
  }
  sample(up, t, active = true, target = null) {
    if (!Number.isFinite(up + t) || up > 0.715 || (this.started !== null && t < this.started)) {
      this.reset()
      return 0
    }
    if (this.complete) return 0
    if (!active || up > 0.415 || target !== this.target) {
      this.started = null
      this.target = target
      if (!active || up > 0.415) return 0
    }
    this.started ??= t
    const amount = clamp((t - this.started) / 0.46, 0, 1)
    if (amount === 1) this.complete = true
    return amount
  }
}

// A downstroke starts above the food, never anywhere on the board. Keep the
// height fraction so the actual blade follows a partial stroke or a lift.
export function pointerMotion(kind, x, y, radius, t) {
  const motion = {
    kind,
    x,
    y,
    sy: y,
    lifted: true,
    radius,
    sweep: new Sweep(),
    first: t,
    did: 0,
    depth: 0,
    valid: true,
  }
  motion.sample = (px, py, now) => {
    const dx = (px - x) / radius,
      dy = (py - y) / radius
    if (!Number.isFinite(dx + dy + now)) {
      motion.valid = motion.lifted = false
      motion.sweep.reset()
      return false
    }
    if (kind === 'crack') {
      const drop = clamp(radius * 0.35, 10, 16)
      motion.valid = Math.abs(px - x) <= Math.max(16, radius * 0.43) && py >= y - 78
      motion.depth = clamp((py - motion.sy) / Math.max(drop, y - motion.sy), 0, 1)
      return !motion.did && motion.valid && motion.depth === 1
    } else if (kind === 'cut') {
      const drop = clamp(radius * 0.58, 14, 26)
      // Sample the crossing, even on touch screens that report just one
      // movement for a fast cut. A horizontal entry below the food cannot
      // count as a downward crossing. Re-arm only above the last stroke.
      const top = Math.max(72, radius * 1.93)
      const crossed = motion.lifted && motion.sy <= y + radius * 1.12 && py - motion.sy >= drop
      motion.valid = Math.abs(dx) < 1 && py >= y - top && (dy < 1.98 || crossed)
      if (!motion.valid) {
        motion.lifted = false
        motion.sy = py
        motion.depth = 0
        return false
      }
      if (!motion.lifted) {
        motion.sy = Math.max(py, motion.sy)
        motion.depth = 1 - clamp((motion.sy - py) / drop, 0, 1)
        if (py <= motion.sy - drop * 0.81 && dy < 0.65) {
          motion.lifted = true
          motion.sy = py
        }
      }
      if (motion.lifted) {
        motion.sy = Math.min(py, motion.sy)
        motion.depth = clamp((py - motion.sy) / drop, 0, 1)
        if (motion.depth >= 1 && dy > -0.6) {
          motion.lifted = false
          motion.sy = py
          return true
        }
      }
    } else if (kind === 'stir') {
      motion.valid = Math.hypot(dx, dy) <= 1.17
      return motion.sweep.sample(dx, dy, now)
    } else if (kind === 'pour') {
      motion.valid = Math.hypot(dx, dy) < 1.23
      if (!motion.valid) {
        motion.first = now
        motion.sy = py
        motion.depth = 0
        motion.outside = true
        return false
      }
      if (motion.outside) {
        motion.first = now
        motion.sy = py
        motion.outside = false
      }
      motion.depth = clamp(Math.max((now - motion.first) / 0.57, (py - motion.sy) / (radius * 0.87)), 0, 1)
      return !motion.did && motion.depth === 1
    } else if (kind === 'flip') {
      motion.valid = Math.abs(dx) < 1.19 && dy > -1.98
      motion.depth = clamp((motion.sy - py) / clamp(radius * 0.7, 21, 72), 0, 1)
      return !motion.did && motion.valid && motion.depth === 1
    } else if (kind === 'baste') {
      const r = Math.hypot(dx, dy)
      motion.valid = r <= 1.18
      if (!motion.valid) {
        motion.scooped = false
        return false
      }
      if (r >= 0.67) motion.scooped = true
      motion.depth = motion.scooped ? clamp((0.79 - r) / 0.48, 0, 1) : 0
      if (motion.scooped && r <= 0.41) {
        motion.scooped = false
        return true
      }
    } else if (kind === 'dip' || kind === 'probe') {
      motion.valid = Math.hypot(dx, dy) <= 1.12
      motion.depth = clamp((py - motion.sy) / clamp(radius * 0.39, 12, 36), 0, 1)
      return !motion.did && motion.valid && motion.depth === 1
    }
    return false
  }
  return motion
}
