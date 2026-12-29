import assert from 'node:assert/strict'
import test from 'node:test'
import { readPads, stick } from '../games/red-light-green-light/input.js'
import { COURSE, LIMIT, PEOPLE, Race, SPEED, WARNING, WIDTH } from '../games/red-light-green-light/race.js'

test('analog dead zone filters drift, preserves partial speed and clamps diagonals', () => {
  assert.deepEqual(stick(0.08, -0.09), [0, 0])
  assert.deepEqual(stick(NaN, 1), [0, 0])
  assert.ok(stick(0.5, 0)[0] > 0.3 && stick(0.5, 0)[0] < 0.55)
  assert.ok(Math.abs(Math.hypot(...stick(1, 1)) - 1) < 1e-6)
})

test('two handed WebXR sticks and regular gamepads keep movement and look separate', () => {
  const regular = { axes: [0.03, 0.05, -1, 0], buttons: [{ pressed: true }] }
  const pad = readPads([null, regular])
  assert.equal(pad.connected, true)
  assert.deepEqual(pad.move, [0, 0])
  assert.deepEqual(pad.look, [-1, 0])
  assert.equal(pad.confirm, true)
  const sources = [
    { handedness: 'left', gamepad: { axes: [0.9, 0.6, 0, -1] } },
    { handedness: 'right', gamepad: { axes: [1, 0], buttons: { 5: { pressed: true } } } },
  ]
  const vr = readPads([], sources)
  assert.deepEqual(vr.move, [0, -1])
  assert.deepEqual(vr.look, [1, 0])
  assert.equal(vr.pause, true)
  assert.equal(vr.confirm, false)
  assert.equal(vr.motors.length, 2)
})

test('the race waits for movement and starts inside a large, uniquely numbered crowd', () => {
  const race = new Race(9)
  race.tick(3, 0, 0, 1.2)
  assert.equal(race.phase, 'ready')
  assert.equal(race.clock, LIMIT)
  assert.equal(new Set(race.people.map((p) => p.bib)).size, PEOPLE - 1)
  for (const side of [-1, 1]) {
    assert.ok(race.people.some((p) => p.s * side > 0))
    assert.ok(race.people.some((p) => p.x * side > 0))
  }
  race.tick(1, 0, 1)
  assert.equal(race.phase, 'green')
  assert.ok(Math.abs(race.player.s - SPEED) < 1e-5)
  assert.ok(race.people.every((p) => p.speed > 0))
})

test('held movement triggers one fatal shot exactly as the warning ends', () => {
  const race = new Race(19)
  race.begin()
  race.tick(race.duration, 0, 1)
  assert.equal(race.phase, 'warning')
  race.tick(WARNING, 0, 1)
  assert.equal(race.phase, 'shot')
  assert.equal(race.alive, PEOPLE - 1)
  const end = { ...race.player }
  race.tick(1, 0, 1)
  assert.deepEqual(race.player, end)
  assert.deepEqual(
    race.events.map((e) => e.type),
    ['green', 'warning', 'red', 'shot'],
  )
})

test('stopping is instant, looking is safe and any new translation during red is fatal', () => {
  for (const [x, z] of [
    [-1, 0],
    [0, -1],
    [1, 1],
    [0, 0.01],
  ]) {
    const race = new Race(2)
    race.begin()
    race.tick(race.duration, 0, 1)
    const position = race.player.s
    race.tick(WARNING + 0.4, 0, 0, 1.4)
    assert.equal(race.phase, 'red')
    assert.equal(race.player.s, position)
    assert.ok(race.events.some((e) => e.type === 'hit'))
    const fallen = race.people.filter((p) => p.fallen !== null).length
    assert.equal(race.alive, PEOPLE - fallen)
    race.tick(1 / 120, x, z)
    assert.equal(race.phase, 'shot')
    assert.equal(race.player.s, position)
  }
})

test('a full round can be won at different refresh rates, without moving on warnings', () => {
  for (const fps of [24, 60, 90]) {
    const race = new Race(fps)
    race.begin()
    for (let i = 0; !race.over && i <= fps * LIMIT; i++) {
      race.tick(1 / fps, 0, race.phase === 'green' ? 1 : 0)
    }
    assert.equal(race.phase, 'won')
    assert.equal(race.player.s, COURSE)
    assert.ok(race.clock > 0)
    assert.ok(race.cycle >= 4)
    assert.equal(race.remaining, 0)
    assert.equal(race.alive, PEOPLE - race.people.filter((p) => p.fallen !== null).length)
  }
})

test('diagonal speed is bounded, movement follows the view and the fence is solid', () => {
  const race = new Race(5)
  race.tick(0.4, 1, 1)
  assert.ok(Math.abs(Math.hypot(race.player.x, race.player.s) - 0.4 * SPEED) < 1e-6)
  const s = race.player.s
  race.tick(3.2, 0, 1, -Math.PI / 2)
  assert.ok(Math.abs(s - race.player.s) < 1e-6)
  assert.ok(race.player.x < WIDTH && race.player.x > WIDTH - 1)
})

test('pausing freezes a live round, and running the clock down ends it', () => {
  const race = new Race(13)
  race.begin()
  race.paused = true
  const before = JSON.stringify(race)
  race.tick(8, 0, 1)
  assert.equal(JSON.stringify(race), before)
  race.paused = false
  race.tick(LIMIT)
  assert.equal(race.phase, 'timeout')
  assert.ok(race.clock < 1e-8)
})

test('runners who break on red are hit before crossing, and finishers have space to stop', () => {
  const race = new Race(173)
  race.begin()
  race.tick(race.duration + WARNING)
  const near = race.people[0]
  near.s = COURSE - 0.01
  near.speed = SPEED
  near.mistake = 0
  race.tick(1 / 30)
  assert.ok(near.fallen !== null)
  assert.equal(near.safe, false)
  assert.equal(race.finished, 0)
  race.tick(LIMIT)
  const winners = race.people.filter((p) => p.safe)
  assert.ok(winners.length > 20)
  assert.equal(winners.length, race.finished)
  assert.equal(new Set(winners.map((p) => p.destination)).size, winners.length)
  assert.ok(winners.every((p) => p.s >= COURSE && p.s < COURSE + 8))
})

test('a stopped runner is never pushed by the crowd, even against the fence', () => {
  const race = new Race(8)
  race.tick(3.2, 1, 0)
  const { x, s } = race.player
  race.tick(2)
  assert.deepEqual([race.player.x, race.player.s], [x, s])
  assert.equal(race.phase, 'red')
})
