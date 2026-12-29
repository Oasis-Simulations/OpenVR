import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, Vector3 } from 'three'
import { createRival } from './rivals.js'

test('standing and tucked operators keep eyes aligned with the collision model', () => {
  for (let id = 0; id < 4; id++) {
    const { group, update } = createRival(id)
    const head = group.getObjectByName('head')
    for (const duck of [0, .5, 1, 1.38]) {
      update(.2, 0, 0, 0, 0, duck)
      const eye = head.getWorldPosition(new Vector3())
      assert.ok(Math.abs(eye.y - (1.665 - .68 * duck)) < .01)
    }
    group.updateMatrixWorld()
    const mesh = group.children.find(node => node.isSkinnedMesh)
    assert.ok(new Box3().setFromObject(mesh, true).max.y < .90)
  }
})

test('the feet plant independently on an incline after rotating and translating the operator', () => {
  const { group, update } = createRival(0)
  group.position.set(6, 1.7, -4)
  group.rotation.y = Math.PI / 2
  const floor = (x, z) => 1.7 + .48 * (x - 6) + .03 * (z + 4)
  update(.25, 0, 0, 0, 0, 0, 0, 0, .37, floor)
  for (const name of ['rightFoot', 'leftFoot']) {
    const foot = group.getObjectByName(name).getWorldPosition(new Vector3())
    assert.ok(Math.abs(foot.y - floor(foot.x, foot.z) - .093) < .001)
  }
  assert.ok(group.getObjectByName('rifle').getWorldDirection(new Vector3()).y > .30)
})

test('movement, blind, hit and fall poses reset cleanly after respawn', () => {
  const { group, update } = createRival(2)
  const bones = group.children.find(node => node.isSkinnedMesh).skeleton.bones
  group.updateMatrixWorld()
  const initial = bones.map(b => b.matrixWorld.clone())
  for (let i = 0; i < 100; i++) {
    const t = i / 100
    update(t, 1, 1 - t, t, t, 1.38 * t, 2 * t - 1, t, Math.cos(7 * t))
    group.updateMatrixWorld()
    assert.ok(bones.every(b => b.matrixWorld.elements.every(Number.isFinite)))
  }
  update(0)
  group.updateMatrixWorld()
  assert.ok(bones.every((b, i) => b.matrixWorld.equals(initial[i])))
})
