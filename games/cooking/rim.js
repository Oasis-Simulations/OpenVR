import { Vector3 } from 'three'
import { RIM_HEIGHT, RIM_RADIUS, rimPoint } from './eggs.js'

const up = new Vector3()
const toward = new Vector3()
const eye = new Vector3()
const right = new Vector3()
const center = new Vector3()

function rimAxis(axis) {
  axis.projectOnPlane(up)
  // Viewed edge-on, a screen axis can be parallel to the bowl normal.
  return axis.lengthSq() < 1e-12 ? axis.set(0, 0, 0) : axis.normalize()
}

// Bisect the screen-right and screen-up directions on the lip plane.
// Account for perspective when the bowl is off to one side of the view.
export function rimPin(bowl, camera, out = new Vector3()) {
  up.set(0, 1, 0).applyQuaternion(bowl.quaternion)
  center.copy(bowl.position).addScaledVector(up, RIM_HEIGHT)
  toward.setFromMatrixColumn(camera.matrixWorld, 2)
  eye.setFromMatrixPosition(camera.matrixWorld).sub(center)
  const depth = eye.dot(toward)
  right.setFromMatrixColumn(camera.matrixWorld, 0)
  out.setFromMatrixColumn(camera.matrixWorld, 1)
  if (camera.isPerspectiveCamera && depth > 0) {
    right.addScaledVector(toward, -right.dot(eye) / depth)
    out.addScaledVector(toward, -out.dot(eye) / depth)
  }
  rimAxis(out).add(rimAxis(right))
  if (out.lengthSq() < 1e-10) out.copy(right)
  return out.setLength(RIM_RADIUS).add(center)
}

const segments = 64
const step = (2 * Math.PI) / segments
const lip = Array.from({ length: segments }, (_, i) => rimPoint(i * step))
const middle = { x: 0, y: RIM_HEIGHT, z: 0 }
const world = new Vector3()
const fraction = (u) => Math.max(0, Math.min(1, u))

export function projectedLip(bowl, project, x, y, touch, reach = Infinity) {
  if (!Number.isFinite(x + y)) return
  function projectPoint(local) {
    world.copy(local).applyQuaternion(bowl.quaternion).add(bowl.position)
    const screen = project({ center: world, w: RIM_RADIUS * 2 })
    if (screen && Number.isFinite(screen.x + screen.y + screen.radius + screen.distance)) return screen
  }
  // Find the closest point along each projected chord. Also find the
  // first part of the lip a downward swipe would cross from above.
  let nearest, swipe
  const first = projectPoint(lip[0])
  let a = first
  for (let i = 0; i < lip.length; i++) {
    const b = i + 1 === lip.length ? first : projectPoint(lip[i + 1])
    if (a) {
      const dx = b ? b.x - a.x : 0,
        dy = b ? b.y - a.y : 0,
        length2 = dx * dx + dy * dy
      const u = length2 ? fraction(((x - a.x) * dx + (y - a.y) * dy) / length2) : 0
      const d = Math.hypot(x - a.x - u * dx, y - a.y - u * dy)
      // Where the front and back coincide, the front lip is visible.
      const range = b ? a.distance + u * (b.distance - a.distance) : a.distance
      if (!nearest || d < nearest.d - 1e-6 || (Math.abs(d - nearest.d) <= 1e-6 && range < nearest.range))
        nearest = { i, u, dx, dy, d, range }

      const v = dx ? fraction((x - a.x) / dx) : u
      const offset = v > 0 && v < 1 ? 0 : Math.abs(x - a.x - v * dx)
      const drop = a.y + v * dy - y
      if (
        drop > 0 &&
        drop <= 68 &&
        (!swipe || offset < swipe.offset || (offset === swipe.offset && drop < swipe.drop))
      )
        swipe = { i, u: v, dx, dy, offset, drop }
    }
    a = b
  }
  function resolve(candidate, tap) {
    if (!candidate) return
    const { i, u, dx, dy } = candidate
    // Correct the chord estimate on the actual curve, especially for
    // nearby bowls. Keep the screen and local contact at the same point.
    let local = rimPoint((i + u) * step)
    let screen = projectPoint(local)
    if (!screen) return
    const correction = tap
      ? ((x - screen.x) * dx + (y - screen.y) * dy) / (dx * dx + dy * dy)
      : (x - screen.x) / dx
    if (Number.isFinite(correction)) {
      local = rimPoint((i + fraction(u + correction)) * step)
      screen = projectPoint(local)
      if (!screen) return
    }
    if (screen.distance > reach) return
    const width = Math.min(touch ? 19 : 13, Math.max(touch ? 12 : 8, screen.radius * 0.27))
    const miss = Math.abs(x - screen.x)
    const drop = screen.y - y
    if (tap) {
      const d = Math.hypot(miss, drop)
      if (d > width) return
      // At a shallow angle the opening can be narrower than a fingertip.
      // Keep its hollow center clear without shrinking the outer target.
      const origin = d > 2 && projectPoint(middle)
      if (origin && d > Math.hypot(x - origin.x, y - origin.y)) return
    } else if (miss > width || drop <= 0 || drop > 68) return
    return { screen, local, tap }
  }
  return resolve(nearest, true) ?? resolve(swipe, false)
}
