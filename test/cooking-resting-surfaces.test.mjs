import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { Box3, Group, Raycaster, Vector3 } from 'three'
import { Kitchen } from '../games/cooking/game.js'
import { COUNTER, mounts } from '../games/cooking/layout.js'
import { transferPlan } from '../games/cooking/placement.js'
import { RECIPES } from '../games/cooking/recipes.js'
import { positionOf, targets } from '../games/cooking/targets.js'
import { footprint, supportedRest } from '../games/cooking/worktop.js'

// Exercise the real equipment and finish batches without a renderer.
const { outputFiles } = await build({
  stdin: {
    resolveDir: fileURLToPath(new URL('../games/cooking/', import.meta.url)),
    contents: `export { makeModel, restPose } from './scene.js'
               export { restingSurfaces } from './resting-surfaces.js'`,
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  loader: { '.webp': 'empty', '.bin': 'empty' },
})
const { makeModel, restPose, restingSurfaces } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)
const root = new Group()
restingSurfaces(root)
root.updateMatrixWorld(true)
const [mat, pad] = root.children
const bounds = (obj) => new Box3().setFromObject(obj, true)
const kitchen = () =>
  new Kitchen(
    {},
    RECIPES.findIndex((r) => r.id === 'salmon'),
  )
const down = (x, z) => new Raycaster(new Vector3(x, COUNTER + 0.4, z), new Vector3(0, -1, 0))
const height = (x, z) => down(x, z).intersectObject(root)[0].point.y
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, a + ' vs ' + b)

test('the two rests use at most three opaque draws with no coplanar bases or shadow passes', () => {
  let draws = 0
  root.traverse((o) => {
    if (!o.isMesh) return
    draws++
    assert.ok(!Array.isArray(o.material) && !o.material.transparent && !o.castShadow)
    const {
      attributes: { position, normal },
      index,
    } = o.geometry
    for (let i = 0; i < position.count; i++) assert.ok(normal.getY(i) > 0)
    for (let i = 0; i < (index?.count ?? position.count); i += 3) {
      const ys = [i, i + 1, i + 2].map((j) => position.getY(index ? index.getX(j) : j))
      assert.ok(Math.max(...ys) > 0)
    }
  })
  assert.ok(draws > 0 && draws <= 3)
})

test('both dirty return slots straddle recessed channels and support the lowest points of the tools', () => {
  const { min, max } = bounds(mat)
  assert.ok(min.x >= -1.69 && max.x < -1.522) // Outside the last raised sink rib.
  assert.ok(min.z >= -0.0135 && max.z <= 0.3755)
  near(min.y, COUNTER)
  near(max.y, COUNTER + 0.004)
  for (const id of ['tongs', 'spatula', 'probe', 'whisk']) {
    const g = kitchen()
    g.open.drawer = true
    assert.ok(g.grab(id))
    g[id + 'Dirty'] = true
    assert.ok(g.putBack(0))
    const p = positionOf(g, id)
    assert.equal(supportedRest('butter', p, 0, false), undefined)
    assert.ok(height(p.x, p.z) < max.y - 0.001)
    for (const sign of [-1, 1]) near(height(p.x + sign * 0.01, p.z), max.y)
    const tool = makeModel(id)
    tool.position.copy(p)
    tool.rotation.set(-Math.PI / 2, g.items[id].yaw, 0, 'YXZ')
    tool.updateMatrixWorld(true)
    const low = new Vector3(0, Infinity, 0),
      v = new Vector3()
    for (const part of tool.children) {
      const pos = part.geometry.attributes.position
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(part.matrixWorld)
        if (v.y < low.y) low.copy(v)
      }
    }
    assert.ok(low.y >= max.y - 1e-7, id)
    assert.ok(low.y - height(low.x, low.z) < 0.0006, id)
  }
})

test('the trivet stays inside the reserved footprint and below the sheet at every yaw', () => {
  const { x, y, z } = mounts.sheetStand
  const { w, d } = footprint('sheet')
  const { min, max } = bounds(pad)
  near((min.x + max.x) / 2, x)
  near((min.z + max.z) / 2, z)
  near(min.y, y)
  assert.ok(max.x - min.x <= w && max.z - min.z <= d)
  assert.ok(height(x, z) > y && height(x, z) < height(x, z + 0.02))
  const sheet = makeModel('sheet')
  restPose('sheet', sheet)
  const gap = bounds(sheet).min.y - max.y
  assert.ok(gap > 0 && gap < 0.0001)
  for (const angle of [0.36, Math.PI / 2, Math.PI]) {
    sheet.rotation.y = angle
    near(bounds(sheet).min.y - max.y, gap)
  }
})

test('the hot tray still targets the empty stand and returns the mitt on release', () => {
  const g = kitchen()
  const volumes = targets(g)
  const padBounds = bounds(pad)
  for (const id of ['mitt', 'dial', 'oven', 'ovenTimer', 'ovenPlus', 'ovenMinus', 'ovenPlay'])
    assert.ok(!padBounds.intersectsBox(volumes.get(id).bounds), id)
  g.cook.degrees.sheet = 180
  assert.ok(g.grab('mitt') && g.grab('sheet') && g.items.sheet.withMitt)
  g.turn('sheet', 0.45)
  volumes.refresh()
  const { x, z } = mounts.sheetStand
  const hit = volumes.raycast(down(x, z).ray)
  assert.equal(hit.id, 'sheetStand')
  assert.ok(hit.point.y > padBounds.max.y)
  const plan = transferPlan(g, 0, hit.id)
  assert.ok(g.use(hit.id, 0, { dropping: true }))
  assert.equal(g.loc('mitt'), 'home')
  assert.equal(g.loc('sheet'), 'home')
  assert.deepEqual(positionOf(g, 'sheet'), plan.center)
  assert.equal(g.items.sheet.yaw, 0)
})
