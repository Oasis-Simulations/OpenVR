import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { Box3 } from 'three'
import { Kitchen } from '../games/cooking/game.js'
import { COUNTER, mounts, movable, seasonings } from '../games/cooking/layout.js'
import { RECIPES } from '../games/cooking/recipes.js'
import { positionOf, targets } from '../games/cooking/targets.js'
import { counterPlan, rayPlan, transferPlan } from '../games/cooking/placement.js'
import {
  flatSize,
  footprint,
  footprintCenter,
  slotRest,
  supportedRest,
  surfacePoint,
  worktopObstacles,
} from '../games/cooking/worktop.js'

const kitchen = (name) =>
  new Kitchen(
    {},
    RECIPES.findIndex((recipe) => recipe.id === name),
  )
const near = (x, y, tolerance = 1e-7) => assert.ok(Math.abs(x - y) < tolerance, x + ' vs ' + y)
const at = (x, z) => ({ x, z, y: COUNTER })
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)

test('resting dimensions contain the rendered tools, dishes and portions at each preparation stage', async () => {
  // Load the real meshes without a renderer. The transparent shadows are
  // larger than the food and must never determine its resting footprint.
  const { outputFiles } = await build({
    stdin: {
      resolveDir: fileURLToPath(new URL('../games/cooking/', import.meta.url)),
      contents: `export { makeModel } from './scene.js'
                 export { itemModel } from './dishes.js'
                 export { textures } from './geometry.js'`,
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    loader: { '.webp': 'empty', '.bin': 'empty' },
    // The bottle labels draw onto a canvas. Stub just that drawing
    // context inside the bundle without modifying Node's globals.
    banner: {
      js: `const document = {
      createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => {} }) })
    }`,
    },
  })
  const { makeModel, itemModel, textures } = await import(
    'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
  )
  textures.shadow = null
  function check(model, id, g) {
    const shape = footprint(id, g?.items[id].cuts, g)
    const bounds = new Box3()
    model.updateMatrixWorld()
    model.traverse((node) => {
      if (node.isMesh && !node.material.transparent) bounds.expandByObject(node, true)
    })
    assert.ok(!bounds.isEmpty(), id)
    for (const [axis, width, shift = 0] of [
      ['x', shape.w, shape.shift],
      ['z', shape.d, shape.offset],
    ]) {
      const label = [g?.id, id, g?.items[id].cuts, axis].join(' ')
      assert.ok(bounds.min[axis] >= shift - width / 2 - 0.0015, label + ' left edge')
      assert.ok(bounds.max[axis] <= shift + width / 2 + 0.0015, label + ' right edge')
      assert.ok(width - (bounds.max[axis] - bounds.min[axis]) < 0.012, label + ' excess space')
    }
    if (flatSize[id]) near(bounds.min.y + flatSize[id][3], 0, 0.0015)
  }
  for (const id of Object.keys(flatSize)) {
    const tool = makeModel(id)
    const half = Math.PI / 2
    tool.rotation.set(id === 'knife' ? 0 : -half, 0, id === 'knife' ? half : 0, 'YXZ')
    check(tool, id)
  }
  for (const id of ['mix', 'plate', 'sheet', 'towel', ...seasonings]) check(makeModel(id), id)
  check(makeModel('plate', { deep: true }), 'plate')
  for (const recipe of RECIPES) {
    const g = kitchen(recipe.id)
    for (const [id] of recipe.ingredients) {
      if (mounts[id].station === 'stove' || ['oil', 'salt', 'pepper'].includes(id)) continue
      const item = g.items[id]
      item.place = 'board'
      for (item.cuts = 0; item.cuts <= g.cutsNeeded(id); item.cuts++) {
        check(itemModel(g, id), id, g)
        if (g.id === 'caprese' && g.chopped(id)) {
          for (let n = 1; n < 4; n++) {
            g.cook.plate[id] = n
            check(itemModel(g, id), id, g)
          }
        }
      }
    }
  }
})

test('the predicted centre, actual grip and final orientation agree for every loose item', () => {
  for (const id of movable) {
    const g = kitchen('caprese')
    g.open.fridge = g.open.drawer = true
    assert.ok(g.grab(id, 1), id)
    const volumes = targets(g)
    const yaw = id === 'sheet' ? Math.PI / 2 : 0.73
    const p = id === 'sheet' ? at(0.58, 3.1) : at(0.54, 3)
    const plan = counterPlan(g, volumes, 1, p, yaw)
    if (!g.canRest(1)) {
      assert.equal(plan, undefined, id)
      continue
    }
    assert.equal(plan.yaw, yaw, id)
    assert.ok(g.placeLoose(1, plan.point, plan.yaw, volumes.blocked))
    assert.deepEqual(g.items[id].loose, plan.point, id)
    assert.equal(g.items[id].yaw, plan.yaw, id)
    const actual = positionOf(g, id)
    near(actual.y, COUNTER + (flatSize[id]?.[3] || 0))
    const center = footprintCenter(actual, g.items[id].yaw, plan.shape)
    near(distance(center, plan.center), 0)
  }
})

test('a diagonal utensil fits beside another and only slides as far as contact requires', () => {
  const yaw = Math.PI / 4
  const blocked = worktopObstacles([
    { ...at(0.54, 3), id: 'rack', w: 0.074, d: 0.27, h: 0.04, turn: { yaw } },
  ])
  const point = (offset) => at(0.54 + offset * Math.cos(yaw), 3 - offset * Math.sin(yaw))
  const clear = supportedRest('probe', point(0.08), yaw, false, blocked)
  assert.ok(clear)
  near(distance(clear.point, point(0.08)), 0)
  assert.equal(supportedRest('probe', point(0.04), yaw, false, blocked), undefined)
  const slide = supportedRest('probe', point(0.04), yaw, true, blocked)
  assert.equal(slide.yaw, yaw)
  near(distance(slide.point, point(0.04)), 0.032)
  assert.ok(supportedRest('probe', slide.point, yaw, false, blocked))
})

test('round rims leave their corners usable, even after a twist', () => {
  const g = kitchen('eggs')
  g.grab('mix')
  assert.ok(g.placeLoose(0, at(0.54, 3), 0.9))
  const corner = at(0.67, 3.13)
  const clear = supportedRest('salt', corner, 0, false, undefined, 0, g)
  assert.ok(clear)
  assert.equal(clear.shape.round, true)
  const close = at(0.645, 3.105)
  assert.equal(supportedRest('salt', close, 0, false, undefined, 0, g), undefined)
  const nudge = supportedRest('salt', close, 1.2, true, undefined, 0, g)
  near(distance(nudge.center, g.items.mix.loose), 0.171)
  near(nudge.center.x - close.x, nudge.center.z - close.z)
})

test('fixed fixtures still occupy the marble after the last grabbable item is removed', () => {
  const g = kitchen('soup')
  g.grab('whisk')
  g.grab('spatula', 1)
  for (const [x, z] of [
    [0.932, -0.233],
    [-0.831, -2.809],
    [1.368, -0.344],
    [0.761, -0.398],
    [-0.548, 0.269],
    [-3.695, 1.045],
    [-2.386, 2.954],
    [3.101, -2.948],
  ])
    assert.equal(supportedRest('butter', at(x, z), 0, false, undefined, 0, g), undefined)
  const p = at(0.54, 3)
  const fixtures = [
    { ...p, id: 'shelf', y: COUNTER + 0.5, w: 0.5, h: 0.08, d: 0.5 },
    { ...p, id: 'cabinet', y: COUNTER - 0.2, w: 0.5, h: 0.08, d: 0.5 },
  ]
  assert.ok(supportedRest('knife', p, 0, false, worktopObstacles(fixtures)))
})

test('a cancelled grab keeps its spot and a loose knife cannot turn through the returned dish', () => {
  const g = kitchen('caprese')
  g.grab('plate')
  assert.ok(g.placeLoose(0, at(0.54, 3)))
  const original = { ...g.items.plate.loose }
  g.grab('plate', 1)
  g.grab('knife')
  const v = targets(g)
  assert.equal(counterPlan(g, v, 0, original, 0), undefined)
  const plan = counterPlan(g, v, 0, at(0.75, 3), 0)
  assert.ok(g.placeLoose(0, plan.point, plan.yaw, v.blocked))
  assert.ok(g.putBack(1))
  assert.deepEqual(g.items.plate.loose, original)
  g.turn('knife', Math.PI / 2)
  assert.equal(g.items.knife.yaw, 0)
})

test('the long end of a tool can align with either side of a ledge without flipping its grip', () => {
  for (const sign of [-1, 1]) {
    const rest = supportedRest('knife', at(0.08, 0.48), sign * 0.6)
    near(rest.yaw, (sign * Math.PI) / 2)
    assert.ok(rest.center.z - rest.shape.w / 2 > 0.44)
    assert.ok(rest.center.z + rest.shape.w / 2 <= 0.52)
    assert.equal(supportedRest('knife', rest.point, 0, false), undefined)
  }
  assert.equal(surfacePoint(at(-1.12, 0.12), 0.105), undefined)
  assert.equal(surfacePoint(at(0.4, 0.635), 0.105), undefined)
  assert.equal(supportedRest('knife', at(0.08, 0.48), NaN), undefined)
})

test('tray slots keep rotated portions inside the raised lip and leave earlier piles fixed', () => {
  const g = kitchen('salmon')
  const positions = new Map()
  g.open.fridge = true
  for (const id of ['asparagus', 'chives', 'lemon', 'butter']) {
    const item = g.items[id]
    assert.ok(g.grab(id))
    g.turn(id, Math.PI / 2)
    const plan = transferPlan(g, 0, 'prepMat')
    assert.ok(plan, id)
    assert.ok(g.use(plan.target, 0, { dropping: true }))
    assert.equal(item.place, 'prepMat')
    assert.equal(item.yaw, plan.yaw)
    const p = positionOf(g, id)
    positions.set(id, p)
    const shape = footprint(id, 0, g)
    const c = footprintCenter(p, item.yaw, shape)
    assert.deepEqual(c, plan.center)
    const s = Math.abs(Math.sin(item.yaw)),
      cos = Math.abs(Math.cos(item.yaw))
    assert.ok(Math.abs(c.x - mounts.prepMat.x) + (cos * shape.w + s * shape.d) / 2 <= 0.20501)
    assert.ok(Math.abs(c.z - mounts.prepMat.z) + (s * shape.w + cos * shape.d) / 2 <= 0.17901)
  }
  assert.equal(slotRest(g, g.items.basil, 'prepMat'), undefined)
  for (const [id, p] of positions) assert.deepEqual(positionOf(g, id), p)
})

test('hovering cannot open the oven, plate a slice or ignore an invalidated target', () => {
  const g = kitchen('caprese')
  Object.assign(g.items.tomato, { clean: true, cuts: 3, place: 'board', slot: 0 })
  Object.assign(g.items.mozzarella, { cuts: 3, place: 'board', slot: 1 })
  g.grab('tomato')
  const before = JSON.stringify(g)
  for (let i = 0; i < 50; i++) assert.equal(transferPlan(g, 0, 'plate').vessel, 'plate')
  assert.equal(JSON.stringify(g), before)
  g.dirty = true
  assert.equal(transferPlan(g, 0, 'plate'), undefined)
  g.dirty = false
  const v = targets(g)
  for (const distance of [-1, NaN, Infinity, 2.18])
    assert.equal(rayPlan(g, v, 0, { id: 'plate', distance }, 2.17), undefined)
  assert.equal(rayPlan(g, v, 0, { id: 'plate', point: at(NaN, 0), distance: 1 }, 2.17), undefined)
  const oven = kitchen('salmon')
  oven.grab('sheet')
  assert.equal(transferPlan(oven, 0, 'oven'), undefined)
  assert.equal(oven.open.oven, false)
  oven.door('oven', true)
  assert.equal(transferPlan(oven, 0, 'oven'), undefined)
  assert.equal(oven.open.oven, true)
})

test('lifting a Caprese slice only frees its slot when the last round leaves', () => {
  for (const place of ['board', 'prepMat']) {
    for (const plated of [0, 1, 2, 3]) {
      const g = kitchen('caprese')
      g.open.fridge = true
      Object.assign(g.items.tomato, { clean: true, cuts: 3, yaw: 0.22 })
      g.cook.plate.tomato = plated
      assert.ok(g.grab('tomato'))
      assert.ok(g.use(place))
      const slot = g.items.tomato.slot
      const before = positionOf(g, 'tomato')
      assert.ok(g.grab('tomato'))
      assert.ok(g.grab('mozzarella', 1))
      const plan = transferPlan(g, 1, place)
      assert.ok(plan)
      assert.ok(g.use(plan.target, 1, { dropping: true }))
      assert.equal(g.items.mozzarella.slot === slot, plated === 3)
      if (plated < 3) {
        assert.ok(g.putBack(0))
        assert.deepEqual(positionOf(g, 'tomato'), before)
      }
    }
  }
})

test('a crowded tray can accept the basil once a turned row of slices gets shorter', () => {
  const g = kitchen('caprese')
  g.open.fridge = true
  for (const [id, angle] of [
    ['mozzarella', (7 * Math.PI) / 12],
    ['tomato', Math.PI / 4],
  ]) {
    assert.ok(g.grab(id))
    Object.assign(g.items[id], { clean: true, cuts: 3 })
    g.turn(id, angle)
    assert.ok(g.use('prepMat', 0, { dropping: true }))
  }
  assert.ok(g.grab('basil'))
  assert.equal(transferPlan(g, 0, 'prepMat'), undefined)
  assert.equal(g.use('prepMat', 0, { dropping: true }), false)
  assert.equal(g.hands[0], 'basil')

  const before = positionOf(g, 'tomato')
  assert.ok(g.grab('tomato', 1))
  g.turn('tomato', -0.21)
  assert.ok(g.use('plate', 1, { dropping: true }))
  near(g.items.tomato.yaw, Math.PI / 4)
  assert.deepEqual(positionOf(g, 'tomato'), before)
  const plan = transferPlan(g, 0, 'prepMat')
  assert.ok(plan)
  assert.ok(g.use(plan.target, 0, { dropping: true }))
  assert.deepEqual(footprintCenter(positionOf(g, 'basil'), plan.yaw, plan.shape), plan.center)
})

test('the other hand can occupy the preview before a controller refresh', () => {
  const g = kitchen('caprese')
  g.grab('knife')
  g.grab('plate', 1)
  const volumes = targets(g)
  const prior = counterPlan(g, volumes, 0, at(0.54, 3))
  assert.ok(prior)
  assert.ok(g.placeLoose(1, prior.point))
  assert.equal(counterPlan(g, volumes, 0, prior.point), undefined)
  assert.equal(g.placeLoose(0, prior.point, prior.yaw, volumes.blocked), false)
  assert.equal(g.hands[0], 'knife')
})

test('the pivot stays under the blade while cuts spread beside the remaining soup tomatoes', () => {
  const g = kitchen('soup')
  for (const id of ['onion', 'garlic', 'tomato']) {
    g.grab(id)
    g.items[id].clean = true
    if (id === 'tomato') g.turn(id, 0.38)
    const plan = transferPlan(g, 0, 'board')
    assert.ok(g.use(plan.target, 0, { dropping: true }))
    assert.equal(g.items[id].yaw, plan.yaw)
    assert.deepEqual(footprintCenter(positionOf(g, id), plan.yaw, plan.shape), plan.center)
  }
  const pivot = positionOf(g, 'tomato')
  const others = ['garlic', 'onion'].map((id) => positionOf(g, id))
  g.grab('knife')
  for (let i = 0; i < 5; i++) {
    assert.ok(g.use('tomato'))
    assert.deepEqual(positionOf(g, 'tomato'), pivot)
    assert.deepEqual(
      ['garlic', 'onion'].map((id) => positionOf(g, id)),
      others,
    )
  }
})

test('a turned baking sheet aligns with the oven rack only when the rack is ready', () => {
  const g = kitchen('salmon')
  g.grab('sheet')
  g.turn('sheet', Math.PI / 2)
  g.door('oven', true)
  Object.assign(g.cook, { dial: 3, salt: 1, pepper: 1, oil: 1 })
  g.items.salmon.dry = true
  for (const id of ['salmon', 'lemon', 'asparagus']) g.items[id].place = 'sheet'
  g.cook.degrees.oven = 200
  const before = JSON.stringify(g)
  const plan = transferPlan(g, 0, 'oven')
  assert.equal(plan.yaw, 0)
  assert.equal(JSON.stringify(g), before)
  g.cook.degrees.oven = 20
  assert.equal(transferPlan(g, 0, 'oven'), undefined)
  g.cook.degrees.oven = 200
  assert.ok(g.use(plan.target, 0, { dropping: true }))
  assert.deepEqual(positionOf(g, 'sheet'), plan.center)
  assert.equal(g.items.sheet.yaw, plan.yaw)
})

test('a low knife can slide under the window ledge where an upright oil bottle cannot', () => {
  const p = at(-4.03, -1.45)
  assert.ok(supportedRest('knife', p, 0, false))
  assert.equal(supportedRest('oil', p, 0, false), undefined)
  const bottle = supportedRest('oil', p, 0)
  assert.ok(bottle.center.x - bottle.shape.w / 2 > -3.957)
})
