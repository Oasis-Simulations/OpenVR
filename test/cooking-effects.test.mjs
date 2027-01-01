import test from 'node:test'
import assert from 'node:assert/strict'
import { ArrayCamera, CylinderGeometry, Group, Matrix4, Mesh, PerspectiveCamera, Vector3 } from 'three'
import { Kitchen } from '../games/cooking/game.js'
import { RECIPES } from '../games/cooking/recipes.js'
import { mounts } from '../games/cooking/layout.js'
import { brothSurface } from '../games/cooking/cooking.js'
import { heatEffects } from '../games/cooking/heat-effects.js'
import { stirredContents } from '../games/cooking/liquid.js'

function scene(id) {
  const game = new Kitchen(
    {},
    RECIPES.findIndex((r) => r.id === id),
  )
  const items = { pan: new Group(), pot: new Group(), sheet: new Group() }
  for (const [name, obj] of Object.entries(items)) obj.position.copy(mounts[name])
  const content = { pot: new Group() }
  items.pot.add(content.pot)
  const root = new Group(),
    camera = new PerspectiveCamera()
  const update = heatEffects(root, game, content)
  return {
    game,
    c: game.cook,
    items,
    content,
    root,
    draw: (t = 1, view = camera) => update(t, items, view),
    flame: root.getObjectByName('pan flame'),
    beads: root.getObjectByName('Cooking surface'),
    mist: root.getObjectByName('Steam and smoke'),
  }
}

function positions(mesh) {
  const matrix = new Matrix4()
  return Array.from({ length: mesh.count }, (_, i) => {
    mesh.getMatrixAt(i, matrix)
    return new Vector3().setFromMatrixPosition(matrix)
  })
}
const opacity = (mist) =>
  Math.max(...Array.from({ length: mist.count }, (_, i) => mist.geometry.attributes.color.getW(i)))

test('gas jets stay on the ring while flame reach changes with the dial', () => {
  const { c, draw, root, flame } = scene('steak')
  assert.deepEqual(draw(), { panPower: 0, potPower: 0 })
  assert.ok(root.children.every((m) => !m.visible))
  c.heat.left = 1
  draw()
  assert.deepEqual(
    root.children.filter((m) => m.visible),
    [flame],
  )
  const feet = positions(flame)
  assert.ok(feet.every((p) => Math.abs(p.length() - 0.122) < 0.001))
  const low = flame.instanceMatrix.array[5]
  c.heat.left = 3
  draw(1.1)
  assert.deepEqual(positions(flame), feet)
  assert.ok(flame.instanceMatrix.array[5] > low * 1.5)
  c.heat.left = 0
  draw()
  assert.ok(!flame.visible)
})

test('a simmer stays at the wall, boiling breaks across the surface, and lost broth stops bubbling', () => {
  const { game, c, items, draw, beads, mist } = scene('soup')
  game.items.onion.place = 'pot'
  c.liquid = c.stock = 1
  c.degrees.pot = 79
  draw()
  assert.ok(mist.visible && !beads.visible)
  c.degrees.pot = 94
  assert.ok(draw().potPower > 0)
  const simmer = positions(beads)
  assert.ok(simmer.every((p) => Math.hypot(p.x, p.z) > 0.075))
  assert.ok(simmer.some((p) => p.y > brothSurface(c, 0) && Math.hypot(p.x, p.z) > 0.125))
  c.degrees.pot = 100
  draw()
  assert.ok(beads.count > simmer.length * 2)
  assert.ok(positions(beads).some((p) => Math.hypot(p.x, p.z) < 0.043))

  // The ladle has a portion that hasn't yet reached the serving bowl.
  game.load.ladle = 'soup'
  items.pot.position.copy(mounts.rearPot)
  items.pot.rotation.z = 0.22
  draw()
  assert.ok(beads.position.equals(items.pot.position) && mist.position.equals(beads.position))
  assert.ok(beads.quaternion.equals(items.pot.quaternion))
  assert.ok(Math.abs(Math.min(...positions(beads).map((p) => p.y)) - brothSurface(c, 1)) < 1e-6)
  c.liquid = 0
  c.smoke = 0.8
  assert.equal(draw().potPower, 0)
  assert.ok(mist.visible && !beads.visible)
  assert.ok(mist.geometry.attributes.color.getX(0) < 0.1)
  assert.ok(opacity(mist) < 0.5)
})

test('lifting a pot leaves bubbles on the free surface and condensation stuck to the steel', () => {
  const { game, c, items, content, draw, beads, mist } = scene('soup')
  game.items.onion.place = 'pot'
  c.liquid = c.stock = 1
  c.degrees.pot = 94
  const y = brothSurface(c, 0)
  const soup = new Mesh(new CylinderGeometry(0.131, 0.131, 0.008, 32).translate(0, y - 0.004, 0))
  soup.material.userData.finish = 'broth'
  content.pot.add(new Group().add(soup))
  const flow = stirredContents(content.pot, 3.4)
  draw()
  const level = positions(beads)
  items.pot.rotation.z = 0.18
  flow.step(1 / 90)
  draw()
  const tilted = positions(beads)
  const center = new Vector3(0, y, 0).applyQuaternion(items.pot.quaternion)
  for (const [i, p] of level.entries()) {
    if (p.y > y + 0.005) assert.deepEqual(tilted[i], p)
    else assert.ok(Math.abs(tilted[i].applyQuaternion(items.pot.quaternion).y - center.y) < 1e-6)
  }
  items.pot.visible = false
  draw()
  assert.ok(!beads.visible && !mist.visible)
})

test('oil shimmers before the steak lands, then a fresh face sizzles more than a seared face', () => {
  const { game, c, draw, beads, mist } = scene('steak')
  c.degrees.pan = 189
  c.oil = 1
  draw()
  assert.ok(beads.visible && !mist.visible)
  c.hotOil = 85
  c.degrees.pan = 213
  draw()
  assert.ok(mist.visible)
  game.items.steak.place = 'pan'
  c.sear[0] = 97
  c.surfaceWater[0] = 0
  const power = draw()
  const dry = opacity(mist)
  c.face = 1
  assert.deepEqual(draw(), power)
  assert.ok(opacity(mist) > 2 * dry)
  assert.ok(positions(beads).some((p) => p.y > 0.033))
  c.face = 0
  draw()
  assert.equal(opacity(mist), dry)
  game.load.tongs = 'steak'
  draw()
  assert.ok(!mist.visible && !beads.visible)
})

test('butter foams on contact, browns under sustained heat and subsides as curds set', () => {
  const { game, c, draw, beads, mist } = scene('eggs')
  game.items.butter.place = 'pan'
  c.degrees.pan = 108
  draw()
  assert.ok(!mist.visible && !beads.visible)
  c.foam = 1
  c.butterTemp = 101
  draw()
  const foam = beads.count,
    fresh = beads.instanceColor.getY(0)
  assert.ok(foam > 10 && mist.visible)
  c.burn = 40
  draw()
  assert.ok(beads.instanceColor.getY(0) < fresh)
  game.items.eggs.place = 'pan'
  c.eggFloor = 93
  c.eggPeak = 74
  draw()
  assert.ok(beads.count < foam / 2)
  game.load.spatula = 'scramble'
  draw()
  assert.ok(!mist.visible && !beads.visible)
})

test('oven moisture vents briefly, follows a removed hot tray and stops when the fish is lifted', () => {
  const { game, c, items, draw, mist } = scene('salmon')
  c.degrees.oven = 200
  game.items.sheet.place = 'oven'
  game.items.salmon.place = 'sheet'
  draw()
  assert.ok(!mist.visible)
  c.degrees.sheet = 183
  draw()
  assert.ok(mist.visible && positions(mist).every((p) => p.z < 0.13 && p.y < 0.34))
  game.open.oven = true
  draw()
  draw(1.52)
  assert.ok(positions(mist).some((p) => p.z > 0.33))
  draw(4)
  assert.ok(positions(mist).every((p) => p.z < 0.13))
  game.items.sheet.place = 'home'
  items.sheet.position.set(2.73, 0.94, -2.7)
  draw(4.2)
  assert.ok(mist.visible && mist.position.equals(items.sheet.position))
  game.load.spatula = 'salmon'
  draw(4.3)
  assert.ok(!mist.visible)
})

test('XR limits particle counts and motion off keeps heat readable without flicker', () => {
  const { game, c, draw, beads, mist, root } = scene('soup')
  game.items.onion.place = 'pot'
  c.heat.right = 3
  c.degrees.pot = 100
  c.liquid = c.stock = 1
  const sound = draw()
  const count = beads.count,
    wisps = mist.count
  assert.deepEqual(draw(1, new ArrayCamera()), sound)
  assert.ok(beads.count < count && mist.count < wisps)
  assert.ok(root.children.every((m) => m.isInstancedMesh && !m.castShadow && !m.material.depthWrite))
  game.motion = false
  draw()
  const still = root.children.map((m) => m.instanceMatrix.array.slice())
  assert.deepEqual(draw(7), sound)
  assert.deepEqual(
    root.children.map((m) => m.instanceMatrix.array),
    still,
  )
  game.start(0)
  draw(8)
  assert.ok(root.children.every((m) => !m.visible))
})
