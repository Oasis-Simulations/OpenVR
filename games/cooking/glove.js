import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  DynamicDrawUsage,
  Group,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Sphere,
  Vector3,
} from 'three'
import { heldPose, poseGrip } from './hands.js'
import { contactFrame, glovePose } from './glove-poses.js'

const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.72 })
const teal = 0x307672,
  seam = 0x154a4c,
  cream = 0xfbf3df
// Distance from knuckles as a fraction of palm length, extra mm, half
// breadth, thickness and colour. The rolled cuff shares the skin's mesh.
const palm = [
  [1, 39, 0, 0, 0xbfae93],
  [1, 45, 38, 25, cream],
  [1, 42, 41, 27, cream],
  [1, 21, 40, 26, cream],
  [1, 19, 41, 27, 0xdba86c],
  [1, 16, 41, 27, 0xdba86c],
  [1, 15, 40, 26, cream],
  [1, 9, 38, 25, cream],
  [1, 7, 35, 23, seam],
  [1, 4, 38, 25, seam],
  [1, 1, 37, 24, seam],
  [1, -1, 34, 21, teal],
  [0.82, 0, 34, 20, teal],
  [0.52, 0, 38, 21, teal],
  [0.23, 0, 42, 19, teal],
  [0, 0, 41, 16, teal],
  [0, -6, 38, 13, teal],
  [0, -11, 30, 8, teal],
  [0, -13, 0, 0, teal],
]
// The two small swells mark the interphalangeal joints. Taper the glove
// towards a rounded, slightly flattened pad, including on the pointing hand.
const digit = [
  [0, -0.96, 0],
  [0, -0.66, 0.82],
  [0, 0, 1.08],
  [0.13, 0, 1.02],
  [0.25, 0, 0.96],
  [0.38, 0, 0.95],
  [0.47, 0, 0.99],
  [0.51, 0, 0.97],
  [0.55, 0, 0.91],
  [0.64, 0, 0.9],
  [0.73, 0, 0.92],
  [0.78, 0, 0.88],
  [0.87, 0, 0.85],
  [1, 0, 0.84],
  [1, 0.36, 0.76],
  [1, 0.65, 0.55],
  [1, 0.8, 0.31],
  [1, 0.86, 0],
]
const radii = [11.1, 11.3, 10.6, 9.7, 13.8]
function circle(sides) {
  return Array.from({ length: sides }, (_, i) => {
    const angle = (2 * Math.PI * i) / sides
    return { x: Math.cos(angle), y: Math.sin(angle) }
  })
}
const palmRing = circle(24),
  fingerRing = circle(12)

// Both hands share the topology and colours. Close each strip at a single
// pole so normals remain smooth at the tips.
function topology() {
  const colors = [],
    triangles = []
  function strip(rows, sides) {
    let previous
    for (let i = 0; i < rows.length; i++) {
      const start = colors.length / 3
      const cap = i === 0 || i === rows.length - 1
      const tint = new Color(rows[i][4] ?? teal)
      for (let j = 0; j < (cap ? 1 : sides); j++) tint.toArray(colors, colors.length)
      for (let j = 0; j < sides; j++) {
        const k = (j + 1) % sides
        if (i > 1) triangles.push(previous + j, previous + k, cap ? start : start + j)
        if (!cap) triangles.push(i === 1 ? previous : previous + k, start + k, start + j)
      }
      previous = start
    }
  }
  strip(palm, palmRing.length)
  for (let i = 0; i < radii.length; i++) strip(digit, fingerRing.length)
  return {
    index: new BufferAttribute(new Uint16Array(triangles), 1),
    color: new BufferAttribute(new Float32Array(colors), 3),
  }
}
const { index, color } = topology()
const dynamic = () => new BufferAttribute(new Float32Array(color.count * 3), 3).setUsage(DynamicDrawUsage)
const across = new Vector3(1, 0, 0),
  underside = new Vector3(0, -1, 0)
const center = new Vector3(),
  u = new Vector3(),
  v = new Vector3(),
  tangent = new Vector3()
const axis = new Vector3(),
  curve = new CatmullRomCurve3()

// Reuse the same indexed surface throughout the gesture. Only the position
// and normal buffers change, and only while the fingers are moving.
function surface() {
  const geometry = new BufferGeometry()
  const positions = dynamic()
  geometry.setIndex(index)
  geometry.setAttribute('color', color)
  geometry.setAttribute('position', positions)
  geometry.setAttribute('normal', dynamic())
  geometry.boundingSphere = new Sphere(new Vector3(), 180)
  const mesh = new Mesh(geometry, material)
  mesh.receiveShadow = true
  let cursor
  function ring(sides, width, height) {
    if (!width) {
      positions.setXYZ(cursor++, center.x, center.y, center.z)
      return
    }
    for (const side of sides) {
      const x = width * side.x,
        y = height * side.y
      positions.setXYZ(
        cursor++,
        center.x + u.x * x + v.x * y,
        center.y + u.y * x + v.y * y,
        center.z + u.z * x + v.z * y,
      )
    }
  }
  function fit(length, fingers) {
    cursor = 0
    axis.copy(fingers[3][0]).normalize()
    v.copy(underside)
    for (const [t, z, width, height] of palm) {
      center.set(0, 0, t * length + z)
      u.lerpVectors(across, axis, 1 - t).normalize()
      ring(palmRing, width, height)
    }
    for (let i = 0; i < 5; i++) {
      curve.points = fingers[i]
      const r = radii[i]
      u.copy(across)
      for (const [t, cap, scale] of digit) {
        // Average the bend over a knuckle. A point tangent here can turn
        // faster than the inside of the pad and fold its surface over.
        curve.getPoint(Math.max(0, t - 0.12), center)
        curve
          .getPoint(Math.min(1, t + 0.12), tangent)
          .sub(center)
          .normalize()
        curve.getPoint(t, center).addScaledVector(tangent, r * cap)
        // Parallel transport keeps each ring perpendicular to the bone,
        // even where the fingertip turns back underneath the handle.
        v.crossVectors(tangent, u)
        if (v.lengthSq() < 1e-6) v.crossVectors(tangent, underside)
        v.normalize()
        u.crossVectors(v, tangent)
        const radius = r * scale * (i === 4 ? 1 + 0.27 * (1 - t) ** 3 : 1)
        ring(fingerRing, radius, radius * 0.95)
      }
    }
    positions.needsUpdate = true
    geometry.computeVertexNormals()
  }
  return { mesh, fit }
}

// Blend bends at the joints. A curled fingertip points almost exactly
// backwards, so a straight lerp of its positions would collapse the bone.
const fromAxis = new Vector3(),
  toAxis = new Vector3(),
  direction = new Vector3()
const fromBend = new Quaternion(),
  toBend = new Quaternion()
function articulate(points, from, to, t) {
  points[0].lerpVectors(from[0], to[0], t)
  direction.set(0, 0, -1)
  fromAxis.copy(direction)
  toAxis.copy(direction)
  for (let i = 1; i < points.length; i++) {
    u.subVectors(from[i], from[i - 1])
    v.subVectors(to[i], to[i - 1])
    const length = u.length() * (1 - t) + v.length() * t
    fromBend.setFromUnitVectors(fromAxis, u.normalize())
    toBend.setFromUnitVectors(toAxis, v.normalize())
    direction.applyQuaternion(fromBend.slerp(toBend, t))
    points[i].copy(points[i - 1]).addScaledVector(direction, length)
    fromAxis.copy(u)
    toAxis.copy(v)
  }
}

const zero = new Vector3(),
  identity = new Quaternion()
const joints = () => radii.map(() => Array.from({ length: 5 }, () => new Vector3()))
export function glove(root, index) {
  const hand = new Group(),
    frame = new Group()
  const sign = index === 0 ? 1 : -1
  const { mesh, fit } = surface()
  root?.add(hand)
  hand.add(frame)
  frame.add(mesh)
  frame.scale.set(sign * 0.001, 0.001, 0.001)
  hand.visible = false

  const fallback = heldPose(),
    inverse = new Quaternion()
  const current = joints(),
    start = joints()
  const origin = new Vector3(),
    rotation = new Quaternion()
  const oldFrame = new Vector3(),
    oldRotation = new Quaternion()
  let target, began, duration, length, oldLength, moving, openThumb
  function update(position, orientation, hold, grip, trigger, pose) {
    const next = glovePose(hold, grip, trigger, pose?.item?.cuts)
    const snap = !hand.visible || !target
    hand.visible = true
    hand.position.copy(position)
    hand.quaternion.copy(orientation)
    if (hold) {
      if (!pose) {
        pose = fallback
        poseGrip(pose, hold === 'bowl' ? 'plate' : hold, position, orientation, index)
      }
      inverse.copy(pose.orientation).invert()
      frame.position.subVectors(position, pose.position).applyQuaternion(inverse)
      contactFrame(next.key, frame.position, frame.quaternion, sign)
      inverse.copy(orientation).invert()
      frame.position
        .applyQuaternion(pose.orientation)
        .add(pose.position)
        .sub(position)
        .applyQuaternion(inverse)
      frame.quaternion.premultiply(pose.orientation).premultiply(inverse)
    }
    if (target === next && !moving) return
    const now = performance.now()
    if (snap || target !== next) {
      began = now
      duration = snap ? 0 : hold ? 75 : 135
      openThumb = !hold && (grip || target?.squeezed)
      target = next
      oldFrame.copy(frame.position)
      oldRotation.copy(frame.quaternion)
      const attach = snap || hold
      origin.copy(attach ? next.position : mesh.position)
      rotation.copy(attach ? next.rotation : mesh.quaternion)
      oldLength = attach ? next.length : length
      for (let i = 0; i < 5; i++) {
        // The prop is already in place on pickup. Bring the pads in from
        // just outside the grasp, never sweep a pointing finger through it.
        const opposite = next.fingers[i === 4 ? 0 : 4][4]
        const opening = axis.subVectors(next.fingers[i][4], opposite).setLength(7)
        for (let j = 0; j < 5; j++) {
          start[i][j].copy(attach ? next.fingers[i][j] : current[i][j])
          if (hold) start[i][j].addScaledVector(opening, j / 4)
        }
      }
    }
    const time = duration ? Math.min(1, (now - began) / duration) : 1
    const t = time * time * (3 - 2 * time)
    moving = time < 1
    if (!hold) {
      frame.position.lerpVectors(oldFrame, zero, t)
      frame.quaternion.slerpQuaternions(oldRotation, identity, t)
    }
    mesh.position.lerpVectors(origin, next.position, t)
    mesh.quaternion.slerpQuaternions(rotation, next.rotation, t)
    length = oldLength + (next.length - oldLength) * t
    for (let i = 0; i < 5; i++) {
      if (moving && !hold) articulate(current[i], start[i], next.fingers[i], t)
      else for (let j = 0; j < 5; j++) current[i][j].lerpVectors(start[i][j], next.fingers[i][j], t)
    }
    if (moving && openThumb) {
      // Clear the index as it unfolds from underneath the thumb.
      const thumb = current[4]
      for (let j = 1; j < 5; j++)
        thumb[j]
          .sub(thumb[0])
          .applyAxisAngle(across, -1.2 * t * (1 - t))
          .add(thumb[0])
    }
    fit(length, current)
  }
  return { hand, update }
}
