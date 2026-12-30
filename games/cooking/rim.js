import { Vector3 } from 'three'
import { RIM_HEIGHT, RIM_RADIUS, rimPoint } from './eggs.js'

const up = new Vector3()
const toward = new Vector3()
// Mark the far-right part of the lip as an example. Keep it on the
// viewer's right even after walking around or turning a held bowl.
export function rimPin(bowl, camera, out = new Vector3()) {
  up.set(0, 1, 0).applyQuaternion(bowl.quaternion)
  toward.setFromMatrixColumn(camera.matrixWorld, 2)
  return out
    .setFromMatrixColumn(camera.matrixWorld, 0)
    .addScaledVector(toward, -1)
    .projectOnPlane(up)
    .setLength(RIM_RADIUS)
    .addScaledVector(up, RIM_HEIGHT)
    .add(bowl.position)
}

const lip = Array.from({ length: 64 }, (_, i) => rimPoint((i * Math.PI) / 32))
const world = new Vector3()
// At a low viewing angle the rim projects to a shallow ellipse. Test
// against that ellipse, not against the box around the sides of the bowl.
export function projectedLip(bowl, project, x, y, touch, reach) {
  let best = Infinity,
    tap = false,
    found
  for (const local of lip) {
    world.copy(local).applyQuaternion(bowl.quaternion).add(bowl.position)
    const screen = project({ center: world, w: RIM_RADIUS * 2 })
    if (!screen || screen.distance > reach) continue
    const dx = x - screen.x,
      dy = screen.y - y
    const width = Math.min(touch ? 19 : 13, Math.max(touch ? 12 : 8, screen.radius * 0.27))
    const d = Math.hypot(dx, dy)
    const direct = d <= width
    if (!direct && (tap || dy <= 0 || dy > 68 || Math.abs(dx) > width)) continue
    const score = direct ? d : Math.abs(dx) * 2 + dy
    if (score >= best && (tap || !direct)) continue
    tap = direct
    best = score
    found = { screen, local, tap }
  }
  return found
}
