import * as THREE from 'three'

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
const mat = () => new THREE.Matrix4()

// End each sleeve at the tracked grip. A two-bone solve bends the elbow
// down and out, leaving head and controller poses entirely under user control.
export function firstPersonArms({ mesh, bones, local }, rig) {
  const inverse = mat(),
    transform = mat(),
    shift = mat()
  const rotation = new THREE.Quaternion()
  const a = v(),
    b = v(),
    c = v(),
    normal = v(),
    direction = v()
  const shoulder = v(),
    elbow = v(),
    wrist = v(),
    target = v()
  const euler = new THREE.Euler(0, 0, 0, 'YXZ')
  const localGrip = mat().makeRotationX(-0.37)
  const forward = mat().makeRotationY(Math.PI)
  const binds = [1, -1].map((side) => ({
    side,
    hand: side === 1 ? 'left' : 'right',
    joint: side === 1 ? 7 : 15,
    shoulder: v(side * 0.1919, 1.4408, -0.0654),
    elbow: v(side * 0.4663, 1.4408, -0.0701),
    wrist: v(side * 0.7389, 1.4408, -0.0654),
    grip: mat().makeBasis(v(0, 0, -side), v(-side, 0, 0), v(0, 1, 0)),
  }))

  // The texture uses row-major affine transforms with the final row omitted.
  function initial(out, p, id) {
    const j = id * 12
    const component = (i) => bones[i] * p.x + bones[i + 1] * p.y + bones[i + 2] * p.z + bones[i + 3]
    return out.set(component(j), component(j + 4), component(j + 8))
  }

  function write(id, bind, position) {
    transform.setPosition(position).multiply(shift.makeTranslation(-bind.x, -bind.y, -bind.z))
    const values = transform.transpose().elements
    for (let i = 0; i < 12; i++) bones[id * 12 + i] = values[i]
  }
  function sleeve(id, from, to, bind, side) {
    a.subVectors(to, from)
    const length = a.length()
    a.normalize().multiplyScalar(side)
    b.set(side, 0, 0)
    if (Math.abs(a.x) > 0.995) b.set(0, 1, 0)
    c.crossVectors(a, b).normalize()
    b.crossVectors(c, a)
    transform.makeBasis(a.multiplyScalar(length / 0.274), b, c)
    write(id, bind, from)
  }
  return (frame, ref, aspect, reduced) => {
    if (!mesh.visible || (!frame && (reduced || local.lean < 0.035))) return
    if (frame) {
      mesh.updateMatrix()
      rig.updateMatrix()
      inverse.copy(mesh.matrix).invert().multiply(rig.matrix)
    }
    for (const bind of binds) {
      const { side, joint } = bind
      initial(shoulder, bind.shoulder, joint)
      if (frame) {
        const source = Array.from(frame.session.inputSources).find(
          (s) => s.handedness === bind.hand && s.gripSpace,
        )
        const pose = source && frame.getPose(source.gripSpace, ref)
        if (!pose) continue
        transform
          .fromArray(pose.transform.matrix)
          .premultiply(inverse)
          .multiply(localGrip)
          .multiply(bind.grip)
        wrist.set(-side * 0.031, 0, 0).applyMatrix4(transform)
        transform.extractRotation(transform)
      } else {
        // The hand swing follows stride length and opposes the leading foot.
        // It stays in body space when the player looks up or down.
        const swing = 0.5 - 0.5 * side * Math.cos(local.stride * 2 * Math.PI + 0.59)
        const beat = 1 - (1 - swing) ** 1.84
        initial(wrist, bind.wrist, joint + 2)
        target.set(
          side * (0.37 - 0.158 * beat) * Math.min(1, aspect * 0.93),
          1.06 + 0.325 * beat,
          0.04 + 0.65 * beat,
        )
        wrist.lerp(target, local.lean)
        euler.set(0.38 + 0.43 * beat, -side * (0.36 + 0.21 * beat), side * 0.13, 'YXZ')
        rotation.setFromEuler(euler)
        transform.makeRotationFromQuaternion(rotation).premultiply(forward).multiply(bind.grip)
      }
      write(joint + 2, bind.wrist, wrist)
      direction.subVectors(wrist, shoulder)
      const reach = direction.length()
      direction.normalize()
      normal.set(side * 0.36, -0.8, -1)
      normal.addScaledVector(direction, -normal.dot(direction)).normalize()
      elbow.lerpVectors(shoulder, wrist, 0.5)
      elbow.addScaledVector(normal, Math.sqrt(Math.max(0.001, 0.274 ** 2 - 0.25 * reach ** 2)))
      sleeve(joint, shoulder, elbow, bind.shoulder, side)
      sleeve(joint + 1, elbow, wrist, bind.elbow, side)
    }
  }
}
