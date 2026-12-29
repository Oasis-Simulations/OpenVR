import assert from 'node:assert/strict'
import test from 'node:test'
import { mapUV } from '../dist/dom.js'
import { contact } from '../dist/input.js'

test('UVs map to top-left CSS pixels and the far edges stay inside', () => {
  assert.deepEqual(mapUV(0, 1, 800, 480), { x: 0, y: 0 })
  assert.deepEqual(mapUV(0.5, 0.25, 800, 480), { x: 400, y: 360 })
  const edge = mapUV(1, 0, 800, 480)
  assert.ok(edge.x < 800 && edge.x > 799 && edge.y < 480 && edge.y > 479)
  for (const u of [1.001, -0.001, NaN]) assert.equal(mapUV(u, 1, 800, 480), null)
  assert.equal(mapUV(0.5, 0.5, 0, 0), null)
})

test('fingertips can overshoot the surface without a second tap on release', () => {
  let down = false, hits = 0
  for (const z of [0.2, 0.011, -0.02, -0.08, -0.03, 0.014, 0.008, 0.015, 0.017]) {
    const next = contact(z, down)
    if (next && !down) hits++
    down = next
  }
  assert.equal(hits, 1)
  assert.equal(down, false)
  assert.equal(contact(-0.1, false), false)
})
