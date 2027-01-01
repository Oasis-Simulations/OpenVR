import assert from 'node:assert/strict'
import test from 'node:test'
import { Euler, Group, Quaternion, Raycaster, Vector3 } from 'three'
import { EGG_HALF, EGG_WIDTH, RIM_HEIGHT, RIM_RADIUS } from '../games/cooking/eggs.js'
import { glove } from '../games/cooking/glove.js'
import { heldPose, poseGrip, spoutHeight } from '../games/cooking/hands.js'
import { movable, seasonings } from '../games/cooking/layout.js'

const position = new Vector3(0.38, 1.17, -0.61)
const rotation = new Quaternion().setFromEuler(new Euler(-0.41, 0.52, 0.73))

// Measure the actual skin in the requested reference frame. Neither the
// ordering of fingers in the mesh nor the rig hierarchy is part of the API.
function skin(hand, origin = position, orientation = rotation) {
  hand.updateMatrixWorld(true)
  const points = []
  const inverse = orientation.clone().invert()
  hand.traverseVisible((mesh) => {
    if (!mesh.isMesh) return
    const attr = mesh.geometry.attributes.position
    for (let i = 0; i < attr.count; i++) {
      const p = new Vector3().fromBufferAttribute(attr, i).applyMatrix4(mesh.matrixWorld)
      points.push(p.sub(origin).applyQuaternion(inverse))
    }
  })
  assert.ok(points.length)
  return points
}
function grasp(id, side, { at, cuts = 0 } = {}) {
  const rig = glove(new Group(), side)
  const pose = heldPose()
  const prop = id === 'bowl' ? 'plate' : id
  const item = { yaw: 0, cuts }
  if (at) {
    const rotation = new Quaternion().setFromEuler(new Euler(0.17, 1.12, -0.28))
    pose.grasp = { id: prop, item, rotation, offset: at.clone().negate().applyQuaternion(rotation) }
  }
  poseGrip(pose, prop, position, rotation, side, item)
  rig.update(position, rotation, id, true, false, pose)
  return { ...rig, pose, points: skin(rig.hand, pose.position, pose.orientation) }
}

test('right and left gloves mirror at the controller, including the original five-argument API', () => {
  const gloves = [0, 1].map((side) => glove(new Group(), side))
  for (const id of [null, 'bowl', ...movable]) {
    // The mitt replaces the glove. Both hands use the same asymmetric cookware handles.
    if (['mitt', 'pan', 'pot'].includes(id)) continue
    const [right, left] = gloves.map(({ hand, update }) => {
      hand.visible = false
      update(position, rotation, id, !!id, false)
      return skin(hand)
    })
    assert.equal(right.length, left.length)
    assert.ok(
      right.every((v, i) => {
        v.x *= -1
        return v.distanceTo(left[i]) < 1e-6
      }),
      id,
    )
  }
})

test('the shell has opposing contacts while its lower pole can strike the mixing bowl', () => {
  const tilt = Math.PI / 12
  const axis = new Vector3(0, 0, 1)
  const center = new Vector3(0, EGG_HALF, 0)
  for (const side of [0, 1]) {
    const { points } = grasp('eggs', side)
    const contacts = []
    for (const p of points) {
      assert.ok(p.y * Math.cos(tilt) > Math.abs(p.x) * Math.sin(tilt), 'finger below the tapping end')
      // Undo the tilt and taper in food.js.
      const v = p.clone().sub(center).applyAxisAngle(axis, 0.11)
      const height = v.y / EGG_HALF
      const r = EGG_WIDTH * (1 - 0.15 * height)
      const depth = Math.hypot(v.x / r, height, v.z / r) - 1
      assert.ok(depth > -0.08, 'pad inside shell')
      if (depth < 0.08) contacts.push(p)
    }
    assert.ok(contacts.some((p) => p.x < -0.019))
    assert.ok(contacts.some((p) => p.x > 0.019))
    assert.ok(contacts.some((p) => p.z < -0.013 && p.y > EGG_HALF))
  }
})

test('pads meet each seasoning container on both faces, below its outlet', () => {
  for (const id of seasonings)
    for (const side of [0, 1]) {
      const { points } = grasp(id, side)
      const contacts = points.filter(({ x, y, z }) => {
        if (id === 'stock') return Math.abs(x) < 0.046 && Math.abs(Math.abs(z) - 0.042) < 0.002
        if (id === 'pepper' && (y < 0.094 || y > 0.128)) return false
        const radius = id === 'pepper' ? 0.0235 : id.toLowerCase().endsWith('salt') ? 0.0365 : 0.04
        return Math.abs(Math.hypot(x, z) - radius) < 0.002
      })
      assert.ok(
        contacts.some((p) => p.z < -0.015),
        id,
      )
      assert.ok(
        contacts.some((p) => p.z > 0.015),
        id,
      )
      assert.ok(
        points.every((p) => p.y < spoutHeight[id] - 0.012),
        id,
      )
    }
})

test('grips stay on the handles and leave the blade, jaws, whisk, bowls and probe display clear', () => {
  for (const side of [0, 1]) {
    const knife = grasp('knife', side).points
    assert.ok(knife.every((p) => p.z > 0.03))
    assert.ok(knife.some((p) => Math.abs(p.x) < 0.01 && p.y < -0.01 && p.y > -0.015))
    for (const id of ['spoon', 'whisk', 'ladle', 'spatula', 'tongs']) {
      const { points } = grasp(id, side)
      assert.ok(
        points.every((p) => p.y < 0.023),
        id,
      )
      const contacts = points.filter(({ x, y, z }) => {
        if (id === 'tongs') x = Math.abs(x) - 0.099 * (0.135 + y)
        const radius = id === 'spoon' ? 0.01 : 0.0125
        return Math.abs(Math.hypot(x, z) - radius) < 0.002
      })
      assert.ok(
        contacts.some((p) => p.z < -0.009),
        id,
      )
      assert.ok(
        contacts.some((p) => (side ? p.x > 0.01 : p.x < -0.01)),
        id,
      )
    }
    const { hand, points, pose } = grasp('probe', side)
    assert.ok(points.every((p) => p.y < 0.048))
    assert.ok(points.some((p) => Math.abs(p.x) < 0.012 && Math.abs(p.z + 0.011) < 0.002))
    const ray = new Raycaster()
    ray.ray.direction.set(0, 0, -1).applyQuaternion(pose.orientation)
    for (const x of [-0.014, 0, 0.014])
      for (const y of [-0.043, -0.017, 0.009]) {
        ray.ray.origin.set(x, y, 0.2).applyQuaternion(pose.orientation).add(pose.position)
        ray.far = 0.186
        assert.equal(ray.intersectObject(hand).length, 0, 'LCD occluded')
      }
  }
})

test('a retained rim pickup supports the actual side of the dish', () => {
  for (const side of [0, 1]) {
    for (const [id, radius, top] of [
      ['mix', RIM_RADIUS, RIM_HEIGHT],
      ['bowl', 0.157, 0.091],
      ['plate', 0.157, 0.035],
      ['sheet', 0.1845, 0.032],
    ]) {
      const at = new Vector3(0, 0.033, -radius)
      const { points } = grasp(id, side, { at })
      assert.ok(
        points.some((p) => Math.abs(p.y - top) < 0.003 && Math.abs(p.z + radius) < 0.015),
        id,
      )
      assert.ok(
        points.some((p) => p.y < top * 0.3 && p.z > -radius + 0.032),
        id,
      )
      assert.ok(
        points.every((p) => p.z < -radius + 0.085),
        id,
      )
    }
  }
})

test('turning a tray held at a corner keeps the same edge in the hand', () => {
  for (const side of [0, 1]) {
    const at = new Vector3(side ? -0.257 : 0.257, 0.026, -0.1845)
    const { hand, update, pose, points } = grasp('sheet', side, { at })
    for (const angle of [-1.8, -0.2, 0.42, 1.7]) {
      const wrist = new Quaternion().setFromEuler(new Euler(0.4, angle, -0.31))
      poseGrip(pose, 'sheet', position, wrist, side, pose.item)
      update(position, wrist, 'sheet', true, false, pose)
      const turned = skin(hand, pose.position, pose.orientation)
      assert.ok(turned.every((p, i) => p.distanceTo(points[i]) < 1e-6))
    }
  }
})

test('a handoff can move along a handle but cannot move the fingers onto the blade or spout', () => {
  for (const side of [0, 1]) {
    const end = (z) => {
      const { points } = grasp('knife', side, { at: new Vector3(0, 0, z) })
      return Math.min(...points.map((p) => p.z))
    }
    const guard = end(0.035)
    assert.ok(guard > 0.03 && guard < 0.04)
    assert.ok(end(0.16) > guard + 0.025)
    const oil = grasp('oil', side, { at: new Vector3(0, 0.26, 0) })
    assert.ok(oil.points.every((p) => p.y < 0.18))
  }
})

test('the pot grip clears the rim and the pan grip follows the sloping handle', () => {
  const up = new Vector3(0, 1, 0)
  const across = new Vector3(1, 0, 0)
  const center = new Vector3(0, 0.078, 0.298)
  for (const side of [0, 1]) {
    const pot = grasp('pot', side).points
    assert.ok(pot.every((p) => p.y > 0.176 || Math.hypot(p.x, p.z) > 0.15))
    assert.ok(pot.some((p) => Math.abs(p.x - 0.194) < 0.006 && Math.abs(p.y - 0.138) < 0.003))
    const pan = grasp('pan', side).points
    for (const p of pan) {
      p.applyAxisAngle(up, 1.04).sub(center).applyAxisAngle(across, 0.205)
    }
    assert.ok(pan.every((p) => p.z > -0.06))
    for (const y of [-0.013, 0.013]) {
      assert.ok(pan.some((p) => Math.abs(p.x) < 0.01 && Math.abs(p.y - y) < 0.002))
    }
  }
})

test('whole produce and thin rounds both rest on the fingers without burying the slice', () => {
  for (const id of ['tomato', 'mozzarella']) {
    const whole = grasp(id, 0).points
    const slice = grasp(id, 0, { cuts: 3 }).points
    for (const pts of [whole, slice]) {
      assert.ok(
        pts.some((p) => Math.hypot(p.x, p.z) < 0.018 && Math.abs(p.y) < 0.002),
        id,
      )
    }
    const interior = slice.filter((p) => Math.hypot(p.x, p.z) < 0.04)
    assert.ok(interior.every((p) => p.y < 0.004 || p.y > 0.008))
    assert.ok(interior.some((p) => Math.abs(p.y - 0.011) < 0.002))
  }
})

test('release and trigger curl are continuous, then a steady hand only updates its transform', (t) => {
  let time = 0
  t.mock.method(performance, 'now', () => time)
  const { hand, update } = grasp('knife', 0)
  const meshes = []
  hand.traverse((m) => {
    if (m.isMesh) meshes.push(m)
  })
  assert.equal(meshes.length, 1)
  const { geometry } = meshes[0]
  assert.ok(geometry.index.count / 3 < 3200)
  const before = skin(hand)
  const move = (ms, trigger = false) => {
    time += ms
    update(position, rotation, null, false, trigger)
    return skin(hand)
  }
  const changed = (a, b) => Math.max(...a.map((p, i) => p.distanceTo(b[i])))
  assert.ok(changed(before, move(10)) < 1e-6)
  const during = move(55)
  const open = move(130)
  assert.ok(changed(before, during) > 0.01)
  assert.ok(changed(during, open) > 0.01)
  const fingertip = open.reduce((a, b) => (a.z < b.z ? a : b))
  const tip = open.indexOf(fingertip)
  assert.ok(fingertip.z < -0.1 && Math.hypot(fingertip.x, fingertip.y) < 0.002)
  const version = geometry.attributes.position.version
  update(new Vector3(), new Quaternion(), null, false, false)
  assert.equal(geometry.attributes.position.version, version)
  assert.ok(changed(open, move(10, true)) < 1e-6)
  const midPress = move(67.5, true)
  const pressed = move(90, true)
  assert.ok(changed(open, pressed) > 0.04)
  const chord = fingertip.clone().lerp(pressed[tip], 0.5)
  assert.ok(midPress[tip].distanceTo(chord) > 0.025, 'finger should curl in an arc')
  hand.visible = false
  assert.ok(changed(open, move(0)) < 1e-6, 'tracking resumed with a stale gesture')
})

test('fingers settle onto a newly attached knife without crossing its edge or lagging its motion', (t) => {
  let time = 0
  t.mock.method(performance, 'now', () => time)
  const { hand, update } = glove(new Group(), 1)
  const pose = heldPose()
  update(position, rotation, null, false, false)
  let first
  for (time = 0; time <= 90; time += 10) {
    const moving = position.clone().addScalar(0.001 * time)
    const tilt = new Quaternion().setFromEuler(new Euler(0.01 * time, 0.017 * time, 0.005 * time))
    poseGrip(pose, 'knife', moving, tilt, 1)
    update(moving, tilt, 'knife', true, false, pose)
    const points = skin(hand, pose.position, pose.orientation)
    assert.ok(
      points.every((p) => p.z > 0.03),
      'Finger on blade',
    )
    first ??= points
    if (time === 90) {
      const travel = Math.max(...points.map((p, i) => p.distanceTo(first[i])))
      assert.ok(travel > 0.005 && travel < 0.01)
    }
  }
})
