import * as T from 'three'

// One draw for all of the spent cases. Integrate in world space, so a case
// keeps its momentum when the player turns their head or lowers the weapon.
export function casings(scene) {
  const count = 22, up = new T.Vector3(0, 1, 0)
  const geometry = new T.CylinderGeometry(.006, .0066, .031, 9)
  const mesh = new T.InstancedMesh(geometry, new T.MeshPhongMaterial({
    color: 0xb68844, specular: 0xffe7b0, shininess: 42,
  }), count)
  mesh.frustumCulled = false
  mesh.count = 0
  scene.add(mesh)
  const slots = Array.from({length: count}, () => ({ p: new T.Vector3(), v: new T.Vector3(), ttl: 0 }))
  const pose = new T.Object3D(), rotation = new T.Quaternion()
  let head = 0
  return {
    eject(weapon, pistol) {
      const slot = slots[head++ % count]
      slot.ttl = 3
      slot.p.set(.037, .068, -.03).applyMatrix4(weapon.matrixWorld)
      weapon.getWorldQuaternion(rotation)
      slot.v.set(1.35 + Math.random() * .72, 1 + Math.random() * .7, .44).applyQuaternion(rotation)
      slot.spin = Math.random() * 17 + 12
      slot.short = pistol
    },
    frame(dt, reset = false) {
      mesh.count = 0
      for (const s of slots) {
        if (reset) s.ttl = 0
        if (s.ttl <= 0) continue
        s.ttl -= dt
        s.v.addScaledVector(up, -9.81 * dt)
        s.p.addScaledVector(s.v, dt)
        if (s.p.y < .008) {
          s.p.y = .008
          s.v.set(s.v.x * .6, Math.abs(s.v.y) * .27, s.v.z * .6)
          s.spin *= .46
        }
        pose.position.copy(s.p)
        pose.rotation.set(s.p.y <= .009 ? Math.PI / 2 : s.spin * s.ttl, s.spin, 0)
        pose.scale.y = s.short ? .74 : 1
        pose.updateMatrix()
        mesh.setMatrixAt(mesh.count++, pose.matrix)
      }
      if (mesh.count) mesh.instanceMatrix.needsUpdate = true
    },
  }
}
