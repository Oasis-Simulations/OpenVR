import { Vector3 } from 'three'
import { BOARD, clamp } from './layout.js'
import { cutPoint, positionOf } from './targets.js'
import { Blade } from './motion.js'

// The usable edge is 24.5 cm long. The last 8 cm sweep upward to the tip.
// Project it onto the target's cutting line and evaluate height there, so
// rocking on the point and using the heel are both distinct from a stab.
export function knifeContacts(g, volumes, pose) {
  const stroke = new Blade(),
    axis = new Vector3(),
    point = new Vector3(),
    center = new Vector3()
  let current = '',
    lastCut = -1
  function reset() {
    stroke.reset()
    current = ''
  }
  // The broad side of the blade spans the cloves regardless of their
  // orientation. Solve for the point on that face directly above a clove.
  function crushHeight(yaw) {
    const det = axis.z * pose.up.x - axis.x * pose.up.z
    if (Math.abs(det) < 0.88) return
    const garlic = positionOf(g, 'garlic')
    let best = Infinity,
      height
    for (let i = -1; i <= 1; i++) {
      const dx = garlic.x + i * 0.019 * Math.cos(yaw) - pose.tip.x
      const dz = garlic.z - i * 0.019 * Math.sin(yaw) - pose.tip.z
      const length = (dz * pose.up.x - dx * pose.up.z) / det
      const across = (dx * axis.z - dz * axis.x) / det
      // A clove extends about 1 cm either side of its center.
      if (length < -0.104 || length > 0.126 || across < -0.011 || across > 0.061) continue
      const gap = Math.abs(across - 0.025) + 0.05 * Math.abs(length)
      if (gap >= best) continue
      best = gap
      height = pose.tip.y + axis.y * length + pose.up.y * across
    }
    return height
  }
  function sample(t) {
    const flat = Math.abs(pose.up.y) < 0.34
    axis.set(0, 0, 1).applyQuaternion(pose.orientation)
    if (!Number.isFinite(t + pose.up.y + axis.y) || Math.abs(axis.y) > 0.72 || (pose.up.y < 0.59 && !flat)) {
      reset()
      return
    }
    let best = Infinity,
      id,
      aim,
      cross = 0,
      height = 0
    for (const o of volumes.all()) {
      if (g.loc(o.id) !== 'board' || g.chopped(o.id)) continue
      const crush = g.id === 'steak' && o.id === 'garlic'
      if ((flat && !crush) || (g.handsOn && crush && !flat)) continue
      if (flat) {
        height = crushHeight(g.items.garlic.yaw)
        if (height !== undefined) id = o.id
        break
      }
      const yaw = g.items[o.id].yaw,
        s = Math.sin(yaw),
        c = Math.cos(yaw)
      const aligned = axis.z * c + axis.x * s
      if (Math.abs(aligned) < 0.64) continue
      const at = cutPoint(g, o.id)
      const dz = (at.z - pose.tip.z) * c + (at.x - pose.tip.x) * s
      const z = dz / aligned
      if (z < -0.128 || z > 0.129) continue
      const lift = 0.019 * clamp((-z - 0.039) / 0.084, 0, 1) ** 2
      point.copy(pose.tip).addScaledVector(axis, z).addScaledVector(pose.up, lift)
      const dx = (point.x - at.x) * c - (point.z - at.z) * s
      const range = o.id === 'garlic' ? 0.038 : o.id === 'chives' || o.id === 'asparagus' ? 0.058 : 0.064
      if (Math.abs(dx) > range || point.z < 0.014 || point.z > 0.438 || point.x < -0.37 || point.x > 0.28)
        continue
      const score = Math.abs(dx) + Math.abs(z) * 0.023 - (current === o.id ? 0.004 : 0)
      if (score >= best) continue
      best = score
      id = o.id
      aim = at
      cross = dx
      height = point.y
    }
    if (!id) {
      reset()
      return
    }
    const contact = flat ? 'press' : id
    if (current !== contact) {
      reset()
      current = contact
    }
    const low = !flat && aim.y - BOARD < 0.05
    // A deliberate press can start on the clove and move much more
    // slowly than a chopping stroke. The garlic sits 18 mm above wood.
    const hit = stroke.sample(
      point.set(cross, height, 0),
      t,
      center.set(0, BOARD, 0),
      0,
      0.076,
      0.085,
      flat ? 0.018 : low ? 0.026 : 0.074,
      flat ? 0.013 : low ? 0.012 : 0.019,
      flat ? 0.011 : 0.043,
    )
    if (!hit || t - lastCut < 0.075) return
    lastCut = t
    return { id, accuracy: hit.accuracy }
  }
  return { sample, reset }
}
