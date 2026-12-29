import { clamp } from './parts.js'
const SAMPLE_WINDOW = 90

// All devices describe their stroke in units of one comfortable pull. A
// short sampling window keeps the launch responsive without rewarding one
// noisy frame. Only newly extended cord turns the ratchet.
export class Ripcord {
  constructor(startMs) {
    this.samples = [{ time: startMs, distance: 0 }]
    this.distance = 0
    this.peak = 0
    this.power = 0
    this.aim = 0
  }

  // A stationary pointer sends no move events. Insert a resting sample
  // on the input clock, since browsers may deliver coalesced touches
  // *after* a newer animation frame has already been drawn.
  restUntil(time) {
    const start = time - SAMPLE_WINDOW
    if (start > this.samples.at(-1).time) this.sample(start, this.distance)
  }

  sample(time, distance, lateral) {
    if (
      !Number.isFinite(time) ||
      !Number.isFinite(distance) ||
      (lateral !== undefined && !Number.isFinite(lateral))
    )
      return
    const samples = this.samples
    if (time < samples.at(-1).time) return
    // Retain one sample before the window so low frame rates still give
    // a useful derivative. Interpolate at the boundary for long pauses.
    while (samples.length > 1 && time - samples[1].time >= SAMPLE_WINDOW) samples.shift()
    const first = samples[0]
    distance = clamp(distance, 0, 1.5)
    let base = first.distance
    if (samples.length > 1 && first.time < time - SAMPLE_WINDOW) {
      const next = samples[1]
      base += ((next.distance - base) * (time - SAMPLE_WINDOW - first.time)) / (next.time - first.time)
    }
    // You can sweep a taut handle sideways to aim. Easing it back or
    // waiting between input events leaves that direction locked in.
    if (lateral !== undefined && distance >= 0.9 * this.distance) {
      this.aim = clamp(lateral / Math.max(0.4, distance), -1, 1)
    }
    if (distance > this.distance) {
      const elapsed = Math.max(
        45,
        samples.length > 1 ? Math.min(SAMPLE_WINDOW, time - first.time) : time - first.time,
      )
      const speed = ((distance - base) * 1000) / elapsed
      this.peak = Math.max(this.peak, speed)
      this.distance = distance
      // A slow full draw spins well, a sharp rip spins much faster, and
      // a very short flick cannot match a committed pull.
      const reach = clamp(distance)
      this.power = reach * 0.38 + Math.sqrt(reach) * 0.62 * clamp(this.peak / 6)
    }
    samples.push({ time, distance: this.distance })
  }

  release() {
    if (this.distance < 0.105) return null
    return { power: this.power, aim: this.aim }
  }
}

export function rpmFor(stats, power) {
  return Math.round(stats.maxRPM * (0.165 + 0.835 * clamp(power)))
}

export function cpuRip(level, random = Math.random) {
  const base = [0.36, 0.61, 0.83][level]
  return { power: base + random() * 0.17, aim: (random() - 0.5) * 1.4 }
}

// Downward ejection speed from the clutch plus gravity. Scene units are
// decimeters. Slightly slowed gravity keeps a quick release legible in VR.
export function dropTime(power, height) {
  const speed = 1 + 8 * power
  return (Math.sqrt(speed * speed + 64 * height) - speed) / 32
}

export const fallDistance = (power, seconds) => (1 + 8 * power) * seconds + 16 * seconds ** 2

// Controller poses have already been transformed into the player's frame,
// in decimeters. Keep the off hand as the origin while it holds the grip.
// Moving the whole launcher through space pays out no cord.
export class TrackedStroke {
  constructor(hand, base, direction = 1) {
    this.grip = { ...hand }
    this.base = { ...base }
    this.direction = direction
    this.last = { ...hand }
  }
  motion(hand, base) {
    const { x, y, z } = hand
    const jump = Math.hypot(x - this.last.x, y - this.last.y, z - this.last.z)
    if (!Number.isFinite(jump) || jump > 4.2) return null
    this.last = { x, y, z }
    const dx = x - this.grip.x - (base.x - this.base.x)
    const dy = y - this.grip.y - (base.y - this.base.y)
    const dz = z - this.grip.z - (base.z - this.base.z)
    const travel = Math.hypot(0.41 + this.direction * dx, dy, dz) - 0.41
    const distance = Math.max(0, (travel - 0.035) / 1.85)
    return { dx, dy, dz, distance, lateral: dx / 2.1 }
  }
}
