import { approach, clamp, damp, lerp, smooth } from './util.js'

const G = 9.81
export const idleControls = () => ({
  throttle: 0, // 0..1, snapped to notches by the lever
  dynamic: 0,
  brake: 0, // train brake 0..1, 1 = full service
  loco: 1, // independent (locomotive) brake
  reverser: 0,
  emergency: false,
  sand: false,
  horn: false,
  bell: false,
  lights: 1, // 0 off, 1 dim, 2 bright
  cabLight: false,
  wipers: 0,
  cutoff: 0.65,
  injector: false,
  blower: 0,
  cocks: false,
  firedoor: false,
  regulator: 0,
})

/** Longitudinal physics for one train. No rendering or DOM. */
export class Dynamics {
  constructor(train, consist, options = {}) {
    this.train = train
    this.consist = consist
    this.grip = options.grip ?? 1
    this.fireman = options.fireman ?? true
    this.cars = consist.length
    this.mass = consist.reduce((m, c) => m + c.mass, 0)
    this.length = consist[consist.length - 1].offset + consist[consist.length - 1].length / 2
    this.motorMass = train.unitTrain ? this.mass * 0.85 : consist.filter((c) => c.train).reduce((m, c) => m + c.mass, 0)
    // Only the weight on a steam engine's driving wheels gives grip.
    this.motorMass *= { pacific: 0.45, mallet: 0.6 }[train.body.plan] ?? 1
    // Two power cars share the load on push-pull sets such as the HST.
    this.engines = train.both && !train.unitTrain ? 2 : 1
    this.v = 0
    this.accel = 0
    this.jerk = 0
    this.applied = 1 // brake cylinder, 0..1.3
    this.locoApplied = 1
    this.effort = 0
    this.power = 0
    this.rpm = 0.2
    this.load = 0
    this.slip = 0
    this.sand = 1
    this.reservoir = 135
    this.penalty = false
    this.wheelAngle = 0
    if (train.traction === 'steam') this.steam = { pressure: train.boiler * 0.94, water: 0.72, coal: 0.72, heat: 0.86, tender: 1, draw: 0, chest: 0 }
  }
  get pipe() {
    const full = this.train.freight ? 90 : 110
    return full - this.applied * (this.train.freight ? 26 : 30) - (this.emergency ? full * 0.62 : 0)
  }
  get cylinder() {
    return clamp(Math.max(this.applied, this.locoApplied * 0.9), 0, 1.3) * 64
  }
  brakingDistance(from, to, rate = this.train.brake * 0.62) {
    return Math.max(0, (from * from - to * to) / (2 * rate)) + from * (this.train.freight ? 7 : 3.5)
  }
  tractive(c, dt, slope) {
    const t = this.train,
      v = Math.abs(this.v)
    if (t.traction === 'steam') return this.steamForce(c, dt)
    const notch = c.reverser ? c.throttle : 0
    // Prime movers spool slowly. Inverters respond almost at once.
    if (t.traction === 'diesel') {
      this.rpm = approach(this.rpm, 0.2 + 0.8 * notch, dt * (notch > this.rpm ? 0.13 : 0.2))
      const ready = clamp((this.rpm - 0.12) / 0.88)
      this.load = damp(this.load, Math.min(notch, ready), 1.3, dt)
    } else {
      this.rpm = 1
      this.load = approach(this.load, notch, dt * 0.55)
    }
    const starting = t.force * this.engines * Math.min(1, this.load * 1.35 + (this.load > 0 ? 0.04 : 0))
    const power = (t.power * this.engines * (t.traction === 'diesel' ? this.load ** 1.25 : this.load)) / Math.max(v, 0.6)
    return Math.min(starting, power) * 1000 * (v * 3.6 > t.vmax * 1.03 ? 0 : 1)
  }
  steamForce(c, dt) {
    const t = this.train,
      s = this.steam,
      v = Math.abs(this.v)
    const ratio = s.pressure / t.boiler
    const cut = clamp(Math.abs(c.cutoff * Math.sign(c.reverser || 0)), 0, 0.85)
    s.chest = damp(s.chest, c.regulator * ratio, 3, dt)
    // Mean effective pressure falls with shorter cutoff and faster pistons.
    const mean = clamp(0.24 + 1.05 * cut - 0.13 * cut * cut) * (cut > 0.03 ? 1 : 0)
    const choke = 1 / (1 + (v / (t.vmax / 3.6)) * (0.55 + 2.4 * cut))
    const spin = 1 - smooth(0.88, 1.12, (v * 3.6) / t.vmax) // pistons cannot breathe any faster
    const force = Math.min(t.force * s.chest * mean * choke * 1.05, (t.power * 1.25) / Math.max(v, 0.6)) * spin
    const use = s.chest * cut * (0.03 + v / (t.vmax / 3.6)) * (c.cocks ? 1.25 : 1)
    s.draw = use
    // Fire, boiler and water. The automatic fireman makes the same choices a
    // careful player would, using the same controls.
    if (this.fireman) {
      if (s.coal < 0.7 && s.tender > 0) this.shovel(dt * 0.025)
      c.injector = s.water < 0.68 ? true : s.water > 0.78 ? false : c.injector
      c.blower = use < 0.05 && ratio < 0.95 ? 0.6 : 0
    }
    const draft = 0.13 + 1.45 * use + 0.34 * c.blower + (c.firedoor ? -0.08 : 0)
    const bed = smooth(0.05, 0.45, s.coal) * (1 - 0.5 * smooth(0.92, 1.1, s.coal))
    s.heat = damp(s.heat, clamp(bed * (0.5 + 0.75 * draft), 0, 1.25), 0.05, dt)
    s.coal = clamp(s.coal - dt * draft * 0.0035, 0, 1.2)
    const make = s.heat * draft * 0.95,
      waste = 0.055 + use * 0.86 + (c.injector ? 0.09 : 0) + (c.horn ? 0.05 : 0) + (c.cocks ? 0.03 : 0)
    s.pressure = clamp(s.pressure + (make - waste) * dt * t.boiler * 0.014, 0, t.boiler * 1.02)
    s.safety = s.pressure > t.boiler
    s.water = clamp(s.water - dt * use * 0.0042 + (c.injector ? dt * 0.0052 : 0), 0, 1)
    if (s.water < 0.08) s.failed = true
    this.rpm = v / (t.vmax / 3.6)
    this.load = clamp(force / t.force)
    return force * 1000 * (s.failed ? 0 : 1)
  }
  shovel(amount = 0.06) {
    const s = this.steam
    if (!s || s.coal > 1.12) return false
    s.coal += amount
    s.tender = Math.max(0, s.tender - amount * 0.006)
    s.heat = Math.max(0, s.heat - amount * 0.12)
    return true
  }
  step(dt, c, track) {
    const t = this.train,
      v = this.v,
      speed = Math.abs(v)
    const emergency = (this.emergency = c.emergency || this.penalty === 'emergency')
    const cut = emergency || this.penalty
    const demand = cut ? { ...c, throttle: 0, regulator: 0 } : c
    let drive = this.tractive(demand, dt, track.slope)
    if (cut && t.traction === 'steam') (c.regulator = 0), (drive = 0)
    // Adhesion. Rain and snow cut grip and sand restores much of it.
    this.sand = Math.max(0, this.sand - (c.sand ? dt * 0.004 : 0))
    const mu = (t.traction === 'steam' ? 0.27 : t.computer ? 0.36 : 0.3) * lerp(this.grip, 1, c.sand && this.sand ? 0.7 : 0)
    const limit = this.motorMass * 1000 * G * mu * (7.5 / (44 + speed * 3.6) + 0.83)
    if (drive > limit) {
      this.slip = Math.min(1, this.slip + dt * (drive / limit - 0.92) * 2.2)
      drive = limit * lerp(1, t.computer ? 0.93 : 0.42, this.slip)
    } else this.slip = Math.max(0, this.slip - dt * 1.5)
    this.effort = drive
    drive *= Math.sign(c.reverser)

    // Dynamic or regenerative braking fades out near walking pace.
    let retard = 0
    this.dynamicForce = 0
    if (t.dynamic && c.dynamic > 0 && !emergency) {
      const top = t.dynamic * this.engines * 1000
      this.dynamicForce = Math.min(top, (t.power * this.engines * 1150) / Math.max(speed, 1)) * c.dynamic * smooth(0.6, 5, speed)
      retard += Math.min(this.dynamicForce, limit)
    }
    // Air brakes take time to travel the train. Long freights feel it most.
    const target = emergency ? 1.3 : this.penalty ? 1 : c.brake
    const spread = this.length * (t.unitTrain ? 0.0012 : 0.0035)
    const rate = (emergency ? 1.5 : target > this.applied ? 0.62 : 0.4) / (1 + spread)
    this.applied = approach(this.applied, target, rate * dt)
    this.locoApplied = approach(this.locoApplied, Math.max(c.loco, emergency ? 1 : 0), dt * 0.9)
    const wetness = lerp(0.78, 1, this.grip)
    // Cast-iron shoes and discs both bite harder as the wheels slow.
    const bite = 0.86 + 0.24 / (1 + speed / 9)
    retard += this.applied * t.brake * this.mass * 1000 * wetness * bite
    retard += this.locoApplied * Math.min(1.1, t.brake) * consistLoco(this) * 1000 * wetness * 0.75
    this.reservoir = damp(this.reservoir, 135 - this.applied * 6 - (c.horn ? 4 : 0), 0.4, dt)

    // Davis resistance, gradient and curve drag.
    const slick = t.vmax > 250 ? 5 + 0.36 * this.cars : t.freight ? 9 + 1.15 * this.cars : 7 + 0.62 * this.cars
    const air = track.tunnel ? 1.7 : 1
    const drag = this.mass * (11 + 0.11 * speed * 3.6) + slick * air * speed * speed + this.mass * 1000 * G * (0.7 * Math.abs(track.curv ?? 0))
    const gravity = -this.mass * 1000 * G * track.slope
    const inertia = this.mass * 1000 * 1.07
    const push = drive + gravity,
      hold = retard + drag * (speed < 0.1 ? 1.6 : 1)
    let next
    if (speed < 0.02 && Math.abs(push) <= hold) next = 0
    else {
      const dir = speed < 0.02 ? Math.sign(push) : Math.sign(v)
      next = v + ((push - dir * hold) / inertia) * dt
      if (speed >= 0.02 && Math.sign(next) !== Math.sign(v)) next = 0
    }
    const a = (next - v) / dt
    this.jerk = damp(this.jerk, Math.abs(a - this.accel) / Math.max(dt, 1e-3), 4, dt)
    this.accel = damp(this.accel, a, 6, dt)
    this.v = next
    this.power = Math.max(0, this.effort * speed) / 1000
    this.wheelAngle += (((v + next) / 2) * dt) / t.body.wheel + this.slip * dt * (t.computer ? 1.5 : 9)
    return ((v + next) / 2) * dt
  }
}
const consistLoco = (d) => (d.train.unitTrain ? d.mass * 0.4 : d.motorMass)
