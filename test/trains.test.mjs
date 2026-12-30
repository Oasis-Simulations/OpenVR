import assert from 'node:assert/strict'
import test from 'node:test'
import { Autopilot } from '../games/trains/autopilot.js'
import { CARS, DEFAULTS, HOURS, TRAINS, WEATHERS, buildFor, liveryFor, makeConsist } from '../games/trains/catalog.js'
import { ROUTES, Route } from '../games/trains/routes.js'
import { CLEAR, STOP, Service } from '../games/trains/service.js'

const routes = new Map(ROUTES.map((def) => [def.id, new Route(def)]))
const setup = (train) => ({ car: buildFor(DEFAULTS, train).car, count: train.consist[1] })
const begin = (train, route, options = {}) => new Service({ route: routes.get(route), train, consist: makeConsist(train, setup(train)), clock: 12, ...options })
/** Plays a run on autopilot and returns the service with its event log. */
function ride(train, route, options = {}, limit = 7200) {
  const v = begin(train, route, options), pilot = new Autopilot(v), log = []
  let top = 0
  for (let t = 0; t < limit && !v.done; t += 0.05) {
    pilot.update(0.05)
    v.update(0.05)
    top = Math.max(top, v.kmh)
    while (v.events.length) log.push(v.events.shift())
  }
  return { v, log, top }
}

test('fleet data is complete and unique', () => {
  assert.equal(new Set(TRAINS.map((t) => t.id)).size, TRAINS.length)
  assert.ok(TRAINS.length >= 12)
  for (const t of TRAINS) {
    assert.ok(t.liveries.length >= 3, t.id)
    for (const id of [...t.cars, t.consist[0]]) assert.ok(CARS[id], t.id + ' ' + id)
    const cars = makeConsist(t, setup(t))
    for (let i = 1; i < cars.length; i++) assert.ok(cars[i].offset - cars[i - 1].offset >= (cars[i].length + cars[i - 1].length) / 2, t.id + ' cars overlap')
  }
})
test('paint choices override the livery and survive a reset', () => {
  const t = TRAINS[0], build = { ...buildFor(DEFAULTS, t), body: '#123456', number: 42, name: 'TEST' }, paint = liveryFor(t, build)
  assert.equal(paint.body, '#123456')
  assert.equal(paint.number, 42)
  assert.equal(paint.title, 'TEST')
  assert.equal(liveryFor(t, buildFor(DEFAULTS, t)).body, t.liveries[0].body)
})
test('lines are smooth, inside their gradient and long enough for every platform', () => {
  for (const route of routes.values()) {
    const a = {}, b = {}
    for (let s = 0; s < route.length - 10; s += 10) {
      route.pose(s, 0, a)
      route.pose(s + 10, 0, b)
      const step = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)
      assert.ok(Math.abs(step - 10) < 0.25, `${route.def.id} jumps ${step} at ${s}`)
      assert.ok(Math.abs(b.h - a.h) < 0.04, `${route.def.id} kinks at ${s}`)
    }
    for (const p of route.def.stations) assert.equal(route.kindAt(p.at), 0, route.def.id + ' ' + p.name)
    for (const c of route.def.crossings) assert.equal(route.kindAt(c), 0, `${route.def.id} crossing ${c}`)
  }
})
test('doors must close before the train will move', () => {
  const v = begin(TRAINS[0], 'coast')
  assert.equal(v.phase, 'board')
  assert.equal(v.setDoors(-v.platformSide), false)
  assert.equal(v.setDoors(v.platformSide), true)
  for (let i = 0; i < 80; i++) v.update(0.05)
  Object.assign(v.controls, { reverser: 1, throttle: 1, brake: 0, loco: 0 })
  for (let i = 0; i < 200; i++) v.update(0.05)
  assert.equal(v.speed, 0)
  assert.equal(v.doors, 1)
})
test('departure signal is red while boarding and clears afterward', () => {
  const v = begin(TRAINS[0], 'coast'), exit = v.signals.find((q) => q.exit && q.stop === v.stop)
  assert.equal(exit.aspect, STOP)
  v.setDoors(v.platformSide)
  for (let i = 0; i < 600; i++) v.update(0.05)
  v.setDoors(0)
  for (let i = 0; i < 100; i++) v.update(0.05)
  assert.equal(v.phase, 'ready')
  assert.equal(exit.aspect, CLEAR)
})
test('passing a red signal ends a timetabled run', () => {
  const v = begin(TRAINS[0], 'coast')
  Object.assign(v.controls, { reverser: 1, throttle: 1, brake: 0, loco: 0 })
  for (let i = 0; i < 1200 && !v.done; i++) v.update(0.05)
  assert.equal(v.done?.reason, 'spad')
})
test('overspeed protection brakes the train', () => {
  const v = begin(TRAINS.find((t) => t.id === 'taurus'), 'highland', { mode: 'free' })
  Object.assign(v.controls, { reverser: 1, throttle: 1, brake: 0, loco: 0 })
  let caught = false
  for (let i = 0; i < 6000 && !caught; i++) v.activity(), v.update(0.05), (caught = v.dynamics.penalty === 'overspeed')
  assert.ok(caught)
  for (let i = 0; i < 1200 && v.dynamics.penalty; i++) v.activity(), v.update(0.05)
  assert.ok(v.kmh < v.limit)
})
test('wet and snowy rails make a heavy start slip more', () => {
  const slip = (weather) => {
    const v = begin(TRAINS.find((t) => t.id === 'northumbrian'), 'highland', { weather, mode: 'free' })
    Object.assign(v.controls, { reverser: 1, cutoff: 0.75, regulator: 1, brake: 0, loco: 0 })
    let worst = 0
    for (let i = 0; i < 400; i++) v.update(0.05), (worst = Math.max(worst, v.dynamics.slip))
    return worst
  }
  assert.ok(slip('snow') > slip('clear'))
})
test('every choice of hour and weather can start', () => {
  for (const h of HOURS) for (const w of WEATHERS) assert.ok(begin(TRAINS[0], 'coast', { clock: h.clock, weather: w.id }).task().title)
})
for (const train of TRAINS)
  test(train.name + ' completes a timetable and stops at the markers', () => {
    const route = { 'United Kingdom': 'highland', Japan: 'express', Germany: 'express', Austria: 'alpine' }[train.region] ?? (train.freight ? 'desert' : 'coast')
    const { v, top } = ride(train, route)
    assert.equal(v.done?.reason, 'arrived', JSON.stringify({ s: v.s, phase: v.phase, kmh: v.kmh }))
    assert.equal(v.score.signals, 0)
    for (const stop of v.score.stops) assert.ok(stop.pass || Math.abs(stop.error) < 5, `${stop.name} ${stop.error}`)
    assert.ok(v.done.total >= 50, JSON.stringify(v.done))
    assert.ok(top > 50 && top < train.vmax * 1.06, String(top))
  })
for (const def of ROUTES)
  test(def.name + ' can be driven end to end in the rain', () => {
    const { v } = ride(TRAINS.find((t) => t.id === 'taurus'), def.id, { weather: 'rain' })
    assert.equal(v.done?.reason, 'arrived')
  })
