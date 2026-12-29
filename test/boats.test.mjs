import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clamp, clock, freshProfile, hulls, performanceOf, stock, venues } from '../games/boats/catalog.js'
import { Cup } from '../games/boats/cup.js'
import { Course, validateCourse } from '../games/boats/course.js'
import { courseKey, parseProfile, record } from '../games/boats/profile.js'
import { Race, STEP, distanceAlong } from '../games/boats/race.js'
import { crossWakes, leaveWake, trailSize, wakeWidth } from '../games/boats/wash.js'
import { surface } from '../games/boats/waves.js'

const tracks = venues.map((v) => new Course(v))
const setup = (options = {}, course = tracks[0]) => new Race(course, { ...freshProfile(), laps: 1, ...options }, 791)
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
    for (const expected of ['fuel', 'jump', 'land']) assert.ok(types.includes(expected), c.def.name + ' ' + expected)
    assert.ok(events.find((e) => e.type === 'land').duration > 0.85)
    assert.ok(r.player.maximum > r.player.props.speed)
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
    assert.equal(p.records[key].wins, 2)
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
