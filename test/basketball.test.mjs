import assert from 'node:assert/strict'
import test from 'node:test'
import { createWorld, speedFor, idealRelease, outcome, predict, dragCoefficient, liftCoefficient, threePointer, BALLS, HOOP, COURT, G } from '../games/basketball/physics.js'
import { createNet } from '../games/basketball/net.js'
import { createHold, rollOff, sideways, assist, fit, ASSISTS } from '../games/basketball/hold.js'
import { measure, grade, cue, label, margin, zone } from '../games/basketball/shots.js'
import { createGame, SPOTS, MODES, OPTIONS } from '../games/basketball/game.js'
import { seatHeight, RACK } from '../games/basketball/rack.js'

const deg = Math.PI / 180
const HZ = 2 * Math.PI
const LINE = { x: 0, y: 2.134, z: COURT.freeThrow }
const near = (actual, expected, tolerance, what) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: ${actual} is not within ${tolerance} of ${expected}`)

// Release toward the rim at an elevation, a multiple of the ideal pace
// and an optional sideways error in degrees.
function release(p, elevation, spin, pace = 1, off = 0, ball = BALLS.leather) {
  const speed = speedFor(p, elevation * deg, spin * HZ, ball) * pace
  const heading = Math.atan2(-p.x, -p.z) + off * deg
  const flat = Math.cos(elevation * deg) * speed
  const v = { x: Math.sin(heading) * flat, y: Math.sin(elevation * deg) * speed, z: Math.cos(heading) * flat }
  const ux = v.x / flat,
    uz = v.z / flat
  return { p: { ...p }, v, w: { x: -uz * spin * HZ, y: 0, z: ux * spin * HZ }, spin: spin * HZ, speed }
}
function fly(shot, options = {}) {
  const world = createWorld(options)
  world.net = createNet(options.net)
  const ball = world.add(options.ball)
  world.launch(ball, shot.p, shot.v, shot.w)
  const seen = []
  for (let i = 0; i < 480 * 4; i++) {
    world.step(1 / 480)
    for (const e of world.events) seen.push(e.surface ? e.type + ':' + e.surface : e.type)
    world.events.length = 0
  }
  return { seen, ball, scored: seen.includes('score'), rim: seen.includes('rim') }
}

test('a free throw flies as measured ones do', () => {
  // Published kinematics: about 7.0 to 7.4 m/s at 52°, one second of
  // flight and an entry near 44°.
  const shot = release(LINE, 52, 3)
  near(shot.speed, 7.31, 0.06, 'release speed')
  const hit = predict(shot.p, shot.v, shot.w)
  near(hit.t, 1.01, 0.03, 'flight time')
  near(hit.apex, 3.85, 0.05, 'peak height')
  near(hit.entry, 43.6, 1, 'entry angle')
  near(hit.speed, 5.5, 0.15, 'arrival speed')
  near(Math.hypot(hit.x, hit.z), 0, 0.015, 'distance from the rim centre')
  // No drag or lift leaves the textbook parabola, which needs less pace.
  const vacuum = Math.sqrt((G * 4.191 ** 2) / (2 * Math.cos(52 * deg) ** 2 * (4.191 * Math.tan(52 * deg) - (HOOP.y - LINE.y))))
  assert.ok(shot.speed > vacuum && shot.speed < vacuum * 1.05, 'air costs a few percent of pace')
})

test('the ideal release swishes from every spot', () => {
  for (const spot of SPOTS) {
    // Close in, only a high arc leaves the rim open.
    const result = fly(release({ x: spot.x, y: 2.2, z: spot.z }, Math.hypot(spot.x, spot.z) < 3 ? 62 : 50, 2.5))
    assert.ok(result.scored, spot.label + ' scores')
    assert.ok(!result.rim, spot.label + ' touches nothing')
  }
})

test('pace decides the make within a couple of percent', () => {
  assert.ok(!fly(release(LINE, 52, 3, 0.97)).scored, '3% short misses')
  assert.ok(!fly(release(LINE, 52, 3, 1.02)).scored, '2% long misses')
  assert.ok(fly(release(LINE, 52, 3, 0.995)).scored)
  assert.ok(fly(release(LINE, 52, 3, 1.005)).scored)
  // Two degrees off line from fifteen feet is 15 cm at the rim.
  assert.ok(!fly(release(LINE, 52, 3, 1, 3)).scored, 'a shot 3° off line misses')
})

test('a flat shot has no rim to drop through', () => {
  // The opening seen by the ball is 2R − 2r / sin(entry).
  near(margin(90), 2 * HOOP.inner - 2 * BALLS.leather.r, 1e-9, 'straight down')
  near(margin(45), 0.1198, 0.001, '45°')
  assert.equal(margin(30), 0, 'below about 31.5° the ball is wider than the gap')
  const flat = fly(release(LINE, 32, 3))
  assert.ok(flat.rim && !flat.scored)
})

test('backspin carries the ball and softens the bounce', () => {
  const v = { x: 0, y: 5.8, z: -4.5 }
  const dead = predict(LINE, v, { x: 0, y: 0, z: 0 }),
    spun = predict(LINE, v, { x: 3 * HZ, y: 0, z: 0 })
  assert.ok(LINE.z - spun.z > LINE.z - dead.z + 0.05, 'Magnus lift adds carry')
  assert.ok(spun.entry > dead.entry, 'and steepens the entry')
  // A dropped ball with backspin kicks back toward the shooter.
  const world = createWorld()
  const ball = world.add()
  world.launch(ball, { x: 3, y: 1, z: 6 }, { x: 0, y: 0, z: -2 }, { x: 3 * HZ, y: 0, z: 0 })
  for (let i = 0; i < 480; i++) {
    world.step(1 / 480)
    if (ball.touched === 'floor') break
  }
  assert.ok(ball.v.z > -2 + 0.6, 'the floor takes pace off a backspinning ball')
  assert.ok(Math.abs(ball.w.x) < 3 * HZ, 'and spin with it')
})

test('balls bounce to the official height', () => {
  // Dropped from 1.8 m, a match ball must return to between 1.2 and
  // 1.4 m at its top, which is 0.96 to 1.16 m at its underside.
  for (const kind of Object.keys(BALLS)) {
    const world = createWorld()
    const ball = world.add(kind)
    world.launch(ball, { x: 3, y: 1.8 + ball.r, z: 6 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 })
    let top = 0,
      landed = false
    for (let i = 0; i < 480 * 2.5; i++) {
      world.step(1 / 480)
      landed ||= ball.grounded
      if (landed) top = Math.max(top, ball.p.y - ball.r)
    }
    assert.ok(top > 0.96 && top < 1.16, `${kind} rebounds to ${top.toFixed(3)} m`)
  }
  const world = createWorld()
  const ball = world.add()
  world.launch(ball, { x: 3, y: 1.8 + ball.r, z: 6 }, { x: 0.4, y: 0, z: 0 }, { x: 0, y: 0, z: 0 })
  for (let i = 0; i < 480 * 30 && !ball.asleep; i++) world.step(1 / 480)
  assert.ok(ball.asleep, 'a loose ball comes to rest')
  near(ball.p.y, ball.r, 1e-3, 'on the ground')
})

test('the net takes speed off a made shot', () => {
  for (const net of ['nylon', 'chain']) {
    assert.ok(fly(release(LINE, 52, 3), { net }).scored)
  }
  const drop = (net) => {
    const world = createWorld()
    if (net) world.net = createNet(net)
    const ball = world.add()
    world.launch(ball, { x: 0, y: 3.4, z: 0 }, { x: 0, y: -5, z: 0 }, { x: 0, y: 0, z: 0 })
    for (let i = 0; i < 480 * 0.14; i++) world.step(1 / 480)
    return -ball.v.y
  }
  assert.ok(drop('nylon') < drop(null) - 0.5, 'cords slow the ball')
})

test('the backboard and rim return the ball', () => {
  const world = createWorld()
  const ball = world.add()
  world.launch(ball, { x: 0.5, y: 3.4, z: 1.5 }, { x: 0, y: 0.6, z: -5 }, { x: 0, y: 0, z: 0 })
  let board = false
  for (let i = 0; i < 480; i++) {
    world.step(1 / 480)
    board ||= world.events.some((e) => e.surface === 'board')
    world.events.length = 0
  }
  assert.ok(board && ball.v.z > 0, 'it comes back off the glass')
  assert.ok(ball.p.z > HOOP.boardZ, 'and never passes through it')
})

// One hand lifting a ball through a shooting stroke at a tracking rate.
// The wrist runs up a straight line, speeding up and slowing again. The
// palm tips forward a little on the way, or with `snap` the wrist turns
// over by that many degrees around the fastest moment. `gap` is a window
// of the stroke, in seconds from its start, with the hand out of sight.
const REACH = 0.012
function strokePose({ peak = 7.3, angle = 52, snap = 0 } = {}, r = BALLS.leather.r) {
  const rise = 0.24,
    fall = 0.11,
    span = 0.09
  const pace = (t) => (t < 0 ? 0 : t < rise ? peak * (0.5 - 0.5 * Math.cos((Math.PI * t) / rise)) : t < rise + fall ? peak * (0.5 + 0.5 * Math.cos((Math.PI * (t - rise)) / fall)) : 0)
  const travel = (t) => {
    let s = 0
    for (let k = 0; k < 300; k++) s += pace((t * (k + 0.5)) / 300) * (t / 300)
    return t < 0 ? 0 : s
  }
  const ease = (k) => {
    k = Math.min(1, Math.max(0, k))
    return k * k * (3 - 2 * k)
  }
  const pose = (t) => {
    const turned = snap ? snap * ease((t - rise + 0.06) / 0.12) : 20 * Math.min(1, Math.max(0, t / (rise + fall)))
    const a = (75 - turned) * deg,
      s = travel(t)
    const normal = { x: 0, y: Math.sin(a), z: -Math.cos(a) },
      finger = { x: 0, y: Math.cos(a), z: Math.sin(a) }
    const wrist = { x: 0.15, y: 1.75 + Math.sin(angle * deg) * s, z: 4.6 - Math.cos(angle * deg) * s }
    const along = (d) => ({ x: wrist.x, y: wrist.y + d * finger.y, z: wrist.z + d * finger.z })
    const knuckle = along(span)
    return { normal, finger, wrist, knuckle, palm: along(span / 2), tip: along(2 * span), seat: { x: knuckle.x, y: knuckle.y + normal.y * (r + REACH), z: knuckle.z + normal.z * (r + REACH) } }
  }
  return { pose, rise, fall }
}
// What the seat does, worked out from the motion alone: the ball rides
// on it until the palm would have to pull to keep it, and leaves with
// the velocity the seat had then.
function heldRelease(pose, rise) {
  const e = 0.001
  const at = (t) => pose(t).seat
  for (let t = rise * 0.6; t < rise + 0.2; t += 0.0005) {
    const a = at(t - e),
      b = at(t),
      c = at(t + e)
    const n = pose(t).normal
    const push = ((a.y + c.y - 2 * b.y) / (e * e) + G) * n.y + ((a.z + c.z - 2 * b.z) / (e * e)) * n.z
    if (push < 0) return { t, v: { x: 0, y: (c.y - a.y) / (2 * e), z: (c.z - a.z) / (2 * e) } }
  }
  return null
}
function stroke({ rate = 72, noise = 0.001, held = rate, gap = null, level = 'sim', power = 1, seed = 7, ...shape } = {}) {
  const world = createWorld()
  const hold = createHold(world, { assist: level, power })
  const ball = world.add()
  const { pose, rise } = strokePose(shape, ball.r)
  const jitter = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * noise
  const shake = (p) => ({ x: p.x + jitter(), y: p.y + jitter(), z: p.z + jitter() })
  Object.assign(ball.p, pose(-1).seat)
  let seen = null
  for (let frame = 0; frame < rate * 1.5; frame++) {
    const t = frame / rate - 0.5
    // A headset may report hands less often than it draws.
    if (frame % Math.max(1, Math.round(rate / held)) === 0 || !seen) {
      const exact = pose(t)
      seen = { normal: exact.normal, palm: shake(exact.palm), wrist: shake(exact.wrist), pad: shake(exact.tip) }
    }
    const hand = hold.hands[0]
    hand.tracked = !(gap && t > gap[0] && t < gap[1])
    hand.button = null
    Object.assign(hand, seen)
    hand.tips = []
    hold.update(frame / rate, 1 / rate)
    world.step(1 / rate)
    const out = hold.events.find((e) => e.type !== 'grab')
    // Times on the stroke's own clock, and the velocity the ball left
    // the hand with, before gravity had it.
    if (out) return { ...out, at: t, left: out.left - 0.5, away: { ...out.raw }, rise, pose, truth: heldRelease(pose, rise) }
    hold.events.length = 0
  }
  return null
}
const pace = (v) => Math.hypot(v.x, v.y, v.z)
const arc = (v) => Math.atan2(v.y, Math.hypot(v.x, v.z)) / deg

test('an open hand lets the ball go when it stops pushing', () => {
  for (const rate of [60, 72, 90, 120]) {
    const e = stroke({ rate })
    assert.equal(e.type, 'shot')
    assert.equal(e.reason, 'rolled', 'no button and no gesture: the ball came off the hand')
    near(pace(e.away) / pace(e.truth.v), 1, 0.015, `speed at ${rate} Hz`)
    near(arc(e.away), arc(e.truth.v), 1, `launch angle at ${rate} Hz`)
    near(e.left, e.truth.t, 0.02, 'the moment it left')
    assert.ok(e.at > e.truth.t + 0.04 && e.at < e.truth.t + 0.14, 'noticed once the tracking has settled, and credited back')
    assert.ok(e.measured && Math.abs(e.spin) < 0.5 * HZ, 'a stiff wrist puts almost no spin on it')
  }
})

test('a wrist snap adds pace through the fingertips, and backspin', () => {
  const stiff = stroke({ peak: 6 }),
    snapped = stroke({ peak: 6, snap: 60 })
  assert.equal(snapped.reason, 'rolled')
  assert.ok(pace(snapped.away) > pace(stiff.away) + 0.8, 'the fingers add to what the arm gave')
  // The ball cannot leave faster than the fastest part of the hand that
  // touched it.
  let fastest = 0
  for (let t = 0; t < 0.4; t += 0.001) {
    const a = snapped.pose(t - 0.0005).tip,
      b = snapped.pose(t + 0.0005).tip
    fastest = Math.max(fastest, Math.hypot(b.y - a.y, b.z - a.z) / 0.001)
  }
  assert.ok(pace(snapped.away) < fastest * 1.02, 'no faster than the fingertips')
  assert.ok(arc(snapped.away) < arc(stiff.away), 'and flatter, as the palm turns toward the rim')
  assert.ok(snapped.spin > 1 * HZ && snapped.spin < 3.2 * HZ, `backspin of ${(snapped.spin / HZ).toFixed(2)} rev/s`)
  // The same stroke read twice from different tracker noise lands close.
  const again = stroke({ peak: 6, snap: 60, seed: 99 })
  near(pace(again.away) / pace(snapped.away), 1, 0.025, 'repeatable pace')
  near(arc(again.away), arc(snapped.away), 1.5, 'repeatable angle')
})

test('the release survives slow, noisy and interrupted tracking', () => {
  const slow = stroke({ rate: 72, held: 30 })
  near(pace(slow.away) / pace(slow.truth.v), 1, 0.03, 'hands reported at 30 Hz')
  near(arc(slow.away), arc(slow.truth.v), 1.5, 'hands reported at 30 Hz')
  const noisy = stroke({ noise: 0.004 })
  near(pace(noisy.away) / pace(noisy.truth.v), 1, 0.04, '4 mm of jitter')
  const three = stroke({ peak: 8.8, angle: 49 })
  near(pace(three.away) / pace(three.truth.v), 1, 0.015, 'a longer shot')
  // Hands often leave the cameras' view above the head. A blink across
  // the release is bridged.
  const blink = stroke({ gap: [0.2, 0.27] })
  assert.equal(blink.type, 'shot')
  assert.equal(blink.reason, 'rolled')
  near(pace(blink.away) / pace(blink.truth.v), 1, 0.03, 'out of sight for 70 ms across the release')
  // Gone for good just before the fastest moment: the ball keeps what
  // it was last seen to have, and nothing is invented.
  const lost = stroke({ gap: [0.22, 9] })
  assert.equal(lost.type, 'shot')
  assert.equal(lost.reason, 'lost')
  assert.ok(pace(lost.away) <= pace(lost.truth.v) * 1.01 && pace(lost.away) > pace(lost.truth.v) * 0.9, 'tracking lost before the peak')
})

// Exact poses of a hand for the replay, every 2 ms.
function poses(pose, from, to) {
  const list = []
  for (let t = from; t <= to; t += 0.002) {
    const h = pose(t)
    list.push({ t, wrist: h.wrist, knuckle: h.knuckle, side: sideways(h.wrist, h.knuckle, h.normal), bad: false })
  }
  return list
}

test('the replayed ball obeys the hand under it', () => {
  const ball = BALLS.leather
  // At rest on a level palm it stays put.
  const level = () => ({ wrist: { x: 0, y: 1.2, z: 4 }, knuckle: { x: 0, y: 1.2, z: 3.91 }, normal: { x: 0, y: 1, z: 0 } })
  const rest = rollOff(poses(level, 0, 0.5), 0, 0.5, ball)
  assert.ok(rest.touching && rest.gap < 1e-6)
  near(pace(rest.v), 0, 0.02, 'a resting ball')
  near(rest.p.y, 1.2 + ball.r + REACH, 0.002, 'on the palm')
  // Held through a push with the palm 35° off the line of the push, it
  // goes where the hand goes. Nothing rolls away.
  const tilted = (t) => {
    const s = 12 * Math.max(0, t) ** 2
    const wrist = { x: 0, y: 1.2 + s * Math.sin(55 * deg), z: 4 - s * Math.cos(55 * deg) }
    return { wrist, knuckle: { x: 0, y: wrist.y, z: wrist.z + 0.09 }, normal: { x: 0, y: 1, z: 0 } }
  }
  const pushed = rollOff(poses(tilted, -0.05, 0.25), 0, 0.25, ball)
  assert.ok(pushed.touching)
  near(pace(pushed.v), 24 * 0.25, 0.08, 'the hand’s speed')
  near(arc(pushed.v), 55, 0.5, 'along the hand’s path')
  // A whole stroke with a quiet wrist: the ball flies on from the moment
  // the palm would have had to pull, with the velocity the seat had.
  const { pose, rise } = strokePose({ peak: 7 })
  const truth = heldRelease(pose, rise)
  const flown = rollOff(poses(pose, -0.1, rise + 0.1), 0, rise + 0.1, ball)
  assert.ok(!flown.touching && flown.gap > 0.1)
  near(flown.left, truth.t, 0.01, 'it leaves as the hand slows')
  const away = { x: 0, y: flown.v.y + G * (flown.to - flown.left), z: flown.v.z }
  near(pace(away) / pace(truth.v), 1, 0.01, 'with the speed it had')
  near(arc(away), arc(truth.v), 0.5, 'and the direction')
  assert.equal(rollOff(poses(level, 0, 0.004), 0, 0.004, ball), null, 'too few poses to say')
})

test('a resting or carried ball stays in the hand', () => {
  const world = createWorld()
  const hold = createHold(world, { assist: 'sim', power: 1 })
  const ball = world.add()
  Object.assign(ball.p, { x: 0, y: 1.2 + ball.r + 0.012, z: 4 })
  const hand = hold.hands[0]
  hand.tracked = true
  hand.button = null
  for (let frame = 0; frame < 72 * 3; frame++) {
    const t = frame / 72
    // Walk it around at arm's length, palm up.
    hand.palm = { x: 0.3 * Math.sin(t * 2), y: 1.2 + 0.15 * Math.sin(t * 3), z: 4 }
    hand.normal = { x: 0, y: 1, z: 0 }
    hand.wrist = { x: hand.palm.x, y: hand.palm.y, z: 4.07 }
    hand.pad = { x: hand.palm.x, y: hand.palm.y, z: 3.9 }
    hold.update(t, 1 / 72)
  }
  assert.equal(hold.ball, ball)
  // Turn the open palm over and it falls.
  for (let frame = 0; frame < 40 && hold.ball; frame++) {
    hand.normal = { x: 0, y: -1, z: 0 }
    hold.update(3 + frame / 72, 1 / 72)
  }
  assert.equal(hold.ball, null)
  assert.equal(hold.events.at(-1).type, 'drop')
})

test('a controller holds on squeeze and throws on release', () => {
  const world = createWorld()
  const hold = createHold(world, { assist: 'sim', power: 1 })
  const ball = world.add()
  Object.assign(ball.p, { x: 0, y: 1.3, z: 4 })
  const hand = hold.hands[0]
  hand.tracked = true
  for (let frame = 0; frame < 90; frame++) {
    const t = frame / 72,
      u = Math.max(0, t - 0.6)
    hand.button = t > 0.1 && t < 1
    hand.palm = { x: 0, y: 1.2 + 4 * u, z: 4 - 3 * u }
    hand.normal = { x: 0, y: 1, z: 0 }
    hand.wrist = { ...hand.palm }
    hand.pad = { ...hand.palm }
    hold.update(t, 1 / 72)
    if (t > 0.3 && t < 0.95) assert.equal(hold.ball, ball)
  }
  const e = hold.events.find((x) => x.type === 'shot')
  assert.equal(e.reason, 'button')
  near(pace(e.raw), 5, 0.25, 'the hand speed at release')
  assert.equal(e.measured, false, 'a controller has no fingers to read spin from')
})

test('assist trims error but never changes the arc', () => {
  const ball = BALLS.leather
  const shot = release(LINE, 50, 2.5, 1.05, 4)
  for (const level of Object.keys(ASSISTS)) {
    const out = assist(shot.p, shot.v, shot.spin, level, ball)
    near(arc(out), 50, 1e-6, level + ' keeps the elevation')
    if (level === 'sim') {
      assert.deepEqual([out.x, out.y, out.z], [shot.v.x, shot.v.y, shot.v.z])
      assert.equal(out.helped, false)
      continue
    }
    if (!out.helped) continue
    const ideal = speedFor(shot.p, 50 * deg, shot.spin, ball)
    near(pace(out) / ideal - 1, 0.05 * (1 - ASSISTS[level].blend), 1e-3, level + ' removes its share of the pace error')
  }
  // Outside the window nothing is touched, however generous the level.
  const wild = release(LINE, 50, 2.5, 1.4, 25)
  assert.equal(assist(wild.p, wild.v, wild.spin, 'arcade', ball).helped, false)
  assert.equal(fit([{ t: 0, p: { x: 0, y: 0, z: 0 } }], 0, 1), null, 'one sample is not a velocity')
})

test('every shot is measured and explained', () => {
  const pure = release(LINE, 52, 3)
  const shot = measure({ ...pure, measured: true, helped: false }, BALLS.leather)
  near(shot.angle, 52, 1e-6, 'launch angle')
  near(shot.spin, 3, 1e-6, 'backspin in revolutions a second')
  near(shot.depth, HOOP.inner, 0.015, 'depth from the front of the rim')
  near(shot.depth, shot.ideal, 1e-6, 'which is the ideal for this arc')
  near(shot.side, 0, 1e-6, 'left and right')
  near(shot.pace, 0, 1e-6, 'pace against the ideal')
  assert.equal(grade(shot).letter, 'A')
  assert.match(cue(shot), /^Pure/)
  const right = measure({ ...release(LINE, 52, 3, 1, -3), measured: true }, BALLS.leather)
  assert.ok(right.side > 0.15 && right.aim > 2.9, 'positive is the shooter’s right')
  assert.match(cue(right), /cm right of centre/)
  const short = measure({ ...release(LINE, 52, 3, 0.95), measured: true }, BALLS.leather)
  assert.match(cue(short), /cm short\. This arc needed 0\.\d\d m\/s more/)
  const flat = measure({ ...release(LINE, 47.5, 3), measured: true }, BALLS.leather)
  assert.ok(flat.room > 0 && flat.room < shot.room, 'a flatter arc leaves less room at the rim')
  assert.match(cue(flat), /^Flat at \d+°/)
  assert.ok(grade(flat).score < grade(shot).score)
  // Flatter still and there is no pace that drops clean.
  const hopeless = measure({ ...release(LINE, 34, 3), measured: true }, BALLS.leather)
  assert.ok(hopeless.room <= 0)
  assert.match(cue(hopeless), /^Too flat to drop clean from here at 34°/)
  assert.ok(grade(hopeless).score < 65, 'no arc, no good grade')
  // Straight under the rim there is no shot line, and no nonsense either.
  const under = measure({ p: { x: 0, y: 2.4, z: 0 }, v: { x: 0, y: 4, z: 0 }, w: { x: 0, y: 0, z: 0 }, spin: 0, measured: true }, BALLS.leather)
  for (const key of ['aim', 'depth', 'side', 'pace', 'ideal', 'angle']) assert.ok(Number.isFinite(under[key]), key + ' under the rim')
  assert.equal(zone(0, 3), 'paint')
  assert.equal(zone(3, 4), 'midrange')
  assert.equal(zone(-6.95, 0.3), 'corner three')
  assert.equal(zone(0, 7.05), 'top three')
  assert.ok(threePointer(0, 6.76) && !threePointer(0, 6.74) && threePointer(6.61, 0.2))
  assert.equal(label({ result: 'swish' }), 'Swish')
  assert.equal(label({ result: 'rim', depth: 0.1, side: 0 }), 'Front rim')
  assert.equal(label({ result: 'rim', depth: 0.4, side: 0 }), 'Back rim')
  assert.equal(label({ result: 'made', rim: 0, board: 0, other: 1 }), 'Lucky bounce')
})

function memory() {
  const kept = new Map()
  globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) }
  return kept
}
// Shoot the first racked ball from where the player stands.
function attempt(game, pace = 1, elevation = 50) {
  // Wait for a ball to roll home if the rack is empty.
  for (let i = 0; i < 72 * 10 && !game.balls.some((b) => b.racked); i++) game.tick(1 / 72)
  const ball = game.balls.find((b) => b.racked)
  const shot = release({ x: game.player.x, y: 2.2, z: game.player.z }, elevation, 2.5, pace, 0, ball)
  game.grabbed(ball)
  game.world.launch(ball, shot.p, shot.v, shot.w)
  game.shoot({ type: 'shot', ball, p: shot.p, v: shot.v, raw: shot.v, w: shot.w, spin: shot.spin, measured: true, helped: false })
  const before = game.session.shots.length
  for (let i = 0; i < 72 * 6 && game.session.shots.length === before; i++) game.tick(1 / 72)
  return game.last
}

test('the court keeps score', () => {
  memory()
  const game = createGame()
  assert.equal(game.balls.length, 5)
  for (const ball of game.balls) {
    assert.ok(ball.racked && ball.asleep)
    near(ball.p.y, seatHeight(ball.r), 1e-9, 'resting on the rails')
    assert.ok(Math.hypot(ball.p.x - game.player.x, ball.p.z - game.player.z) < 1.2, 'within reach')
  }
  assert.ok(seatHeight(0.1193) > RACK.rail + 0.09)
  const swish = attempt(game)
  assert.equal(swish.result, 'swish')
  assert.equal(game.session.points, 2)
  game.go(SPOTS.findIndex((s) => s.id === 'top'))
  assert.ok(Math.hypot(game.balls.find((b) => b.racked).p.x - game.player.x, game.balls.find((b) => b.racked).p.z - game.player.z) < 1.2, 'the rack follows')
  const three = attempt(game)
  assert.equal(three.result, 'swish')
  assert.ok(three.three)
  assert.equal(game.session.points, 5)
  assert.equal(game.session.streak, 2)
  const brick = attempt(game, 0.9)
  assert.equal(brick.made, false)
  assert.equal(brick.label, 'Air ball')
  assert.equal(game.session.streak, 0)
  assert.equal(game.session.best, 2)
  assert.deepEqual(game.session.zones['top three'], { made: 1, taken: 2 })
  // Loose balls come home.
  for (let i = 0; i < 72 * 8; i++) game.tick(1 / 72)
  assert.ok(game.balls.every((b) => b.racked))
})

test('drills run to a finish', () => {
  memory()
  const game = createGame()
  game.setMode('tour')
  assert.equal(SPOTS[game.player.spot].id, 'cornerL')
  attempt(game, 0.9)
  assert.equal(game.drill.step, 0, 'a miss stays put')
  for (let i = 0; i < 6; i++) attempt(game)
  assert.equal(game.drill.state, 'done')
  assert.equal(game.drill.shots, 7)
  assert.equal(game.bests.tour.shots, 7)

  game.setMode('line')
  assert.equal(SPOTS[game.player.spot].id, 'line')
  attempt(game)
  attempt(game)
  attempt(game, 0.9)
  assert.equal(game.drill.streak, 0)
  assert.equal(game.bests.line, 2)

  game.setMode('clock')
  assert.equal(game.drill.state, 'ready', 'the clock waits for the first shot')
  attempt(game)
  assert.equal(game.drill.score, 3, 'a swish pays one extra')
  for (let i = 0; i < 72 * 61; i++) game.tick(1 / 72)
  assert.equal(game.drill.state, 'done')
  assert.equal(game.bests.clock, 3)
  assert.deepEqual(Object.keys(MODES), ['free', 'tour', 'line', 'clock'])
})

test('setup is remembered and applied', () => {
  const kept = memory()
  const game = createGame()
  game.set('ball', 'six')
  game.set('net', 'chain')
  game.set('rim', 'double')
  game.set('assist', 'nonsense')
  assert.equal(game.settings.assist, 'standard')
  assert.ok(game.balls.every((b) => b.r === BALLS.six.r && b.m === BALLS.six.m))
  assert.equal(game.world.net.kind, 'chain')
  assert.equal(game.world.doubleRim, true)
  assert.equal(attempt(game).result, 'swish', 'a smaller ball on a chain net still drops')
  const again = createGame()
  assert.equal(again.settings.ball, 'six')
  assert.equal(again.settings.rim, 'double')
  kept.set('parkside.v1', '{"settings":{"assist":"god"},"bests":7}')
  assert.equal(createGame().settings.assist, 'standard', 'a damaged save is ignored')
  for (const [key, list] of Object.entries(OPTIONS)) assert.ok(list.includes(game.settings[key]), key)
})

test('contacts are found where they happen, not a step late', () => {
  // The same front-rim shot stepped at different frame rates bounces
  // the same way.
  const after = (rate) => {
    const world = createWorld()
    const ball = world.add()
    const shot = release(LINE, 52, 3, 0.975)
    world.launch(ball, shot.p, shot.v, shot.w)
    let rim = false
    for (let i = 0; i < rate * 1.25; i++) {
      world.step(1 / rate)
      rim ||= world.events.some((e) => e.type === 'rim')
      world.events.length = 0
    }
    assert.ok(rim, 'it caught the rim')
    return ball.v
  }
  const a = after(72),
    b = after(90),
    c = after(480)
  near(Math.hypot(a.x - c.x, a.y - c.y, a.z - c.z), 0, 0.12, '72 Hz against 480 Hz')
  near(Math.hypot(b.x - c.x, b.y - c.y, b.z - c.z), 0, 0.12, '90 Hz against 480 Hz')
  // A ball thrown hard enough to cross the glass in one step still
  // meets it.
  const world = createWorld()
  const ball = world.add()
  world.launch(ball, { x: 0.4, y: 3.5, z: 2 }, { x: 0, y: 0, z: -45 }, { x: 0, y: 0, z: 0 })
  for (let i = 0; i < 48; i++) {
    world.step(1 / 480)
    assert.ok(ball.p.z > HOOP.boardZ, 'never through the board')
  }
  assert.ok(ball.v.z > 0)
})

test('only a ball that comes down through the rim scores', () => {
  // Up through the hoop from underneath and back down the same way.
  const world = createWorld()
  world.net = createNet('nylon')
  const ball = world.add()
  world.launch(ball, { x: 0, y: 2.3, z: 0 }, { x: 0, y: 6.5, z: 0 }, { x: 0, y: 0, z: 0 })
  let scored = false,
    top = 0
  for (let i = 0; i < 480 * 3; i++) {
    world.step(1 / 480)
    top = Math.max(top, ball.p.y)
    scored ||= world.events.some((e) => e.type === 'score')
    world.events.length = 0
  }
  assert.ok(top > HOOP.y + 0.3, 'it went up through the ring')
  assert.ok(!scored, 'and that is not a basket')
  // A clean deep three is a make, not an air ball.
  assert.ok(fly(release({ x: 0, y: 2.3, z: 9.1 }, 48, 2.5)).scored)
})

test('air drag and lift follow the measured curves', () => {
  near(dragCoefficient(2), 0.54, 0.01, 'below the drag crisis')
  near(dragCoefficient(9), 0.4, 0.01, 'above it')
  assert.ok(dragCoefficient(5.2) < 0.54 && dragCoefficient(5.2) > 0.4)
  near(liftCoefficient(0.05), 0.075, 1e-9, 'slow spin')
  near(liftCoefficient(0.2), 0.21, 1e-9, 'shooting spin')
  assert.equal(liftCoefficient(5), 0.4, 'it saturates')
  // The ideal pace leaves the ball as much room at the front of the rim
  // as at the back, and says how much.
  const ideal = idealRelease(LINE, 52 * deg, 3 * HZ)
  near(ideal.room, 0.0355, 0.003, 'clearance at 52°')
  assert.ok(idealRelease(LINE, 60 * deg, 3 * HZ).room > ideal.room, 'more arc, more room')
  assert.ok(idealRelease(LINE, 40 * deg, 3 * HZ).room < 0, 'too flat to clear both sides')
  assert.equal(idealRelease({ x: 0, y: 2.1, z: 12 }, 8 * deg, 0), null, 'an arc that never comes down through rim height')
})

test('assist never spoils a shot that was going in', () => {
  const ball = BALLS.leather
  let made = 0,
    helped = 0
  for (const level of ['pro', 'standard', 'arcade'])
    for (const push of [0.975, 0.99, 1, 1.01, 1.025])
      for (const off of [-2.5, -1.2, 0, 1.2, 2.5]) {
        const shot = release(LINE, 52, 2.2, push, off)
        const good = outcome(shot.p, shot.v, shot.w, ball)
        const out = assist(shot.p, shot.v, shot.spin, level, ball, shot.w)
        if (out.helped) helped++
        if (!good) continue
        made++
        assert.equal(out.helped, false, `${level} leaves a make alone at ${push} and ${off}°`)
      }
  assert.ok(made > 10 && helped > 10, `the grid has both makes and near misses: ${made} made, ${helped} helped`)
  // And a miss it does touch is never made worse.
  const miss = release(LINE, 52, 2.2, 1.03, 1)
  const fixed = assist(miss.p, miss.v, miss.spin, 'standard', ball, miss.w)
  assert.ok(fixed.helped)
  assert.ok(Math.abs(pace(fixed) / speedFor(LINE, 52 * deg, miss.spin) - 1) < 0.03)
})

test('touches, catches and the buzzer are judged fairly', () => {
  const kept = memory()
  const game = createGame()
  const launch = (push = 1) => {
    for (let i = 0; i < 72 * 10 && !game.balls.some((b) => b.racked); i++) game.tick(1 / 72)
    const ball = game.balls.find((b) => b.racked)
    const shot = release({ x: game.player.x, y: 2.2, z: game.player.z }, 50, 2.5, push, 0, ball)
    game.grabbed(ball)
    game.world.launch(ball, shot.p, shot.v, shot.w)
    game.shoot({ type: 'shot', ball, p: shot.p, v: shot.v, raw: shot.v, w: shot.w, spin: shot.spin, measured: true, helped: false })
    return ball
  }
  const finish = () => {
    const before = game.session.shots.length
    for (let i = 0; i < 72 * 6 && game.session.shots.length === before; i++) game.tick(1 / 72)
    return game.last
  }
  // Off another ball on the way and through the net: a make, not a swish.
  let ball = launch()
  game.tick(1 / 72)
  game.world.events.push({ type: 'hit', ball, surface: 'ball', speed: 1, x: 0, y: 3, z: 2 })
  const lucky = finish()
  assert.equal(lucky.result, 'made')
  assert.equal(lucky.label, 'Lucky bounce')
  // Catching your own toss before it touches anything is not an attempt.
  ball = launch()
  for (let i = 0; i < 10; i++) game.tick(1 / 72)
  const taken = game.session.shots.length
  game.grabbed(ball)
  assert.equal(game.session.shots.length, taken)
  assert.equal(game.live.size, 0)
  game.home(ball)

  // Free throws count from the line only.
  game.setMode('line')
  attempt(game)
  assert.equal(game.drill.streak, 1)
  game.walk(0, 2.2)
  attempt(game, 1, 60)
  assert.equal(game.drill.streak, 1, 'a shot from in close is not a free throw')
  assert.equal(game.drill.shots, 1)
  assert.match(game.tip, /not from the line/)

  // A shot in the air at the buzzer counts. One let go after it does not.
  game.setMode('clock')
  game.go(SPOTS.findIndex((s) => s.id === 'line'))
  attempt(game)
  assert.equal(game.drill.score, 3)
  while (game.drill.time > 0.3) game.tick(1 / 72)
  launch()
  while (game.drill.state === 'run') game.tick(1 / 72)
  assert.equal(game.drill.state, 'buzzer', 'the last ball is still in the air')
  launch()
  for (let i = 0; i < 72 * 8; i++) game.tick(1 / 72)
  assert.equal(game.drill.state, 'done')
  assert.equal(game.drill.score, 6, 'the first counted, the late one did not')
  assert.equal(game.bests.clock, 6)

  // A racked ball knocked off its seat is a loose ball.
  const racked = game.balls.find((b) => b.racked)
  racked.asleep = false
  racked.v.x = 1
  game.tick(1 / 72)
  assert.equal(racked.racked, false)

  // Records that are not records are not believed.
  kept.set('parkside.v1', JSON.stringify({ bests: { tour: 'fast', line: -4, clock: '9', streak: null } }))
  assert.deepEqual(createGame().bests, { tour: null, line: 0, clock: 0, streak: 0 })
  kept.set('parkside.v1', JSON.stringify({ bests: { tour: { shots: 7, time: 41.5 }, line: 12, clock: 30, streak: 9 } }))
  assert.deepEqual(createGame().bests, { tour: { shots: 7, time: 41.5 }, line: 12, clock: 30, streak: 9 })
})

test('a release noticed late has flown just as it would have', () => {
  const p = { x: 0.2, y: 2.2, z: 4.2 },
    v = { x: -0.2, y: 5.9, z: -4.2 },
    w = { x: -2.5 * HZ, y: 0, z: 0 }
  const late = createWorld(),
    live = createWorld()
  const a = late.add('leather'),
    b = live.add('leather')
  const steps = 31
  late.launch(a, p, v, w, steps / 480)
  live.launch(b, p, v, w)
  for (let i = 0; i < steps; i++) live.step(1 / 480)
  near(a.p.x, b.p.x, 1e-6)
  near(a.p.y, b.p.y, 1e-6)
  near(a.p.z, b.p.z, 1e-6)
  near(a.v.y, b.v.y, 1e-6)
  // And a part of a step is flown too, not dropped.
  const odd = createWorld().add('leather')
  late.launch(odd, p, v, w, 0.065)
  near(odd.p.y, p.y + v.y * 0.065 - 0.5 * G * 0.065 ** 2, 0.003, 'height after 65 ms')
  near(odd.p.z, p.z + v.z * 0.065, 0.003, 'distance after 65 ms')
  assert.ok(odd.p.z > p.z + v.z * 0.065, 'air has slowed it a little')
})
