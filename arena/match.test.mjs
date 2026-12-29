import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 as V } from 'three'
import { Match, goal, guns, limit, move, solid, trace } from './match.js'

const player = new V(0, 1.65, 0)
const forward = new V(0, 0, -1)
const cover = { minX: -1, maxX: 1, minZ: -3, maxZ: -2, height: 2.4 }
const spawn = (z, x = 0) => new V(x, 0, z)

function advance(game, seconds, eye = player) {
  for (let i = 0; i < Math.round(seconds * 50); i++) game.update(.02, eye, false)
}

// Freeze bot movement and shooting when isolating projectile and area effects.
function effects(game, seconds) {
  for (let i = 0; i < Math.round(seconds * 50); i++) game.updateEffects(.02, player)
}

test('cover stops fast movement, permits sliding and limits shots to the first surface', () => {
  const boxes = solid([cover])
  const p = move(boxes, new V(), .2, -12)
  assert.deepEqual(p, spawn(-1.66, .2))
  move(boxes, p, 2, 0)
  assert.deepEqual(p, spawn(-1.66, 2.2))
  assert.equal(limit(boxes, player, forward), 2)
  assert.equal(limit(boxes, spawn(-2.5), forward), 0)
  assert.equal(limit(boxes, player, new V(0, -1, 0)), player.y)
})

test('the nearest live hitbox wins and only exposed body parts can be hit', () => {
  const bots = [{ p: spawn(-9), hp: 125 }, { p: spawn(-5), hp: 125 }]
  const low = solid([{ ...cover, height: 1.25 }])
  const result = trace(low, bots, player, forward)
  assert.equal(result.victim, bots[1])
  assert.equal(result.head, true)
  const chest = new V(0, 1, 0)
  assert.equal(trace(low, bots, chest, forward).victim, undefined)
  assert.equal(trace(solid([cover]), bots, player, forward).victim, undefined)
  bots[1].hp = 0
  const body = trace([], bots, chest, forward)
  assert.equal(body.victim, bots[0])
  assert.equal(body.head, false)
})

test('rifles trade in, the sidearm is paid for once, and rejected purchases preserve the loadout', () => {
  const game = new Match({ boxes: [], spawns: [] })
  const start = game.cash
  assert.ok(game.owns(0))
  assert.ok(game.buy(1))
  assert.ok(!game.owns(0) && game.owns(1))
  assert.equal(game.cash, start + guns[0].cost - guns[1].cost)
  game.cash = guns[2].cost - 1
  assert.equal(game.buy(2), false)
  assert.equal(game.selected, 1)
  assert.ok(!game.owns(2))
  game.cash++
  assert.ok(game.buy(2))
  assert.equal(game.gun, guns[2])
  assert.ok(game.buy(1) && game.buy(2))
  assert.equal(game.cash, 0)
  assert.ok(game.owns(1) && game.owns(2))
})

test('fire rate, automatic reload and remaining rounds are enforced per gun', () => {
  const game = new Match({ boxes: [], spawns: [] })
  game.buy(2)
  game.clips[2] = 2
  game.reserve[2] = 3
  game.shoot(player, forward, player)
  game.shoot(player, forward, player)
  assert.equal(game.clips[2], 1)
  advance(game, .3)
  game.shoot(player, forward, player)
  assert.equal(game.clips[2], 0)
  assert.ok(game.reload > 0)
  advance(game, guns[2].reload + .05)
  assert.equal(game.clips[2], 3)
  assert.equal(game.reserve[2], 0)
  assert.equal(game.clips[0], guns[0].mag)
  game.clips[2] = 0
  game.buy(2)
  game.load()
  advance(game, guns[2].reload + .05)
  assert.equal(game.clips[2], guns[2].mag)
})

test('curve bends toward the chosen hand relative to aim and blinds only exposed rivals', () => {
  const screen = { ...cover, minX: -8, maxX: 8, minZ: -7, maxZ: -6 }
  for (const left of [false, true]) {
    const game = new Match({ boxes: [screen], spawns: [spawn(-5), spawn(-9)] })
    game.cast(0, player, forward, left)
    game.cast(0, player, forward, !left)
    effects(game, .54)
    const flashes = game.effects.filter(e => e.type === 'flash')
    assert.equal(flashes.length, 1)
    assert.ok(left ? flashes[0].p.x < -2 : flashes[0].p.x > 2)
    assert.ok(game.bots[0].blind > 0)
    assert.equal(game.bots[1].blind, 0)
    const turned = new Match({ boxes: [], spawns: [] })
    turned.cast(0, player, new V(1, 0, 0), left)
    effects(turned, .54)
    const { p } = turned.effects.find(e => e.type === 'flash')
    assert.ok(left ? p.z < -2 : p.z > 2)
  }
})

test('a firebomb impacts cover, heals its owner and burns only rivals on the exposed side', () => {
  const game = new Match({ boxes: [cover], spawns: [spawn(-1.1), spawn(-3.45)] })
  game.hp = 30
  game.cast(1, player, forward)
  effects(game, .5)
  const burn = game.effects.find(e => e.type === 'burn')
  assert.ok(burn.p.z > -2 && burn.p.z < -1.95)
  assert.ok(game.hp > 30)
  assert.ok(game.bots[0].hp < 125)
  assert.equal(game.bots[1].hp, 125)
  effects(game, 5)
  assert.equal(game.kills, 1)
  assert.equal(game.hp, 100)
  assert.equal(game.effects.length, 0)
})

test('firewall cuts enemy sight, deals contact damage and expires', () => {
  const game = new Match({ boxes: [], spawns: [spawn(-1.25), spawn(-4)] }, true)
  game.cast(2, player, forward)
  advance(game, .2)
  assert.ok(game.bots[0].hp < 125)
  assert.equal(game.bots[1].visible, false)
  advance(game, 5)
  assert.equal(game.bots[1].visible, true)
  assert.ok(!game.effects.some(e => e.type === 'wall'))
})

test('evil eye requires visibility and siphon consumes one live soul only when healing', () => {
  const screen = { ...cover, minZ: -7, maxZ: -6 }
  const game = new Match({ boxes: [screen], spawns: [spawn(-5), spawn(-9)] })
  game.kit = 1
  game.cast(0, player, forward)
  effects(game, .1)
  assert.ok(game.bots[0].blind > 0)
  assert.equal(game.bots[1].blind, 0)
  game.cast(1, player, forward)
  assert.equal(game.cool[4], 0)
  game.shoot(player, forward, player)
  assert.equal(game.kills, 1)
  assert.ok(game.feed[0].head)
  game.cast(1, player, forward)
  assert.ok(game.soul)
  game.hp = 20
  game.cast(1, player, forward)
  assert.equal(game.hp, 80)
  assert.equal(game.soul, undefined)
  assert.ok(game.cool[4] > 0)
})

test('phase suppresses both outgoing and incoming fire until it ends', t => {
  t.mock.method(Math, 'random', () => 0)
  const game = new Match({ boxes: [], spawns: [spawn(-4)] }, true)
  game.kit = 1
  game.cast(2, player, forward)
  game.shoot(player, forward, player)
  advance(game, 2.4)
  assert.equal(game.clips[0], guns[0].mag)
  assert.equal(game.hp, 100)
  game.bots[0].shot = 0
  advance(game, .7)
  assert.ok(game.hp < 100)
  game.shoot(player, forward, player)
  assert.equal(game.kills, 1)
})

test('rivals flank a player pressed against cover without entering it', () => {
  const game = new Match({ boxes: [cover], spawns: [spawn(-8)] })
  const target = move(game.boxes, player.clone(), 0, -3)
  const [bot] = game.bots
  advance(game, .02, target)
  assert.equal(bot.visible, false)
  for (let i = 0; i < 250 && !bot.visible; i++) {
    game.update(.02, target, false)
    assert.ok(!game.boxes[0].containsPoint(bot.p))
  }
  assert.ok(bot.visible)
  assert.ok(Math.abs(bot.p.x) > 1)
})

test('a defeated rival returns as another agent away from the player and occupied spawns', () => {
  const spawns = [spawn(-2), spawn(-8, 4), spawn(-10)]
  const game = new Match({ boxes: [], spawns }, true)
  const [bot] = game.bots
  const first = bot.index
  game.shoot(player, forward, player)
  advance(game, 2)
  assert.ok(bot.hp <= 0)
  advance(game, .5)
  assert.equal(bot.hp, 125)
  assert.notEqual(bot.index, first)
  assert.deepEqual(bot.p, spawns[2])
  assert.equal(game.kills, 1)
})

test('a lethal hit locks player actions until a protected respawn', t => {
  t.mock.method(Math, 'random', () => 0)
  const game = new Match({ boxes: [], spawns: [spawn(-4)] }, true)
  game.hp = 1
  game.bots[0].shot = 0
  advance(game, .02)
  assert.equal(game.deaths, 1)
  game.shoot(player, forward, player)
  game.cast(0, player, forward)
  assert.equal(game.clips[0], guns[0].mag)
  assert.equal(game.cool[0], 0)
  advance(game, 2.1)
  assert.equal(game.hp, 100)
  assert.ok(game.invuln > 0)
  assert.equal(game.dead, 0)
})

test('the final point freezes the match until the next round', () => {
  const game = new Match({ boxes: [], spawns: [spawn(-4)] })
  game.kills = goal - 1
  game.shoot(player, forward, player)
  assert.ok(game.over)
  advance(game, 5)
  assert.equal(game.time, 0)
  game.reset()
  assert.ok(!game.over)
  assert.equal(game.kills, 0)
  assert.equal(game.bots[0].hp, 125)
})

test('a held trigger repeats on rifles, while a pistol needs a new trigger pull', () => {
  for (const [i, gun] of guns.entries()) {
    const game = new Match({ boxes: [], spawns: [] })
    game.buy(i)
    const fire = () => game.trigger(true, player, forward, player)
    fire()
    const climb = game.shotDirection(forward).y
    assert.ok(climb > 0)
    advance(game, Math.ceil(50 / gun.rate) / 50)
    fire()
    assert.equal(game.clips[i], gun.mag - (gun.auto ? 2 : 1))
    if (gun.auto) assert.ok(game.shotDirection(forward).y > climb)
    game.trigger(false)
    advance(game, .8)
    assert.ok(game.shotDirection(forward).distanceTo(forward) < .0001)
    fire()
    assert.equal(game.clips[i], gun.mag - (gun.auto ? 3 : 2))
  }
})

test('a supported rifle climbs less and a blocked muzzle cannot hit a visible head', () => {
  const rail = {minX: -.5, maxX: .5, minZ: -.4, maxZ: -.2, height: 1.55}
  const game = new Match({ boxes: [rail], spawns: [spawn(-5)] })
  game.shoot(player, forward, new V(0, 1.24, -.63), true)
  assert.equal(game.bots[0].hp, 125)
  assert.ok(game.recoilY < guns[0].kick)
  assert.ok(game.effects.find(e => e.type === 'tracer').end.z >= -.4)
})

test('looking away avoids glare and rivals facing away escape the burst', () => {
  for (const watching of [true, false]) {
    const game = new Match({ boxes: [], spawns: [spawn(-7)] })
    game.forward.copy(forward).multiplyScalar(watching ? 1 : -1)
    game.bots[0].facing = game.forward.clone().negate()
    game.cast(0, player, forward)
    effects(game, .54)
    assert.equal(game.selfFlash > 0, watching)
    assert.equal(game.bots[0].blind > 0, watching)
  }
})

test('a snap from an extended hand blinds a nearby rival and the palm uses a separate cooldown', () => {
  const game = new Match({ boxes: [], spawns: [spawn(-2.3)] }, true)
  const wrist = new V(-.22, 1.4, -.54)
  game.kit = 1
  assert.ok(game.cast(0, wrist, forward, true, 0))
  effects(game, .54)
  assert.ok(game.bots[0].blind > 1)
  game.bots[0].blind = 0
  game.kit = 0
  assert.ok(game.cast(0, wrist, forward, true, 1))
  effects(game, .25)
  assert.ok(game.bots[0].blind > 0)
  assert.ok(game.cool[0] && game.cool[3])
  assert.equal(game.kit, 0)
})
