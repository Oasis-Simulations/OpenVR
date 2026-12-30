// Metres in the bowl's frame, measured from the base of the ceramic.
// The lip, painted guide, pointer projection and contact test share this circle.
export const RIM_RADIUS = 0.122
export const RIM_HEIGHT = 0.127
export const EGG_HALF = 0.032
export const EGG_WIDTH = 0.025

export function rimPoint(angle) {
  return { x: RIM_RADIUS * Math.cos(angle), y: RIM_HEIGHT, z: RIM_RADIUS * Math.sin(angle) }
}

// Compare the *bottom of the shell* with the lip. A tap needs a small
// lift, not a chef's knife stroke. Sample the crossing between frames so
// that a brisk or slightly diagonal motion hits the same spot as a slow one.
export class EggTap {
  reset() {
    this.previous = null
    this.raised = false
  }
  sample(center, up, t) {
    const { x, y, z } = center
    if (!Number.isFinite(x + y + z + up + t)) return this.reset()
    const extent = Math.sqrt(EGG_WIDTH ** 2 + (EGG_HALF ** 2 - EGG_WIDTH ** 2) * up ** 2)
    const gap = y - extent - RIM_HEIGHT
    const p = this.previous
    if (!p || t <= p.t || t - p.t > 0.22) this.reset()
    this.previous = { x, z, gap, t }
    if (gap >= 0.018) this.raised = true
    const contact = 0.006
    if (!this.raised || !p || gap > contact || p.gap <= contact) return
    // Consume misses too. Dragging a shell sideways below the lip must
    // never turn into an extra egg, even when tracking is noisy.
    this.raised = false
    const f = (p.gap - contact) / (p.gap - gap)
    const cx = p.x + f * (x - p.x)
    const cz = p.z + f * (z - p.z)
    if (Math.abs(Math.hypot(cx, cz) - RIM_RADIUS) > EGG_WIDTH + 0.01) return
    return rimPoint(Math.atan2(cz, cx))
  }
}
