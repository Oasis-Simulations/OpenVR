// Holding and releasing a ball with tracked hands, without a button.
//
// Carrying: a hand can only push. While the ball is held we estimate the
// motion of the point it rides on and ask whether any palm could supply
// the force that motion needs. When none can, the ball is let go.
//
// Shooting: once a stroke is under way the ball is no longer treated as
// glued to the hand. Its path is worked out the way a real ball's is. It
// rests on the palm and fingers, is pushed along their normal, grips and
// rolls along them, and leaves when the hand can no longer keep up,
// usually off the fingertips, with the speed and direction the contact
// gave it. One thing is put in by hand: the backspin that flexing fingers
// add, which a flat plate cannot produce. See FLICK.
import { G, idealRelease, outcome, backspinAxis } from './physics.js'

const WINDOW = 0.08
const HISTORY = 0.6
const REACH = 0.05
const COOLDOWN = 0.16
const GRACE = 0.25
// A fast hand that blinks out of view is waited for this long.
const BRIDGE = 0.12
// A slow one, carrying the ball below the cameras, for this long.
const CARRY = 0.8
// Skin over the joints the tracker reports.
const PAD = 0.012
// The hand as a plate: how far it runs behind the wrist and to each
// side, its length as a multiple of wrist to knuckles, and how well dry
// skin grips a ball. `hold` is the most the closed fingers can do to
// keep the ball on its seat, in newtons, and `slack` how far it may sit
// off the seat before they have lost it. They are closed while the wrist
// turns over more slowly than `firm` and fully open above `open`, in
// radians a second.
const PLATE = { back: 0.06, half: 0.05, length: 2, grip: 0.9, hold: 60, slack: 0.03, firm: 4, open: 8 }
// Fingers flex as the wrist does, and their pads wipe down the back of
// the ball. A flat plate cannot do that. Held on a turning hand, the
// replayed ball even picks up about a turn a second of topspin. So the
// backspin the fingers add is put in by rule: this much for each radian
// a second the hand was turning over as the ball left, up to FLICK_MOST.
// Fitted so the whole comes to about 0.15 rev/s for each rad/s of peak
// wrist speed: jump-shot wrists peak near 13 to 16 rad/s and the ball
// leaves turning 1.8 to 2.4 times a second.
const FLICK = 2
// Backspin of a clean release when the fingers cannot be read, as with a
// controller or a mouse: radians a second for each metre a second of
// pace. Measured free throws leave at about 7 m/s turning twice a second.
export const SOFT = 1.9
const FLICK_MOST = 18
// Backspin the fingers add, in radians a second, for a wrist turning
// over at `snap` radians a second as the ball leaves.
export const flick = (snap) => Math.min(FLICK_MOST, Math.max(0, FLICK * snap))
const SHELL = 2 / 3
// The curve laid through the hand's poses: the spacing of its knots in
// seconds and how hard it resists jerk. Stiffer loses fast wrist snaps,
// looser lets tracker jitter through as speed.
const KNOT = 0.015
const STIFF = 0.05
// How many times stiffer the axis across the hand is held.
const STEADY = 50
// Poses needed past the moment the ball left before that moment is
// trusted, in seconds.
const SETTLE = 0.06

// How much of the player's error each level removes. Elevation is never
// touched, so the arc is always the player's own.
export const ASSISTS = {
  sim: { label: 'Sim', blend: 0, aim: 0, power: 0 },
  pro: { label: 'Pro', blend: 0.3, aim: 4, power: 0.06 },
  standard: { label: 'Standard', blend: 0.55, aim: 8, power: 0.12 },
  arcade: { label: 'Arcade', blend: 0.8, aim: 15, power: 0.25 },
}

const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z
// Math.hypot is several times slower than this, and the replay calls it
// thousands of times a frame.
const len = (a) => Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z)
const size3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z)

// Least-squares velocity through the good samples in [from, to].
export function fit(samples, from, to, key = 'p') {
  let n = 0,
    st = 0,
    sx = 0,
    sy = 0,
    sz = 0
  for (const s of samples) {
    if (s.bad || s.t < from || s.t > to) continue
    n++
    st += s.t
    sx += s[key].x
    sy += s[key].y
    sz += s[key].z
  }
  if (n < 3) return null
  st /= n
  sx /= n
  sy /= n
  sz /= n
  let tt = 0,
    vx = 0,
    vy = 0,
    vz = 0,
    first = Infinity,
    last = -Infinity
  for (const s of samples) {
    if (s.bad || s.t < from || s.t > to) continue
    const d = s.t - st
    tt += d * d
    vx += d * (s[key].x - sx)
    vy += d * (s[key].y - sy)
    vz += d * (s[key].z - sz)
    first = Math.min(first, s.t)
    last = Math.max(last, s.t)
  }
  if (last - first < 0.028 || tt < 1e-9) return null
  return { t: st, x: vx / tt, y: vy / tt, z: vz / tt, px: sx, py: sy, pz: sz }
}

// Nudge a release toward the middle of the basket. A shot that would
// have gone in anyway is left exactly as thrown, the help fades to
// nothing at the edge of its window, and an arc with no clean way
// through the rim gets none, because there is nothing honest to steer
// it toward.
export function assist(p, v, backspin, level, ball, spin = null, options = {}) {
  const a = ASSISTS[level]
  const out = { x: v.x, y: v.y, z: v.z, helped: false }
  if (!a || !a.blend) return out
  const flat = Math.hypot(v.x, v.z),
    speed = len(v)
  const elevation = Math.atan2(v.y, flat)
  if (elevation < 0.61 || elevation > 1.22 || flat < 0.5) return out
  const far = Math.hypot(p.x, p.z)
  if (far < 0.6) return out
  const heading = Math.atan2(v.x, v.z),
    wanted = Math.atan2(-p.x, -p.z)
  let off = heading - wanted
  off = Math.atan2(Math.sin(off), Math.cos(off))
  const ideal = idealRelease(p, elevation, backspin, ball)
  if (!ideal || ideal.room <= 0) return out
  const over = speed / ideal.speed - 1
  const edge = Math.max(Math.abs(off) / ((a.aim * Math.PI) / 180), Math.abs(over) / a.power)
  if (edge >= 1) return out
  const ux = -p.x / far,
    uz = -p.z / far
  if (outcome(p, v, spin ?? { x: -uz * backspin, y: 0, z: ux * backspin }, ball, options)) return out
  const blend = a.blend * Math.min(1, (1 - edge) / 0.4)
  const turn = wanted + off * (1 - blend),
    pace = ideal.speed * (1 + over * (1 - blend))
  out.x = Math.sin(turn) * Math.cos(elevation) * pace
  out.y = Math.sin(elevation) * pace
  out.z = Math.cos(turn) * Math.cos(elevation) * pace
  out.helped = true
  return out
}

// One hand's pose history on the tracker's own clock. Headsets often
// refresh hand poses more slowly than the display, and show the last
// pose again in between. A repeated pose is not a hand that stopped.
function createStream() {
  const s = { list: [], last: null, changes: [], frames: [], bends: [], period: 0, offset: 0, held: false, suspect: false, purged: false, repeats: 0 }
  s.clear = () => {
    s.list.length = 0
  }
  // Returns true when this frame brought a new pose.
  s.feed = (t, r, h) => {
    // The ball rides over the knuckles, in the middle of the hand.
    const knuckle = { x: 2 * h.palm.x - h.wrist.x, y: 2 * h.palm.y - h.wrist.y, z: 2 * h.palm.z - h.wrist.z }
    const p = { x: knuckle.x + h.normal.x * (r + PAD), y: knuckle.y + h.normal.y * (r + PAD), z: knuckle.z + h.normal.z * (r + PAD) }
    s.frames.push(t)
    if (s.frames.length > 40) s.frames.shift()
    const unchanged =
      s.last && p.x === s.last.x && p.y === s.last.y && p.z === s.last.z && h.wrist.x === s.lastWrist.x && h.wrist.y === s.lastWrist.y && h.wrist.z === s.lastWrist.z
    // A pose that has not changed for longer than a tracker tick is a
    // hand that is really still, or a frozen tracker.
    const stale = unchanged && t - s.accepted > (s.period ? 2.6 * s.period : 0.03)
    s.repeats += ((unchanged ? 1 : 0) - s.repeats) * 0.02
    if (unchanged && !stale) return false
    s.accepted = t
    s.still = stale
    s.last = p
    s.lastWrist = { ...h.wrist }
    // Only real changes of pose say anything about the tracker's rhythm.
    const prev = s.changes[s.changes.length - 1]
    if (stale || (prev && t - prev.a > 0.1)) {
      s.changes.length = 0
      s.period = 0
      s.held = false
    }
    let change = null
    if (!stale) {
      const before = s.changes[s.changes.length - 1]
      // On the tracker's grid a pose first shows within one frame of
      // being made, so its tick is read off the grid. A late one means
      // poses were skipped.
      change = { k: before ? Math.max(before.k + 1, s.period ? Math.floor((t - s.offset) / s.period) : 0) : 0, a: t }
      s.changes.push(change)
      while (s.changes.length > 60) s.changes.shift()
      const n = s.changes.length
      if (n >= 12 && s.frames.length >= 8) {
        const frame = (s.frames[s.frames.length - 1] - s.frames[0]) / (s.frames.length - 1)
        const span = s.changes[n - 1].a - s.changes[0].a
        if (!s.period) {
          // Least-squares spacing of the changes, snapped to a camera
          // rate when close. The first gap follows a pause.
          let mi = 0,
            ma = 0
          for (let i = 1; i < n; i++) {
            mi += i
            ma += s.changes[i].a
          }
          mi /= n - 1
          ma /= n - 1
          let num = 0,
            den = 0
          for (let i = 1; i < n; i++) {
            num += (i - mi) * (s.changes[i].a - ma)
            den += (i - mi) * (i - mi)
          }
          let P = num / den
          if (P > 1.12 * frame) {
            for (const hz of [30, 45, 60]) if (Math.abs(P * hz - 1) < 0.06) P = 1 / hz
            s.period = P
            for (let i = 0; i < n; i++) s.changes[i].k = i
          }
        } else if (span / (s.changes[n - 1].k - s.changes[0].k) < 0.88 * s.period || s.period < 1.05 * frame) {
          // Poses are arriving faster than believed. Start again.
          s.period = 0
          s.changes.length = 0
          change = null
        }
        s.held = s.period > 0
        if (s.held) {
          // A pose cannot be shown before it exists: the earliest
          // arrival sets the phase.
          let off = Infinity
          for (const a of s.changes) off = Math.min(off, a.a - a.k * s.period)
          s.offset = off
        }
      }
    }
    s.list.push({ t, change: s.held ? change : null, a: t, p, wrist: { ...h.wrist }, knuckle, side: sideways(h.wrist, knuckle, h.normal), bad: false })
    if (s.held) for (const q of s.list) if (q.change) q.t = q.change.k * s.period + s.offset
    while (s.list.length && s.list[0].a < t - HISTORY - 0.1) s.list.shift()
    // A lone bad pose bends the path one way at itself and half as far
    // the other way at each neighbour. It can only be told from a real
    // turn once two later poses are in, so until then a frame that might
    // hold one is marked suspect and nothing is decided on it.
    s.suspect = false
    const good = []
    for (let i = s.list.length - 1; i >= 0 && good.length < 5; i--) if (!s.list[i].bad) good.unshift(s.list[i])
    if (good.length === 5 && good[4].t - good[0].t < 0.2 && good[1].t > good[0].t && good[2].t > good[1].t && good[3].t > good[2].t && good[4].t > good[3].t) {
      const bend = (p0, p1, p2) => {
        const w = (p1.t - p0.t) / (p2.t - p0.t)
        return { x: p1.p.x - (p0.p.x + (p2.p.x - p0.p.x) * w), y: p1.p.y - (p0.p.y + (p2.p.y - p0.p.y) * w), z: p1.p.z - (p0.p.z + (p2.p.z - p0.p.z) * w) }
      }
      const dt = (good[4].t - good[0].t) / 4
      const Ba = bend(good[0], good[1], good[2]),
        Bb = bend(good[1], good[2], good[3]),
        Bc = bend(good[2], good[3], good[4])
      // The floor follows the jitter actually seen.
      s.bends.push(len(Bc))
      if (s.bends.length > 30) s.bends.shift()
      const typical = [...s.bends].sort((x, y) => x - y)[s.bends.length >> 1]
      const limit = Math.max(0.008 + 2500 * dt * dt * dt, 4.5 * typical)
      if (len(Bb) > limit && len(Bb) > 1.5 * len(Ba) && len(Bb) > 1.5 * len(Bc) && dot(Bb, Ba) < 0 && dot(Bb, Bc) < 0) {
        good[2].bad = true
        s.purged = true
      } else if (len(Bc) > limit && (dot(Bc, Bb) < 0 || len(Bb) < 0.5 * len(Bc))) s.suspect = true
    }
    return true
  }
  return s
}

const KEYS = ['wrist', 'knuckle', 'side']
const AXES = ['f', 'n', 'l']

// The axis across the hand, from wrist, knuckles and palm normal. A wrist
// turning over turns about this axis and leaves it where it was, so it
// can be smoothed hard without losing the snap.
export function sideways(wrist, knuckle, normal) {
  const fx = knuckle.x - wrist.x,
    fy = knuckle.y - wrist.y,
    fz = knuckle.z - wrist.z
  const x = fy * normal.z - fz * normal.y,
    y = fz * normal.x - fx * normal.z,
    z = fx * normal.y - fy * normal.x
  const size = Math.hypot(x, y, z) || 1
  return { x: x / size, y: y / size, z: z / size }
}

// Banded elimination for one set of columns of B.
function solve(A, B, count, from, to) {
  for (let i = 0; i < count; i++) {
    const pivot = A[i * count + i]
    if (pivot < 1e-12) return false
    for (let r = i + 1; r < Math.min(count, i + 4); r++) {
      const k = A[r * count + i] / pivot
      if (!k) continue
      for (let c = i; c < Math.min(count, i + 4); c++) A[r * count + c] -= k * A[i * count + c]
      for (let c = from; c < to; c++) B[r * 9 + c] -= k * B[i * 9 + c]
    }
  }
  for (let i = count - 1; i >= 0; i--) {
    for (let c = from; c < to; c++) {
      let sum = B[i * 9 + c]
      for (let k = i + 1; k < Math.min(count, i + 4); k++) sum -= A[i * count + k] * B[k * 9 + c]
      B[i * 9 + c] = sum / A[i * count + i]
    }
  }
  return true
}

// The hand's motion between two moments as one smooth curve: a cubic
// spline laid through all the poses at once, by least squares, with a
// penalty on jerk. It has to be smooth as well as close. A push only
// ever adds speed, so any wiggle a rougher fit left in the hand's path
// would be handed to the ball as extra pace. The axis across the hand
// barely moves in a shot and is the noisiest thing the tracker reports,
// so it is held much stiffer than the rest. Returns a function that
// fills in the hand's frame at any time, a little past the last pose
// included, or null when there are too few poses to say.
function motion(list, from, to, knot, stiff, steady = STEADY) {
  // A little of what came before steadies the start of the curve.
  let start = to
  for (const s of list) if (!s.bad && s.t >= from - 0.06 && s.t < start) start = s.t
  if (to - start < 0.02) return null
  const count = Math.max(4, Math.ceil((to - start) / knot) + 3)
  const A = new Float64Array(count * count),
    B = new Float64Array(count * 9)
  const basis = [0, 0, 0, 0]
  const weigh = (x) => {
    const x2 = x * x,
      x3 = x2 * x
    basis[0] = (1 - 3 * x + 3 * x2 - x3) / 6
    basis[1] = (3 * x3 - 6 * x2 + 4) / 6
    basis[2] = (-3 * x3 + 3 * x2 + 3 * x + 1) / 6
    basis[3] = x3 / 6
  }
  let used = 0
  for (const s of list) {
    if (s.bad || s.t < start - 1e-9 || s.t > to + 1e-9) continue
    const u = Math.max(0, (s.t - start) / knot)
    const j = Math.min(count - 4, Math.floor(u))
    weigh(u - j)
    used++
    for (let a = 0; a < 4; a++) {
      for (let b = 0; b < 4; b++) A[(j + a) * count + j + b] += basis[a] * basis[b]
      for (let k = 0; k < 3; k++) {
        const q = s[KEYS[k]]
        const o = (j + a) * 9 + k * 3
        B[o] += basis[a] * q.x
        B[o + 1] += basis[a] * q.y
        B[o + 2] += basis[a] * q.z
      }
    }
  }
  if (used < 4) return null
  // Third differences of the control points: the curve's jerk.
  const third = [-1, 3, -3, 1]
  const weight = ((stiff + 1e-9) * used) / count
  const A2 = Float64Array.from(A)
  for (let i = 0; i + 3 < count; i++)
    for (let a = 0; a < 4; a++)
      for (let b = 0; b < 4; b++) {
        A[(i + a) * count + i + b] += weight * third[a] * third[b]
        A2[(i + a) * count + i + b] += weight * steady * third[a] * third[b]
      }
  if (!solve(A, B, count, 0, 6) || !solve(A2, B, count, 6, 9)) return null
  const point = [0, 0, 0, 0, 0, 0, 0, 0, 0]
  const slope = [0, 0, 0, 0]
  const read = (t) => {
    const u = Math.max(0, (t - start) / knot)
    const j = Math.min(count - 4, Math.floor(u))
    const x = u - j
    weigh(x)
    for (let c = 0; c < 9; c++) point[c] = basis[0] * B[j * 9 + c] + basis[1] * B[(j + 1) * 9 + c] + basis[2] * B[(j + 2) * 9 + c] + basis[3] * B[(j + 3) * 9 + c]
    return j
  }
  // Past the last pose the hand keeps the motion it had.
  const last = [0, 0, 0, 0, 0, 0, 0, 0, 0],
    speed = [0, 0, 0, 0, 0, 0, 0, 0, 0],
    push = [0, 0, 0, 0, 0, 0, 0, 0, 0]
  {
    const j = read(to)
    const x = Math.max(0, (to - start) / knot) - j
    last.splice(0, 9, ...point)
    slope[0] = -(1 - x) * (1 - x) / 2
    slope[1] = (9 * x * x - 12 * x) / 6
    slope[2] = (-9 * x * x + 6 * x + 3) / 6
    slope[3] = (x * x) / 2
    const bend = [1 - x, 3 * x - 2, -3 * x + 1, x]
    for (let c = 0; c < 9; c++) {
      speed[c] = (slope[0] * B[j * 9 + c] + slope[1] * B[(j + 1) * 9 + c] + slope[2] * B[(j + 2) * 9 + c] + slope[3] * B[(j + 3) * 9 + c]) / knot
      push[c] = (bend[0] * B[j * 9 + c] + bend[1] * B[(j + 1) * 9 + c] + bend[2] * B[(j + 2) * 9 + c] + bend[3] * B[(j + 3) * 9 + c]) / (knot * knot)
    }
  }
  return (t, out) => {
    if (t > to) {
      const u = t - to
      for (let c = 0; c < 9; c++) point[c] = last[c] + speed[c] * u + 0.5 * push[c] * u * u
    } else read(t)
    const W = out.W,
      f = out.f,
      n = out.n,
      l = out.l
    W.x = point[0]
    W.y = point[1]
    W.z = point[2]
    f.x = point[3] - W.x
    f.y = point[4] - W.y
    f.z = point[5] - W.z
    out.span = len(f) || 0.09
    f.x /= out.span
    f.y /= out.span
    f.z /= out.span
    l.x = point[6]
    l.y = point[7]
    l.z = point[8]
    const along = dot(l, f)
    l.x -= f.x * along
    l.y -= f.y * along
    l.z -= f.z * along
    const size = len(l) || 1
    l.x /= size
    l.y /= size
    l.z /= size
    n.x = l.y * f.z - l.z * f.y
    n.y = l.z * f.x - l.x * f.z
    n.z = l.x * f.y - l.y * f.x
    return out
  }
}

const frame = () => ({ W: { x: 0, y: 0, z: 0 }, f: { x: 0, y: 0, z: 1 }, n: { x: 0, y: 1, z: 0 }, l: { x: 1, y: 0, z: 0 }, span: 0.09 })
const F0 = frame(),
  F1 = frame()

// A ball on a moving hand.
//
// While the hand pushes, the fingers and the other hand keep the ball on
// its seat over the knuckles, so it is carried exactly as the hand goes,
// however the palm happens to be angled. A real ball would have told the
// player's hand where to be. Here nothing does, so a palm that is not
// square behind the ball is not held against the shot.
//
// When the wrist turns over the fingers open and the ball is on a flat
// hand from just behind the wrist to the fingertips. Only contact acts on
// it then: a push along the contact normal, with nothing given back by
// soft fingers, and friction that grips a thin shell and sets it turning.
// It leaves when the hand can no longer keep up, usually off the
// fingertips. Returns where the ball is at `to`, how fast it is going and
// spinning, how far it has come off the hand, and how fast the wrist was
// turning over when they parted.
export function rollOff(list, from, to, ball, knot = KNOT, stiff = STIFF) {
  const at = motion(list, from, to, knot, stiff)
  if (!at) return null
  const h = 0.0005
  const r = ball.r,
    R = r + PAD
  at(from, F0)
  at(from + h, F1)
  const seat = F0.span
  const length = PLATE.length * seat
  const place = (F, s, u, lift, out) => {
    out.x = F.W.x + F.f.x * s + F.l.x * u + F.n.x * lift
    out.y = F.W.y + F.f.y * s + F.l.y * u + F.n.y * lift
    out.z = F.W.z + F.f.z * s + F.l.z * u + F.n.z * lift
    return out
  }
  // The hand's own turning: ω = ½ Σ e × ė.
  const turning = (out) => {
    out.x = out.y = out.z = 0
    for (const key of AXES) {
      const e = F0[key],
        d = F1[key]
      out.x += (0.5 * (e.y * (d.z - e.z) - e.z * (d.y - e.y))) / h
      out.y += (0.5 * (e.z * (d.x - e.x) - e.x * (d.z - e.z))) / h
      out.z += (0.5 * (e.x * (d.y - e.y) - e.y * (d.x - e.x))) / h
    }
    return out
  }
  const p = place(F0, seat, 0, R, { x: 0, y: 0, z: 0 }),
    next = place(F1, seat, 0, R, { x: 0, y: 0, z: 0 })
  const v = { x: (next.x - p.x) / h, y: (next.y - p.y) / h, z: (next.z - p.z) / h }
  const w = turning({ x: 0, y: 0, z: 0 })
  const c0 = { x: 0, y: 0, z: 0 },
    c1 = { x: 0, y: 0, z: 0 },
    spun = { x: 0, y: 0, z: 0 }
  let gap = 0,
    left = from,
    touching = true,
    snap = 0,
    opened = null
  const hold = (PLATE.hold / ball.m) * h
  const end = to
  // The hand's frame every few thousandths of a second, worked out once.
  const grid = 0.005
  const count = Math.max(2, Math.floor((end - from) / grid) + 1)
  const table = new Float64Array(count * 9)
  for (let i = 0; i < count; i++) {
    at(from + i * grid, F0)
    place(F0, seat, 0, R, c0)
    table.set([F0.f.x, F0.f.y, F0.f.z, F0.n.x, F0.n.y, F0.n.z, c0.x, c0.y, c0.z], i * 9)
  }
  // How fast the wrist is turning the fingers over toward the palm,
  // taken across three hundredths of a second so that jitter in the
  // tracked joints cannot pass for a snap.
  const flexes = new Float64Array(count)
  for (let i = 0; i < count; i++) {
    const a = Math.max(0, i - 3) * 9,
      b = Math.min(count - 1, i + 3) * 9,
      o = i * 9
    flexes[i] = ((table[b] - table[a]) * table[o + 3] + (table[b + 1] - table[a + 1]) * table[o + 4] + (table[b + 2] - table[a + 2]) * table[o + 5]) / (((b - a) / 9) * grid)
  }
  // While the fingers are closed and can do what the motion asks of
  // them, the ball is simply where its seat is. That is most of a push
  // and all of a carry, and is passed over. The fine steps begin a
  // little before the first moment that stops being true.
  let begin = from
  for (let i = 1; i < count - 1; i++) {
    if (flexes[i] > PLATE.firm - 1) break
    const o = i * 9
    const ax = (table[o - 3] + table[o + 15] - 2 * table[o + 6]) / (grid * grid),
      ay = (table[o - 2] + table[o + 16] - 2 * table[o + 7]) / (grid * grid) + G,
      az = (table[o - 1] + table[o + 17] - 2 * table[o + 8]) / (grid * grid)
    const press = ax * table[o + 3] + ay * table[o + 4] + az * table[o + 5]
    const shear = size3(ax - press * table[o + 3], ay - press * table[o + 4], az - press * table[o + 5])
    if (press < 3 || shear * ball.m > 0.6 * PLATE.hold) break
    begin = from + (i - 1) * grid
  }
  if (begin > from) {
    at(begin, F0)
    at(begin + h, F1)
    place(F0, seat, 0, R, p)
    place(F1, seat, 0, R, next)
    v.x = (next.x - p.x) / h
    v.y = (next.y - p.y) / h
    v.z = (next.z - p.z) / h
    turning(w)
    left = begin
  }
  for (let t = begin; t < end - 1e-9; t += h) {
    at(t, F0)
    at(t + h, F1)
    v.y -= G * h
    p.x += v.x * h
    p.y += v.y * h
    p.z += v.z * h
    const rx = p.x - F1.W.x,
      ry = p.y - F1.W.y,
      rz = p.z - F1.W.z
    const s = Math.max(-PLATE.back, Math.min(length, rx * F1.f.x + ry * F1.f.y + rz * F1.f.z)),
      u = Math.max(-PLATE.half, Math.min(PLATE.half, rx * F1.l.x + ry * F1.l.y + rz * F1.l.z))
    place(F1, s, u, 0, c1)
    const dx = p.x - c1.x,
      dy = p.y - c1.y,
      dz = p.z - c1.z
    const d = size3(dx, dy, dz)
    // Only the palm side can push.
    const palmSide = dx * F1.n.x + dy * F1.n.y + dz * F1.n.z > 0
    gap = palmSide ? d - R : Infinity
    touching = false
    if (palmSide && d < R && d > 1e-9) {
      const nx = dx / d,
        ny = dy / d,
        nz = dz / d
      p.x += nx * (R - d)
      p.y += ny * (R - d)
      p.z += nz * (R - d)
      gap = 0
      place(F0, s, u, 0, c0)
      // The ball's surface where it touches, against the hand's there.
      let ux = v.x - r * (w.y * nz - w.z * ny) - (c1.x - c0.x) / h,
        uy = v.y - r * (w.z * nx - w.x * nz) - (c1.y - c0.y) / h,
        uz = v.z - r * (w.x * ny - w.y * nx) - (c1.z - c0.z) / h
      let vn = ux * nx + uy * ny + uz * nz
      if (vn < 0) {
        const jn = -vn
        v.x += jn * nx
        v.y += jn * ny
        v.z += jn * nz
        touching = true
        left = t + h
        const flex = flexes[Math.min(count - 1, Math.round((t - from) / grid))]
        snap = flex
        const grip = Math.max(0, Math.min(1, (PLATE.open - flex) / (PLATE.open - PLATE.firm)))
        if (grip > 0) {
          // The fingers hold it over its seat, as hard as they are closed.
          place(F0, seat, 0, R, c0)
          place(F1, seat, 0, R, c1)
          let ox = p.x - c1.x,
            oy = p.y - c1.y,
            oz = p.z - c1.z
          const lifted = ox * nx + oy * ny + oz * nz
          ox -= lifted * nx
          oy -= lifted * ny
          oz -= lifted * nz
          if (size3(ox, oy, oz) <= PLATE.slack) {
            let gx = v.x - (c1.x - c0.x) / h,
              gy = v.y - (c1.y - c0.y) / h,
              gz = v.z - (c1.z - c0.z) / h
            const gn = gx * nx + gy * ny + gz * nz
            // Back to the seat over a few thousandths of a second.
            gx = -(gx - gn * nx) - ox / 0.004
            gy = -(gy - gn * ny) - oy / 0.004
            gz = -(gz - gn * nz) - oz / 0.004
            const size = size3(gx, gy, gz),
              most = grip * hold
            const k = size > most ? most / size : 1
            v.x += gx * k
            v.y += gy * k
            v.z += gz * k
            // Held fast, it turns with the hand.
            if (grip >= 1) Object.assign(w, turning(spun))
          }
        } else if (opened === null) opened = t
        place(F1, s, u, 0, c1)
        place(F0, s, u, 0, c0)
        ux = v.x - r * (w.y * nz - w.z * ny) - (c1.x - c0.x) / h
        uy = v.y - r * (w.z * nx - w.x * nz) - (c1.y - c0.y) / h
        uz = v.z - r * (w.x * ny - w.y * nx) - (c1.z - c0.z) / h
        vn = ux * nx + uy * ny + uz * nz
        let tx = ux - vn * nx,
          ty = uy - vn * ny,
          tz = uz - vn * nz
        const slip = size3(tx, ty, tz)
        let jt = slip / (1 + 1 / SHELL)
        if (jt > PLATE.grip * jn) jt = PLATE.grip * jn
        if (slip > 1e-12) {
          tx *= -jt / slip
          ty *= -jt / slip
          tz *= -jt / slip
          v.x += tx
          v.y += ty
          v.z += tz
          const k = -1 / (SHELL * r)
          w.x += k * (ny * tz - nz * ty)
          w.y += k * (nz * tx - nx * tz)
          w.z += k * (nx * ty - ny * tx)
        }
      }
    }
  }
  // The side the fingers turn over toward, for the spin they add.
  at(Math.min(left, end), F0)
  return { p, v, w, gap, left, touching, from, to: end, snap, opened, across: { x: F0.l.x, y: F0.l.y, z: F0.l.z } }
}

function emptyHand() {
  return {
    tracked: false,
    lost: 1,
    button: null,
    palm: { x: 0, y: 0, z: 0 },
    normal: { x: 0, y: 1, z: 0 },
    wrist: { x: 0, y: 0, z: 0 },
    pad: { x: 0, y: 0, z: 0 },
    tips: [],
    cooldown: 0,
    stream: createStream(),
  }
}

export function createHold(world, settings) {
  const hands = [emptyHand(), emptyHand()]
  const hold = {
    hands,
    ball: null,
    attached: [false, false],
    since: 0,
    events: [],
    speed: 0,
    secure: true,
    // What the tracker is really delivering, for the stand and for logs.
    tracking: { hz: [0, 0], repeats: [0, 0] },
  }
  let fits = [],
    unsupported = 0,
    loose = 0,
    blend = 0,
    from = null,
    letGo = 0,
    lead = -1,
    began = 0,
    stroke = 0,
    roll = null,
    gone = 0,
    clock = 0
  const target = { x: 0, y: 0, z: 0 },
    pushing = { x: 0, y: 1, z: 0 }

  function socket(h, b, out) {
    out.x = 2 * h.palm.x - h.wrist.x + h.normal.x * (b.r + PAD)
    out.y = 2 * h.palm.y - h.wrist.y + h.normal.y * (b.r + PAD)
    out.z = 2 * h.palm.z - h.wrist.z + h.normal.z * (b.r + PAD)
    return out
  }
  const s0 = { x: 0, y: 0, z: 0 },
    s1 = { x: 0, y: 0, z: 0 }
  function aim(b) {
    // Only hands that are being seen right now.
    const on0 = hold.attached[0] && hands[0].tracked,
      on1 = hold.attached[1] && hands[1].tracked
    if (on0 && on1) {
      socket(hands[0], b, s0)
      socket(hands[1], b, s1)
      target.x = (s0.x + s1.x) / 2
      target.y = (s0.y + s1.y) / 2
      target.z = (s0.z + s1.z) / 2
    } else socket(hands[on0 ? 0 : 1], b, target)
  }
  // Fingers cupped round the ball can carry it from above. With no real
  // ball to stop them the tips sit on or just inside the surface of a
  // ball resting in the palm.
  function clawed(h, b) {
    let wrapped = 0
    const cx = h.palm.x + h.normal.x * (b.r + PAD),
      cy = h.palm.y + h.normal.y * (b.r + PAD),
      cz = h.palm.z + h.normal.z * (b.r + PAD)
    for (const tip of h.tips) {
      const ahead = (tip.x - h.palm.x) * h.normal.x + (tip.y - h.palm.y) * h.normal.y + (tip.z - h.palm.z) * h.normal.z
      if (ahead > 0.04 && Math.hypot(tip.x - cx, tip.y - cy, tip.z - cz) < b.r + 0.015) wrapped++
    }
    return wrapped >= 3
  }
  function near(h, b, extra) {
    const dx = b.p.x - h.palm.x,
      dy = b.p.y - h.palm.y,
      dz = b.p.z - h.palm.z
    const d = Math.hypot(dx, dy, dz)
    if (h.button !== null) return d < b.r + 0.1 + extra
    return d < b.r + extra && dx * h.normal.x + dy * h.normal.y + dz * h.normal.z > 0.3 * d
  }
  // Slow hand poses need a longer look to give a velocity at all.
  const span = (s) => Math.max(WINDOW, 3.2 * s.period)
  // Rebuild the velocity history from one hand's poses.
  function refit(s) {
    fits = []
    for (const q of s.list) {
      if (q.bad || q.t < began) continue
      const f = fit(s.list, Math.max(began, q.t - span(s)), q.t)
      if (f) {
        f.speed = Math.hypot(f.x, f.y, f.z)
        f.end = q.t
        fits.push(f)
      }
    }
  }

  function take(b, i, t) {
    if (!hold.ball) {
      hold.ball = b
      b.held = true
      b.asleep = false
      fits = []
      letGo = 0
      unsupported = 0
      loose = 0
      stroke = 0
      roll = null
      gone = 0
      hold.since = t
      began = t
      lead = i
      blend = 0.09
      from = { ...b.p }
      hold.events.push({ type: 'grab', ball: b, hand: i })
    }
    hold.attached[i] = true
  }

  // The stroke under way, if there is one, replayed up to the newest pose.
  function replay() {
    if (lead < 0 || !stroke) return null
    const s = hands[lead].stream
    const newest = s.list[s.list.length - 1]
    if (!newest) return null
    const start = Math.max(stroke, began, newest.t - HISTORY + 0.03)
    if (newest.t - start < 0.04) return null
    return rollOff(s.list, start, newest.t, hold.ball)
  }
  // A shot is a firm, rising release in the direction of the basket.
  function shotLike(p, v) {
    const far = Math.hypot(p.x, p.z)
    const toward = -(v.x * p.x + v.z * p.z) / (far || 1)
    return len(v) > 2.6 && v.y > 0.8 && toward > 0.4 && far > 0.5
  }

  function release(t, reason) {
    const b = hold.ball
    if (!b) return
    const s = lead >= 0 ? hands[lead].stream : null
    const bare = !letGo && reason !== 'button' && reason !== 'cancel' && lead >= 0 && hands[lead].button === null
    if (bare && stroke) {
      // A hand that dropped out of sight mid-push leaves the ball with
      // the motion it had when last seen. Nothing is guessed beyond that.
      const state = replay()
      if (state) {
        const w = state.w
        const added = flick(state.snap)
        w.x -= state.across.x * added
        w.y -= state.across.y * added
        w.z -= state.across.z * added
        const size = len(w)
        if (size > 40) {
          w.x *= 40 / size
          w.y *= 40 / size
          w.z *= 40 / size
        }
        // The replay has had the ball falling freely since it left the
        // hand. The release is the moment it left, so take that fall back
        // out and let the court fly it from there.
        const flown = Math.max(0, state.to - state.left)
        const v = { x: state.v.x, y: state.v.y + G * flown, z: state.v.z }
        const p = { x: state.p.x - v.x * flown, y: state.p.y - v.y * flown + 0.5 * G * flown * flown, z: state.p.z - v.z * flown }
        return finish(b, p, v, Math.min(0.3, Math.max(0, t - state.left)), t, reason, w, state)
      }
    }
    let now = fits[fits.length - 1]
    // A button was let go a moment ago. The fit centred on that moment
    // says how fast the hand was going then.
    if (letGo && now) for (const f of fits) if (Math.abs(f.t - letGo) < Math.abs(now.t - letGo)) now = f
    let peak = now
    for (const f of fits) if (f.t > t - 0.24 && (!peak || f.speed > peak.speed)) peak = f
    // A thumb is slower than an arm: a button release takes the stroke's
    // fastest moment, and the ball has been flying since.
    if ((letGo || reason === 'button') && peak && now && peak.speed > 1 && peak.speed > now.speed)
      finish(b, { x: peak.px, y: peak.py, z: peak.pz }, peak, Math.min(0.22, t - peak.t), t, reason)
    else if (letGo && now) finish(b, { x: now.px, y: now.py, z: now.pz }, now, Math.min(0.1, t - now.t), t, reason)
    else finish(b, { ...b.p }, now || { x: 0, y: 0, z: 0 }, 0, t, reason)
  }

  function finish(b, p, raw, dt, t, reason, spin = null, state = null) {
    const power = settings.power || 1
    raw = { x: raw.x * power, y: raw.y * power, z: raw.z * power }
    let v = { ...raw }
    const speed = len(v)
    if (speed > 13) v = { x: (v.x * 13) / speed, y: (v.y * 13) / speed, z: (v.z * 13) / speed }
    // Spin that was not worked out from the hand is the soft backspin a
    // clean release gives.
    const flat = Math.hypot(v.x, v.z)
    const axis = flat > 0.3 ? backspinAxis(v.x / flat, v.z / flat) : { x: 0, y: 0, z: 0 }
    const w = spin ? { ...spin } : { x: axis.x * SOFT * len(v), y: 0, z: axis.z * SOFT * len(v) }
    const rate = dot(w, axis)
    const shot = shotLike(p, v)
    let helped = false
    if (shot) {
      const fixed = assist(p, v, rate, settings.assist, b, w, { doubleRim: world.doubleRim })
      helped = fixed.helped
      v = { x: fixed.x, y: fixed.y, z: fixed.z }
    }
    world.launch(b, { x: p.x, y: Math.max(b.r, p.y), z: p.z }, v, w, dt)
    if (!shot) b.armed = 0
    for (let i = 0; i < 2; i++) {
      if (hold.attached[i]) hands[i].cooldown = COOLDOWN
      hold.attached[i] = false
    }
    letGo = 0
    lead = -1
    stroke = 0
    roll = null
    hold.ball = null
    hold.events.push({
      type: shot ? 'shot' : 'drop',
      ball: b,
      p,
      v,
      raw,
      w,
      spin: rate,
      measured: !!spin,
      helped,
      reason,
      held: t - hold.since,
      at: t,
      left: state ? state.left : t - dt,
      flown: state ? state.to - state.left : 0,
      rolled: !!state,
    })
  }

  // Call once a frame after the hands have been posed. Times in seconds.
  hold.update = (t, dt) => {
    const radius = hold.ball?.r ?? world.balls[0]?.r ?? 0.1193
    const fresh = [false, false]
    clock = t
    for (let i = 0; i < 2; i++) {
      const h = hands[i]
      // A pose with a hole in it is no pose.
      if (h.tracked && !(Number.isFinite(h.palm.x + h.palm.y + h.palm.z + h.wrist.x + h.wrist.y + h.wrist.z + h.normal.x + h.normal.y + h.normal.z))) h.tracked = false
      h.cooldown = Math.max(0, h.cooldown - dt)
      h.lost = h.tracked ? 0 : h.lost + dt
      if (h.tracked) fresh[i] = h.stream.feed(t, radius, h)
      // Poses held over several frames give the tracker's own rate. When
      // every frame brings a new one it is keeping up with the display.
      const seen = h.stream.frames,
        over = seen.length > 8 ? seen[seen.length - 1] - seen[0] : 0
      hold.tracking.hz[i] = !h.tracked ? 0 : h.stream.period ? 1 / h.stream.period : over > 0 && over < 1.5 && h.stream.repeats < 0.1 ? (seen.length - 1) / over : hold.tracking.hz[i]
      hold.tracking.repeats[i] = h.stream.repeats
    }
    let b = hold.ball
    // Reach for the nearest free ball.
    for (let i = 0; i < 2; i++) {
      const h = hands[i]
      if (!h.tracked || h.cooldown > 0 || hold.attached[i]) continue
      if (h.button === false) continue
      if (b) {
        if (near(h, b, REACH)) take(b, i, t)
        continue
      }
      let best = null,
        close = Infinity
      for (const free of world.balls) {
        if (free.held || !near(h, free, REACH)) continue
        const rel = Math.hypot(free.v.x, free.v.y, free.v.z)
        const d = Math.hypot(free.p.x - h.palm.x, free.p.y - h.palm.y, free.p.z - h.palm.z)
        if (rel < 9 && d < close) {
          close = d
          best = free
        }
      }
      if (best) {
        take(best, i, t)
        b = best
      }
    }
    if (!b) return
    // Let go of whatever has left the ball.
    for (let i = 0; i < 2; i++) {
      if (!hold.attached[i]) continue
      const h = hands[i]
      if (h.button !== null) {
        const other = hands[1 - i]
        const shared = hold.attached[1 - i] && other.tracked && other.button !== false
        if (!h.tracked || (!h.button && shared)) hold.attached[i] = false
        // Follow the hand for half a window more, so its speed at the
        // moment of release can be measured and not guessed.
        else if (!h.button && !letGo) letGo = t
      } else if (!h.tracked) {
        // A hand the cameras lost is given time to come back: a moment
        // in the middle of a throw, longer when it was only carrying.
        const other = hold.attached[1 - i] && hands[1 - i].tracked
        const wait = other ? 0 : hold.speed > 2 ? BRIDGE : CARRY
        if (h.lost > wait) hold.attached[i] = false
      }
    }
    if (hold.attached[0] && hold.attached[1] && hands[0].tracked && hands[1].tracked) {
      // Two palms that no longer share one ball. It stays with the hand
      // that is underneath or behind it.
      socket(hands[0], b, s0)
      socket(hands[1], b, s1)
      if (Math.hypot(s0.x - s1.x, s0.y - s1.y, s0.z - s1.z) > 0.15) {
        const keep = dot(hands[0].normal, pushing) >= dot(hands[1].normal, pushing) ? 0 : 1
        hold.attached[1 - keep] = false
        hands[1 - keep].cooldown = COOLDOWN
      }
    }
    const count = +hold.attached[0] + +hold.attached[1]
    if (!count) {
      release(t, hands.some((h) => h.button !== null) ? 'button' : hands.every((h) => !h.tracked) ? 'lost' : 'apart')
      return
    }
    const ok = (i) => hold.attached[i] && hands[i].tracked
    if (!ok(0) && !ok(1)) return
    aim(b)
    // Whose hand is the ball riding on? With two on the ball the
    // estimate follows the one doing the pushing, never their average.
    let want = lead
    if (want < 0 || !ok(want)) want = ok(0) ? 0 : 1
    // Not in the middle of a stroke: as the pushing hand slows at the
    // end of one, the push it "needs" points backward and says nothing
    // about who threw the ball.
    if (ok(0) && ok(1) && !stroke) {
      const other = 1 - want
      if (dot(hands[other].normal, pushing) > dot(hands[want].normal, pushing) + 0.25) want = other
    }
    const stream = hands[want].stream
    if (want !== lead) {
      lead = want
      stroke = 0
      roll = null
      refit(stream)
    }
    const newest = stream.list[stream.list.length - 1]
    // No arm moves a ball at 30 m/s. A leap like that is the tracker
    // finding the hand again, and must not be read as a throw. It is
    // judged between real poses, not display frames.
    if (fresh[lead] && stream.list.length >= 2) {
      const before = stream.list[stream.list.length - 2]
      const gap = newest.t - before.t
      if (gap > 0 && !before.bad && Math.hypot(newest.p.x - before.p.x, newest.p.y - before.p.y, newest.p.z - before.p.z) > 30 * Math.max(gap, 0.008)) {
        stream.clear()
        stream.list.push(newest)
        fits = []
        unsupported = 0
        stroke = 0
        roll = null
        began = newest.t
        hold.since = Math.max(hold.since, t - GRACE / 2)
      }
    }
    // A pose just judged bad takes the fits it spoiled with it.
    if (stream.purged) {
      stream.purged = false
      refit(stream)
    }
    let f = null
    if (fresh[lead] && newest) {
      f = fit(stream.list, Math.max(began, newest.t - span(stream)), newest.t)
      // A pose that has not changed at all is a hand at rest.
      if (!f && stream.still) f = { t: newest.t, x: 0, y: 0, z: 0, px: newest.p.x, py: newest.p.y, pz: newest.p.z }
      if (f) {
        f.speed = Math.hypot(f.x, f.y, f.z)
        f.end = newest.t
        fits.push(f)
        while (fits.length && fits[0].t < newest.t - HISTORY) fits.shift()
        hold.speed = f.speed
        b.v.x = f.x
        b.v.y = f.y
        b.v.z = f.z
      }
    } else f = fits[fits.length - 1] ?? null
    if (letGo && t - letGo >= WINDOW / 2) return release(t, 'button')

    const buttons = hands.some((h, i) => hold.attached[i] && h.button !== null)
    // A stroke begins at the last quiet moment before the hand got going.
    // It is replayed on every new pose, with or without a fresh speed
    // reading: a hand that blinked out mid-push comes back to a curve
    // that still runs through the gap.
    if (!buttons && fresh[lead]) {
      if (!stroke && f && f.speed > 2) {
        stroke = began
        for (const old of fits) if (old.speed < 1) stroke = Math.max(stroke, old.t)
      }
      if (stroke && !stream.suspect) roll = replay()
      if (stroke && f && f.end === newest.t && f.speed < 1 && (!roll || roll.touching)) {
        // The hand stopped with the ball still on it.
        stroke = 0
        roll = null
      }
    }

    // Follow the hands, easing in from where the ball was caught. During
    // a stroke the ball is where the contact has taken it, which may
    // already be off the fingertips.
    if (roll && !buttons) {
      socket(hands[lead], b, s0)
      b.p.x = roll.p.x + (target.x - s0.x)
      b.p.y = roll.p.y + (target.y - s0.y)
      b.p.z = roll.p.z + (target.z - s0.z)
      const lag = Math.max(0, Math.min(0.05, t - roll.to))
      b.p.x += roll.v.x * lag
      b.p.y += roll.v.y * lag
      b.p.z += roll.v.z * lag
      Object.assign(b.v, roll.v)
    } else if (blend > 0 && from) {
      blend = Math.max(0, blend - dt)
      const k = blend / 0.09
      b.p.x = target.x + (from.x - target.x) * k
      b.p.y = target.y + (from.y - target.y) * k
      b.p.z = target.z + (from.z - target.z) * k
    } else Object.assign(b.p, target)
    if (b.p.y < b.r) b.p.y = b.r

    // A frame that only repeated the last pose says nothing new, and one
    // that may hold a bad pose is not evidence of a release.
    if (!fresh[lead] || stream.suspect) return

    // Acceleration over the last few frames, and with it the push the
    // ball would need to keep following the hands.
    let a = null
    if (f) {
      let past = null
      for (const old of fits) if (old.t <= f.t - 0.05) past = old
      a = past ? { x: (f.x - past.x) / (f.t - past.t), y: (f.y - past.y) / (f.t - past.t), z: (f.z - past.z) / (f.t - past.t) } : { x: 0, y: 0, z: 0 }
    }
    // Can the hands still hold it?
    let secure = buttons || t - hold.since < GRACE || !f
    if (!secure) {
      const L = hands[0],
        R = hands[1]
      const clamp = count === 2 && dot(L.normal, R.normal) < -0.45 && Math.hypot(L.palm.x - R.palm.x, L.palm.y - R.palm.y, L.palm.z - R.palm.z) < 2 * b.r + 0.09
      if (clamp) secure = true
      else {
        const need = { x: a.x, y: a.y + G, z: a.z }
        const size = len(need) || 1
        pushing.x = need.x / size
        pushing.y = need.y / size
        pushing.z = need.z / size
        // Friction holds a ball against a still palm. A grip holds it
        // through anything short of a throw.
        const calm = f.speed < 1 && len(a) < 9,
          steady = f.speed < 2.5 && len(a) < 25
        for (let i = 0; i < 2 && !secure; i++) {
          if (!hold.attached[i]) continue
          const h = hands[i]
          if (dot(h.normal, need) / size > 0.3) secure = true
          else if (calm && h.normal.y > -0.25) secure = true
          else if (steady && clawed(h, b)) secure = true
        }
      }
    }
    hold.secure = secure

    // The replay has the ball clear of the hand. A shot goes on that
    // alone. Anything else also needs the hands to have lost their hold
    // on it, so a fast carry on rough tracking is not read as a fumble.
    if (roll && !roll.touching && t - hold.since > GRACE / 2) {
      // Wait until the curve has enough poses beyond that moment to be
      // sure of it. The ball is already shown in flight meanwhile.
      const away = roll.gap > 0.03 && (shotLike(roll.p, roll.v) || (roll.gap > 0.25 && !secure))
      gone = away ? gone + 1 : 0
      if (gone >= 2 && roll.to - roll.left >= SETTLE) return release(t, 'rolled')
    } else gone = 0

    // Two new poses and a twentieth of a second without support: long
    // enough that jitter alone cannot shake a still ball loose.
    if (secure) {
      unsupported = 0
      loose = 0
    } else {
      if (!unsupported) loose = t
      unsupported++
    }
    // While a stroke is being replayed the replay says when the ball has
    // gone. The rule of thumb is for carrying.
    if (unsupported >= 2 && t - loose >= (f.speed > 2 ? 0 : 0.045) && !(stroke && roll)) release(t, 'free')
  }
  // The player was moved. Motion across the jump is not a throw.
  hold.jump = (t) => {
    fits = []
    unsupported = 0
    stroke = 0
    roll = null
    hold.since = t
    began = t
    blend = 0
    for (const h of hands) h.stream.clear()
  }
  hold.drop = (t = clock) => {
    if (hold.ball) release(t, 'cancel')
  }
  return hold
}
