import { clamp, random, KMH } from './util.js'
import { Dynamics, idleControls } from './physics.js'
import { WEATHERS } from './catalog.js'

export const CLEAR = 2,
  CAUTION = 1,
  STOP = 0

/** Seconds needed between two points, driving briskly inside the limits. */
export function legTime(route, train, from, to, mass) {
  const engines = train.both && !train.unitTrain ? 2 : 1,
    accel = (v) => clamp((Math.min(train.force, train.power / Math.max(v, 1)) * engines * 0.8) / mass - 0.015 - v * v * 0.00002, 0.025, 0.75),
    brake = train.brake * 0.5
  let v = 0,
    t = 0
  const top = (train.vmax / KMH) * (train.traction === 'steam' ? 0.72 : 0.94)
  for (let s = from; s < to; s += 20) {
    const cap = Math.min(top, (route.limitAt(s) / KMH) * 0.93, Math.sqrt(2 * brake * (to - s) + 1))
    v = Math.min(cap, Math.sqrt(v * v + 40 * accel(v)))
    t += 20 / Math.max(v, 0.8)
  }
  return t
}

/** One play session: train, line, signals, timetable, safety and score. */
export class Service {
  constructor({ route, train, consist, weather = 'clear', mode = 'service', leg = 0, clock = 12, settings = {}, seed = 1 }) {
    Object.assign(this, { route, train, consist, weather, mode })
    this.settings = { safety: true, fireman: true, ...settings }
    this.grip = WEATHERS.find((w) => w.id === weather)?.grip ?? 1
    this.dynamics = new Dynamics(train, consist, { grip: this.grip, fireman: this.settings.fireman })
    this.controls = idleControls()
    this.events = []
    const stations = route.def.stations
    this.first = clamp(leg, 0, stations.length - 2)
    // `s` is the front coupler. Trains stop with the front at the marker.
    this.platform = clamp(this.dynamics.length + 14, 120, 420)
    this.stops = stations.map((p) => ({ ...p, marker: p.at + 160, passed: false }))
    this.s = this.stops[this.first].marker
    this.start = this.s
    this.clock = clock * 3600
    this.elapsed = 0
    this.distance = 0
    this.rnd = random(seed * 7919 + 13)
    this.doors = 0
    this.doorSide = 0
    this.boarding = 0
    this.alert = 0
    this.idle = 0
    this.over = 0
    this.warning = null
    this.score = { stops: [], speeding: 0, comfort: 0, signals: 0, penalties: 0 }
    this.done = null
    this.target = this.first
    let t = this.clock + 60
    this.stops.forEach((p, i) => {
      if (i < this.first) return
      if (i === this.first) {
        p.depart = t
        return
      }
      const express = train.freight && i < this.stops.length - 1
      const run = legTime(route, train, this.stops[i - 1].marker, p.marker, this.dynamics.mass)
      t += Math.ceil((run * 1.07 + 8) / 5) * 5
      p.arrive = t
      p.skip = express
      if (!express) t += 45
      p.depart = t
    })
    this.phase = mode === 'free' ? 'free' : train.freight ? 'depart' : 'board'
    this.placeSignals()
    this.controls.reverser = 0
  }
  placeSignals() {
    const { route } = this
    const gap = route.def.vmax > 250 ? 3000 : route.def.vmax > 180 ? 1900 : 1500
    this.signals = []
    for (const p of this.stops) this.signals.push({ at: p.marker + 45, exit: true, stop: p, aspect: CLEAR })
    for (let s = this.stops[0].marker + 45 + gap; s < route.length - 400; s += gap) {
      let at = s
      // Never stand a signal inside a platform, on a bridge or in a tunnel.
      while (route.kindAt(at) || this.stops.some((p) => at > p.marker - 460 && at < p.marker + 420)) at += 40
      if (at < route.length - 300 && !this.signals.some((q) => Math.abs(q.at - at) < 500)) this.signals.push({ at, aspect: CLEAR })
    }
    this.signals.sort((a, b) => a.at - b.at)
    // Traffic ahead: one signal per run is at danger until you slow for it.
    if (this.mode === 'service') {
      const open = this.signals.filter((q) => !q.exit && q.at > this.s + 3200)
      const held = open[Math.floor(this.rnd() * open.length)]
      if (held) held.held = 7
    }
    this.updateSignals(0)
  }
  updateSignals(dt) {
    const list = this.signals
    for (const q of list) {
      q.stopAspect = false
      if (this.mode === 'free') continue
      if (q.exit && this.stops[this.target] === q.stop && this.s < q.at + (this.phase === 'board' ? 45 : 0)) {
        // Departure signals clear once the doors are closed and time is up.
        q.stopAspect = this.phase === 'board' || (this.phase === 'run' && !q.stop.skip && !q.stop.served)
      }
      if (q.held > 0) {
        const near = q.at - this.s
        if (near > 0 && near < 700 && this.speed < 14) q.held -= dt
        q.stopAspect = q.held > 0 && near > -5
      }
    }
    for (let i = list.length - 1; i >= 0; i--) {
      const q = list[i],
        before = q.aspect
      q.aspect = q.stopAspect ? STOP : list[i + 1]?.aspect === STOP ? CAUTION : CLEAR
      if (q.aspect !== before && dt) this.events.push(['signal', q])
    }
  }
  get speed() {
    return Math.abs(this.dynamics.v)
  }
  get kmh() {
    return this.speed * KMH
  }
  get unit() {
    return this.train.units === 'mph' ? 1 / 1.609344 : 1
  }
  get limit() {
    // The whole train must clear a slower section before speeding up.
    const tail = this.route.limitAt(this.s - this.dynamics.length)
    return Math.min(this.route.limitAt(this.s), tail, this.train.vmax)
  }
  get nextSignal() {
    return this.signals.find((q) => q.at > this.s - 1)
  }
  get stop() {
    return this.stops[this.target]
  }
  get toMarker() {
    return this.stop ? this.stop.marker - this.s : Infinity
  }
  /** Which side the platform is on. The running line is on the outside. */
  get platformSide() {
    return -this.route.def.side
  }
  activity() {
    this.idle = 0
    if (this.alert) this.events.push(['ack'])
    this.alert = 0
    if (this.dynamics.penalty === 'vigilance' && this.speed < 0.3) this.dynamics.penalty = false
  }
  setDoors(side) {
    if (this.doors > 0 && this.doorSide) {
      this.doorTarget = 0
      this.events.push(['doors', 'close'])
      return true
    }
    if (this.speed > 0.15 || this.train.freight) {
      this.events.push(['message', this.train.freight ? 'This train carries freight.' : 'Stop the train before opening the doors.', 'warn'])
      return false
    }
    const near = this.stops.some((p) => Math.abs(p.marker - this.s) < 60)
    if (near && side !== this.platformSide) {
      this.score.penalties += 5
      this.events.push(['message', 'Wrong side. The platform is on the ' + (this.platformSide > 0 ? 'right' : 'left') + '.', 'warn'])
      return false
    }
    this.doorSide = side
    this.doorTarget = 1
    this.events.push(['doors', 'open'])
    return true
  }
  update(dt) {
    if (this.done) return
    const { route, dynamics: d, controls: c, train } = this
    this.clock += dt
    this.elapsed += dt
    const pose = route.pose(this.s - d.length / 2, 0, (this._pose ??= {}))
    const interlock = this.doors > 0.02
    if (interlock && !this.speed) c.loco = Math.max(c.loco, 0.6)
    const moved = d.step(dt, interlock ? { ...c, throttle: 0, regulator: 0 } : c, { slope: Math.tan(pose.pitch), curv: pose.curv, tunnel: route.kindAt(this.s) === 2 })
    if (interlock && train.traction === 'steam') c.regulator = Math.min(c.regulator, 0.02)
    this.s += moved
    this.distance += Math.abs(moved)
    if (this.s < d.length * 0.2 + 20) (this.s = d.length * 0.2 + 20), (d.v = 0)

    // Doors
    const before = this.doors
    this.doors = clamp(this.doors + Math.sign((this.doorTarget ?? 0) - this.doors) * dt * 0.55)
    if (before > 0 && !this.doors) this.doorSide = 0

    this.updateSignals(dt)
    this.checkLine(dt)
    this.updatePhase(dt)
    this.comfort(dt)
    if (this.s > route.length - 60) this.finish('line')
  }
  checkLine(dt) {
    const { dynamics: d, controls: c } = this
    const limit = this.limit
    this.warning = null
    const over = this.kmh - limit
    if (over > 3) {
      this.over += dt
      this.score.speeding += dt * clamp(over / 8, 0.2, 3)
      this.warning = 'speed'
    } else this.over = 0
    // Automatic train protection warns ahead of slower limits and stop
    // signals, then brakes if nothing happens.
    const next = this.route.nextLimit(this.s)
    this.upcoming = null
    if (next && next.kmh < limit) {
      const gap = next.at - this.s
      if (gap < Math.max(1400, this.speed * 32)) this.upcoming = { kmh: next.kmh, at: gap }
      if (gap < d.brakingDistance(this.speed, next.kmh / KMH) && this.kmh > next.kmh + 2) this.warning ??= 'slow'
    }
    const signal = this.nextSignal
    if (signal && signal.aspect === STOP) {
      const gap = signal.at - this.s
      if (gap < d.brakingDistance(this.speed, 0) + 60 && this.speed > 4) this.warning = 'signal'
    }
    const passed = this.signals.find((q) => q.aspect === STOP && !q.spad && this.s > q.at && this.s < q.at + 40 && d.v > 0)
    if (passed) {
      passed.spad = true
      this.score.signals++
      d.penalty = 'emergency'
      this.events.push(['message', 'Signal passed at danger. Emergency brake applied.', 'bad'])
      this.events.push(['penalty'])
      if (this.mode === 'service') return this.finish('spad')
    }
    if (this.settings.safety && this.over > 7 && over > 9 && !d.penalty) {
      d.penalty = 'overspeed'
      this.score.penalties += 5
      this.events.push(['message', 'Overspeed. Automatic brake applied.', 'bad'])
      this.events.push(['penalty'])
    }
    if (d.penalty === 'overspeed' && this.kmh < limit - 4) d.penalty = false
    if (d.penalty === 'emergency' && this.speed < 0.1 && c.brake > 0.5) d.penalty = false
    // Vigilance: any control movement resets the timer.
    if (this.settings.safety && this.speed > 2 && this.train.traction !== 'steam') {
      this.idle += dt
      if (this.idle > 75 && !this.alert) this.events.push(['alerter'])
      if (this.idle > 75) this.alert += dt
      if (this.alert > 12 && !d.penalty) {
        d.penalty = 'vigilance'
        this.score.penalties += 5
        this.events.push(['message', 'No response to the alerter. Braking to a stop.', 'bad'])
      }
    } else this.idle = this.speed > 2 ? this.idle : 0
  }
  comfort(dt) {
    if (this.train.freight || this.speed < 1) return
    const a = Math.abs(this.dynamics.accel)
    if (a > 1.05) this.score.comfort += dt * (a - 0.85) * 3
  }
  updatePhase(dt) {
    if (this.mode === 'free') return
    const p = this.stop,
      gap = this.toMarker
    if (this.phase === 'depart') {
      if (this.speed > 0.5) this.next()
    } else if (this.phase === 'board') {
      if (this.doors >= 1) {
        const rate = 1 / 18
        if (this.boarding < 1) {
          this.boarding = Math.min(1, this.boarding + dt * rate)
          if (this.boarding === 1) this.events.push(['message', 'Boarding complete. Close the doors.', 'good'], ['boarded'])
        }
      } else if (this.boarding >= 1 && this.doors === 0) {
        if (this.target === this.stops.length - 1) return this.finish('arrived')
        this.phase = 'ready'
        this.events.push(['message', 'Doors closed and locked. Signal clear.', 'good'], ['bell2'])
      }
    } else if (this.phase === 'ready') {
      if (this.speed > 0.5) this.next()
    } else if (this.phase === 'run') {
      if (p.skip) {
        if (gap < 0) {
          this.score.stops.push({ name: p.name, pass: true, late: this.clock - p.arrive })
          this.events.push(['message', 'Passed ' + p.name + '.', 'good'])
          p.served = true
          this.target++
        }
      } else if (this.speed < 0.05 && Math.abs(gap) < 45 && (gap < 25 || this.controls.throttle + this.controls.regulator === 0)) {
        if (gap > 30 || this._settle++ < 20) return
        this.arrive(p, gap)
      } else {
        this._settle = 0
        if (gap < -60) {
          this.score.stops.push({ name: p.name, missed: true })
          this.events.push(['message', 'You overran ' + p.name + '. Continue to the next station.', 'bad'])
          p.served = true
          if (this.target === this.stops.length - 1) this.finish('missed')
          else this.target++
        }
      }
    }
  }
  arrive(p, gap) {
    const late = this.clock - p.arrive
    p.served = true
    this.score.stops.push({ name: p.name, error: gap, late })
    const exact = Math.abs(gap) < 1.5
    this.events.push(['message', (exact ? 'Perfect stop at ' : 'Stopped at ') + p.name + '. ' + Math.abs(gap).toFixed(1) + ' m ' + (gap > 0 ? 'short' : 'past') + ' of the marker.', 'good'], ['arrive', p])
    this.boarding = 0
    if (this.train.freight) return this.finish('arrived')
    this.phase = 'board'
  }
  next() {
    this.phase = 'run'
    this._settle = 0
    this.boarding = 0
    this.stops[this.target].served = true
    this.departedLate = this.clock - this.stops[this.target].depart
    this.target++
  }
  finish(reason) {
    if (this.done) return
    this.done = { reason, ...grade(this) }
    this.events.push(['done', this.done])
  }
  /** Plain description of the next thing to do. */
  task() {
    const p = this.stop,
      side = this.platformSide > 0 ? 'right' : 'left'
    if (this.mode === 'free') return { title: 'Free drive', detail: 'No timetable. Explore the line.' }
    if (this.phase === 'depart' || this.phase === 'ready') {
      const go = this.stops[this.target + 1]
      return { title: 'Depart for ' + go.name, detail: 'Signal clear. Release the brakes and apply power.', time: this.stops[this.target].depart }
    }
    if (this.phase === 'board') {
      const last = this.target === this.stops.length - 1
      if (this.boarding >= 1) return { title: 'Close the doors', detail: last ? 'Journey complete once they lock.' : 'Everyone is aboard.' }
      if (this.doors > 0) return { title: last ? 'Passengers leaving' : 'Passengers boarding', detail: Math.round(this.boarding * 100) + '%', progress: this.boarding }
      return { title: 'Open the ' + side + ' doors', detail: 'Platform at ' + p.name + '.' }
    }
    if (p.skip) return { title: 'Pass ' + p.name, detail: 'No stop. Hold your speed.', time: p.arrive, gap: this.toMarker }
    return { title: 'Stop at ' + p.name, detail: 'Front of the train at the stop marker.', time: p.arrive, gap: this.toMarker }
  }
}

export function grade(service) {
  const { score, stops, first } = service
  const due = stops.length - 1 - first
  let points = 0
  for (const s of score.stops) {
    if (s.missed) continue
    const accuracy = s.pass ? 1 : clamp(1 - (Math.abs(s.error) - 1.5) / 40),
      timing = clamp(1 - (Math.max(0, s.late - 15) + Math.max(0, -s.late - 60) * 0.3) / 240)
    points += accuracy * 50 + timing * 50
  }
  const base = due ? points / due : 0
  const speeding = Math.min(30, score.speeding * 0.8),
    comfort = Math.min(20, score.comfort * 1.5)
  const total = Math.round(clamp(base - speeding - comfort - score.penalties - score.signals * 40, 0, 100))
  return { total, speeding: Math.round(speeding), comfort: Math.round(comfort), penalties: score.penalties + score.signals * 40, medal: total >= 90 ? 'Gold' : total >= 72 ? 'Silver' : total >= 50 ? 'Bronze' : null, stops: score.stops }
}
