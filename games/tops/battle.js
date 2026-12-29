import { attributes, clamp, axleHeight } from './parts.js'
import { dropTime, rpmFor } from './launcher.js'

export const STEP = 1 / 120
export const RIM = 4.7
export const GATE = 0.225
export const STRIKE_TIME = 1.15
export const STRIKE_COST = 450
export const STRIKE_WARNING = 0.88
export const floorHeight = (r) => 0.018 * r * r + 0.00048 * r ** 4
const inGate = (x, z) => Math.abs((Math.abs(Math.atan2(z, x)) % (Math.PI / 2)) - Math.PI / 4) < GATE

function launchBody(build, launch, id) {
  const stats = attributes(build)
  const spin = rpmFor(stats, launch.power)
  const side = id ? -1 : 1
  // Each launcher sits over its own half of the dish. Project a moved
  // controller into the legal launch zone before solving the inward run.
  const x = clamp(launch.origin?.x ?? -1.5 * side, -2.65, 2.65)
  const z = side * clamp(side * (launch.origin?.z ?? 3 * side), 1.6, 3.4)
  const distance = Math.hypot(x, z)
  const nx = x / distance,
    nz = z / distance
  const speed = 4.7 + launch.power * 2.8
  const tangent = 0.38 + stats.grip * 0.99 + launch.aim * 2.2
  return {
    id,
    build,
    stats,
    startRPM: spin,
    rpm: spin,
    x: nx * Math.min(3.67, distance),
    z: nz * Math.min(3.67, distance),
    vx: -nx * speed + nz * tangent,
    vz: -nz * speed - nx * tangent,
    angle: 0,
    wobble: 0,
    knock: 0,
    strike: 0,
    used: false,
    out: false,
    stolen: 0,
  }
}

// Fixed ticks keep the same launch and contact timing at 60 / 72 / 90 Hz.
// Spin energy drives lateral travel through the tip and the contact impulse.
// RPM is kept separate from the slower stroboscopic display rotation.
export class Battle {
  constructor(builds, launches) {
    this.tops = launches.map((launch, i) => launchBody(builds[i], launch, i))
    this.events = []
    this.time = this.accumulator = this.hits = this.contactCooldown = 0
    this.result = null
    this.windup = false
    this.attackAt = Infinity
    this.counterAt = -Infinity
  }

  beginDrop(launches) {
    for (const p of this.tops) {
      const { origin, power } = launches[p.id]
      const bottom = floorHeight(Math.hypot(p.x, p.z)) + p.stats.radius * axleHeight(p.build)
      const height = clamp((origin?.y ?? 2.9) - bottom, 0.21, 6)
      p.drop = { bottom, height, duration: dropTime(power, height), landed: false, lead: 0, power }
    }
    this.dropTime = Math.max(...this.tops.map((p) => p.drop.duration))
  }

  // The first to touch down starts traveling immediately. Integrate only
  // complete ticks up to the second landing, independent of frame rate.
  drop(elapsed) {
    const time = Math.min(this.dropTime, elapsed)
    for (const p of this.tops) {
      const d = p.drop
      if (time < d.duration) continue
      if (!d.landed) {
        d.landed = true
        this.events.push({ type: 'land', x: p.x, z: p.z, id: p.id, power: d.power })
      }
      while (d.lead + STEP <= time - d.duration + 1e-10) {
        d.lead += STEP
        this.travel(p)
      }
    }
    return time === this.dropTime
  }

  canStrike(id) {
    const p = this.tops[id]
    return (
      !this.result &&
      this.tops.length === 2 &&
      this.time >= STRIKE_TIME &&
      !p.used &&
      p.rpm > STRIKE_COST + 460
    )
  }

  strike(id) {
    if (!this.canStrike(id)) return false
    const p = this.tops[id],
      other = this.tops[1 - id]
    const dx = other.x - p.x,
      dz = other.z - p.z
    const dist = Math.max(0.01, Math.hypot(dx, dz))
    const speed = 8 + p.stats.attack * 0.038
    p.vx = (dx / dist) * speed + other.vx * 0.54
    p.vz = (dz / dist) * speed + other.vz * 0.54
    p.used = true
    p.strike = 0.48
    p.rpm -= STRIKE_COST
    this.events.push({ type: 'strike', id, x: p.x, z: p.z })
    return true
  }

  advance(seconds) {
    this.accumulator += seconds
    while (this.accumulator + 1e-10 >= STEP && !this.result) {
      this.accumulator -= STEP
      this.step()
    }
  }

  step() {
    this.time += STEP
    // Resolve the rival's tell on the physics clock so a strike right at
    // the edge of the counter window has the same result at any refresh rate.
    if (this.time >= this.attackAt) {
      this.windup = false
      this.attackAt = Infinity
      this.strike(1)
    } else if (!this.windup && this.time >= this.attackAt - STRIKE_WARNING && this.canStrike(1)) {
      this.windup = true
      this.events.push({ type: 'warning' })
    }
    this.contactCooldown -= STEP
    for (const p of this.tops) this.travel(p)
    if (this.tops.length === 2) this.collide(...this.tops)
    for (const p of this.tops) {
      this.boundary(p)
      if (p.rpm < 320) p.rpm = 0
    }
    const stopped = this.tops.filter((p) => !p.rpm || p.out)
    if (stopped.length) {
      const winner = stopped.length === this.tops.length ? null : 1 - stopped[0].id
      const reason = stopped.some((p) => p.out) ? 'Ring out' : 'Spin finish'
      this.result = { winner, reason }
    }
  }

  travel(p) {
    const { stats } = p
    const r = Math.hypot(p.x, p.z)
    const spin = p.rpm / stats.maxRPM
    const speed = Math.hypot(p.vx, p.vz)
    const wobble = clamp(1 - p.rpm / 2200) ** 2
    // Gravity follows the derivative of the rendered paraboloid. The tip
    // steers into and out of orbit as the axis precesses. It loses its
    // purchase as the top enters the final wobble.
    const slope = 56 * (0.036 + 0.00192 * r * r)
    const drag = 0.23 + 0.18 * (1 - stats.grip) + 0.4 * wobble
    const phase = (this.time + (p.drop?.lead ?? 0)) * (2.4 + stats.grip * 1.7) + p.startRPM * 0.002
    const drive = (0.37 + stats.grip * 1.28) * Math.sqrt(spin)
    const turn = (drive * (-0.25 + 2.8 * Math.sin(phase))) / Math.max(0.6, r)
    p.vx += (p.z * turn - p.x * slope - drag * p.vx) * STEP
    p.vz += (-p.x * turn - p.z * slope - drag * p.vz) * STEP
    p.x += p.vx * STEP
    p.z += p.vz * STEP
    p.angle += (4.5 + spin * 29) * STEP
    p.knock *= Math.exp(-STEP * 5.5)
    p.strike = Math.max(0, p.strike - STEP)
    p.wobble = 0.018 + speed * 0.008 + wobble * 0.56 + p.knock * 0.25
    const friction = 260 - stats.stamina + speed * (3 + 2 * stats.grip) + (stats.steal ? 11 : 0)
    p.rpm = Math.max(0, p.rpm - (friction + 125 * spin + 290 * wobble) * STEP)
  }

  collide(a, b) {
    const dx = b.x - a.x,
      dz = b.z - a.z
    const d = Math.hypot(dx, dz)
    const overlap = a.stats.radius + b.stats.radius - d
    if (overlap <= 0) return
    const nx = d > 0 ? dx / d : 1,
      nz = d > 0 ? dz / d : 0
    const invA = 1 / a.stats.mass,
      invB = 1 / b.stats.mass
    const sum = invA + invB
    // Correct interpenetration even if the tops are already separating.
    a.x -= (nx * overlap * invA) / sum
    a.z -= (nz * overlap * invA) / sum
    b.x += (nx * overlap * invB) / sum
    b.z += (nz * overlap * invB) / sum
    const closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz
    if (closing <= 0 || this.contactCooldown > 0) return
    this.contactCooldown = 0.065
    const force = (p) => (0.6 + p.stats.attack / 85) * Math.sqrt(p.rpm / 8000) * (p.strike ? 1.65 : 1)
    const fa = force(a),
      fb = force(b)
    const impact = clamp(closing / 12 + (fa + fb) / 6, 0.15, 1.6)
    const transfer = (closing * 1.67) / sum
    const shear = (fa + fb) * (0.6 + 0.3 * Math.cos((a.angle - b.angle) * 4))
    const counter = this.windup && a.strike > 0
    function hit(p, enemyForce, ownForce, direction) {
      const push = (direction * (transfer + enemyForce * 2.4 - ownForce * 0.55)) / p.stats.mass
      const slide = (direction * shear) / p.stats.mass
      p.vx += nx * push - nz * slide
      p.vz += nz * push + nx * slide
      const damage = (125 + impact * 270) * (0.55 + enemyForce * 0.51) * (1.4 - p.stats.defense / 132)
      p.rpm = Math.max(0, p.rpm - damage)
      p.knock = impact
      p.strike = 0
    }
    hit(a, fb, fa, -1)
    hit(b, fa, fb, 1)
    // Resolve both pads from the same instant. The winner of the transfer
    // receives only the RPM actually removed, never more than its capacity.
    const transferToA = Math.min(b.rpm * a.stats.steal, a.stats.maxRPM - a.rpm)
    const transferToB = Math.min(a.rpm * b.stats.steal, b.stats.maxRPM - b.rpm)
    const net = Math.trunc(transferToA - transferToB)
    if (net !== 0) {
      a.rpm += net
      b.rpm -= net
      const receiver = net > 0 ? a : b
      receiver.stolen += Math.abs(net)
      this.events.push({
        type: 'steal',
        id: receiver.id,
        amount: Math.abs(net),
        x: receiver.x,
        z: receiver.z,
      })
    }
    this.hits++
    this.events.push({ type: 'hit', x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, impact })
    if (counter) {
      this.attackAt = Infinity
      this.windup = false
      this.counterAt = this.time
      b.used = true
      this.events.push({ type: 'counter', x: b.x, z: b.z })
    }
  }

  boundary(p) {
    const limit = RIM - p.stats.radius
    const r = Math.hypot(p.x, p.z)
    if (r < limit) return
    const nx = p.x / r,
      nz = p.z / r
    const outward = p.vx * nx + p.vz * nz
    // There are four low lips marked on the rim. A hard radial hit can
    // clear one. A glancing blow slides back down into the bowl.
    const balance = p.rpm / p.stats.maxRPM
    const resistance = 3.32 + p.stats.defense * 0.033 + 3.2 * balance + p.stats.grip * 0.79
    if (inGate(p.x, p.z) && outward > resistance) {
      p.out = true
      return
    }
    p.x = nx * limit
    p.z = nz * limit
    if (outward <= 0) return
    p.vx -= nx * outward * 1.76
    p.vz -= nz * outward * 1.76
    if (outward > 1.5) {
      const impact = clamp(outward / 10)
      p.knock = Math.max(p.knock, impact * 0.6)
      p.rpm = Math.max(0, p.rpm - (60 + 185 * impact) / p.stats.mass)
      this.events.push({ type: 'wall', id: p.id, x: nx * RIM, z: nz * RIM, impact })
    }
  }
}
