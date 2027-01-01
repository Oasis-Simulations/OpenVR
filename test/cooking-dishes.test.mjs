import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { Box3, Group, Raycaster, Vector3 } from 'three'
import { Kitchen } from '../games/cooking/game.js'
import { RECIPES } from '../games/cooking/recipes.js'
import { brothSurface, READY, SET } from '../games/cooking/cooking.js'
import { stirredContents } from '../games/cooking/liquid.js'

// Use the same geometry and batching as the renderer. Only the WebP imports
// need a stub here, as in the offline kitchen bake.
const { outputFiles } = await build({
  stdin: {
    contents: `
      export * from './dishes.js'
      export { surfaceOf } from './dish-surfaces.js'
      export { food } from './food.js'
      export { batch } from './geometry.js'
      import { textures } from './geometry.js'
      import { Texture } from 'three'
      textures.shadow = new Texture()
    `,
    resolveDir: fileURLToPath(new URL('../games/cooking/', import.meta.url)),
  },
  loader: { '.webp': 'empty' },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
})
const {
  itemModel,
  dishStage,
  mixture,
  panContents,
  potContents,
  trayContents,
  plateModel,
  steakInPan,
  platedBroth,
  inTool,
  food,
  batch,
  surfaceOf,
} = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))

const kitchen = (id) =>
  new Kitchen(
    {},
    RECIPES.findIndex((r) => r.id === id),
  )
const finish = (obj, name) => obj.children.find((m) => m.material.userData.finish === name)?.geometry
function bounds(geometry) {
  return new Box3().setFromBufferAttribute(geometry.attributes.position)
}
function brightness(geometry, include = () => true) {
  const { color, position } = geometry.attributes
  let sum = 0,
    n = 0
  for (let i = 0; i < color.count; i++) {
    if (!include(position.getY(i))) continue
    sum += color.getX(i) + color.getY(i) + color.getZ(i)
    n++
  }
  assert.ok(n)
  return sum / n
}
function inspect(obj) {
  const finishes = new Set()
  for (const mesh of obj.children) {
    assert.ok(mesh.isMesh, 'no unbatched subassemblies')
    const name = mesh.material.userData.finish
    if (!name) continue
    assert.ok(!finishes.has(name), 'a single draw for ' + name)
    finishes.add(name)
    const { attributes } = mesh.geometry
    assert.ok(mesh.material.vertexColors)
    for (const key of ['position', 'normal', 'uv', 'color']) {
      assert.equal(attributes[key].count, attributes.position.count)
      assert.ok(attributes[key].array.every(Number.isFinite), 'finite ' + key + ' on ' + name)
    }
  }
  return finishes
}

test('toppings meet the upper surface of a turned or scaled portion, including off-center points', () => {
  const piece = food('steak', { stage: 2, faces: [1, 2] })
  piece.rotation.x = Math.PI
  piece.scale.y = 0.85
  piece.position.y = 0.038
  const top = surfaceOf(piece)
  for (const [x, z] of [
    [0.048, -0.026],
    [-0.055, 0.036],
    [0.012, 0.006],
  ]) {
    const ray = new Raycaster(new Vector3(x, 1, z), new Vector3(0, -1, 0))
    const hits = ray.intersectObject(piece)
    assert.ok(hits.length)
    assert.ok(Math.abs(hits[0].point.y - top(x, z)) < 1e-6)
  }
  assert.equal(top(0.19, 0), undefined)
})

test('the bowl fills per egg, yolks break up, and the fifth whisk removes the last streaks', () => {
  const g = kitchen('eggs')
  const c = g.cook
  assert.equal(mixture(g, 0).children.length, 0)
  const levels = [1, 2, 3].map((n) => bounds(finish(mixture(g, n), 'liquid')).max.y)
  assert.ok(levels[0] < levels[1] && levels[1] < levels[2])
  c.salt = 1
  assert.ok(finish(mixture(g, 3), 'plain'))
  const heights = []
  for (let i = 0; i <= 5; i++) {
    c.whisk = i
    const bowl = mixture(g, 3)
    inspect(bowl)
    heights.push(bounds(finish(bowl, 'liquid')).max.y)
    if (i) assert.equal(finish(bowl, 'plain'), undefined)
  }
  assert.ok(heights[0] > heights[1] && heights[1] > heights[2] && heights[2] > heights[5])
  const beaten = finish(mixture(g, 3), 'liquid')
  c.whisk = 200
  assert.equal(finish(mixture(g, 3), 'liquid'), beaten)
  g.items.eggs.place = 'pan'
  assert.equal(mixture(g, 3).children.length, 0)
})

test('whisking, folding and stirring deform the upper liquid without changing shared batches', () => {
  const bowl = kitchen('eggs')
  const eggs = kitchen('eggs')
  eggs.items.eggs.place = 'pan'
  eggs.cook.eggPeak = 48
  eggs.cook.folds = 2
  const soup = kitchen('soup')
  soup.cook.stock = soup.cook.liquid = 1
  for (const [name, render, kind] of [
    ['mix', () => mixture(bowl, 3), 'liquid'],
    ['pan', () => panContents(eggs), 'liquid'],
    ['pot', () => potContents(soup), 'broth'],
  ]) {
    const vessel = new Group()
    vessel.name = name
    const contents = new Group()
    vessel.add(contents)
    const stage = render()
    contents.add(stage)
    const mesh = stage.children.find((o) => o.material.userData.finish === kind)
    const source = mesh.geometry
    const before = surfaceOf(mesh)(0, 0)
    const flow = stirredContents(contents, 11)
    flow.touch(0, 0)
    flow.step(1 / 60)
    assert.ok(surfaceOf(mesh)(0, 0) < before, name + ' dips under the tool')
    assert.notEqual(mesh.geometry, source)
    assert.equal(finish(render(), kind), source)
    inspect(stage)
    contents.clear()
    flow.step(1 / 60)
  }
})

test('butter melts into a widening film before it foams, then beaten eggs set without a liquid disk', () => {
  const g = kitchen('eggs')
  const c = g.cook
  g.items.butter.place = 'pan'
  const cold = panContents(g)
  assert.equal(finish(cold, 'liquid'), undefined)
  c.foam = 0.28
  const melting = panContents(g)
  assert.ok(new Box3().setFromObject(melting).max.y < new Box3().setFromObject(cold).max.y)
  c.foam = 0.7
  const melted = panContents(g)
  assert.ok(bounds(finish(melting, 'liquid')).max.x < bounds(finish(melted, 'liquid')).max.x)
  c.foam = 1
  const foaming = panContents(g)
  assert.ok(
    finish(foaming, 'liquid').attributes.position.count > finish(melted, 'liquid').attributes.position.count,
  )
  const wetStage = dishStage(g)
  c.butterWater = 0
  const hot = finish(panContents(g), 'liquid')
  assert.notEqual(dishStage(g), wetStage)
  assert.ok(hot.attributes.position.count < finish(foaming, 'liquid').attributes.position.count)
  assert.ok(brightness(hot) < brightness(finish(foaming, 'liquid')))
  g.items.eggs.place = 'pan'
  const poured = panContents(g)
  assert.equal(finish(poured, 'curds'), undefined)
  c.eggPeak = 53
  c.folds = 4
  const soft = panContents(g)
  inspect(soft)
  assert.ok(bounds(finish(soft, 'curds')).max.y > bounds(finish(soft, 'liquid')).max.y)
  c.eggPeak = SET - 0.01
  const last = panContents(g)
  assert.ok(bounds(finish(last, 'liquid')).max.x < bounds(finish(soft, 'liquid')).max.x)
  c.eggPeak = SET
  c.egg = 29
  const set = panContents(g)
  assert.equal(finish(set, 'liquid'), undefined)
  g.load.spatula = 'scramble'
  assert.equal(finish(panContents(g), 'curds'), undefined)
  assert.equal(finish(inTool(g, 'spatula'), 'curds'), finish(set, 'curds'))
})

test('drying and scorching follow the curds through transfer and leave fresh chives and ceramic unchanged', () => {
  const g = kitchen('eggs')
  const c = g.cook
  c.eggPeak = SET
  c.folds = 5
  c.plate.main = true
  g.items.chives.place = 'plate'
  const initial = plateModel(g)
  const fresh = finish(initial, 'curds').attributes.color.array.slice()
  let previous = Infinity
  for (const damage of [0, 5, 24, 57, 100]) {
    c.burn = damage
    const plated = plateModel(g)
    inspect(plated)
    const color = brightness(finish(plated, 'curds'))
    assert.ok(color < previous)
    previous = color
    for (const name of ['ceramic', 'skin']) {
      assert.deepEqual(
        finish(plated, name).attributes.color.array,
        finish(initial, name).attributes.color.array,
      )
    }
  }
  assert.deepEqual(finish(initial, 'curds').attributes.color.array, fresh)
  assert.ok(bounds(finish(plateModel(g), 'curds')).max.y < bounds(finish(initial, 'curds')).max.y)
})

test('the onion softens, garlic colors, and tomato juice pools gradually before boiling dry', () => {
  const g = kitchen('soup')
  const c = g.cook
  c.oil = 1
  g.items.onion.place = 'pot'
  const raw = potContents(g)
  c.onion = 120
  const soft = potContents(g)
  c.onion = 240
  const cooked = potContents(g)
  const height = (obj) => bounds(finish(obj, 'skin')).max.y
  assert.ok(height(raw) > height(soft) && height(soft) > height(cooked))
  c.stirs = 3
  g.items.garlic.place = 'pot'
  const pale = potContents(g)
  c.garlic = 30
  assert.ok(brightness(finish(potContents(g), 'skin')) < brightness(finish(pale, 'skin')))
  c.aromatics = 1
  const mixed = finish(potContents(g), 'skin')
  assert.notDeepEqual(mixed.attributes.position.array, finish(pale, 'skin').attributes.position.array)
  c.aromatics = 20
  assert.equal(finish(potContents(g), 'skin'), mixed)
  g.items.tomato.place = 'pot'
  const juice = (t) => {
    c.tomato = t
    const base = potContents(g)
    inspect(base)
    return bounds(finish(base, 'liquid')).max.y
  }
  assert.ok(juice(0) < juice(90) && juice(90) < juice(180))
  const flesh = () => bounds(finish(potContents(g), 'tomato'))
  const unpressed = flesh()
  c.baseStirs = 2
  assert.ok(flesh().max.y < unpressed.max.y && flesh().max.x > unpressed.max.x)
  c.drying = 315
  const reduced = juice(240)
  assert.ok(reduced < 0.035)
  c.stock = 1
  c.liquid = 0
  c.burn = 100
  const dry = potContents(g)
  assert.equal(finish(dry, 'broth'), undefined)
  assert.ok(new Box3().setFromObject(dry).max.y < reduced)
})

test('the stockpot, tilted ladle and two bowl fills share the serving state and liquid levels', () => {
  const g = kitchen('soup')
  const c = g.cook
  c.stock = c.liquid = 1
  const level = () => {
    const pot = potContents(g)
    const mesh = pot.children.find((m) => m.material.userData.finish === 'broth')
    return surfaceOf(mesh)(0, 0)
  }
  assert.ok(Math.abs(level() - brothSurface(c, 0)) < 1e-6)
  const fresh = finish(potContents(g), 'broth')
  c.boiled = true
  c.simmer = 720
  assert.ok(brightness(finish(potContents(g), 'broth')) < brightness(fresh))
  assert.equal(finish(potContents(g), 'leaf'), undefined)
  g.items.basil.place = 'pot'
  const leaves = finish(potContents(g), 'leaf')
  c.finish = 1
  assert.ok(bounds(finish(potContents(g), 'leaf')).max.y < bounds(leaves).max.y)
  assert.equal(platedBroth(g), null)
  g.load.ladle = 'soup'
  assert.ok(Math.abs(level() - brothSurface(c, 1)) < 1e-6)
  const cup = inTool(g, 'ladle')
  inspect(cup)
  const axis = new Vector3(0, Math.cos(1.92), Math.sin(1.92))
  const base = new Vector3(0, 0.178, -0.016)
  assert.ok(cup.position.distanceTo(base.addScaledVector(axis, 0.033)) < 1e-6)
  assert.ok(new Vector3(0, 1, 0).applyQuaternion(cup.quaternion).distanceTo(axis) < 1e-6)
  assert.ok(bounds(finish(cup, 'broth')).max.x < 0.045)
  c.plate.soup = 1
  g.load.ladle = ''
  assert.ok(Math.abs(level() - brothSurface(c, 1)) < 1e-6)
  const partial = platedBroth(g)
  c.plate.soup = 2
  const full = platedBroth(g)
  assert.ok(Math.abs(level() - brothSurface(c, 2)) < 1e-6)
  assert.ok(bounds(finish(full, 'broth')).max.x > bounds(finish(partial, 'broth')).max.x)
  inspect(batch(full))
})

test('seasoned steak stays on the tongs, one face chars independently, and juices collect while resting', () => {
  const g = kitchen('steak')
  const c = g.cook
  g.items.steak.place = 'rest'
  assert.ok(finish(itemModel(g, 'steak'), 'liquid'))
  g.items.steak.dry = true
  assert.equal(finish(itemModel(g, 'steak'), 'liquid'), undefined)
  c.salt = 1
  const salted = finish(itemModel(g, 'steak'), 'plain')
  c.pepper = 1
  const seasoned = finish(itemModel(g, 'steak'), 'plain')
  assert.ok(seasoned.attributes.position.count > salted.attributes.position.count)
  g.load.tongs = 'raw'
  assert.equal(finish(inTool(g, 'tongs'), 'plain'), seasoned)
  g.items.steak.place = 'pan'
  g.load.tongs = ''
  c.oil = 1
  const pan = panContents(g)
  const initial = steakInPan(g)
  assert.ok(finish(initial, 'plain'))
  c.sear[0] = 38
  const warming = steakInPan(g)
  assert.notEqual(finish(initial, 'beef'), finish(warming, 'beef'))
  assert.equal(
    brightness(finish(initial, 'beef'), (y) => y > 0.025),
    brightness(finish(warming, 'beef'), (y) => y > 0.025),
  )
  c.sear = [180, 100]
  const seared = panContents(g)
  assert.notEqual(finish(seared, 'liquid'), finish(pan, 'liquid'))
  assert.equal(finish(seared, 'crust'), undefined, 'the separate flip pivot owns the meat')
  for (const id of ['butter', 'rosemary', 'garlic']) g.items[id].place = 'pan'
  c.bastes = 3
  c.foam = 1
  inspect(panContents(g))
  c.burn = c.char[0] = 24
  g.load.tongs = 'steak'
  const charOnTop = (portion) => {
    const crust = finish(portion, 'crust')
    const height = (y) => y * Math.sin(portion.rotation.x) + portion.position.z
    return brightness(crust, (y) => height(y) > 0.01) < brightness(crust, (y) => height(y) < -0.01)
  }
  assert.equal(charOnTop(inTool(g, 'tongs')), false)
  c.face = 1
  const turned = inTool(g, 'tongs')
  assert.equal(charOnTop(turned), true)
  assert.equal(finish(turned, 'liquid'), finish(steakInPan(g), 'liquid'))
  g.load.tongs = ''
  c.plate.main = true
  const immediate = plateModel(g)
  assert.deepEqual(
    finish(immediate, 'crust').attributes.color.array,
    finish(turned, 'crust').attributes.color.array,
  )
  c.rest = 180
  const rested = plateModel(g)
  assert.equal(finish(immediate, 'crust'), finish(rested, 'crust'), 'resting changes only the juices')
  assert.ok(bounds(finish(rested, 'liquid')).max.z > bounds(finish(immediate, 'liquid')).max.z)
  c.rest = 9000
  assert.equal(finish(plateModel(g), 'crust'), finish(rested, 'crust'))
})

test('roasting develops at the edges, keeps the same seasoning and asparagus, and survives transfer', () => {
  const g = kitchen('salmon')
  const c = g.cook
  g.items.asparagus.place = 'sheet'
  const green = finish(trayContents(g), 'leaf')
  g.items.salmon.place = 'sheet'
  assert.deepEqual(finish(trayContents(g), 'leaf').attributes.position.array, green.attributes.position.array)
  g.items.salmon.dry = true
  c.oil = c.salt = 1
  const salt = finish(trayContents(g), 'plain')
  c.pepper = 1
  assert.ok(finish(trayContents(g), 'plain').attributes.position.count > salt.attributes.position.count)
  g.items.lemon.place = 'sheet'
  const raw = trayContents(g)
  c.surfacePeak = 48
  const warming = trayContents(g)
  assert.ok(brightness(finish(warming, 'lemon')) < brightness(finish(raw, 'lemon')))
  const stages = new Set()
  for (let t = 6; t < 98; t += 0.1) {
    c.peak = t
    c.surfacePeak = t + 9
    stages.add(dishStage(g))
  }
  assert.ok(stages.size >= 4 && stages.size <= 8)
  c.peak = READY
  const cooked = trayContents(g)
  inspect(cooked)
  assert.ok(finish(cooked, 'roast'))
  assert.ok(brightness(finish(cooked, 'leaf')) < brightness(green))
  c.burn = 57
  const dark = trayContents(g)
  assert.ok(brightness(finish(dark, 'roast')) < brightness(finish(cooked, 'roast')))
  g.load.spatula = 'salmon'
  assert.equal(trayContents(g), null)
  const lifted = inTool(g, 'spatula')
  assert.equal(finish(lifted, 'roast'), finish(dark, 'roast'))
  g.load.spatula = ''
  c.plate.main = true
  assert.equal(trayContents(g), null)
  const plated = plateModel(g)
  inspect(plated)
  for (const name of ['roast', 'lemon', 'leaf']) {
    assert.deepEqual(finish(plated, name).attributes.color.array, finish(lifted, name).attributes.color.array)
  }
})

test('each caprese pickup removes one round, leaving no board shadow on the held slice', () => {
  const g = kitchen('caprese')
  g.items.tomato.cuts = 3
  const all = itemModel(g, 'tomato')
  g.hands[0] = 'tomato'
  const hand = itemModel(g, 'tomato')
  const remaining = itemModel(g, 'tomato', true)
  assert.ok(!hand.children.some((m) => m.material.transparent))
  const count = (obj) => finish(obj, 'tomato').attributes.position.count
  assert.equal(count(hand) + count(remaining), count(all))
  const c = g.cook
  c.plate.sequence = Array(4).fill(['tomato', 'mozzarella']).flat()
  g.items.basil.place = 'plate'
  c.salt = c.oil = 1
  const dressed = plateModel(g)
  assert.ok(inspect(dressed).has('liquid'))
  c.plate.dir = -1
  c.plate.angle = 0.81
  const turned = plateModel(g)
  assert.equal(finish(turned, 'tomato'), finish(dressed, 'tomato'))
  assert.equal(turned.scale.x, -1)
  assert.equal(turned.rotation.y, 0.81)
  assert.equal(dressed.scale.x, 1)
})

test('evict old batches without disposing source ingredients or mutating their vertex colors', () => {
  const g = kitchen('steak')
  g.items.steak.place = 'rest'
  const source = finish(food('steak'), 'beef')
  const rgb = source.attributes.color.array.slice()
  const first = finish(itemModel(g, 'steak'), 'beef')
  let dropped = false
  first.addEventListener('dispose', () => {
    dropped = true
  })
  source.addEventListener('dispose', () => assert.fail('shared food was disposed'))
  const soup = kitchen('soup')
  const c = soup.cook
  c.stock = 1
  c.boiled = true
  for (let i = 0; i < 68; i++) {
    c.liquid = (1 + (i % 10)) / 8
    c.simmer = (Math.floor(i / 10) % 4) * 240
    c.burn = i >= 40 ? 24 : 0
    potContents(soup)
  }
  assert.ok(dropped)
  const rebuilt = finish(itemModel(g, 'steak'), 'beef')
  assert.notEqual(first, rebuilt)
  assert.deepEqual(rebuilt.attributes.color.array, first.attributes.color.array)
  assert.equal(finish(food('steak'), 'beef'), source)
  assert.deepEqual(source.attributes.color.array, rgb)
})
