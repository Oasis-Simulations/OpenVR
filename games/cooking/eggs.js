// Metres in the bowl's frame, measured from the base of the ceramic.
// The lip, painted guide, pointer projection and contact test share this circle.
export const RIM_RADIUS = 0.122
export const RIM_HEIGHT = 0.127
export const EGG_HALF = 0.032
export const EGG_WIDTH = 0.025

export function rimPoint(angle) {
  return { x: RIM_RADIUS * Math.cos(angle), y: RIM_HEIGHT, z: RIM_RADIUS * Math.sin(angle) }
}

// Keep exact threshold taps inclusive after both hands change coordinates.
const epsilon = 1e-9
const margin = 0.006 + epsilon
const lift = 0.018 - epsilon
const radius = EGG_WIDTH + margin

function shellContact(a, b) {
  const dx = b.x - a.x,
    dz = b.z - a.z,
    drop = a.height - b.height
  const travel = Math.hypot(dx, dz, drop)
  // Search the earlier half first. If the clearance at the midpoint
  // exceeds half the travel, the whole interval misses the lip.
  function first(lo, hi) {
    const f = (lo + hi) / 2
    const x = a.x + f * dx,
      z = a.z + f * dz,
      height = a.height - f * drop
    const clearance = Math.hypot(Math.hypot(x, z) - RIM_RADIUS, height) - radius
    const span = (hi - f) * travel
    if (clearance > span) return
    if (hi - lo <= 1e-6) return rimPoint(Math.atan2(z, x))
    return first(lo, f) ?? first(f, hi)
  }
  // Only the lower half of the shell can strike the top of the lip.
  return first(Math.max(0, (a.height - radius) / drop), Math.min(1, a.height / drop))
}

export class EggTap {
  reset() {
    this.previous = null
    this.raised = false
  }
  sample(center, up, t) {
    const { x, y, z } = center
    if (!Number.isFinite(x + y + z + up + t)) return this.reset()
    // Scale the tilted shell's vertical extent to its width so its
    // radial cross-section is a circle, including a small contact margin.
    const extent = Math.sqrt(EGG_WIDTH ** 2 + (EGG_HALF ** 2 - EGG_WIDTH ** 2) * up ** 2)
    const height = ((y - RIM_HEIGHT) * radius) / (extent + margin)
    const p = this.previous
    this.previous = { x, z, height, t }
    if (!p || t <= p.t || t - p.t > 0.22) this.raised = false
    if (y - RIM_HEIGHT - extent >= lift) {
      this.raised = true
      return
    }
    if (!this.raised || (height > radius && p.height > radius)) return
    // Follow glancing strikes down the curved shell. A pause, reversal
    // or nearly horizontal drag with tracking jitter ends the stroke.
    if (p.height - height <= 0.05 * Math.hypot(x - p.x, z - p.z)) {
      this.raised = false
      return
    }
    const hit = shellContact(p, this.previous)
    if (hit || height <= 0) this.raised = false
    return hit
  }
}
