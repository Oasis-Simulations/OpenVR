import test from 'node:test'
import assert from 'node:assert/strict'
import {
  Vector3,
  Quaternion,
  Ray,
  BufferAttribute,
  SphereGeometry,
  Group,
  Mesh,
  BoxGeometry,
  PerspectiveCamera,
} from 'three'
import { indexSurface } from '../games/cooking/indexed.js'
import { fixedVisibility } from '../games/cooking/culling.js'
import { unpackSurfaces } from '../games/cooking/surfaces.js'
import { packSurfaces } from '../scripts/cooking-surfaces.mjs'
import { Kitchen } from '../games/cooking/game.js'
import { HEAT, RECIPES, clockText } from '../games/cooking/recipes.js'
import { mounts, stations, stationPose, walk, BOARD } from '../games/cooking/layout.js'
import { targets, surfacePoint } from '../games/cooking/targets.js'
import { Blade, Sweep, Tilt, pointerMotion } from '../games/cooking/motion.js'
import { handActions, heldPose, poseGrip } from '../games/cooking/hands.js'

const kitchen = (id) =>
  new Kitchen(
    {},
    RECIPES.findIndex((r) => r.id === id),
  )
const action = (g, ...ids) => {
  for (const id of ids)
    assert.ok(g.use(id), 'Expected ' + id + ' when holding ' + g.hands[0] + '. ' + g.notice)
}
const simulate = (g, s) => {
  for (let left = s; left > 0.00001; left -= 0.1) g.tick(Math.min(left, 0.1))
}
function next(g) {
  const guide = g.guide()
  if (g.menu === 'timer') {
    g.setTimer(g.timerPreset())
    g.menu = ''
  } else if (guide.wait) {
    g.hurry = true
    for (let j = 0; j < 370 && g.guide().wait; j++) g.tick(0.1)
    assert.ok(!g.guide().wait, 'Clock stalled at ' + guide.text)
  } else action(g, guide.target)
  g.tick(0.28)
}
function until(g, predicate) {
  for (let i = 0; i < 180 && !predicate(g); i++) next(g)
  assert.ok(predicate(g), 'Did not reach expected state in ' + g.id + ' at ' + g.guide().text)
}
function finish(g) {
  until(g, (g) => g.completed)
  return g.completed
}

for (const recipe of RECIPES) {
  test(recipe.title + ' can be made from fresh ingredients and served via visible targets', () => {
    const g = kitchen(recipe.id),
      v = targets(g),
      steps = new Set()
    assert.equal(g.canServe, false)
    assert.equal(g.use('bell'), false)
    for (let i = 0; i < 160 && !g.completed; i++) {
      const a = g.guide()
      steps.add(a.step)
      v.refresh()
      const o = v.get(a.target)
      assert.ok(o, 'Missing physical target ' + a.target + ' at ' + a.text)
      const dest = stationPose(a.station, o)
      const distance = Math.hypot(dest.x - o.x, dest.z - o.z, dest.eye - o.y)
      assert.ok(distance <= 2.17, 'Out of reach ' + a.target + ' at ' + distance)
      next(g)
    }
    assert.deepEqual(
      [...steps],
      recipe.chapters.map((_, n) => n),
    )
    assert.ok(g.completed)
    assert.equal(g.completed.score, 100)
    assert.equal(g.canServe, true)
    assert.equal(g.safe, true)
    assert.equal(g.loc('plate'), 'pass')
    assert.equal(g.menu, 'result')
    assert.equal(g.records[g.id], 100)
    assert.equal(g.hands.filter(Boolean).length <= 1, true)
    assert.ok(g.events.some((e) => e.type === 'save'))
    assert.equal(g.use('bell'), false)
    g.start(g.index)
    assert.equal(g.completed, null)
    assert.equal(g.guide().step, 0)
    assert.equal(g.loc('plate'), 'home')
    assert.equal(g.records[g.id], 100)
  })
}

test('save data includes best scores and preferences without trusting out-of-range values', () => {
  const g = new Kitchen({
    sound: false,
    seated: true,
    records: { caprese: 103, salmon: '42', soup: 56, steak: 80, eggs: -1 },
  })
  assert.deepEqual(g.snapshot().records, { soup: 56, steak: 80 })
  assert.equal(g.sound, false)
  assert.equal(g.seated, true)
  action(g, 'tomato')
  const again = new Kitchen(JSON.parse(JSON.stringify(g.snapshot())))
  assert.equal(again.hands[0], null)
  assert.equal(again.sound, false)
  assert.deepEqual(again.records, g.records)
})
test('one ingredient cannot be grabbed with two hands, but separate hands can hold a plate and a slice', () => {
  const g = kitchen('caprese')
  assert.equal(g.grab('tomato', 1), true)
  assert.equal(g.grab('tomato', 0), false)
  g.putBack(1)
  until(g, (g) => g.guide().step === 2)
  g.grab('plate', 1)
  action(g, 'tomato')
  assert.deepEqual(g.hands, ['tomato', 'plate'])
  assert.ok(g.use('plate', 0, { point: { x: 0.02, z: 0.06 } }))
  assert.equal(g.cook.plate.tomato, 1)
  assert.equal(g.hands[1], 'plate')
  g.putBack(1)
  finish(g)
})
test('unwashed produce, unsliced ingredients and unsafe raw food stay off the plate', () => {
  const g = kitchen('caprese')
  action(g, 'tomato')
  assert.equal(g.use('board'), false)
  assert.match(g.notice, /rinse/i)
  action(g, 'sink')
  assert.equal(g.use('plate'), false)
  action(g, 'board')
  assert.equal(g.cut('tomato', 0) && g.chopped('tomato'), false)
  const fish = kitchen('salmon')
  action(fish, 'fridge', 'salmon')
  for (const location of ['sink', 'board', 'prepMat', 'plate', 'sheet'])
    assert.equal(fish.use(location), false)
  assert.equal(fish.items.salmon.placed, false)
})
test('plate order, cut spacing and excess seasoning change the review without blocking progress', () => {
  const g = kitchen('caprese')
  action(g, 'tomato', 'sink', 'board', 'knife')
  g.use('tomato', 0, { accuracy: 0.2 })
  until(g, (g) => g.guide().step === 2)
  action(g, 'tomato', 'plate', 'tomato', 'plate')
  until(g, (g) => g.cook.oil > 0)
  assert.ok(g.use('plate', 0, { explicitPour: true }))
  const { score, suggestions } = finish(g)
  assert.equal(score, 79)
  assert.equal(suggestions.length, 3)
  g.start(0)
  assert.equal(finish(g).score, 100)
  assert.equal(g.records.caprese, 100)
})
test('counter placement and the four-slot prep tray preserve separate portions', () => {
  const g = kitchen('soup')
  action(g, 'lemon', 'prepMat', 'onion', 'prepMat', 'tomato', 'prepMat', 'basil', 'prepMat')
  assert.equal(new Set(['lemon', 'onion', 'tomato', 'basil'].map((k) => g.items[k].slot)).size, 4)
  action(g, 'garlic')
  assert.equal(g.use('prepMat'), false)
  const p = surfacePoint({ x: 1.52, z: -0.203 })
  assert.ok(g.use('surface', 0, { point: p }))
  assert.equal(g.stationOf('garlic'), 'prep')
  assert.equal(targets(g).get('garlic').x, p.x)
  assert.equal(surfacePoint({ x: -1.08, z: 0.13 }), undefined)
  assert.equal(g.loc('garlic'), 'loose')
  finish(g)
})
test('egg shells require hand washing before seasoning and the egg must set before lifting', () => {
  const g = kitchen('eggs')
  until(g, (g) => g.cook.cracked === 3)
  assert.ok(g.dirty)
  assert.equal(g.use('salt'), false)
  action(g, 'soap')
  simulate(g, 1.55)
  assert.ok(g.dirty)
  simulate(g, 0.15)
  assert.ok(!g.dirty)
  until(g, (g) => g.loc('eggs') === 'pan')
  g.dial('left', 1, 0)
  action(g, 'spatula', 'pan')
  assert.equal(g.load.spatula, '')
  assert.equal(g.cook.plate.main, false)
  finish(g)
  assert.ok(g.cook.egg >= 71)
  assert.ok(g.cook.folds >= 5)
})
test('the soup must boil, drop to a simmer, then come off heat before fresh basil or ladling', () => {
  const g = kitchen('soup')
  action(g, 'stock')
  assert.equal(g.use('pot'), false)
  until(g, (g) => g.cook.boiled)
  assert.equal(g.cook.simmer, 0)
  action(g, 'ladle')
  assert.equal(g.use('pot'), false)
  assert.equal(g.use('potHandle'), false)
  assert.match(g.notice, /burner/)
  simulate(g, 7)
  assert.equal(g.cook.simmer, 0)
  until(g, (g) => g.cook.simmer >= 720)
  g.dial('right', 1, 0)
  assert.equal(g.use('potHandle'), false)
  assert.match(g.notice, /mitt/)
  action(g, 'mitt', 'potHandle', 'rearPot')
  assert.equal(g.loc('pot'), 'rear')
  assert.equal(g.dial('right', 1, 1), false)
  assert.equal(targets(g).get('pot').z, mounts.rearPot.z)
  assert.ok(finish(g).score < 100)
  assert.equal(g.cook.plate.soup, 2)
  assert.equal(g.loc('basil'), 'pot')
})
test('cold cookware can be moved between matching burners', () => {
  const g = new Kitchen()
  action(g, 'panHandle')
  assert.equal(g.use('rearPot'), false)
  action(g, 'rearPan')
  assert.equal(g.loc('pan'), 'rear')
  action(g, 'panHandle', 'frontPan')
  assert.equal(g.loc('pan'), 'home')
})
test('a steak needs both browned faces, a clean temperature check, clean tongs and 3 minutes of rest', () => {
  const g = kitchen('steak')
  until(g, (g) => g.loc('steak') === 'pan')
  assert.ok(g.tongsDirty)
  action(g, 'drawer', 'probe', 'pan')
  assert.ok(g.cook.check < 63)
  assert.ok(g.probeDirty)
  assert.equal(g.use('pan'), false)
  assert.match(g.notice, /Wash/)
  g.putBack(0)
  assert.equal(g.stationOf('probe'), 'sink')
  until(g, (g) => g.cook.plate.main)
  assert.ok(Math.min(...g.cook.sear) >= 78)
  assert.equal(g.probeDirty || g.tongsDirty, false)
  assert.ok(g.cook.check >= 63)
  assert.equal(g.use('bell'), false)
  assert.ok(g.cook.rest < 180)
  finish(g)
  assert.ok(g.cook.rest >= 180)
})
test('opening the oven loses heat and an underdone fillet can go back in with a mitt', () => {
  const g = kitchen('salmon')
  until(g, (g) => g.loc('sheet') === 'oven' && !g.open.oven && g.cook.ovenTime)
  assert.equal(g.timer.duration, 720)
  assert.equal(g.cook.dial, 3)
  const temp = g.cook.degrees.oven
  action(g, 'oven')
  simulate(g, 2)
  assert.ok(g.cook.degrees.oven < temp)
  assert.equal(g.use('sheet'), false)
  action(g, 'mitt', 'sheet', 'drawer', 'probe', 'sheet')
  assert.ok(g.cook.check < 63)
  assert.equal(g.canServe, false)
  g.putBack(0)
  assert.equal(g.grab('sheet'), false)
  assert.match(g.notice, /mitt/)
  finish(g)
  assert.ok(g.cook.check >= 63)
  assert.ok(g.cook.roast > 580)
})
test('heat cycles in both directions and menus freeze all cooking', () => {
  const g = kitchen('steak')
  g.use('left', 0, { reverse: true })
  assert.equal(HEAT[g.cook.heat.left], 'High')
  g.use('dial', 0, { value: 3 })
  g.setTimer(90)
  g.menu = 'pause'
  simulate(g, 60)
  assert.equal(g.cook.degrees.pan, 20)
  assert.equal(g.timer.remaining, 90)
  g.menu = ''
  simulate(g, 2)
  assert.ok(g.cook.degrees.oven > 20)
  assert.ok(g.cook.degrees.pan > 65)
  assert.ok(Math.abs(g.timer.remaining - 66) < 0.01)
  g.use('left')
  assert.equal(g.cook.heat.left, 0)
})
test('timer clamps to 99:59, pauses, resumes, rings once and resets', () => {
  const g = new Kitchen()
  g.setTimer(99999)
  assert.equal(clockText(g.timer.remaining), '99:59')
  g.setTimer(1)
  g.toggleTimer()
  simulate(g, 0.75)
  assert.equal(g.timer.remaining, 1)
  g.toggleTimer()
  simulate(g, 1.5)
  assert.ok(g.timer.done)
  assert.equal(g.events.filter((e) => e.type === 'alarm').length, 1)
  g.setTimer(-1)
  assert.ok(!g.timer.done && !g.timer.running)
})
test('the ingredient list tracks the fridge, moved ingredients and measured portions', () => {
  const g = kitchen('caprese')
  assert.equal(g.ingredient('mozzarella').target, 'fridge')
  action(g, 'fridge')
  assert.equal(g.ingredient('mozzarella').target, 'mozzarella')
  action(g, 'tomato')
  assert.equal(g.ingredient('tomato').label, 'In hand')
  action(g, 'prepMat')
  assert.equal(g.ingredient('tomato').label, 'Prep tray')
  action(g, 'tomato', 'sink', 'board')
  assert.equal(g.ingredient('tomato').label, 'Board')
  until(g, (g) => g.cook.salt > 0)
  for (const [id] of g.recipe.ingredients) assert.equal(g.ingredient(id).used, true, id)
})
test('the physical timer buttons adjust a shared clock and remain distinct from its display', () => {
  const g = kitchen('salmon'),
    volumes = targets(g)
  for (const prefix of ['timer', 'oven']) {
    for (const key of ['Minus', 'Play', 'Plus']) {
      const id = prefix + key
      const point = volumes.get(id).center
      const view = stations[mounts[id].station]
      const eye = new Vector3(view.x, view.eye, view.z)
      const ray = new Ray(eye, point.clone().sub(eye).normalize())
      assert.equal(volumes.raycast(ray).id, id)
      assert.equal(volumes.near(point).id, id)
    }
  }
  action(g, 'ovenPlus', 'timerPlus', 'ovenMinus')
  simulate(g, 1)
  assert.equal(g.timer.remaining, 60)
  action(g, 'timerPlay')
  simulate(g, 0.5)
  action(g, 'ovenPlus', 'ovenPlay')
  assert.equal(g.timer.remaining, 114)
  assert.equal(g.timer.running, false)
  action(g, 'timerMinus', 'timerMinus')
  assert.equal(g.timer.remaining, 0)
  g.items.sheet.place = 'oven'
  for (let i = 0; i < 12; i++) action(g, 'ovenPlus')
  assert.ok(!g.cook.ovenTime)
  action(g, 'ovenPlay')
  assert.equal(g.timer.remaining, 720)
  assert.ok(g.cook.ovenTime && g.timer.running)
  assert.equal(g.menu, '')
  action(g, 'timer')
  assert.equal(g.menu, 'timer')
})
test('closed doors occlude shelf items and re-opening reveals grab surfaces', () => {
  const g = new Kitchen(),
    v = targets(g)
  const ray = new Ray(new Vector3(-2.73, 1.41, -1.2), new Vector3(0, 0, -1))
  assert.equal(v.raycast(ray).id, 'fridge')
  assert.equal(v.get('mozzarella'), undefined)
  assert.equal(v.get('probe'), undefined)
  action(g, 'fridge', 'drawer')
  v.refresh()
  assert.equal(v.raycast(ray).id, 'mozzarella')
  assert.equal(v.near(new Vector3(0.29, 0.73, 0.715)).id, 'probe')
  assert.ok(v.get('drawer').z > 0.88)
  action(g, 'mozzarella')
  v.refresh()
  assert.equal(v.get('mozzarella'), undefined)
})
test('walking slides along the island and never enters a counter from any station', () => {
  for (const s of Object.values(stations)) {
    for (let a = 0; a < 16; a++) {
      const p = { ...s }
      for (let i = 0; i < 98; i++) {
        walk(p, 0.045 * Math.sin(a * 0.393), 0.045 * Math.cos(a * 0.393))
        assert.ok(p.x >= -3.42 && p.x <= 3.12 && p.z >= -2.28 && p.z <= 2.72)
        assert.ok(!(p.x > -1.74 && p.x < 1.74 && p.z > -0.56 && p.z < 0.55))
      }
    }
  }
})
test('blade rejects hovers, repeated contact, long tracking gaps and strokes outside the board', () => {
  const edge = new Blade(),
    center = { x: 0, y: BOARD, z: 0 }
  const sample = (x, y, t) => edge.sample({ x, y: BOARD + y, z: 0 }, t, center)
  assert.equal(sample(0, 0.02, 0), undefined)
  sample(0, 0.1, 0.01)
  assert.equal(sample(0, 0.015, 0.14).accuracy, 1)
  assert.equal(sample(0, 0.01, 0.17), undefined)
  sample(0, 0.132, 0.22)
  assert.equal(sample(0.198, 0.01, 0.3), undefined)
  sample(0, 0.1, 0.34)
  assert.equal(sample(0, 0.011, 0.65), undefined)
})
test('sweeps measure actual movement and reject still or out-of-vessel positions', () => {
  const s = new Sweep()
  for (let i = 0; i < 20; i++) assert.equal(s.sample(0.4, 0.5, i / 90), false)
  for (let i = 0; i < 20; i++) assert.equal(s.sample(1.5, i / 40, 0.25 + i / 90), false)
  let hits = 0
  for (let i = 0; i < 51; i++)
    hits += s.sample(0.75 * Math.sin(i * 0.13), 0.75 * Math.cos(i * 0.13), 0.6 + i / 90)
  assert.ok(hits >= 2)
})
test('pour gesture must be over the target, held long enough and rearmed between servings', () => {
  const tilt = new Tilt()
  assert.equal(tilt.sample(0.2, 0), 0)
  assert.equal(tilt.sample(0.2, 1, false), 0)
  assert.equal(tilt.sample(0.2, 1), 0)
  assert.equal(tilt.sample(0.2, 1.5), 1)
  assert.equal(tilt.sample(0.2, 1.8), 0)
  tilt.sample(1, 2)
  tilt.sample(0.1, 2.2)
  assert.equal(tilt.sample(0.11, 2.7), 1)
})
test('pointer strokes require a lift between cuts or a steady pour', () => {
  const knife = pointerMotion('cut', 0, 0, 50, 0)
  assert.equal(knife.sample(3, 37, 0.1), true)
  assert.equal(knife.sample(1, 57, 0.15), false)
  knife.sample(0, -8, 0.2)
  assert.equal(knife.sample(0, 26, 0.32), true)
  const oil = pointerMotion('pour', 0, 0, 50, 0)
  assert.equal(oil.sample(0, 2, 0.3), false)
  assert.equal(oil.sample(0, 0, 0.63), true)
})
function tracked(g) {
  const poses = [heldPose(), heldPose()],
    v = targets(g)
  const app = {
    use(id, h, o) {
      const ok = g.use(id, h, o)
      v.refresh()
      return ok
    },
  }
  const hand = handActions(0, app, g, v, poses)
  let time = 1
  function sample(tip, rotation = new Quaternion(), dt = 1 / 72) {
    const p = poses[0]
    poseGrip(p, g.hands[0], new Vector3(), rotation, 0)
    p.position.add(new Vector3().subVectors(tip, p.tip))
    p.tip.copy(tip)
    hand.sample((time += dt))
  }
  return { sample, v, hand, poses }
}
test('a tracked whisk must touch the mixture, with broad strokes around the bowl', () => {
  const g = kitchen('eggs')
  until(g, (g) => g.hands[0] === 'whisk')
  const { sample, v } = tracked(g)
  const center = v.get('mix').center
  const circle = (y) => {
    for (let i = 0; i < 39; i++)
      sample(new Vector3(center.x + 0.053 * Math.cos(i * 0.19), y, center.z + 0.055 * Math.sin(i * 0.19)))
  }
  circle(center.y + 0.25)
  assert.equal(g.cook.whisk, 0)
  circle(center.y)
  assert.ok(g.cook.whisk > 0)
  for (let j = 0; j < 8 && g.cook.whisk < 5; j++) circle(center.y)
  assert.equal(g.guide().target, 'left')
})
test('wrist rotation turns steak only when the tongs reach the pan', () => {
  const g = kitchen('steak')
  until(g, (g) => g.guide().gesture === 'flip' && g.hands[0] === 'tongs')
  const { sample, v } = tracked(g)
  const pan = v.get('pan').center
  const twist = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 1.42)
  sample(new Vector3(0, 0, 0))
  sample(new Vector3(0, 0, 0), twist)
  assert.equal(g.cook.face, 0)
  sample(pan)
  sample(pan, twist)
  assert.equal(g.cook.face, 1)
})
test('a real dip and wrist tilt move a ladle of soup into the bowl', () => {
  const g = kitchen('soup')
  until(g, (g) => g.hands[0] === 'ladle')
  const { sample, v } = tracked(g)
  const pot = v.get('pot').center,
    plate = v.get('plate').center
  sample(pot.clone().add(new Vector3(0, 0.33, 0)))
  assert.equal(g.load.ladle, '')
  sample(pot)
  assert.equal(g.load.ladle, 'soup')
  const q = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 1.61)
  const above = plate.clone().add(new Vector3(0, 0.15, 0))
  sample(above, q, 0.19)
  sample(above, q, 0.52)
  assert.equal(g.cook.plate.soup, 1)
  assert.equal(g.load.ladle, '')
})
test('pulling an actual controller out opens a drawer and twisting turns a knob', () => {
  const g = new Kitchen(),
    { hand, v } = tracked(g)
  const pos = v.get('drawer').center.clone(),
    q = new Quaternion()
  hand.gripStart(pos, q)
  hand.dragControl(pos.clone().add(new Vector3(0, 0, 0.16)), q)
  assert.equal(g.open.drawer, true)
  hand.release()
  const knob = v.get('left').center
  hand.gripStart(knob, q)
  hand.dragControl(knob, new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -0.5))
  assert.equal(g.cook.heat.left, 1)
})

test('finishing a dish stores a different unopened ingredient before lifting the plate', () => {
  const g = kitchen('eggs')
  until(g, (g) => g.guide().target === 'plate' && g.guide().pickup)
  g.door('fridge', true)
  action(g, 'steak', 'fridge')
  assert.equal(g.use('plate', 0, { dropping: true }), false)
  assert.equal(g.hands[0], 'steak')
  action(g, 'plate')
  assert.equal(g.hands[0], 'plate')
  assert.equal(g.loc('steak'), 'home')
  finish(g)
})

test('stirring an onion early does not replace spoon contact during the simmer', () => {
  const g = kitchen('soup')
  until(g, (g) => g.hands[0] === 'spoon')
  for (let i = 0; i < 12; i++) action(g, 'pot')
  until(g, (g) => g.cook.boiled && g.cook.heat.right === 1)
  assert.equal(g.cook.simmerStirs, 0)
  until(g, (g) => g.cook.simmerStirs === 1)
  for (let j = 0; j < 5; j++) action(g, 'pot')
  assert.equal(g.cook.simmerStirs, 1)
  until(g, (g) => g.cook.simmer >= 300)
  assert.equal(g.guide().gesture, 'stir')
  finish(g)
  assert.equal(g.cook.simmerStirs, 3)
})

test('the mitt travels with a hot pot and stays on the hand gripping its handle', () => {
  const g = kitchen('soup')
  until(g, (g) => g.hands[0] === 'mitt')
  assert.equal(g.use('potHandle', 1), false)
  assert.match(g.notice, /mitt/)
  action(g, 'potHandle')
  assert.equal(g.loc('mitt'), 'pot')
  assert.equal(g.held('pot'), true)
  assert.equal(g.grab('mitt', 1), false)
  action(g, 'rearPot')
  assert.equal(g.loc('mitt'), 'home')
  assert.equal(g.loc('pot'), 'rear')
  finish(g)
})

test('opening eggs counts one contact per lift even on successive quick taps', () => {
  const g = kitchen('eggs')
  until(g, (g) => g.hands[0] === 'eggs')
  const { sample, v } = tracked(g)
  const center = v.get('mix').center
  for (let i = 1; i <= 3; i++) {
    sample(center.clone().add(new Vector3(0, 0.15, 0)))
    for (let j = 0; j < 3; j++) sample(center.clone().add(new Vector3(0, 0.061, 0)))
    assert.equal(g.cook.cracked, i)
  }
  assert.equal(g.dirty, true)
  assert.equal(g.hands[0], null)
})

test('releasing a mitt at the tray after extraction does not reinsert it', () => {
  const g = kitchen('salmon')
  until(g, (g) => g.guide().target === 'sheet' && g.guide().with === 'mitt')
  g.putBack(0)
  const { sample, v, hand } = tracked(g)
  hand.gripStart(v.get('mitt').center, new Quaternion())
  const center = v.get('sheet').center.clone()
  sample(center)
  assert.equal(g.loc('sheet'), 'home')
  hand.release()
  assert.equal(g.loc('sheet'), 'home')
  assert.equal(g.loc('mitt'), 'home')
  finish(g)
})

test('indexed kitchen geometry preserves every corner, normal, color and UV seam', () => {
  const geometry = new SphereGeometry(1, 22, 16).toNonIndexed()
  const count = geometry.attributes.position.count
  const colors = new Float32Array(count * 3)
  colors.fill(0.83)
  colors[0] = 0.23
  geometry.setAttribute('color', new BufferAttribute(colors, 3))
  const original = geometry.clone()
  indexSurface(geometry)
  assert.ok(geometry.attributes.position.count < count / 2)
  const expanded = geometry.toNonIndexed()
  for (const key of ['position', 'normal', 'color', 'uv']) {
    assert.deepEqual(expanded.attributes[key].array, original.attributes[key].array)
  }
})

test('clock pace scales heat and countdown together and persists across lessons', () => {
  const g = new Kitchen({ clockRate: 1 }, 1)
  const ref = new Kitchen({ clockRate: 12 }, 1)
  for (const model of [g, ref]) {
    model.setTimer(120)
    model.dial('left', 1, 1)
  }
  simulate(g, 12)
  simulate(ref, 1)
  assert.ok(Math.abs(g.timer.remaining - 108) < 0.0001)
  assert.ok(Math.abs(g.cook.degrees.pan - ref.cook.degrees.pan) < 0.0001)
  assert.equal(new Kitchen(g.snapshot()).clockRate, 1)
  assert.equal(new Kitchen({ clockRate: -1 }).clockRate, 12)
  g.cycleClock()
  assert.equal(g.clockRate, 12)
  g.cycleClock()
  assert.equal(g.clockRate, 4)
  simulate(g, 1)
  assert.ok(Math.abs(g.timer.remaining - 104) < 0.0001)
  g.start(2)
  assert.equal(g.clockRate, 4)
})

test('VR travel approaches the far produce bins from the other side of the island', () => {
  const g = kitchen('caprese')
  const v = targets(g)
  for (const id of ['onion', 'tomato', 'garlic', 'lemon', 'basil', 'oil', 'salt', 'plate']) {
    const item = v.get(id),
      station = stationPose('prep', item, true)
    const x = item.x - station.x,
      z = item.z - station.z
    assert.ok(Math.hypot(x, z) < 0.82)
    assert.ok(-Math.sin(station.yaw) * x - Math.cos(station.yaw) * z > 0)
  }
})

test('a long shelf behind the camera still casts shadows, and moving items remain independent', () => {
  const camera = new PerspectiveCamera(65, 1, 0.02, 20),
    root = new Group()
  const shelf = new Mesh(new BoxGeometry(10, 0.02, 0.2))
  shelf.position.z = 2
  shelf.castShadow = true
  root.add(shelf)
  const moving = new Group(),
    prop = new Mesh(new BoxGeometry(0.1, 0.1, 0.1))
  moving.userData.dynamic = true
  moving.add(prop)
  root.add(moving)
  const render = fixedVisibility(root)
  const draw = (needsUpdate) => {
    camera.updateMatrixWorld()
    render({ shadowMap: { needsUpdate } }, null, camera)
  }
  draw(false)
  assert.ok(!shelf.visible && prop.visible)
  draw(true)
  assert.ok(shelf.visible)
  camera.rotation.y = Math.PI
  prop.visible = false
  draw(false)
  assert.ok(shelf.visible && !prop.visible)
})

test('offline surface reduction preserves source vertices, baked light and the full model fallback', async () => {
  const make = () => {
    const geometry = new BoxGeometry(1, 1, 1, 12, 12, 12).toNonIndexed()
    const rgb = new Float32Array(geometry.attributes.position.count * 3).fill(1)
    geometry.setAttribute('color', new BufferAttribute(rgb, 3))
    return new Mesh(geometry)
  }
  const a = make(),
    b = make()
  const before = a.geometry.attributes.position.count
  const packed = await packSurfaces([a, b], new Uint8Array(before * 2).fill(255, before))
  const first = make(),
    second = make()
  assert.equal(unpackSurfaces([first, new Mesh(new BoxGeometry())], packed), false)
  assert.equal(first.geometry.index, null)
  assert.ok(unpackSurfaces([first, second], packed))
  const geom = first.geometry
  assert.ok(geom.index.count < before / 2)
  assert.ok(geom.attributes.color.array.every((c) => Math.abs(c - 0.104) < 0.0001))
  assert.ok(second.geometry.attributes.color.array.every((c) => c === 1))
  for (const i of geom.index.array) assert.ok(i < geom.attributes.position.count)
  geom.computeBoundingBox()
  assert.deepEqual(geom.boundingBox.getSize(new Vector3()).toArray(), [1, 1, 1])
})
