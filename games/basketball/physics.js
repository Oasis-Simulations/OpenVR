// Ball flight and contact, in SI units. +Y is up. The rim centre is the
// origin on the floor plan and the court runs toward +Z.
//
// Flight: gravity, buoyancy, quadratic drag and Magnus lift.
// Contact: one impulse per touch with normal restitution and Coulomb
// friction on a thin spherical shell, so spin changes every bounce.
// Constants and their sources are listed in README.md.

export const G = 9.81
export const AIR = 1.2
// Drag falls through a crisis near 5 m/s: wind-tunnel and drop-test
// figures for a size 7 ball sit near 0.54 below it and 0.3–0.4 above.
// The upper figure allows for seams turning through the airflow.
const DRAG_SLOW = 0.54
const DRAG_FAST = 0.4
const DRAG_CRISIS = 5.2
const DRAG_WIDTH = 0.4
// Lift from spin, C_L against the spin parameter S = r·ω/v. No one has
// published it for a basketball; this is the fit to spinning-ball data
// that every sports-ball model borrows.
const LIFT_MAX = 0.4
const SPIN_DECAY = 30 // seconds for spin to fall by 1/e
const SHELL = 2 / 3 // I = ⅔·m·r²
const STEP = 1 / 480
const REST_SPEED = 0.22
// Contacts are resolved where they begin, to this depth.
const TOUCH = 1e-4
// How stiff a ball and the free end of a bolted rim are, in N/m.
const BALL_SPRING = 45000
const RIM_SPRING = 40000
// The share of the energy a rim takes up that it hands back in time.
const RIM_RETURN = 0.2

export const HOOP = {
  y: 3.048,
  inner: 0.2286,
  rod: 0.008,
  boardZ: -0.381,
  boardW: 1.829,
  boardH: 1.067,
  boardBottom: 2.896,
  boardT: 0.032,
  poleZ: -1.74,
  poleR: 0.057,
}
// The rod's centre line.
HOOP.ring = HOOP.inner + HOOP.rod
HOOP.ringY = HOOP.y - HOOP.rod

export const COURT = {
  halfWidth: 7.62,
  baseline: -1.6,
  far: 12.73,
  freeThrow: 4.191,
  arc: 6.75,
  corner: 6.6,
  laneHalf: 1.829,
  fence: { x: 9.6, back: -3.4, front: 15.2, height: 3.66 },
}

export const BALLS = {
  leather: { label: 'Size 7 composite', r: 0.1193, m: 0.62, floor: 0.79, grip: 0.62 },
  rubber: { label: 'Size 7 street rubber', r: 0.1193, m: 0.61, floor: 0.82, grip: 0.72 },
  six: { label: 'Size 6 composite', r: 0.1152, m: 0.54, floor: 0.79, grip: 0.62 },
}

// Restitution here is the surface's share. A ball's own floor value
// scales each one, so a livelier ball is livelier everywhere. Friction
// lands on the measured 0.5 for a rim and 0.6 for a board.
const SURFACE = {
  floor: { e: 1, mu: 1 },
  board: { e: 0.95, mu: 0.97 },
  rim: { e: 1, mu: 0.8 },
  bracket: { e: 0.8, mu: 0.8 },
  post: { e: 0.78, mu: 0.8 },
  fence: { e: 0.42, mu: 1.3 },
  prop: { e: 0.6, mu: 1 },
}

const v3 = (x = 0, y = 0, z = 0) => ({ x, y, z })

export function threePointer(x, z) {
  return Math.abs(x) > COURT.corner || Math.hypot(x, z) > COURT.arc
}

export function createBall(kind = 'leather') {
  return {
    ...BALLS[kind],
    kind,
    p: v3(),
    v: v3(),
    w: v3(),
    q: { x: 0, y: 0, z: 0, w: 1 },
    held: false,
    asleep: false,
    still: 0,
    armed: 0,
    below: true,
    air: 0,
    squash: 0,
  }
}

export function dragCoefficient(speed) {
  return DRAG_FAST + (DRAG_SLOW - DRAG_FAST) / (1 + Math.exp((speed - DRAG_CRISIS) / DRAG_WIDTH))
}
export function liftCoefficient(S) {
  return Math.min(LIFT_MAX, S < 0.1 ? 1.5 * S : 0.09 + 0.6 * S)
}

// Acceleration in free flight. `wind` is the air's own velocity.
function flight(b, wind, out) {
  const rx = b.v.x - wind.x,
    ry = b.v.y - wind.y,
    rz = b.v.z - wind.z
  const speed = Math.hypot(rx, ry, rz)
  const area = Math.PI * b.r * b.r
  const drag = (-0.5 * AIR * dragCoefficient(speed) * area * speed) / b.m
  // Only spin across the airflow lifts. The force lies along ω × v.
  const cx = b.w.y * rz - b.w.z * ry,
    cy = b.w.z * rx - b.w.x * rz,
    cz = b.w.x * ry - b.w.y * rx
  const cross = Math.hypot(cx, cy, cz)
  let lift = 0
  if (cross > 1e-9 && speed > 1e-6) lift = (0.5 * AIR * area * liftCoefficient((b.r * cross) / (speed * speed)) * speed * speed) / (b.m * cross)
  const buoyancy = (AIR * (4 / 3) * Math.PI * b.r ** 3 * G) / b.m
  out.x = drag * rx + lift * cx
  out.y = drag * ry + lift * cy - G + buoyancy
  out.z = drag * rz + lift * cz
}

const a0 = v3(),
  a1 = v3()
function advance(b, h, wind) {
  // Heun's method keeps a one-second shot within a millimetre of the
  // converged path at this step.
  flight(b, wind, a0)
  const { p, v } = b
  const vx = v.x,
    vy = v.y,
    vz = v.z
  v.x += a0.x * h
  v.y += a0.y * h
  v.z += a0.z * h
  flight(b, wind, a1)
  v.x = vx + 0.5 * (a0.x + a1.x) * h
  v.y = vy + 0.5 * (a0.y + a1.y) * h
  v.z = vz + 0.5 * (a0.z + a1.z) * h
  p.x += 0.5 * (vx + v.x) * h
  p.y += 0.5 * (vy + v.y) * h
  p.z += 0.5 * (vz + v.z) * h
  const decay = Math.exp(-h / SPIN_DECAY)
  b.w.x *= decay
  b.w.y *= decay
  b.w.z *= decay
}

function turn(b, h) {
  const { q, w } = b
  const x = w.x * h * 0.5,
    y = w.y * h * 0.5,
    z = w.z * h * 0.5
  const qx = q.x + x * q.w + y * q.z - z * q.y
  const qy = q.y + y * q.w + z * q.x - x * q.z
  const qz = q.z + z * q.w + x * q.y - y * q.x
  const qw = q.w - x * q.x - y * q.y - z * q.z
  const n = 1 / Math.hypot(qx, qy, qz, qw)
  q.x = qx * n
  q.y = qy * n
  q.z = qz * n
  q.w = qw * n
}

// One touch. n points from the surface into the ball. Returns the
// closing speed, or 0 when the ball was already leaving.
function bounce(b, nx, ny, nz, depth, e, mu) {
  const { p, v, w, r, m } = b
  p.x += nx * depth
  p.y += ny * depth
  p.z += nz * depth
  // The contact point sits at −r·n from the centre.
  const cx = v.x - r * (w.y * nz - w.z * ny),
    cy = v.y - r * (w.z * nx - w.x * nz),
    cz = v.z - r * (w.x * ny - w.y * nx)
  const vn = cx * nx + cy * ny + cz * nz
  if (vn >= 0) return 0
  if (-vn < REST_SPEED) e = 0
  const jn = -(1 + e) * vn
  let tx = cx - vn * nx,
    ty = cy - vn * ny,
    tz = cz - vn * nz
  const slip = Math.hypot(tx, ty, tz)
  // Stopping the slip of a shell takes 2/5 of it as linear change. Past
  // the friction cone the ball slides and keeps the rest.
  let jt = slip / (1 + 1 / SHELL)
  if (jt > mu * jn) jt = mu * jn
  if (slip > 1e-9) {
    tx *= -jt / slip
    ty *= -jt / slip
    tz *= -jt / slip
  } else tx = ty = tz = 0
  v.x += jn * nx + tx
  v.y += jn * ny + ty
  v.z += jn * nz + tz
  const k = -1 / (SHELL * r)
  w.x += k * (ny * tz - nz * ty)
  w.y += k * (nz * tx - nx * tz)
  w.z += k * (nx * ty - ny * tx)
  b.squash = Math.max(b.squash, Math.min(1, (-vn * Math.sqrt(m / BALL_SPRING)) / (r * 0.35)))
  return -vn
}

function box(cx, cy, cz, hx, hy, hz, surface) {
  return { cx, cy, cz, hx, hy, hz, surface }
}
function capsule(ax, ay, az, bx, by, bz, r, surface) {
  return { ax, ay, az, bx, by, bz, r, surface }
}

export function createWorld(options = {}) {
  const world = {
    balls: [],
    events: [],
    wind: v3(),
    doubleRim: !!options.doubleRim,
    net: null,
    time: 1,
    boxes: [],
    capsules: [],
  }
  const H = HOOP
  world.boxes.push(
    box(0, H.boardBottom + H.boardH / 2, H.boardZ - H.boardT / 2, H.boardW / 2, H.boardH / 2, H.boardT / 2, 'board'),
    // The plate that carries the ring off the board.
    // A thin plate behind the rod's centre line and below its crown, so
    // a ball always meets the round rim first.
    box(0, H.ringY - 0.003, (H.boardZ - H.ring - 0.004) / 2, 0.075, 0.005, (-H.ring - 0.004 - H.boardZ) / 2, 'bracket'),
  )
  const F = COURT.fence
  const mid = (F.back + F.front) / 2,
    span = (F.front - F.back) / 2
  world.boxes.push(
    box(0, F.height / 2, F.back, F.x, F.height / 2, 0.02, 'fence'),
    box(0, F.height / 2, F.front, F.x, F.height / 2, 0.02, 'fence'),
    box(-F.x, F.height / 2, mid, 0.02, F.height / 2, span, 'fence'),
    box(F.x, F.height / 2, mid, 0.02, F.height / 2, span, 'fence'),
  )
  world.capsules.push(
    capsule(0, 0, H.poleZ, 0, 2.95, H.poleZ, H.poleR, 'post'),
    capsule(0, 2.95, H.poleZ, 0, 3.36, H.poleZ + 0.42, H.poleR, 'post'),
    capsule(0, 3.36, H.poleZ + 0.42, 0, 3.4, H.boardZ - 0.07, H.poleR, 'post'),
  )
  let carry = 0

  function hit(b, surface, speed) {
    if (speed > 0.12) world.events.push({ type: 'hit', ball: b, surface, speed, x: b.p.x, y: b.p.y, z: b.p.z })
    if (speed > 0) b.touched = surface
  }

  // The rod of a ring at height y. Returns how deep the ball sits in it.
  function ring(b, y, e, mu, solve) {
    const { p, r } = b
    const flat = Math.hypot(p.x, p.z)
    if (flat < 1e-6) return 0
    // The nearest point of the rod's centre circle.
    const qx = (p.x / flat) * H.ring,
      qz = (p.z / flat) * H.ring
    const dx = p.x - qx,
      dy = p.y - y,
      dz = p.z - qz
    const d = Math.hypot(dx, dy, dz)
    if (d >= r + H.rod || d < 1e-6) return 0
    if (!solve) return r + H.rod - d
    // A ring bolted at the back bends like a diving board. A ball and
    // the ring's free end are about equally stiff, so a blow there is
    // shared between two springs, and the ring is still on its way down
    // when the ball leaves. Near the bolts, and for a sideways blow,
    // the ring hardly moves and the ball keeps its bounce.
    const front = (1 + qz / H.ring) / 2
    const lever = front * front * (dy / d) * (dy / d)
    const spring = world.doubleRim ? RIM_SPRING * 3 : RIM_SPRING
    const taken = (BALL_SPRING * lever) / (BALL_SPRING * lever + spring)
    const give = Math.sqrt(1 - (1 - RIM_RETURN) * taken)
    const speed = bounce(b, dx / d, dy / d, dz / d, r + H.rod - d, e * give, mu)
    if (speed) {
      // One event for each separate touch, however long the ball rolls.
      if (world.time - (b.rimAt ?? -1) > 0.03) world.events.push({ type: 'rim', ball: b, speed, x: qx, z: qz })
      b.rimAt = world.time
      hit(b, 'rim', speed)
    }
    return 0
  }

  // Every surface the ball overlaps. With `solve` unset this only
  // returns the deepest overlap and changes nothing.
  function contact(b, solve) {
    const { p, r } = b
    const e = b.floor,
      mu = b.grip
    let deep = 0
    if (p.y < r) {
      if (solve) {
        hit(b, 'floor', bounce(b, 0, 1, 0, r - p.y, e, mu))
        b.grounded = true
      } else deep = r - p.y
    }
    if (p.y > 2.4 && p.y < 4.3 && Math.abs(p.x) < 1.2 && p.z < 0.6) {
      const s = SURFACE.rim
      deep = Math.max(deep, ring(b, H.ringY, e * s.e, mu * s.mu, solve))
      if (world.doubleRim) deep = Math.max(deep, ring(b, H.ringY - 0.019, e * s.e, mu * s.mu, solve))
    }
    for (const o of world.boxes) {
      const dx = p.x - Math.max(o.cx - o.hx, Math.min(p.x, o.cx + o.hx)),
        dy = p.y - Math.max(o.cy - o.hy, Math.min(p.y, o.cy + o.hy)),
        dz = p.z - Math.max(o.cz - o.hz, Math.min(p.z, o.cz + o.hz))
      const d2 = dx * dx + dy * dy + dz * dz
      if (d2 >= r * r) continue
      const s = SURFACE[o.surface]
      if (d2 > 1e-10) {
        const d = Math.sqrt(d2)
        if (solve) hit(b, o.surface, bounce(b, dx / d, dy / d, dz / d, r - d, e * s.e, mu * s.mu))
        else deep = Math.max(deep, r - d)
        continue
      }
      // The centre is inside a thin panel. Leave across its thinnest
      // side, back the way the ball came.
      const thin = o.hx <= o.hy && o.hx <= o.hz ? 'x' : o.hy <= o.hz ? 'y' : 'z'
      const off = p[thin] - o['c' + thin],
        half = o['h' + thin]
      const side = -Math.sign(b.v[thin]) || Math.sign(off) || 1
      const depth = r + half + side * -off
      if (solve) hit(b, o.surface, bounce(b, thin === 'x' ? side : 0, thin === 'y' ? side : 0, thin === 'z' ? side : 0, depth, e * s.e, mu * s.mu))
      else deep = Math.max(deep, depth)
    }
    for (const o of world.capsules) {
      const ex = o.bx - o.ax,
        ey = o.by - o.ay,
        ez = o.bz - o.az
      let t = ((p.x - o.ax) * ex + (p.y - o.ay) * ey + (p.z - o.az) * ez) / (ex * ex + ey * ey + ez * ez)
      t = Math.max(0, Math.min(1, t))
      const dx = p.x - o.ax - ex * t,
        dy = p.y - o.ay - ey * t,
        dz = p.z - o.az - ez * t
      const d = Math.hypot(dx, dy, dz)
      if (d >= r + o.r || d < 1e-6) continue
      const s = SURFACE[o.surface]
      if (solve) hit(b, o.surface, bounce(b, dx / d, dy / d, dz / d, r + o.r - d, e * s.e, mu * s.mu))
      else deep = Math.max(deep, r + o.r - d)
    }
    return deep
  }

  const p0 = v3(),
    v0 = v3(),
    w0 = v3(),
    p1 = v3(),
    v1 = v3(),
    w1 = v3()
  const mix = (out, a, b, k) => {
    out.x = a.x + (b.x - a.x) * k
    out.y = a.y + (b.y - a.y) * k
    out.z = a.z + (b.z - a.z) * k
  }
  // One step of flight. A ball that meets something on the way is taken
  // back to the moment they touch, bounced there, and flown on for the
  // rest of the step. Bouncing it from wherever the step happened to end
  // would tilt the rim's push by several degrees.
  function move(b) {
    let left = STEP
    b.grounded = false
    for (let pass = 0; pass < 4 && left > 1e-7; pass++) {
      Object.assign(p0, b.p)
      Object.assign(v0, b.v)
      Object.assign(w0, b.w)
      advance(b, left, world.wind)
      if (contact(b, false) <= TOUCH) break
      Object.assign(p1, b.p)
      Object.assign(v1, b.v)
      Object.assign(w1, b.w)
      // The path within one step is straight to a few hundredths of a
      // millimetre.
      let lo = 0,
        hi = 1
      for (let i = 0; i < 12; i++) {
        const mid = (lo + hi) / 2
        mix(b.p, p0, p1, mid)
        if (contact(b, false) > TOUCH) hi = mid
        else lo = mid
      }
      mix(b.p, p0, p1, hi)
      mix(b.v, v0, v1, hi)
      mix(b.w, w0, w1, hi)
      contact(b, true)
      left *= 1 - hi
    }
    // Resting and rolling contacts, too shallow to need the above.
    contact(b, true)
    if (b.grounded) {
      // Rolling resistance, about a quarter of a metre a second each
      // second on asphalt, and the scrub of a spinning contact patch.
      const roll = Math.hypot(b.v.x, b.v.z)
      const k = Math.max(0, 1 - (0.25 / Math.max(roll, 0.02)) * STEP)
      b.v.x *= k
      b.v.z *= k
      b.w.x *= k
      b.w.z *= k
      b.w.y *= 1 - 3 * STEP
    }
  }

  function pairs() {
    const list = world.balls
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i],
          b = list[j]
        if ((a.held || a.asleep) && (b.held || b.asleep)) continue
        const dx = b.p.x - a.p.x,
          dy = b.p.y - a.p.y,
          dz = b.p.z - a.p.z
        const d = Math.hypot(dx, dy, dz),
          reach = a.r + b.r
        if (d >= reach || d < 1e-6) continue
        const nx = dx / d,
          ny = dy / d,
          nz = dz / d
        const fixedA = a.held,
          fixedB = b.held
        const wa = fixedA ? 0 : 1 / a.m,
          wb = fixedB ? 0 : 1 / b.m
        const push = (reach - d) / (wa + wb)
        a.p.x -= nx * push * wa
        a.p.y -= ny * push * wa
        a.p.z -= nz * push * wa
        b.p.x += nx * push * wb
        b.p.y += ny * push * wb
        b.p.z += nz * push * wb
        const vn = (b.v.x - a.v.x) * nx + (b.v.y - a.v.y) * ny + (b.v.z - a.v.z) * nz
        if (vn >= 0) continue
        const j2 = (-(1 + (-vn < REST_SPEED ? 0 : 0.7)) * vn) / (wa + wb)
        a.v.x -= nx * j2 * wa
        a.v.y -= ny * j2 * wa
        a.v.z -= nz * j2 * wa
        b.v.x += nx * j2 * wb
        b.v.y += ny * j2 * wb
        b.v.z += nz * j2 * wb
        a.asleep = b.asleep = false
        a.still = b.still = 0
        if (-vn > 0.3) {
          world.events.push({ type: 'hit', ball: b, surface: 'ball', speed: -vn, ...b.p })
          world.events.push({ type: 'hit', ball: a, surface: 'ball', speed: -vn, ...a.p, echo: true })
        }
      }
  }

  // A basket is a ball that comes down through the ring and keeps going
  // down. One that came up through it first has not scored.
  function gates(b, y0) {
    const { p, v } = b
    const flat = Math.hypot(p.x, p.z)
    if (b.armed && !b.crossed && y0 >= H.y && p.y < H.y && v.y < 0) {
      b.crossed = true
      world.events.push({ type: 'plane', ball: b, x: p.x, z: p.z, vx: v.x, vy: v.y, vz: v.z, t: world.time })
    }
    if (y0 >= H.y && p.y < H.y) b.through = flat < H.inner && !b.under ? world.time : 0
    else if (y0 < H.y && p.y >= H.y) {
      if (flat < H.inner && !b.through) b.under = true
      b.through = 0
    }
    // The net may carry the ball well off the axis before it drops out.
    const low = H.y - 0.3
    if (b.through && y0 >= low && p.y < low) {
      if (flat < 0.6 && world.time - b.through < 1.5) world.events.push({ type: 'score', ball: b })
      b.through = 0
    }
  }

  function substep() {
    world.time += STEP
    for (const b of world.balls) {
      if (b.held || b.asleep) continue
      const y0 = b.p.y
      move(b)
      turn(b, STEP)
      gates(b, y0)
      b.air = b.grounded ? 0 : b.air + STEP
      if (b.squash > 0) b.squash = Math.max(0, b.squash - STEP * 9)
      const speed = Math.hypot(b.v.x, b.v.y, b.v.z)
      if (b.grounded && speed < 0.05 && Math.hypot(b.w.x, b.w.y, b.w.z) < 0.5) {
        b.still += STEP
        if (b.still > 0.4) {
          b.asleep = true
          b.v.x = b.v.y = b.v.z = b.w.x = b.w.y = b.w.z = 0
          world.events.push({ type: 'rest', ball: b })
        }
      } else b.still = 0
      const F2 = COURT.fence
      if (b.p.y < -1 || Math.abs(b.p.x) > F2.x + 12 || b.p.z < F2.back - 12 || b.p.z > F2.front + 12) {
        b.asleep = true
        world.events.push({ type: 'lost', ball: b })
      }
    }
    pairs()
    world.net?.step(STEP, world.balls)
  }

  world.add = (kind) => {
    const b = createBall(kind)
    world.balls.push(b)
    return b
  }
  world.step = (dt) => {
    carry += Math.min(dt, 0.1)
    let n = 0
    while (carry >= STEP && n++ < 60) {
      substep()
      carry -= STEP
    }
    if (n >= 60) carry = 0
  }
  // Start a tracked attempt. Used by every input method. A release that
  // was noticed `since` seconds after it happened has been in the air
  // that long, under the same air and contacts as the rest of its flight.
  world.launch = (b, p, v, w, since = 0) => {
    Object.assign(b.p, p)
    Object.assign(b.v, v)
    Object.assign(b.w, w)
    b.held = b.asleep = false
    b.still = 0
    b.through = 0
    b.crossed = false
    b.under = false
    b.armed = world.time
    b.touched = ''
    b.air = 0
    since = Math.min(0.5, Math.max(0, since || 0))
    const whole = Math.floor(since / STEP)
    for (let i = 0; i < whole; i++) {
      const y0 = b.p.y
      move(b)
      turn(b, STEP)
      gates(b, y0)
      b.air = b.grounded ? 0 : b.air + STEP
    }
    const rest = since - whole * STEP
    if (rest > 1e-6 && !b.grounded) {
      advance(b, rest, world.wind)
      turn(b, rest)
    }
  }
  world.wake = (b) => {
    b.asleep = false
    b.still = 0
  }
  return world
}

// Flight alone is smooth enough to take in longer steps than contact.
const FLY = 1 / 120

// The same flight without any contact: where a release would cross the
// rim's height on the way down. Positions are relative to the rim centre.
export function predict(p, v, w, ball = BALLS.leather, wind = v3(), limit = 4) {
  const b = { ...ball, p: { ...p }, v: { ...v }, w: { ...w } }
  let apex = p.y,
    t = 0
  while (t < limit) {
    const y0 = b.p.y,
      x0 = b.p.x,
      z0 = b.p.z,
      vx = b.v.x,
      vy = b.v.y,
      vz = b.v.z
    advance(b, FLY, wind)
    t += FLY
    if (b.p.y > apex) apex = b.p.y
    if (b.v.y < 0 && y0 >= HOOP.y && b.p.y < HOOP.y) {
      // Within the step the path is a parabola.
      const ay = (b.v.y - vy) / FLY
      const fall = y0 - HOOP.y
      const root = Math.sqrt(Math.max(0, vy * vy - 2 * ay * fall))
      const s = Math.abs(ay) > 1e-9 ? (-vy - root) / ay : fall / -vy
      const k = Math.max(0, Math.min(1, s / FLY))
      const ax = (b.v.x - vx) / FLY,
        az = (b.v.z - vz) / FLY
      const ex = vx + ax * s,
        ey = vy + ay * s,
        ez = vz + az * s
      return {
        x: x0 + vx * s + 0.5 * ax * s * s,
        z: z0 + vz * s + 0.5 * az * s * s,
        t: t - FLY * (1 - k),
        apex,
        speed: Math.hypot(ex, ey, ez),
        entry: (Math.atan2(-ey, Math.hypot(ex, ez)) * 180) / Math.PI,
        vx: ex,
        vy: ey,
        vz: ez,
      }
    }
    if (b.p.y < 0) break
  }
  return null
}

// Distance from a point to the stretch of path between two samples.
function reach(ax, ay, bx, by, px, py) {
  const ex = bx - ax,
    ey = by - ay
  const size = ex * ex + ey * ey
  const k = size > 0 ? Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey) / size)) : 0
  return Math.hypot(ax + ex * k - px, ay + ey * k - py)
}

// Where a shot aimed straight at the basket passes the front and back
// of the rim: the smallest gap between the ball and each side of the
// ring on the way down, in metres. Negative means it would touch. `up`
// is the same for the front of the rim on the way up, and `down` says
// whether the ball ever came down through the rim's height at all.
function gaps(p, v, w, ball, wind, far, ux, uz) {
  const b = { ...ball, p: { ...p }, v: { ...v }, w: { ...w } }
  const size = ball.r + HOOP.rod
  let front = Infinity,
    back = Infinity,
    up = Infinity,
    down = false
  for (let t = 0; t < 4; t += FLY) {
    const a0 = (b.p.x - p.x) * ux + (b.p.z - p.z) * uz,
      y0 = b.p.y
    advance(b, FLY, wind)
    const a1 = (b.p.x - p.x) * ux + (b.p.z - p.z) * uz,
      y1 = b.p.y
    if (Math.max(y0, y1) > HOOP.y - 0.3 && Math.min(y0, y1) < HOOP.y + 0.3) {
      const f = reach(a0, y0, a1, y1, far - HOOP.ring, HOOP.ringY) - size
      if (b.v.y < 0) {
        front = Math.min(front, f)
        back = Math.min(back, reach(a0, y0, a1, y1, far + HOOP.ring, HOOP.ringY) - size)
      } else up = Math.min(up, f)
    }
    if (b.v.y < 0 && y0 >= HOOP.y && y1 < HOOP.y) down = true
    if (b.v.y < 0 && y1 < HOOP.y - 0.3) break
  }
  // A shot that never gets over the rim is short by its whole miss.
  if (!down) return { front: -far, back: far, up, down }
  return { front, back, up, down }
}

let cached = null

// The release speed that gives a shot from p, at this elevation, the
// most room on both sides of the rim: the middle of the clean window.
// `room` is that clearance in metres. Below zero there is no clean
// window at this arc, and the speed is only the least bad one. Null
// when no speed at this arc brings the ball down onto the rim, either
// because it cannot reach or because it is too flat from too close.
export function idealRelease(p, elevation, backspin, ball = BALLS.leather, wind = v3()) {
  const key = [p.x, p.y, p.z, elevation, backspin, ball.r, ball.m, wind.x, wind.y, wind.z]
  if (cached && key.every((value, i) => value === cached.key[i])) return cached.value
  const far = Math.hypot(p.x, p.z)
  let value = null
  if (far >= 0.05) {
    const ux = -p.x / far,
      uz = -p.z / far
    const c = Math.cos(elevation),
      s = Math.sin(elevation)
    // Backspin turns about the axis to the shooter's right.
    const w = { x: -uz * backspin, y: 0, z: ux * backspin }
    const at = (speed) => gaps(p, { x: ux * c * speed, y: s * speed, z: uz * c * speed }, w, ball, wind, far, ux, uz)
    let lo = 1,
      hi = 18
    const top = at(hi)
    if (top.front - top.back >= 0) {
      for (let i = 0; i < 20; i++) {
        const mid = (lo + hi) / 2
        const gap = at(mid)
        if (gap.front - gap.back < 0) lo = mid
        else hi = mid
      }
      const gap = at(hi)
      // Where the clearances really meet, not a jump from under the rim
      // to over the back of it.
      if (gap.down && Math.abs(gap.front - gap.back) < 0.02) value = { speed: (lo + hi) / 2, room: Math.min(gap.front, gap.back, gap.up) }
    }
  }
  cached = { key, value }
  return value
}

// That speed alone. With `deep` set, the shot is instead sent that far
// past the rim's centre.
export function speedFor(p, elevation, backspin, ball = BALLS.leather, wind = v3(), deep = null) {
  if (deep === null) return idealRelease(p, elevation, backspin, ball, wind)?.speed ?? null
  const far = Math.hypot(p.x, p.z)
  if (far < 0.05) return null
  const ux = -p.x / far,
    uz = -p.z / far
  const c = Math.cos(elevation),
    s = Math.sin(elevation)
  const w = { x: -uz * backspin, y: 0, z: ux * backspin }
  const miss = (speed) => {
    const hit = predict(p, { x: ux * c * speed, y: s * speed, z: uz * c * speed }, w, ball, wind)
    if (!hit) return -far
    return (hit.x - p.x) * ux + (hit.z - p.z) * uz - far - deep
  }
  let lo = 1,
    hi = 18
  if (miss(hi) < 0) return null
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2
    if (miss(mid) < 0) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

// The ideal shot comes down through the middle of the rim. Shooters are
// often coached to aim a little deeper, because a ball off the back rim
// can still drop and one off the front rarely does.
export const DEEP = 0

export const backspinAxis = (ux, uz) => ({ x: -uz, y: 0, z: ux })

// Fly one release against the hoop alone, with no net and no other
// ball, and say whether it scores.
export function outcome(p, v, w, ball = BALLS.leather, options = {}) {
  const world = createWorld(options)
  const b = world.add(ball.kind ?? 'leather')
  b.r = ball.r
  b.m = ball.m
  b.floor = ball.floor
  b.grip = ball.grip
  world.launch(b, p, v, w)
  for (let t = 0; t < 5; t += 1 / 60) {
    world.step(1 / 60)
    for (const e of world.events) {
      if (e.type === 'score') return true
      if (e.type === 'hit' && (e.surface === 'floor' || e.surface === 'fence')) return false
    }
    world.events.length = 0
  }
  return false
}
