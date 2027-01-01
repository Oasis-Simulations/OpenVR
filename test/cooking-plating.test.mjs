import assert from 'node:assert/strict'
import test from 'node:test'
import { Kitchen } from '../games/cooking/game.js'
import { RECIPES } from '../games/cooking/recipes.js'
import { arrangeSlice, sliceAim, sliceGuide } from '../games/cooking/plating.js'
import { localPoint, turnDelta } from '../games/cooking/motion.js'
import { transferPlan } from '../games/cooking/placement.js'
import { measure, pourProgress } from '../games/cooking/measures.js'

const polar = (a, r) => ({ x: Math.sin(a) * r, z: Math.cos(a) * r })
const kitchen = (id) =>
  new Kitchen(
    { guidedClock: true },
    RECIPES.findIndex((r) => r.id === id),
  )
const close = (actual, expected, err = 1e-7) =>
  assert.ok(Math.abs(actual - expected) < err, actual + ' vs ' + expected)

for (const dir of [1, -1]) {
  test('caprese previews match all eight releases after turning the plate in direction ' + dir, () => {
    const g = kitchen('caprese')
    const p = g.cook.plate
    for (let i = 0; i < 40 && g.guide().step < 2; i++) assert.ok(g.use(g.guide().target), g.guide().text)
    assert.equal(g.guide().step, 2)
    const start = 3.04
    for (let i = 0; i < 8; i++) {
      g.turn('plate', 0.26)
      const id = i % 2 ? 'mozzarella' : 'tomato'
      assert.ok(g.use(id))
      const yaw = g.items[id].yaw
      g.turn(id, -0.4)
      const tweak = i % 2 ? 0.06 : 0
      const local = polar(start + dir * ((i * Math.PI) / 4 + tweak), 0.059 + i * 0.003)
      const world = localPoint(local, -g.items.plate.yaw)
      const before = structuredClone(p)
      const plan = sliceGuide(g, transferPlan(g, 0, 'plate'), local)
      assert.ok(plan?.shape.round)
      assert.deepEqual(before, p)
      close(plan.offset.x, local.x)
      close(plan.offset.z, local.z)
      assert.ok(g.use('plate', 0, { point: world, dropping: true }))
      assert.equal(p.sequence.length, i + 1)
      assert.equal(p.layout.length, i + 1)
      const pose = p.layout[i]
      close(pose.radius, 0.059 + i * 0.003)
      close(pose.shift, tweak)
      close(pose.spin, -0.4)
      if (i < 6) close(g.items[id].yaw, yaw)
      const pos = polar(p.angle + p.dir * ((i * Math.PI) / 4 + pose.shift), pose.radius)
      close(pos.x, plan.offset.x)
      close(pos.z, plan.offset.z)
    }
    assert.equal(p.dir, dir)
    close(turnDelta(start, p.angle), 0)
    assert.equal(g.faults.pattern, undefined)
  })
}

test('aim stays on the flat part of the plate, leaves overlap and accepts an untargeted placement', () => {
  for (const point of [null, {}, { x: NaN, z: Infinity }, polar(0, 0.0001), polar(2, 1), polar(0, 0.03)]) {
    const plate = { sequence: [] }
    for (let i = 0; i < 8; i++) {
      const aim = sliceAim(plate, point)
      assert.ok(aim.radius >= 0.056 && aim.radius <= 0.081)
      assert.ok(Math.abs(aim.shift) <= 0.115)
      close(Math.hypot(aim.x, aim.z), aim.radius)
      const previous = plate.layout
      arrangeSlice(plate, { yaw: 0.3 }, point)
      if (previous) assert.equal(previous.length, i)
      plate.sequence.push(i % 2 ? 'tomato' : 'mozzarella')
    }
  }
  for (const id of ['basil', 'oil', 'salt']) {
    const p = { target: 'plate', id }
    assert.equal(sliceGuide(kitchen('caprese'), p), p)
  }
})
test('a full tilt dispenses the labelled portion for each ingredient, including a second pour', () => {
  for (const [id, kind, one, two] of [
    ['caprese', 'oil', '15 ml', '30 ml'],
    ['soup', 'stoveOil', '15 ml', '30 ml'],
    ['steak', 'searOil', '15 ml', '30 ml'],
    ['eggs', 'salt', '1 pinch', '2 pinches'],
    ['soup', 'stoveSalt', '1 pinch', '2 pinches'],
    ['steak', 'stoveSalt', '½ tsp', '1 tsp'],
    ['salmon', 'pepper', '¼ tsp', '½ tsp'],
    ['soup', 'stock', '250 ml', '500 ml'],
  ]) {
    assert.equal(measure(id, kind), one)
    assert.equal(measure(id, kind, 2), two)
  }
})
test('live pour progress belongs only to the correct hand and target and does not season the dish', () => {
  const g = kitchen('soup')
  g.assist = g.handsOn = true
  assert.ok(g.use('stock', 1))
  const a = { gesture: 'pour', with: 'stock', target: 'pot' }
  const v = {
    grip: [{ flow: 1, flowTarget: 'pot' }, null],
    gestures: [null, { flow: 0.416, flowTarget: 'pan' }],
  }
  assert.deepEqual(pourProgress(g, a, v), { dose: '250 ml', percent: 0 })
  v.gestures[1].flowTarget = 'pot'
  assert.equal(pourProgress(g, a, v).percent, 40)
  v.grip[1] = { flow: 1.5, flowTarget: 'pot' }
  assert.equal(pourProgress(g, a, v).percent, 100)
  g.menu = 'pause'
  assert.equal(pourProgress(g, a, v), undefined)
  g.menu = ''
  g.assist = false
  assert.equal(pourProgress(g, a, v), undefined)
  assert.equal(g.cook.stock, 0)
})

test('starting a kitchen timer partway through simmering or resting accounts for elapsed time', () => {
  const soup = kitchen('soup')
  assert.equal(soup.timerPreset(), 240)
  soup.cook.boiled = true
  soup.cook.simmer = 141.6
  assert.equal(soup.timerPreset(), 579)
  const steak = kitchen('steak')
  steak.cook.plate.main = true
  steak.cook.rest = 80.7
  assert.equal(steak.timerPreset(), 100)
  steak.cook.rest = 195
  assert.equal(steak.timerPreset(), 180)
})
