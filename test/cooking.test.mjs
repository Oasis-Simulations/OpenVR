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
import { steakFinish } from '../games/cooking/cooking.js'
import { controls } from '../games/cooking/controls.js'
import { gestureFor } from '../games/cooking/technique.js'
import { RIM_HEIGHT, RIM_RADIUS, rimPoint } from '../games/cooking/eggs.js'
import { projectedLip, rimPin } from '../games/cooking/rim.js'
import { HEAT, RECIPES, clockText } from '../games/cooking/recipes.js'
import { mounts, stations, stationPose, walk, BOARD, COUNTER } from '../games/cooking/layout.js'
import { targets, surfacePoint, cutPoint, positionOf } from '../games/cooking/targets.js'
import { counterPlan, transferPlan, rayPlan } from '../games/cooking/placement.js'
import { Blade, Sweep, Tilt, pointerMotion } from '../games/cooking/motion.js'
import { buttonState, handActions, heldPose, poseGrip } from '../games/cooking/hands.js'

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
      if (!a.wait) {
        const eye = new Vector3(dest.x, dest.eye, dest.z)
        const ray = new Ray(eye, (o.pin ?? o.center).clone().sub(eye).normalize())
        assert.equal(v.raycast(ray)?.id, a.target, 'Obstructed marker at ' + a.text)
      }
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
    haptics: false,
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
  assert.equal(again.haptics, false)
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
  until(g, (g) => g.load.spatula === 'scramble')
  assert.ok(g.cook.egg >= 71)
  const lifted = g.cook.egg
  finish(g)
  assert.ok(g.cook.eggPeak >= 71)
  assert.ok(g.cook.egg < lifted)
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
test('a timer alarm ends fast-forward at the precise instant it rings without stopping the stove', () => {
  const g = kitchen('soup')
  until(g, (g) => g.cook.simmerStirs === 1 && g.cook.simmer > 0)
  g.clockRate = 4
  g.setTimer(6)
  g.hurry = true
  const before = g.cook.simmer
  g.tick(0.5)
  assert.equal(g.timer.done, true)
  assert.equal(g.hurry, false)
  assert.equal(g.cook.heat.right, 1)
  // 6 kitchen seconds at 48× and 0.375 real seconds at 4×.
  assert.ok(Math.abs(g.cook.simmer - before - 7.5) < 1e-5)
  assert.equal(g.events.filter((e) => e.type === 'alarm').length, 1)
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
  action(g, 'mozzarella', 'fridge')
  assert.equal(g.use('plate', 0, { dropping: true }), false)
  assert.equal(g.hands[0], 'mozzarella')
  action(g, 'plate')
  assert.equal(g.hands[0], 'plate')
  assert.equal(g.loc('mozzarella'), 'home')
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
  const center = v
    .get('mix')
    .center.clone()
    .add(new Vector3(RIM_RADIUS, 0, 0))
  for (let i = 1; i <= 3; i++) {
    sample(center.clone().add(new Vector3(0, 0.098, 0)))
    for (let j = 0; j < 3; j++) sample(center.clone().add(new Vector3(0, 0.061, 0)))
    assert.equal(g.cook.cracked, i)
    assert.equal(g.notice, i + '/3 eggs cracked')
  }
  assert.equal(g.dirty, true)
  assert.equal(g.hands[0], null)
})

test('short taps work around the entire mixing bowl and report the actual shell contact', () => {
  for (let j = 0; j < 16; j++) {
    const g = kitchen('eggs')
    until(g, (g) => g.guide().target === 'mix' && g.hands[0] === 'eggs')
    const { sample } = tracked(g)
    const contact = rimPoint((Math.PI * j) / 8)
    const lip = new Vector3().copy(mounts.mix).add(contact)
    const outside = new Vector3(contact.x, 0, contact.z).normalize().multiplyScalar(0.026)
    sample(
      lip
        .clone()
        .add(outside)
        .add(new Vector3(0, 0.037, 0)),
    )
    sample(lip.clone().add(new Vector3(0, -0.012, 0)))
    assert.equal(g.cook.cracked, 1, 'missed rim section ' + j)
    const hit = g.events.find((e) => e.type === 'crack').crackPoint
    assert.ok(new Vector3().copy(hit).distanceTo(contact) < 1e-6)
  }
})

test('pointer targets follow the visible lip and keep the arrow upper right when the viewer walks around', () => {
  for (const [w, h] of [
    [360, 640],
    [667, 375],
    [1440, 900],
  ]) {
    const bowl = new Group()
    bowl.position.copy(mounts.mix)
    bowl.rotateY(1.34)
    const center = bowl.position.clone().add(new Vector3(0, RIM_HEIGHT, 0))
    const cam = new PerspectiveCamera(63, w / h, 0.02, 42)
    const project = ({ center }) => {
      const v = center.clone().project(cam)
      const distance = cam.position.distanceTo(center)
      return { x: ((1 + v.x) * w) / 2, y: ((1 - v.y) * h) / 2, distance, radius: (0.1 * h) / distance }
    }
    for (const side of [0, 1.6, 3.1, -1.2]) {
      cam.position.copy(center).add(new Vector3(Math.sin(side), 0.75, Math.cos(side)))
      cam.lookAt(center)
      cam.updateMatrixWorld()
      const arrow = project({ center: rimPin(bowl, cam) })
      assert.ok(arrow.x > w / 2 && arrow.y < h / 2)
      for (let i = 0; i < 32; i++) {
        const edge = new Vector3()
          .copy(rimPoint((i * Math.PI) / 16))
          .applyQuaternion(bowl.quaternion)
          .add(bowl.position)
        const { x, y } = project({ center: edge })
        for (const touch of [true, false]) {
          assert.ok(projectedLip(bowl, project, x, y, touch, 2.17)?.tap)
          assert.equal(projectedLip(bowl, project, x, y, touch, 0.8), undefined)
        }
      }
      assert.ok(!projectedLip(bowl, project, w / 2, h / 2, false, 2.17)?.tap)
    }
  }
})

test('air, corners, side swipes, lost tracking, releasing and resting an egg do not crack it', () => {
  const g = kitchen('eggs')
  until(g, (g) => g.guide().target === 'mix' && g.hands[0] === 'eggs')
  const { sample, hand } = tracked(g)
  const at = (x, y, z = 0) => new Vector3().copy(mounts.mix).add(new Vector3(x, RIM_HEIGHT + y, z))
  for (const [x, z] of [
    [0, 0],
    [0.118, 0.118],
    [0.17, 0],
  ]) {
    sample(at(x, 0.1, z))
    sample(at(x, 0, z))
  }
  sample(at(RIM_RADIUS, 0.04))
  sample(at(RIM_RADIUS, 0.015))
  hand.reset()
  sample(at(RIM_RADIUS, 0))
  sample(at(0, -0.002))
  sample(at(RIM_RADIUS, -0.002))
  for (let i = 0; i < 8; i++) sample(at(RIM_RADIUS, i % 2 ? 0.009 : 0))
  assert.equal(g.use('mix', 0, { dropping: true }), false)
  assert.equal(g.cook.cracked, 0)
})

test('egg contact follows the tilted lip in the other hand and ignores an inverted bowl', () => {
  const g = kitchen('eggs')
  until(g, (g) => g.guide().target === 'mix' && g.hands[0] === 'eggs')
  assert.ok(g.grab('mix', 1))
  const { sample, poses } = tracked(g)
  const bowl = poses[1]
  bowl.position.set(-0.33, 1.2, 0.1)
  for (const tilt of [Math.PI, 0.53]) {
    bowl.orientation.setFromAxisAngle(new Vector3(0, 0, 1), tilt)
    for (const lift of [0.032, 0]) {
      const tip = new Vector3(RIM_RADIUS, RIM_HEIGHT + lift, 0)
        .applyQuaternion(bowl.orientation)
        .add(bowl.position)
      sample(tip, bowl.orientation)
    }
    assert.equal(g.cook.cracked, tilt === Math.PI ? 0 : 1)
  }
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
  assert.equal(g.guidedClock, false)
  g.cycleClock()
  assert.equal(g.guidedClock, true)
  assert.equal(g.paceLabel, 'Guided pace')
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

function advance(g, seconds) {
  const pace = g.clockRate
  g.clockRate = 1
  for (let t = 0; t < seconds; t += 0.5) g.tick(Math.min(0.5, seconds - t))
  g.clockRate = pace
}

test('cold sweeps cannot pre-fold eggs and the spatula breaks heat contact', () => {
  const g = kitchen('eggs')
  until(g, (g) => g.loc('eggs') === 'pan')
  action(g, 'spatula')
  for (let i = 0; i < 20; i++) action(g, 'pan')
  assert.equal(g.cook.folds, 0)
  until(g, (g) => g.cook.eggPeak >= 71)
  assert.equal(g.cook.folds, 5)
  assert.equal(g.use('pan'), false)
  assert.match(g.notice, /burner/)
  until(g, (g) => !!g.load.spatula)
  const { egg, burn } = g.cook
  g.dial('left', 1, 3)
  advance(g, 120)
  assert.ok(g.cook.egg < egg)
  assert.equal(g.cook.burn, burn)
  assert.equal(g.use('plate'), false)
  g.dial('left', 1, 0)
  assert.equal(finish(g).score, 100)
})

test('late folds cannot undo a stuck layer, but a prompt shutdown limits damage', () => {
  const g = kitchen('eggs')
  until(g, (g) => g.loc('eggs') === 'pan')
  advance(g, 195)
  assert.ok(g.cook.burn > 5 && g.cook.danger >= 1)
  g.dial('left', 1, 0)
  advance(g, 360)
  const damage = g.cook.burn
  advance(g, 720)
  assert.equal(g.cook.burn, damage)
  assert.ok(g.cook.egg < 40)
  assert.ok(finish(g).score < 80)
  assert.ok(g.faults.folds)
})

test('garlic stops scorching when cool, and a cold burner cools faster than low', () => {
  function neglect(setting) {
    const g = kitchen('soup')
    until(g, (g) => g.cook.garlic >= 30)
    advance(g, 105)
    assert.ok(g.cook.burn > 0)
    g.dial('right', 1, setting)
    advance(g, 130)
    return g
  }
  const off = neglect(0),
    low = neglect(1)
  assert.ok(off.cook.degrees.pot < low.cook.degrees.pot)
  assert.ok(off.cook.burn < low.cook.burn)
  const damage = off.cook.burn
  advance(off, 1800)
  assert.equal(off.cook.burn, damage)
  assert.ok(damage < 100)
})

test('missed soup stirs and water loss matter on every burner setting', () => {
  for (let i = 1; i <= 3; i++) {
    const g = kitchen('soup')
    until(g, (g) => g.cook.boiled)
    g.dial('right', 1, i)
    advance(g, 760)
    assert.ok(g.cook.liquid < 0.92)
    assert.ok(g.cook.burn > 0)
    if (i === 1) {
      assert.equal(g.cook.simmerStirs, 0)
      assert.ok(finish(g).score < 90)
    } else {
      advance(g, 1900)
      assert.equal(g.cook.liquid, 0)
      assert.equal(g.cook.burn, 100)
    }
  }
})

test('contact browns separate steak faces, and basting requires melted butter', () => {
  const g = kitchen('steak')
  until(g, (g) => g.loc('steak') === 'pan')
  advance(g, 199)
  assert.ok(g.cook.char[0] > 0)
  assert.equal(g.cook.char[1], 0)
  action(g, 'sink')
  assert.equal(g.tongsDirty, false)
  action(g, 'pan')
  assert.equal(g.tongsDirty, true)
  until(g, (g) => g.guide().verb === 'Baste' && g.hands[0] === 'spoon')
  action(g, 'pan')
  assert.equal(g.use('pan'), false)
  assert.equal(g.cook.bastes, 1)
  assert.ok(finish(g).score < 100)
  assert.ok(g.cook.peak >= g.cook.check)
})

test('a scorched steak keeps its darker face on top from the last flip through service', () => {
  const g = kitchen('steak')
  until(g, (g) => g.loc('steak') === 'pan')
  // Leave the first side a little too long before doing the rest well.
  advance(g, 228)
  until(g, (g) => g.load.tongs === 'steak')
  const finishAtLift = steakFinish(g.cook)
  assert.equal(finishAtLift.turned, true)
  assert.ok(finishAtLift.faces[0] > finishAtLift.faces[1])
  assert.equal(finishAtLift.glaze, 0)
  finish(g)
  assert.deepEqual(steakFinish(g.cook), finishAtLift)
})

test('the oven retains heat after switch-off and the timer does not override a cooked fillet', () => {
  const g = kitchen('salmon')
  until(g, (g) => g.hands[0] === 'sheet' && g.open.oven)
  g.setTimer(720)
  action(g, 'oven', 'oven')
  assert.equal(g.cook.ovenTime, true)
  g.setTimer(0)
  assert.equal(g.cook.ovenTime, false)
  advance(g, 745)
  assert.ok(g.cook.core >= 63)
  assert.equal(g.guide().target, 'oven')
  g.dial('dial', 1, 0)
  const core = g.cook.core
  advance(g, 12)
  assert.ok(g.cook.core > core)
  action(g, 'oven', 'mitt', 'sheet')
  assert.notEqual(g.guide().target, 'dial')
  const burn = g.cook.burn
  advance(g, 15)
  assert.equal(g.cook.burn, burn)
  assert.ok(finish(g).score < 100)
})

for (const [id, ready, dial, duration] of [
  ['eggs', (g) => g.loc('eggs') === 'pan', 'left', 340],
  ['steak', (g) => g.loc('steak') === 'pan', 'left', 465],
  ['soup', (g) => g.loc('tomato') === 'pot', 'right', 490],
  ['salmon', (g) => g.cook.ovenTime, 'dial', 1650],
]) {
  test(id + ' can be ruined, cannot be served, and retries with a fresh batch', () => {
    const g = kitchen(id)
    g.records[id] = 95
    until(g, ready)
    g.dial(dial, 1, dial === 'dial' ? 4 : 3)
    advance(g, duration)
    assert.equal(g.cook.burn, 100)
    assert.equal(g.cook.danger, 3)
    assert.equal(g.canServe, false)
    assert.equal(g.use('bell'), false)
    assert.equal(g.guide().setting, 0)
    next(g)
    assert.ok(g.guide().discard)
    next(g)
    assert.deepEqual([g.completed.stars, g.completed.score, g.records[id]], [0, 0, 95])
    assert.ok(!g.events.some((e) => e.type === 'serve'))
    g.start(g.index)
    assert.equal(g.cook.burn, 0)
    assert.equal(g.cook.alert, '')
    assert.equal(finish(g).score, 100)
  })
}

test('a tray is held by one hand or baked, never both, and an oven mitt stays on', () => {
  const g = kitchen('salmon')
  until(g, (g) => g.hands[0] === 'sheet' && g.open.oven)
  assert.ok(g.grab('mitt', 1))
  assert.equal(g.use('sheet', 1), false)
  assert.equal(g.loc('sheet'), 'hand0')
  g.putBack(1)
  action(g, 'oven', 'oven')
  assert.equal(g.loc('sheet'), 'oven')
  assert.equal(g.hands[0], null)
  advance(g, 40)
  action(g, 'oven', 'mitt', 'sheet')
  assert.ok(g.grab('sheet', 0))
  assert.equal(g.loc('mitt'), 'sheet')
  assert.equal(g.grab('mitt', 1), false)
  g.putBack(0)
  assert.equal(g.loc('mitt'), 'home')
  assert.equal(finish(g).score, 100)
})

test('a handwash frees both hands and raw egg contact blocks shared controls', () => {
  const g = kitchen('eggs')
  until(g, (g) => g.hands[0] === 'eggs' && !g.open.fridge)
  g.grab('tongs', 1)
  action(g, 'mix')
  assert.ok(g.dirty)
  for (const id of ['drawer', 'fridge', 'oven', 'dial', 'left', 'right', 'chives'])
    assert.equal(g.use(id, 1), false)
  action(g, 'mix', 'mix')
  assert.ok(g.use('soap', 1))
  assert.deepEqual(g.hands, [null, null])
  assert.equal(g.use('left'), false)
  assert.ok(g.dirty)
  advance(g, 20)
  assert.ok(!g.dirty)
  assert.equal(finish(g).score, 100)
})

test('dropping misses do not exchange tools and a returned portion cannot overlap another', () => {
  const g = kitchen('soup')
  action(g, 'onion')
  assert.equal(g.use('plate', 0, { dropping: true }), false)
  assert.equal(g.hands[0], 'onion')
  action(g, 'board')
  assert.ok(g.grab('onion', 1))
  action(g, 'garlic', 'board', 'tomato', 'sink', 'board', 'lemon', 'sink', 'board')
  g.putBack(1)
  const board = Object.values(g.items).filter((v) => v.place === 'board')
  assert.equal(board.length, 3)
  assert.equal(new Set(board.map((v) => v.slot)).size, 3)
  assert.equal(g.loc('onion'), 'prepMat')
  assert.equal(finish(g).score, 100)
})

const yaw = (angle) => new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), angle)
const roll = (angle) => new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), angle)
const pitch = (angle) => new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), angle)
function cuttingBoard(lesson, id) {
  const g = kitchen(lesson)
  until(g, (g) => g.guide().target === id && g.loc(id) === 'board' && g.hands[0] === 'knife')
  g.handsOn = true
  const rig = tracked(g)
  function stroke({ h = 0.128, y = 0.003, z = 0, q = new Quaternion(), dt = 0.1 } = {}) {
    const at = cutPoint(g, id)
    const point = new Vector3(at.x, BOARD + h, at.z + z)
    rig.sample(point, q, dt)
    point.y = BOARD + y
    rig.sample(point, q, dt)
    return g.items[id].cuts
  }
  return { g, stroke, ...rig }
}

test('the heel, middle and curved tip of a visible knife can all cut the indicated food', () => {
  const { g, stroke } = cuttingBoard('caprese', 'tomato')
  assert.equal(stroke({ z: -0.121 }), 1)
  assert.equal(stroke(), 2)
  assert.equal(stroke({ z: 0.121, y: -0.012 }), 3)
  assert.ok(g.chopped('tomato'))
  assert.equal(g.faults.cut, undefined)
  const soup = cuttingBoard('soup', 'tomato')
  const neighbor = soup.g.items.onion.cuts
  assert.equal(soup.stroke({ z: -0.121 }), 1)
  assert.equal(soup.g.items.onion.cuts, neighbor)
})
test('knife contact follows a turned ingredient and rejects stabs, the spine and hovering', () => {
  const { g, stroke } = cuttingBoard('caprese', 'tomato')
  for (const q of [roll(Math.PI), roll(Math.PI / 2), yaw(Math.PI / 2), pitch(-1.1)])
    assert.equal(stroke({ q }), 0)
  for (const p of [{ y: 0.031 }, { y: -0.09 }, { z: 0.15 }, { y: NaN }]) assert.equal(stroke(p), 0)
  g.turn('tomato', Math.PI * 0.5)
  assert.equal(stroke(), 0)
  assert.equal(stroke({ q: yaw(Math.PI * 0.5) }), 1)
  assert.equal(stroke({ q: yaw(Math.PI * 0.5), dt: 0.01 }), 1)
})
test('low herbs allow a short chop but garlic for the steak needs a flat press', () => {
  const herbs = cuttingBoard('eggs', 'chives')
  assert.equal(herbs.stroke({ h: 0.054, y: 0.028 }), 0)
  assert.equal(herbs.stroke({ h: 0.054, y: 0.004 }), 1)
  const clove = cuttingBoard('steak', 'garlic')
  assert.equal(clove.stroke(), 0)
  assert.equal(clove.stroke({ q: roll(Math.PI / 2), h: 0.058, y: 0.008 }), 1)
})
test('a knife set down by the board rests fully on the marble and can be re-gripped by its handle', () => {
  const g = kitchen('caprese')
  const { hand, v, sample } = tracked(g)
  hand.gripStart(v.get('knife').center.clone(), new Quaternion())
  sample(new Vector3(0.07, BOARD + 0.025, 0.475 - 0.094))
  const landing = hand.preview()
  assert.equal(landing.target, 'surface')
  hand.release()
  const item = g.items.knife
  assert.deepEqual(item.loose, landing.point)
  assert.equal(item.yaw, landing.yaw)
  assert.equal(g.hands[0], null)
  assert.equal(item.place, 'loose')
  assert.equal(item.yaw, Math.PI / 2)
  assert.ok(item.loose.z - 0.03 > mounts.board.z + mounts.board.d / 2)
  for (const x of [-0.217, 0.162]) assert.ok(surfacePoint({ x: item.loose.x + x, z: item.loose.z + 0.03 }))
  g.turn('knife', Math.PI / 2)
  assert.equal(item.yaw, Math.PI / 2)
  const handle = new Vector3(item.loose.x + 0.146, item.loose.y + 0.017, item.loose.z)
  assert.equal(v.near(handle, 0.03).id, 'knife')
  assert.equal(v.raycast(new Ray(handle.clone().setY(1.36), new Vector3(0, -1, 0))).id, 'knife')
  hand.gripStart(handle, new Quaternion())
  assert.equal(g.hands[0], 'knife')
  g.turn('knife', Math.PI / 2)
  hand.release(true)
  assert.equal(item.place, 'loose')
  assert.equal(item.yaw, Math.PI / 2)
})
test('a bowl released just beyond a counter edge settles on its predicted footprint, clear of other items', () => {
  const g = kitchen('caprese')
  const { v, hand, poses } = tracked(g)
  hand.gripStart(v.get('mix').center.clone(), new Quaternion())
  assert.equal(g.hands[0], 'mix')
  const point = poses[0].position.set(-3.415, COUNTER + 0.31, 0)
  const plan = hand.preview()
  assert.equal(plan.target, 'surface')
  assert.equal(plan.shape.round, true)
  assert.ok(plan.point.x + plan.shape.w / 2 <= -3.49)
  const aim = new Ray(point.clone().setY(1.5), new Vector3(0, -1, 0))
  assert.deepEqual(rayPlan(g, v, 0, v.raycast(aim), 2.17), plan)
  hand.release()
  assert.equal(g.loc('mix'), 'loose')
  assert.deepEqual(g.items.mix.loose, plan.point)
  assert.equal(hand.preview(), undefined)
  action(g, 'salt')
  v.refresh()
  const nextToBowl = counterPlan(g, v, 0, plan.point)
  assert.ok(nextToBowl)
  assert.ok(Math.hypot(nextToBowl.center.x - plan.center.x, nextToBowl.center.z - plan.center.z) >= 0.17)
  assert.equal(rayPlan(g, v, 0, { id: 'surface', distance: 3.4, point: plan.point }, 2.17), undefined)
  for (const p of [
    { x: -1.1, z: 0.1 },
    { x: -3.31, z: 0 },
    { x: -3.8, z: 0, y: 1.6 },
  ])
    assert.equal(counterPlan(g, v, 0, { y: COUNTER, ...p }), undefined)
})
test('a release beside the plate fits the shaker on the ledge without seasoning the dish', () => {
  const g = kitchen('caprese')
  const { v, hand, poses } = tracked(g)
  hand.gripStart(v.get('salt').center.clone(), new Quaternion())
  assert.equal(g.hands[0], 'salt')
  const plate = mounts.plate
  poses[0].position.set(plate.x, COUNTER + 0.09, plate.z)
  assert.equal(hand.preview(), undefined)
  poses[0].position.z += plate.d / 2 + 0.02
  const plan = hand.preview()
  assert.equal(plan.target, 'surface')
  assert.ok(plan.center.z - plan.shape.d / 2 > plate.z + plate.d / 2)
  assert.ok(plan.center.z + plan.shape.d / 2 <= 0.52)
  hand.release()
  assert.equal(g.loc('salt'), 'loose')
  assert.deepEqual(g.items.salt.loose, plan.point)
  assert.equal(g.cook.salt, 0)
})
test('green slots match two-handed board and tray releases and never mutate the recipe while hovering', () => {
  const g = kitchen('soup')
  action(g, 'onion', 'board', 'garlic')
  const first = transferPlan(g, 0, 'onion')
  assert.equal(first.target, 'board')
  assert.ok(g.grab('tomato', 1))
  assert.ok(g.use('sink', 1))
  assert.ok(g.use('board', 1, { dropping: true }))
  const before = JSON.stringify(g)
  const plan = transferPlan(g, 0, 'board')
  assert.notDeepEqual(plan.center, first.center)
  assert.equal(JSON.stringify(g), before)
  assert.ok(g.use(plan.target, 0, { dropping: true }))
  assert.deepEqual(positionOf(g, 'garlic'), plan.center)
  action(g, 'lemon')
  const tray = transferPlan(g, 0, 'prepMat')
  assert.equal(tray.target, 'prepMat')
  assert.ok(g.use(tray.target, 0, { dropping: true }))
  assert.deepEqual(positionOf(g, 'lemon'), tray.center)
  action(g, 'basil', 'prepMat', 'fridge', 'butter', 'prepMat', 'chives', 'prepMat', 'mozzarella')
  assert.equal(transferPlan(g, 0, 'prepMat'), undefined)
  assert.equal(transferPlan(g, 0, 'board'), undefined)
})
test('placement predictions obey hygiene, heat, vessel and tool rules in all five recipes', () => {
  for (const recipe of RECIPES) {
    const g = kitchen(recipe.id)
    const seen = new Set()
    for (let j = 0; j < 180 && !g.completed; j++) {
      const { target, with: held } = g.guide()
      if (held && g.hands[0] === held) {
        const before = JSON.stringify(g)
        const plan = transferPlan(g, 0, target)
        assert.equal(JSON.stringify(g), before, recipe.id + ' / ' + target)
        if (plan) seen.add(plan.target)
        if (['knife', 'whisk', 'ladle', 'eggs', 'oil', 'spoon', 'probe', 'stock'].includes(held))
          assert.equal(plan, undefined)
        if (['steak', 'salmon', 'eggs'].includes(held) || g.dirty || g.load[held])
          assert.equal(counterPlan(g, targets(g), 0, { x: -3.8, y: 1.02, z: 0 }), undefined)
      }
      next(g)
    }
    assert.equal(g.completed.score, 100)
    assert.ok(seen.has('board') && seen.has('counter'), recipe.id + ' ' + [...seen])
    if (recipe.id === 'soup') assert.ok(seen.has('pot') && seen.has('rearPot'))
    if (recipe.id === 'steak') assert.ok(seen.has('rest') && seen.has('pan'))
    if (recipe.id === 'salmon') assert.ok(seen.has('sheet') && seen.has('oven'))
  }
})
test('loose tools follow the wrist in open space and cannot be laid across the sink or under the board', () => {
  const g = kitchen('caprese')
  action(g, 'knife')
  assert.equal(g.placeLoose(0, surfacePoint({ x: -0.1, z: 0.23 })), false)
  assert.equal(g.hands[0], 'knife')
  assert.ok(g.placeLoose(0, surfacePoint({ x: -0.956, z: 0.4 })))
  assert.equal(g.items.knife.yaw, Math.PI / 2)
  assert.ok(g.items.knife.loose.z - 0.03 >= 0.38)
  const { hand, v, sample } = tracked(g)
  hand.gripStart(v.get('knife').center.clone(), new Quaternion())
  const angle = 0.72
  sample(new Vector3(-3.8, 1.037, 0), yaw(angle))
  hand.release()
  assert.equal(g.loc('knife'), 'loose')
  assert.ok(Math.abs(g.items.knife.yaw - angle) < 1e-6)
  assert.ok(g.items.knife.loose.x < -3.49)
})
test('a transient tracking gap preserves release but cannot draw a knife stroke', () => {
  const g = kitchen('caprese')
  until(g, (g) => g.guide().target === 'knife')
  const { v, hand, sample } = tracked(g)
  hand.gripStart(v.get('knife').center.clone(), new Quaternion())
  assert.equal(g.hands[0], 'knife')
  const at = cutPoint(g, 'tomato')
  sample(new Vector3(at.x, BOARD + 0.13, at.z))
  hand.reset(true)
  sample(new Vector3(at.x, BOARD + 0.004, at.z))
  assert.equal(g.items.tomato.cuts, 0)
  hand.release()
  assert.equal(g.hands[0], null)
  assert.ok(!g.loc('knife').startsWith('hand'))
})
test('wrist turns use the local grip axis and a carried dish keeps its orientation on pickup', () => {
  const g = kitchen('caprese')
  const { hand, v } = tracked(g)
  const p = v.get('left').center.clone(),
    q = yaw(Math.PI / 2)
  hand.gripStart(p, q)
  hand.sample(1)
  hand.dragControl(p, q.clone().multiply(roll(-0.5)))
  assert.equal(g.cook.heat.left, 1)
  hand.release()
  for (const id of ['plate', 'mix', 'sheet']) {
    const item = g.items[id],
      pose = heldPose()
    item.yaw = 0.23
    poseGrip(pose, id, p, q, 1, item)
    assert.ok(Math.abs(pose.orientation.angleTo(yaw(0.23))) < 1e-6)
    poseGrip(pose, id, p, yaw(Math.PI), 1, item)
    assert.ok(Math.abs(item.yaw - Math.PI / 2 - 0.23) < 1e-6)
  }
})
test('a second hand can whisk in a raised, upright bowl but not an inverted one', () => {
  const g = kitchen('eggs')
  until(g, (g) => g.hands[0] === 'whisk')
  assert.ok(g.grab('mix', 1))
  const { sample, poses } = tracked(g)
  const bowl = poses[1]
  bowl.position.set(0.61, 1.2, 0.05)
  function circles() {
    for (let i = 0; i < 32; i++)
      sample(
        bowl.position.clone().add(new Vector3(0.067 * Math.cos(i * 0.22), 0.086, 0.067 * Math.sin(i * 0.22))),
      )
  }
  bowl.orientation.copy(roll(Math.PI))
  circles()
  assert.equal(g.cook.whisk, 0)
  bowl.orientation.copy(yaw(0.8))
  circles()
  assert.ok(g.cook.whisk >= 2)
})
test('straight tracking jitter never stirs while long strokes starting at the center fold', () => {
  const sweep = new Sweep()
  for (let i = 0; i < 150; i++) assert.ok(!sweep.sample(0.6 + (-1) ** i * 0.035, 0.09, i / 72))
  sweep.reset()
  let hits = 0
  for (let i = 0; i <= 90; i++) if (sweep.sample(0.68 * Math.sin((i * Math.PI) / 30), 0, i / 72)) hits++
  assert.ok(hits >= 2)
  const tilt = new Tilt()
  tilt.sample(0.09, 1)
  assert.equal(tilt.sample(NaN, 2), 0)
  assert.equal(tilt.sample(0.05, 2.1), 0)
})
test('a lifted steak needs real roll, not just a change of heading or a touch', () => {
  const g = kitchen('steak')
  until(g, (g) => g.guide().gesture === 'flip' && g.hands[0] === 'tongs')
  const { sample, v } = tracked(g),
    pan = v.get('pan').center
  const incline = pitch(-0.86)
  sample(pan, incline)
  for (let i = 0; i < 10; i++) sample(pan, yaw(0.14 * i).multiply(incline))
  assert.equal(g.cook.face, 0)
  const lift = pan.clone().add(new Vector3(0, 0.11, 0))
  sample(lift, yaw(1.26).multiply(incline).multiply(roll(1.62)))
  assert.equal(g.cook.face, 1)
  assert.equal(g.tongsDirty, true)
})

test('a tilted ladle can return soup to the pot, spill it on the way, and pour two fresh scoops', () => {
  const g = kitchen('soup')
  until(g, (g) => g.hands[0] === 'ladle')
  const { sample, v, poses } = tracked(g)
  const pot = v.get('pot').center.clone()
  pot.y = mounts.pot.y + 0.067
  const plate = v.get('plate').center.clone()
  plate.y += 0.117
  const volume = g.cook.liquid
  function dip() {
    // Tilt the cup slightly and still keep it upright enough to fill.
    sample(pot, roll(0.78), 0.25)
    assert.equal(g.load.ladle, 'soup')
  }
  function spill(at) {
    sample(at, roll(Math.PI / 2), 0.05)
    sample(at, roll(Math.PI / 2), 0.33)
    assert.equal(g.load.ladle, '')
  }
  dip()
  spill(pot)
  assert.equal(g.faults.spill, undefined)
  assert.equal(g.cook.liquid, volume)
  dip()
  spill(new Vector3(0.4, 1.4, -1.5))
  assert.ok(g.faults.spill)
  assert.ok(g.cook.liquid < volume)
  for (let n = 1; n <= 2; n++) {
    dip()
    sample(plate, roll(1.6), 0.11)
    sample(plate, roll(1.6), 0.25)
    assert.ok(poses[0].flow > 0 && poses[0].flow < 1)
    assert.equal(poses[0].flowTarget, 'plate')
    sample(plate, roll(1.6), 0.25)
    assert.equal(g.cook.plate.soup, n)
    assert.equal(g.load.ladle, '')
  }
  const result = finish(g)
  assert.equal(result.score, 93)
})
test('hand movement earns only one sweep per simmer interval, even when starting late', () => {
  const g = kitchen('soup')
  until(g, (g) => g.cook.boiled && g.cook.heat.right === 1)
  advance(g, 325)
  if (!g.held('spoon')) action(g, 'spoon')
  action(g, 'pot', 'pot', 'pot')
  assert.equal(g.cook.simmerStirs, 1)
  assert.equal(g.guide().wait, true)
  until(g, (g) => g.cook.simmer >= 600)
  action(g, 'pot')
  assert.equal(g.cook.simmerStirs, 2)
  finish(g)
  assert.ok(g.faults.simmer)
})
test('the low-broth alert and the guide agree on shutting off, replenishing and reheating', () => {
  const g = kitchen('soup')
  until(g, (g) => g.cook.boiled)
  advance(g, 630)
  const c = g.cook
  assert.ok(c.liquid > 0.26 && c.liquid < 0.4)
  assert.match(c.alert, /Turn off/)
  assert.equal(g.guide().target, 'right')
  assert.equal(g.guide().setting, 0)
  if (!g.held('stock')) action(g, 'stock')
  assert.equal(g.use('pot'), false)
  action(g, 'right')
  assert.equal(c.heat.right, 0)
  assert.equal(g.guide().target, 'pot')
  const temperature = c.degrees.pot
  action(g, 'pot')
  assert.ok(c.liquid > 0.75 && c.degrees.pot < temperature)
  assert.equal(g.guide().setting, 1)
  assert.ok(g.faults.liquid)
  assert.equal(g.faults.stock, undefined)
  assert.ok(finish(g).score > 0)
})
test('an almost dry soup does not scorch on a cold stove and cannot fill a bowl', () => {
  const g = kitchen('soup')
  until(g, (g) => g.hands[0] === 'ladle')
  g.cook.liquid = 0.042
  g.cook.degrees.pot = 24
  const damage = g.cook.burn
  advance(g, 400)
  assert.equal(g.cook.burn, damage)
  assert.equal(g.use('pot'), false)
  assert.equal(g.load.ladle, '')
  assert.equal(g.guide().target, 'stock')
  assert.ok(finish(g).score > 0)
})
test('a burner can be cut immediately when ready, even with a quick wrist movement', () => {
  const g = kitchen('eggs')
  until(g, (g) => g.cook.eggPeak >= 71)
  assert.equal(g.guide().setting, 0)
  assert.equal(g.cook.heat.left, 1)
  action(g, 'left')
  assert.equal(g.cook.heat.left, 0)
  for (let j = 0; j < 5; j++) g.use('left', 0, { tuning: true })
  assert.equal(g.cook.heat.left, 3)
  for (let j = 0; j < 5; j++) g.use('left', 0, { tuning: true, reverse: true })
  assert.equal(g.cook.heat.left, 0)
  assert.equal(finish(g).score, 100)
})
test('a ruined pan can always be shut off and discarded even with raw hands', () => {
  const g = kitchen('eggs')
  until(g, (g) => g.cook.cracked === 1)
  g.cook.heat.left = 3
  g.items.butter.place = 'pan'
  advance(g, 400)
  assert.ok(g.dirty)
  assert.equal(g.cook.burn, 100)
  assert.equal(g.guide().target, 'left')
  action(g, 'left', 'pan')
  assert.ok(g.completed.failed)
  assert.equal(g.completed.stars, 0)
  assert.equal(g.records.eggs, undefined)
  g.start(1)
  assert.equal(g.cook.burn, 0)
  assert.equal(g.dirty, false)
  assert.equal(finish(g).score, 100)
})
test('a washed set of tongs becomes dirty again when it turns a raw face', () => {
  const g = kitchen('steak')
  until(g, (g) => g.loc('steak') === 'pan')
  assert.ok(g.tongsDirty)
  action(g, 'soap')
  assert.equal(g.tongsDirty, false)
  assert.equal(g.washing, 0)
  until(g, (g) => g.guide().gesture === 'flip')
  action(g, 'pan')
  assert.equal(g.tongsDirty, true)
  g.putBack(0)
  assert.equal(g.loc('tongs'), 'loose')
  assert.equal(g.stationOf('tongs'), 'sink')
  assert.equal(finish(g).score, 100)
})
test('a second reading after cooling does not erase the measured cooking temperature', () => {
  const g = kitchen('salmon')
  until(g, (g) => g.cook.check >= 63)
  const checked = g.cook.check
  g.dial('dial', 1, 0)
  action(g, 'soap')
  advance(g, 600)
  assert.ok(g.cook.core < 63)
  action(g, 'sheet')
  assert.equal(g.cook.lastReading, g.cook.core)
  assert.equal(g.cook.check, checked)
  assert.match(g.notice, /Cooling/)
  assert.ok(!g.guide().text.includes('200°C'))
  assert.ok(finish(g).score > 0)
})
test('opening the door to load a warmed oven leaves time to reach for the tray', () => {
  const g = kitchen('salmon')
  until(g, (g) => g.hands[0] === 'sheet' && g.open.oven)
  advance(g, 68)
  assert.ok(g.cook.degrees.oven < 170)
  assert.equal(g.guide().target, 'oven')
  action(g, 'oven', 'oven')
  assert.equal(g.loc('sheet'), 'oven')
  advance(g, 192)
  assert.equal(g.guide().target, 'ovenTimer')
  assert.ok(g.timerPreset() < 600)
  g.setTimer(g.timerPreset())
  assert.equal(g.cook.ovenTime, true)
  assert.ok(finish(g).score >= 90)
})
test('a hand holding food cannot use soap to discard a serving or clean a tray in the oven', () => {
  const g = kitchen('salmon')
  until(g, (g) => g.loc('sheet') === 'oven')
  assert.ok(g.grab('salt'))
  const salt = g.cook.salt
  assert.equal(g.use('sheet', 0, { explicitPour: true }), false)
  assert.equal(g.cook.salt, salt)
  until(g, (g) => g.load.spatula === 'salmon')
  assert.equal(g.use('soap'), false)
  assert.equal(g.load.spatula, 'salmon')
  assert.equal(g.washing, 0)
  assert.equal(finish(g).score, 100)
})

test('level wrist turns preserve the bowl while prolonged tipping loses one replaceable serving', () => {
  const g = kitchen('soup')
  until(g, (g) => g.cook.plate.soup === 2)
  action(g, 'plate')
  const { sample } = tracked(g)
  const point = new Vector3(0.1, 1.27, 0.33)
  for (let i = 0; i < 24; i++) sample(point, yaw(0.29 * i), 0.08)
  assert.equal(g.cook.plate.soup, 2)
  sample(point, roll(0.66), 0.1)
  sample(point, roll(0.66), 0.19)
  sample(point, roll(0.1), 0.1)
  assert.equal(g.cook.plate.soup, 2)
  const liquid = g.cook.liquid
  for (let i = 0; i < 14; i++) sample(point, roll(0.66), 0.071)
  assert.equal(g.cook.plate.soup, 1)
  assert.equal(g.events.filter((e) => e.type === 'spill').length, 1)
  assert.ok(g.cook.liquid < liquid)
  assert.equal(g.guide().target, 'ladle')
  g.putBack(0)
  assert.equal(finish(g).score, 93)
})
test('bowl surface responds to tilt, damps to rest and ignores teleport jumps', async () => {
  const { bowlSurface } = await import('../games/cooking/liquid.js')
  const update = bowlSurface()
  const bowl = new Group(),
    broth = new Group()
  bowl.quaternion.copy(roll(0.105))
  for (let n = 0; n < 150; n++) update(bowl, broth, 2, true, 1 / 72)
  assert.ok(Math.abs(broth.quaternion.z + 0.052) < 0.002)
  bowl.quaternion.identity()
  for (let n = 0; n < 150; n++) update(bowl, broth, 2, true, 1 / 72)
  assert.ok(Math.abs(broth.quaternion.z) < 0.002)
  bowl.position.x += 4
  update(bowl, broth, 2, true, 1 / 72)
  assert.ok(Math.abs(broth.quaternion.z) < 0.002)
  update(bowl, broth, 2, false, 1 / 72)
  assert.ok(broth.quaternion.equals(new Quaternion()))
})

test('the guide cools a smoking skillet before asking for eggs and the batch can recover', () => {
  const g = kitchen('eggs')
  until(g, (g) => g.loc('butter') === 'pan')
  g.dial('left', 1, 3)
  advance(g, 130)
  assert.ok(g.cook.degrees.pan > 200)
  assert.equal(g.guide().setting, 0)
  g.dial('left', 1, 1)
  assert.equal(g.guide().setting, 0)
  action(g, 'left')
  assert.ok(g.guide().wait)
  until(g, (g) => g.guide().target === 'mix')
  assert.ok(g.cook.degrees.pan < 120)
  const result = finish(g)
  assert.ok(!result.failed && result.score < 50)
})
test('urgent advice to save garlic and drying tomatoes can be acted on immediately', () => {
  const g = kitchen('soup')
  until(g, (g) => g.loc('garlic') === 'pot')
  advance(g, 125)
  assert.match(g.cook.alert, /Add tomatoes/)
  assert.equal(g.guide().target, 'tomato')
  action(g, 'tomato', 'pot')
  assert.ok(g.faults.garlic)
  g.dial('right', 1, 3)
  advance(g, 130)
  g.dial('right', 1, 2)
  action(g, 'spoon', 'pot', 'pot')
  advance(g, 0.5)
  assert.ok(g.cook.tomato < 180)
  assert.match(g.cook.alert, /Add stock/)
  assert.equal(g.guide().target, 'stock')
  action(g, 'stock', 'pot')
  assert.ok(g.cook.stock)
  assert.ok(!finish(g).failed)
})
test('the guide cools overheated oil and flips an overdone face before relighting', () => {
  const g = kitchen('steak')
  until(g, (g) => g.cook.oil === 1)
  advance(g, 240)
  assert.ok(g.cook.degrees.pan > 211)
  assert.equal(g.guide().setting, 2)
  g.dial('left', 1, 2)
  assert.ok(g.guide().wait)
  until(g, (g) => g.loc('steak') === 'pan')
  assert.ok(g.cook.degrees.pan < 205)
  g.dial('left', 1, 3)
  while (g.cook.sear[0] < 195) advance(g, 1)
  g.dial('left', 1, 0)
  assert.equal(g.guide().gesture, 'flip')
  action(g, 'pan')
  assert.equal(g.cook.face, 1)
  assert.equal(g.guide().setting, 3)
  assert.ok(!finish(g).failed)
})

test('a flat knife can press down from a clove at any board rotation, on either face', () => {
  for (const degrees of [0, 15, 45, 90, 120, 180])
    for (const face of [-1, 1]) {
      const { g, sample } = cuttingBoard('steak', 'garlic')
      g.turn('garlic', (degrees * Math.PI) / 180)
      const at = cutPoint(g, 'garlic'),
        q = roll((face * Math.PI) / 2)
      for (const miss of [0.12, 0]) {
        for (let i = 0; i <= 10; i++)
          sample(new Vector3(at.x + miss, BOARD + 0.022 - (0.017 * i) / 10, at.z), q, 0.025)
        assert.equal(g.items.garlic.cuts, miss ? 0 : 1, 'orientation ' + degrees + ' face ' + face)
      }
    }
})

test('a turned tray catches a release at its long end and misses outside its short side', () => {
  for (const [x, z, hit] of [
    [0, 0.24, true],
    [0.24, 0, false],
    [-0.24, 0, false],
    [0, -0.24, true],
  ]) {
    const g = kitchen('salmon')
    Object.assign(g.items.asparagus, { clean: true, cuts: 1, place: 'board', slot: 0 })
    g.turn('sheet', Math.PI / 2)
    const { v, hand, poses } = tracked(g)
    hand.gripStart(v.get('asparagus').center.clone(), new Quaternion())
    assert.equal(g.hands[0], 'asparagus')
    poses[0].position.copy(v.get('sheet').center).add(new Vector3(x, 0.05, z))
    hand.release()
    assert.equal(g.loc('asparagus') === 'sheet', hit)
    assert.equal(g.hands[0], null)
  }
})

test('release wins over a stale gamepad or squeeze signal and cannot retrigger a pickup', () => {
  for (const [pad, event] of [
    [true, false],
    [false, true],
    [false, false],
  ]) {
    let last = buttonState(false, undefined)
    last = buttonState(true, true, last)
    assert.equal(last.down, true)
    for (let i = 0; i < 3; i++) {
      last = buttonState(pad, event, last)
      assert.equal(last.down, false)
    }
    last = buttonState(false, false, last)
    assert.equal(buttonState(true, true, last).down, true)
  }
  for (const [pad, event] of [
    [true, undefined],
    [undefined, true],
  ]) {
    const start = buttonState(pad, event)
    assert.ok(start.down)
    assert.equal(buttonState(pad && false, event && false, start).down, false)
  }
})

test('hands-on tongs must dip into meat even when the ray lands on the steak above its tray', () => {
  const g = kitchen('steak')
  until(g, (g) => g.guide().target === 'rest' && g.hands[0] === 'tongs')
  const app = controls(g, targets(g))
  for (const id of ['steak', 'rest']) {
    assert.equal(gestureFor(g, id), 'dip')
    assert.equal(app.use(id), false)
    assert.equal(g.load.tongs, '')
  }
  assert.ok(app.use('steak', 0, { physical: true }))
  assert.equal(g.load.tongs, 'raw')
})

test('a drop never probes or seasons a finished vessel during a pickup prompt', () => {
  for (const [lesson, vessel, tool, kind] of [
    ['salmon', 'sheet', 'probe', 'probe'],
    ['caprese', 'plate', 'salt', 'pour'],
  ]) {
    const g = kitchen(lesson)
    until(g, (g) => g.guide().target === vessel && g.guide().pickup)
    if (tool === 'probe') g.door('drawer', true)
    if (g.hands[0] !== tool) assert.ok(g.grab(tool, 0))
    const app = controls(g, targets(g))
    assert.equal(gestureFor(g, vessel), undefined)
    assert.equal(gestureFor(g, vessel, 0, { dropping: true }), kind)
    assert.equal(app.use(vessel, 0, { dropping: true }), false)
    assert.equal(g.probeDirty, false)
    assert.equal(g.cook.salt, 1)
    assert.equal(g.hands[0], tool)
    assert.ok(app.use(vessel))
    assert.equal(g.hands[0], vessel)
  }
})

test('switching from a seasoning to the steak in the fridge or a ready tray does not pour', () => {
  const g = kitchen('steak')
  action(g, 'fridge', 'salt')
  assert.ok(controls(g, targets(g)).use('steak'))
  assert.equal(g.hands[0], 'steak')
  const f = kitchen('salmon')
  until(f, (g) => g.loc('lemon') === 'sheet' && g.cook.pepper && g.cook.salt && g.cook.oil)
  if (f.hands[0] !== 'pepper') assert.ok(f.grab('pepper', 0))
  assert.ok(controls(f, targets(f)).use('sheet'))
  assert.equal(f.hands[0], 'sheet')
  assert.equal(f.cook.pepper, 1)
})

test('a slow press stopping at 12 mm compresses garlic, hovering at 15 mm does not', () => {
  const { g, sample } = cuttingBoard('steak', 'garlic')
  const at = cutPoint(g, 'garlic'),
    q = roll(Math.PI / 2)
  for (let i = 0; i <= 10; i++) {
    sample(new Vector3(at.x, BOARD + 0.022 - 0.001 * i, at.z + 0.05), q, 0.063)
    if (i <= 7) assert.equal(g.items.garlic.cuts, 0)
  }
  assert.ok(g.chopped('garlic'))
})
test('stirring follows the stroke, coasts and settles without spinning on a straight fold', async () => {
  const { stirredContents } = await import('../games/cooking/liquid.js')
  const object = new Group(),
    flow = stirredContents(object, 3.4)
  for (const dir of [1, -1]) {
    flow.reset()
    for (let n = 0; n < 50; n++) {
      flow.touch(dir * 0.7 * Math.sin(0.09 * n), 0.7 * Math.cos(0.09 * n))
      flow.step(1 / 72)
    }
    const angle = object.rotation.y
    assert.ok(dir * angle > 1)
    for (let i = 0; i < 180; i++) flow.step(1 / 72)
    const settled = object.rotation.y
    assert.ok(dir * (settled - angle) > 0.2)
    flow.step(0.05)
    assert.ok(Math.abs(object.rotation.y - settled) < 0.001)
  }
  flow.reset()
  for (let i = -8; i <= 8; i++) {
    flow.touch(i / 10, 0)
    flow.step(1 / 72)
  }
  assert.equal(object.rotation.y, 0)
  assert.ok(object.position.x > 0 && object.position.x <= 0.007)
  flow.step(1 / 72)
  flow.touch(0, 0.9)
  flow.step(1 / 72)
  assert.equal(object.rotation.y, 0)
})

test('tapping sliced tomato with mozzarella in hand uses the next free board slot', () => {
  const g = kitchen('caprese')
  until(g, (g) => g.guide().target === 'board' && g.hands[0] === 'mozzarella')
  assert.equal(g.open.fridge, false)
  const cuts = g.items.tomato.cuts
  assert.ok(cuts > 0)
  action(g, 'tomato')
  assert.equal(g.loc('mozzarella'), 'board')
  assert.equal(g.loc('tomato'), 'board')
  assert.notEqual(g.items.tomato.slot, g.items.mozzarella.slot)
  assert.equal(g.items.tomato.cuts, cuts)
  assert.equal(g.open.fridge, false)
  assert.equal(finish(g).score, 100)
})
