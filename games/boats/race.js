import { angle, clamp, damp, mix, mod, performanceOf, randomSource, stock } from './catalog.js'
import { surface } from './waves.js'
import { crossWakes, leaveWake } from './wash.js'

export const STEP = 1 / 120
export const rampLength = 23,
  rampRise = 3.35,
  rampWidth = 14
export const pickupRadius = 6.7
export const distanceAlong = (d, target, length) => mod(d - target + length * 0.5, length) - length * 0.5

const pilots = ['Rossi', 'Kaito', 'Vega', 'Reyes', 'Chen', 'Silva', 'Nox', 'Blake', 'Arden', 'Kai', 'Flynn']
const paints = [1, 2, 3, 7, 6, 5, 4, 8, 0, 1, 7]
const lanes = [-13, 13, 0, -18, 18, -5, -9, 9, 4, -17, 17, -2]

function racer(build, id, course, rand, count) {
  const props = performanceOf(build)
  const row = Math.floor(id / 3)
  const player = id === count - 1
  let side = [-12, 12, 0][id % 3]
  if (player && id % 3 === 0) side = 0
  if (player && id % 3 === 1) side = 6
  const d = -9 - 13 * row - (id % 3) * 2
  const p = course.at(d, side)
  return {
    id,
    build,
    props,
    player,
    name: player ? 'You' : pilots[id],
    d,
    s: side,
    x: p.x,
    z: p.z,
    y: 0,
    yaw: p.heading,
    travel: p.heading,
    rate: 0,
    roll: 0,
    pitch: 0,
    v: 0,
    steer: 0,
    throttle: 0,
    braking: false,
    boost: false,
    fuel: props.capacity,
    boostLock: 0,
    trail: [],
    wash: 0,
    swell: 0,
    heel: 0,
    vy: 0,
    air: 0,
    ramp: 0,
    wake: 0,
    reverse: 0,
    wall: 0,
    impact: 0,
    sideVelocity: 0,
    reset: 0,
    reaction: 0.1 + rand() * 0.29,
    seed: rand() * 60,
    skill: 1 - rand() * 0.126,
    lane: lanes[id],
    burst: 1.3 + rand() * 0.8,
    finish: null,
    retired: false,
    lapTimes: [],
    lapStart: 0,
    position: id + 1,
    progress: 0,
    wrong: false,
    pickups: 0,
    jumps: 0,
    taken: course.fuel.map(() => -1),
    lap: 1,
    maximum: 0,
  }
}

export class Race {
  constructor(course, profile, seed = 913) {
    this.course = course
    this.laps = profile.laps
    this.level = profile.difficulty
    this.assist = profile.assist
    this.auto = profile.auto
    this.time = -3
    this.ticks = 0
    this.total = course.length * this.laps
    this.events = []
    const rand = randomSource(seed)
    const player = profile.builds[profile.boat]
    this.boats = Array.from({ length: profile.opponents + 1 }, (_, i) => {
      let build = { ...player }
      if (i < profile.opponents) {
        build = stock((i + 1) % 4)
        build.number = [19, 3, 62, 33, 91, 16, 28, 51, 75, 38, 45][i]
        build.paint = paints[i] === player.paint ? (paints[i] + 3) % 9 : paints[i]
        build.pattern = i % 4 === 2 ? 1 : 0
        build.fins = i % 4 === 2 ? 1 : 0
      }
      return racer(build, i, course, rand, profile.opponents + 1)
    })
    this.player = this.boats.at(-1)
    this.order = [...this.boats]
    this.contacts = new Uint16Array(this.boats.length)
    this.done = false
    this.led = 0
    this.announcedLead = profile.opponents === 0
    this.elapsed = 0
    for (const b of this.boats) this.float(b, 0.2)
  }
  emit(type, data = {}) {
    this.events.push({ type, ...data })
  }
  drain() {
    return this.events.splice(0)
  }
  resetBoat(b = this.player) {
    if (this.done || b.finish !== null) return
    const d = b.d
    b.trail.length = 0
    const lanes = [0, -10, 10, -19, 19]
    const lane =
      lanes.find(
        (s) =>
          !this.boats.some(
            (o) => o !== b && Math.abs(o.s - s) < 5 && Math.abs(distanceAlong(o.d, d, this.course.length)) < 11,
          ),
      ) ?? 0
    const p = this.course.at(d, lane)
    Object.assign(b, {
      x: p.x,
      z: p.z,
      s: lane,
      yaw: p.heading,
      travel: p.heading,
      rate: 0,
      v: 0,
      steer: 0,
      air: 0,
      ramp: 0,
      throttle: 0,
      braking: false,
      impact: 0,
      roll: 0,
      pitch: 0,
      vy: 0,
      wash: 0,
      swell: 0,
      heel: 0,
      reverse: 0,
      sideVelocity: 0,
      wrong: false,
      reset: 1,
      wake: 0,
      boost: false,
      wall: 0,
    })
    this.float(b, 0.2)
    if (b.player) this.emit('reset')
  }
  guide(b, side, look) {
    const p = this.course.at(b.d + look, side)
    const aim = Math.atan2(p.x - b.x, b.z - p.z)
    const delta = angle(aim - b.yaw)
    // Steering toward a moving point ahead follows the shape of the turn.
    // Feed-forward offsets the time the keel needs to arrest lateral slip.
    return delta * clamp((2 * b.v) / look, 1.87, 3.5) + p.curve * b.v * 0.36
  }
  pilot(b) {
    const c = this.course,
      l = c.length,
      v = b.v
    if (this.time < b.reaction) return { steer: 0, gas: 0, brake: 0, boost: false }
    const look = clamp(v * 0.76, 21, 54)
    const near = c.at(b.d + look),
      far = c.at(b.d + look + 36),
      here = c.at(b.d)
    const bend = Math.max(Math.abs(here.curve), Math.abs(near.curve), Math.abs(far.curve) * 0.8)
    const phase = b.d * 0.005 + b.seed
    let side = clamp(b.lane * 0.76 + Math.sin(phase) * 5.1 + near.curve * 410, -c.width * 0.62, c.width * 0.62)
    const aggressive = this.level > 0
    for (const group of [c.fuel, c.ramps]) {
      const idx = group.findIndex((f) => {
        const dist = distanceAlong(f.d, b.d, l)
        return dist > 0 && dist < 115
      })
      if (idx === -1) continue
      const obj = group[idx]
      if (obj.type === 'ramp' ? (b.id + idx) % 3 !== 0 : b.fuel > 80 || !aggressive) continue
      if (Math.abs(obj.s - b.s) < 20) side = mix(side, obj.s, clamp((125 - distanceAlong(obj.d, b.d, l)) / 55))
    }
    // Follow a slipstream at distance and then fan out to overtake.
    let avoid = 0
    for (const other of this.boats) {
      if (other === b || other.finish !== null) continue
      const gap = distanceAlong(other.d, b.d, l)
      if (gap < -6 || gap > 37 || Math.abs(b.s - other.s) > 10) continue
      const sign = b.s - other.s || (b.id % 2 ? 1 : -1)
      avoid += Math.sign(sign) * clamp((37 - gap) / 24) * 11
    }
    side = mix(b.lane, clamp(side + avoid, -near.width * 0.68, near.width * 0.68), clamp((b.d - 5) / 113))
    const steer = clamp(this.guide(b, side, look) / this.turnLimit(b), -1, 1)
    const catchup = clamp((this.player.d - b.d) * 0.00047, -0.05, 0.067)
    const cruise = b.props.speed * ([0.775, 0.907, 1.024][this.level] + catchup) * b.skill
    const corner = (b.props.steering * [0.57, 0.71, 0.88][this.level]) / Math.max(0.0001, bend)
    const target = Math.min(cruise, corner) * clamp(1 - Math.abs(b.s) * 0.003, 0.86, 1)
    const canBoost = bend < 0.0085 && Math.abs(steer) < 0.54 && this.time > 2.6 && this.level > 0
    const boost = canBoost && (mod(this.time + b.seed, this.level === 1 ? 12 : 7.5) < b.burst || this.total - b.d < 175)
    return { steer, gas: boost ? 1 : clamp(0.71 + (target - v) * 0.24), brake: clamp((v - corner - 4) * 0.077), boost }
  }
  turnLimit(b) {
    const v = Math.abs(b.v)
    return b.props.steering * (0.28 + 0.72 * clamp(v / 13)) * (1.17 - 0.23 * clamp(v / 72))
  }
  move(b, input, dt) {
    const prev = b.d,
      c = this.course,
      p = c.at(prev),
      speed = Math.abs(b.v)
    const oldBoost = b.boost,
      airborne = b.air > 0
    const oldYaw = b.yaw
    b.impact = Math.max(0, b.impact - dt)
    b.reset = Math.max(0, b.reset - dt)
    b.boostLock = Math.max(0, b.boostLock - dt)
    b.boost = !!input.boost && b.fuel > 0 && b.boostLock === 0 && b.v >= 0
    if (b.boost) {
      b.fuel = Math.max(0, b.fuel - dt * 16.8)
      if (b.fuel === 0) b.boostLock = 0.5
      if (!oldBoost && b.player) this.emit('boost')
    }
    const brake = clamp(input.brake || 0)
    b.braking = brake > 0.25
    const throttle = b.boost ? 1 : this.auto && b.player && !brake ? 1 : clamp(input.gas || 0)
    b.throttle = damp(b.throttle, throttle, 9, dt)
    const manual = clamp(input.steer || 0, -1, 1)
    const limit = this.turnLimit(b)
    let steer = manual
    if (b.player && this.assist && b.v > 3) {
      const look = clamp(b.v * 0.74, 22, 56)
      const pull = clamp((Math.abs(b.s) / p.width - 0.22) * 1.4)
      const follow = b.s * (1 - 0.9 * pull)
      const aim = this.guide(b, follow, look)
      const weight = this.assist === 2 ? 0.98 : 0.21 + 0.43 * pull
      const aid = clamp(aim / limit, -1, 1)
      steer = clamp(manual + aid * weight * (1 - 0.93 * Math.abs(manual)), -1, 1)
    }
    b.steer = damp(b.steer, steer, 10.9, dt)
    const direction = b.v < 0 ? -1 : 1
    const rate = limit * b.steer * direction * (brake > 0 ? 1.15 : 1) * (airborne ? 0.46 : 1)
    b.rate = damp(b.rate, rate, airborne ? 3 : 10, dt)
    b.yaw = angle(oldYaw + b.rate * dt)
    const slip = angle(b.yaw - b.travel)
    const grip = (airborne ? 1.25 : b.props.grip) * (1 - 0.38 * brake) * (1 - 0.13 * b.wake - 0.1 * b.wash)
    b.travel = angle(b.travel + slip * (1 - Math.exp(-dt * grip)))
    // Thrust against quadratic hydrodynamic drag. Hard cranking bleeds
    // energy in proportion to the angle between hull and velocity.
    const power = b.props.power
    const thrust = b.throttle * power * (b.boost ? 1.83 : 1)
    const drag = power * (speed / b.props.speed) ** 2
    const scrubbing = clamp(Math.abs(slip), 0, 0.62) ** 2 * speed * 1.48
    const coast = (1 - b.throttle) * (1.7 + speed * 0.084)
    if (airborne) b.v += dt * (b.boost ? 3.8 : -0.52)
    else {
      if (b.v >= 0) {
        b.v = Math.max(0, b.v + (thrust - drag - scrubbing - coast - brake * 28) * dt)
        if (b.v < 0.1 && brake > 0.3) b.reverse += dt
        else b.reverse = 0
      }
      if (b.v < 0 || b.reverse > 0.26) b.v = clamp(b.v + (throttle * power + 6 - brake * 15) * dt, -10, 0)
    }
    b.v = clamp(b.v, -10, b.props.speed * 1.39)
    b.sideVelocity *= Math.exp(-dt * 4.7)
    b.x += (Math.sin(b.travel) * b.v + Math.cos(p.heading) * b.sideVelocity) * dt
    b.z += (-Math.cos(b.travel) * b.v + Math.sin(p.heading) * b.sideVelocity) * dt
    const q = c.nearest(b.x, b.z, prev)
    b.d = q.d
    b.s = q.lateral
    this.banks(b, q, dt)
    b.wrong = direction * Math.cos(b.travel - q.heading) < -0.16 && speed > 3
    if (b.wall > 2.25 || (!b.player && b.wrong)) this.resetBoat(b)
    this.items(b, prev)
    this.float(b, dt)
    b.maximum = Math.max(b.maximum, b.v)
    b.progress = Math.max(b.progress, b.d)
    const line = (b.lapTimes.length + 1) * c.length
    if (b.d >= line) {
      const at = this.time + dt * clamp((line - prev) / Math.max(0.00001, b.d - prev))
      b.lapTimes.push(at - b.lapStart)
      b.lapStart = at
      if (b.lapTimes.length === this.laps) b.finish = at
      else {
        b.lap++
        if (b.player) this.emit('lap', { lap: b.lap })
      }
    }
  }
  // Boats continue through the gantry after their time is locked. Retire
  // them only once they have cleared the finish and the player's view.
  coast(b, dt) {
    if (b.retired) return
    const since = this.time - (b.finish ?? this.player.finish)
    b.throttle = 0
    b.boost = false
    b.braking = since < 1.6
    if (since > 8 || (since > 2.9 && Math.hypot(this.player.x - b.x, this.player.z - b.z) > 155)) {
      b.retired = true
      return
    }
    b.v = damp(b.v, 17, 1.02, dt)
    b.d += b.v * dt
    const side = (Math.sign(b.s) || 1) * (this.course.width - 6 - (b.id % 3) * 5)
    if (!this.done) b.s = damp(b.s, side, 0.66, dt)
    const q = this.course.at(b.d, b.s)
    b.x = q.x
    b.z = q.z
    b.yaw = b.travel = angle(b.yaw + angle(q.heading - b.yaw) * (1 - Math.exp(-dt * 7)))
    b.rate = q.curve * b.v
    this.float(b, dt)
  }
  // Let the fleet glide through the finish shot with the clock, personal
  // bests, remaining distances and order already locked at the flag.
  runOut() {
    if (!this.done) return
    this.ticks++
    this.time += STEP
    for (const b of this.boats) {
      this.coast(b, STEP)
      if (this.ticks % 4 === 1) leaveWake(b, this.time)
    }
  }
  banks(b, p, dt) {
    const edge = p.width - 2.25
    if (Math.abs(b.s) < edge) {
      b.wall = 0
      return
    }
    const dir = Math.sign(b.s)
    const excess = b.s - dir * edge
    b.x -= Math.cos(p.heading) * excess
    b.z -= Math.sin(p.heading) * excess
    b.s = edge * dir
    b.wall += dt
    const normalSpeed = Math.sin(b.travel - p.heading) * b.v * dir
    if (normalSpeed < 0.001) return
    if (b.impact === 0) {
      b.v *= clamp(0.89 - normalSpeed * 0.007, 0.49, 0.91)
      b.sideVelocity = -dir * clamp(normalSpeed * 0.58 + 2, 2, 19)
      if (b.player) this.emit('hit', { amount: clamp(normalSpeed / 37, 0.23, 1), dir })
      b.impact = 0.42
    }
    const inward = b.v < 0 ? dir : -dir
    b.travel = angle(p.heading + inward * 0.095)
    b.yaw = angle(p.heading + inward * 0.16)
    b.rate *= 0.28
  }
  items(b, old) {
    const c = this.course,
      l = c.length
    for (let i = 0; i < c.fuel.length; i++) {
      const f = c.fuel[i],
        lap = Math.round((b.d - f.d) / l)
      if (b.taken[i] === lap || b.fuel > b.props.capacity - 0.2 || (b.air && b.y > 5.7)) continue
      if ((b.x - f.x) ** 2 + (b.z - f.z) ** 2 > pickupRadius ** 2) continue
      b.taken[i] = lap
      const amount = Math.min(38, b.props.capacity - b.fuel)
      b.fuel += amount
      b.pickups++
      if (b.player) this.emit('fuel', { amount })
    }
    if (b.air > 0) return
    const last = b.ramp
    b.ramp = 0
    for (const f of c.ramps) {
      const d = distanceAlong(b.d, f.d, l)
      if (d < -rampLength - 4 || d > 4) continue
      const dx = b.x - f.x,
        dz = b.z - f.z
      const side = dx * Math.cos(f.heading) + dz * Math.sin(f.heading)
      const forward = dx * Math.sin(f.heading) - dz * Math.cos(f.heading)
      if (Math.abs(side) > rampWidth * 0.56 || forward < -rampLength || forward > 0) continue
      b.ramp = clamp(1 + forward / rampLength)
      break
    }
    if (last > 0 && !b.ramp) {
      b.air = STEP
      b.vy = last > 0.86 && b.d > old ? Math.max(0, b.v * 0.136 + 1.72) : 0
      if (b.vy > 4) {
        b.jumps++
        if (b.player) this.emit('jump')
      }
    }
  }
  float(b, dt) {
    const t = this.time,
      chop = this.course.def.chop
    const sx = Math.sin(b.yaw),
      cz = Math.cos(b.yaw)
    const front = surface(b.x + sx * 3, b.z - cz * 3, t, chop),
      aft = surface(b.x - sx * 3, b.z + cz * 3, t, chop)
    const r = surface(b.x + cz * 1.8, b.z + sx * 1.8, t, chop)
    const l = surface(b.x - cz * 1.8, b.z - sx * 1.8, t, chop)
    const speed = clamp(b.v / 65)
    const heave = (r + l + front + aft) / 4
    const lift = 0.135 * speed - 0.055 + 0.042 * b.throttle
    const water = heave + lift + b.swell
    let pitch = ((front - aft) / 6) * (1 - 0.51 * speed) + 0.026 * speed + 0.045 * b.throttle + (b.boost ? 0.034 : 0)
    let roll = ((r - l) / 3.6) * 0.62 - b.rate * speed * 0.22 + b.heel
    if (b.air > 0) {
      b.air += dt
      b.vy -= 19.8 * dt
      b.y += b.vy * dt
      pitch = clamp(b.vy * 0.017, -0.171, 0.27)
      roll = b.steer * -0.149
      if (b.y <= water && b.vy < 0) {
        if (b.player && b.air > 0.19) this.emit('land', { amount: clamp(-b.vy / 14), duration: b.air })
        b.y = water
        b.wake = clamp(-b.vy * 0.07)
        b.air = 0
        b.vy = 0
      }
    } else if (b.ramp) {
      b.y = mix(water, 0.12 + rampRise, b.ramp)
      pitch += 0.15
      roll *= 0.25
    } else {
      const bounce = b.wake * Math.sin((1 - b.wake) * 8) * 0.21
      b.y = damp(b.y, water + bounce, 19, dt)
      pitch += bounce * 0.23
    }
    b.wake = Math.max(0, b.wake - dt * 1.9)
    b.pitch = damp(b.pitch, pitch, 12, dt)
    b.roll = damp(b.roll, roll, 9, dt)
  }
  collide(a, b) {
    if (Math.abs(a.y - b.y) > 1.6 || a.reset > 0 || b.reset > 0 || a.finish !== null || b.finish !== null) return
    const dx = b.x - a.x,
      dz = b.z - a.z
    if (dx * dx + dz * dz > 115) {
      this.contacts[a.id] &= ~(1 << b.id)
      return
    }
    const x = Math.cos(a.yaw),
      z = Math.sin(a.yaw)
    const side = dx * x + dz * z,
      along = dx * z - dz * x
    const reach = 3.72 + Math.abs(Math.sin(a.yaw - b.yaw)) * 1.5
    const r = Math.sqrt((side / reach) ** 2 + (along / 8.28) ** 2)
    if (r >= 1) return
    const m = a.props.mass / (a.props.mass + b.props.mass)
    const s = (Math.sign(side) || 1) * (1 - r) * reach * 0.88
    const f = along * (1 - r) * 0.65
    const ux = x * s + z * f,
      uz = z * s - x * f
    a.x -= ux * (1 - m)
    a.z -= uz * (1 - m)
    b.x += ux * m
    b.z += uz * m
    if (this.contacts[a.id] & (1 << b.id)) return
    this.contacts[a.id] |= 1 << b.id
    const impulse = Math.abs(a.v - b.v) + Math.abs(Math.sin(a.travel - b.travel)) * 14
    const push = (Math.sign(side) || 1) * clamp(6 + impulse * 0.5, 5, 18)
    a.sideVelocity -= push * (1 - m)
    b.sideVelocity += push * m
    const difference = a.v - b.v
    a.v -= difference * 0.36 * (1 - m)
    b.v += difference * 0.36 * m
    if (a.impact || b.impact) return
    a.impact = b.impact = 0.42
    if ((a.player || b.player) && impulse > 2.25)
      this.emit('hit', { amount: clamp(0.2 + impulse / 40), dir: Math.sign(push) * (a.player ? 1 : -1) })
  }
  step(input = {}) {
    if (this.done) return
    this.time = (this.ticks++ - 360) * STEP
    if (this.time < 0) {
      if ((this.ticks - 1) % 120 === 0) this.emit('count', { n: Math.ceil(-this.time) })
      for (const b of this.boats) this.float(b, STEP)
      return
    }
    if (this.ticks === 361) this.emit('count', { n: 0 })
    for (const b of this.boats) {
      if (b.finish !== null) {
        this.coast(b, STEP)
        continue
      }
      crossWakes(b, this.boats, this.time, STEP)
      this.move(b, b.player ? input : this.pilot(b), STEP)
    }
    for (let j = 1; j < this.boats.length; j++) for (let i = 0; i < j; i++) this.collide(this.boats[i], this.boats[j])
    if (this.ticks % 4 === 1) for (const b of this.boats) leaveWake(b, this.time)
    this.order.sort((a, b) =>
      a.finish !== null || b.finish !== null ? (a.finish ?? Infinity) - (b.finish ?? Infinity) : b.d - a.d,
    )
    this.order.forEach((b, i) => {
      b.position = i + 1
    })
    if (!this.announcedLead && this.time > 3.6 && this.total - this.player.d > 195) {
      this.led = this.player.position === 1 ? this.led + STEP : 0
      if (this.led > 0.96) {
        this.announcedLead = true
        this.emit('lead')
      }
    }
    this.elapsed = this.time + STEP
    if (this.player.finish !== null) {
      this.done = true
      for (const b of this.boats) b.atFlag = b.d
      this.elapsed = this.player.finish
      this.emit('finish', { position: this.player.position, trial: this.trial })
    }
  }
}
