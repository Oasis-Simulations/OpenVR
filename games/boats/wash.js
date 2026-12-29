import { clamp, damp } from './catalog.js'

// One wake sample per four steps. The foam, crest lift and calmer water
// between the two ridges all follow the path the boat actually travelled.
export const trailSize = 96
export function stern(boat, time, point = {}) {
  const s = Math.sin(boat.yaw),
    c = Math.cos(boat.yaw)
  const x = boat.x - s * 2.1,
    z = boat.z + c * 2.1,
    last = boat.trail[0]
  point.x = x
  point.z = z
  point.c = c
  point.s = s
  point.time = time
  point.path = last ? last.path + Math.sqrt((x - last.x) ** 2 + (z - last.z) ** 2) : 0
  point.power = boat.air > 0 || boat.ramp > 0 || boat.retired ? 0 : clamp(boat.v / 29)
  point.boost = boat.burn
  point.skid = boat.skid
  return point
}
export function leaveWake(boat, time) {
  if (boat.retired) return
  const trail = boat.trail
  const recycled = trail.length === trailSize ? trail.pop() : {}
  trail.unshift(stern(boat, time, recycled))
}
export const wakeWidth = (id, age, path) => (id === 1 ? 1.88 : 2.26) + age * 5.02 + path * 0.082

// Skip blocks first, then resolve the closest segment to one sample. At
// maximum speed six samples span < 21 m. Leave that margin around the V.
function nearestWake(trail, x, z) {
  let best = 33 * 33,
    index = -1
  const end = Math.min(trail.length, 75)
  for (let i = 1; i < end; i += 6) {
    const a = trail[i]
    const ds = (x - a.x) ** 2 + (z - a.z) ** 2
    if (ds < best) {
      best = ds
      index = i
    }
  }
  if (index === -1) return
  const last = Math.min(index + 6, end)
  for (let i = Math.max(index - 5, 1); i < last; i++) {
    const a = trail[i]
    const ds = (x - a.x) ** 2 + (z - a.z) ** 2
    if (ds < best) {
      best = ds
      index = i
    }
  }
  if (best < 24 * 24) return trail[index]
}

export function crossWakes(boat, others, time, dt) {
  let wave = 0,
    roll = 0,
    wash = 0,
    tow = 0
  if (!boat.air && !boat.ramp) {
    const sin = Math.sin(boat.yaw),
      cos = Math.cos(boat.yaw)
    for (const source of others) {
      if (boat === source || source.trail.length < 3) continue
      if ((boat.x - source.x) ** 2 + (boat.z - source.z) ** 2 > 217 ** 2) continue
      const trail = source.trail
      const pt = nearestWake(trail, boat.x, boat.z)
      if (!pt || !pt.power) continue
      const x = boat.x - pt.x,
        z = boat.z - pt.z
      const along = x * pt.s - z * pt.c
      const strength = pt.power * clamp((5.1 - Math.abs(along)) * 0.38)
      if (!strength) continue
      const side = x * pt.c + z * pt.s
      const age = time - pt.time,
        path = trail[0].path - pt.path
      const width = wakeWidth(source.build.id, age, path)
      const aligned = sin * pt.s + cos * pt.c
      const offset = Math.abs(side) - 0.697 * width
      const ridge = clamp(1 - Math.abs(offset) / (1.68 + 0.085 * width))
      const power = strength * ridge * clamp(1 - age / 2.52)
      wave += power * 0.34
      roll -= Math.sign(side) * clamp(offset, -1, 1) * power * aligned * 0.17
      wash = Math.max(wash, power)
      // Only a live, moving boat can pull another through its water. Take
      // the best line once, even when several wakes overlap.
      if (boat.v > 12 && source.v > 16 && !source.retired && path > 5 && path < 86 && aligned > 0.86) {
        const clear = clamp((0.54 * width + 0.72 - Math.abs(side)) * 0.82)
        const line = clear * strength * clamp((aligned - 0.86) * 10) * clamp((86 - path) / 32)
        tow = Math.max(tow, line * clamp((boat.v - 12) / 13))
      }
    }
  }
  boat.swell = damp(boat.swell, Math.min(0.5, wave), 14, dt)
  boat.heel = damp(boat.heel, clamp(roll, -0.14, 0.14), 17, dt)
  boat.wash = damp(boat.wash, wash, 13, dt)
  // Carry some of the run on exit to complete a pass outside the wash.
  if (tow > 0.42) boat.draftHold = 0.62
  else boat.draftHold = Math.max(0, boat.draftHold - dt)
  const retained = boat.draftHold > 0 ? boat.draft : 0
  boat.draft = damp(boat.draft, Math.max(tow, retained), tow > boat.draft ? 2.25 : 3.6, dt)
}
