import test from 'node:test'
import assert from 'node:assert/strict'
import { Quaternion, Vector3 } from 'three'
import { Kitchen } from '../games/cooking/game.js'
import { controls } from '../games/cooking/controls.js'
import { RECIPES } from '../games/cooking/recipes.js'
import { mounts } from '../games/cooking/layout.js'
import { positionOf, surfacePoint, targets } from '../games/cooking/targets.js'
import { brothSurface } from '../games/cooking/cooking.js'
import { handActions, heldPose, poseGrip } from '../games/cooking/hands.js'

const v = (...args) => new Vector3(...args)
const turn = (axis) => (angle) => new Quaternion().setFromAxisAngle(axis, angle)
const pitch = turn(v(1, 0, 0))
const yaw = turn(v(0, 1, 0))
const roll = turn(v(0, 0, 1))
const identity = new Quaternion()
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' differs from ' + b)
const samePoint = (a, b) => near(a.distanceTo(b), 0)

// Drive both hands through real controls and the recipe's placement rules.
// Only set up the relevant cooking stage, leaving all contacts to the hands.
function setup(lesson, prepare = () => {}) {
  const g = new Kitchen(
    { handsOn: true },
    RECIPES.findIndex((r) => r.id === lesson),
  )
  prepare(g)
  const volumes = targets(g)
  const app = controls(g, volumes)
  const poses = [heldPose(), heldPose()]
  const hands = poses.map((pose, i) => handActions(i, app, g, volumes, poses))
  let time = 0
  function at(id, x, y, z) {
    return v(x, y, z)
      .applyQuaternion(yaw(g.items[id]?.yaw || 0))
      .add(positionOf(g, id))
  }
  function grip(id, h = 0) {
    hands[h].gripStart(volumes.get(id).center, identity)
    assert.equal(g.hands[h], id, g.notice)
  }
  function move(h, palm, q = identity) {
    const id = g.hands[h]
    poseGrip(poses[h], id, palm, q, h, g.items[id])
    return poses[h]
  }
  function tip(h, point, q = identity, dt = 1 / 72) {
    const offset = move(h, v(), q).tip
    const p = move(h, point.clone().sub(offset), q)
    hands[h].sample((time += dt))
    return p
  }
  return { g, app, volumes, poses, hands, at, grip, move, tip }
}

test('both grips place the contact at the end of the probe, stock cap, oil spout and ladle base', () => {
  for (const h of [0, 1]) {
    const pose = heldPose()
    const palm = v(-0.54, 1.28, 0.19)
    const q = yaw(1.21)
      .multiply(pitch(-0.68))
      .multiply(roll(h ? 0.95 : -0.95))
    for (const [id, contact] of [
      ['probe', v(0, 0.1735, 0)],
      ['stock', v(0.016, 0.2195, 0)],
      ['oil', v(0, 0.2925, 0)],
      ['ladle', v(0, 0.178, -0.016)],
    ]) {
      poseGrip(pose, id, palm, q, h)
      samePoint(pose.tip, contact.applyQuaternion(pose.orientation).add(pose.position))
      const before = pose.tip.clone()
      const delta = v(0.07, 0.04, -0.03)
      poseGrip(pose, id, palm.clone().add(delta), q, h)
      samePoint(pose.tip, before.add(delta))
    }
  }
})

test('grabbing the actual edge of a turned tray preserves its pose and pivots about the palm', () => {
  for (const h of [0, 1]) {
    const { g, poses, hands, move, at } = setup('salmon', (g) => g.turn('sheet', 0.72))
    const palm = at('sheet', h ? -0.235 : 0.235, 0.019, -0.069)
    const origin = v().copy(mounts.sheet)
    const wrist = yaw(-0.83).multiply(pitch(-0.41))
    hands[h].gripStart(palm, wrist)
    assert.equal(g.hands[h], 'sheet')
    samePoint(poses[h].position, origin)
    near(poses[h].orientation.angleTo(yaw(0.72)), 0)
    const twist = yaw(1.21)
    const destination = palm.clone().add(v(0.08, 0.17, 0.03))
    move(h, destination, twist.clone().multiply(wrist))
    samePoint(poses[h].position, origin.sub(palm).applyQuaternion(twist).add(destination))
    near(g.items.sheet.yaw, 1.93)
  }
})

test('a loose tool keeps its position and heading through a handle pickup and the next set-down', () => {
  for (const [h, id] of [
    [0, 'ladle'],
    [1, 'knife'],
  ]) {
    const { g, hands, poses, move } = setup('soup', (g) => {
      assert.ok(g.grab(id, h))
      assert.ok(g.placeLoose(h, surfacePoint({ x: -3.8, z: 0 }), 0.52))
    })
    const start = v().copy(positionOf(g, id))
    const angle = g.items[id].yaw
    const palm = v(0, 0.007, 0.103).applyQuaternion(yaw(angle)).add(start)
    const wrist = yaw(-0.53).multiply(pitch(-0.62))
    hands[h].gripStart(palm, wrist)
    assert.equal(g.hands[h], id)
    samePoint(poses[h].position, start)
    const twist = yaw(-0.38)
    const destination = palm.clone().add(v(0, 0.087, 0.23))
    move(h, destination, twist.clone().multiply(wrist))
    samePoint(poses[h].position, start.sub(palm).applyQuaternion(twist).add(destination))
    const plan = hands[h].preview()
    assert.equal(plan?.target, 'surface')
    near(plan.yaw, angle - 0.38)
    hands[h].release()
    assert.deepEqual(g.items[id].loose, plan.point)
    near(g.items[id].yaw, plan.yaw)
  }
})

test('passing a loaded ladle by the handle preserves the scoop and the full pose in either direction', () => {
  for (const h of [0, 1]) {
    const { g, hands, poses, grip, move } = setup('soup')
    const other = 1 - h
    grip('ladle', h)
    g.load.ladle = 'soup'
    const from = move(h, v(-0.3, 1.45, 1.15), yaw(0.72).multiply(pitch(-0.33)))
    const gripPoint = v(0, -0.018, 0).applyQuaternion(from.orientation).add(from.position)
    hands[other].gripStart(from.tip, identity)
    assert.equal(g.hands[other], null, 'the cup is not a handle')
    hands[other].release()
    from.tracked = false
    hands[other].gripStart(gripPoint, identity)
    assert.equal(g.hands[other], null)
    from.tracked = true
    hands[other].gripStart(gripPoint, roll(0.42))
    assert.equal(g.loc('ladle'), 'hand' + other)
    assert.equal(g.hands[h], null)
    assert.equal(g.hands[other], 'ladle')
    samePoint(poses[other].tip, from.tip)
    near(poses[other].orientation.angleTo(from.orientation), 0)
    hands[h].release()
    assert.equal(g.load.ladle, 'soup')
    assert.equal(g.hands[other], 'ladle')
    hands[other].release(true)
    assert.equal(g.load.ladle, '')
    assert.equal(g.loc('ladle'), 'home')
  }
})

test('a knife passes only at the handle and a dish passes only at its rim', () => {
  for (const id of ['knife', 'mix', 'plate']) {
    const { g, hands, grip, move, poses } = setup('caprese')
    grip(id)
    const p = move(0, v(0.13, 1.4, 1.03), yaw(0.61))
    hands[1].gripStart(p.tip, identity)
    assert.equal(g.hands[1], null)
    const take = id === 'knife' ? v(0, 0, 0.14) : id === 'mix' ? v(-0.122, 0.127, 0) : v(-0.15, 0.033, 0)
    hands[1].gripStart(take.applyQuaternion(p.orientation).add(p.position), identity)
    assert.deepEqual(g.hands, [null, id])
    samePoint(poses[1].position, p.position)
    hands[0].release()
    hands[1].release(true)
    assert.equal(g.loc(id), 'home')
  }
})

test('a squeeze adopts a trigger pickup, but an old release never drops an unrelated tool', () => {
  const { g, app, hands, at, move } = setup('caprese')
  hands[1].gripStart(v(0.15, 1.55, 1.27), identity)
  assert.ok(app.use('tomato', 1))
  hands[1].release()
  assert.equal(g.hands[1], 'tomato')
  assert.ok(app.use('sink', 1))
  hands[1].gripStart(v(0.15, 1.55, 1.27), identity)
  move(1, at('board', 0, 0.1, 0.05))
  hands[1].reset(true)
  assert.equal(hands[1].preview()?.target, 'board')
  hands[1].release()
  assert.equal(g.loc('tomato'), 'board')
  assert.equal(g.hands[1], null)
  hands[1].gripStart(v().copy(mounts.knife), identity)
  assert.equal(g.hands[1], 'knife')
  assert.ok(app.use('ladle', 1))
  hands[1].release()
  assert.equal(g.hands[1], 'ladle')
})

test('assisted pickup stays available within reach, with direct contact taking priority', () => {
  const { g, hands, volumes, poses } = setup('soup')
  g.handsOn = false
  const palm = v(0.2, 1.48, 1.04)
  const hit = { ...volumes.get('ladle'), distance: 1.31 }
  for (const distance of [-0.1, 1.51, NaN, Infinity]) {
    hands[0].gripStart(palm, identity, { ...hit, distance })
    assert.equal(g.hands[0], null)
  }
  hands[0].gripStart(palm, identity, hit)
  assert.equal(g.hands[0], 'ladle')
  samePoint(poses[0].position, palm.clone().add(v(0, 0, -0.071)))
  hands[0].release(true)
  hands[1].gripStart(volumes.get('spoon').center, identity, hit)
  assert.equal(g.hands[1], 'spoon')
})

test('the opening of a tilted plate receives a vertical drop at its actual local angle', () => {
  for (const h of [0, 1]) {
    const { g, hands, grip, poses, move } = setup('caprese', (g) => {
      for (const id of ['tomato', 'mozzarella']) Object.assign(g.items[id], { clean: true, cuts: 3 })
    })
    grip('tomato', h)
    grip('plate', 1 - h)
    const plate = poses[1 - h]
    plate.position.set(0, 1.28, 1.1)
    plate.orientation.copy(yaw(0.61).multiply(roll(0.76)))
    const over = (x, z) =>
      v(x, 0.033, z)
        .applyQuaternion(plate.orientation)
        .add(plate.position)
        .add(v(0, 0.16, 0))
    const offset = v(0, 0.01, 0.05)
    move(h, over(-0.181, 0).add(offset))
    assert.equal(hands[h].preview(), undefined)
    move(h, over(0.082, -0.064).add(offset))
    plate.tracked = false
    assert.equal(hands[h].preview(), undefined)
    plate.tracked = true
    assert.equal(hands[h].preview()?.target, 'plate')
    hands[h].release()
    near(g.cook.plate.angle, Math.atan2(0.082, -0.064))
    assert.deepEqual(g.cook.plate.sequence, ['tomato'])
  }
})

test('a mitt takes either stockpot loop, keeps the pot on that side and releases on the chosen burner', () => {
  for (const h of [0, 1]) {
    const side = h ? -1 : 1
    const { g, at, hands, grip, tip, move } = setup('soup', (g) => {
      g.cook.degrees.pot = 86
    })
    const loop = at('pot', side * 0.194, 0.147, 0)
    hands[h].gripStart(loop, identity)
    assert.equal(g.hands[h], null)
    grip('mitt', h)
    tip(h, loop)
    assert.equal(g.hands[h], 'pot')
    assert.equal(g.items.pot.withMitt, true)
    const p = move(h, loop)
    near(Math.sign(loop.x - p.position.x), side)
    hands[1 - h].gripStart(loop, identity)
    assert.equal(g.hands[h], 'pot')
    assert.equal(g.hands[1 - h], null)
    move(h, at('rearPot', side * 0.19, 0.19, 0))
    assert.equal(hands[h].preview()?.target, 'rearPot')
    hands[h].release()
    assert.equal(g.loc('pot'), 'rear')
    assert.equal(g.loc('mitt'), 'home')
  }
})

test('the probe reads only inside the thick part, including on a rotated sheet, and rinses at its tip', () => {
  for (const [lesson, vessel, h, z] of [
    ['steak', 'pan', 0, 0],
    ['salmon', 'sheet', 1, -0.046],
  ]) {
    const { g, at, grip, tip, poses } = setup(lesson, (g) => {
      g.open.drawer = true
      g.cook.core = 62.4
      g.items[lesson].place = vessel
      if (lesson === 'salmon') g.turn('sheet', 1.83)
    })
    grip('probe', h)
    const center = at(vessel, 0, 0.044, z)
    for (const miss of [
      at(vessel, 0, 0.064, z), // no penetration
      at(vessel, 0, 0.021, z), // hot metal
      at(vessel, 0.081, 0.044, z + 0.057), // tapered edge
      at(vessel, 0, 0.044, z + 0.055),
    ])
      tip(h, miss)
    tip(h, center, pitch(0.64)) // pointing up through the bottom
    poses[h].tracked = false
    tip(h, center)
    assert.equal(g.cook.lastReading, null)
    assert.equal(g.probeDirty, false)
    poses[h].tracked = true
    tip(h, center, pitch(-0.29))
    assert.equal(g.cook.lastReading, 62.4)
    assert.equal(g.probeDirty, true)
    tip(h, at('sink', 0, 0.06, -0.245))
    assert.equal(g.probeDirty, true, 'a handle above the basin cannot clean a tip outside it')
    tip(h, at('sink', 0, 0.06, 0.1))
    assert.equal(g.probeDirty, false, 'the working end reaches the basin before the handle')
  }
})

test('a probe follows the fillet in a moving hand and cannot test the empty tray or the oven', () => {
  const { g, poses, grip, tip, volumes, at } = setup('salmon', (g) => {
    g.open.drawer = g.open.oven = true
    g.items.salmon.place = 'sheet'
    g.items.sheet.place = 'oven'
    g.cook.core = 63.5
  })
  grip('probe')
  tip(0, at('sheet', 0, 0.044, -0.046))
  assert.equal(g.probeDirty, false)
  g.items.sheet.place = 'home'
  volumes.refresh()
  grip('sheet', 1)
  const sheet = poses[1]
  sheet.orientation.copy(yaw(0.72).multiply(pitch(-0.74)))
  sheet.position.set(0.3, 1.2, 0.7)
  const fish = () => v(-0.02, 0.044, -0.046).applyQuaternion(sheet.orientation).add(sheet.position)
  const first = fish()
  sheet.position.x += 0.16
  tip(0, first)
  tip(0, fish(), yaw(0.72)) // passing through the underside of the tilted sheet
  assert.equal(g.probeDirty, false)
  sheet.orientation.copy(yaw(0.72).multiply(pitch(0.74)))
  tip(0, fish(), sheet.orientation)
  assert.equal(g.cook.check, 63.5)
})

test('a dirty whisk, spatula or tongs rinses at the working end, only after setting food down', () => {
  for (const id of ['whisk', 'spatula', 'tongs']) {
    const { g, grip, tip, at } = setup(id === 'tongs' ? 'steak' : 'eggs')
    grip(id)
    g[id + 'Dirty'] = true
    const basin = at('sink', 0, 0.06, 0.1)
    if (id === 'tongs') {
      g.load.tongs = 'raw'
      tip(0, basin)
      assert.equal(g.dirtyTool(id), true)
      assert.equal(g.load.tongs, 'raw')
      g.load.tongs = ''
    }
    tip(0, at('sink', 0, 0.06, -0.245))
    assert.equal(g.dirtyTool(id), true)
    tip(0, basin)
    assert.equal(g.dirtyTool(id), false)
    assert.equal(g.events.filter((e) => e.type === 'water').length, 1)
  }
})

test('a paper towel dries the food only on contact, including when released over the tray', () => {
  for (const [lesson, tray] of [
    ['steak', 'rest'],
    ['salmon', 'sheet'],
  ]) {
    const { g, hands, at, grip, tip, move } = setup(lesson, (g) => {
      Object.assign(g.items[lesson], { place: tray, dry: false })
      g.dirty = true
    })
    grip('towel')
    tip(0, at(tray, 0.155, 0.043, 0.114))
    tip(0, at(tray, 0, 0.144, 0))
    assert.notEqual(hands[0].preview()?.target, tray)
    hands[0].release()
    assert.equal(g.items[lesson].dry, false)
    grip('towel')
    move(0, at(tray, 0, 0.124, 0.05))
    assert.equal(hands[0].preview()?.target, tray)
    hands[0].release()
    assert.equal(g.items[lesson].dry, true)
    assert.equal(g.dirty, true)
  }
})

function steakPan(g) {
  g.items.steak.place = 'pan'
  for (const id of ['butter', 'garlic', 'rosemary']) g.items[id].place = 'pan'
  g.cook.degrees.pan = 116
  g.cook.foam = 1
}

test('basting needs a fresh dip of the spoon bowl in hot butter and a lift over the strip', () => {
  for (const h of [0, 1]) {
    const { g, grip, at, tip, hands } = setup('steak', steakPan)
    grip('spoon', h)
    const edge = at('pan', h ? -0.108 : 0.108, 0.03, 0)
    const lift = at('pan', 0, 0.103, 0)
    const pass = (point, q = identity, dt) => tip(h, point, q, dt)
    pass(lift)
    pass(at('pan', 0.11, 0.052, 0)) // shaft above the butter
    pass(lift)
    pass(edge, roll(Math.PI))
    pass(lift)
    pass(at('pan', 0.09, 0.028, 0)) // through the strip, clear of the butter
    pass(lift)
    g.cook.degrees.pan = 53
    pass(edge)
    g.cook.degrees.pan = 116
    pass(lift)
    g.cook.foam = 0.9
    pass(edge)
    g.cook.foam = 1
    pass(lift)
    pass(edge)
    hands[h].reset(true)
    pass(lift)
    pass(edge)
    pass(lift, identity, 0.9)
    pass(edge)
    pass(at('pan', 0, 0.094, 0.075))
    assert.equal(g.cook.bastes, 0)
    pass(lift)
    assert.equal(g.cook.bastes, 1)
    g.cook.panned += 3
    pass(lift)
    assert.equal(g.cook.bastes, 1, 'a second serving needs fresh butter')
    // The pitched head extends down through a surface the tip alone misses.
    pass(at('pan', 0.107, 0.045, 0), pitch(-0.79))
    pass(lift)
    assert.equal(g.cook.bastes, 2)
  }
})

test('tongs must catch the actual strip before a roll and cannot flip across a tracking break', () => {
  for (const h of [0, 1]) {
    const { g, grip, at, tip } = setup('steak', steakPan)
    grip('tongs', h)
    const steak = at('pan', 0, 0.051, 0)
    const side = at('pan', 0, 0.051, 0.113)
    const twist = roll(h ? -1.36 : 1.36)
    tip(h, side)
    tip(h, side, twist)
    tip(h, steak)
    tip(h, steak, twist, 0.87)
    assert.equal(g.cook.face, 0)
    tip(h, side)
    // Crossing straight down is only a pitch change, not a half-roll.
    for (const a of [-1.19, -1.48, -1.57, -1.73, -1.95]) tip(h, steak, pitch(a))
    assert.equal(g.cook.face, 0)
    tip(h, side)
    tip(h, steak, pitch(-Math.PI / 2))
    tip(h, at('pan', 0, 0.157, 0), pitch(-Math.PI / 2).multiply(twist))
    assert.equal(g.cook.face, 1)
    tip(h, steak)
    tip(h, steak, twist)
    assert.equal(g.cook.face, 1)
  }
})

test('the tongs cannot pick up raw or cooked steak from a bare patch of the tray or pan', () => {
  for (const place of ['rest', 'pan']) {
    const { g, grip, at, tip } = setup('steak', (g) => {
      g.items.steak.place = place
      g.items.steak.dry = true
      Object.assign(g.cook, { salt: 1, pepper: 1, sear: [80, 80], bastes: 3, check: 64 })
    })
    grip('tongs', 1)
    tip(1, at(place, 0, 0.051, -0.114))
    tip(1, at(place, 0, 0.003, 0))
    assert.equal(g.load.tongs, '')
    tip(1, at(place, 0, 0.051, 0))
    assert.equal(g.load.tongs, place === 'rest' ? 'raw' : 'steak')
  }
})

test('a spatula scoops on its broad face and misses bare tray, overflight and the underside', () => {
  for (const [lesson, vessel, z, load] of [
    ['eggs', 'pan', 0, 'scramble'],
    ['salmon', 'sheet', -0.046, 'salmon'],
  ]) {
    const { g, at, tip, grip } = setup(lesson, (g) => {
      Object.assign(g.cook, { eggPeak: 72, folds: 5, roast: 750, check: 65 })
      g.items[lesson].place = vessel
      if (vessel === 'sheet') g.turn(vessel, -0.98)
    })
    grip('spatula')
    const meal = at(vessel, 0, 0.037, z)
    tip(0, at(vessel, 0.136, 0.039, 0))
    tip(0, at(vessel, 0, 0.065, z))
    tip(0, at(vessel, 0, -0.005, z))
    tip(0, meal, roll(Math.PI))
    tip(0, meal, roll(Math.PI / 2))
    assert.equal(g.load.spatula, '')
    tip(0, meal, pitch(-0.29))
    assert.equal(g.load.spatula, load)
  }
})

test('the spatula face is compared with the moving sheet normal as the wrist tilts', () => {
  const { g, grip, poses, tip } = setup('salmon', (g) => {
    g.items.salmon.place = 'sheet'
    Object.assign(g.cook, { roast: 750, check: 65 })
  })
  grip('sheet')
  grip('spatula', 1)
  const tray = poses[0]
  tray.orientation.copy(pitch(0.78))
  const point = v(0, 0.037, -0.046).applyQuaternion(tray.orientation).add(tray.position)
  tip(1, point, pitch(-0.78))
  assert.equal(g.load.spatula, '')
  tip(1, point, tray.orientation)
  assert.equal(g.load.spatula, 'salmon')
})

function soup(g) {
  Object.assign(g.cook, { stock: 1, simmer: 720, finish: 1, liquid: 0.83 })
  g.items.pot.place = 'rear'
}

test('both wrists can tip the mixing bowl into the skillet from a centered controller pickup', () => {
  for (const h of [0, 1]) {
    const { g, hands, poses, at, move } = setup('eggs', (g) => {
      g.items.eggs.place = 'mix'
      g.items.butter.place = 'pan'
      Object.assign(g.cook, { foam: 1, whisk: 5, cracked: 3, salt: 1 })
    })
    // Grip space sits behind and below the aim pose on a tracked controller.
    const side = h ? 1 : -1
    const offset = v(side * 0.004, -0.016, 0.05)
    hands[h].gripStart(at('mix', 0, 0.056, 0).add(offset), identity)
    assert.equal(g.hands[h], 'mix')
    const q = roll(side * 1.745)
    move(h, at('pan', 0, 0.254, 0).add(offset.applyQuaternion(q)), q)
    hands[h].sample(0)
    hands[h].sample(0.23)
    const pose = poses[h]
    near(pose.flow, 0.5)
    const rim = pose.outlet.clone().sub(pose.position).applyQuaternion(pose.orientation.clone().invert())
    near(rim.x, -side * 0.119)
    near(rim.y, 0.127)
    hands[h].sample(0.47)
    assert.equal(g.loc('eggs'), 'pan')
  }
})

test('a ladle fills through its opening, not its solid bottom, the pot wall or an inverted cup', () => {
  const { g, grip, tip, at } = setup('soup', soup)
  grip('ladle', 1)
  const level = pitch(Math.PI / 2 - 1.92)
  const surface = brothSurface(g.cook, 0)
  const dipped = at('pot', 0, surface - 0.052, 0)
  tip(1, at('pot', 0, surface - 0.019, 0), level)
  tip(1, at('pot', 0.119, surface - 0.052, 0), level)
  tip(1, at('pot', 0, 0.005, 0), level)
  tip(1, dipped, roll(Math.PI))
  assert.equal(g.load.ladle, '')
  tip(1, dipped, level)
  assert.equal(g.load.ladle, 'soup')
})

test('soup leaves the lowest point on the turned cup rim and is caught only below that point', () => {
  for (const h of [0, 1]) {
    const { g, grip, tip, at } = setup('soup', soup)
    grip('ladle', h)
    const side = h ? -1 : 1
    const tilt = roll((side * Math.PI) / 2)
    const base = (x) => at('plate', side * x, 0.185, 0)
    const dip = () => tip(h, at('pot', 0, 0.051, 0))
    dip()
    tip(h, base(-0.13), tilt)
    tip(h, base(-0.13), tilt, 0.29)
    assert.equal(g.cook.plate.soup, 0)
    const spill = g.events.find((e) => e.type === 'spill')
    assert.ok(spill)
    near(spill.point.x, base(-0.13).x - side * Math.sin(1.92) * 0.041)
    near(spill.point.y, base(-0.13).y - 0.048)
    dip()
    assert.equal(g.load.ladle, 'soup')
    tip(h, base(0.17), tilt)
    const p = tip(h, base(0.17), tilt, 0.24)
    assert.ok(p.flow > 0 && p.flow < 1)
    near(p.outlet.x, base(0.17).x - side * Math.sin(1.92) * 0.041)
    near(p.outlet.y, base(0.17).y - 0.048)
    tip(h, base(0.17), tilt, 0.24)
    assert.equal(g.cook.plate.soup, 1)
    assert.equal(g.load.ladle, '')
  }
})

test('a completed measure stays latched through a pause and handoff until the bottle is upright', () => {
  const { g, hands, tip, at, grip, poses } = setup('caprese', (g) => {
    g.cook.plate.sequence.length = 8
  })
  grip('oil')
  const tilted = roll(1.78)
  const over = at('plate', 0, 0.179, 0)
  tip(0, over, tilted)
  tip(0, over, tilted, 0.49)
  assert.equal(g.cook.oil, 1)
  hands[0].reset(true)
  tip(0, over, tilted)
  tip(0, over, tilted, 0.5)
  assert.equal(g.cook.oil, 1)
  const p = poses[0]
  hands[1].gripStart(v(0, 0.08, 0).applyQuaternion(p.orientation).add(p.position), tilted)
  hands[0].release()
  assert.equal(g.hands[1], 'oil')
  tip(1, over, tilted)
  tip(1, over, tilted, 0.5)
  assert.equal(g.cook.oil, 1)
  tip(1, over)
  tip(1, over, tilted)
  tip(1, over, tilted, 0.5)
  assert.equal(g.cook.oil, 2)
})

test('a shaker seasons the food on a turned tray and skips its bare corners and a lifted steak', () => {
  for (const [lesson, tray, z] of [
    ['salmon', 'sheet', -0.046],
    ['steak', 'rest', 0],
  ]) {
    const { g, grip, at, tip } = setup(lesson, (g) => {
      Object.assign(g.items[lesson], { place: tray, dry: true })
      if (tray === 'sheet') g.turn(tray, -0.84)
    })
    grip('salt')
    const shake = (point) => {
      tip(0, point, roll(-1.7))
      tip(0, point, roll(-1.7), 0.48)
    }
    shake(at(tray, -0.163, 0.159, 0.091))
    const food = at(tray, 0, 0.159, z)
    if (lesson === 'steak') {
      g.load.tongs = 'raw'
      shake(food)
      g.load.tongs = ''
    }
    assert.equal(g.cook.salt, 0)
    shake(food)
    assert.equal(g.cook.salt, 1)
  }
})

test('a loaded utensil must be over the serving face of a plate in either hand', () => {
  for (const h of [0, 1])
    for (const inverted of [true, false])
      for (const held of [true, false]) {
        const { g, at, tip, grip, hands, move } = setup('eggs', (g) => {
          Object.assign(g.cook, { eggPeak: 72, folds: 5 })
          g.items.eggs.place = 'pan'
        })
        const angle = held ? pitch(0.36) : identity
        if (held) grip('plate', 1 - h)
        const center = held ? move(1 - h, v(0.3, 1.25, 0.87), angle).position.clone() : at('plate', 0, 0, 0)
        grip('spatula', h)
        tip(h, at('pan', 0, 0.037, 0))
        assert.equal(g.load.spatula, 'scramble')
        const end = v(0, inverted ? -0.014 : 0.088, 0.022)
          .applyQuaternion(angle)
          .add(center)
        tip(h, end, inverted ? roll(Math.PI) : identity)
        assert.equal(hands[h].preview()?.target === 'plate', !inverted)
        hands[h].release()
        assert.equal(g.cook.plate.main, !inverted)
      }
})
