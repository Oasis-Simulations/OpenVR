import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { FrontSide, Group, Matrix4, Triangle, Vector3 } from 'three'
import { Kitchen } from '../games/cooking/game.js'
import { RECIPES } from '../games/cooking/recipes.js'
import { utensilTraces } from '../games/cooking/utensil-traces.js'

// Use the batched equipment, including the rotations of individual wires
// and jaws. The texture files and room light bake need no decoder here.
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('../games/cooking/scene.js', import.meta.url))],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  loader: { '.webp': 'empty', '.bin': 'empty' },
})
const { makeModel } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)

const ids = ['whisk', 'spatula', 'tongs', 'probe']
function kitchen(recipe = 'eggs') {
  const g = new Kitchen(
    {},
    RECIPES.findIndex((r) => r.id === recipe),
  )
  const items = Object.fromEntries(ids.map((id) => [id, new Group()]))
  const update = utensilTraces(items, g)
  const marks = Object.fromEntries(ids.map((id) => [id, items[id].children[0]]))
  return { g, items, update, marks }
}

// Signed distance to the nearest model face. Measuring the actual triangles
// catches gaps at the facets of the whisk, tapered probe and scalloped jaws.
function surface(id) {
  const triangles = []
  for (const { geometry } of makeModel(id).children) {
    const pos = geometry.attributes.position
    for (let i = 0; i < pos.count; i += 3) {
      const face = new Triangle().setFromAttributeAndIndices(pos, i, i + 1, i + 2)
      if (face.getArea() > 0) triangles.push(face)
    }
  }
  const p = new Vector3(),
    nearest = new Vector3(),
    normal = new Vector3()
  return (point) => {
    let best = Infinity
    for (const face of triangles) {
      face.closestPointToPoint(point, p)
      const d = p.distanceToSquared(point)
      if (d >= best) continue
      best = d
      nearest.copy(p)
      face.getNormal(normal)
    }
    return Math.sqrt(best) * Math.sign(p.subVectors(point, nearest).dot(normal))
  }
}

test('food and rinse beads intersect the working faces and stand less than 2 mm proud', () => {
  const { g, update, marks } = kitchen()
  const matrix = new Matrix4(),
    vertex = new Vector3()
  for (const id of ids) {
    const distance = surface(id)
    const mesh = marks[id]
    for (const dirty of [true, false]) {
      g[id + 'Dirty'] = dirty
      g.water = dirty ? 0 : 1.3
      update(0)
      assert.ok(mesh.visible && mesh.count)
      const pos = mesh.geometry.attributes.position
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix)
        assert.ok(distance(vertex.setFromMatrixPosition(matrix)) < 0, id + ' detached')
        let peak = -Infinity
        for (let j = 0; j < pos.count; j++) {
          vertex.fromBufferAttribute(pos, j).applyMatrix4(matrix)
          assert.ok(mesh.boundingSphere.containsPoint(vertex))
          assert.ok(vertex.y > 0.11, id + ' handle or display')
          peak = Math.max(peak, distance(vertex))
        }
        assert.ok(peak > 0.00025 && peak < 0.002, id + ' thickness ' + peak)
      }
    }
  }
})

test('one shared shape, one draw per dirty tool and no per-frame uploads while carrying it', () => {
  const { g, items, update, marks } = kitchen()
  for (const id of ids) {
    const mesh = marks[id]
    assert.ok(!mesh.visible && !mesh.count)
    assert.equal(items[id].children.length, 1)
    assert.equal(mesh.geometry, marks.whisk.geometry)
    assert.ok(mesh.isInstancedMesh && !mesh.castShadow && !mesh.geometry.groups.length)
    assert.ok(mesh.material.isMeshStandardMaterial && mesh.material.side === FrontSide)
    assert.ok(mesh.material.transparent && !mesh.material.depthWrite)
    g[id + 'Dirty'] = true
    update(0)
    const buffer = mesh.instanceMatrix,
      version = buffer.version
    items[id].position.set(0.15, 1.21, -0.42)
    items[id].rotation.set(-2.33, 0.62, -0.19)
    for (let i = 0; i < 90; i++) update(1 / 90)
    items[id].updateMatrixWorld(true)
    assert.ok(mesh.matrixWorld.equals(items[id].matrixWorld))
    assert.equal(mesh.instanceMatrix, buffer)
    assert.equal(buffer.version, version)
    assert.ok(mesh.visible && mesh.count)
    g[id + 'Dirty'] = false
    update(0)
    assert.ok(!mesh.visible && !mesh.count)
  }
})

test('washing removes the egg immediately, water drains in place and fresh contact restores the film', () => {
  const {
    g,
    update,
    marks: { whisk, spatula },
  } = kitchen()
  Object.assign(g.cook, { cracked: 3, salt: 1 })
  g.items.eggs.place = 'mix'
  assert.ok(g.grab('whisk') && g.bowl(0))
  update(0)
  assert.ok(whisk.visible && !spatula.visible)
  const egg = whisk.material,
    film = whisk.instanceMatrix.array.slice()
  assert.ok(g.wash(0, 'sink'))
  update(0)
  assert.ok(whisk.visible && whisk.material !== egg && whisk.material.opacity < egg.opacity)
  const wet = new Matrix4(),
    drained = new Matrix4()
  whisk.getMatrixAt(0, wet)
  g.menu = 'pause'
  update(2)
  whisk.getMatrixAt(0, drained)
  assert.ok(whisk.visible && drained.equals(wet))
  g.menu = ''
  update(0.85)
  whisk.getMatrixAt(0, drained)
  assert.ok(drained.getMaxScaleOnAxis() < wet.getMaxScaleOnAxis())
  assert.deepEqual(drained.elements.slice(12), wet.elements.slice(12))
  assert.ok(g.bowl(0))
  update(0)
  assert.equal(whisk.material, egg)
  assert.deepEqual(whisk.instanceMatrix.array, film)
  assert.ok(g.wash(0, 'tap'))
  update(0)
  update(1.5)
  assert.ok(!whisk.visible && !whisk.count)

  g.motion = false
  g.items.eggs.place = 'pan'
  assert.ok(g.grab('spatula') && g.skillet(0))
  update(0)
  assert.ok(spatula.visible && spatula.material === egg)
  assert.ok(g.wash(0, 'sink'))
  update(0)
  assert.ok(!spatula.visible)
})

test('a blocked rinse preserves meat juices and each hand washes independently until a restart', () => {
  const {
    g,
    update,
    marks: { tongs, probe },
  } = kitchen('steak')
  Object.assign(g.items.steak, { place: 'rest', dry: true })
  Object.assign(g.cook, { salt: 1, pepper: 1, oil: 1 })
  assert.ok(g.grab('tongs') && g.proteinTray(0, 'rest'))
  update(0)
  const juices = tongs.material
  assert.ok(tongs.visible && !probe.visible)
  assert.equal(g.wash(0, 'sink'), false)
  update(0.1)
  assert.ok(tongs.visible && tongs.material === juices)
  g.cook.degrees.pan = 190
  g.open.drawer = true
  assert.ok(g.skillet(0) && g.grab('probe', 1) && g.checkTemperature(1, 'pan'))
  update(0)
  assert.ok(tongs.visible && probe.visible)
  assert.ok(g.wash(0, 'sink'))
  update(0)
  assert.ok(tongs.material !== juices && probe.material === juices)
  g.start(g.index)
  update(0)
  assert.ok(!tongs.visible && !probe.visible)
})
