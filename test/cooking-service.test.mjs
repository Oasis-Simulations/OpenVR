import test from 'node:test'
import assert from 'node:assert/strict'
import { Kitchen } from '../games/cooking/game.js'
import { RECIPES } from '../games/cooking/recipes.js'
import { brothInPot, cookStep, heatAlert, LADLE, mixPot } from '../games/cooking/cooking.js'
import { servingTemp } from '../games/cooking/holding.js'
import { actionName } from '../games/cooking/controls.js'

const lesson = (name, options) =>
  new Kitchen(
    options,
    RECIPES.findIndex((r) => r.id === name),
  )
function use(g, ...actions) {
  for (const id of actions) assert.ok(g.use(id), [g.id, id, g.hands, g.notice].join(' '))
}
function advance(g, seconds) {
  for (let t = 0; t < seconds; t += 0.5) cookStep(g, Math.min(0.5, seconds - t))
  heatAlert(g)
}
function until(g, done) {
  for (let i = 0; i < 200 && !done(g); i++) {
    const a = g.guide()
    if (g.menu === 'timer') {
      g.setTimer(g.timerPreset())
      g.menu = ''
    } else if (a.wait) {
      g.hurry = true
      for (let j = 0; j < 500 && g.guide().wait; j++) g.tick(0.1)
      assert.ok(!g.guide().wait, a.text)
    } else use(g, a.target)
    g.tick(0.2)
  }
  assert.ok(done(g), g.id + ' stalled at ' + g.guide().text)
  return g
}

for (const { id } of RECIPES) {
  test(id + ' cannot be served after sitting out at the pass, even after a pause', () => {
    const g = until(lesson(id), (g) => g.canServe)
    const c = g.cook
    const left = 7200 - (id === 'caprese' ? c.exposure : c.holding)
    advance(g, left - 2)
    assert.ok(g.canServe)
    assert.ok(c.holdWarning)
    g.menu = 'pause'
    g.tick(0.5)
    assert.ok(g.canServe)
    g.menu = ''
    g.tick(0.5)
    assert.ok(c.expired)
    assert.equal(g.canServe, false)
    assert.equal(g.use('bell'), false)
    assert.equal(g.guide().target, 'chef')
    use(g, 'chef')
    assert.equal(g.completed.stars, 0)
    assert.equal(g.records[id], undefined)
    g.start(g.index)
    assert.equal(g.cook.expired, false)
  })

  test(id + ' can be served perfectly at guided pace with five seconds per action', () => {
    const g = lesson(id, { guidedClock: true })
    const clocks = new Set()
    let task,
      age = 0
    for (let i = 0; i < 7500 && !g.completed; i++) {
      if (g.menu === 'timer') {
        g.setTimer(g.timerPreset())
        g.menu = ''
      }
      const a = g.guide()
      const key = [a.step, a.target, a.verb, a.setting, a.wait].join('/')
      if (task !== key) {
        task = key
        age = 0
      }
      clocks.add(g.pace)
      if (!a.wait && age >= 50) {
        use(g, a.target)
        task = null
      } else {
        g.tick(0.1)
        age++
      }
    }
    assert.equal(g.completed?.score, 100, g.guide().text + ' ' + JSON.stringify(g.faults))
    assert.ok(clocks.has(12))
    if (id !== 'caprese') assert.ok(clocks.has(4))
  })
}

for (const name of ['eggs', 'steak', 'salmon', 'soup']) {
  test(name + ' cools before plating and keeps the elapsed holding time after transfer', () => {
    const g = until(
      lesson(name),
      (g) =>
        g.guide().verb === (name === 'soup' ? 'Scoop' : 'Lift') &&
        (name === 'soup' ? g.cook.finish : name === 'eggs' ? g.cook.eggPeak >= 71 : g.cook.check >= 63),
    )
    advance(g, 90 * 60)
    assert.ok(g.cook.holding > 3600)
    assert.ok(!g.cook.expired)
    until(g, (g) => g.canServe)
    assert.ok(servingTemp(g) < 42)
    advance(g, 60 * 60)
    assert.ok(g.cook.expired)
    assert.ok(!g.canServe)
  })
}
for (const name of ['steak', 'salmon']) {
  test(name + ' warms on removal and retains cumulative exposure between fridge visits', () => {
    const g = lesson(name)
    use(g, 'fridge', name)
    const c = g.cook
    advance(g, 3900)
    assert.ok(c.core > 12 && c.core < 20)
    g.putBack(0)
    use(g, 'soap')
    for (let i = 0; i < 4; i++) g.tick(0.5)
    assert.ok(!g.dirty)
    advance(g, 7300)
    assert.ok(!c.expired)
    assert.ok(c.core < 6)
    assert.ok(g.grab(name, 1))
    advance(g, 3300)
    assert.ok(c.expired)
  })
}

for (const name of ['steak', 'salmon', 'eggs']) {
  test(name + ' in either hand blocks service until both hands are washed', () => {
    for (const hand of [0, 1]) {
      const g = until(lesson('caprese'), (g) => g.canServe)
      g.door('fridge', true)
      assert.ok(g.grab(name, hand))
      g.door('fridge', false)
      assert.equal(g.use('bell', 1 - hand), false)
      assert.equal(g.guide().target, 'soap')
      assert.ok(g.putBack(hand))
      assert.ok(g.dirty)
      assert.equal(g.use('bell'), false)
      until(g, (g) => g.completed)
      assert.equal(g.completed.score, 100)
    }
  })
}

test('cooked steak rejects contaminated tongs and the empty raw tray rejects seasoning', () => {
  const g = until(lesson('steak'), (g) => g.cook.check >= 63)
  assert.ok(g.tongsDirty)
  const face = g.cook.face
  use(g, 'tongs')
  assert.equal(g.use('pan'), false)
  assert.match(g.notice, /Wash/)
  assert.equal(g.cook.face, face)
  until(g, (g) => g.cook.plate.main)
  use(g, 'stoveSalt')
  assert.equal(g.use('rest', 0, { explicitPour: true }), false)
  assert.equal(g.cook.salt, 1)
  until(g, (g) => g.completed)
  assert.equal(g.completed.score, 100)
})

test('raw egg residue must be washed off the spatula before plating', () => {
  const g = until(lesson('eggs'), (g) => g.cook.folds === 5)
  assert.ok(g.spatulaDirty)
  assert.equal(g.canRest(0), false)
  g.putBack(0)
  assert.equal(g.stationOf('spatula'), 'sink')
  g.whiskDirty = true
  g.items.chives.cuts = 0
  advance(g, 65)
  assert.equal(g.guide().setting, 0)
  use(g, 'left', 'spatula')
  assert.equal(g.use('pan'), false)
  assert.match(g.notice, /Wash/)
  use(g, 'sink')
  assert.ok(!g.spatulaDirty)
  until(g, (g) => g.completed)
  assert.equal(g.completed.score, 100)
})

test('emergency shutoff during a wash prevents a burn and requires a fresh wash', () => {
  const g = lesson('eggs')
  use(g, 'fridge', 'butter', 'pan', 'eggs', 'fridge', 'left', 'left', 'left')
  advance(g, 150)
  assert.match(g.cook.alert, /Turn off/)
  use(g, 'mix', 'soap')
  assert.ok(g.washing)
  use(g, 'left')
  assert.ok(!g.washing && g.dirty)
  assert.equal(g.cook.heat.left, 0)
  advance(g, 210)
  assert.ok(g.cook.burn < 100)
  assert.equal(g.guide().target, 'soap')
})

test('the bell rejects a hot stockpot in a mitt even with a free hand', () => {
  const g = until(lesson('soup'), (g) => g.canServe)
  use(g, 'mitt', 'potHandle')
  assert.equal(g.use('bell', 1), false)
  assert.equal(g.guide().target, 'rearPot')
  use(g, 'rearPot', 'bell')
  assert.equal(g.completed.score, 100)
})

test('stock dilutes a reduced base by its remaining water mass', () => {
  const mix = (drying) => {
    const c = lesson('soup').cook
    mixPot(c, 'tomato')
    c.degrees.pot = 100
    c.drying = drying
    mixPot(c, 'stock')
    return c
  }
  const fresh = mix(150),
    reduced = mix(380)
  assert.ok(reduced.liquid < fresh.liquid && reduced.liquid > 0.5)
  assert.ok(reduced.degrees.pot < fresh.degrees.pot)
})

test('a ladle is a separate portion until tipped into the bowl or back into the pot', () => {
  const g = until(lesson('soup'), (g) => g.hands[0] === 'ladle')
  const c = g.cook
  const total = c.liquid
  use(g, 'pot')
  const scoop = c.ladleTemp
  assert.equal(brothInPot(c), total - LADLE)
  assert.ok(g.grab('stock', 1))
  assert.ok(g.use('pot', 1))
  assert.ok(c.degrees.pot < scoop)
  advance(g, 30)
  assert.ok(c.ladleTemp < scoop && c.ladleTemp > c.degrees.pot)
  const first = c.ladleTemp
  use(g, 'plate')
  assert.equal(c.servingTemp, first)
  use(g, 'pot')
  const detached = brothInPot(c)
  advance(g, 40)
  const temp = c.degrees.pot
  g.spill(0, true)
  assert.equal(c.ladleTemp, null)
  assert.ok(brothInPot(c) > detached)
  assert.ok(c.degrees.pot < temp)
  use(g, 'pot', 'plate')
  assert.equal(c.plate.soup, 2)
  const serving = c.servingTemp
  g.items.pot.place = 'home'
  g.dial('right', 1, 3)
  advance(g, 1800)
  assert.ok(c.residueBurn > 0)
  assert.ok(c.servingTemp < serving)
  assert.equal(c.burn, 0)
  assert.match(c.alert, /dry/)
})

for (const id of ['salmon', 'steak']) {
  test(id + ' does not return to its raw timer after cooking', () => {
    const g = until(lesson(id), (g) => g.cook.check >= 63)
    const c = g.cook
    assert.ok(c.core > 60)
    c.exposure = 7198
    c.holdWarning = true
    if (id === 'steak') g.dial('left', 1, 0)
    advance(g, 10)
    assert.ok(c.core > 60)
    assert.equal(c.exposure, 7198)
    assert.equal(c.holding, 0)
    assert.ok(!c.holdWarning && !c.expired)
    until(g, (g) => g.completed)
    assert.equal(g.completed.score, 100)
  })
}
for (const id of ['eggs', 'soup', 'salmon', 'steak']) {
  test(id + ' keeps a loaded serving utensil safe from raw ingredients in either hand', () => {
    for (const h of [0, 1]) {
      const g = until(lesson(id), (g) => Object.values(g.load).some((x) => x && x !== 'raw'))
      const tool = g.hands[0]
      if (h) {
        const place = id === 'soup' ? 'pot' : id === 'salmon' ? 'sheet' : 'pan'
        g.putBack(0)
        assert.ok(g.grab(tool, 1))
        assert.ok(g.use(place, 1))
      }
      const food = g.load[tool]
      assert.ok(food)
      g.door('fridge', true)
      for (const raw of ['steak', 'salmon', 'eggs']) {
        if (raw === id) continue
        assert.equal(g.grab(raw, 1 - h), false)
        assert.equal(g.load[tool], food)
        assert.equal(g.hands[1 - h], null)
      }
      g.door('fridge', false)
      assert.ok(g.use('plate', h))
      g.putBack(h)
      until(g, (g) => g.completed)
      assert.equal(g.completed.score, 100)
    }
  })
}
for (const [id, delay] of [
  ['eggs', 690],
  ['soup', 810],
]) {
  test(id + ' gets cold even if left in the cookware until the last second', () => {
    const g = until(lesson(id), (g) => (id === 'soup' ? g.hands[0] === 'ladle' : g.guide().verb === 'Lift'))
    advance(g, delay)
    until(g, (g) => g.canServe)
    assert.ok(servingTemp(g) < 42)
    use(g, 'bell')
    assert.equal(g.completed.score, 92)
    assert.ok(g.faults.cold)
  })
}

test('a checked but pale steak on the rear burner must return to the front before relighting', () => {
  const g = until(lesson('steak'), (g) => g.cook.face === 1)
  g.dial('left', 1, 1)
  for (let i = 0; i < 1600 && g.cook.core < 68; i++) advance(g, 1)
  use(g, 'drawer', 'probe', 'pan')
  assert.ok(g.cook.check >= 68)
  assert.ok(g.cook.sear[1] < 78)
  g.dial('left', 1, 0)
  use(g, 'mitt', 'panHandle', 'rearPan')
  assert.equal(g.guide().target, 'mitt')
  until(g, (g) => g.loc('pan') === 'home')
  assert.equal(g.guide().target, 'left')
  assert.ok(g.use('left'))
})
test('scorching a second steak face stops the fast clock and prompts cooling before butter', () => {
  const g = until(lesson('steak'), (g) => g.cook.face === 1)
  advance(g, 180)
  g.dial('left', 1, 1)
  g.hurry = true
  g.tick(0.1)
  assert.equal(g.hurry, false)
  assert.match(g.cook.alert, /off/)
  assert.equal(g.guide().setting, 0)
  use(g, 'left')
  assert.ok(g.guide().wait)
  assert.match(g.guide().text, /cool/)
  until(g, (g) => g.completed)
  assert.ok(g.completed.score > 0 && g.completed.score < 100)
})
test('basting cues wait for the butter to foam again after a break', () => {
  const g = until(lesson('steak'), (g) => g.cook.bastes === 3)
  g.dial('left', 1, 0)
  advance(g, 156)
  g.dial('left', 1, 1)
  assert.ok(g.cook.foam < 1)
  assert.ok(g.guide().wait)
  assert.match(g.guide().text, /foam/)
})
test('a cold sweep cannot replace scraping the bottom of a hot pot during recovery', () => {
  const g = until(lesson('soup'), (g) => g.cook.boiled)
  const c = g.cook
  advance(g, 1040)
  assert.ok(c.burn > 0 && !c.expired && c.burn < 100)
  until(g, (g) => c.stock > 1 && c.heat.right === 1)
  assert.ok(c.degrees.pot < 65)
  use(g, 'spoon', 'pot')
  assert.equal(c.simmerStirs, 0)
  assert.ok(g.guide().wait)
  until(g, (g) => g.guide().gesture === 'stir')
  assert.ok(c.degrees.pot > 65)
  assert.ok(!g.hurry)
  use(g, 'pot')
  assert.equal(c.unstirred, 0)
  assert.equal(c.simmerStirs, 1)
  until(g, (g) => g.canServe)
  assert.ok(c.burn < 100)
})

test('lowering to a guided simmer never cycles through off or flares the burner', () => {
  const g = until(lesson('soup'), (g) => g.cook.boiled)
  assert.equal(g.cook.heat.right, 3)
  assert.equal(g.guide().setting, 1)
  const events = g.events.length
  use(g, 'right')
  assert.equal(g.cook.heat.right, 1)
  assert.equal(g.events.slice(events).filter((e) => e.type === 'switch').length, 1)
})

test('new pickups clear stale prep confirmations but leave alarms and warnings visible', () => {
  const g = until(lesson('eggs'), (g) => g.chopped('chives'))
  assert.ok(g.noteTime > 0 && /ready/i.test(g.notice))
  g.door('fridge', true)
  use(g, 'eggs')
  assert.equal(g.noteTime, 0)
  g.feedback('Hot handle', 'warn')
  assert.ok(g.grab('mitt', 1))
  assert.ok(g.noteTime > 0)
  g.setTimer(1)
  g.tick(0.1)
  assert.match(g.notice, /Time’s up/)
  assert.ok(g.grab('knife', 1))
  assert.ok(g.noteTime > 0)
})

test('close the hot oven as soon as the tray is out, then check doneness without suggesting a second bake', () => {
  const g = until(
    lesson('salmon'),
    (game) => game.cook.roast > 0 && game.loc('sheet') === 'home' && game.cook.core >= 63,
  )
  assert.equal(g.open.oven, true)
  assert.equal(g.guide().target, 'oven')
  assert.equal(g.hands[0], 'mitt')
  assert.equal(actionName(g, 'sheet'), 'Use probe')
  assert.equal(g.use('sheet'), false)
  assert.equal(g.loc('sheet'), 'home')
  use(g, 'oven')
  assert.equal(g.open.oven, false)
  assert.equal(g.guide().target, 'drawer')
  until(g, (game) => game.completed)
  assert.equal(g.completed.score, 100)
})
