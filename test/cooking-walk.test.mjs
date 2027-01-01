import test from 'node:test'
import assert from 'node:assert/strict'
import { counterBounds, mounts, stationPose, stations, walk } from '../games/cooking/layout.js'

const [left, right, back, front] = counterBounds
const radii = [0.195, 0.165]
const epsilon = 1e-9

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < epsilon, actual + ' differs from ' + expected)
}

function clear({ x, z }, r) {
  assert.ok(x >= -3.49 + r - epsilon && x <= 3.16 - r + epsilon)
  assert.ok(z >= -2.33 + r - epsilon && z <= 2.76 - r + epsilon)
  const gap = Math.hypot(Math.max(left - x, 0, x - right), Math.max(back - z, 0, z - front))
  assert.ok(gap >= r - epsilon, 'island clearance ' + gap + ' at ' + x + ', ' + z)
}

test('free walking keeps the requested displacement and all station landings stay in reach', () => {
  const p = { ...stations.prep, y: 1.58 }
  walk(p, 0.013, -0.024)
  assert.deepEqual(p, { ...stations.prep, x: 0.013, z: stations.prep.z - 0.024, y: 1.58 })
  for (const xr of [false, true]) {
    const r = xr ? 0.165 : 0.195
    for (const [id, goal] of Object.entries(mounts)) {
      const landing = stationPose(goal.station, { id, ...goal }, xr)
      const pose = { ...landing }
      walk(pose, 0, 0, r)
      assert.deepEqual(pose, landing, id)
      clear(pose, r)
    }
  }
})

test('a long step stops on the first island face and keeps the motion along it', () => {
  for (const r of radii) {
    for (const [x, z, dx, dz, endX, endZ] of [
      [0, stations.prep.z, 0.25, -1, 0.25, front + r],
      [0, stations.prep.z, -0.52, -5, -0.52, front + r],
      [0, stations.stove.z, 0.25, 5, 0.25, back - r],
      [stations.fridge.x, 0, 6, -0.23, left - r, -0.23],
      [stations.pass.x, 0, -6, 0.31, right + r, 0.31],
    ]) {
      const p = { x, z }
      walk(p, dx, dz, r)
      near(p.x, endX)
      near(p.z, endZ)
    }
  }
  const prep = { ...stations.prep }
  walk(prep, 0, -2.5)
  near(prep.z, front + 0.195)
})

test('walking into the perimeter slides to the actual bench and pass clearances', () => {
  for (const r of radii) {
    const p = { ...stations.pass }
    walk(p, 4, -0.23, r)
    near(p.x, 3.16 - r)
    near(p.z, stations.pass.z - 0.23)
    walk(p, 2, -4, r)
    near(p.x, 3.16 - r)
    near(p.z, -2.33 + r)
    walk(p, -8, -1, r)
    near(p.x, -3.49 + r)
    near(p.z, -2.33 + r)
    walk(p, -1, 8, r)
    near(p.x, -3.49 + r)
    near(p.z, 2.76 - r)
  }
})

test('a short chord hits each rounded corner even when both endpoints are clear', () => {
  for (const r of radii) {
    for (const [x, sx] of [
      [left, -1],
      [right, 1],
    ]) {
      for (const [z, sz] of [
        [back, -1],
        [front, 1],
      ]) {
        const p = { x: x + sx * 0.47 * r, z: z + sz * 0.9 * r }
        const dx = sx * 0.43 * r,
          dz = -sz * 0.43 * r
        clear(p, r)
        clear({ x: p.x + dx, z: p.z + dz }, r)
        walk(p, dx, dz, r)
        clear(p, r)
        // The player comes off the arc on its 45-degree tangent.
        near(sx * (p.x - x) + sz * (p.z - z), Math.SQRT2 * r)
        assert.ok(sx * (p.x - x) > 0.9 * r)
        assert.ok(sz * (p.z - z) < 0.6 * r)
      }
    }
  }
})

test('holding a diagonal rounds the end of a counter and releases into the aisle', () => {
  for (const r of radii) {
    const p = { x: right - 0.01, z: front + r }
    walk(p, 0.025, -0.03, r)
    assert.ok(p.x > right && p.z < front + r)
    near(Math.hypot(p.x - right, p.z - front), r)
    for (let i = 0; i < 14; i++) walk(p, 0.025, -0.03, r)
    assert.ok(p.x > right + r && p.z < front)
    const { x, z } = p
    walk(p, 0.025, -0.03, r)
    near(p.x, x + 0.025)
    near(p.z, z - 0.03)
  }
})

test('grazing a corner or walking away from contact does not cost any movement', () => {
  for (const r of radii) {
    const p = { x: right + 0.4 * r, z: front + (Math.SQRT2 - 0.4) * r }
    walk(p, 0.6 * r, -0.6 * r, r)
    near(p.x, right + r)
    near(p.z, front + (Math.SQRT2 - 1) * r)
    const q = { x: right + r, z: 0 }
    walk(q, 0.018, -0.021, r)
    near(q.x, right + r + 0.018)
    near(q.z, -0.021)
  }
})

test('sliding along a face and around a corner is stable across frame rates and stalls', () => {
  const schedules = [15, 30, 60, 72, 90, 120, 144].map((hz) => Array(hz).fill(1 / hz))
  schedules.push([0.02, 0.19, 0.03, 0.51, 0.25])
  for (const r of radii) {
    for (const [x, z, dx, dz] of [
      [1.61, front + r, 0.56, -0.72],
      [1.7, front + r, 0.14, -1.25],
      [1.77, front + 0.4, 0, -1.3],
      [right + 0.4, front + 0.2, -0.82, -1.84],
      [left - 0.12, back - 0.36, 0.65, 1.14],
      [right + 0.96 * r, front + 0.28 * r, -1.2, -2],
      [right, front + r, 1.8e-7, -1.8],
    ]) {
      const run = (frames) => {
        const p = { x, z }
        for (const dt of frames) {
          const { x: beforeX, z: beforeZ } = p
          walk(p, dx * dt, dz * dt, r)
          clear(p, r)
          const mx = p.x - beforeX,
            mz = p.z - beforeZ
          assert.ok(Math.hypot(mx, mz) <= Math.hypot(dx, dz) * dt + epsilon)
          assert.ok(mx * dx + mz * dz >= -epsilon)
        }
        return p
      }
      const expected = run([1])
      for (const frames of schedules) {
        const p = run(frames)
        near(p.x, expected.x)
        near(p.z, expected.z)
      }
    }
  }
})

test('an overlapping starting pose recovers to the nearest exposed side without getting stuck', () => {
  for (const r of radii) {
    const p = { x: right - 0.02, z: 0.1 }
    walk(p, -0.01, 0.03, r)
    near(p.x, right + r)
    near(p.z, 0.13)
    for (let i = 0; i < 100; i++) walk(p, -0.02, 0, r)
    near(p.x, right + r)
    near(p.z, 0.13)
    const q = { x: 0, z: 0 }
    walk(q, 0, 0, r)
    near(q.x, 0)
    near(q.z, front + r)
    const corner = { x: left - 0.05, z: back - 0.05 }
    walk(corner, 0, 0, r)
    near(corner.x, left - r * Math.SQRT1_2)
    near(corner.z, back - r * Math.SQRT1_2)
  }
})
