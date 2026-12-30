import { angle, clamp, damp, mix } from './catalog.js'

export const jumpCost = 14
export const jumpSpeed = 17
export const canJump = (b) =>
  b.v >= jumpSpeed && b.fuel >= jumpCost && !b.air && !b.ramp && b.jumpLock <= 0 && !b.braking

// Separate the rate of turn of the hull from the direction of momentum.
// The jet can straighten quickly, while the keel still has to catch up.
export function helm(b, demand, brake, limit, dt) {
  const p = b.props,
    speed = Math.abs(b.v)
  const counter = b.steer * demand < 0
  const release = Math.abs(demand) < Math.abs(b.steer)
  const response = counter ? 33 : release ? 42 : 17 / Math.sqrt(p.mass)
  b.steer = damp(b.steer, demand, response, dt)
  const turn = b.steer * (b.v < 0 ? -limit : limit)
  const slide = brake * clamp((speed - 7) / 19)
  const yawRate = turn * (b.air ? 0.62 + 0.19 * b.burn : 1 + 0.31 * slide)
  const easing = b.rate * yawRate <= 0 || Math.abs(yawRate) < Math.abs(b.rate)
  b.rate = damp(b.rate, yawRate, b.air ? 9 : easing ? 38 : 23, dt)
  const yawStep = b.rate * dt
  b.yaw = angle(b.yaw + yawStep)
  // Some thrust is vectored immediately. Hydrodynamic grip increases as
  // the driver unwinds the helm. The brake lets the stern slide wider.
  const bite = b.air ? 0.05 + b.burn * 0.18 : (0.29 + 0.29 * clamp(1 - speed / 35)) * (1 - 0.65 * slide)
  const grip = b.air
    ? 0.86 + b.burn * 0.78
    : (p.grip + 2.9 * (1 - Math.abs(b.steer))) * (1 - 0.46 * slide) * (1 - 0.24 * b.wake - 0.15 * b.wash)
  const slip = angle(b.yaw - b.travel - yawStep * bite)
  b.travel = angle(b.yaw - clamp(slip * Math.exp(-dt * grip), -0.48, 0.48))
  b.skid = angle(b.yaw - b.travel)
}

// Resolve thrust, drag, planing, spray drag in turns, and
// the short neutral gate between braking and engaging the reverse bucket.
export function propel(b, throttle, brake, dt) {
  const { power, speed } = b.props
  b.throttle = damp(b.throttle, throttle, throttle > b.throttle ? 12 : 15, dt)
  b.burn = damp(b.burn, b.boost ? 1 : 0, b.boost ? 13 : 8, dt)
  if (b.air) {
    b.v += dt * (b.boost ? 5.8 : -0.64)
  } else if (b.v < 0 || b.reverse > 0.26) {
    b.v = clamp(b.v + (throttle * power + 6 - brake * 15) * dt, -10, 0)
    if (!brake || throttle) b.reverse = 0
  } else {
    const thrust = b.throttle * power * (1 + 0.83 * b.burn + 0.175 * b.draft + 0.86 * b.launch)
    const drag = power * (b.v / speed) ** 2 * (1 - 0.114 * b.draft)
    // A skidding hull drags its broadside through the water. Especially
    // with shallow fins, accelerate out of the apex instead of across it.
    const skid = b.skid ** 2
    const scrub = b.v * ((1.58 + 0.59 * b.burn) * skid + 0.029 * Math.abs(b.rate) + 1.32 * b.landingDrag)
    b.landingDrag = Math.max(0, b.landingDrag - dt * 5.7)
    const coast = (1 - b.throttle) * (1.7 + b.v * 0.084)
    const decel = brake * (25 + 0.19 * b.v)
    b.v = Math.max(0, b.v + (thrust - drag - scrub - coast - decel) * dt)
    b.reverse = b.v < 0.1 && brake > 0.4 && !throttle ? b.reverse + dt : 0
  }
  b.launch = Math.max(0, b.launch - dt * 0.78)
  b.v = clamp(b.v, -10, speed * 1.41)
}

// Buoyancy and angular springs run at the physics rate. The camera, boat,
// projected markers and water effects all consume one interpolated pose.
export function savePose(b) {
  const a = b.previous
  a.x = b.x
  a.y = b.y
  a.z = b.z
  a.yaw = b.yaw
  a.travel = b.travel
  a.roll = b.roll
  a.pitch = b.pitch
  a.rate = b.rate
  a.d = b.d
  a.v = b.v
}
export function samplePose(b, t) {
  const a = b.previous,
    o = b.view
  o.x = mix(a.x, b.x, t)
  o.y = mix(a.y, b.y, t)
  o.z = mix(a.z, b.z, t)
  o.yaw = a.yaw + angle(b.yaw - a.yaw) * t
  o.travel = a.travel + angle(b.travel - a.travel) * t
  o.roll = mix(a.roll, b.roll, t)
  o.pitch = mix(a.pitch, b.pitch, t)
  o.rate = mix(a.rate, b.rate, t)
  o.d = mix(a.d, b.d, t)
  o.v = mix(a.v, b.v, t)
  o.s = b.s
  o.steer = b.steer
  o.spool = b.spool
  o.launch = b.launch
  o.boost = b.boost
  o.burn = b.burn
  o.skid = b.skid
  o.wash = b.wash
  o.wake = b.wake
  o.draft = b.draft
  o.air = b.air
  o.ramp = b.ramp
  o.braking = b.braking
  o.retired = b.retired
  o.reset = b.reset
  o.position = b.position
  o.finish = b.finish
}
