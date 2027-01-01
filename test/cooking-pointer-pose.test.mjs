import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D, PerspectiveCamera, Raycaster, Vector3 } from 'three'
import { Kitchen } from '../games/cooking/game.js'
import { BOARD, COUNTER, mounts } from '../games/cooking/layout.js'
import { RECIPES } from '../games/cooking/recipes.js'
import { controls } from '../games/cooking/controls.js'
import { brothSurface } from '../games/cooking/cooking.js'
import { cutPoint, positionOf, targets } from '../games/cooking/targets.js'
import { pointerWork } from '../games/cooking/manipulation.js'
import { spoutHeight, toolTip } from '../games/cooking/hands.js'
import { inProtein, lowestRim, onFillet, onSteak, spoonBottom } from '../games/cooking/tool-contact.js'
import { RIM_HEIGHT, RIM_RADIUS } from '../games/cooking/eggs.js'

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} differs from ${b}`)
const axis = (p, x, y, z) => new Vector3(x, y, z).applyQuaternion(p.quaternion)
function hand(p) {
  const tip = new Vector3()
  if (toolTip[p.tool]) tip.fromArray(toolTip[p.tool])
  else tip.set(p.tool === 'stock' ? 0.016 : 0, spoutHeight[p.tool] || 0, 0)
  tip.applyQuaternion(p.quaternion).add(p.position)
  return { position: p.position, orientation: p.quaternion, up: axis(p, 0, 1, 0), tip }
}

// Use the same perspective rays and projected radii as desktopInput. Only
// the event dispatch and renderer are omitted. Reconstruct the working end
// from the model transform instead of trusting a reported contact point.
function setup(lesson, tool, id, { turn = 0, yaw = 0, held = false, assist = true, rear = false } = {}) {
  const g = new Kitchen(
    { assist },
    RECIPES.findIndex((r) => r.id === lesson),
  )
  g.hands[0] = tool
  if (tool === 'knife') Object.assign(g.items[id], { place: 'board', slot: 1, clean: true })
  if (lesson === 'steak' && tool !== 'knife') g.items.steak.place = id === 'pan' ? 'pan' : 'rest'
  if (lesson === 'salmon') g.items.salmon.place = 'sheet'
  if (lesson === 'eggs' && tool !== 'eggs') {
    g.items.eggs.place = tool === 'spatula' ? 'pan' : 'mix'
    g.cook.cracked = 3
    g.cook.salt = 1
  }
  if (lesson === 'soup') {
    g.cook.stock = g.cook.liquid = 1
    if (id === 'plate') g.load.ladle = 'soup'
  }
  if (g.items[id]) g.items[id].yaw = turn
  if (id === 'sheet') {
    Object.assign(g.items.sheet, { place: 'loose', loose: { x: 1.26, y: COUNTER, z: 0.07, station: 'prep' } })
  }
  if (rear) g.items[id].place = 'rear'
  if (held) g.hands[1] = id
  const volumes = targets(g)
  const item = new Object3D()
  item.position.copy(positionOf(g, id === 'steak' ? 'rest' : id))
  if (held) item.position.set(0.35, 1.07, 0.29)
  item.rotation.set(held ? 0.17 : 0, turn, held ? -0.09 : 0, 'YXZ')
  const world = (x, y, z) => new Vector3(x, y, z).applyQuaternion(item.quaternion).add(item.position)
  const local = (v) => v.clone().sub(item.position).applyQuaternion(item.quaternion.clone().invert())
  const volume = (target) => {
    if (!held) return volumes.get(target)
    const center = world(0, id === 'mix' ? 0.063 : 0.052, 0)
    return { ...mounts[id], id, center, x: center.x, y: center.y, z: center.z }
  }
  const view = { pose: { yaw }, items: { [id]: item } }
  const camera = new PerspectiveCamera(60, 1, 0.02, 42)
  camera.position.set(0.92 * Math.sin(yaw), 0.62, 0.92 * Math.cos(yaw)).add(item.position)
  camera.lookAt(item.position)
  camera.updateMatrixWorld()
  const caster = new Raycaster()
  function project({ center, w }) {
    const ndc = center.clone().project(camera)
    const distance = center.distanceTo(camera.position)
    return {
      x: (1 + ndc.x) * 400,
      y: (1 - ndc.y) * 400,
      radius: (w * 200 * Math.sqrt(3)) / distance,
      distance,
    }
  }
  function cast(x, y) {
    caster.setFromCamera({ x: x / 400 - 1, y: 1 - y / 400 }, camera)
    return caster.ray
  }
  const calls = []
  const app = controls(g, volumes, {})
  const use = app.use.bind(app)
  app.use = (target, h, opts) => {
    calls.push({ target, ...opts })
    return tool === 'knife' || tool === 'whisk' ? use(target, h, opts) : true
  }
  const visuals = { gestures: [null] }
  const work = pointerWork(app, view, g, volumes, visuals, project, cast, volume)
  const center = () => project(volume(id))
  const at = (x, z, y = volume(id).center.distanceTo(item.position)) =>
    project({ center: world(x, y, z), w: 0.1 })
  const a = {}
  function begin(screen = center(), hit = volume(id), lead = false) {
    Object.assign(a, screen)
    a.lead = lead ? hit : null
    work.begin(a, hit)
    assert.ok(a.motion, 'Expected a gesture for ' + tool + ' on ' + id)
    return a.motion
  }
  function move(screen) {
    Object.assign(a, screen)
    work.track(a)
    return visuals.gestures[0]
  }
  return { g, item, calls, center, begin, move, local, at, work, volume }
}

test('a rotated slice draws the edge down through one guide, then moves across only on the lift', () => {
  const { g, center, begin, move, local, calls } = setup('caprese', 'knife', 'tomato', {
    turn: 2.45,
    yaw: -0.48,
  })
  const { x, y } = center()
  const at = cutPoint(g, 'tomato')
  begin()
  const partial = move({ x, y: y + 9 })
  assert.ok(hand(partial).tip.y > BOARD + 0.032)
  assert.ok(axis(partial, 0, 0, 1).y > 0)
  const p = move({ x, y: y + 30 })
  const edge = local(hand(p).tip)
  close(edge.x, -0.022)
  close(edge.y, 0)
  assert.ok(edge.z < -0.01)
  const e = g.events.find((e) => e.type === 'cut')
  close(e.cutPoint.x, at.x)
  close(e.cutPoint.z, at.z)
  close(e.cutPoint.y, BOARD + 0.002)
  assert.ok(e.speed > 0 && Number.isFinite(e.speed))
  close(e.draw, 0.05)
  close(e.offset, 0)
  assert.equal(e.accuracy, 1)
  assert.equal(calls[0].physical, true)
  close(local(hand(move({ x, y: y + 33 })).tip).x, edge.x)
  const next = cutPoint(g, 'tomato')
  move({ x, y: y - 9 })
  move({ x, y: y + 28 })
  assert.equal(g.items.tomato.cuts, 2)
  close(calls[1].cutPoint.x, next.x)
  close(calls[1].cutPoint.z, next.z)
  close(local(e.cutPoint).x, -0.022)
})

test('unassisted knife aim measures signed error in food coordinates, even viewed from the opposite side', () => {
  for (const turn of [0, 0.81, Math.PI / 2, Math.PI]) {
    const { begin, move, at, calls, local } = setup('caprese', 'knife', 'tomato', { turn, assist: false })
    const from = at(-0.011, 0, 0.092)
    begin(from)
    move({ x: from.x, y: from.y + 38 })
    close(calls[0].offset, 0.011)
    close(local(calls[0].cutPoint).x, -0.011)
    assert.ok(calls[0].accuracy < 1)
  }
})

test('the final soup tomato cut can start on the guide just outside the original swipe radius', () => {
  const { begin, move, at, g, local, calls } = setup('soup', 'knife', 'tomato', { assist: false })
  let radius
  for (let i = 0; i < 5; i++) {
    const line = local(new Vector3().copy(cutPoint(g, 'tomato')))
    const start = at(line.x, line.z, line.y)
    const motion = begin(start)
    radius ??= motion.radius
    close(motion.radius, radius)
    move({ x: start.x, y: start.y + 38 })
    close(calls[i].offset, 0)
  }
  assert.ok(g.chopped('tomato'))
})

test('a lead-in lowers the edge gradually and reports the measured stroke speed', (t) => {
  let time = 1000
  t.mock.method(performance, 'now', () => time)
  const { begin, center, move, work, calls } = setup('caprese', 'knife', 'tomato')
  const { x, y } = center()
  const lead = work.leadIn(x, y - 60, 2.17)
  assert.equal(lead.id, 'tomato')
  begin({ x, y: y - 60 }, lead, true)
  time += 70
  const first = move({ x, y: y - 42 })
  assert.ok(hand(first).tip.y > BOARD + 0.04)
  assert.equal(calls.length, 0)
  time += 130
  move({ x, y: y + 30 })
  time += 70
  move({ x, y })
  time += 100
  move({ x, y: y + 30 })
  close(calls[1].speed, 2 * calls[0].speed)
})

test('the flat of the blade presses the clove without drawing the edge across it', () => {
  const { begin, move, calls, center } = setup('steak', 'knife', 'garlic', { turn: 1.12 })
  const { x, y } = center()
  begin()
  const p = move({ x, y: y + 32 })
  const face = hand(p).tip.addScaledVector(axis(p, 0, 1, 0), 0.025)
  close(axis(p, 0, 1, 0).y, 0)
  close(face.distanceTo(calls[0].cutPoint), 0)
  close(face.y, BOARD + 0.012)
  close(calls[0].draw, 0)
})

test('the probe approaches along its shaft and ends in the thick flesh on shifted, turned cookware', () => {
  for (const [lesson, id, turn] of [
    ['steak', 'pan', 0],
    ['salmon', 'sheet', 1.52],
    ['salmon', 'sheet', -2.87],
  ]) {
    const { center, begin, move, local, calls } = setup(lesson, 'probe', id, { turn, rear: id === 'pan' })
    const { x, y } = center()
    begin()
    const early = hand(move({ x: x + 10, y: y + 3 }))
    const late = hand(move({ x: x + 10, y: y + 37 }))
    const tip = local(late.tip)
    const steak = id === 'pan'
    assert.ok(inProtein(tip, steak))
    assert.ok(Math.abs(tip.x - (steak ? 0 : -0.032)) < 0.02)
    close(tip.z, steak ? 0 : -0.046, 0.0081)
    assert.ok(early.tip.distanceTo(late.tip) > 0.07)
    close(late.tip.clone().sub(early.tip).normalize().dot(late.up), 1)
    assert.ok(late.up.y > -0.4 && late.up.y < -0.1)
    assert.equal(calls.length, 1)
  }
})

test('a moving supported bowl keeps the whisk and liquid response in the same tilted frame', () => {
  const { begin, item, move, local, at, calls } = setup('eggs', 'whisk', 'mix', { turn: 1.22, held: true })
  begin(at(0.067, 0))
  item.position.add(new Vector3(0.037, -0.012, 0.025))
  item.rotateY(0.32)
  for (let i = 1; i < 10; i++) {
    const angle = i * 0.36
    const x = 0.067 * Math.cos(angle),
      z = 0.067 * Math.sin(angle)
    const p = move(at(x, z))
    const tip = local(hand(p).tip)
    close(tip.x, x)
    close(tip.z, z)
    close(tip.y, 0.054)
    close(p.stirX, x / 0.099)
    close(p.stirZ, z / 0.099)
  }
  assert.equal(calls.length, 1)
  item.rotateX(Math.PI)
  assert.equal(move(at(0, 0)), null)
  assert.equal(calls.length, 1)
})

test('an egg follows the supported rim normal and strikes the same local spot after the bowl turns', () => {
  const { begin, item, move, local, at, calls, work, volume } = setup('eggs', 'eggs', 'mix', {
    turn: 0.88,
    held: true,
  })
  const start = at(RIM_RADIUS, 0, RIM_HEIGHT)
  const hit = work.eggTarget(volume('mix'), start.x, start.y, true, 2.17)
  begin(start, hit)
  const high = local(move({ x: start.x, y: start.y + 5 }).position)
  assert.ok(high.y > RIM_HEIGHT)
  item.rotateY(0.18)
  const p = move({ x: start.x, y: start.y + 24 })
  close(local(p.position).distanceTo(calls[0].crackPoint), 0)
  close(axis(p, 0, 1, 0).dot(axis(item, 0, 1, 0)), 1)
})

test('a skillet fold steers the spatula and scrapes on its lowest corner without going through the pan', () => {
  const { begin, move, local, at, calls } = setup('eggs', 'spatula', 'pan', { yaw: 0.52 })
  begin(at(-0.096, 0))
  const left = move(at(-0.09, 0)).quaternion.clone()
  for (const x of [-0.04, 0, 0.04]) move(at(x, 0))
  const p = move(at(0.098, 0))
  assert.ok(left.angleTo(p.quaternion) > 0.4)
  const heights = []
  for (const x of [-0.036, 0.036])
    for (const z of [-0.007, 0.007]) heights.push(local(axis(p, x, 0.188, z).add(p.position)).y)
  close(Math.min(...heights), 0.017)
  assert.equal(calls.length, 1)
})

test('a baste dips the spoon in the butter, lifts and rolls over the steak on the rear burner', () => {
  const { begin, move, local, at, calls } = setup('steak', 'spoon', 'pan', { rear: true })
  begin(at(0, -0.109))
  const bottom = new Vector3()
  const scoop = spoonBottom(hand(move(at(0, -0.103))), bottom)
  close(local(bottom).y, 0.02)
  assert.ok(scoop > 0.8 && !onSteak(local(bottom)))
  const over = hand(move(at(0, -0.03)))
  const pour = spoonBottom(over, bottom)
  assert.ok(pour < 0.35 && local(bottom).y > 0.09)
  assert.ok(onSteak(local(over.tip)))
  assert.equal(calls.length, 1)
  move(at(0, 0))
  assert.equal(calls.length, 1)
})

test('tongs roll the jaws about the shaft and lift the steak without reversing the handle', () => {
  const { begin, center, move, local, calls } = setup('steak', 'tongs', 'pan', { yaw: 0.28 })
  const { x, y } = center()
  begin()
  const start = move({ x, y })
  const shaft = hand(start).up
  const jaw = axis(start, 1, 0, 0)
  const middle = move({ x, y: y - 28 })
  assert.ok(local(hand(middle).tip).y > 0.14)
  const end = move({ x, y: y - 56 })
  close(hand(end).up.dot(shaft), 1)
  close(axis(end, 1, 0, 0).dot(jaw), -1)
  assert.ok(onSteak(local(hand(end).tip)))
  assert.equal(calls.length, 1)
})

test('the spatula slides beneath the fish and both steak hit volumes place the tongs at the same height', () => {
  for (const [tool, id] of [
    ['spatula', 'sheet'],
    ['tongs', 'steak'],
    ['tongs', 'rest'],
  ]) {
    const fish = id === 'sheet'
    const { begin, center, move, local, calls } = setup(fish ? 'salmon' : 'steak', tool, id, {
      turn: fish ? 1.4 : 0,
    })
    const { x, y } = center()
    begin()
    const p = move({ x, y: y + 36 })
    const tip = local(hand(p).tip)
    if (fish) {
      assert.ok(onFillet(tip))
      assert.ok(axis(p, 0, 0, 1).y > 0.9)
      assert.ok(tip.y < 0.04)
    } else close(tip.y, 0.053)
    assert.equal(calls.length, 1)
  }
})

test('the ladle cup dips through the actual broth surface and pours from its low rim', () => {
  const dip = setup('soup', 'ladle', 'pot', { rear: true })
  dip.g.cook.plate.soup = 1
  const { x, y } = dip.center()
  dip.begin()
  const rim = new Vector3()
  const cup = hand(dip.move({ x, y: y + 35 }))
  assert.ok(lowestRim(rim, cup, 0.041, 0.048, true) > 0.8)
  assert.ok(dip.local(rim).y < brothSurface(dip.g.cook, 1))
  assert.equal(dip.calls.length, 1)
  const pour = setup('soup', 'ladle', 'plate', { held: true, turn: 1.37 })
  const start = pour.center()
  pour.begin()
  const p = pour.move({ x: start.x + 9, y: start.y + 46 })
  assert.ok(p.flow > 0 && p.flow < 1)
  assert.ok(lowestRim(rim, hand(p), 0.041, 0.048, true) < 0.7)
  close(rim.distanceTo(p.outlet), 0)
  pour.move({ x: start.x + 9, y: start.y + 62 })
  assert.equal(pour.calls.length, 1)
  assert.ok(pour.calls[0].explicitPour)
})

test('a supported plate can move with the pouring hand or leave the stream completely', () => {
  for (const follow of [true, false]) {
    const { center, begin, move, item, calls } = setup('soup', 'ladle', 'plate', { held: true })
    const start = center()
    begin()
    item.position.x += 0.27
    const target = follow ? center() : start
    const p = move({ x: target.x, y: target.y + 60 })
    if (follow) {
      assert.equal(calls.length, 1)
      assert.ok(Math.abs(p.outlet.x - item.position.x) < 0.06)
    } else {
      assert.equal(p, null)
      assert.equal(calls.length, 0)
    }
  }
})

test('the tipped bowl and eccentric stock spout track the stream while the bottle clears the pot', () => {
  for (const [lesson, tool, id] of [
    ['eggs', 'mix', 'pan'],
    ['soup', 'stock', 'pot'],
  ]) {
    const { g, center, begin, move, local } = setup(lesson, tool, id)
    g.items.mix.yaw = 1.19
    const { x, y } = center()
    begin()
    const start = move({ x, y: y + 1 })
    if (tool === 'stock') assert.ok(local(start.position).y > 0.174)
    const p = move({ x: x + 15, y: y + 44 })
    assert.ok(p.flow > 0)
    const outlet = hand(p).tip
    if (tool === 'mix') lowestRim(outlet, hand(p), RIM_HEIGHT, RIM_RADIUS - 0.003)
    close(p.outlet.distanceTo(outlet), 0)
    assert.ok(local(outlet).x > 0.012)
  }
})

test('steering a pour across a turned tray follows the fillet and then the asparagus', (t) => {
  let time = 1000
  t.mock.method(performance, 'now', () => time)
  const { g, begin, move, local, at } = setup('salmon', 'oil', 'sheet', { turn: 1.38 })
  g.items.asparagus.place = 'sheet'
  const fish = at(0.015, -0.046)
  begin(fish)
  time += 380
  const p = move(fish)
  assert.ok(p.flow > 0 && hand(p).up.y < 0)
  close(local(p.outlet).x, 0.015)
  close(local(p.outlet).z, -0.046)
  time += 40
  const other = move(at(-0.03, 0.051))
  close(local(other.outlet).x, -0.03)
  close(local(other.outlet).z, 0.051)
})

test('the handle clears the near rim when dipping or probing near the cook', () => {
  for (const [lesson, tool, id, z, wall, height] of [
    ['soup', 'ladle', 'pot', 0.071, 0.134, 0.18],
    ['steak', 'spoon', 'pan', 0.105, 0.156, 0.074],
    ['steak', 'probe', 'pan', 0.041, 0.156, 0.074],
    ['eggs', 'spatula', 'pan', 0.065, 0.156, 0.071],
  ]) {
    const { begin, move, local, at, g } = setup(lesson, tool, id)
    if (tool === 'spatula') g.cook.eggPeak = 75
    if (tool === 'ladle') g.cook.plate.soup = 1
    const from = at(0, z)
    begin(from)
    const p = move({ x: from.x, y: from.y + (tool === 'spoon' ? 0 : 35) })
    assert.equal(p.kind, tool === 'spoon' ? 'baste' : tool === 'probe' ? 'probe' : 'dip')
    const shaft = hand(p)
    let min = Infinity
    for (let y = -0.08; y < 0.1; y += 0.001) {
      const q = local(p.position.clone().addScaledVector(shaft.up, y))
      if (Math.hypot(q.x, q.z) >= wall) min = Math.min(min, q.y)
    }
    assert.ok(Number.isFinite(min) && min >= height, `${tool} at ${min} m, needs ${height} m`)
  }
})
