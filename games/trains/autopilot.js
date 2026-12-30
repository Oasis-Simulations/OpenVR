import { KMH, clamp } from './util.js'

/** A steady professional driver. Uses the same controls as the player. */
export class Autopilot {
  constructor(service) {
    this.v = service
    this.wait = 0
    this.hold = 0
  }
  /** Highest speed that still meets every limit and stop ahead, in m/s. */
  target() {
    const v = this.v, { train, route, s } = v, rate = train.brake * (train.freight ? 0.3 : 0.42), lag = train.freight ? 11 : 4
    const reach = (gap, to = 0) => Math.sqrt(Math.max(0, to * to + 2 * rate * Math.max(0, gap - v.speed * lag * 0.5)))
    let best = Math.min(v.limit, train.vmax * 0.985) / KMH - 0.8
    for (const l of route.limits) if (l.at > s && l.at < s + 9000 && l.kmh / KMH < best) best = Math.min(best, reach(l.at - s, l.kmh / KMH - 0.8))
    for (const q of v.signals) if (q.at > s && q.at < s + 9000 && q.aspect === 0) best = Math.min(best, Math.max(q.held > 0 ? 3 : 0, reach(q.at - s - 40)))
    const p = v.stop
    if (v.mode === 'service' && p && !p.skip && v.phase === 'run') {
      const gap = v.toMarker
      best = Math.min(best, gap > 30 ? Math.max(2.2, reach(gap - 6)) : Math.max(0, gap * 0.075 + 0.05))
      if (gap < 0.6) best = 0
    }
    if (route.length - s < 1600) best = Math.min(best, reach(route.length - s - 200))
    return best
  }
  update(dt) {
    const v = this.v, { controls: c, dynamics: d, train } = v, steam = train.traction === 'steam'
    v.activity()
    c.emergency = false
    const power = (x) => (steam ? (c.regulator = x) : (c.throttle = x))
    if (!v.speed && ['board', 'ready', 'depart'].includes(v.phase)) {
      power(0)
      c.brake = Math.max(c.brake, 0.5)
      this.wait += dt
      if (v.phase === 'board') {
        if (v.boarding < 1 && !v.doors && !v.doorTarget && this.wait > 1.5) v.setDoors(v.platformSide)
        if (v.boarding >= 1 && v.doorTarget && this.wait > 2) v.setDoors(0), (this.wait = 0)
        return
      }
      if (v.clock < Math.min(v.stops[v.target].depart, v.clock + 1) && this.wait < 20) return
    }
    this.wait = 0
    c.reverser = 1
    c.loco = 0
    c.sand = d.slip > 0.15
    const want = this.target(), e = want - v.speed
    if (steam) c.cutoff = clamp(0.72 - (v.speed / (train.vmax / KMH)) * 0.72, 0.2, 0.7)
    if (e > 0.25) {
      this.hold = 0
      c.brake = c.dynamic = 0
      const step = clamp(e * 0.22 + 0.15) * (d.slip > 0.1 ? 0.5 : 1)
      power(train.notches ? Math.round(step * train.notches) / train.notches : step)
    } else if (e < -0.3 || want < 0.2) {
      power(0)
      const need = clamp(-e * 0.3 + (want < 0.2 ? 0.35 : 0))
      if (train.dynamic && v.speed > 7) (c.dynamic = clamp(need * 1.6)), (c.brake = need > 0.5 ? (need - 0.5) * 1.4 : 0)
      else (c.dynamic = 0), (c.brake = Math.min(train.freight ? 0.55 : 0.75, need))
    } else if (e < 0) power(0), (c.brake = c.brake > 0.05 ? Math.max(0, c.brake - dt * 0.3) : 0)
  }
}
