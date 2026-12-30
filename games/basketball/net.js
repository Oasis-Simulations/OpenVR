import { HOOP } from './physics.js'

// A 12-loop diamond net as particles joined by cords that can go slack
// but hardly stretch. The ball spreads the lower rows on its way through,
// which shortens the net and flicks its hem upward, as on a real swish.
//
// What the net does to the ball is worked out separately, from where the
// ball is inside it. The rules say a net must "check the ball
// momentarily": it soaks up the sideways travel, so a made shot drops
// almost straight down, and it squeezes the ball through its narrow end.
// Nobody has published how much speed that takes off, so the strengths
// below are set by eye against slow-motion footage and can only ever
// slow a ball, never throw it.
const COLS = 12
const ROWS = 8
const LENGTH = 0.43
const G = 9.81

// Row radii of a hanging regulation net. The hem is narrower than the ball.
const PROFILE = [1, 0.95, 0.87, 0.77, 0.67, 0.58, 0.51, 0.46]

// catch: how hard the far wall hauls a ball back, per metre of bulge.
// squeeze: drag per metre the cords are spread beyond their hang.
// mass: the net's own weight in kilograms, which the ball has to move.
export const NETS = {
  nylon: { label: 'Nylon', damping: 0.012, shape: 0.02, catch: 1500, rub: 0.45, squeeze: 1000, mass: 0.09 },
  chain: { label: 'Chain', damping: 0.004, shape: 0.006, catch: 2400, rub: 0.3, squeeze: 800, mass: 0.7 },
}

// How wide the net hangs at a depth below the rim.
function width(depth) {
  const at = Math.max(0, Math.min(ROWS - 1, (depth / LENGTH) * (ROWS - 1)))
  const i = Math.min(ROWS - 2, Math.floor(at))
  return HOOP.ring * (PROFILE[i] + (PROFILE[i + 1] - PROFILE[i]) * (at - i))
}

export function createNet(kind = 'nylon') {
  const count = COLS * ROWS
  const p = new Float32Array(count * 3),
    last = new Float32Array(count * 3),
    home = new Float32Array(count * 3)
  const cords = [],
    hoops = []
  const index = (i, j) => ((i + COLS) % COLS) + j * COLS
  const top = HOOP.ringY - HOOP.rod
  for (let j = 0; j < ROWS; j++)
    for (let i = 0; i < COLS; i++) {
      const a = ((i + 0.5 * (j % 2)) / COLS) * Math.PI * 2
      const r = HOOP.ring * PROFILE[j]
      const o = index(i, j) * 3
      home[o] = Math.sin(a) * r
      home[o + 1] = top - (j / (ROWS - 1)) * LENGTH
      home[o + 2] = Math.cos(a) * r
    }
  p.set(home)
  last.set(home)
  const gap = (a, b) => Math.hypot(home[a * 3] - home[b * 3], home[a * 3 + 1] - home[b * 3 + 1], home[a * 3 + 2] - home[b * 3 + 2])
  for (let j = 0; j < ROWS - 1; j++)
    for (let i = 0; i < COLS; i++) {
      const a = index(i, j)
      const side = j % 2 ? 1 : -1
      for (const b of [index(i, j + 1), index(i + side, j + 1)]) cords.push([a, b, gap(a, b)])
    }
  // Neighbouring knots in a row can spread until the ball just fits.
  for (let j = 2; j < ROWS; j++) {
    const reach = (2 * Math.PI * Math.max(HOOP.ring * PROFILE[j], 0.136)) / COLS
    for (let i = 0; i < COLS; i++) hoops.push([index(i, j), index(i + 1, j), reach * 1.03])
  }
  const net = { kind, positions: p, cords, count, cols: COLS, rows: ROWS, energy: 0, sway: 0 }
  let clock = 0

  function tie(list, slack) {
    for (const [a, b, rest] of list) {
      const ao = a * 3,
        bo = b * 3
      const dx = p[bo] - p[ao],
        dy = p[bo + 1] - p[ao + 1],
        dz = p[bo + 2] - p[ao + 2]
      const d = Math.hypot(dx, dy, dz)
      if (d <= rest * slack || d < 1e-7) continue
      const k = (0.5 * (d - rest * slack)) / d
      // The top row hangs from the ring's hooks.
      const fa = a < COLS ? 0 : b < COLS ? 2 : 1,
        fb = b < COLS ? 0 : a < COLS ? 2 : 1
      p[ao] += dx * k * fa
      p[ao + 1] += dy * k * fa
      p[ao + 2] += dz * k * fa
      p[bo] -= dx * k * fb
      p[bo + 1] -= dy * k * fb
      p[bo + 2] -= dz * k * fb
    }
  }

  function substep(h, balls) {
    const c = NETS[net.kind]
    let moved = 0
    for (let n = COLS; n < count; n++) {
      const o = n * 3
      for (let k = 0; k < 3; k++) {
        const x = p[o + k]
        const v = (x - last[o + k]) * (1 - c.damping)
        last[o + k] = x
        p[o + k] = x + v + (k === 1 ? -G * h * h : 0) + (home[o + k] - x) * c.shape
        moved += v * v
      }
    }
    net.energy = moved / (h * h * (count - COLS))
    for (let pass = 0; pass < 3; pass++) {
      tie(cords, 1)
      tie(hoops, 1)
      // Knots ride on the surface of anything inside the net.
      for (const b of balls) {
        if (b.p.y > HOOP.y + b.r + 0.05 || b.p.y < top - LENGTH - b.r - 0.1) continue
        if (Math.hypot(b.p.x, b.p.z) > HOOP.ring + b.r + 0.1) continue
        const reach = b.r + 0.004
        for (let n = COLS; n < count; n++) {
          const o = n * 3
          const dx = p[o] - b.p.x,
            dy = p[o + 1] - b.p.y,
            dz = p[o + 2] - b.p.z
          const d2 = dx * dx + dy * dy + dz * dz
          if (d2 >= reach * reach || d2 < 1e-10) continue
          const k = (reach - Math.sqrt(d2)) / Math.sqrt(d2)
          p[o] += dx * k
          p[o + 1] += dy * k
          p[o + 2] += dz * k
          if (pass === 2) net.sway = Math.min(1, net.sway + 0.02)
        }
      }
    }
    // Nylon gives a little. Nothing gives more than this.
    for (let pass = 0; pass < 3; pass++) tie(cords, 1.08)
    for (const b of balls) if (!b.held) check(b, h, c)
    net.sway *= 1 - 3 * h
  }

  // Slow a ball that is inside the net.
  function check(b, h, c) {
    const depth = top - b.p.y
    if (depth < 0 || depth > LENGTH + b.r * 0.5) return
    const flat = Math.hypot(b.p.x, b.p.z)
    if (flat > HOOP.ring + 0.3) return
    const { v, w } = b
    const before = Math.hypot(v.x, v.y, v.z)
    // The net is a sock hung from the ring. A ball that drifts off the
    // axis carries the near wall with it until the far wall comes taut
    // underneath and stops it. Nothing springs back.
    const room = Math.max(0, width(Math.min(depth, LENGTH)) - b.r) + 0.05
    let press = 0
    if (flat > room && flat > 1e-6) {
      const ox = b.p.x / flat,
        oz = b.p.z / flat
      const out = v.x * ox + v.z * oz
      if (out > 0) {
        const pull = Math.min(out, c.catch * (flat - room) * h)
        v.x -= ox * pull
        v.z -= oz * pull
        press = pull / h
      } else {
        // Hanging off-centre, it swings back like any pendulum.
        const swing = (G / 0.3) * (flat - room) * h
        v.x -= ox * swing
        v.z -= oz * swing
      }
    }
    // Cords spread by the ball grip it, and cords it leans on rub. Both
    // act against the ball's motion and fade as it slows, so a ball can
    // hang for a moment but always drops out.
    const spread = Math.max(0, b.r + 0.004 - width(Math.min(depth, LENGTH)))
    const grip = c.squeeze * spread + (c.rub * press) / Math.max(before, 1)
    // The weight of net the ball has to bring up to its own speed.
    const heft = (0.4 * c.mass * before) / (LENGTH * b.m)
    const keep = Math.exp(-(grip + (depth > 0.05 ? heft : 0)) * h)
    v.x *= keep
    v.y *= keep
    v.z *= keep
    if (spread > 0 || press > 0) {
      const scrub = Math.exp(-12 * h)
      w.x *= scrub
      w.y *= scrub
      w.z *= scrub
    }
    b.netted = (b.netted || 0) + h
  }

  net.step = (h, balls) => {
    clock += h
    const tick = 1 / 240
    while (clock >= tick) {
      substep(tick, balls)
      clock -= tick
    }
  }
  net.reset = () => {
    p.set(home)
    last.set(home)
  }
  return net
}
