import test from 'node:test'
import assert from 'node:assert/strict'
import { Kitchen } from '../games/cooking/game.js'
import { tactileEvent } from '../games/cooking/haptics.js'
import { RECIPES, cutCount } from '../games/cooking/recipes.js'

const kitchen = (id) =>
  new Kitchen(
    {},
    RECIPES.findIndex((r) => r.id === id),
  )
const responses = (g) => g.events.map((e) => tactileEvent(g, e)).filter(Boolean)
function use(g, target) {
  g.events.length = 0
  assert.ok(g.use(target, 1), g.notice)
  g.tick(0.1)
  return responses(g)
}

test('one tap per tomato cut or egg crack, even at a chapter change or on the last egg', () => {
  const g = kitchen('caprese')
  for (const target of ['tomato', 'sink', 'board', 'knife']) use(g, target)
  const taps = [1, 2, 3].flatMap(() => use(g, 'tomato'))
  assert.deepEqual(
    taps.map((p) => p.touch),
    [23, 23, 23],
  )
  assert.ok(taps.every((p) => !p.both))
  const eggs = kitchen('eggs')
  use(eggs, 'fridge')
  use(eggs, 'eggs')
  for (let i = 0; i < 3; i++)
    assert.deepEqual(use(eggs, 'mix'), [{ touch: 34, strength: 0.5, duration: 34, both: false }])
})

test('fast chops hit harder, a draw spreads the impact, and off-centre cuts meet less resistance', () => {
  const g = kitchen('soup')
  const cut = (id, options) => tactileEvent(g, { type: 'cut', hand: 0, id, ...options })
  const soft = cut('onion', { speed: 0.08 })
  const chop = cut('onion', { speed: 1.2 })
  const slice = cut('onion', { speed: 1.2, draw: 0.07 })
  assert.ok(chop.strength > soft.strength && chop.touch > soft.touch)
  assert.ok(slice.strength < chop.strength && slice.duration > chop.duration)
  assert.ok(cut('onion', { speed: 1.2, accuracy: 0.1 }).strength < chop.strength)
  assert.ok(cut('onion').strength > cut('mozzarella').strength)
  assert.ok(cut('asparagus').duration < cut('mozzarella').duration)
  assert.ok(cut('tomato', { done: true }).duration > cut('tomato').duration)
  assert.equal(cut('tomato', { speed: 1.2, draw: 0.07, done: true }).touch, 23)
  const crush = tactileEvent(kitchen('steak'), { type: 'cut', id: 'garlic', hand: 1 })
  assert.ok(crush.duration > cut('garlic').duration && crush.strength > cut('garlic').strength)
})

test('every cut remains a short, bounded single pulse even with a bad tracking sample', () => {
  const g = kitchen('steak')
  for (const id of Object.keys(cutCount)) {
    for (const speed of [undefined, NaN, Infinity, -1, 0, 0.4, 20, Number.MAX_VALUE]) {
      for (const draw of [undefined, NaN, -1, 0.05, 20]) {
        const e = Object.freeze({ type: 'cut', id, hand: 1, speed, draw, accuracy: speed, done: true })
        const p = tactileEvent(g, e)
        assert.ok(Number.isInteger(p.touch) && p.touch > 0 && p.touch < 34)
        assert.ok(Number.isInteger(p.duration) && p.duration > 0 && p.duration <= 70)
        assert.ok(p.strength > 0 && p.strength <= 1)
        assert.deepEqual(tactileEvent(g, e), p)
      }
    }
  }
})

test('whisking loosens the eggs, while setting curds and reduced broth resist stirring', () => {
  const g = kitchen('eggs')
  const stir = (target) => tactileEvent(g, { type: 'stir', target, hand: 0 })
  const whisk = stir('mix')
  g.cook.whisk = 5
  assert.ok(stir('mix').strength < whisk.strength)
  const runny = stir('pan')
  g.cook.eggPeak = 65
  const curds = stir('pan')
  assert.ok(whisk.duration < runny.duration && runny.duration < curds.duration)
  assert.ok(whisk.strength < runny.strength && runny.strength < curds.strength)
  g.start(RECIPES.findIndex((r) => r.id === 'soup'))
  g.cook.stock = 1
  g.cook.liquid = 1
  const broth = stir('pot')
  g.cook.liquid = 0.2
  assert.ok(stir('pot').strength > broth.strength)
})

test('a flip responds to stored heat in the skillet, even with the burner off', () => {
  const g = kitchen('steak')
  const flip = () => tactileEvent(g, { type: 'flip', hand: 1 })
  const cold = flip()
  g.cook.heat.left = 3
  assert.deepEqual(flip(), cold)
  g.cook.heat.left = 0
  g.cook.degrees.pan = 195
  assert.ok(flip().strength > cold.strength && flip().touch > cold.touch)
})

test('tool swaps give one contact and a mitt damps both lifting and landing', () => {
  const g = kitchen('soup')
  const [cloth] = use(g, 'towel')
  const swap = use(g, 'knife')
  assert.equal(swap.length, 1)
  assert.ok(swap[0].strength > cloth.strength)
  const [lift] = use(g, 'potHandle')
  const [land] = use(g, 'rearPot')
  assert.ok(land.strength > lift.strength)
  g.cook.degrees.pot = 100
  use(g, 'mitt')
  const [paddedLift] = use(g, 'potHandle')
  const [paddedLand] = use(g, 'frontPot')
  assert.ok(paddedLift.strength < lift.strength && paddedLand.strength < land.strength)
})

test('simultaneous events leave one clear warning, alarm or probe contact', () => {
  const g = kitchen('soup')
  use(g, 'ladle')
  g.load.ladle = 'soup'
  g.events.length = 0
  g.spill(1)
  assert.deepEqual(responses(g), [{ touch: [34, 44, 34], strength: 0.52, duration: 138, both: true }])
  g.events.length = 0
  g.door('drawer')
  g.emit('alarm')
  assert.deepEqual(responses(g), [{ touch: [80, 64, 80], strength: 0.34, duration: 156, both: true }])
  g.events.length = 0
  g.emit('probe', { hand: 0, target: 'pan' })
  g.emit('ready')
  assert.deepEqual(responses(g), [tactileEvent(g, g.events[0])])
})

test('handless cues reach both controllers, unrelated events stay silent and mute applies to all cues', () => {
  const g = kitchen('steak')
  for (const type of ['alarm', 'switch', 'door', 'ready', 'serve'])
    assert.equal(tactileEvent(g, { type }).both, true)
  for (const type of ['start', 'save', 'click', 'voice', 'progress', 'timer', 'hover', 'unknown'])
    assert.equal(tactileEvent(g, { type, hand: 0 }), undefined)
  g.haptics = false
  for (const type of ['alarm', 'warn', 'switch', 'door', 'grab', 'cut', 'crack', 'stir'])
    assert.equal(tactileEvent(g, { type, id: 'tomato', hand: 0 }), undefined)
})
