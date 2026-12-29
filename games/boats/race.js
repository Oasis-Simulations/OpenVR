import { angle, clamp, damp, mix, mod, performanceOf, randomSource, stock } from './catalog.js'
import { canJump, helm, jumpCost, propel, samplePose, savePose } from './handling.js'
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

export function rivalBuild(i, playerPaint) {
  const build = stock((i + 1) % 4)
  build.number = [19, 3, 62, 33, 91, 16, 28, 51, 75, 38, 45][i]
  build.paint = paints[i] === playerPaint ? (paints[i] + 3) % 9 : paints[i]
  build.pattern = i % 4 === 2 ? 1 : 0
  build.fins = i % 4 === 2 ? 1 : 0
  return build
}

function racer(build, id, course, rand, count) {
  const props = performanceOf(build)
  const row = Math.floor(id / 3)
  const player = id === count - 1
  let side = [-12, 12, 0][id % 3]
  if (player && id % 3 === 0) side = 0
  if (player && id % 3 === 1) side = 6
  const d = -9 - 13 * row - (id % 3) * 2
  const p = course.at(d, side)
  const trail = [],
    taken = course.fuel.map(() => -1)
  const name = player ? 'You' : pilots[id]
  return {
    previous: {},
    view: { player, props, build, id, name, trail, taken },
    track: {},
    aim: {},
    near: {},
    far: {},
    control: { steer: 0, gas: 0, brake: 0, boost: false },
    id,
    build,
    props,
    player,
    name,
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
    burn: 0,
    skid: 0,
    draft: 0,
    draftHold: 0,
    jumpHeld: false,
    jumpLock: 0,
    heaveSpeed: 0,
    pitchSpeed: 0,
    rollSpeed: 0,
    bankCooldown: 0,
    rebound: 0,
    fuel: props.capacity,
    boostLock: 0,
    trail,
    wash: 0,
    swell: 0,
    heel: 0,
    vy: 0,
    air: 0,
    ramp: 0,
    rampSide: 0,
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
    taken,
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
      const build = i < profile.opponents ? rivalBuild(i, player.paint) : { ...player }
      return racer(build, i, course, rand, profile.opponents + 1)
    })
    this.player = this.boats.at(-1)
    this.order = [...this.boats]
    this.contacts = new Uint16Array(this.boats.length)
    this.done = false
    this.led = 0
    this.announcedLead = profile.opponents === 0
    this.elapsed = 0
    this.views = this.boats.map((b) => b.view)
    this.view = this.player.view
    for (const b of this.boats) {
      this.float(b, 0.2)
      savePose(b)
    }
    this.sample(1)
  }
  sample(alpha) {
    const t = clamp(alpha)
    this.renderTime = this.time - (this.ticks > 1 ? STEP * (1 - t) : 0)
    for (const b of this.boats) samplePose(b, t)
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
      rampSide: 0,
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
      burn: 0,
      skid: 0,
      draft: 0,
      draftHold: 0,
      jumpHeld: false,
      jumpLock: 0,
      heaveSpeed: 0,
      pitchSpeed: 0,
      rollSpeed: 0,
      bankCooldown: 0,
      rebound: 0,
      wall: 0,
    })
    this.contacts[b.id] = 0
    for (let i = 0; i < b.id; i++) this.contacts[i] &= ~(1 << b.id)
    b.boostLock = 0
    this.float(b, 0.2)
    savePose(b)
    samplePose(b, 1)
    if (b.player) this.emit('reset')
  }
  guide(b, side, look) {
    const p = this.course.at(b.d + look, side, b.aim)
    const aim = Math.atan2(p.x - b.x, b.z - p.z)
    const delta = angle(aim - b.yaw)
    // Steering toward a moving point ahead follows the shape of the turn.
    // Feed-forward offsets the time the keel needs to arrest lateral slip.
    return delta * clamp((2 * b.v) / look, 1.87, 3.5) + p.curve * b.v * 0.25
  }
  pilot(b) {
    // Stagger perception across the field at 24 Hz. The helm, drive and
    // collision response still integrate for every pilot at 120 Hz.
    const input = b.control
    if (this.time < b.reaction || (this.ticks + b.id) % 5) return input
    const c = this.course,
      l = c.length,
      v = b.v
    const look = clamp(v * 0.77, 21, 56)
    const near = c.at(b.d + look, 0, b.near),
      far = c.at(b.d + look + 36, 0, b.far)
    const bend = Math.max(Math.abs(b.track.curve || 0), Math.abs(near.curve), Math.abs(far.curve) * 0.8)
    const phase = b.d * 0.005 + b.seed
    let side = clamp(b.lane * 0.74 + Math.sin(phase) * 4.3 + near.curve * 465, -c.width * 0.62, c.width * 0.62)
    for (let k = 0; k < 2; k++) {
      if (!k && (b.fuel > 78 || !this.level)) continue
      const fixtures = k ? c.ramps : c.fuel
      for (let i = 0; i < fixtures.length; i++) {
        const f = fixtures[i]
        const dist = distanceAlong(f.d, b.d, l)
        if (dist <= 0 || dist > 115 || (k && (b.id + i) % 3 !== 0)) continue
        if (Math.abs(f.s - b.s) < 20) side = mix(side, f.s, clamp((125 - dist) / 55))
        break
      }
    }
    // Pick one tow, then commit to a passing side. Keep clear of a
    // parallel hull even if both pilots are chasing the same pickup.
    let avoid = 0,
      tow = 72,
      line = side
    for (const other of this.boats) {
      if (other === b || other.finish !== null) continue
      const gap = distanceAlong(other.d, b.d, l)
      const offset = b.s - other.s
      if (gap < -7 || gap > tow || Math.abs(offset) > 13) continue
      if (gap > 29) {
        if (this.level && v > 30 && other.v > v - 3) {
          line = other.s
          tow = gap
        }
      } else {
        const sign = Math.abs(offset) > 0.6 ? Math.sign(offset) : b.id < other.id ? -1 : 1
        avoid += sign * clamp((29 - gap) / 17) * clamp((12 - Math.abs(offset)) / 6) * 12
      }
    }
    if (tow < 72 && !avoid) side = mix(side, line, 0.66)
    side = mix(b.lane, clamp(side + avoid, -near.width * 0.68, near.width * 0.68), clamp((b.d - 5) / 113))
    const steer = clamp(this.guide(b, side, look) / this.turnLimit(b), -1, 1)
    const gap = this.player.d - b.d
    const pace = clamp(gap * 0.00053, -0.034, 0.065) * clamp((this.total - b.d - 100) / 290)
    const cruise = b.props.speed * ([0.805, 0.954, 1.04][this.level] + pace) * (0.32 + 0.68 * b.skill)
    const corner = (b.props.steering * [0.64, 0.78, 0.89][this.level]) / Math.max(0.0001, bend)
    const target = Math.min(cruise * (1 + b.draft * 0.11), corner) * clamp(1 - Math.abs(b.s) * 0.0014, 0.9, 1)
    const pro = this.level === 2
    const canBoost =
      this.level > 0 && b.fuel > 0 && bend < (pro ? 0.012 : 0.009) && Math.abs(steer) < (pro ? 0.74 : 0.54)
    const attack = gap > (pro ? 24 : 91) && (pro || b.skill > 0.935)
    const burst = mod(this.time + b.seed, pro ? 6.8 : 11) < b.burst * (pro ? 1.4 : 1)
    const launch = pro && this.time < 3.8 && b.id % 3 === 1
    input.boost = canBoost && this.time > (pro ? 1.1 : 1.65) && (launch || burst || attack || this.total - b.d < 175)
    input.steer = steer
    input.gas = input.boost ? 1 : clamp(0.85 + (target - v) * 0.19)
    input.brake = clamp((v - corner - 3) * 0.057)
    return input
  }
  turnLimit(b) {
    const v = Math.abs(b.v)
    return b.props.steering * (0.28 + 0.72 * clamp(v / 13)) * (1.17 - 0.23 * clamp(v / 72))
  }
  move(b, input, dt) {
    const prev = b.d,
      c = this.course,
      p = b.track.d === prev ? b.track : c.at(prev, 0, b.track),
      speed = Math.abs(b.v)
    const oldBoost = b.boost,
      brake = clamp(input.brake || 0)
    b.braking = brake > 0.18
    b.impact = Math.max(0, b.impact - dt)
    b.bankCooldown = Math.max(0, b.bankCooldown - dt)
    b.reset = Math.max(0, b.reset - dt)
    b.boostLock = Math.max(0, b.boostLock - dt)
    b.jumpLock = Math.max(0, b.jumpLock - dt)
    if (input.jump && !b.jumpHeld && canJump(b)) {
      b.fuel -= jumpCost
      b.air = dt
      // A primed jet or a passing crest gives the bow a little more
      // clearance to carry a clean jump across another hull.
      b.vy = 7.77 + clamp(b.v / 75) * 3.26 + b.burn * 1.28 + b.wash * 1.4
      b.jumpLock = 1.6
      b.jumps++
      if (b.player) this.emit('jump', { manual: true })
    } else if (input.jump && !b.jumpHeld && b.player && !b.air && !b.ramp)
      this.emit('jumpDenied', {
        reason:
          b.fuel < jumpCost
            ? 'Need ' + jumpCost + ' L to jump'
            : b.jumpLock > 0
              ? 'Jump recharging'
              : b.braking
                ? 'Release brake to jump'
                : 'Build speed to jump',
      })
    b.jumpHeld = !!input.jump
    b.boost = !!input.boost && b.fuel > 0 && b.boostLock === 0 && b.v >= 0 && !b.braking
    if (b.boost) {
      b.fuel = Math.max(0, b.fuel - dt * 16.8)
      if (b.fuel === 0) b.boostLock = 0.5
      if (!oldBoost && b.player) this.emit('boost')
    }
    const gas = ((this.auto && b.player) || input.boost) && !brake ? 1 : clamp(input.gas || 0)
    const manual = clamp(input.steer || 0, -1, 1)
    const limit = this.turnLimit(b)
    let steer = manual
    if (b.player && this.assist && b.v > 3) {
      const look = clamp(b.v * 0.76, 22, 58)
      const drift = Math.sin(b.travel - p.heading) * b.v
      const risk = Math.abs(b.s + drift * 0.38) / p.width
      const pull = clamp((risk - 0.32) * 1.65)
      let follow = b.s * (1 - 0.8 * pull)
      if (this.assist === 2 && !b.ramp && !b.air) {
        for (const f of c.ramps) {
          const gap = distanceAlong(f.d, b.d, c.length)
          if (gap > rampLength && gap < 116 && Math.abs(f.s - b.s) < 9) {
            follow = mix(follow, f.s, clamp((116 - gap) / 35))
            break
          }
        }
      }
      const aid = clamp(this.guide(b, follow, look) / limit, -1, 1)
      // Light assist reads ahead toward the bank, then lets go the moment
      // the player turns. Full assist can also trace the bends on its own.
      const weight = this.assist === 2 ? 1 : 0.46 + 0.53 * pull
      steer = clamp(manual + aid * weight * (1 - Math.abs(manual)), -1, 1)
    }
    const direction = b.v < 0 ? -1 : 1
    helm(b, steer, brake, limit, dt)
    propel(b, b.boost ? 1 : gas * (1 - brake * 0.68), brake, dt)
    b.sideVelocity *= Math.exp(-dt * 4.6)
    b.x += (Math.sin(b.travel) * b.v + Math.cos(p.heading) * b.sideVelocity) * dt
    b.z += (-Math.cos(b.travel) * b.v + Math.sin(p.heading) * b.sideVelocity) * dt
    // In one step the fastest hull moves less than a metre. Even on an
    // inside lane we only need the neighbouring segments around prev.
    const q = c.nearest(b.x, b.z, prev, b.track, 3)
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
    b.burn = damp(b.burn, 0, 8, dt)
    b.draft = damp(b.draft, 0, 6, dt)
    const q = this.course.at(b.d, b.s, b.track)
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
      savePose(b)
      this.coast(b, STEP)
      if (this.ticks % 4 === 1) leaveWake(b, this.time)
    }
  }
  banks(b, p, dt) {
    const edge = p.width - 2.25
    const dir = Math.sign(b.s)
    const depth = Math.abs(b.s) - edge
    if (depth >= 0) {
      b.x -= Math.cos(p.heading) * depth * dir
      b.z -= Math.sin(p.heading) * depth * dir
      b.s = edge * dir
      b.wall += dt
      const normal = Math.sin(b.travel - p.heading) * b.v * dir + b.sideVelocity * dir
      if (normal > 0 && !b.bankCooldown) {
        // A scrape preserves the tangent speed. A T-bone absorbs much
        // more energy, with a capped impulse back into the water.
        b.v *= clamp(1 - (normal / (Math.abs(b.v) + 3)) ** 2 * 0.62, 0.43, 1)
        b.sideVelocity = -dir * clamp(1.8 + normal * 0.46, 2, 17)
        b.rollSpeed -= dir * clamp(normal / 14, 0.18, 2.2)
        b.bankCooldown = 0.42
        b.rebound = dir
        if (b.player && normal > 2.5) this.emit('hit', { amount: clamp(normal / 38, 0.18, 1), dir })
      }
    } else b.wall = 0
    if (b.bankCooldown > 0.13 && b.rebound === dir) {
      // Rotate into the slide over several ticks, never snap the bow to
      // the track tangent. Turn away at any time to exit the contact.
      const sign = (b.v < 0 ? -1 : 1) * dir
      const forward = Math.cos(b.travel - p.heading) >= 0 ? 1 : -1
      const target = p.heading + (forward < 0 ? Math.PI : 0) - sign * forward * 0.17
      const rate = dt * (2.5 + b.bankCooldown * 4.8)
      const corrective = (a) => clamp(angle(a - target) * sign * forward * 14 * dt, 0, rate) * sign * forward
      b.yaw = angle(b.yaw - corrective(b.yaw))
      b.travel = angle(b.travel - corrective(b.travel))
      if (b.rate * sign * forward > 0) b.rate *= Math.exp(-dt * 22)
      b.skid = angle(b.yaw - b.travel)
    }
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
      if (b.player) this.emit('fuel', { amount, x: f.x, z: f.z })
    }
    if (b.air > 0) return
    const last = b.ramp,
      half = rampWidth * 0.5
    let lift = 0
    b.ramp = 0
    for (const f of c.ramps) {
      const d = distanceAlong(b.d, f.d, l)
      if (d < -rampLength - 4 || d > 4) continue
      const dx = b.x - f.x,
        dz = b.z - f.z
      const side = dx * Math.cos(f.heading) + dz * Math.sin(f.heading)
      const forward = dx * Math.sin(f.heading) - dz * Math.cos(f.heading)
      if (forward < -rampLength || Math.abs(side) > half + 1.7) continue
      const offset = Math.abs(side)
      if (forward > 0) {
        if (last > 0.86 && b.d > old && offset <= half) {
          const alignment = clamp(Math.cos(b.travel - f.heading))
          const support = clamp((half - offset) / 2.15)
          lift = alignment * (0.45 + 0.55 * support)
        }
        continue
      }
      const height = clamp(1 + forward / rampLength)
      // A hull needs support under its centre. Contact from the side
      // glances off the rail instead of popping up onto the high lip.
      if (offset > half || (!last && (height > 0.14 || b.d < old))) {
        if (!last && height > 0.11 && offset > half - 1.7) {
          const dir = Math.sign(side)
          const nudge = dir * Math.min(0.105, half + 1.7 - offset)
          b.x += Math.cos(f.heading) * nudge
          b.z += Math.sin(f.heading) * nudge
          if (b.sideVelocity * dir < 1.9) b.sideVelocity = dir * 1.9
        }
        continue
      }
      b.ramp = height
      b.rampSide = Math.sign(side) * clamp((offset - half + 2.15) / 2.15)
      break
    }
    if (last > 0 && !b.ramp) {
      b.air = STEP
      b.vy = Math.max(0, b.v * 0.144 + 1.72 + 0.95 * b.burn) * lift
      b.rampSide = 0
      if (b.vy > 4) {
        b.jumps++
        if (b.player) this.emit('jump')
      }
    }
  }
  float(b, dt) {
    const t = this.time,
      chop = this.course.def.chop,
      cascades = this.course.cascades
    const sx = Math.sin(b.yaw),
      cz = Math.cos(b.yaw)
    const front = surface(b.x + sx * 3, b.z - cz * 3, t, chop, cascades),
      aft = surface(b.x - sx * 3, b.z + cz * 3, t, chop, cascades)
    const r = surface(b.x + cz * 1.8, b.z + sx * 1.8, t, chop, cascades)
    const l = surface(b.x - cz * 1.8, b.z - sx * 1.8, t, chop, cascades)
    const speed = clamp(b.v / 65)
    const heave = (r + l + front + aft) / 4
    const lift = 0.15 * speed - 0.056 + 0.037 * b.throttle
    const water = heave + lift + b.swell
    const mass = b.props.mass
    let pitch = ((front - aft) / 6) * (1 - 0.49 * speed) + 0.018 * speed + 0.041 * b.throttle + 0.032 * b.burn
    let roll = ((r - l) / 3.6) * 0.69 - b.rate * speed * 0.215 + b.heel - 0.13 * b.skid
    if (dt > 0.1) {
      // Seed the springs at rest on the first frame or after a recovery.
      b.y = water
      b.pitch = pitch
      b.roll = roll
      return
    }
    if (b.air > 0) {
      b.air += dt
      b.vy -= 19.8 * dt
      b.y += b.vy * dt
      pitch = clamp(b.vy * 0.018 + b.burn * 0.026, -0.175, 0.27)
      roll = b.steer * -0.182
      if (b.y <= water && b.vy < 0) {
        if (b.player && b.air > 0.19) this.emit('land', { amount: clamp(-b.vy / 14), duration: b.air })
        b.y = water
        b.wake = clamp(-b.vy * 0.073)
        b.heaveSpeed = b.vy * 0.52
        b.pitchSpeed += 2.1 * b.wake
        b.air = b.vy = 0
      }
    } else if (b.ramp) {
      const contact = clamp(5 * b.ramp)
      b.y = mix(water, 0.55 + rampRise * b.ramp, contact)
      b.heaveSpeed = 0
      pitch = mix(pitch, Math.atan2(rampRise, rampLength) + 0.024, contact)
      roll = roll * 0.22 - b.rampSide * 0.17
    } else {
      // Spring-damper buoyancy. A landing retains part of its downward
      // velocity and compresses before the hull returns to planing height.
      b.heaveSpeed += (((water - b.y) * 540) / mass - (b.heaveSpeed * (31 - b.wake * 11)) / Math.sqrt(mass)) * dt
      b.y += b.heaveSpeed * dt
      pitch -= b.braking ? 0.051 * speed : 0
      pitch += b.wake * 0.045
    }
    b.wake = Math.max(0, b.wake - dt * 1.92)
    b.pitchSpeed += (((pitch - b.pitch) * 321) / mass - b.pitchSpeed * 25) * dt
    b.rollSpeed += (((roll - b.roll) * 226) / mass - b.rollSpeed * 20) * dt
    b.pitch += b.pitchSpeed * dt
    b.roll += b.rollSpeed * dt
  }
  collide(a, b) {
    const dx = b.x - a.x,
      dz = b.z - a.z
    const bit = 1 << b.id
    if (dx * dx + dz * dz > 115 || Math.abs(a.y - b.y) > 1.6) {
      this.contacts[a.id] &= ~bit
      return
    }
    if (a.reset > 0 || b.reset > 0 || a.finish !== null || b.finish !== null) return
    // Resolve the two waterlines about their shared axis, so the length
    // and direction of a contact are independent of grid order.
    const angleGap = angle(b.yaw - a.yaw)
    const axis = a.yaw + (Math.abs(angleGap) > Math.PI / 2 ? angleGap - Math.sign(angleGap) * Math.PI : angleGap) / 2
    const x = Math.cos(axis),
      z = Math.sin(axis)
    const side = dx * x + dz * z,
      along = dx * z - dz * x
    const reach = 3.83 + Math.abs(Math.sin(angleGap)) * 2.32
    const size = 8.22 - (reach - 3.83) * 0.72
    const depth = Math.sqrt((side / reach) ** 2 + (along / size) ** 2)
    if (depth >= 1) return
    const lateral = side / (reach * reach),
      fore = along / (size * size)
    const scale = Math.sqrt(lateral * lateral + fore * fore)
    const nx = scale ? (x * lateral + z * fore) / scale : x
    const nz = scale ? (z * lateral - x * fore) / scale : z
    const m = a.props.mass / (a.props.mass + b.props.mass)
    const push = Math.min(1.12, (1 - depth) * (scale ? depth / scale : reach) * 0.8)
    a.x -= nx * push * (1 - m)
    a.z -= nz * push * (1 - m)
    b.x += nx * push * m
    b.z += nz * push * m
    if (this.contacts[a.id] & bit) return
    this.contacts[a.id] |= bit
    const ax = Math.sin(a.travel),
      az = -Math.cos(a.travel)
    const bx = Math.sin(b.travel),
      bz = -Math.cos(b.travel)
    const rvx = ax * a.v - bx * b.v,
      rvz = az * a.v - bz * b.v
    const closing = Math.max(0, rvx * nx + rvz * nz)
    const friction = clamp((rvx * nz - rvz * nx) * 0.095, -4.5, 4.5)
    const bounce = Math.min(closing * 1.14 + 1.4, 95)
    const ix = nx * bounce + nz * friction,
      iz = nz * bounce - nx * friction
    a.v = clamp(a.v - (ix * ax + iz * az) * (1 - m), -10, a.props.speed * 1.41)
    b.v = clamp(b.v + (ix * bx + iz * bz) * m, -10, b.props.speed * 1.41)
    const shift = clamp(ix * x + iz * z, -21, 21)
    a.sideVelocity = clamp(a.sideVelocity - shift * (1 - m), -19, 19)
    b.sideVelocity = clamp(b.sideVelocity + shift * m, -19, 19)
    a.rollSpeed -= shift * (1 - m) * 0.16
    b.rollSpeed += shift * m * 0.16
    const impact = closing + Math.abs(friction) * 3
    if (a.impact || b.impact || impact < 2.25) return
    a.impact = b.impact = 0.32
    if (a.player || b.player)
      this.emit('hit', { amount: clamp(0.12 + impact / 38), dir: Math.sign(shift) * (a.player ? 1 : -1) })
  }
  step(input = {}) {
    if (this.done) return
    this.time = (this.ticks++ - 360) * STEP
    for (const b of this.boats) savePose(b)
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
      if (b.player || (this.ticks + b.id) % 2 === 0) crossWakes(b, this.boats, this.time, b.player ? STEP : STEP * 2)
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
