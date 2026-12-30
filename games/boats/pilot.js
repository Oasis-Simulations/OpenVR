import { clamp, mix, mod } from './catalog.js'
import { canJump } from './handling.js'

// Difficulty changes decisions at the controls. All pilots use player
// hulls, thrust, drag, fuel, cooldowns and collision rules.
const levels = [
  { cadence: 8, pace: 0.956, bend: 0.75, cut: 610, tow: 0.33, aim: 15, reserve: 38, pause: 4.7, reaction: 1 },
  { cadence: 5, pace: 1.02, bend: 0.85, cut: 1090, tow: 0.52, aim: 20, reserve: 24, pause: 2.6, reaction: 0.64 },
  { cadence: 4, pace: 1.07, bend: 0.98, cut: 1790, tow: 0.72, aim: 26, reserve: 10, pause: 0.86, reaction: 0.26 },
]

function racingLine(race, b, style, near, far) {
  const c = race.course
  const p = race.level
  const width = Math.min(near.width, far.width)
  const limit = width * 0.7
  const phase = b.seed + b.d * 0.005
  const precision = p === 2 && b.skill > 0.69
  // Commit to the inside of a bend, then allow the boat to run wide
  // on exit. Less precise pilots vary their line more on a straight.
  const bend = near.curve * 0.75 + (b.track.curve || 0) * 0.17 + far.curve * 0.08
  const apex = clamp(bend * style.cut * (0.63 + 0.42 * b.skill), -limit, limit)
  const freedom = 1 - 0.8 * clamp(Math.abs(apex) / 15)
  let lane = apex + (b.lane * (0.65 - p * 0.16) + Math.sin(phase) * (4 - p)) * freedom * (precision ? 0.36 : 1)
  // Choose the next reachable fuel gate. Once committed, hold the line
  // through it instead of steering back to the apex just before pickup.
  let target = null
  let distance = 135 + 11 * p
  for (let i = 0; i < c.fuel.length; i++) {
    const f = c.fuel[i]
    const gap = mod(f.d - b.d, c.length)
    if (gap > distance || b.d + gap >= race.total || b.taken[i] === Math.round((b.d + gap - f.d) / c.length))
      continue
    if (b.fuel > b.props.capacity - 12 && !b.boost) continue
    if (Math.abs(f.s - b.s) > style.aim && Math.abs(f.s - lane) > style.aim * 0.68) continue
    const need = 1 - b.fuel / b.props.capacity
    if (!precision && Math.abs(f.s - apex) > 11 + need * 17 && b.fuel > style.reserve) continue
    target = f
    distance = gap
  }
  if (target) lane = mix(lane, target.s, clamp((147 - distance) / 57))
  b.gate = target
  // On a bend, aim along the physical center of the ramp instead of
  // treating the two ends as offsets from different track tangents.
  for (const f of c.ramps) {
    const gap = mod(f.d - b.d, c.length)
    if (gap > 125 || b.air || b.riding) continue
    const offset = lane - f.s
    const approach = Math.abs(b.s - f.s)
    if (target && distance < gap - 20) break
    if ((approach < (precision ? 6 : 11) && Math.abs(offset) < 11) || (Math.abs(offset) < 9.4 && approach < 20)) {
      const entry = f.s - 0.5 * f.curve * Math.min(23, gap) ** 2
      lane = mix(lane, entry, clamp((125 - gap) / 46))
    } else if (Math.abs(offset) < 11) {
      lane = f.s + (Math.sign(b.s - f.s) || 1) * 11
    }
    break
  }
  return clamp(lane, -limit, limit)
}

// Predict overlap in the next half second. Stay in the tow while there
// is room, then pick a passing side and remember it through the pass.
function traffic(race, b, lane, style, limit) {
  let blocker = null,
    closest = 76,
    pressure = false
  let avoid = 0
  b.barrier = 0
  b.following = Infinity
  const c = race.course
  for (const o of race.boats) {
    if (o === b || o.finish !== null || o.reset || Math.abs(b.y - o.y) > 2.3) continue
    const gap = mod(o.d - b.d + 12, c.length) - 12
    if (gap > 76) continue
    const offset = b.s - o.s
    if (Math.abs(offset) > 18) continue
    if (gap > -10 && gap < 24) pressure = true
    if (gap < 7) {
      // Preserve overlap clearance while a rival is alongside.
      if (Math.abs(offset) < 10) {
        const sign = Math.sign(offset) || (b.id < o.id ? -1 : 1)
        const margin = 6.1 - (lane - o.s) * sign
        if (margin > 0) lane += sign * margin
        avoid += sign * Math.max(0, 6 - Math.abs(offset)) * 2.8
      }
    } else if (gap < closest && Math.abs(offset) < (gap < 27 ? 9 : 14)) {
      blocker = o
      closest = gap
    }
  }
  b.pressure = pressure
  b.control.jump = false
  if (blocker) {
    const closing = b.v - blocker.v
    const finalStretch = race.total - b.d < 215
    const pullOut = clamp(23 + closing * 1.45 + race.level * 2.4 + (finalStretch ? 15 : 0), 18, 55)
    const offset = b.s - blocker.s
    if (closest > pullOut && b.v > 25 && blocker.v > b.v - 7 && !b.gate && !b.riding) {
      lane = mix(lane, blocker.s, style.tow * clamp((76 - closest) / 23))
    } else if (closest <= pullOut && !b.air) {
      if (b.passing !== blocker.id || race.time > b.passUntil) {
        b.passing = blocker.id
        b.passSide =
          Math.abs(offset) > 1.5 ? Math.sign(offset) : Math.sign(lane - blocker.s) || Math.sign(b.lane) || 1
        if (Math.abs(blocker.s + b.passSide * 8) > limit) b.passSide *= -1
        b.passUntil = race.time + 1.05
      }
      const margin = (finalStretch ? 9.6 : 7.2) + 0.14 * Math.max(0, closing)
      if (Math.abs(offset) < 5.4) {
        const urgency = clamp((23 + 0.8 * closing - closest) / 15)
        b.barrier = b.passSide * urgency * 0.43
        if (closest < 13.5 + closing * 0.44) b.following = Math.max(8, blocker.v - (14 - closest))
      }
      if ((lane - blocker.s) * b.passSide < margin) lane = blocker.s + b.passSide * margin
      // A high closing speed and little passing room justify spending
      // the same 14 litres and jump cooldown as a human pilot.
      if (
        race.level === 2 &&
        Math.abs(offset) < 2.8 &&
        closest > 10 &&
        closest < 20 &&
        closing > 9 &&
        closing < 26 &&
        b.fuel > 24 &&
        canJump(b) &&
        Math.abs(b.near.curve) < 0.006 &&
        !b.gate &&
        (closest - 7) / closing > 0.25 &&
        closest / closing < 0.89
      ) {
        b.control.jump = true
      }
    }
  } else if (b.passing >= 0 && race.time < b.passUntil) {
    const other = race.boats[b.passing]
    if (Math.abs(other.d - b.d) < 11) lane = b.s
  }
  return clamp(lane + avoid, -limit, limit)
}

export function drivePilot(race, b) {
  const style = levels[race.level]
  const input = b.control
  const time = race.time
  if (time < b.reaction * style.reaction || (race.ticks + b.id) % style.cadence) return input
  const v = b.v
  const look = clamp(v * (0.8 - race.level * 0.052), 21, 56)
  const near = race.course.at(b.d + look, 0, b.near)
  const far = race.course.at(b.d + look + 35, 0, b.far)
  const line = racingLine(race, b, style, near, far)
  const target = traffic(race, b, line, style, near.width * 0.76)
  const lane = mix(b.gridLane, target, clamp((b.d + 18) / 109))
  const steer = clamp(race.guide(b, lane, look) / race.turnLimit(b) + b.barrier, -1, 1)
  const bend = Math.max(Math.abs(b.track.curve || 0), Math.abs(near.curve), Math.abs(far.curve) * 0.75)
  const corner = (b.props.steering * style.bend) / Math.max(0.0001, bend)
  const chase = b.position > 1 && race.order[0].d - b.d > 48
  const contender = b.skill > 0.66 && (chase || race.level === 2)
  // The best pilots stay on the gas to carry the speed they earned
  // from a draft or a burn. Lifting early throws that momentum away.
  const carry = contender ? (race.level === 2 ? 0.33 : 0.055) : 0
  const pace = b.props.speed * (style.pace - (1 - b.skill) * 0.185 + (chase ? 0.033 : 0) + carry)
  const cruise = Math.min(pace * (1 + b.draft * 0.079), corner, b.following)
  const remaining = race.total - b.d
  const sprint = remaining < 110 + Math.min(b.fuel, 95) * 3.6
  const launch =
    time < 3.5 && (b.id === 0 || (race.level === 2 && b.skill > 0.45) || (b.id % 3 === 1 && race.level > 0))
  const straight = Math.abs(steer) < 0.49 + race.level * 0.144 && bend < 0.008 + race.level * 0.0028
  const exit = Math.abs(near.curve) < 0.006 && Math.abs(b.track.curve) > 0.006 && Math.abs(steer) < 0.7
  const attack = b.pressure || b.draft > 0.4 || (b.gate && b.fuel > 32) || contender
  const canBoost =
    b.following === Infinity &&
    b.fuel > 0 &&
    !b.boostLock &&
    corner > v - 3 &&
    time > (launch ? 0.1 : 1.4 - race.level * 0.3)
  if (
    canBoost &&
    time >= b.nextBurst &&
    (straight || exit || launch || sprint) &&
    (attack || sprint || launch || b.fuel > style.reserve || v < b.props.speed * 0.73)
  ) {
    const duration = b.burst * (0.82 + race.level * 0.38) * (0.68 + 0.4 * b.skill)
    b.boostUntil = time + (launch && b.id === 0 ? Math.max(3.35, duration) : duration)
    b.nextBurst =
      b.boostUntil + style.pause * (1.6 - b.skill * 0.49 + 0.16 * Math.sin(b.seed + time)) * (chase ? 0.7 : 1)
  }
  const open =
    contender &&
    (exit || (straight && (race.level === 2 || b.gate || b.d < 245))) &&
    (b.fuel > 3 || time < b.boostUntil)
  input.boost = canBoost && (sprint || open || time < b.boostUntil) && (Math.abs(steer) < 0.88 || v < 44)
  input.steer = steer
  input.gas = input.boost ? 1 : clamp(0.96 + (cruise - v) * 0.163)
  input.brake = clamp((v - Math.min(corner, b.following) - 3) * 0.061)
  return input
}
