import { clamp, damp } from './catalog.js'

// One wake sample every four physics steps. It belongs to the simulation so
// both the foam ribbons and the boats crossing them see the same wave fronts.
export const trailSize = 96
export function stern(boat, time) {
  const s = Math.sin(boat.yaw),
    c = Math.cos(boat.yaw)
  const x = boat.x - s * 2.1,
    z = boat.z + c * 2.1,
    last = boat.trail[0]
  const power = boat.air > 0 || boat.ramp > 0 || boat.retired ? 0 : clamp(boat.v / 29)
  const path = last ? last.path + Math.hypot(x - last.x, z - last.z) : 0
  return { x, z, s, c, time, power, path, boost: boat.boost ? 1 : 0 }
}
export function leaveWake(boat, time) {
  if (boat.retired) return
  boat.trail.unshift(stern(boat, time))
  if (boat.trail.length > trailSize) boat.trail.pop()
}
export const wakeWidth = (id, age, path) => (id === 1 ? 1.88 : 2.26) + age * 5.02 + path * 0.082

export function crossWakes(boat, others, time, dt) {
  let wave = 0,
    roll = 0,
    wash = 0
  if (!boat.air && !boat.ramp)
    for (const source of others) {
      if (boat === source || source.trail.length < 3) continue
      if ((boat.x - source.x) ** 2 + (boat.z - source.z) ** 2 > 217 ** 2) continue
      const trail = source.trail
      let best = 24 * 24,
        pt
      for (let i = 1; i < trail.length && i < 74; i++) {
        const a = trail[i]
        const d = (boat.x - a.x) ** 2 + (boat.z - a.z) ** 2
        if (d < best) {
          pt = a
          best = d
        }
      }
      if (!pt || !pt.power) continue
      const x = boat.x - pt.x,
        z = boat.z - pt.z
      const along = x * pt.s - z * pt.c
      const strength = pt.power * clamp((5.1 - Math.abs(along)) * 0.38)
      if (!strength) continue
      const side = x * pt.c + z * pt.s
      const age = time - pt.time
      const width = wakeWidth(source.build.id, age, trail[0].path - pt.path)
      const offset = Math.abs(side) - 0.697 * width
      const ridge = clamp(1 - Math.abs(offset) / (1.68 + 0.085 * width))
      if (ridge <= 0) continue
      const power = strength * ridge * clamp(1 - age / 2.52)
      wave += power * 0.295
      roll -= Math.sign(side) * clamp(offset, -1, 1) * power * Math.cos(boat.yaw - Math.atan2(pt.s, pt.c)) * 0.144
      wash = Math.max(wash, power)
    }
  boat.swell = damp(boat.swell, Math.min(0.42, wave), 14, dt)
  boat.heel = damp(boat.heel, clamp(roll, -0.122, 0.122), 17, dt)
  boat.wash = damp(boat.wash, wash, 13, dt)
}
