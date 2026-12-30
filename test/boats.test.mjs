import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BufferGeometry, Float32BufferAttribute, Matrix4, PerspectiveCamera } from 'three'
import { sceneryCulling } from '../games/boats/visibility.js'
import { angle, clamp, clock, freshProfile, hulls, performanceOf, stock, venues } from '../games/boats/catalog.js'
import { Cup } from '../games/boats/cup.js'
import { Course, validateCourse } from '../games/boats/course.js'
import { courseKey, parseProfile, record } from '../games/boats/profile.js'
import { Race, STEP, rampWidth, rampLength, distanceAlong } from '../games/boats/race.js'
import { clearOfRamps, deckAt } from '../games/boats/ramps.js'
import { crossWakes, leaveWake, trailSize, wakeWidth } from '../games/boats/wash.js'
import { canJump, jumpCost, propel, savePose } from '../games/boats/handling.js'
import { surface, swell } from '../games/boats/waves.js'
import { guidance, readField } from '../games/boats/instruments.js'

const tracks = venues.map((v) => new Course(v))
const setup = (options = {}, course = tracks[0]) =>
  new Race(course, { ...freshProfile(), laps: 1, ...options }, 791)
function advance(race, seconds, input = {}) {
  for (let i = 0; i < Math.round(seconds / STEP) && !race.done; i++) race.step(input)
  return race.drain()
}
const near = (actual, expected, epsilon = 1e-6) =>
  assert.ok(Math.abs(actual - expected) < epsilon, actual + ' ≈ ' + expected)
function place(race, d, s = 0) {
  const p = race.course.at(d, s)
  Object.assign(race.player, { d, s, x: p.x, z: p.z, yaw: p.heading, travel: p.heading })
}

test('all stock hulls and fitting combinations stay in range and alter handling', () => {
  const hullSpeeds = new Set()
  for (const [id, h] of hulls.entries()) {
    const base = performanceOf(stock(id))
    assert.deepEqual(base.ratings, h.stats)
    hullSpeeds.add(base.speed)
    for (let engine = 0; engine < 3; engine++)
      for (let fins = 0; fins < 3; fins++)
        for (let tank = 0; tank < 3; tank++) {
          const v = performanceOf({ ...stock(id), engine, fins, tank })
          for (const rating of v.ratings) assert.ok(rating > 0 && rating <= 12)
          assert.ok(v.speed > 40 && v.power > 10 && v.steering > 0 && v.grip > 0 && v.mass > 0)
          assert.equal(v.capacity, [100, 75, 140][tank])
        }
    const fit = (key, n) => performanceOf({ ...stock(id), [key]: n })
    assert.ok(fit('engine', 2).speed > base.speed && fit('engine', 1).power > base.power)
    assert.ok(fit('fins', 1).grip > base.grip && fit('fins', 2).steering < base.steering)
    assert.ok(fit('tank', 1).power > base.power && fit('tank', 2).power < base.power)
  }
  assert.equal(hullSpeeds.size, hulls.length)
})

test('circuit and lane sampling are continuous on both sides of the lap seam', () => {
  for (const c of tracks) {
    assert.equal(validateCourse(c.def), '')
    assert.ok(c.length > 2000)
    for (const t of [-0.04, -0.001, 0, 0.092, 0.46, 0.77, 0.998, 1.11, 2.51]) {
      const d = t * c.length
      for (const side of [-13, 0, 17]) {
        const p = c.at(d, side)
        const hit = c.nearest(p.x, p.z, d - 1)
        near(hit.d, d, 0.56)
        near(hit.lateral, side, 0.05)
        near(distanceAlong(c.nearest(p.x, p.z).d, d, c.length), 0, 0.56)
      }
    }
    const r = setup({ opponents: 11 }, c)
    for (const b of r.boats) {
      assert.equal(b.finish, null)
      assert.ok(b.d < 0 && Math.abs(b.s) < c.width - 5)
      for (const other of r.boats) if (b !== other) assert.ok(Math.hypot(b.x - other.x, b.z - other.z) > 8.4)
    }
  }
})

test('the arena validator handles empty, malformed, unsafe and crossed courses', () => {
  const good = structuredClone(venues[0])
  for (const change of [
    { name: '' },
    { points: [] },
    { fuel: undefined },
    { width: 5 },
    { theme: 2 },
    { chop: NaN },
    {
      points: [
        [0, 1],
        [1, 2],
        [2, 2],
        [0, 2],
        [0, 4],
      ],
    },
    {
      points: [
        [99, 1],
        [1, 2],
        [2, 2],
        [0, 2],
        [0, Infinity],
      ],
    },
    { ramps: [[0, 0]] },
    {
      fuel: [
        [0.5, 0],
        [0.501, 0],
      ],
    },
    { fuel: [[0.44, 37]] },
    {
      points: [
        [0, 0],
        [500, 500],
        [500, 100],
        [0, 500],
        [-200, 180],
      ],
    },
  ])
    assert.ok(validateCourse({ ...good, ...change }))
  const locations = []
  assert.match(validateCourse({ ...good, ramps: [[0, 0]] }, { locations }), /grid/)
  assert.equal(locations.length, 1)
  near(locations[0].x, good.points[0][0])
  near(locations[0].z, good.points[0][1])
  const custom = { ...good, name: 'Drift cove', width: 31, chop: 1.2, ramps: [], fuel: [] }
  assert.equal(validateCourse(custom), '')
  assert.notEqual(courseKey(custom), courseKey(good))
  assert.equal(courseKey(custom), courseKey({ ...custom, name: 'Renamed' }))
  assert.notEqual(courseKey(venues[0]), courseKey(good))
})

test('saved workshop choices are sanitized and survive a JSON round trip', () => {
  const p = freshProfile()
  p.boat = 2
  p.venue = 2
  p.courses.push({ ...structuredClone(venues[1]), name: 'Pier six' })
  Object.assign(p.builds[2], { number: 99, paint: 9, pattern: 2, engine: 2, fins: 2, tank: 1 })
  Object.assign(p, {
    master: false,
    auto: true,
    units: 1,
    camera: 2,
    quality: 1,
    opponents: 11,
    laps: 5,
    music: 0,
    assist: 2,
  })
  assert.deepEqual(parseProfile(JSON.parse(JSON.stringify(p))), p)
  const broken = parseProfile({
    boat: 14,
    courses: [null, { name: 'bad' }],
    venue: 6,
    laps: 0,
    master: 1,
    opponents: 1.5,
    builds: [{ paint: 99, number: -2 }],
  })
  assert.deepEqual(broken, freshProfile())
  assert.deepEqual(parseProfile(null), freshProfile())
  assert.equal(clock(62.773), '1:02.77')
})

test('the grid locks thrust during the countdown, then starts timing and emits the green signal', () => {
  const r = setup(),
    b = r.player
  const d = b.d
  const events = advance(r, 3, { gas: 1, boost: true, steer: 1 })
  assert.deepEqual(
    events.map((e) => e.n),
    [3, 2, 1],
  )
  assert.equal(r.elapsed, 0)
  assert.equal(b.d, d)
  assert.equal(b.v, 0)
  assert.equal(b.fuel, b.props.capacity)
  r.step({ gas: 1, boost: true })
  assert.deepEqual(r.drain(), [{ type: 'count', n: 0 }, { type: 'boost' }])
  assert.ok(b.v > 0 && b.fuel < b.props.capacity)
})

test('preloading the pump on the grid gives a brief, fuel-free advantage and the brake unloads it', () => {
  const start = (input) => {
    const r = setup({ opponents: 0 })
    advance(r, 2.15, { gas: 1 })
    advance(r, 0.85, input)
    assert.equal(r.player.v, 0)
    advance(r, 1, { gas: 1 })
    assert.equal(r.player.fuel, r.player.props.capacity)
    return r
  }
  const warm = start({ gas: 1 })
  const cold = start({})
  const brake = start({ gas: 1, brake: 1 })
  assert.ok(warm.player.d - cold.player.d > 3)
  near(brake.player.v, cold.player.v)
  advance(warm, 0.5, { gas: 1 })
  assert.equal(warm.player.launch, 0)
})

test('onboarding responds to the current controls, charged pump and first boost', () => {
  const r = setup()
  assert.match(guidance(r, 'keys', true), /W /)
  assert.match(guidance(r, 'pad', true), /RT /)
  assert.match(guidance(r, 'touch', true), /yellow pedal/)
  assert.match(guidance(r, 'vr', true), /right trigger/)
  advance(r, 1, { gas: 1 })
  assert.equal(guidance(r, 'vr', true), 'Launch ready')
  advance(r, 3.2, { gas: 1 })
  assert.equal(guidance(r, 'vr', false), '')
  assert.match(guidance(r, 'vr', true), /either grip/)
  advance(r, 0.25, { boost: true })
  assert.doesNotMatch(guidance(r, 'vr', true), /either grip/)
})

test('the gap follows position and blind spots follow the hull, including lapped traffic', () => {
  const r = running({ opponents: 2 })
  const [a, o, b] = r.boats
  const field = {}
  r.time = 4
  Object.assign(b, { x: 0, z: 0, v: 55, yaw: Math.PI / 2, d: 100 })
  Object.assign(a, { d: 120, x: 20, z: 0 })
  Object.assign(o, { d: 114, x: -1, z: -6 })
  readField(r, true, field)
  assert.equal(field.gap, o.name + '  ·  14 m')
  assert.ok(field.left > 0.8 && !field.right)
  Object.assign(o, { d: 100 - r.course.length, z: 8 })
  Object.assign(a, { d: 90, x: -10, z: 0 })
  r.order = [b, a, o]
  b.position = 1
  readField(r, false, field)
  assert.match(field.gap, /Lead.*33 ft/)
  assert.ok(field.right > 0.8 && !field.left)
  o.finish = 70
  readField(r, true, field)
  assert.equal(field.right, 0)
})

test('an empty boost tank cannot stall the main engine, and pickups return next lap', () => {
  const c = new Course({ ...venues[0], fuel: [[0.5, 0]], ramps: [] })
  const r = setup({ opponents: 1, laps: 2, assist: 2 }, c),
    b = r.player
  const events = advance(r, 11, { gas: 1, boost: true })
  assert.equal(events.filter((e) => e.type === 'boost').length, 1)
  assert.equal(b.fuel, 0)
  assert.ok(b.v > 42 && !b.boost)
  const f = c.fuel[0]
  for (const lap of [0, 1]) {
    place(r, f.d + c.length * lap)
    r.items(b, b.d)
    near(b.fuel, 38 * (lap + 1))
    assert.equal(b.pickups, lap + 1)
    r.items(b, b.d)
    assert.equal(b.pickups, lap + 1)
  }
  assert.deepEqual(
    r.drain().map((e) => e.amount),
    [38, 38],
  )
})

test('holding brake engages reverse and reset preserves earned distance and fuel', () => {
  const r = setup({ opponents: 1, auto: true }),
    b = r.player
  advance(r, 4.4, { brake: 1 })
  assert.ok(b.v < -5 && b.d < -11 && b.braking)
  const { fuel, d } = b
  r.resetBoat()
  assert.equal(b.fuel, fuel)
  assert.equal(b.d, d)
  assert.equal(b.v, 0)
  assert.ok(!b.wrong && !b.braking && b.reset > 0)
  assert.equal(r.drain()[0].type, 'reset')
  advance(r, 2)
  assert.ok(b.v > 20 && !b.boost)
})

test('contact separates hulls and a side impact scrubs speed without changing laps', () => {
  const r = setup({ opponents: 1 }),
    b = r.player,
    a = r.boats[0]
  place(r, 36)
  Object.assign(a, { x: b.x + 2, z: b.z, v: 46, y: b.y, yaw: b.yaw, travel: b.yaw })
  r.collide(a, b)
  assert.ok(a.x - b.x > 2 && a.v < 46 && b.v > 0)
  assert.equal(r.drain().filter((e) => e.type === 'hit').length, 1)
  r.collide(a, b)
  assert.equal(r.drain().length, 0)
  const at = r.course.at(48)
  place(r, 48, at.width + 1)
  Object.assign(b, { impact: 0, v: 55, travel: at.heading + 0.72 })
  r.banks(b, at, STEP)
  assert.ok(b.s < at.width && b.v < 50 && b.sideVelocity < 0)
  assert.equal(b.lapTimes.length, 0)
  assert.equal(r.drain()[0].type, 'hit')
})

test('wind waves and passing wakes produce heave, roll and then settle', () => {
  const r = setup({ opponents: 1 }),
    [a, b] = r.boats
  assert.notEqual(surface(12, 0, 3), surface(12, 0, 5))
  near(surface(55, 18, 27, 1.6), 1.6 * surface(55, 18, 27))
  Object.assign(a, { x: 0, yaw: 0, v: 48 })
  for (let i = 0; i < 130; i++) {
    a.z = -i * 1.6
    leaveWake(a, i / 30)
  }
  assert.equal(a.trail.length, trailSize)
  const pt = a.trail[12]
  b.z = pt.z
  b.yaw = 0
  b.x = 0.697 * wakeWidth(a.build.id, 0.4, 19.2) + 0.72
  for (let i = 0; i < 8; i++) crossWakes(b, r.boats, 129 / 30, STEP)
  assert.ok(b.swell > 0.05 && b.heel < -0.005 && b.wash > 0.2)
  b.x = 300
  for (let i = 0; i < 72; i++) crossWakes(b, r.boats, 140 / 30, STEP)
  near(b.swell, 0, 0.001)
  near(b.heel, 0, 0.001)
})

test('a boosted start collects fuel, launches up a ramp and lands back in the chop', () => {
  for (const c of tracks) {
    const r = setup({ assist: 2 }, c)
    const events = advance(r, 10, { gas: 1, boost: true })
    const types = events.map((e) => e.type)
    for (const expected of ['fuel', 'jump', 'land'])
      assert.ok(types.includes(expected), c.def.name + ' ' + expected)
    assert.ok(events.find((e) => e.type === 'land').duration > 0.85)
    assert.ok(r.player.maximum > r.player.props.speed)
  }
})

test('all difficulty levels race for fuel and boost, with a faster front row at each step on both circuits', () => {
  for (const c of tracks) {
    let previous = Infinity
    for (const difficulty of [0, 1, 2]) {
      const r = setup({ difficulty, opponents: 7 }, c)
      const usedBoost = new Set()
      for (let tick = 0; tick < 80 / STEP && r.order[6].finish === null; tick++) {
        r.step()
        for (const b of r.boats) if (b.boost) usedBoost.add(b.id)
      }
      assert.equal(usedBoost.size, 7)
      assert.ok(r.order.slice(0, 7).every((b) => b.finish !== null && b.pickups > 0 && b.fuel >= 0))
      const leaders = (r.order[0].finish + r.order[1].finish) / 2
      assert.ok(leaders < previous * 0.975, c.def.name + ' level ' + difficulty + ' pace')
      previous = leaders
    }
  }
})

test('both bot fields finish the race on their own while a player is parked', () => {
  for (const c of tracks) {
    const r = setup({ opponents: 11 }, c)
    advance(r, 100)
    assert.equal(r.player.finish, null)
    assert.equal(r.player.position, 12)
    assert.ok(r.order.slice(0, 11).every((b) => b.finish !== null && b.retired))
    assert.ok(r.order[0].finish < r.order[10].finish)
  }
})

test('an assisted and a manually steered boat complete two timed laps and save one result each', () => {
  const p = freshProfile()
  for (const c of tracks) {
    const key = courseKey(c.def)
    let wins = 0
    for (const assist of [2, 0]) {
      const r = setup({ laps: 2, assist, opponents: 4, boat: assist ? 1 : 3 }, c)
      const b = r.player
      const events = []
      for (let i = 0; i < 120 * 172 && !r.done; i++) {
        const steer = assist ? 0 : clamp(r.guide(b, 0, Math.max(b.v * 0.72, 22)) / r.turnLimit(b), -1, 1)
        r.step({ gas: 1, steer, boost: !assist && Math.abs(c.at(b.d + 66).curve) < 0.004 })
        events.push(...r.drain())
      }
      assert.equal(r.done, true)
      assert.equal(b.lapTimes.length, 2)
      near(b.lapTimes[0] + b.lapTimes[1], r.elapsed)
      assert.equal(events.filter((e) => e.type === 'lap').length, 1)
      assert.equal(events.filter((e) => e.type === 'finish').length, 1)
      assert.equal(r.order[b.position - 1], b)
      if (b.position === 1) wins++
      assert.ok(r.boats.every((o) => Number.isFinite(o.x + o.y + o.z + o.yaw + o.pitch + o.roll + o.v)))
      const prev = p.records[key]?.best ?? Infinity
      const time = Math.min(...b.lapTimes)
      assert.equal(record(p, r), time < prev)
      assert.equal(p.records[key].best, Math.min(time, prev))
      const locked = r.elapsed
      advance(r, 0.2, { gas: 1 })
      const standings = r.order.map((o) => [o.position, o.atFlag, o.finish])
      for (let i = 0; i < 86; i++) r.runOut()
      assert.deepEqual(
        r.order.map((o) => [o.position, o.atFlag, o.finish]),
        standings,
      )
      assert.ok(b.d > b.atFlag)
      assert.equal(r.elapsed, locked)
    }
    assert.equal(p.records[key].runs, 2)
    assert.equal(p.records[key].wins, wins)
    assert.deepEqual(parseProfile(JSON.parse(JSON.stringify(p))).records, p.records)
  }
})

test('a cup retains its lineup, scores each track once and breaks ties by final place', () => {
  const cup = new Cup(tracks, 123)
  const a = setup({ opponents: 2 }, tracks[0]),
    b = setup({ opponents: 2 }, tracks[1])
  cup.finish(a)
  assert.equal(cup.round, 0)
  a.done = true
  cup.finish(a)
  cup.finish(a)
  assert.equal(cup.round, 1)
  assert.equal(cup.course, tracks[1])
  assert.equal(cup.standings[0].total, 25)
  b.done = true
  b.order = [b.boats[1], b.boats[0], b.player]
  b.order.forEach((boat, i) => (boat.position = i + 1))
  cup.finish(b)
  assert.equal(cup.done, true)
  assert.deepEqual(
    cup.standings.map((s) => s.id),
    [1, 0, 2],
  )
  assert.deepEqual(
    cup.standings.map((s) => s.total),
    [43, 43, 30],
  )
})

function running(options = {}, course = tracks[0]) {
  const race = setup({ opponents: 0, assist: 0, ...options }, course)
  advance(race, 3)
  place(race, 35)
  const b = race.player
  Object.assign(b, { v: 60, throttle: 1 })
  savePose(b)
  race.sample(1)
  return race
}

test('a short steering tap turns the keel promptly and the bow unwinds on release', () => {
  for (const boat of hulls.keys()) {
    const r = running({ boat }),
      b = r.player,
      yaw = b.yaw
    advance(r, 0.3, { gas: 1, steer: 1 })
    const end = b.yaw
    assert.ok(angle(end - yaw) > 0.17 && angle(b.travel - yaw) > 0.092)
    assert.ok(angle(end - b.travel) > 0.065)
    advance(r, 0.4, { gas: 1 })
    assert.ok(angle(b.yaw - end) < 0.069, 'excess rotation after releasing ' + hulls[boat].name)
    assert.ok(Math.abs(b.rate) < 0.001 && Math.abs(b.skid) < 0.013)
    advance(r, 0.14, { gas: 1, steer: 1 })
    advance(r, 0.1, { gas: 1, steer: -1 })
    assert.ok(b.rate < 0, 'responds to opposite lock')
  }
})

test('brake wins over boost, increases slip and lets go when the driver accelerates', () => {
  const straight = running(),
    slide = running({ auto: true })
  advance(straight, 0.32, { gas: 1, steer: 1 })
  advance(slide, 0.32, { gas: 1, steer: 1, boost: true, brake: 1 })
  const b = slide.player
  assert.ok(b.braking && !b.boost)
  assert.equal(b.fuel, b.props.capacity)
  assert.ok(b.skid > straight.player.skid * 1.3 && b.v < straight.player.v - 8)
  const speed = b.v
  advance(slide, 0.4, { gas: 1 })
  assert.ok(b.v > speed && Math.abs(b.skid) < 0.026)
  b.fuel = 0
  slide.auto = false
  advance(slide, 0.5, { boost: true })
  assert.ok(!b.boost && b.throttle > 0.99 && b.v > speed)
})

test('a wall scrape preserves forward momentum and never snaps the bow', () => {
  for (const dir of [-1, 1])
    for (const attack of [0.083, 0.9]) {
      const r = running(),
        b = r.player
      place(r, 40, dir * (r.course.width - 2.26))
      b.travel = b.yaw += dir * attack
      let largest = 0,
        hits = 0
      for (let i = 0; i < 68; i++) {
        const yaw = b.yaw
        r.step({ gas: 1 })
        largest = Math.max(largest, Math.abs(angle(b.yaw - yaw)))
        hits += r.drain().filter((e) => e.type === 'hit').length
      }
      assert.ok(largest < 0.046)
      assert.equal(hits, 1)
      assert.ok(Math.abs(b.s) < r.course.width - 3 && b.wall === 0)
      assert.ok(attack < 0.1 ? b.v > 58 : b.v < 51)
    }
})

test('hull contacts separate equally in either order and an airborne boat clears a rival', () => {
  function contact(reverse, airborne = false) {
    const r = running({ opponents: 1 }),
      [a, b] = r.boats
    Object.assign(a, {
      x: b.x - 2.6,
      z: b.z + 2,
      y: b.y + (airborne ? 3 : 0),
      yaw: b.yaw + 0.4,
      travel: b.yaw + 0.36,
      v: 62,
    })
    b.v = 46
    const before = [a.x, b.x, a.z, b.z, a.v, b.v]
    if (reverse) r.collide(b, a)
    else r.collide(a, b)
    const after = [a.x, b.x, a.z, b.z, a.v, b.v]
    if (airborne) assert.deepEqual(before, after)
    else assert.notDeepEqual(before, after)
    return after
  }
  const a = contact(false),
    b = contact(true)
  a.forEach((n, i) => near(n, b[i]))
  contact(false, true)
})

test('a bow cannot pass through another stern just because both are partway up a ramp', () => {
  for (const c of tracks)
    for (const f of c.ramps) {
      const r = setup({ opponents: 1 }, c)
      const [front, back] = r.boats
      for (const [b, u, v] of [
        [front, -10, 55],
        [back, -18.5, 78],
      ]) {
        Object.assign(b, {
          x: f.x + f.sin * u,
          z: f.z - f.cos * u,
          y: deckAt(u) + b.props.keel,
          v,
          yaw: f.heading,
          travel: f.heading,
          riding: f,
          ramp: 1 + u / rampLength,
        })
      }
      assert.ok(front.y - back.y > 1)
      r.collide(front, back)
      assert.ok(front.v > 55 && back.v < 78)
      assert.ok(Math.hypot(front.x - back.x, front.z - back.z) > 8.5)
    }
})

test('the smooth lane between live wakes gives a finite draft with time to pull out', () => {
  const r = running({ opponents: 1 }),
    [a, b] = r.boats
  Object.assign(a, { x: 0, yaw: 0, v: 48 })
  for (let i = 0; i < 125; i++) {
    a.z = -1.6 * i
    leaveWake(a, i / 30)
    Object.assign(b, { x: 0, z: a.z + 26, yaw: Math.PI })
    crossWakes(b, r.boats, i / 30, 1 / 30)
  }
  assert.equal(b.draft, 0)
  b.yaw = 0
  for (let i = 125; i < 158; i++) {
    a.z = -1.6 * i
    leaveWake(a, i / 30)
    b.z = a.z + 26
    crossWakes(b, r.boats, i / 30, 1 / 30)
  }
  assert.ok(b.draft > 0.8 && b.wash < 0.02)
  const alone = { ...b, draft: 0 }
  const hold = b.draft
  b.x = 160
  for (let i = 0; i < 60; i++) {
    crossWakes(b, r.boats, 158 / 30 + i * STEP, STEP)
    propel(b, 1, 0, STEP)
    propel(alone, 1, 0, STEP)
  }
  near(b.draft, hold)
  assert.ok(b.v > alone.v + 2)
  for (let i = 0; i < 220; i++) crossWakes(b, r.boats, 6 + i * STEP, STEP)
  assert.ok(b.draft < 0.01)
})

test('a boost jump charges once per press and compresses the springs on touchdown', () => {
  const r = running({}, new Course({ ...venues[0], ramps: [], fuel: [] }))
  const b = r.player
  const input = { gas: 1, jump: true }
  const events = advance(r, 0.32, input)
  assert.ok(b.air > 0.3 && b.y > 1 && !canJump(b))
  assert.equal(b.fuel, b.props.capacity - jumpCost)
  let compressed = false
  for (let i = 0; i < 188; i++) {
    r.step(input)
    events.push(...r.drain())
    if (!b.air && b.wake > 0.5 && b.heaveSpeed < 0) compressed = true
  }
  assert.equal(events.filter((e) => e.type === 'jump').length, 1)
  assert.equal(events.filter((e) => e.type === 'land').length, 1)
  assert.ok(compressed && canJump(b))
  r.step({})
  b.fuel = jumpCost - 0.1
  r.step(input)
  assert.equal(b.air, 0)
  assert.equal(r.drain().at(-1).type, 'jumpDenied')
  r.step({})
  b.fuel = jumpCost
  r.step(input)
  assert.equal(b.fuel, 0)
  assert.ok(b.air && b.jumps === 2)
})

test('a sideways re-entry scrubs speed and the water drag releases after the splash', () => {
  function land(skid) {
    const r = running({}, new Course({ ...venues[0], chop: 0, fuel: [], ramps: [] }))
    const b = r.player
    r.float(b, 0.2)
    Object.assign(b, { skid, air: 1.3, vy: -16 })
    r.float(b, STEP)
    const event = r.drain().find((e) => e.type === 'land')
    assert.equal(event.clean, skid === 0)
    assert.equal(b.air, 0)
    advance(r, 0.25, { gas: 1 })
    assert.equal(b.landingDrag, 0)
    return b.v
  }
  assert.ok(land(0) > land(0.45) + 4)
})

test('a well-timed boost jump clears real traffic during a rolling overtake', () => {
  // Stage the same moving overtake regardless of the AI's launch
  // strategy. From here both boats use their real controls and physics.
  const r = setup({ boat: 1, assist: 2, auto: true, opponents: 1 }, tracks[1])
  const b = r.player
  const rival = r.boats[0]
  r.ticks = 361 + 3 * 120
  r.time = 3
  place(r, 24)
  const target = r.course.at(42)
  Object.assign(rival, {
    x: target.x,
    z: target.z,
    d: 42,
    s: 0,
    yaw: target.heading,
    travel: target.heading,
    v: 42,
    throttle: 1,
  })
  Object.assign(b, { v: 72, throttle: 1 })
  r.float(b, 0.2)
  r.float(rival, 0.2)
  let launch,
    pass = false,
    landed = false
  while (r.time < 4.8) {
    const input = { gas: 1, boost: true, jump: r.time < 3.14 }
    // Poll once per frame on a 60 Hz display.
    r.step(input)
    r.step(input)
    for (const e of r.drain()) {
      if (e.manual && e.type === 'jump') launch = b.position
      if (e.type === 'land' && launch) landed = true
      if (e.type === 'hit' && launch && !landed) assert.fail('A rival hit the airborne hull')
    }
    if (
      b.air > 0 &&
      r.boats.some((o) => !o.player && Math.abs(o.d - b.d) < 6 && Math.abs(o.s - b.s) < 4 && b.y - o.y > 2.4)
    )
      pass = true
  }
  assert.ok(pass && landed)
  assert.ok(b.position < launch)
  assert.equal(b.jumps, 1)
})

test('ramps require entry at the toe and reduce lift near an unsupported rail', () => {
  const takeoff = (offset, start = 0) => {
    const r = running(),
      b = r.player,
      f = r.course.ramps[0]
    b.yaw = b.travel = f.heading
    for (let i = start; i <= 48; i++) {
      const d = i * 0.5 - rampLength
      b.x = f.x + Math.sin(f.heading) * d + offset * Math.cos(f.heading)
      b.z = f.z - Math.cos(f.heading) * d + offset * Math.sin(f.heading)
      b.d = f.d + d
      r.items(b, b.d - 0.5)
    }
    return b.vy
  }
  const jump = takeoff(0)
  assert.ok(jump > 9)
  assert.ok(takeoff(rampWidth / 2 - 0.36) < jump * 0.73)
  assert.equal(takeoff(rampWidth / 2 + 0.06), 0)
  assert.equal(takeoff(0, 35), 0)
})

// Set up in the exact frame used by the ramp mesh, including ramps
// that lie on a bend where the course tangent changes under the deck.
function approach(c, f, boat, u, side, v, yaw = 0, flight) {
  const r = setup({ boat, opponents: 0, assist: 0 }, c)
  r.ticks = 361
  const b = r.player
  b.x = f.x + f.sin * u + f.cos * side
  b.z = f.z - f.cos * u + f.sin * side
  const p = c.nearest(b.x, b.z, f.d + u)
  Object.assign(b, { s: p.lateral, d: p.d, yaw: f.heading + yaw, travel: f.heading + yaw, v, throttle: 1 })
  r.float(b, 0.2)
  Object.assign(b, flight)
  savePose(b)
  return r
}

function passRamp(r, f, steps) {
  const b = r.player
  let touched = false
  for (let i = 0; i < steps; i++) {
    r.step({ gas: 1 })
    const u = (b.x - f.x) * f.sin - (b.z - f.z) * f.cos
    const side = (b.x - f.x) * f.cos + (b.z - f.z) * f.sin
    const above = b.y - b.props.keel - deckAt(u)
    if (u < 0 && u > -rampLength && Math.abs(side) < rampWidth / 2) {
      assert.ok(above >= -0.001, 'Keel crossed deck by ' + -above)
    }
    assert.ok(Math.abs(b.y - b.previous.y) < 0.32, 'Vertical snap')
    assert.ok(Math.hypot(b.x - b.previous.x, b.z - b.previous.z) < 1.25, 'Sideways snap')
    if (b.riding) touched = true
  }
  return touched
}

test('every deck catches a descending hull, launches once at the lip and lets high jumps clear it', () => {
  for (const c of tracks)
    for (const f of c.ramps)
      for (const boat of hulls.keys()) {
        const r = approach(c, f, boat, -22, 0, 68, 0, { air: 0.6, y: 3, vy: -5 })
        assert.ok(passRamp(r, f, 65))
        assert.equal(r.player.jumps, 1)
        assert.equal(r.events.filter((e) => e.type === 'deck').length, 1)
        assert.equal(r.events.filter((e) => e.type === 'jump').length, 1)
        const clear = approach(c, f, boat, -22, 0, 84, 0, { air: 0.4, y: 8, vy: 1 })
        assert.ok(!passRamp(clear, f, 55))
        assert.equal(clear.player.jumps, 0)
        assert.equal(clear.events.length, 0)
        const run = approach(c, f, boat, -36, 6, 83, -0.26)
        assert.ok(passRamp(run, f, 92))
        assert.equal(run.player.jumps, 1)
      }
})

test('the support blocks side and reverse entries, and a recovery never spawns inside a ramp', () => {
  for (const c of tracks)
    for (const f of c.ramps) {
      for (const [along, side, yaw] of [
        [-9, 14, -1.55],
        [-13, -13, 1.32],
        [10, 0, Math.PI],
      ]) {
        const r = approach(c, f, 1, along, side, 73, yaw)
        assert.ok(!passRamp(r, f, 79))
        assert.equal(r.player.jumps, 0)
        assert.ok(r.events.some((e) => e.type === 'hit'))
      }
      const r = approach(c, f, 3, -36, 0, 74)
      assert.ok(passRamp(r, f, 34))
      r.resetBoat()
      assert.ok(clearOfRamps(c.ramps, r.player))
      assert.equal(r.player.riding, null)
      assert.equal(r.player.ramp, 0)
    }
})

test('rendering at different refresh rates interpolates a constant-speed run without changing physics', () => {
  for (const hz of [30, 50, 59.94, 60, 72, 75, 90, 120, 144, 165, 240]) {
    const r = running(),
      b = r.player
    b.v = b.props.speed
    savePose(b)
    const tick = r.ticks,
      dt = 1 / hz
    let x = b.x,
      z = b.z
    for (let i = 1; i <= hz * 1.48; i++) {
      const ticks = (i * dt) / STEP
      while (r.ticks - tick < Math.floor(ticks)) r.step({ gas: 1 })
      const before = b.x + b.z + b.yaw + b.v
      r.sample(ticks % 1)
      assert.equal(b.x + b.z + b.yaw + b.v, before)
      if (i * dt >= dt + STEP) near(Math.hypot(r.view.x - x, r.view.z - z), b.v * dt, 1e-8)
      x = r.view.x
      z = r.view.z
    }
  }
})
test('interpolation follows the short angular arc and reset clears the previous pose', () => {
  const r = running(),
    b = r.player
  b.yaw = b.travel = Math.PI - 0.02
  savePose(b)
  b.yaw = b.travel = -Math.PI + 0.02
  r.sample(0.5)
  near(Math.abs(r.view.yaw), Math.PI)
  near(Math.abs(r.view.travel), Math.PI)
  b.x += 30
  r.resetBoat()
  r.sample(0)
  near(r.view.x, b.x)
  near(r.view.z, b.z)
  near(r.view.yaw, b.yaw)
})
test('waterfall displacement and analytical marker slopes match the buoyancy probes', () => {
  const c = tracks[0],
    ripples = c.cascades
  assert.equal(tracks[1].cascades, null)
  assert.equal(ripples.length, 2)
  const probe = {
    set(x, y, z) {
      Object.assign(this, { x, y, z })
    },
  }
  for (const dist of [0, 15, 41, 198]) {
    const x = ripples[0].x + dist,
      z = ripples[0].z - 3
    const h = (x, z) => surface(x, z, 3.55, 1.16, ripples)
    const delta = 0.001
    swell(x, z, 3.55, 1.16, probe, ripples)
    near(probe.y, h(x, z))
    near(probe.x, (h(x - delta, z) - h(x + delta, z)) / (2 * delta))
    near(probe.z, (h(x, z - delta) - h(x, z + delta)) / (2 * delta))
    if (dist === 198) near(probe.y, surface(x, z, 3.55, 1.16))
    else assert.notEqual(probe.y, surface(x, z, 3.55, 1.16))
  }
})

test('scenery follows the camera and preserves the union of headset eyes and water reflection', () => {
  const geometry = new BufferGeometry()
  const positions = [],
    indices = []
  // Two stretches of quay in opposite directions. Repeating the triangles
  // makes the mesh large enough to use the same batching path as the port.
  for (const z of [100, -100]) {
    const base = positions.length / 3
    positions.push(-1, 0, z, 1, 0, z, 0, 2, z)
    for (let i = 0; i < 2048; i++) indices.push(base, base + 1, base + 2)
  }
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  const original = geometry.index.array.slice()
  const cull = sceneryCulling({ children: [{ geometry }] })
  const camera = new PerspectiveCamera(62, 16 / 9, 0.15, 1550)
  camera.position.y = 4
  cull(camera)
  const count = geometry.drawRange.count
  assert.equal(count, original.length / 2)
  assert.deepEqual(geometry.index.array.subarray(0, count), original.subarray(count))
  const version = geometry.index.version
  cull(camera)
  assert.equal(geometry.index.version, version)
  camera.rotateY(Math.PI)
  cull(camera)
  assert.deepEqual(geometry.index.array.subarray(0, count), original.subarray(0, count))
  const rig = { matrixWorld: new Matrix4().makeRotationY(Math.PI) }
  const eye = (yaw) => ({
    projectionMatrix: camera.projectionMatrix.elements,
    transform: { inverse: { matrix: new Matrix4().makeRotationY(yaw).elements } },
  })
  const forward = eye(0)
  const otherWay = eye(Math.PI)
  cull(camera, [forward, forward], rig)
  assert.equal(geometry.drawRange.count, count)
  assert.deepEqual(geometry.index.array.subarray(0, count), original.subarray(0, count))
  cull(camera, [forward, otherWay], rig)
  assert.equal(geometry.drawRange.count, original.length)
  cull(camera, [otherWay, otherWay], rig)
  assert.equal(geometry.drawRange.count, original.length, 'The reflection camera can also keep a region visible')
  rig.matrixWorld.identity()
  camera.rotateY(Math.PI)
  cull(camera, [forward, forward], rig)
  assert.deepEqual(geometry.index.array.subarray(0, count), original.subarray(count))
  cull(null)
  assert.equal(geometry.drawRange.count, original.length)
  assert.deepEqual(geometry.index.array, original)
  geometry.dispose()
})
