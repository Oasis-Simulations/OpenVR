import assert from 'node:assert/strict'
import test from 'node:test'
import { actionName, controls, targetTitle } from '../games/cooking/controls.js'
import { READY, SET } from '../games/cooking/cooking.js'
import { Kitchen } from '../games/cooking/game.js'
import { RECIPES } from '../games/cooking/recipes.js'
import { gestureFor } from '../games/cooking/technique.js'

function kitchen(lesson = 'eggs', xr = false) {
  const g = new Kitchen(
    {},
    RECIPES.findIndex(({ id }) => id === lesson),
  )
  const app = controls(g, { refresh() {} }, { unlock() {}, voice() {} })
  app.input = { cancel() {}, go() {} }
  app.vr = { active: xr, go() {} }
  return { g, app }
}

for (const xr of [false, true]) {
  test((xr ? 'XR' : 'Desktop') + ' cancellation keeps the book, pause menu and cooking clock intact', () => {
    const { g, app } = kitchen('eggs', xr)
    g.dial('left', 1, 3)
    g.setTimer(60)
    g.tick(0.25)
    const clock = () => [g.time, g.timer.remaining, g.cook.degrees.pan]
    const initial = clock()
    const page = xr ? -2 : 1
    app.command('back')
    app.command('book')
    app.command('page:' + page)
    app.command('confirm')
    assert.equal(g.menu, 'confirm')
    for (const menu of ['book', 'pause']) {
      app.command('back')
      assert.equal(g.menu, menu)
      assert.equal(app.selected, g.index)
      assert.equal(app.section, page)
      g.tick(0.5)
      assert.deepEqual(clock(), initial)
    }
    app.command('back')
    assert.equal(g.menu, '')
    g.tick(0.5)
    assert.ok(g.timer.remaining < initial[1])
    assert.ok(g.cook.degrees.pan > initial[2])
  })
}

test('a book opened directly returns to cooking only after closing the book itself', () => {
  const { g, app } = kitchen()
  app.command('book')
  app.command('confirm')
  app.command('back')
  assert.equal(g.menu, 'book')
  app.command('back')
  assert.equal(g.paused, false)
})

test('back from the XR timer returns to Pause, even when a wash prevents opening the timer', () => {
  const { g, app } = kitchen('steak', true)
  g.setTimer(47)
  app.command('pause')
  app.command('timer')
  assert.equal(g.menu, 'timer')
  assert.equal(g.timerEdit, 47)
  app.command('time:60')
  app.command('back')
  assert.equal(g.menu, 'pause')
  assert.equal(g.timer.remaining, 47)
  app.command('resume')
  assert.ok(app.use('soap'))
  app.command('pause')
  app.command('timer')
  assert.equal(g.menu, 'pause')
  g.tick(0.5)
  assert.equal(g.washing, 20)
  assert.equal(g.timer.remaining, 47)
})

test('help switches unwind without cycles, and explicit resume, travel and retry clear the path', () => {
  const { g, app } = kitchen()
  app.command('pause')
  app.command('help')
  app.command('vrHelp')
  app.command('back')
  assert.equal(g.menu, 'help')
  for (let n = 0; n < 3; n++) {
    app.command('vrHelp')
    app.command('help')
  }
  app.command('back')
  assert.equal(g.menu, 'pause')
  app.command('back')
  assert.equal(g.menu, '')
  for (const end of ['resume', 'go:prep', 'retry']) {
    app.command('pause')
    app.command(end === 'go:prep' ? 'stations' : 'book')
    if (end === 'retry') app.command('confirm')
    app.command(end)
    assert.equal(g.paused, false)
    assert.ok(app.use('ovenTimer'))
    app.command('back')
    assert.equal(g.menu, '')
  }
})

test('the review remains the root menu when closing the recipe book or photo', () => {
  const { g, app } = kitchen()
  g.completed = { score: 100 }
  g.menu = 'result'
  for (const screen of ['inspect', 'book']) {
    app.command(screen)
    app.command('back')
    assert.equal(g.menu, 'result')
    app.command('back')
    assert.equal(g.menu, 'result')
  }
})

test('a seasoning over a finished vessel advertises the pickup a click actually performs', () => {
  for (const [lesson, vessel, tool] of [
    ['eggs', 'mix', 'salt'],
    ['salmon', 'sheet', 'pepper'],
    ['caprese', 'plate', 'stoveSalt'],
  ]) {
    for (const hand of [0, 1]) {
      for (const handsOn of [true, false]) {
        const { g, app } = kitchen(lesson, hand === 1)
        g.handsOn = handsOn
        g.assist = !hand
        if (lesson === 'eggs') {
          g.items.eggs.place = 'mix'
          Object.assign(g.cook, { cracked: 3, whisk: 5, salt: 1 })
        } else {
          Object.assign(g.cook, { oil: 1, salt: 1 })
          if (lesson === 'salmon') {
            g.cook.pepper = 1
            g.items.lemon.place = 'sheet'
            Object.assign(g.items.salmon, { place: 'sheet', dry: true })
          }
        }
        assert.ok(g.grab(tool, hand))
        const guide = g.guide()
        assert.notEqual(guide.target, vessel)
        assert.equal(gestureFor(g, vessel, hand), undefined)
        assert.equal(gestureFor(g, vessel, hand, { explicitPour: true }), 'pour')
        assert.equal(actionName(g, vessel, hand, guide), 'Pick up')
        const before = { ...g.cook }
        assert.ok(app.use(vessel, hand))
        assert.equal(g.hands[hand], vessel)
        assert.deepEqual(g.cook, before)
      }
    }
  }
})

test('an unfinished bowl keeps its seasoning gesture and uses only the pointing hand', () => {
  const { g, app } = kitchen('eggs', true)
  g.items.eggs.place = 'mix'
  g.cook.cracked = 3
  assert.ok(g.grab('salt', 1))
  assert.ok(g.grab('knife', 0))
  assert.equal(actionName(g, 'mix', 0), 'Pick up')
  assert.equal(actionName(g, 'mix', 1), 'Tilt to sprinkle')
  assert.equal(app.use('mix', 1), false)
  assert.equal(g.noteKind, 'technique')
  assert.equal(g.cook.salt, 0)
  g.handsOn = false
  assert.equal(actionName(g, 'mix', 1), 'Sprinkle')
  assert.ok(app.use('mix', 1))
  assert.equal(g.cook.salt, 1)
  assert.equal(g.hands[1], 'salt')
  assert.ok(g.grab('whisk', 0))
  assert.equal(actionName(g, 'mix', 0), 'Whisk')
  assert.ok(app.use('mix', 0))
  assert.equal(g.cook.whisk, 1)
})

test('switching tools and vessels does not announce an unrelated tool action', () => {
  for (const [tool, target] of [
    ['spoon', 'mix'],
    ['knife', 'plate'],
    ['ladle', 'sheet'],
    ['tongs', 'plate'],
    ['whisk', 'sheet'],
    ['pepper', 'steak'],
  ]) {
    const { g, app } = kitchen()
    g.open.fridge = true
    assert.ok(g.grab(tool))
    assert.equal(actionName(g, target), 'Pick up')
    assert.ok(app.use(target))
    assert.equal(g.hands[0], target)
    assert.equal(g.loc(tool), 'home')
  }
})

test('steak, its tray and the skillet reflect each stage of using tongs', () => {
  const { g, app } = kitchen('steak', true)
  Object.assign(g.items.steak, { place: 'rest', placed: true, dry: true })
  Object.assign(g.cook, { oil: 1, salt: 1, pepper: 1 })
  g.cook.degrees.pan = 190
  assert.ok(g.grab('tongs', 1))
  assert.equal(actionName(g, 'steak', 1), 'Dip to lift')
  assert.equal(actionName(g, 'rest', 1), 'Dip to lift')
  g.handsOn = false
  assert.equal(actionName(g, 'steak', 1), 'Lift')
  assert.ok(app.use('steak', 1))
  assert.equal(g.load.tongs, 'raw')
  assert.equal(actionName(g, 'rest', 1), 'Set down')
  assert.equal(actionName(g, 'pan', 1), 'Lay down')
  assert.ok(app.use('pan', 1))
  assert.equal(actionName(g, 'pan', 1), 'Flip')
  assert.ok(app.use('pan', 1))
  assert.equal(g.cook.face, 1)
  Object.assign(g.cook, { check: READY, bastes: 3, sear: [90, 90] })
  g.tongsDirty = false
  assert.equal(actionName(g, 'pan', 1), 'Lift')
  assert.ok(app.use('pan', 1))
  assert.equal(g.load.tongs, 'steak')
  assert.equal(actionName(g, 'plate', 1), 'Plate')
  assert.ok(app.use('plate', 1))
  assert.ok(g.cook.plate.main)
})

test('a loaded ladle pours, an empty one can switch to the bowl', () => {
  const { g, app } = kitchen('soup')
  g.items.pot.place = 'rear'
  Object.assign(g.cook, { stock: 1, liquid: 1, simmer: 720, finish: 1 })
  assert.ok(g.grab('ladle'))
  assert.equal(actionName(g, 'pot'), 'Dip to scoop')
  assert.ok(app.use('pot', 0, { physical: true }))
  assert.equal(actionName(g, 'plate'), 'Tilt to pour')
  assert.equal(actionName(g, 'knife'), 'Set food down')
  g.handsOn = false
  assert.equal(actionName(g, 'plate'), 'Pour')
  assert.ok(app.use('plate'))
  assert.equal(g.cook.plate.soup, 1)
  assert.equal(actionName(g, 'plate'), 'Pick up')
  assert.ok(app.use('plate'))
  assert.equal(g.hands[0], 'plate')
})

test('a guided shutoff caption follows the assisted tap and emergency behavior', () => {
  for (const assist of [false, true]) {
    const { g, app } = kitchen()
    g.assist = assist
    g.items.eggs.place = 'pan'
    g.items.chives.cuts = g.cutsNeeded('chives')
    Object.assign(g.cook, { cracked: 3, salt: 1, whisk: 5, eggPeak: SET })
    g.cook.heat.left = 1
    assert.equal(g.guide().setting, 0)
    assert.equal(actionName(g, 'left'), assist ? 'Turn off' : 'Turn dial')
    assert.ok(app.use('left'))
    assert.equal(g.cook.heat.left, assist ? 0 : 2)
    g.cook.heat.left = 1
    g.cook.danger = 2
    g.washing = 9
    assert.equal(actionName(g, 'left'), 'Turn off')
    assert.ok(app.use('left'))
    assert.equal(g.cook.heat.left, 0)
  }
})

test('wash captions distinguish produce, clean hands, dirty tools and raw food', () => {
  const { g, app } = kitchen()
  assert.ok(g.grab('tomato'))
  assert.equal(actionName(g, 'soap'), 'Wash hands')
  assert.equal(actionName(g, 'tap'), 'Rinse')
  assert.equal(actionName(g, 'board'), 'Rinse first')
  assert.ok(app.use('tap'))
  assert.equal(actionName(g, 'board'), 'Place')
  assert.ok(app.use('board'))
  assert.equal(actionName(g, 'board'), 'Pick up')
  assert.ok(app.use('board'))
  assert.equal(g.hands[0], 'tomato')
  assert.ok(g.grab('whisk'))
  g.whiskDirty = true
  assert.equal(actionName(g, 'soap'), 'Wash tool')
  assert.ok(app.use('soap'))
  assert.equal(g.whiskDirty, false)
  assert.equal(g.washing, 0)
  assert.ok(app.use('fridge'))
  assert.ok(app.use('eggs'))
  assert.equal(actionName(g, 'sink'), 'Do not wash')
  assert.equal(actionName(g, 'mix'), 'Tap the rim')
  assert.ok(app.use('mix', 0, { physical: true }))
  assert.equal(actionName(g, 'mix'), 'Tap the rim')
  assert.equal(actionName(g, 'spoon'), 'Wash hands first')
})

test('a hot baking tray requires a mitt and a ruined batch can be discarded via the tray', () => {
  const { g, app } = kitchen('salmon')
  Object.assign(g.cook, { pepper: 1, salt: 1, oil: 1 })
  g.items.lemon.place = 'sheet'
  g.items.sheet.place = 'oven'
  g.cook.degrees.sheet = 120
  g.open.oven = true
  assert.ok(g.grab('pepper'))
  assert.equal(actionName(g, 'sheet'), 'Use mitt')
  assert.equal(app.use('sheet'), false)
  assert.ok(g.grab('mitt'))
  assert.equal(actionName(g, 'sheet'), 'Remove tray')
  assert.ok(app.use('sheet'))
  assert.equal(g.loc('sheet'), 'home')
  g.cook.burn = 100
  assert.equal(actionName(g, 'sheet'), 'Discard batch')
  assert.ok(app.use('sheet'))
  assert.ok(g.completed.failed)
})

test('cut food keeps its own name and an occupied board can receive another ingredient', () => {
  const { g, app } = kitchen('caprese')
  Object.assign(g.items.tomato, { clean: true, cuts: 3, place: 'board', slot: 0 })
  Object.assign(g.items.garlic, { clean: true, cuts: 3, place: 'board', slot: 1 })
  assert.equal(targetTitle(g, 'tomato'), 'Tomato slices')
  assert.equal(targetTitle(g, 'garlic'), 'Garlic')
  assert.ok(app.use('fridge'))
  assert.ok(app.use('mozzarella'))
  assert.ok(app.use('fridge'))
  assert.equal(actionName(g, 'tomato'), 'Place')
  assert.ok(app.use('tomato'))
  assert.equal(g.loc('mozzarella'), 'board')
})

test('a guided dial tap uses its stated setting and a wrist twist retains manual detents', () => {
  const { g, app } = kitchen('salmon')
  assert.equal(actionName(g, 'dial'), 'Set to 200°C')
  assert.ok(app.use('dial'))
  assert.equal(g.cook.dial, 3)
  g.dial('dial', 1, 0)
  assert.ok(app.use('dial', 0, { tuning: true }))
  assert.equal(g.cook.dial, 1)
  assert.ok(app.use('dial', 0, { tuning: true, reverse: true }))
  assert.equal(g.cook.dial, 0)
  g.assist = false
  assert.equal(actionName(g, 'dial'), 'Turn dial')
  assert.ok(app.use('dial'))
  assert.equal(g.cook.dial, 1)
})
