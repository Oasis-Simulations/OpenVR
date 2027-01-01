import test from 'node:test'
import assert from 'node:assert/strict'
import { Kitchen } from '../games/cooking/game.js'
import { RECIPES } from '../games/cooking/recipes.js'
import {
  READY,
  SET,
  FOLDS,
  canLiftSteak,
  cookingStatus,
  cookStep,
  eggStage,
  fishStage,
  heatAlert,
} from '../games/cooking/cooking.js'

const lesson = (id) =>
  new Kitchen(
    {},
    RECIPES.findIndex((recipe) => recipe.id === id),
  )

function advance(g, seconds, step = 0.5) {
  for (let left = seconds; left > 1e-8; left -= step) cookStep(g, Math.min(left, step))
  heatAlert(g)
}
function elapsedUntil(g, ready, limit) {
  let seconds = 0
  while (seconds < limit && !ready(g.cook)) {
    cookStep(g, 0.5)
    seconds += 0.5
  }
  heatAlert(g)
  assert.ok(ready(g.cook), g.id + ' stalled at ' + cookingStatus(g))
  return seconds
}

test('butter sheds water before browning and a cold skillet has to be reheated', () => {
  const g = lesson('eggs'),
    c = g.cook
  g.items.butter.place = 'pan'
  c.heat.left = 1
  elapsedUntil(g, (c) => c.foam === 1, 120)
  const water = c.butterWater
  advance(g, 55)
  assert.ok(c.butterWater > 0 && c.butterWater < water)
  assert.ok(c.butterTemp <= 100 && c.degrees.pan > 100)
  assert.equal(c.burn, 0)
  c.heat.left = 0
  advance(g, 180)
  assert.ok(c.foam < 1 && c.butterTemp < 40)
  c.heat.left = 3
  elapsedUntil(g, (c) => c.butterWater === 0, 80)
  assert.equal(c.burn, 0)
  advance(g, 60)
  assert.ok(c.burn > 0 && c.butterTemp > 147)
  assert.equal(c.damage, 'Butter')
})

test('the hot egg layer sets first, then a real fold warms the liquid and cools the floor', () => {
  const g = lesson('eggs'),
    c = g.cook
  g.items.butter.place = 'pan'
  c.heat.left = 1
  elapsedUntil(g, (c) => c.foam === 1, 120)
  assert.match(cookingStatus(g), /foaming/)
  const preheated = c.degrees.pan
  g.items.eggs.place = 'pan'
  advance(g, 8)
  assert.ok(c.degrees.pan < preheated - 3)
  assert.ok(c.eggFloor > 65 && c.egg < FOLDS[0])
  assert.ok(eggStage(c) > 0 && eggStage(c) < 9)
  assert.match(cookingStatus(g), /Edges setting/)
  assert.ok(g.grab('spatula'))
  let seconds = 8
  for (const goal of FOLDS) {
    seconds += elapsedUntil(g, (c) => c.egg >= goal && !c.foldDelay, 60)
    assert.match(cookingStatus(g), /fold/i)
    const { egg, eggFloor } = c
    assert.ok(g.use('pan'))
    advance(g, 0.5)
    seconds += 0.5
    assert.ok(c.eggFloor < eggFloor && c.egg > egg)
    assert.ok(c.eggFloor > c.egg)
  }
  seconds += elapsedUntil(g, (c) => c.eggPeak >= SET, 90)
  assert.ok(seconds >= 120 && seconds <= 240)
  assert.equal(c.folds, 5)
  assert.equal(c.burn, 0)
  assert.equal(eggStage(c), 9)
})

test('scorching the bottom cannot qualify runny eggs for lifting', () => {
  const g = lesson('eggs'),
    c = g.cook
  c.degrees.pan = 103
  g.items.eggs.place = 'pan'
  c.heat.left = 3
  advance(g, 80)
  assert.ok(c.eggFloor > 95 && c.eggPeak < SET && c.burn > 5)
  c.heat.left = 0
  assert.ok(g.grab('spatula') && g.use('pan'))
  assert.equal(g.load.spatula, '')
  const { burn, egg } = c
  advance(g, 10)
  assert.ok(c.egg > egg && c.burn >= burn)
})

test('a cold onion, juicy tomatoes and stock take heat from a previously hot pot', () => {
  const g = lesson('soup'),
    c = g.cook
  c.heat.right = 2
  c.oil = 1
  c.degrees.pot = 130
  g.items.onion.place = 'pot'
  advance(g, 0.5)
  assert.ok(c.degrees.pot > 85 && c.degrees.pot < 105)
  assert.ok(g.grab('spoon'))
  for (let i = 0; i < 3; i++) {
    assert.ok(g.use('pot'))
    elapsedUntil(g, (c) => c.onion >= 80 * (i + 1), 110)
  }
  c.salt = 1
  for (const id of ['garlic', 'tomato']) {
    g.items[id].clean = true
    g.items[id].cuts = g.cutsNeeded(id)
    assert.ok(g.use(id) && g.use('pot'))
    if (id === 'garlic') {
      assert.ok(g.use('spoon') && g.use('pot'))
      const seconds = elapsedUntil(g, (c) => c.garlic >= 30, 45)
      assert.ok(seconds >= 25 && c.degrees.pot > 120)
    }
  }
  advance(g, 0.5)
  assert.ok(c.degrees.pot > 50 && c.degrees.pot < 65)
  assert.ok(g.use('spoon') && g.use('pot'))
  let seconds = elapsedUntil(g, (c) => c.tomato >= 80, 130)
  assert.ok(g.use('pot'))
  seconds += elapsedUntil(g, (c) => c.tomato >= 180, 120)
  assert.ok(seconds >= 160 && seconds < 220)
  assert.ok(c.degrees.pot >= 95 && c.degrees.pot <= 100)
  assert.match(cookingStatus(g), /Add stock/)
  assert.ok(g.use('stock') && g.use('pot'))
  advance(g, 0.5)
  assert.ok(c.degrees.pot > 65 && c.degrees.pot < 78)
  c.heat.right = 3
  assert.ok(elapsedUntil(g, (c) => c.boiled, 140) > 50)
  assert.equal(c.burn, 0)
})

function broth(heat, volume = 1, temperature = 100) {
  const g = lesson('soup')
  for (const id of ['onion', 'garlic', 'tomato']) g.items[id].place = 'pot'
  g.cook.stock = 1
  g.cook.liquid = volume
  g.cook.degrees.pot = temperature
  g.cook.heat.right = heat
  return g
}

test('less broth heats and cools faster, and only a true simmer earns simmer time', () => {
  for (const heat of [0, 3]) {
    const full = broth(heat, 1, 72),
      reduced = broth(heat, 0.5, 72)
    advance(full, 45)
    advance(reduced, 45)
    const difference = reduced.cook.degrees.pot - full.cook.degrees.pot
    assert.ok(heat ? difference > 5 : difference < -1)
  }
  const volumes = []
  for (const heat of [0, 1, 2, 3]) {
    const g = broth(heat),
      c = g.cook
    advance(g, 300)
    assert.ok(c.degrees.pot <= 100)
    if (heat === 1) {
      assert.ok(c.simmer > 270 && c.simmer < 300)
      assert.ok(c.degrees.pot > 93 && c.degrees.pot < 96)
      assert.match(cookingStatus(g), /Simmering/)
    } else assert.equal(c.simmer, 0)
    volumes.push(c.liquid)
  }
  assert.ok(volumes[0] > volumes[1] && volumes[1] > volumes[2] && volumes[2] > volumes[3])
  assert.ok(volumes[1] > 0.9 && volumes[3] < 0.75)
})

test('a rolling boil cues once, clears when cooled and can be heard again on reheating', () => {
  const g = broth(3),
    c = g.cook
  const cues = () => g.events.filter((event) => event.type === 'ready').length
  advance(g, 1)
  advance(g, 4)
  assert.match(c.alert, /Rolling boil/)
  assert.equal(cues(), 1)
  c.heat.right = 0
  advance(g, 190)
  c.heat.right = 3
  advance(g, 1)
  assert.ok(c.boiled && c.degrees.pot < 80)
  assert.match(cookingStatus(g), /Warming/)
  assert.equal(cues(), 1)
  elapsedUntil(g, (c) => c.degrees.pot >= 99.4, 120)
  assert.equal(cues(), 2)
  g.hurry = true
  advance(g, 45)
  assert.equal(c.danger, 2)
  assert.equal(g.hurry, false)
})

function steak() {
  const g = lesson('steak')
  g.cook.heat.left = 3
  g.cook.degrees.pan = 191
  g.cook.oil = 1
  g.items.steak.place = 'pan'
  return g
}

test('each cold steak face cools the skillet and sheds moisture before it browns', () => {
  const g = steak(),
    c = g.cook
  assert.ok(g.grab('tongs'))
  for (let side = 0; side < 2; side++) {
    if (side) assert.ok(g.use('pan'))
    assert.equal(c.face, side)
    const pan = c.degrees.pan,
      water = c.surfaceWater[side],
      other = c.sear[1 - side]
    advance(g, 3)
    assert.ok(c.degrees.pan < pan - 10)
    assert.equal(c.sear[side], 0)
    assert.ok(c.surfaceWater[side] > 0 && c.surfaceWater[side] < water)
    assert.ok(c.surface[side] > c.core + 60)
    const seconds = 3 + elapsedUntil(g, (c) => c.sear[side] >= 78, 117)
    assert.ok(seconds >= 60 && seconds <= 120)
    assert.equal(c.surfaceWater[side], 0)
    assert.equal(c.sear[1 - side], other)
    assert.ok(c.core < READY - 15)
    assert.match(c.alert, side ? /Turn to low/ : /Flip now/)
  }
  assert.equal(c.check, null)
  assert.ok(!canLiftSteak(c))
})

function finishSear(baste) {
  const g = steak()
  advance(g, 90)
  assert.ok(g.grab('tongs') && g.use('pan'))
  advance(g, 90)
  g.cook.heat.left = 1
  elapsedUntil(g, (c) => c.degrees.pan <= 147, 90)
  for (const item of ['butter', 'garlic', 'rosemary']) g.items[item].place = 'pan'
  elapsedUntil(g, (c) => c.foam === 1, 45)
  assert.ok(g.use('spoon'))
  for (let i = 0; i < 3; i++) {
    if (baste) assert.ok(g.use('pan'))
    advance(g, 3)
  }
  advance(g, 26)
  return g
}

test('spooning hot butter warms the exposed face first and speeds up the center check', () => {
  const g = finishSear(true),
    plain = finishSear(false),
    c = g.cook
  assert.match(cookingStatus(g), /Basting/)
  assert.ok(c.surface[0] > plain.cook.surface[0] + 15)
  assert.equal(c.sear[0], plain.cook.sear[0])
  assert.ok(c.degrees.pan < plain.cook.degrees.pan)
  const time = elapsedUntil(g, (c) => c.core >= READY, 600)
  assert.ok(time < elapsedUntil(plain, (c) => c.core >= READY, 600))
  assert.equal(c.burn, 0)
  assert.equal(c.check, null)
  assert.ok(g.use('drawer') && g.use('probe') && g.use('pan'))
  assert.ok(c.check >= READY && !canLiftSteak(c))
  c.heat.left = 0
  assert.ok(g.use('sink') && g.use('tongs') && g.use('sink'))
  assert.ok(canLiftSteak(c) && g.use('pan'))
  const { core, carry, panned } = c
  advance(g, 25)
  assert.ok(c.core > core && c.carry < carry)
  assert.equal(c.rest, 0)
  assert.ok(g.use('plate'))
  advance(g, 180)
  assert.equal(c.rest, 180)
  assert.equal(c.panned, panned)
  assert.ok(c.peak > core && c.peak <= core + carry)
  assert.ok(c.core < c.peak)
})

function salmon() {
  const g = lesson('salmon')
  g.items.salmon.place = 'sheet'
  g.items.sheet.place = 'oven'
  g.cook.dial = 3
  g.cook.degrees.oven = 200
  g.cook.degrees.walls = 195
  return g
}

test('the cold tray loads the oven and opaque edges precede a safe salmon center', () => {
  const g = salmon(),
    c = g.cook
  advance(g, 15)
  assert.ok(c.degrees.oven < 199 && c.degrees.sheet < 100)
  assert.ok(c.surface[1] > c.surface[0] && c.surface[0] > c.core)
  advance(g, 285)
  assert.equal(fishStage(c), 1)
  assert.match(cookingStatus(g), /Opaque edges/)
  assert.ok(c.core < 40)
  const seconds = 300 + elapsedUntil(g, (c) => c.core >= READY, 480)
  assert.ok(seconds >= 630 && seconds <= 750)
  assert.equal(fishStage(c), 2)
  assert.equal(c.check, null)
  assert.match(c.alert, /mitt/)
})

test('a hot tray sustains carryover but cannot change an earlier under-temperature reading', () => {
  const g = salmon(),
    c = g.cook
  elapsedUntil(g, (c) => c.core >= READY - 1, 750)
  g.items.sheet.place = 'home'
  g.open.drawer = true
  assert.ok(g.grab('probe') && g.use('sheet'))
  const { check, roast } = c
  assert.ok(check < READY)
  const cold = salmon()
  cold.items.sheet.place = 'home'
  cold.cook = structuredClone(c)
  cold.cook.degrees.sheet = 20
  advance(cold, 60)
  advance(g, 60)
  assert.ok(c.core > cold.cook.core + 1 && c.core >= READY)
  assert.equal(c.check, check)
  assert.equal(c.roast, roast)
  assert.match(cookingStatus(g), /Wash probe/)
  assert.equal(g.use('sheet'), false)
  assert.ok(g.use('sink') && g.use('sheet'))
  assert.ok(c.check >= READY)
  const verified = c.check
  advance(g, 600)
  assert.ok(c.core < READY && c.peak >= verified)
  assert.equal(c.check, verified)
  assert.equal(fishStage(c), 2)
})

test('fine and accelerated kitchen steps agree through a flip, a boil and a full roast', () => {
  function temperatures(step) {
    const s = steak(),
      p = broth(3, 1, 74),
      f = salmon()
    advance(s, 90, step)
    s.cook.face = 1
    advance(s, 90, step)
    s.cook.heat.left = 1
    advance(s, 420, step)
    advance(p, 120, step)
    p.cook.heat.right = 1
    advance(p, 300, step)
    advance(f, 720, step)
    return [s.cook.core, p.cook.degrees.pot, p.cook.liquid * 100, f.cook.core]
  }
  const fine = temperatures(0.05)
  temperatures(0.6).forEach((value, i) => assert.ok(Math.abs(value - fine[i]) < 0.1))
})
