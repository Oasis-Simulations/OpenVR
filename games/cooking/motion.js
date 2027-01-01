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
    this.high = this.last = this.progress = null
  }
  sample(
    point,
    t,
    center,
    cutX = center?.x,
    w = 0.115,
    d = 0.102,
    lift = 0.068,
    contact = 0.025,
    minSpeed = 0.043,
    pitch = 0,
  ) {
    if (!point || !center || !Number.isFinite(t)) return this.reset()
    const dx = point.x - center.x,
      dz = point.z - center.z,
      dy = point.y - center.y
    // Transforms and subtracting the board height can move a sample a
    // few floating-point units to either side of an exact threshold.
    const epsilon = 1e-9
    if (
      !Number.isFinite(dx + dy + dz + cutX + w + d + lift + contact + minSpeed + pitch) ||
      lift <= contact ||
      Math.abs(dx) > w + epsilon ||
      Math.abs(dz) > d + epsilon ||
      dy > 0.38 ||
      dy < -0.05
    )
      return this.reset()
    const prev = this.last
    if (prev) {
      const dt = t - prev.t
      if (dt <= 0) return this.reset()
      // A sudden jump can be reacquired tracking. Allow longer travel
      // between samples when the headset is reporting fewer frames.
      const travel = Math.hypot(dx - prev.x, dy - prev.y, dz - prev.z)
      if (dt > 0.24 || travel > 0.085 + 6.5 * dt) this.reset()
    }
    const sample = (this.last = { x: dx, y: dy, z: dz, t, pitch })
    if (dy > contact + epsilon) {
      // Restart at the top of a stroke or after a pause partway through.
      // A millimetre of tracking noise after hovering cannot finish a cut.
      if (
        !this.high ||
        dy >= this.high.y ||
        dy > this.progress.y + 0.008 ||
        (dy + epsilon >= lift && t - this.high.t > 0.38) ||
        (dy > this.progress.y - 0.002 && t - this.progress.t > 0.22)
      ) {
        this.high = this.progress = sample
        this.minZ = this.maxZ = dz
      } else {
        if (dy <= this.progress.y - 0.002) this.progress = sample
        this.minZ = Math.min(this.minZ, dz)
        this.maxZ = Math.max(this.maxZ, dz)
      }
      return
    }
    const high = this.high
    this.high = this.progress = null
    if (!high || !prev || prev.y <= contact) return

    // Measure where the edge crossed the contact plane, even when the
    // controller finished below the wood or moved on between XR frames.
    const fraction = Math.min(1, (prev.y - contact) / (prev.y - dy))
    const x = prev.x + (dx - prev.x) * fraction
    // Use the span of steel that passed through the food. A push followed
    // by a pull still slices, while repeated tracking jitter adds no length.
    const z = prev.z + (dz - prev.z) * fraction
    const draw = Math.max(z, this.maxZ) - Math.min(z, this.minZ)
    const rock = Math.abs(prev.pitch + (pitch - prev.pitch) * fraction - high.pitch)
    const drop = high.y - contact
    const elapsed = prev.t + (t - prev.t) * fraction - high.t
    // A draw along the edge or a pivot about the tip needs less lift.
    // Both still need a deliberate descent and a fresh lift to repeat.
    const cutting = draw >= 0.027 || rock >= 0.11
    if (high.y + epsilon < lift && (!cutting || drop < Math.max(0.008, (lift - contact) * 0.35))) return
    const speed = Math.hypot(drop, draw) / Math.max(0.008, elapsed)
    if (elapsed > 0.98 || speed < minSpeed || Math.abs(x - high.x) > Math.max(0.06, drop * 1.25)) return
    const offset = center.x + x - cutX
    return { speed, accuracy: clamp(1 - Math.abs(offset) / 0.072, 0, 1), offset, draw, fraction }
  }
}

// Integrate signed angular travel for circular stirring. A broad sweep
// across the bottom also counts for folding curds or scraping a pot.
// Tiny reversals no longer accumulate into a whole stir.
export class Sweep {
  constructor() {
    this.reset()
  }
  // Nearest approach to the center, in vessel radii. A sparse stream can
  // skip right over the center. Reject jumps too large to be a stroke.
  static closest(p, x, z, elapsed) {
    const dx = x - p.x,
      dz = z - p.z,
      d2 = dx * dx + dz * dz
    if (d2 > Math.min(1.98, 0.65 + 22 * elapsed) ** 2) return Infinity
    const u = d2 ? clamp(-(p.x * dx + p.z * dz) / d2, 0, 1) : 0
    return Math.hypot(p.x + u * dx, p.z + u * dz)
  }
  reset() {
    this.prev = null
    this.seen = null
    this.arc = this.minArc = this.maxArc = 0
    this.start = null
    this.centered = false
    this.lastHit = -Infinity
  }
  sample(x, z, t, radius = 1) {
    x /= radius
    z /= radius
    const r = Math.hypot(x, z)
    if (!(radius > 0) || !Number.isFinite(radius + r + t) || r > 1.17) {
      this.reset()
      return false
    }
    if (t === this.seen) return false
    const p = this.prev,
      elapsed = t - this.seen
    if (!p || elapsed > 0.28 || t - p.t > 0.38) {
      this.reset()
      this.seen = t
      this.prev = this.start = { x, z, t, r }
      return false
    }
    const closest = Sweep.closest(p, x, z, elapsed)
    if (elapsed < 0 || closest === Infinity) {
      // An outlier must not become the start of a return stroke either.
      this.reset()
      return false
    }
    this.seen = t
    if (Math.hypot(x - p.x, z - p.z) < 0.012) return false
    this.prev = { x, z, t, r }
    // Measure angular excursion from either turning point. Summing signed
    // angles without a radius multiplier lets a small wobble cancel exactly.
    // The angle is undefined near the center, where a fold takes over.
    const delta = Math.atan2(x * p.z - z * p.x, x * p.x + z * p.z)
    // Once turning, allow the narrow ends of an oval a little closer in.
    const inner = this.minArc === this.maxArc ? 0.22 : 0.16
    if (closest < inner || Math.abs(delta) > 1.9) {
      this.arc = this.minArc = this.maxArc = 0
    } else {
      this.arc += delta
      this.minArc = Math.min(this.minArc, this.arc)
      this.maxArc = Math.max(this.maxArc, this.arc)
    }
    // A fold can be angled and start at the center. Follow the outward
    // leg, then require actual travel onto the opposite side of the pan.
    const a = this.start,
      opposite = a.r >= 0.36 && x * a.x + z * a.z < -0.45 * r * a.r
    // A reach in from the side can lead into a perpendicular fold. Wait
    // for a clear exit from the center before choosing that new direction.
    if (closest < 0.16) this.centered = true
    if (r >= 0.36) {
      if (!opposite && (r > a.r || this.centered)) this.start = this.prev
      this.centered = false
    }
    const across = r >= 0.36 && opposite && Math.hypot(x - a.x, z - a.z) >= 0.92
    const forward = this.arc - this.minArc,
      back = this.maxArc - this.arc
    if (!across && forward < 2 && back < 2) return false
    // Keep the part of a turn beyond the threshold, even on coarse frames.
    this.arc = forward >= 2 ? forward - 2 : back >= 2 ? 2 - back : 0
    this.minArc = Math.min(0, this.arc)
    this.maxArc = Math.max(0, this.arc)
    this.start = this.prev
    // Compare actual crossing times, since frames can arrive in pairs.
    // Consume suppressed turns too, so later jitter cannot release them.
    const crossedAt = this.arc ? t - (t - p.t) * Math.abs(this.arc / delta) : t
    if (crossedAt - this.lastHit < 0.06) return false
    this.lastHit = crossedAt
    return true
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
    this.last = null
  }
  sample(up, t, active = true, target = null) {
    // Only righting the vessel can rearm a completed measure. Lost tracking
    // cancels a partial pour, but cannot dispense a second one on return.
    if (
      !Number.isFinite(up) ||
      !Number.isFinite(t) ||
      Math.abs(up) > 1.001 ||
      (this.last !== null && t < this.last)
    ) {
      this.started = this.last = null
      return 0
    }
    if (up > 0.715) {
      this.reset()
      return 0
    }
    if (this.complete) return 0
    if (target !== this.target || (this.last !== null && t - this.last > 0.55)) this.started = null
    this.last = t
    this.target = target
    // A few degrees of wrist tremor around the tipping point should not
    // repeatedly restart the stream. Leaving the target still stops it.
    if (!active || up > (this.started === null ? 0.43 : 0.51)) {
      this.started = null
      return 0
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
    lift: clamp(radius * 0.5, 14, 24) * 0.75,
    radius,
    sweep: new Sweep(),
    first: t,
    did: 0,
    depth: 0,
    valid: true,
    scooped: false,
  }
  let last = t,
    spoon = null,
    finished = false
  function leave() {
    motion.valid = motion.lifted = motion.scooped = false
    motion.outside = true
    motion.depth = 0
    motion.sweep.reset()
    spoon = null
    return false
  }
  motion.sample = (px, py, now) => {
    if (kind === 'cut') {
      x = motion.x
      y = motion.y
    }
    const dx = (px - x) / radius,
      dy = (py - y) / radius,
      elapsed = now - last
    last = now
    if (!(radius > 0) || !Number.isFinite(radius + dx + dy + now) || elapsed < 0) return leave()
    if (!Number.isFinite(elapsed) || elapsed > (kind === 'baste' ? 0.35 : 0.75)) leave()
    // The first point back is a new starting pose, never a continuation
    // of a swipe, scoop or hold that left the ingredient.
    if (motion.outside || !motion.valid) {
      motion.first = now
      motion.sy = py
      motion.lifted = true
      motion.outside = false
    }
    motion.valid = true
    if (kind === 'crack') {
      const drop = clamp(radius * 0.35, 10, 16)
      if (Math.abs(px - x) > Math.max(16, radius * 0.43) || py < y - 78 || motion.sy > y + 19) return leave()
      motion.depth = clamp((py - motion.sy) / Math.max(drop, y - motion.sy), 0, 1)
    } else if (kind === 'cut') {
      const drop = clamp(radius * 0.5, 14, 24),
        lift = motion.lift
      // Sample the crossing, even on touch screens that report just one
      // movement for a fast cut. A horizontal entry below the food cannot
      // count as a downward crossing. Re-arm only above the last stroke.
      const top = Math.max(72, radius * 1.93)
      const crossed = motion.lifted && motion.sy <= y + radius * 0.65 && py - motion.sy >= drop
      if (Math.abs(dx) >= 1 || py < y - top || (dy >= 1.98 && !crossed)) return leave()
      if (motion.lifted && motion.sy > y + radius * 0.65 && dy > 0.65) return leave()
      if (!motion.lifted) {
        motion.sy = Math.max(py, motion.sy)
        motion.depth = 1 - clamp((motion.sy - py) / Math.max(lift, motion.sy - y - 0.65 * radius), 0, 1)
        if (py <= motion.sy - lift && dy < 0.65) {
          motion.lifted = true
          motion.sy = py
        }
      }
      if (motion.lifted) {
        motion.sy = Math.min(py, motion.sy)
        motion.depth = clamp((py - motion.sy) / Math.max(drop, y - 0.6 * radius - motion.sy), 0, 1)
        if (motion.depth >= 1) {
          motion.lifted = false
          motion.sy = py
          return true
        }
      }
      return false
    } else if (kind === 'stir') {
      motion.valid = Math.hypot(dx, dy) <= 1.17
      return motion.sweep.sample(dx, dy, now)
    } else if (kind === 'pour') {
      if (Math.hypot(dx, dy) >= 1.23) return leave()
      const tip = (py - motion.sy) / clamp(radius * 0.7, 15, 56)
      motion.depth = clamp(Math.max((now - motion.first) / 0.57, tip), 0, 1)
    } else if (kind === 'flip') {
      if (Math.abs(dx) >= 1.19 || dy <= -1.98 || dy > 1.12) return leave()
      motion.depth = clamp((motion.sy - py) / clamp(radius * 0.62, 19, 48), 0, 1)
    } else if (kind === 'baste') {
      const r = Math.hypot(dx, dy)
      if (r > 1.18) return leave()
      // An edge-to-center stroke can pass right over the steak between
      // touch events. Test the closest point of the segment as well.
      const closest = spoon ? Sweep.closest(spoon, dx, dy, elapsed) : Infinity
      if (spoon && closest === Infinity) motion.depth = 0
      // Match the point where the spoon dips and tips in bastePose.
      const hit = closest <= 0.41
      motion.scooped = r >= 0.67 || (closest !== Infinity && !hit)
      spoon = motion.scooped ? { x: dx, z: dy } : null
      if (hit || motion.scooped || motion.depth) motion.depth = clamp((0.67 - r) / 0.26, 0, 1)
      return hit
    } else if (kind === 'dip' || kind === 'probe') {
      if (Math.hypot(dx, dy) > 1.12) return leave()
      motion.depth = clamp((py - motion.sy) / clamp(radius * 0.36, 12, 30), 0, 1)
    } else return false
    // The caller owns did (successful actions). Holding after a rejected
    // attempt must not silently retry it every time the pointer moves.
    if (finished || motion.did || motion.depth !== 1) return false
    finished = true
    return true
  }
  return motion
}
