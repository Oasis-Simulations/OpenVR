import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { Group, Vector3 } from 'three'
import { boardMarks } from '../games/cooking/board-marks.js'
import { Kitchen } from '../games/cooking/game.js'
import { BOARD, COUNTER, mounts } from '../games/cooking/layout.js'
import { RECIPES } from '../games/cooking/recipes.js'
import { cutPoint } from '../games/cooking/targets.js'

function setup(recipe = 'caprese') {
  const g = new Kitchen(
    {},
    RECIPES.findIndex((r) => r.id === recipe),
  )
  const root = new Group()
  const mark = boardMarks(root, g)
  const [mesh] = root.children
  function cut(id, contact) {
    assert.ok(g.cut(id, 0, 1, contact))
    mark(g.events.pop())
  }
  return { g, root, mark, mesh, map: mesh.material.map, cut }
}

// Reconstruct the marked texel centers in world space, then measure
// across and along the expected knife stroke, in millimetres.
function pixels(mesh, at = mounts.board, yaw = 0) {
  const { data, width, height } = mesh.material.map.image
  const plane = mesh.geometry.parameters
  const pos = new Vector3()
  const points = []
  mesh.updateMatrixWorld()
  for (let k = 0; k < data.length; k += 4) {
    if (!data[k + 3]) continue
    const u = (((k / 4) % width) + 0.5) / width
    const v = (Math.floor(k / 4 / width) + 0.5) / height
    pos.set((u - 0.5) * plane.width, (v - 0.5) * plane.height, 0).applyMatrix4(mesh.matrixWorld)
    const dx = (pos.x - at.x) * 1000,
      dz = (pos.z - at.z) * 1000
    points.push({
      x: dx * Math.cos(yaw) - dz * Math.sin(yaw),
      z: dx * Math.sin(yaw) + dz * Math.cos(yaw),
      r: data[k],
      g: data[k + 1],
      b: data[k + 2],
      a: data[k + 3],
    })
  }
  return points
}

test('the whole decal sits above the printed grain and inside every curve of the juice groove', async () => {
  // Record the real routed strokes without needing a DOM or a renderer.
  const { outputFiles } = await build({
    stdin: {
      resolveDir: fileURLToPath(new URL('../games/cooking/', import.meta.url)),
      contents: `export { cuttingBoard } from './equipment.js'
                 import { textures } from './geometry.js'
                 textures.shadow = null`,
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    loader: { '.webp': 'empty' },
    banner: {
      js: `const document = { createElement: () => ({
      groove: [],
      getContext() {
        const lines = this.groove
        return {
          beginPath() {}, moveTo() {}, lineTo() {}, fillRect() {}, fillText() {},
          roundRect(...args) { this.path = args },
          stroke() { if (this.path) lines.push([...this.path, this.lineWidth]) }
        }
      }
    }) }`,
    },
  })
  const { cuttingBoard } = await import(
    'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
  )
  const { root, mesh } = setup()
  cuttingBoard(root, mounts.board.x, COUNTER, mounts.board.z)
  const grain = root.children[1].children.find((m) => m.material.map?.image?.groove)
  const { width, height, groove } = grain.material.map.image
  assert.ok(groove.length)
  const corners = mesh.geometry.attributes.position
  for (let i = 0; i < corners.count; i++) {
    const p = mesh.localToWorld(new Vector3().fromBufferAttribute(corners, i))
    assert.ok(p.y < BOARD)
    grain.worldToLocal(p)
    assert.ok(p.z > 0 && p.z < 0.001)
    const u = (p.x / grain.geometry.parameters.width + 0.5) * width
    const v = (0.5 - p.y / grain.geometry.parameters.height) * height
    for (const [x, y, w, h, r, stroke] of groove) {
      const dx = Math.max(0, x + r - u, u - x - w + r)
      const dy = Math.max(0, y + r - v, v - y - h + r)
      assert.ok(Math.hypot(dx, dy) < r - stroke / 2)
    }
  }
})

test('a turned blade scores the physical contact, including the signed offset exactly once', () => {
  const { g, cut, mesh } = setup()
  const item = g.items.tomato
  item.yaw = 1.03
  g.allocate(item, 'board')
  const { yaw } = item
  const point = cutPoint(g, 'tomato')
  const offset = -0.028
  point.x += offset * Math.cos(yaw)
  point.z -= offset * Math.sin(yaw)
  cut('tomato', { cutPoint: point, speed: 1.1, offset, draw: 0.08 })
  const marks = pixels(mesh, point, yaw)
  assert.ok(marks.every((p) => Math.abs(p.x) < 28 && Math.abs(p.z) < 84))
  for (const side of [-1, 1]) {
    const line = marks.filter((p) => Math.abs(p.x) < 0.5 && side * p.z > 33 && p.r < 150)
    assert.ok(line.length > 10)
  }
})

test('shortcut cuts follow all five guides on a rotated pair of soup tomatoes', () => {
  const { g, mark, mesh, cut } = setup('soup')
  const item = g.items.tomato
  item.yaw = -0.62
  g.allocate(item, 'board')
  for (let i = 0; i < 5; i++) {
    mark({ type: 'start' })
    const at = cutPoint(g, 'tomato')
    cut('tomato')
    const marks = pixels(mesh, at, item.yaw)
    assert.ok(marks.every((p) => Math.abs(p.x) < 22))
    assert.ok(marks.filter((p) => Math.abs(p.x) < 0.6 && p.r < 160).length > 48)
  }
})

test('a glancing cut near a corner clips in place without wrapping to the opposite edge', () => {
  const { g, mark, mesh } = setup()
  const { width, height } = mesh.geometry.parameters
  g.allocate(g.items.lemon, 'board')
  g.items.lemon.cuts = 1
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      mark({ type: 'start' })
      const point = mesh.localToWorld(new Vector3(sx * (width / 2 - 0.002), sy * (height / 2 - 0.002), 0))
      mark({ type: 'cut', id: 'lemon', cutPoint: point, speed: 50, draw: 2, offset: sx * 0.06 })
      const marks = pixels(mesh, point)
      assert.ok(marks.length > 50)
      assert.ok(marks.every((p) => Math.hypot(p.x, p.z) < 80))
    }
  }
})

test('produce leaves small distinct traces and a garlic press makes no long score', () => {
  function imprint(id, recipe, contact) {
    const { g, mesh, cut } = setup(recipe)
    g.allocate(g.items[id], 'board')
    const at = cutPoint(g, id)
    cut(id, contact)
    return pixels(mesh, at, g.items[id].yaw)
  }
  const tomato = imprint('tomato')
  const lemon = imprint('lemon', 'salmon')
  const garlic = imprint('garlic', 'steak')
  const chives = imprint('chives', 'eggs')
  const onion = imprint('onion', 'soup')
  assert.ok(tomato.some((p) => p.a > 210 && p.r > 225 && p.g > 180 && p.b < 150))
  assert.ok(chives.some((p) => p.a > 190 && p.g > p.r + 30))
  assert.ok(garlic.some((p) => p.a > 190 && p.r > 225 && p.g > 195))
  assert.ok(onion.some((p) => p.a > 125 && p.b > p.g + 20))
  for (const juice of [tomato, lemon]) {
    assert.ok(juice.some((p) => p.a > 84 && p.r > 210 && p.g > 180))
    assert.ok(juice.length > 2 * chives.length)
    assert.ok(juice.reduce((sum, p) => sum + p.a, 0) / juice.length < 64)
  }
  const extent = (marks) => Math.max(...marks.map((p) => Math.abs(p.z)))
  const chop = imprint('garlic', 'soup', { draw: 0.09 })
  assert.ok(extent(garlic) < 22 && extent(chop) > 30)
})

test('only cuts upload the same texture, restarting clears it, and teardown frees it', () => {
  const { g, root, mark, mesh, map, cut } = setup()
  const { data } = map.image
  const { geometry, material } = mesh
  assert.ok(
    !mesh.visible && !mesh.castShadow && material.transparent && !material.depthWrite && material.depthTest,
  )
  assert.ok(map.isDataTexture && data.byteLength <= 2 ** 21)
  assert.equal(root.children.length, 1)
  const start = map.version
  for (const id of ['steak', 'salmon', 'knife', 'unknown']) mark({ type: 'cut', id, cutPoint: mounts.board })
  for (const x of [NaN, Infinity, 1.7]) mark({ type: 'cut', id: 'lemon', cutPoint: { x, z: 0.1 } })
  assert.equal(map.version, start)
  assert.ok(!mesh.visible)
  g.allocate(g.items.tomato, 'board')
  cut('tomato')
  const first = data.slice()
  assert.ok(mesh.visible && first.some(Boolean))
  assert.equal(map.version, start + 1)
  for (const type of ['grab', 'place', 'pour', 'serve', 'water']) mark({ type })
  assert.equal(map.version, start + 1)
  assert.deepEqual(data, first)
  cut('tomato')
  assert.equal(map.version, start + 2)
  assert.notDeepEqual(data, first)
  g.start(g.index)
  mark(g.events.pop())
  assert.ok(!mesh.visible && !data.some(Boolean))
  assert.equal(map.version, start + 2)
  g.allocate(g.items.tomato, 'board')
  cut('tomato')
  assert.equal(map.version, start + 3)
  assert.equal(root.children[0], mesh)
  assert.equal(mesh.material.map.image.data, data)
  assert.deepEqual(data, first)
  let disposed = 0
  for (const obj of [geometry, material, map]) obj.addEventListener('dispose', () => disposed++)
  root.remove(mesh)
  assert.equal(disposed, 3)
})
