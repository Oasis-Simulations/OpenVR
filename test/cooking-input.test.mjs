import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D, PerspectiveCamera, Vector3 } from 'three'
import { controls } from '../games/cooking/controls.js'
import { Kitchen } from '../games/cooking/game.js'
import { desktopInput } from '../games/cooking/inputs.js'
import { COUNTER, movable, stations } from '../games/cooking/layout.js'
import { RECIPES } from '../games/cooking/recipes.js'
import { targets, positionOf } from '../games/cooking/targets.js'

// Exercise the installed pointer listeners with real camera rays and recipe
// operations. Only the event targets and the visual feedback slots are stubs.
function setup(t, lesson = 'caprese', width = 844, height = 390) {
  const canvas = Object.assign(new EventTarget(), {
    clientWidth: width,
    clientHeight: height,
    classList: { add() {}, remove() {} },
    style: {},
    focus() {},
    setPointerCapture() {},
  })
  const stick = Object.assign(new EventTarget(), {
    firstElementChild: { style: {} },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    setPointerCapture() {},
  })
  const elements = {
    stick,
    blink: { style: {} },
    ticket: { getBoundingClientRect: () => ({ right: 0, bottom: 0 }) },
  }
  const previous = { window: globalThis.window, document: globalThis.document }
  globalThis.window = new EventTarget()
  globalThis.document = { getElementById: (id) => elements[id] }
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[name]
      else globalThis[name] = value
    }
  })
  const g = new Kitchen(
    { motion: false },
    RECIPES.findIndex((r) => r.id === lesson),
  )
  const volumes = targets(g)
  const app = controls(g, volumes, { unlock() {}, voice() {} })
  const pose = { ...stations.prep }
  const camera = new PerspectiveCamera(63, width / height, 0.022, 42)
  const items = {}
  for (const id of movable) {
    const obj = (items[id] = new Object3D())
    obj.position.copy(positionOf(g, id))
  }
  const view = {
    camera,
    pose,
    items,
    renderer: { domElement: canvas, xr: { isPresenting: false } },
    updateCamera() {
      camera.position.set(pose.x, pose.eye, pose.z)
      camera.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ')
      camera.updateMatrixWorld()
    },
  }
  const visuals = { pointers: [{}], placements: [null], gestures: [null] }
  const input = (app.input = desktopInput(app, view, g, volumes, visuals))
  input.go('prep')
  const at = (id) => {
    const { x, y } = input.project(volumes.get(id))
    return [x, y]
  }
  const project = (x, y, z) => {
    const p = new Vector3(x, y, z).project(camera)
    return [((p.x + 1) * width) / 2, ((1 - p.y) * height) / 2]
  }
  const send = (target, type, props) => target.dispatchEvent(Object.assign(new Event(type), props))
  const pointer = (type, [clientX, clientY], pointerId = 1, props = {}, target = canvas) =>
    send(target, 'pointer' + type, { clientX, clientY, pointerId, button: 0, pointerType: 'touch', ...props })
  const key = (code, down = true) => send(window, down ? 'keydown' : 'keyup', { code })
  const frame = () => input.frame(1 / 60)
  const dragPoint = () => {
    const p = visuals.pointers[0].drag
    assert.ok(p)
    return [((1 + p.x) * width) / 2, ((1 - p.y) * height) / 2]
  }
  return {
    g,
    app,
    input,
    volumes,
    view,
    visuals,
    at,
    project,
    pointer,
    key,
    frame,
    send,
    canvas,
    stick,
    dragPoint,
  }
}

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-6, actual + ' differs from ' + expected)
}

function prepareTomato(app) {
  for (const id of ['tomato', 'sink', 'board', 'knife']) assert.ok(app.use(id))
}

test('the lift can be the only sample that reaches the cut line', (t) => {
  const { g, app, at, pointer } = setup(t)
  prepareTomato(app)
  const [x, y] = at('tomato')
  pointer('down', [x, y])
  pointer('move', [x, y + 10])
  pointer('up', [x, y + 35])
  assert.equal(g.items.tomato.cuts, 1)
  pointer('down', [x, y])
  pointer('up', [x, y + 35])
  assert.equal(g.items.tomato.cuts, 2)
  pointer('down', [x, y])
  pointer('cancel', [x, y + 35])
  assert.equal(g.items.tomato.cuts, 2)
})

test('coalesced mouse samples preserve both the downstroke and lift', (t) => {
  const { g, app, at, pointer } = setup(t)
  prepareTomato(app)
  const [x, y] = at('tomato')
  const mouse = { pointerType: 'mouse' }
  pointer('down', [x, y], 1, mouse)
  pointer('move', [x, y - 13], 1, {
    ...mouse,
    getCoalescedEvents: () => [9, 30, 8, -13].map((dy) => ({ clientX: x, clientY: y + dy })),
  })
  pointer('up', [x, y + 29], 1, mouse)
  assert.equal(g.items.tomato.cuts, 2)
})

test('adding and lifting a turning finger keeps the drag and release on the same landing', (t) => {
  const { g, at, project, pointer, frame, dragPoint, visuals } = setup(t)
  const knife = at('knife')
  const [x, y] = project(0.025, COUNTER, 0.481)
  pointer('down', knife)
  pointer('move', [x, y])
  frame()
  assert.equal(visuals.placements[0]?.target, 'surface')
  pointer('down', [x + 64, y], 2)
  pointer('move', [x, y - 64], 2)
  near(g.items.knife.yaw, Math.PI / 2)
  near(dragPoint()[0], x)
  near(dragPoint()[1], y)
  pointer('up', [x, y])
  pointer('move', [x + 8, y - 64], 2)
  frame()
  near(dragPoint()[0], x + 8)
  near(dragPoint()[1], y)
  const plan = visuals.placements[0]
  assert.equal(plan?.target, 'surface')
  pointer('up', [x + 8, y - 64], 2)
  assert.equal(g.loc('knife'), 'loose')
  near(g.items.knife.loose.x, plan.point.x)
  near(g.items.knife.loose.z, plan.point.z)
  near(g.items.knife.yaw, plan.yaw)
})

test('a two-finger pickup releases at its centroid even if the second finger lifts last', (t) => {
  const { g, at, project, pointer, frame, visuals } = setup(t)
  const [x, y] = at('tomato')
  g.items.tomato.clean = true
  const [bx, by] = project(-0.22, 0.98, 0.38)
  pointer('down', [x, y - 27])
  pointer('down', [x, y + 27], 2)
  for (let i = 1; i <= 8; i++) {
    const cx = x + ((bx - x) * i) / 8
    const cy = y + ((by - y) * i) / 8
    pointer('move', [cx, cy - 27])
    pointer('move', [cx, cy + 27], 2)
  }
  frame()
  assert.equal(visuals.placements[0]?.target, 'board')
  pointer('up', [bx, by - 27])
  pointer('up', [bx, by + 27], 2)
  assert.equal(g.loc('tomato'), 'board')
})

test('a grip can move straight to the support hand when dragging a new ingredient', (t) => {
  const { g, at, app, pointer, view } = setup(t)
  assert.ok(app.use('plate'))
  view.items.plate.position.set(0.3, 1, 0.6)
  const [x, y] = at('onion')
  pointer('down', [x, y])
  pointer('move', [x - 25, y - 10])
  assert.deepEqual(g.hands, ['onion', 'plate'])
  near(view.pose.yaw, stations.prep.yaw)
  pointer('cancel', [x - 25, y - 10])
  assert.deepEqual(g.hands, ['plate', null])
  assert.equal(g.loc('onion'), 'home')
})

test('walking away during a utensil drag releases contact without undoing the grab', (t) => {
  const { g, at, pointer, input, frame, stick, view, visuals } = setup(t, 'soup')
  input.go('stove')
  const spoon = at('spoon')
  const pot = at('pot')
  pointer('down', spoon)
  pointer('move', pot)
  assert.equal(g.hands[0], 'spoon')
  pointer('down', [75, 50], 2, {}, stick)
  frame()
  assert.ok(view.pose.x > stations.stove.x)
  assert.equal(g.hands[0], 'spoon')
  assert.ok(visuals.pointers[0].drag)
  pointer('up', [75, 50], 2, {}, stick)
  pointer('cancel', pot)
  assert.equal(g.loc('spoon'), 'home')
})

test('a camera drag gives the same turn whether samples arrive slowly or in one move', (t) => {
  const { view, input, pointer } = setup(t)
  const pan = (samples) => {
    input.go('prep')
    pointer('down', [350, 55])
    for (const dx of samples) pointer('move', [350 + dx, 55])
    pointer('up', [430, 55])
    return view.pose.yaw
  }
  const one = pan([80])
  assert.ok(Math.abs(one) > 0.2)
  near(pan([2, 4, 7, 10, 13, 80]), one)
})

test('Shift-wheel and keyboard turns follow a dragged ingredient, then the pile after its drop', (t) => {
  const { g, view, at, pointer, key, frame, send, canvas } = setup(t)
  const [x, y] = at('tomato')
  g.items.tomato.clean = true
  const [bx, by] = at('board')
  pointer('down', [x, y], 1, { pointerType: 'mouse' })
  pointer('move', [bx, by], 1, { pointerType: 'mouse' })
  const fov = view.camera.fov
  const wheel = ([clientX, clientY], deltaX, deltaY) =>
    send(canvas, 'wheel', { clientX, clientY, deltaX, deltaY, shiftKey: true })
  wheel([bx, by], 0, 50)
  near(g.items.tomato.yaw, -0.25)
  key('KeyZ')
  frame()
  key('KeyZ', false)
  near(g.items.tomato.yaw, -0.25 + 2.95 / 60)
  pointer('up', [bx, by], 1, { pointerType: 'mouse' })
  assert.equal(g.loc('tomato'), 'board')
  wheel(at('tomato'), -50, 0)
  near(g.items.tomato.yaw, 2.95 / 60)
  near(view.camera.fov, fov)
})

test('pinching fingers through each other does not reverse a dish or wind the heat dial', (t) => {
  const { g, input, at, pointer } = setup(t)
  for (const [station, id] of [
    ['prep', 'plate'],
    ['stove', 'left'],
  ]) {
    input.go(station)
    const [x, y] = at(id)
    pointer('down', [x, y])
    pointer('down', [x - 18, y], 2)
    pointer('move', [x - 2, y], 2)
    pointer('move', [x + 18, y], 2)
    pointer('up', [x + 18, y], 2)
    pointer('up', [x, y])
    near(g.items.plate.yaw, 0)
    assert.equal(g.cook.heat.left, 0)
    assert.deepEqual(g.hands, [null, null])
  }
})

test('turning along a foreshortened plate rim follows the dish, including one held in hand', (t) => {
  const { g, app, view, project, pointer } = setup(t)
  const plate = view.items.plate
  for (const held of [false, true]) {
    if (held) {
      assert.ok(app.use('plate'))
      plate.position.set(0.21, 1.09, 0.47)
    }
    const { x, y, z } = plate.position
    const rim = (theta) => project(x + 0.151 * Math.cos(theta), y + 0.035, z + 0.151 * Math.sin(theta))
    const angle = g.items.plate.yaw
    pointer('down', rim(-Math.PI / 2))
    for (let i = 1; i <= 6; i++) pointer('move', rim(-Math.PI / 2 + (i * Math.PI) / 24))
    pointer('up', rim(-Math.PI / 4))
    near(g.items.plate.yaw, angle - Math.PI / 4)
    assert.equal(g.hands[0], held ? 'plate' : null)
    near(view.pose.yaw, stations.prep.yaw)
  }
})

test('a shaky pickup keeps the knife, but a short move from its handle places it on the green strip', (t) => {
  const { g, app, at, project, pointer, frame, visuals } = setup(t)
  const [x, y] = at('knife')
  pointer('down', [x, y])
  pointer('move', [x + 13, y + 4])
  pointer('up', [x + 13, y + 4])
  assert.equal(g.hands[0], 'knife')
  app.command('return')
  const front = project(0.17, COUNTER, 0.481)
  pointer('down', [x + 10, y + 28])
  pointer('move', front)
  frame()
  assert.equal(visuals.placements[0]?.target, 'surface')
  pointer('up', front)
  assert.equal(g.loc('knife'), 'loose')
})

test('a towel released on the steak itself reaches the seasoning tray', (t) => {
  const { g, input, volumes, at, pointer, frame } = setup(t, 'steak')
  g.items.steak.place = 'rest'
  g.dirty = true
  volumes.refresh()
  input.go('stove', 'rest')
  const steak = at('steak')
  pointer('down', at('towel'))
  pointer('move', steak)
  frame()
  assert.equal(g.hands[0], 'towel')
  assert.equal(input.active()?.id, 'steak')
  pointer('up', steak)
  assert.ok(g.items.steak.dry)
  assert.equal(g.hands[0], null)
})

test('letting go of a tool over the oven cannot open or close the door', (t) => {
  const { g, input, at, pointer } = setup(t, 'salmon')
  input.go('oven')
  const oven = at('oven')
  pointer('down', at('mitt'))
  pointer('move', oven)
  pointer('up', oven)
  assert.equal(g.hands[0], 'mitt')
  assert.equal(g.open.oven, false)
  pointer('down', oven)
  pointer('up', oven)
  assert.equal(g.open.oven, true)
})

test('holding a pour through the next frame boundary finishes once at release', (t) => {
  let time = 1000
  t.mock.method(performance, 'now', () => time)
  const { g, app, input, at, pointer } = setup(t, 'soup')
  input.go('stove')
  assert.ok(app.use('stoveOil'))
  const pot = at('pot')
  pointer('down', pot)
  time += 600
  pointer('up', pot)
  assert.equal(g.cook.oil, 1)
  assert.equal(g.events.filter((e) => e.type === 'pour').length, 1)
})

test('a held spoon can be grabbed along its shaft, even where the handle overlaps a drawer', (t) => {
  const { view, app, g, pointer, project, visuals } = setup(t, 'soup', 390, 844)
  assert.ok(app.use('spoon'))
  const { camera, items } = view
  const spoon = items.spoon
  spoon.position.set(0.14, -0.26, -0.5).applyQuaternion(camera.quaternion).add(camera.position)
  spoon.rotateY(0.26).rotateX(-0.94)
  for (const height of [-0.104, 0.086]) {
    const point = new Vector3(0, height, 0).applyQuaternion(spoon.quaternion).add(spoon.position)
    const [x, y] = project(point.x, point.y, point.z)
    pointer('down', [x, y])
    pointer('move', [x - 20, y - 10])
    assert.ok(visuals.pointers[0].drag)
    assert.equal(visuals.pull, null)
    near(view.pose.yaw, stations.prep.yaw)
    pointer('cancel', [x, y])
    assert.equal(g.hands[0], 'spoon')
  }
})

test('a missed egg, a wobbly tap and a swipe still require one lift per shell', (t) => {
  const { g, app, input, at, pointer } = setup(t, 'eggs', 390, 844)
  assert.ok(app.use('fridge'))
  assert.ok(app.use('eggs'))
  input.go('prep', 'mix')
  const [x, y] = at('mix')
  pointer('down', [x, y - 45])
  pointer('up', [x, y - 45])
  assert.equal(g.cook.cracked, 0)
  pointer('down', [x, y])
  pointer('move', [x + 11, y - 3])
  pointer('up', [x + 11, y - 3])
  assert.equal(g.cook.cracked, 1)
  pointer('down', [x, y - 32])
  pointer('up', [x, y + 17])
  assert.equal(g.cook.cracked, 2)
  pointer('down', [x, y])
  pointer('cancel', [x, y + 18])
  assert.equal(g.cook.cracked, 2)
  pointer('down', [x, y])
  pointer('move', [x, y + 22])
  pointer('up', [x, y + 33])
  assert.equal(g.cook.cracked, 3)
  assert.equal(g.events.filter((e) => e.type === 'crack').length, 3)
})

test('a tap and E still cut only when hands-on cooking is disabled', (t) => {
  const { g, app, at, pointer, key } = setup(t)
  prepareTomato(app)
  for (const handsOn of [true, false]) {
    g.handsOn = handsOn
    pointer('down', at('tomato'))
    pointer('up', at('tomato'))
    pointer('move', at('tomato'), 1, { pointerType: 'mouse' })
    key('KeyE')
    assert.equal(g.items.tomato.cuts, handsOn ? 0 : 2)
  }
})

test('a short drag toward lower heat cannot cycle the burner upwards', (t) => {
  const { g, input, at, pointer } = setup(t)
  input.go('stove')
  const [x, y] = at('left')
  pointer('down', [x, y])
  pointer('up', [x - 13, y])
  assert.equal(g.cook.heat.left, 0)
  pointer('down', [x, y])
  pointer('up', [x, y])
  assert.equal(g.cook.heat.left, 1)
  pointer('down', [x, y])
  pointer('up', [x - 25, y])
  assert.equal(g.cook.heat.left, 0)
})

test('turning the view away from a pressed burner cancels the stale tap', (t) => {
  const { g, input, at, pointer, frame, key } = setup(t)
  input.go('stove')
  const xy = at('left')
  pointer('down', xy)
  key('ArrowRight')
  for (let i = 0; i < 15; i++) frame()
  key('ArrowRight', false)
  pointer('up', xy)
  assert.equal(g.cook.heat.left, 0)
})

test('two fingers turning a large plate cannot accidentally lift it between pointer events', (t) => {
  const { g, at, pointer } = setup(t, 'caprese', 1920, 1080)
  const [x, y] = at('plate')
  const point = (side, theta) => [x + side * 100 * Math.cos(theta), y + side * 100 * Math.sin(theta)]
  pointer('down', point(-1, 0))
  pointer('down', point(1, 0), 2)
  for (let step = 1; step <= 3; step++) {
    pointer('move', point(-1, (step * Math.PI) / 6))
    assert.equal(g.loc('plate'), 'home')
    pointer('move', point(1, (step * Math.PI) / 6), 2)
  }
  pointer('up', point(1, Math.PI / 2), 2)
  pointer('up', point(-1, Math.PI / 2))
  near(g.items.plate.yaw, -Math.PI / 2)
  assert.equal(g.loc('plate'), 'home')
})

test('a loaded spatula can carry salmon from the tray straight to the supported plate', (t) => {
  const { g, view, input, volumes, at, project, pointer, frame, visuals } = setup(t, 'salmon')
  g.items.salmon.place = 'sheet'
  Object.assign(g.cook, { roast: 720, core: 65, check: 65 })
  assert.ok(g.grab('plate', 1))
  assert.ok(g.grab('spatula'))
  volumes.refresh()
  input.go('oven', 'sheet')
  const { camera, items } = view
  const { x, y, z } = items.plate.position
    .set(-0.25, -0.2, -0.675)
    .applyQuaternion(camera.quaternion)
    .add(camera.position)
  const plate = project(x, y + 0.032, z)
  const [sx, sy] = at('sheet')
  pointer('down', [sx, sy])
  pointer('move', [sx, sy + 33])
  assert.equal(g.load.spatula, 'salmon')
  pointer('move', plate)
  frame()
  assert.equal(visuals.gestures[0], null)
  assert.equal(visuals.placements[0]?.target, 'plate')
  pointer('up', plate)
  assert.ok(g.cook.plate.main)
  assert.equal(g.load.spatula, '')
  assert.deepEqual(g.hands, ['spatula', 'plate'])
})

test('carrying soup to a supported bowl still requires a pour before releasing', (t) => {
  let time = 1000
  t.mock.method(performance, 'now', () => time)
  const { g, view, input, volumes, at, project, pointer, frame, visuals } = setup(t, 'soup')
  g.items.pot.place = 'rear'
  Object.assign(g.cook, { finish: 1, simmer: 720, stock: 1, liquid: 1 })
  assert.ok(g.grab('plate', 1))
  assert.ok(g.grab('ladle'))
  volumes.refresh()
  input.go('stove', 'pot')
  const { camera, items } = view
  const { x, y, z } = items.plate.position
    .set(-0.25, -0.2, -0.675)
    .applyQuaternion(camera.quaternion)
    .add(camera.position)
  const bowl = project(x, y + 0.052, z)
  const [sx, sy] = at('pot')
  pointer('down', [sx, sy])
  pointer('move', [sx, sy + 19])
  assert.equal(g.load.ladle, 'soup')
  pointer('move', bowl)
  frame()
  assert.equal(visuals.gestures[0]?.kind, 'pour')
  pointer('up', bowl)
  assert.equal(g.cook.plate.soup, 0)
  assert.equal(g.load.ladle, 'soup')
  pointer('down', bowl)
  time += 600
  pointer('up', bowl)
  assert.equal(g.cook.plate.soup, 1)
  assert.equal(g.load.ladle, '')
})

test('stick drift, finger transfer and stale capture events stay separate from a grab', (t) => {
  const { g, view, at, pointer, send, frame, stick, canvas } = setup(t)
  const [x, y] = at('tomato')
  pointer('down', [x, y])
  pointer('move', [x + 25, y])
  pointer('down', [53, 48], 2, {}, stick)
  frame()
  near(view.pose.x, stations.prep.x)
  near(view.pose.z, stations.prep.z)
  pointer('down', [23, 50], 3, {}, stick)
  pointer('up', [53, 48], 2, {}, stick)
  send(stick, 'lostpointercapture', { pointerId: 2 })
  send(canvas, 'lostpointercapture', { pointerId: 99 })
  frame()
  assert.ok(view.pose.x < stations.prep.x)
  assert.equal(g.hands[0], 'tomato')
  const stopped = view.pose.x
  send(stick, 'lostpointercapture', { pointerId: 3 })
  frame()
  near(view.pose.x, stopped)
  pointer('up', [-10, y])
  assert.equal(g.loc('tomato'), 'home')
  assert.equal(g.hands[0], null)
})
