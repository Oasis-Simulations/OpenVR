// Horizontal coordinates are metres, +x to the right and +s toward the finish.
// The renderer maps s to -Z. The simulation is independent of the display rate.
export const COURSE = 100
export const LIMIT = 60
export const PEOPLE = 128
export const WIDTH = 18
export const SPEED = 5.8
export const WARNING = 0.95
export const clamp = (v, min, max) => Math.max(min, Math.min(max, v))

export function randomSource(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

// A level starting area, gently rolling climb, then a flat run-out.
export function elevation(s) {
  const u = clamp((s - 4) / (COURSE - 4), 0, 1)
  return 13.5 * u * u * (3 - 2 * u) + 0.38 * Math.sin(4 * Math.PI * u) * Math.sin(Math.PI * u)
}

function field(random) {
  // Several athletes on the flanks give a sense of standing inside the pack.
  // Fill in the rest by spacing them around and behind the player.
  const spots = [
    [-1.39, 1.95],
    [1.61, 2.23],
    [0.87, 3.87],
    [-0.99, 4.74],
    [-0.24, 7.42],
    [2.92, 5.35],
    [-3.25, 4.16],
    [-2.03, 7.49],
    [0.92, -0.59],
    [-1.48, -0.98],
    [0.1, -2.45],
  ]
  while (spots.length < PEOPLE - 1) {
    const x = (random() * 2 - 1) * (WIDTH - 0.7)
    const s = random() * 21 - 6
    if (Math.abs(x) < 3 && s > -2 && s < 6) continue
    if (spots.some(([a, b]) => (x - a) ** 2 + (s - b) ** 2 < 1.6)) continue
    spots.push([x, s])
  }
  const numbers = new Set([1])
  return spots.map(([x, s], i) => {
    let bib
    do {
      bib = 2 + Math.floor(random() * 497)
    } while (numbers.has(bib))
    numbers.add(bib)
    const look = i < 6 ? [0, 1, 3, 2, 4, 5][i] : Math.floor(random() * 8)
    const size = i === 0 ? 1.045 : i === 1 ? 0.99 : 0.928 + 0.14 * random()
    // Faster and slower groups stay mixed, including alongside a full sprint.
    return {
      x,
      s,
      lane: x,
      speed: 0,
      pace: 4.05 + random() * 2.1,
      heading: (random() - 0.5) * 0.38,
      bib,
      look,
      size,
      build: 0.92 + random() * 0.17,
      stride: random(),
      idle: random(),
      lean: 0.03 + random() * 0.25,
      start: 0,
      stop: 0,
      mistake: null,
      fallen: null,
      safe: false,
    }
  })
}

// Give each finisher a place to brake beyond the stripe. The centre of the
// run-out is occupied by the signal's concrete footing.
function runout() {
  const slots = []
  for (let s = COURSE + 1.4; s < COURSE + 7.5; s += 1.14) {
    for (let x = -16.8; x < 17; x += 1.16) {
      if (Math.hypot(x, s - COURSE - 4) > 3.12) slots.push({ x, s })
    }
  }
  return slots
}

function destination(slots, p) {
  const target = COURSE + 1.65 + (p.bib % 23) * 0.22
  let best = Infinity,
    index = 0
  slots.forEach(({ x, s }, i) => {
    // Prefer a straight run to a nearby open spot. Penalize paths that
    // would clip the round signal base, even if the spot itself is clear.
    const dx = x - p.x,
      ds = s - p.s
    const t = clamp(((COURSE + 4 - p.s) * ds - p.x * dx) / (dx * dx + ds * ds), 0, 1)
    const clearance = Math.hypot(p.x + t * dx, p.s + t * ds - COURSE - 4)
    const cost = dx * dx + (s - target) ** 2 + (clearance < 2.95 ? 1e4 : 0)
    if (cost < best) {
      best = cost
      index = i
    }
  })
  return slots.splice(index, 1)[0]
}

function slowDown(p, dt) {
  const dx = p.destination.x - p.x,
    ds = p.destination.s - p.s
  const distance = Math.hypot(dx, ds)
  p.speed = Math.min(p.pace, Math.sqrt(11 * distance))
  if (distance > 0.01) {
    const travel = Math.min(distance, p.speed * dt)
    p.x += (dx / distance) * travel
    p.s += (ds / distance) * travel
    p.stride += travel / (3.35 * p.size)
    p.heading += (Math.atan2(dx, ds) - p.heading) * Math.min(1, dt * 7)
  } else {
    p.speed = 0
    p.idle += dt / 2.5
    p.heading += (-Math.sign(p.x) * 2.7 - p.heading) * dt * 1.8
  }
  p.lean += (p.speed / p.pace - p.lean) * Math.min(1, dt * 10)
}

export class Race {
  constructor(seed = Math.floor(Math.random() * 4294967296)) {
    this.random = randomSource(seed)
    this.people = field(this.random)
    this.slots = runout()
    this.player = { x: 0, s: 0, speed: 0, steps: 0 }
    this.phase = 'ready'
    this.phaseTime = 0
    this.clock = LIMIT
    this.alive = PEOPLE
    this.finished = 0
    this.cycle = 0
    this.paused = false
    this.events = []
  }

  get active() {
    return this.phase === 'green' || this.phase === 'warning' || this.phase === 'red'
  }

  get over() {
    return this.phase === 'shot' || this.phase === 'timeout' || this.phase === 'won'
  }

  get remaining() {
    return Math.max(0, Math.ceil(COURSE - this.player.s))
  }

  begin() {
    if (this.phase !== 'ready' || this.paused) return
    this.signal('green')
  }

  signal(phase) {
    this.phase = phase
    this.phaseTime = 0
    this.events.push({ type: phase })
    if (phase === 'green') {
      this.cycle++
      this.duration = this.cycle === 1 ? 3.8 : 1.55 + this.random() * 2.75
      for (const p of this.people) {
        if (p.fallen !== null || p.safe) continue
        p.start = 0.04 + 0.42 * this.random()
        p.stop = WARNING * (0.18 + 0.53 * this.random())
        p.mistake = null
      }
    } else if (phase === 'warning') {
      this.duration = WARNING
      const risk = this.cycle === 1 ? 0.145 : 0.095
      for (const p of this.people) {
        if (p.fallen === null && !p.safe && this.random() < risk) {
          // Some miss the stop. Others break cover well into the red light.
          p.mistake = this.random() < 0.44 ? 0 : 0.32 + this.random() * 1.23
        }
      }
    } else if (phase === 'red') {
      this.duration = 1.93 + this.random() * 2.17
    } else {
      this.player.speed = 0
      if (phase === 'shot' || phase === 'timeout') this.alive--
    }
  }

  // A non-zero direction already passed the input dead zone. Looking around,
  // including real headset motion, never supplies this movement vector.
  tick(dt, right = 0, forward = 0, yaw = 0) {
    if (this.paused) return
    const amount = Math.hypot(right, forward)
    if (this.phase === 'ready' && amount > 0) this.begin()
    while (dt > 1e-9) {
      const step = Math.min(
        dt,
        1 / 60,
        this.active ? Math.min(this.duration - this.phaseTime, this.clock) : Infinity,
      )
      if (this.active && this.phase === 'red' && amount > 0) this.signal('shot')
      if (this.active) {
        const v = SPEED / Math.max(1, amount)
        const p = this.player
        const x = p.x,
          s = p.s
        p.x = clamp(
          x + v * (right * Math.cos(yaw) - forward * Math.sin(yaw)) * step,
          -WIDTH + 0.45,
          WIDTH - 0.45,
        )
        p.s = clamp(s + v * (right * Math.sin(yaw) + forward * Math.cos(yaw)) * step, -7, COURSE)
        const travel = Math.hypot(p.x - x, p.s - s)
        p.steps += travel / 3.35
        p.speed = step > 0 ? travel / step : 0
        this.clock = Math.max(0, this.clock - step)
      }
      this.crowd(step)
      this.phaseTime += step
      dt -= step
      if (!this.active) continue
      if (this.player.s >= COURSE) this.signal('won')
      else if (this.clock < 1e-9) this.signal('timeout')
      else if (this.duration - this.phaseTime < 1e-9) {
        this.signal(this.phase === 'green' ? 'warning' : this.phase === 'warning' ? 'red' : 'green')
        if (this.phase === 'red' && amount > 0) this.signal('shot')
      }
    }
  }

  crowd(dt) {
    const time = this.phaseTime
    for (const p of this.people) {
      if (p.fallen !== null) {
        p.fallen += dt
        continue
      }
      if (p.safe) {
        slowDown(p, dt)
        continue
      }
      if (this.phase === 'ready') {
        p.idle += dt / 2.5
        continue
      }
      if (!this.active) continue
      let move = this.phase === 'green' ? time >= p.start : time < p.stop || p.mistake === 0
      if (this.phase === 'red') {
        move = p.mistake !== null && time >= p.mistake
        if (move) {
          p.fallen = 0
          p.speed = 0
          this.alive--
          this.events.push({ type: 'hit', runner: p })
          continue
        }
      }
      p.speed = move
        ? Math.min(p.pace, p.speed + 17 * dt)
        : this.phase === 'red'
          ? 0
          : Math.max(0, p.speed - 27 * dt)
      if (p.speed > 0) {
        const sway = Math.sin(p.s * 0.25 + p.bib) * 0.61
        const dx = p.x - this.player.x,
          ds = p.s - this.player.s
        const avoid = Math.max(0, 1 - Math.abs(ds) / 2.8) * Math.max(0, 1.4 - Math.abs(dx))
        const side = Math.abs(this.player.x) > WIDTH - 1.5 ? -Math.sign(this.player.x) : Math.sign(dx || 1)
        const spread = clamp((p.s - COURSE + 18) / 9, 0, 1) * 3.35 * (Math.sign(p.lane) - p.lane / WIDTH)
        const shift = clamp(p.lane + spread - p.x + sway + side * avoid * 3.5, -1.65, 1.65)
        p.heading += (shift * 0.19 - p.heading) * dt * 6
        p.s += p.speed * dt
        p.x += shift * p.speed * dt * 0.19
        p.stride += (p.speed * dt) / (3.35 * p.size)
      }
      if (this.phase !== 'red' || move) {
        const target = p.speed > 0 ? Math.max(0.4, p.speed / p.pace) : 0
        p.lean += (target - p.lean) * Math.min(1, dt * 10)
      }
      if (p.s >= COURSE) {
        this.finished++
        p.safe = true
        p.destination = destination(this.slots, p)
      }
    }
    if (this.active && this.phase !== 'red') this.separate()
  }

  separate() {
    // NPCs yield to the player. No collision impulse can move the camera or
    // make someone fail a stop, and fallen athletes remain on the field.
    for (let i = 0; i < this.people.length; i++) {
      const p = this.people[i]
      if (p.fallen !== null || p.safe) continue
      for (let j = i + 1; j < this.people.length; j++) {
        const other = this.people[j]
        const dx = p.x - other.x
        if (Math.abs(dx) > 0.78 || other.safe || other.fallen !== null) continue
        const ds = p.s - other.s
        if (Math.abs(ds) > 0.78) continue
        const distance = Math.hypot(dx, ds)
        if (distance >= 0.78) continue
        const nudge = ((0.78 - distance) * 0.5) / (distance || 1)
        p.x += nudge * dx
        other.x -= nudge * dx
        p.s += nudge * ds
        other.s -= nudge * ds
      }
      const dx = p.x - this.player.x,
        ds = p.s - this.player.s
      if (Math.abs(ds) < 1.05 && Math.abs(dx) < 1.05) {
        const gap = Math.sqrt(1.05 ** 2 - ds ** 2)
        if (Math.abs(dx) < gap) {
          const side = Math.abs(this.player.x) > WIDTH - 1.5 ? -Math.sign(this.player.x) : Math.sign(dx || 1)
          p.x = this.player.x + side * gap
        }
      }
      p.x = clamp(p.x, -WIDTH + 0.35, WIDTH - 0.35)
    }
  }
}
