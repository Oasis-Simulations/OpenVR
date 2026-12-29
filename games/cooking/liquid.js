import { Vector3, Quaternion, Object3D, InstancedMesh, SphereGeometry, MeshStandardMaterial } from 'three'
import { clamp } from './layout.js'

const up = new Vector3(0, 1, 0)

// A tangential stroke imparts angular momentum. A straight fold moves
// the contents across the bottom without spinning them through a half
// turn as the utensil crosses the center. Inputs are in vessel radii.
export function stirredContents(contents, drag) {
  let x = 0,
    z = 0,
    lastX,
    lastZ,
    touching = false,
    omega = 0
  function touch(px, pz) {
    if (!Number.isFinite(px + pz) || Math.hypot(px, pz) > 1.2) return
    x = px
    z = pz
    touching = true
  }
  function step(dt) {
    let dx = 0,
      dz = 0
    if (touching && lastX !== undefined && dt > 0 && dt < 0.12) {
      dx = x - lastX
      dz = z - lastZ
      if (Math.hypot(dx, dz) < 0.97) {
        const speed = clamp((dx * lastZ - dz * lastX) / dt, -7, 7)
        omega += (speed - omega) * (1 - Math.exp(-dt * 16))
      } else dx = dz = 0
    }
    lastX = touching ? x : undefined
    lastZ = z
    touching = false
    const damp = Math.exp(-dt * drag)
    contents.rotation.y += (omega * (1 - damp)) / drag
    omega *= damp
    // Stay within the inner edge of the vessel, even on a fast sweep.
    const p = contents.position,
      decay = Math.exp(-dt * 10)
    p.x = clamp(p.x * decay + dx * 0.011, -0.007, 0.007)
    p.z = clamp(p.z * decay + dz * 0.011, -0.007, 0.007)
  }
  function reset() {
    contents.rotation.y = contents.position.x = contents.position.z = omega = 0
    lastX = undefined
    touching = false
  }
  return { touch, step, reset }
}

// Model the free surface in bowl coordinates. Tilt pushes the liquid toward
// the low rim, and changes in hand velocity leave a short, damped wave.
// A station jump or tracking gap must not count as a thrown bowl.
export function bowlSurface() {
  const localUp = new Vector3(),
    worldDelta = new Vector3(),
    vel = new Vector3(),
    last = new Vector3()
  const slope = new Vector3(),
    speed = new Vector3(),
    force = new Vector3(),
    inverse = new Quaternion()
  let tracking = false
  return (bowl, broth, portions, carried, dt) => {
    if (!portions || !carried || dt > 0.12) {
      tracking = false
      speed.setScalar(0)
      slope.setScalar(0)
      broth.quaternion.identity()
      return
    }
    if (dt <= 0) return
    inverse.copy(bowl.quaternion).invert()
    localUp.copy(up).applyQuaternion(inverse)
    const limit = portions === 2 ? 0.157 : 0.294
    localUp.y = 0
    force.copy(localUp).clampLength(0, limit)
    worldDelta.subVectors(bowl.position, last)
    last.copy(bowl.position)
    if (tracking && worldDelta.lengthSq() < 0.0324) {
      worldDelta.divideScalar(Math.max(dt, 0.008))
      const oldX = vel.x,
        oldZ = vel.z
      vel.lerp(worldDelta, 1 - Math.exp(-dt * 13))
      worldDelta.set(vel.x - oldX, 0, vel.z - oldZ).applyQuaternion(inverse)
      worldDelta.y = 0
      force.addScaledVector(worldDelta, 0.63).clampLength(0, limit)
    } else vel.setScalar(0)
    tracking = true
    for (let t = dt; t > 0; t -= 1 / 90) {
      const h = Math.min(t, 1 / 90)
      speed
        .addScaledVector(force, 235 * h)
        .addScaledVector(slope, -235 * h)
        .multiplyScalar(Math.exp(-9 * h))
      slope.addScaledVector(speed, h).clampLength(0, limit)
    }
    localUp.copy(slope)
    localUp.y = 1
    broth.quaternion.setFromUnitVectors(up, localUp.normalize())
  }
}

// A spill leaves the actual rim or cup with a little lateral velocity.
// Use real seconds, just like the wrist, regardless of kitchen clock speed.
export function drops(root) {
  const mesh = new InstancedMesh(
    new SphereGeometry(1, 7, 5),
    new MeshStandardMaterial({ color: 0xc53a0e, roughness: 0.26 }),
    22,
  )
  mesh.frustumCulled = false
  mesh.visible = false
  root.add(mesh)
  const origin = new Vector3(),
    dummy = new Object3D()
  let age = 1
  function splash(point) {
    if (!point) return
    origin.copy(point)
    age = 0
  }
  function update(dt) {
    mesh.visible = age < 0.53
    if (!mesh.visible) return
    age += dt
    for (let i = 0; i < mesh.count; i++) {
      const t = age - (i % 8) * 0.014,
        a = i * 2.39996
      const radius = (0.04 + (i % 5) * 0.065) * Math.max(t, 0)
      dummy.position.copy(origin)
      dummy.position.x += radius * Math.sin(a)
      dummy.position.z += radius * Math.cos(a)
      dummy.position.y -= 4.905 * t * t + 0.28 * t
      const r = t < 0 ? 0 : (0.004 + 0.001 * (i % 4)) * clamp((0.43 - t) * 9, 0, 1)
      dummy.scale.set(r, r * (1.3 + 3 * t), r)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
    }
    mesh.instanceMatrix.needsUpdate = true
  }
  return { splash, update }
}
