import { angle, clamp, mix } from './catalog.js'

// Local +Z points down the ramp in the mesh. The physics coordinate runs
// the other way, from -length at the waterline to zero at the launch lip.
export const rampLength = 23
export const rampRise = 3.35
export const rampWidth = 14
export const rampToe = 0.175
export const apron = 10.5
export const gradient = rampRise / rampLength
export const deckAt = (forward) => rampToe + rampRise + gradient * forward
export const gravity = 19.8
const half = rampWidth * 0.5
const start = -rampLength - apron

export function rampFixture(f) {
  f.sin = Math.sin(f.heading)
  f.cos = Math.cos(f.heading)
  return f
}

// A reset must put the full hull in water, even on a curved approach.
export function clearOfRamps(ramps, p) {
  for (const f of ramps) {
    const x = p.x - f.x,
      z = p.z - f.z
    const u = x * f.sin - z * f.cos
    if (u > start - 5 && u < 5 && Math.abs(x * f.cos + z * f.sin) < half + 3) return false
  }
  return true
}

// Project onto the solid face, retain speed along it and turn out of
// contact. The impulse is applied once, while the constraint stays active
// even if a second boat is pushing us into the side of the ramp.
function deflect(race, b, f, side, depth, dt) {
  const nx = side ? side * f.cos : f.sin
  const nz = side ? side * f.sin : -f.cos
  b.x += nx * depth
  b.z += nz * depth
  b.displaced = true
  const reverse = b.v < 0 ? -1 : 1
  const tangent = side ? f.heading : f.heading + Math.PI / 2
  const dir = Math.cos(b.travel - tangent) >= 0 ? 1 : -1
  const speed = Math.abs(b.v)
  const cross = Math.cos(b.track.heading - f.heading) * side
  const into = -(Math.sin(b.travel) * nx - Math.cos(b.travel) * nz) * b.v - b.sideVelocity * cross
  if (into <= 0) return
  const dirOut = side || Math.sign((b.x - f.x) * f.cos + (b.z - f.z) * f.sin) || 1
  if (b.railLock <= 0) {
    const fraction = clamp(into / (speed + 1))
    b.v *= Math.max(0.12, 1 - 0.88 * fraction * fraction)
    b.sideVelocity = side ? side * clamp(into * 0.28, 1.5, 12) : dirOut * clamp(into * 0.26, 3, 15)
    b.railLock = 0.38
    b.rollSpeed += dirOut * clamp(into / 14, 0.1, 1.47)
    if (b.player && into > 2.5) race.emit('hit', { amount: clamp(into / 43, 0.16, 1), dir: -dirOut })
  }
  const away = Math.atan2(nx * reverse, -nz * reverse)
  const parallel = tangent + (dir < 0 ? Math.PI : 0)
  const target = parallel + angle(away - parallel) * 0.09
  const swing = angle(target - b.travel)
  b.travel = angle(b.travel + clamp(swing, -5.6 * dt, 5.6 * dt))
  b.yaw = angle(b.yaw + clamp(angle(target - b.yaw), -4.35 * dt, 4.35 * dt))
  if (b.rate * swing < 0) b.rate *= Math.exp(-dt * 20)
  b.skid = angle(b.yaw - b.travel)
}

function release(race, b, f, offset, forward, dt) {
  const alignment = clamp(Math.cos(b.travel - f.heading))
  const support = clamp((half - Math.abs(offset)) / 2.15)
  const launch = forward && b.v > 0
  const lift = launch ? alignment * (0.45 + support * 0.55) : 0
  if (launch) b.y = Math.max(b.y, deckAt(0) + b.props.keel)
  b.air = dt
  const vertical = Math.max(0, b.v) * gradient
  b.vy = launch ? (vertical + 1.72 + 0.95 * b.burn) * lift : vertical * alignment
  b.ramp = b.rampSide = 0
  b.riding = null
  if (launch && b.vy > 4) {
    b.jumps++
    if (b.player) race.emit('jump', { manual: false })
  }
}

// Account for how the nose or one sponson reaches the deck first when
// the hull is pitching or banked. Use the same support for the sweep
// and the resting pose, so a landing never snaps the camera upward.
function support(b, f, u) {
  const delta = f.heading - b.yaw
  const pitch = Math.atan(gradient * Math.cos(delta))
  const roll = Math.atan(gradient * Math.sin(delta))
  const chine = Math.abs(roll - b.roll) * b.props.beam
  const bow = Math.max(0, pitch - b.pitch)
  const stern = Math.max(0, b.pitch - pitch)
  return deckAt(u) + b.props.keel + Math.max(0, bow * 2.15 - 0.1, stern * 3.2) + chine
}

function ride(race, b, f, u, side, dt) {
  if (b.air) {
    // Relative to the rising deck, a level boat can land at speed too.
    const speed = Math.max(0, b.v * gradient * Math.cos(b.travel - f.heading) - b.vy)
    if (b.player && b.air > 0.15) race.emit('deck', { amount: clamp(speed / 17) })
    b.pitchSpeed += clamp(speed / 14, 0, 1.25)
    b.air = b.vy = 0
  }
  const progress = clamp(1 + u / rampLength)
  b.riding = f
  b.ramp = Math.max(progress, 0.001)
  b.deck = support(b, f, u)
  b.rampSide = Math.sign(side) * clamp((Math.abs(side) - half + 2.15) / 2.15)
  // A light touch on the chine coaxes the bow away from the posts.
  // The rail never propels the boat back onto the ramp from outside.
  if (b.rampSide) {
    b.sideVelocity -= b.rampSide * dt * 16
    b.v *= Math.exp(-dt * Math.abs(b.rampSide) * 0.052)
  }
  if (u >= 0) release(race, b, f, side, true, dt)
}

// Sweep the keel between physics poses in the same straight local frame
// as the rendered mesh. Course distance bends around a turn and cannot
// be used to decide whether the boat reached the foot or crossed the lip.
export function resolveRamps(race, b, dt) {
  const riding = b.riding
  for (const f of race.course.ramps) {
    const dx = b.x - f.x,
      dz = b.z - f.z
    if (f !== riding && dx * dx + dz * dz > 36 * 36) continue
    const u = dx * f.sin - dz * f.cos
    const side = dx * f.cos + dz * f.sin
    const offset = Math.abs(side)
    const was = f === riding
    if (!was && (riding || u < start || u > 5 || offset > half + 5)) continue
    const ox = b.previous.x - f.x,
      oz = b.previous.z - f.z
    const oldU = ox * f.sin - oz * f.cos
    const oldSide = ox * f.cos + oz * f.sin
    // Crossing at an angle can put the new center outside an edge. Test
    // support at the exact lip instead of losing a legitimate takeoff.
    const edge = u > 0 && oldU <= 0 ? clamp(-oldU / (u - oldU)) : 1
    const atLip = mix(oldSide, side, edge)
    if (was) {
      if (u >= 0 || offset > half) {
        release(race, b, f, atLip, u >= 0 && Math.abs(atLip) <= half, dt)
      } else if (u < start) {
        b.ramp = b.rampSide = 0
        b.riding = null
      } else ride(race, b, f, u, side, dt)
      return
    }
    // A boat already clear of the lip can descend beyond it without
    // hitting the virtual extension of the inclined plane.
    if (u > 0 && oldU >= 0 && u > oldU && b.air) continue
    const floor = support(b, f, Math.min(u, 0))
    const onTop = Math.abs(u - oldU) < 5 && b.y >= support(b, f, Math.min(oldU, 0)) - 0.095
    const next = b.air ? b.y + (b.vy - gravity * dt) * dt * edge : b.y
    const above = next > floor + 0.002
    // Until the hull actually touches the submerged approach it is
    // still waterborne. An early turn away mustn't fire it off a side.
    if (above && (b.air || u > 0 || (u < -rampLength && b.y > floor + 0.09))) continue
    const crosses = u < 0 || (u === 0 && oldU <= 0) || edge < 1
    const lowEnd = u < -rampLength + 2.7 && u <= 0 && b.v * Math.cos(b.travel - f.heading) >= 0
    if (crosses && Math.abs(atLip) <= half && (onTop || lowEnd || u < -rampLength)) {
      ride(race, b, f, u, atLip, dt)
      return
    }
    // A side swat or an approach from behind the high wall must meet a
    // solid surface. Include the half beam and projected hull length.
    const yaw = b.yaw - f.heading
    const beam = b.props.beam
    const outside = half + (beam + 1.95 * Math.abs(Math.sin(yaw))) * clamp((u - start) / apron)
    const back = beam + (4.24 - beam) * Math.abs(Math.cos(yaw))
    if (u >= back || offset >= outside) continue
    // When the hull overhangs the edge on a landing, let the chine
    // slide out over several ticks. Never snap a full beam sideways.
    const atBack = oldU > 0 && u <= 0 && offset < half + beam
    if (atBack || ((u > 0 || oldU > 0) && (Math.abs(oldSide) <= half || back - u < outside - offset))) {
      const limit = Math.max(0.02, oldU + 8 * dt)
      deflect(race, b, f, 0, Math.max(0, Math.min(back, limit) - u), dt)
    } else {
      const dir = Math.sign(side) || Math.sign(oldSide) || 1
      const limit = Math.max(half + 0.02, Math.abs(oldSide) + (b.air ? 12 : 27) * dt)
      // A last sponson sliding off the deck still supports the hull.
      // Retain that vertical component until the beam has cleared it.
      if (b.air && offset < half + beam && u < 0 && b.y > deckAt(oldU) + b.props.keel - 0.21) {
        const rise = (deckAt(u) + b.props.keel - b.y) / dt
        b.vy = Math.max(b.vy, Math.min(rise + gravity * dt, Math.max(0, b.v * gradient)))
      }
      deflect(race, b, f, dir, Math.max(0, Math.min(limit, outside) - offset), dt)
    }
    return
  }
}
