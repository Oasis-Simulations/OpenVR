import * as T from 'three'
import { Autopilot } from './autopilot.js'
import { buildCab } from './cabs.js'
import { buildCoach } from './coaches.js'
import { HOURS, TRAINS, liveryFor, makeConsist } from './catalog.js'
import { telemetry } from './displays.js'
import { Vehicle } from './bodies.js'
import { Rolling } from './rolling.js'
import { TRACKS } from './routes.js'
import { Service } from './service.js'
import { clamp, damp } from './util.js'

const P = new T.Vector3(), Q = new T.Vector3(), D = new T.Vector3()
const TIME = { dawn: 6.2, day: 12, gold: 18.4, night: 22.5 }
/** One run on one line: the player's train, its service, and traffic. */
export class Session {
  constructor(app, options) {
    this.app = app
    this.options = options
    this.events = []
    this.time = 0
    this.pass = 0
    this.spark = 0
  }
  /** (Re)builds the train. Cheap enough to run on every paint change. */
  dress(train, build) {
    const { world } = this.app, o = this.options
    this.undress()
    this.train = train
    this.build = build
    this.colors = liveryFor(train, build)
    Vehicle.px = this.app.tier === 'low' ? 80 : this.app.tier === 'medium' ? 130 : 165
    const setup = { car: build.car, count: build.count }
    this.rolling = new Rolling(train, this.colors, setup)
    this.rolling.reach = this.app.tier === 'low' ? 240 : 600
    this.app.scene.add(this.rolling.group)
    this.consist = makeConsist(train, setup)
    this.service = new Service({ route: world.route, train, consist: this.consist, weather: o.weather, mode: o.mode, leg: o.leg, clock: TIME[o.hour] ?? 12, settings: this.app.profile.settings, seed: o.seed ?? 1 })
    world.setSignals(this.service.signals)
    this.pilot = new Autopilot(this.service)
    this.auto = false
    this.st = { c: this.service.controls, d: this.service.dynamics, service: this.service, t: {}, number: this.colors.number, act: this.act }
    telemetry(this.st, this.st.t)
    this.c.lights = o.hour === 'night' ? 2 : 1
    this.c.brake = 0.6
    this.c.wipers = o.weather === 'rain' || o.weather === 'snow' ? 1 : 0
    this.c.cabLight = false
    this.rolling.lights(this.c.lights)
    this.coachAt = this.rolling.vehicles.findIndex((v) => v.car.kind === 'coach')
    if (this.coachAt >= 0 && this.rolling.vehicles[this.coachAt + 1]?.car.kind === 'coach') this.coachAt++
    this.place(0)
  }
  undress() {
    this.cab?.free()
    this.coach?.free()
    this.rolling?.free()
    this.cab = this.coach = this.rolling = null
  }
  free() {
    this.undress()
    this.other?.rolling.free()
    this.other = null
    this.app.world.trains = null
  }
  get c() {
    return this.service.controls
  }
  get hasCoach() {
    return this.coachAt >= 0
  }
  /** Interior for the given view, built on first use. */
  room(view) {
    if (view === 'cab') {
      if (!this.cab) {
        this.cab = buildCab(this.train, this.colors)
        this.rolling.lead.group.add(this.cab.group)
        this.place(0)
      }
      return this.cab
    }
    if (view === 'coach' && this.hasCoach) {
      if (!this.coach) {
        const host = this.rolling.vehicles[this.coachAt]
        this.coach = buildCoach(host.car, this.colors)
        host.group.add(this.coach.group)
        this.place(0)
      }
      return this.coach
    }
    return null
  }
  host(view) {
    return view === 'coach' && this.hasCoach ? this.rolling.vehicles[this.coachAt] : this.rolling.lead
  }
  /** Hides whichever shell the viewer is sitting inside. */
  enter(view) {
    const room = this.room(view)
    this.rolling.vehicles.forEach((v, i) => (v.shell.visible = !(room && ((view === 'cab' && i === 0) || (view === 'coach' && i === this.coachAt)))))
    const low = this.app.tier === 'low'
    this.rolling.tuck = low && view === 'cab' && room ? room.half : 0
    // Small fittings cast no shadow of their own on headsets.
    if (low && room) room.group.traverse((m) => m.isMesh && /^(metal|brushed|plastic|rubber|soft)$/.test(m.material.name) && (m.castShadow = false))
    if (this.cab) this.cab.group.visible = view === 'cab'
    if (this.coach) this.coach.group.visible = view === 'coach'
    room?.brighten(this.options.hour === 'night')
    return room
  }
  act = (name, down, value) => {
    const { service: v, c } = this, { sound } = this.app
    if (name === 'horn') {
      c.horn = !!down
      this.bend = typeof value === 'number' ? 0.94 + value * 0.08 : 1
      return
    }
    if (!down) return
    v.activity()
    if (/emergency|reverser|gear/.test(name)) this.auto = false
    if (name === 'ack') sound.click('switch')
    else if (name === 'doors') {
      if (v.setDoors(value)) this.doorsMoved = true
    } else if (name === 'emergency') {
      c.emergency = !c.emergency
      sound.click('clunk')
      if (c.emergency) sound.hiss(0.5, 1.8)
    } else if (name === 'reverser') {
      if (v.speed > 0.8 && Math.sign(value) !== c.reverser) return this.say('Stop the train before moving the reverser.', 'warn')
      c.reverser = Math.round(value)
    } else if (name === 'gear') {
      const way = Math.abs(value) < 0.04 ? 0 : Math.sign(value)
      if (v.speed > 2 && way * c.reverser < 0) return
      c.reverser = way
      c.cutoff = Math.max(0.05, Math.abs(value))
    } else if (name === 'shovel') {
      if (this.cab?.toss > 0) return
      if (!v.dynamics.shovel()) return this.say('The fire is full.', 'warn')
      if (this.cab) this.cab.toss = 1
      sound.shovel()
    }
  }
  say(text, tone = '') {
    this.service.events.push(['message', text, tone])
  }
  /** Moves a cab control, with detents and helpful interlocks. */
  operate(control, raw) {
    const c = this.c, v = control.steps ? control.min + (Math.round(((raw - control.min) / (control.max - control.min)) * control.steps) / control.steps) * (control.max - control.min) : raw
    control.raw = v
    const before = control.read(this.st), changed = Math.abs(before - v) > 1e-4
    if (changed) {
      if (control.steps) this.app.sound.click('notch')
      control.write(this.st, v)
      this.auto = false
      this.service.activity()
      if (/throttle|regulator|master/.test(control.id) && v > 0) this.ease()
    }
    return changed && !!control.steps
  }
  /** Beginner help: set up the brakes and reverser when power is applied. */
  ease() {
    const c = this.c
    if (!this.app.profile.settings.assist) return
    if (this.service.doors > 0) return this.say('Close the doors before moving.', 'warn')
    if (!c.reverser && !this.service.speed) {
      c.reverser = 1
      if (this.train.traction === 'steam') c.cutoff = 0.7
    }
    c.loco = 0
    if (c.throttle || c.regulator) c.brake = 0
    c.emergency = false
  }
  /** One combined power and brake step for keyboards, pads and touch. */
  nudge(dir) {
    const c = this.c, t = this.train, steam = t.traction === 'steam', key = steam ? 'regulator' : 'throttle', n = steam ? 10 : t.notches || 8, snap = (v, k) => Math.round(v * k) / k
    this.auto = false
    this.service.activity()
    if (dir > 0) {
      if (c.emergency || this.service.dynamics.penalty === 'emergency') {
        c.emergency = false
        c.brake = 0.6
        return
      }
      if (c.brake > 0.01 && this.service.speed > 0.2) c.brake = snap(Math.max(0, c.brake - 0.125), 8)
      else if (c.dynamic > 0) c.dynamic = snap(Math.max(0, c.dynamic - 0.125), 8)
      else {
        if (this.service.doors > 0) return this.say('Close the doors before moving.', 'warn')
        c[key] = snap(Math.min(1, c[key] + 1 / n), n)
        if (this.app.profile.settings.assist || this.service.speed < 0.2) this.ease()
      }
    } else if (c[key] > 0) c[key] = snap(Math.max(0, c[key] - 1 / n), n)
    else if (t.dynamic && c.dynamic < 1 && this.service.speed > 4 && c.brake < 0.01) c.dynamic = snap(c.dynamic + 0.125, 8)
    else c.brake = snap(Math.min(1, c.brake + 0.125), 8)
    this.app.sound.click('notch')
  }
  /** -1 full brake to 1 full power, for sliders and triggers. */
  drive(v) {
    const c = this.c, steam = this.train.traction === 'steam', key = steam ? 'regulator' : 'throttle', n = steam ? 10 : this.train.notches || 8
    const now = Math.round(clamp(v, 0, 1) * n) / n, brake = Math.round(clamp(-v, 0, 1) * 8) / 8
    if (now === c[key] && brake === (c.dynamic && !c.brake ? c.dynamic : c.brake)) return
    this.auto = false
    this.service.activity()
    c[key] = now
    c.dynamic = this.train.dynamic && this.service.speed > 4 ? brake : 0
    c.brake = this.train.dynamic && this.service.speed > 4 ? clamp((brake - 0.5) * 2) : brake
    if (now > 0) this.ease()
    this.app.sound.click('notch')
  }
  place(dt) {
    const v = this.service, { world, camera } = this.app
    this.rolling.place((s, d, out) => world.local(s, d, out), v.s, 0, v.dynamics.wheelAngle * this.train.body.wheel, v.speed, this.time, 1, dt ? camera.getWorldPosition(P) : null)
    this.rolling.group.updateMatrixWorld(true)
  }
  /** Keeps one oncoming train ahead on the other track. */
  traffic(dt) {
    const { world, scene, profile } = this.app, v = this.service, route = world.route
    if (profile.settings.traffic === false) return
    if (!this.other) {
      if (this.time < 1.2) return
      const pool = TRAINS.filter((t) => t !== this.train && t.traction !== 'steam' && (route.def.wires ? t.traction === 'electric' : t.traction === 'diesel') && (route.def.sign === 'us') === (t.region === 'United States'))
      const train = pool[Math.floor(Math.random() * pool.length)] ?? TRAINS.find((t) => t.id === (route.def.wires ? 'taurus' : 'coastliner'))
      const px = Vehicle.px
      Vehicle.px = 60
      const build = { livery: Math.floor(Math.random() * 3), wear: 0.35, car: train.mixed ? 'mixed' : train.consist[0], count: Math.min(8, train.consist[1]) }
      this.other = { rolling: new Rolling(train, liveryFor(train, build), { car: build.car, count: build.count }), train, dist: 0 }
      this.other.rolling.reach = this.rolling.reach
      Vehicle.px = px
      this.other.rolling.lights(2)
      this.other.s = v.s + 1500 + Math.random() * 1200
      scene.add(this.other.rolling.group)
    }
    const o = this.other, gap = o.s - v.s, len = o.rolling.length
    if (gap < -(v.dynamics.length + len + 700)) o.s = v.s + 2600 + Math.random() * 3800
    const speed = Math.min(route.limitAt(clamp(o.s, 0, route.length - 1)), o.train.vmax) * 0.82 / 3.6
    o.s -= speed * dt
    o.dist += speed * dt
    const show = o.s > 60 && o.s < route.length - len - 80 && Math.abs(gap) < 2700
    o.rolling.group.visible = show
    if (show) o.rolling.place((s, d, out) => world.local(s, d, out), o.s, route.def.side * TRACKS, o.dist, speed, this.time, -1, this.app.camera.getWorldPosition(P))
    world.trains = show ? [{ s: o.s + len / 2, length: len / 2 }] : null
    // Rush of air while the two trains overlap.
    const eye = this.app.eyeAt ?? v.s, near = eye > o.s && eye < o.s + len ? 0 : Math.min(Math.abs(eye - o.s), Math.abs(eye - o.s - len))
    this.pass = show ? clamp(1 - near / 60) * clamp(speed / 40) : 0
  }
  smoke(dt) {
    const { smoke } = this.app, v = this.service, lead = this.rolling.lead, m = lead.group.matrixWorld, speed = v.dynamics.v, tunnel = v.route.kindAt(v.s) === 2
    D.set(0, 0, -1).transformDirection(m).multiplyScalar(speed)
    const at = (p) => P.set(...p).applyMatrix4(m)
    if (lead.stacks) {
      const c = this.c, s = v.dynamics.steam
      this.idle = (this.idle ?? 0) + dt * (0.8 + c.blower * 6)
      if (this.idle > 0.35) {
        this.idle = 0
        const p = at(lead.stacks[0])
        smoke.puff(p.x, p.y, p.z, D.x * 0.85, 1.6 + c.blower * 3, D.z * 0.85, { size: 0.35, grow: 0.7, life: 2.4, tone: 0.55, alpha: 0.16 })
      }
      if (c.cocks && s.chest > 0.02) for (const k of lead.cocks) if (Math.random() < dt * 26) {
        const p = at(k), out = Math.sign(k[0])
        Q.set(out, 0.05, -0.4).transformDirection(m).multiplyScalar(4 + s.chest * 6)
        smoke.puff(p.x, p.y, p.z, Q.x + D.x, Q.y, Q.z + D.z, { size: 0.16, grow: 1.7, life: 1.2, tone: 1, alpha: 0.42, drag: 2.4 })
      }
      if (s.safety && Math.random() < dt * 40) {
        const p = at(lead.valve)
        smoke.puff(p.x, p.y, p.z, D.x, 11, D.z, { size: 0.14, grow: 1.9, life: 1.5, tone: 1, alpha: 0.4 })
      }
      if (c.horn && Math.random() < dt * 40) {
        const p = at(lead.whistle)
        smoke.puff(p.x, p.y, p.z, D.x, 5, D.z, { size: 0.1, grow: 1.2, life: 0.9, tone: 1, alpha: 0.5 })
      }
    } else if (this.train.traction === 'diesel') {
      const d = v.dynamics, work = clamp((this.c.throttle && d.rpm < 0.2 + 0.8 * this.c.throttle - 0.03 ? 0.6 : 0) + d.load * 0.25 + 0.04), old = this.train.year < 1990 ? 1 : 0.35
      this.fume = (this.fume ?? 0) + dt * (4 + 14 * d.rpm)
      if (this.fume > 1) {
        this.fume = 0
        const p = at([0, this.train.body.height + 0.3, this.train.body.shape === 'hood' ? 1.6 : 1.5])
        smoke.puff(p.x, p.y, p.z, D.x * 0.9, 3 + 5 * d.rpm, D.z * 0.9, { size: 0.28, grow: 1.1, life: 1.7, tone: 0.12, alpha: work * 0.5 * old, rise: 1 })
      }
    } else if (!tunnel && speed > 8 && Math.random() < dt * (this.options.weather === 'snow' ? 1.6 : 0.07)) {
      const p = at([Math.random() * 0.6 - 0.3, 5.4, 0])
      for (let i = 0; i < 6; i++) smoke.puff(p.x, p.y, p.z, D.x * 0.9 + (Math.random() - 0.5) * 5, Math.random() * 4, D.z * 0.9 + (Math.random() - 0.5) * 5, { size: 0.045, grow: 0, life: 0.5, tone: 2, alpha: 1 })
      this.spark = 1
    }
    this.spark = Math.max(0, this.spark - dt * 9)
  }
  /** Exhaust beat from the sound engine, so smoke and chuff agree. */
  beat = (k, pull) => {
    const lead = this.rolling?.lead
    if (!lead?.stacks || pull < 0.02) return
    const { smoke } = this.app, m = lead.group.matrixWorld, v = this.service, s = v.dynamics.steam, speed = v.dynamics.v
    D.set(0, 0, -1).transformDirection(m).multiplyScalar(speed)
    const fast = clamp(speed / 30), cold = this.options.weather === 'snow' || this.options.hour === 'dawn' ? 1 : 0, black = clamp((s.coal - 0.85) * 3)
    for (const q of lead.stacks) {
      const p = P.set(...q).applyMatrix4(m)
      smoke.puff(p.x + (Math.random() - 0.5) * 0.2, p.y + 0.1, p.z, D.x * 0.8, 6 + 7 * pull, D.z * 0.8, { size: this.train.id === 'colossus' ? 0.6 : 0.4, grow: 1.9 + pull, life: (2.2 + cold * 1.8) * (1 - fast * 0.35), tone: 0.74 + cold * 0.2 - black * 0.6, alpha: clamp(0.28 + 0.5 * pull) * (1 - fast * 0.35), glow: this.options.hour === 'night' ? 0.35 * pull : 0, rise: 1.2, drag: 1.5 })
    }
  }
  update(dt, paused) {
    this.time += dt
    if (!paused) {
      if (this.auto) this.pilot.update(dt)
      const c = this.c
      // With assistance on, a stopped train never rolls away.
      if (this.app.profile.settings.assist && !this.service.speed && !c.throttle && !c.regulator) c.loco = Math.max(c.loco, 0.8)
      this.service.update(dt)
      if (c.lights !== this.shown) this.rolling.lights((this.shown = c.lights))
    }
    telemetry(this.st, this.st.t)
    this.place(dt)
    this.traffic(paused ? 0 : dt)
    this.smoke(dt)
    this.glide = damp(this.glide ?? 0, this.service.speed, 3, dt)
  }
}
export { HOURS }
