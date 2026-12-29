import assert from 'node:assert/strict'
import test from 'node:test'
import { Battle, floorHeight, RIM, STEP, STRIKE_COST, STRIKE_TIME } from '../games/tops/battle.js'
import { Game, INTRO, COUNTDOWN, SETTLE } from '../games/tops/game.js'
import { Garage } from '../games/tops/garage.js'
import { Ripcord, TrackedStroke, cpuRip, dropTime, fallDistance, rpmFor } from '../games/tops/launcher.js'
import { attributes, catalog, maxRank, nameOf, pieces, presets, upgradePrices } from '../games/tops/parts.js'

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, 'Expected ' + a + ' to be close to ' + b)
const full = { power: 1, aim: 0 }
const starter = presets[0]
const standard = attributes(starter)
function pull(ms, reach = 1, count = 24) {
  const cord = new Ripcord(0)
  for (let i = 1; i <= count; i++) cord.sample((ms * i) / count, (reach * i) / count)
  return cord
}
function launch(g, ms = 180) {
  g.start()
  g.tick(COUNTDOWN + 0.01)
  assert.equal(g.phase, 'armed')
  assert.ok(g.grab(0))
  for (let i = 1; i <= 12; i++) g.draw((ms * i) / 12, i / 12, 0)
  g.release()
}
function untilResult(g) {
  for (let i = 0; i < 3000 && g.phase !== 'result'; i++) g.tick(1 / 30)
  assert.equal(g.phase, 'result')
}

test('pull speed and travel each affect spin, and a faster tug ejects the top sooner', () => {
  const quick = pull(130),
    medium = pull(380),
    slow = pull(990)
  assert.ok(slow.power < medium.power && medium.power < quick.power)
  assert.ok(quick.power > pull(130, 0.55).power)
  assert.ok(rpmFor(standard, quick.power) > rpmFor(standard, slow.power) + 2000)
  assert.ok(dropTime(quick.power, 2.4) < dropTime(slow.power, 2.4))
  for (const reach of [0.19, 0.5, 1, 1.3]) {
    for (const ms of [120, 305, 940]) {
      const values = [1, 5, 12, 24, 60].map((n) => pull(ms, reach, n).power)
      values.forEach((v) => near(v, values[0]))
      for (const h of [0.4, 2.2, 5]) near(fallDistance(values[0], dropTime(values[0], h)), h)
    }
  }
})
test('the ratchet ignores thumb jitter, repeat travel and bad samples', () => {
  assert.equal(pull(30, 0.09).release(), null)
  const cord = new Ripcord(0)
  cord.sample(51, 0.42, 0.26)
  const first = cord.release()
  for (let i = 52; i < 1000; i += 32) cord.sample(i, i % 3 ? 0.22 : 0.42)
  cord.sample(420, 1.1)
  cord.sample(1200, NaN)
  cord.sample(NaN, 1)
  assert.deepEqual(cord.release(), first)
  cord.sample(1300, 1.3, -3)
  assert.ok(cord.power <= 1)
  assert.equal(cord.aim, -1)
})
test('aim can change across a taut cord and a flick after a pause registers at full speed', () => {
  const cord = new Ripcord(0)
  cord.restUntil(800)
  cord.sample(800, 1, 0.75)
  assert.equal(cord.power, 1)
  cord.sample(850, 1, -0.4)
  cord.sample(865, 1)
  cord.sample(888, 0.2, 0.15)
  assert.deepEqual(cord.release(), { power: 1, aim: -0.4 })
  const left = new Battle(presets, [cord.release()])
  const right = new Battle(presets, [{ ...full, aim: 0.75 }])
  left.advance(0.33)
  right.advance(0.33)
  assert.ok(right.tops[0].x - left.tops[0].x > 0.45)
})
test('tracked strokes support both hands, sideways pulls and pulling back relative to a moving grip', () => {
  const zero = { x: 0, y: 0, z: 0 },
    hand = { x: 1, y: 3, z: 2 },
    delta = { x: 1, y: -0.26, z: 0.65 }
  const moving = { x: 2, y: 2.74, z: 2.65 }
  const right = new TrackedStroke(hand, zero)
  near(right.motion(moving, delta).distance, 0)
  near(right.motion({ ...moving, x: 3.885 }, delta).distance, 1)
  const left = new TrackedStroke(hand, zero, -1)
  near(left.motion({ ...hand, x: -0.885 }, zero).distance, 1)
  const back = new TrackedStroke(hand, zero)
  assert.ok(back.motion({ ...hand, z: 4.3 }, zero).distance >= 1)
  assert.equal(back.motion({ ...hand, z: 12 }, zero), null)
  assert.equal(back.motion({ ...hand, z: NaN }, zero), null)
})

test('all combinations have usable stats and levels add to actual physics', () => {
  assert.equal(presets.length, 12)
  assert.equal(new Set(presets.map(nameOf)).size, presets.length)
  for (let core = 0; core < catalog.core.length; core++)
    for (let wheel = 0; wheel < catalog.wheel.length; wheel++)
      for (let track = 0; track < catalog.track.length; track++)
        for (let tip = 0; tip < catalog.tip.length; tip++) {
          const kit = { ...starter, core, wheel, track, tip }
          const stats = attributes(kit)
          assert.ok(stats.mass > 0 && stats.grip > 0 && stats.maxRPM > 0 && stats.radius > 0)
          assert.equal(stats.steal > 0, catalog.wheel[wheel].name === 'Siphon')
          for (const key of pieces) {
            const upgraded = attributes({ ...kit, levels: { [key]: maxRank } })
            assert.ok(
              upgraded.attack >= stats.attack &&
                upgraded.defense >= stats.defense &&
                upgraded.stamina >= stats.stamina,
            )
            assert.ok(upgraded.maxRPM >= stats.maxRPM)
          }
        }
  assert.ok(attributes({ ...starter, tip: 2 }).stamina > standard.stamina)
  assert.ok(attributes({ ...starter, tip: 1 }).mass > standard.mass)
})
test('warehouse changes stay provisional until equipped and rank up only the purchased component', () => {
  const g = new Game()
  const original = structuredClone(g.snapshot())
  for (const action of [
    'warehouse:0',
    'part:wheel',
    'select:7',
    'upgrade',
    'part:tip',
    'select:2',
    'upgrade',
    'part:paint',
    'paint:color:4',
    'paint:metal:2',
  ])
    g.action(action)
  assert.equal(g.garage.price, 0)
  assert.deepEqual(g.snapshot(), original)
  assert.equal(g.garage.build(0).levels.tip, 2)
  g.action('back')
  assert.deepEqual(g.snapshot(), original)
  for (const action of [
    'warehouse:0',
    'part:wheel',
    'select:7',
    'upgrade',
    'upgrade',
    'upgrade',
    'part:paint',
    'paint:color:5',
    'equip',
  ])
    g.action(action)
  const saved = new Game(JSON.parse(JSON.stringify(g.snapshot())))
  assert.equal(saved.garage.credits, 120)
  assert.equal(saved.garage.build(0).levels.wheel, 3)
  assert.equal(saved.garage.build(0).color, 5)
  assert.ok(attributes(saved.garage.build(0)).steal > attributes(presets[10]).steal)
  saved.garage.cycle(0, -2)
  assert.equal(saved.garage.build(0).levels.wheel, 3)
  assert.equal(saved.garage.build(0).color, presets[10].color)
  saved.garage.cycle(1, 9)
  assert.equal(saved.garage.build(1).levels.wheel, 1)
  saved.garage.cycle(0, 2)
  saved.action('warehouse:0')
  saved.action('upgrade')
  saved.action('stock')
  saved.action('equip')
  assert.equal(saved.garage.credits, 120)
  assert.equal(nameOf(saved.garage.build(0)), nameOf(starter))
})
test('every core, casing, track and tip upgrades to its limit exactly once per level', () => {
  for (const part of pieces)
    for (const [index] of catalog[part].entries()) {
      const garage = new Garage({ credits: 2500 })
      garage.edit(0, part)
      garage.set(part, index)
      for (const price of upgradePrices) {
        assert.equal(garage.price, price)
        assert.ok(garage.upgrade())
      }
      assert.equal(garage.price, 0)
      assert.ok(!garage.upgrade())
      garage.equip()
      assert.equal(garage.credits, 2500 - upgradePrices.reduce((a, b) => a + b))
      assert.equal(garage.build(0).levels[part], maxRank)
    }
})
test('a damaged save never indexes outside the parts catalog or invents credits', () => {
  const g = new Game({
    target: 0,
    mode: 'bad',
    level: 30,
    garage: {
      players: [{ slot: 800, kits: [{ tip: -1, color: 30 }], ranks: { core: [9] } }],
      credits: -3,
      records: { bestRPM: 1e10 },
    },
  })
  assert.deepEqual([g.mode, g.level, g.target], ['cpu', 1, 2])
  assert.deepEqual(g.snapshot(), new Game().snapshot())
})
test('the countdown locks the release until RIP and pauses without a phantom tug', () => {
  const g = new Game()
  g.start()
  assert.equal(g.grab(1), false)
  g.tick(INTRO + 0.0001)
  for (const count of [3, 2, 1]) {
    assert.equal(g.count, count)
    assert.ok(!g.grab(1))
    g.tick(1)
  }
  assert.deepEqual(
    g.events.filter((e) => e.type === 'count').map((e) => e.count),
    [3, 2, 1, 0],
  )
  assert.ok(g.grab(5))
  g.draw(24, 0.5)
  g.action('back')
  assert.equal(g.pull, null)
  assert.equal(g.menu, 'pause')
  g.tick(10)
  g.release()
  assert.equal(g.battle, null)
  g.action('help')
  g.action('back')
  assert.equal(g.menu, 'pause')
  g.action('back')
  assert.ok(g.grab(45))
  g.draw(52, 0.04)
  g.release()
  assert.equal(g.phase, 'armed')
  assert.equal(g.pull, null)
})
test('both launchers detach at once, land separately, and use the position of the mount', () => {
  const g = new Game({ level: 0 }, () => 0)
  g.start()
  g.tick(4)
  g.grab(0)
  g.draw(150, 1, 0.16)
  g.release([
    { x: -1.24, y: 3.2, z: 2.95 },
    { x: 1.24, y: 3.2, z: -2.95 },
  ])
  assert.equal(g.phase, 'drop')
  const [a, b] = g.battle.tops
  assert.ok(a.drop.duration < b.drop.duration)
  near(a.x, -1.24)
  near(b.z, -2.95)
  near(a.drop.bottom + a.drop.height, 3.2)
  g.tick((a.drop.duration + b.drop.duration) / 2)
  assert.equal(a.drop.landed, true)
  assert.equal(b.drop.landed, false)
  assert.ok(a.drop.lead > 0 && a.z < 2.95)
  near(b.z, -2.95)
  assert.equal(g.phase, 'drop')
  g.tick(0.5)
  assert.equal(g.phase, 'battle')
  assert.equal(g.events.filter((e) => e.type === 'land').length, 2)
  g.pause()
  g.tick(50)
  assert.equal(g.battle.time, 0)
  g.action('retry')
  assert.equal(g.phase, 'countdown')
  assert.equal(g.garage.records.rounds, 0)
})
test('a fast release earns the same head start at any display rate', () => {
  const launches = [full, { power: 0.12, aim: 0.12 }]
  const states = [30, 60, 72, 90, 120].map((hz) => {
    const battle = new Battle(presets, launches)
    battle.beginDrop(launches)
    for (let i = 0; i < hz; i++) if (battle.drop(i / hz)) break
    const [a, b] = battle.tops
    assert.ok(a.drop.lead > b.drop.lead && a.rpm < a.startRPM)
    assert.equal(b.rpm, b.startRPM)
    assert.equal(battle.events.length, 2)
    return battle.tops
  })
  states.forEach((s) => assert.deepEqual(states[0], s))
})
test('matches at 30, 60, 72, 90 and 120 Hz have identical outcomes', () => {
  const states = [30, 60, 72, 90, 120].map((hz) => {
    const battle = new Battle(presets, [full, cpuRip(1, () => 0.51)])
    for (let i = 0; i < 60 * hz && !battle.result; i++) battle.advance(1 / hz)
    assert.ok(battle.result && battle.hits >= 1)
    return { result: battle.result, tops: battle.tops, time: battle.time, hits: battle.hits }
  })
  states.forEach((s) => assert.deepEqual(s, states[0]))
})
test('only an outward hit through a yellow gate can clear the rim', () => {
  const b = new Battle(presets, [full, full])
  const p = b.tops[0],
    limit = RIM - p.stats.radius
  assert.ok(floorHeight(RIM) > floorHeight(1))
  Object.assign(p, { x: limit + 0.01, z: 0, vx: 15, vz: 0 })
  b.boundary(p)
  assert.equal(p.out, false)
  assert.ok(p.vx < 0)
  assert.equal(b.events[0].type, 'wall')
  const a = (limit + 0.02) / Math.sqrt(2)
  Object.assign(p, { x: a, z: -a, vx: 1, vz: -1 })
  b.boundary(p)
  assert.equal(p.out, false)
  Object.assign(p, { x: a, z: -a, vx: 12, vz: -12 })
  b.advance(STEP)
  assert.deepEqual(b.result, { winner: 1, reason: 'Ring out' })
})
test('siphon moves the same RPM out of the other top that the receiver gets', () => {
  function clash(allowSteal) {
    const b = new Battle([presets[10], starter], [full, full])
    const [a, rival] = b.tops
    if (!allowSteal) a.stats.steal = 0
    Object.assign(a, { x: -0.52, z: 0, vx: 3, vz: 0 })
    Object.assign(rival, { x: 0.52, z: 0, vx: -3, vz: 0 })
    b.collide(a, rival)
    return b
  }
  const regular = clash(false),
    siphon = clash(true)
  const [a, b] = siphon.tops
  assert.ok(a.stolen > 0 && a.rpm <= a.stats.maxRPM)
  near(a.rpm - regular.tops[0].rpm, a.stolen)
  near(regular.tops[1].rpm - b.rpm, a.stolen)
  assert.equal(siphon.events.filter((e) => e.type === 'steal').length, 1)
  siphon.collide(a, b)
  assert.equal(siphon.hits, 1)
})
test('strike has a startup lock, costs spin, and cannot fire again', () => {
  const battle = new Battle(presets, [full, full])
  assert.equal(battle.strike(0), false)
  battle.advance(STRIKE_TIME + 0.05)
  const before = battle.tops[0].rpm
  assert.ok(battle.strike(0))
  assert.equal(battle.tops[0].rpm, before - STRIKE_COST)
  assert.equal(battle.strike(0), false)
  const g = new Game({ level: 1 }, () => 0.58)
  launch(g, 112)
  untilResult(g)
  const threat = g.events.findIndex((e) => e.type === 'warning')
  assert.ok(threat !== -1 && g.events.findIndex((e) => e.type === 'strike' && e.id === 1) > threat)
})
test('only connecting a strike during the wind-up interrupts the CPU', () => {
  function warned(gap, window) {
    const battle = new Battle(presets, [full, full])
    battle.time = 2
    battle.attackAt = battle.time + window
    const [a, b] = battle.tops
    Object.assign(a, { x: -gap / 2, z: 0, vx: 0, vz: 0 })
    Object.assign(b, { x: gap / 2, z: 0, vx: 0, vz: 0 })
    battle.advance(STEP)
    assert.ok(battle.windup)
    assert.ok(battle.strike(0))
    return battle
  }
  const hit = warned(2.8, 0.85)
  hit.advance(0.3)
  assert.ok(!hit.windup && Number.isFinite(hit.counterAt))
  assert.equal(hit.events.filter((e) => e.type === 'counter').length, 1)
  hit.advance(1)
  assert.deepEqual(
    hit.events.filter((e) => e.type === 'strike').map((e) => e.id),
    [0],
  )
  assert.equal(hit.canStrike(1), false)
  const miss = warned(6.4, 0.08)
  miss.advance(0.2)
  assert.deepEqual(
    miss.events.filter((e) => e.type === 'strike').map((e) => e.id),
    [0, 1],
  )
  assert.equal(miss.counterAt, -Infinity)
})
test('CPU warnings and strikes land on the same simulation ticks at different frame rates', () => {
  const fights = [30, 72, 90, 120].map((hz) => {
    const battle = new Battle(presets, [full, full])
    battle.attackAt = 3.91
    for (let i = 0; i < 20 * hz && !battle.result; i++) battle.advance(1 / hz)
    assert.ok(battle.events.some((e) => e.type === 'warning'))
    assert.ok(battle.events.some((e) => e.type === 'strike'))
    return [battle.events, battle.result, battle.tops]
  })
  fights.forEach((f) => assert.deepEqual(fights[0], f))
})
test('first to two pays once per round and permits swapping parts between rounds', () => {
  const g = new Game({ level: 0 }, () => 0.42)
  for (let round = 1; round <= 2; round++) {
    launch(g, 124)
    untilResult(g)
    assert.equal(g.score[0], round)
    assert.equal(g.score[1], 0)
    assert.equal(g.round, round)
    assert.equal(g.finished, round === 2)
    const balance = g.garage.credits
    assert.equal(balance, 360 + round * 130)
    g.tick(SETTLE * 3)
    assert.equal(g.garage.credits, balance)
    if (round === 1) {
      g.action('warehouse:0')
      g.action('part:paint')
      g.action('paint:color:2')
      g.action('equip')
      assert.equal(g.garage.build(0).color, 2)
      assert.deepEqual(g.score, [1, 0])
    }
  }
  g.action('start')
  assert.equal(g.round, 1)
  assert.deepEqual(g.score, [0, 0])
  assert.equal(g.garage.records.rounds, 2)
})
test('local handoff keeps the first pull, then launches and scores both together', () => {
  const g = new Game({ mode: 'local' })
  launch(g, 110)
  assert.equal(g.phase, 'handoff')
  assert.equal(g.battle, null)
  assert.equal(g.turn, 1)
  assert.equal(g.garage.records.rounds, 0)
  assert.ok(!g.grab(12))
  const locked = g.launches[0].power
  launch(g, 620)
  assert.equal(g.phase, 'drop')
  assert.equal(g.launches[0].power, locked)
  assert.ok(g.launches[1].power < locked)
  g.tick(0.63)
  g.tick(1.5)
  g.action('strike')
  assert.equal(g.battle.tops[0].used, false)
  untilResult(g)
  assert.equal(g.events.filter((e) => e.type === 'land').length, 2)
  const score = [...g.score]
  g.action('setup')
  assert.deepEqual(g.score, score)
  assert.equal(g.round, 2)
  launch(g)
  g.action('back')
  assert.deepEqual(g.launches, [])
  assert.equal(g.turn, 0)
})
test('the first player keeps their tracked release position across a local handoff', () => {
  const g = new Game({ mode: 'local' })
  const recorded = { x: -0.83, y: 3.52, z: 2.29 }
  const second = { x: 1.05, y: 3.03, z: -2.47 }
  const dummy = { x: 1.5, y: 3.1, z: -3 }
  g.start()
  g.tick(4)
  g.grab(0)
  g.draw(140, 1, 0.75)
  g.release([recorded, dummy])
  g.start()
  g.tick(4)
  g.grab(0)
  g.draw(160, 1, -0.2)
  g.release([dummy, second])
  assert.deepEqual(
    g.launches.map((s) => s.origin),
    [recorded, second],
  )
  assert.equal(g.launches[0].aim, 0.75)
  for (const p of g.battle.tops) near(p.drop.bottom + p.drop.height, g.launches[p.id].origin.y)
})
test('solo practice spins down with no contender or strike and remembers the best run', () => {
  const g = new Game({ mode: 'solo' })
  launch(g, 135)
  assert.equal(g.battle.tops.length, 1)
  untilResult(g)
  const records = structuredClone(g.garage.records)
  assert.ok(records.bestTime > 1000)
  assert.equal(records.bestRPM, g.battle.tops[0].startRPM)
  assert.equal(g.award, 50)
  assert.equal(g.battle.result.winner, null)
  assert.equal(g.battle.hits, 0)
  assert.deepEqual(g.score, [0, 0])
  assert.equal(g.battle.strike(0), false)
  launch(g, 650)
  untilResult(g)
  assert.deepEqual(g.garage.records, { ...records, rounds: 2 })
  assert.deepEqual(new Game(g.snapshot()).garage.records, g.garage.records)
})
test('identical launches can tie without incorrectly awarding a point', () => {
  const g = new Game({ mode: 'local' })
  g.garage.cycle(1, -1)
  launch(g)
  launch(g)
  untilResult(g)
  assert.equal(g.battle.result.winner, null)
  assert.deepEqual(g.score, [0, 0])
  assert.equal(g.finished, false)
  assert.equal(g.garage.records.rounds, 1)
})
test('preset matchups converge, remain finite and produce actual contacts', () => {
  let hits = 0
  for (const [i, a] of presets.entries())
    for (const [j, b] of presets.entries()) {
      const launchA = { power: 0.65 + (0.35 * i) / 12, aim: Math.sin(i + j) }
      const launchB = { power: 0.55 + (0.45 * j) / 12, aim: Math.cos(i - j) }
      const fight = new Battle([a, b], [launchA, launchB])
      fight.advance(55)
      assert.ok(fight.result, 'Failed to settle ' + i + ' vs ' + j)
      assert.ok(fight.time > 0)
      hits += fight.hits
      for (const p of fight.tops) {
        for (const key of ['x', 'z', 'vx', 'vz', 'angle', 'wobble', 'rpm']) assert.ok(Number.isFinite(p[key]))
        assert.ok(p.rpm >= 0 && p.rpm <= p.stats.maxRPM)
      }
    }
  assert.ok(hits > presets.length ** 2 * 2)
})
