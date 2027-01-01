import { Euler, Quaternion, Vector3 } from 'three'
import { clamp } from './layout.js'
import { brothSurface } from './cooking.js'
import { RIM_HEIGHT, RIM_RADIUS } from './eggs.js'
import { toolTip, spoutHeight } from './hands.js'
import { lowestRim, spoonBottom } from './tool-contact.js'

const half = Math.PI / 2
const up = new Vector3(0, 1, 0),
  axis = new Vector3(),
  offset = new Vector3(),
  turn = new Quaternion(),
  euler = new Euler(0, 0, 0, 'YXZ')

// The working end stays pinned as the wrist moves. Most tools extend along
// local +Y, so twisting the shaft is a different motion from banking it.
export function poseAtTip(item, id, tip, pitch, yaw, roll, twist = 0) {
  item.quaternion.setFromEuler(euler.set(pitch, yaw, roll, 'YXZ'))
  if (twist) item.quaternion.multiply(turn.setFromAxisAngle(up, twist))
  if (toolTip[id]) offset.fromArray(toolTip[id])
  else if (id === 'mix') offset.set(0.003 - RIM_RADIUS, RIM_HEIGHT, 0)
  else offset.set(id === 'stock' ? 0.016 : 0, spoutHeight[id] || 0, 0)
  item.position.copy(tip).sub(offset.applyQuaternion(item.quaternion))
}

// Supply the same geometry to the contact calculations as a tracked hand.
const hand = { up: new Vector3() }
function contact(p, tip) {
  hand.orientation = p.quaternion
  hand.position = p.position
  hand.up.copy(up).applyQuaternion(p.quaternion)
  hand.tip = tip
  return hand
}

const broth = (g) => brothSurface(g.cook, g.cook.plate.soup + (g.load.ladle ? 1 : 0))
export const sweepRadius = { mix: 0.099, pot: 0.132, pan: 0.137 }

// Solve in vessel coordinates, with +Z toward the near edge at yaw zero.
// The pointer samples the full opening, but leave space for the width of
// the working head against the curved wall and its length below the tip.
export function stirPose(p, g, aim, yaw) {
  const { tool, target } = p
  const radius = sweepRadius[target]
  const right = (aim.x * Math.cos(yaw) - aim.z * Math.sin(yaw)) / radius
  const near = (aim.x * Math.sin(yaw) + aim.z * Math.cos(yaw)) / radius
  // Turn the broad face into each sweep. Damping by distance keeps a
  // slow fold and a fast stroke on the same path at different frame rates.
  const dx = right - (p.right ?? right),
    dz = near - (p.near ?? near)
  p.right = right
  p.near = near
  const span = Math.hypot(dx, dz)
  p.swing ??= 0
  if (span > 0) p.swing += (dx / span - p.swing) * (1 - Math.exp(-span * 4))
  const spatula = tool === 'spatula'
  const pitch = (spatula ? -2.33 : -2.78) - near * 0.32
  const bank = -right * (spatula ? 0.19 : 0.36) - 0.08 * p.swing
  aim.y = 0
  aim.clampLength(0, radius - (tool === 'whisk' ? 0.027 : 0.036))
  p.stirX = aim.x / radius
  p.stirZ = aim.z / radius
  aim.y = target === 'mix' ? 0.054 : target === 'pot' && g.cook.stock ? broth(g) - 0.019 : 0.033
  const twist = tool === 'whisk' ? 0 : 0.32 * right + 0.49 * p.swing
  poseAtTip(p, tool, aim, pitch, yaw, bank, twist)
  if (tool === 'spoon') {
    spoonBottom(contact(p, aim), offset)
    p.position.y += Math.max(0, 0.017 - offset.y)
  } else if (spatula) {
    // Scrape on the lower corner of the silicone blade.
    const q = p.quaternion
    const edge = axis.set(0, 0.188, 0).applyQuaternion(q).y
    const corner = 0.036 * Math.abs(axis.set(1, 0, 0).applyQuaternion(q).y)
    const face = 0.007 * Math.abs(axis.set(0, 0, 1).applyQuaternion(q).y)
    p.position.y = 0.017 - edge + corner + face
  }
}

export function bastePose(p, m, aim, yaw) {
  const r = Math.hypot(aim.x, aim.z) / sweepRadius.pan
  // Keep the scoop direction through the center, where atan2 is unstable.
  // Dip the underside into the butter and roll only after clearing the steak.
  if (r >= 0.63) m.scoopYaw = Math.atan2(aim.x, aim.z)
  const lift = clamp((0.63 - r) / 0.25, 0, 1)
  const tip = clamp((p.depth - 0.45) / 0.55, 0, 1)
  aim.y = 0
  aim.clampLength(0, 0.105)
  poseAtTip(p, 'spoon', aim, -2.205 + lift * 0.405, m.scoopYaw ?? yaw, 0, -1.33 * tip)
  spoonBottom(contact(p, aim), offset)
  p.position.y += 0.02 + 0.091 * lift - offset.y
}

// A downward drag inserts the shaft from the side. The reading belongs
// halfway through the meat, toward the broad end of the offset fillet.
export function probePose(p, aim, yaw, steer) {
  const steak = p.target === 'pan'
  const side = steak ? -0.183 : 0
  const facing = Math.cos(yaw - side) < 0 ? -1 : 1
  const heading = side + (facing < 0 ? Math.PI : 0) + 0.43 * steer
  const pitch = -half - (steak ? 0.235 : 0.27)
  aim.x = (steak ? 0 : -0.032) + clamp(aim.x * 0.32, -0.018, 0.018)
  aim.z = (steak ? 0 : -0.046) + clamp(aim.z * 0.15, -0.008, 0.008)
  aim.y = steak ? 0.044 : 0.046
  poseAtTip(p, 'probe', aim, pitch, heading, 0)
  p.position.addScaledVector(axis.copy(up).applyQuaternion(p.quaternion), -0.105 * (1 - p.depth))
}

export function liftPose(p, g, aim, yaw, steer) {
  const { tool, depth, target } = p
  const reach = 1 - depth
  const heading = yaw + steer * 0.42
  if (tool === 'ladle') {
    // A ladle's cup faces up at -1.92 radians. Estimate how far the
    // handle travels to the inner wall and lift it over the pot rim.
    aim.y = 0
    aim.clampLength(0, 0.073)
    aim.y = Math.max(0.027, broth(g) - 0.032) + reach * 0.16
    const side = aim.x * Math.cos(heading) - aim.z * Math.sin(heading)
    const near = aim.x * Math.sin(heading) + aim.z * Math.cos(heading)
    const run = Math.sqrt(0.132 ** 2 - side ** 2) - near
    const pitch = Math.max(1.92 + depth * 0.28, half + Math.atan2(0.186 - aim.y, run))
    poseAtTip(p, tool, aim, -pitch, heading, 0)
  } else if (tool === 'spatula') {
    const fish = target === 'sheet'
    const slope = fish ? 0.2 : 0.35
    aim.x = clamp(aim.x, -0.048, 0.048)
    aim.z = (fish ? -0.046 : 0) + clamp(aim.z * 0.4, -0.021, 0.021)
    // The flexible blade extends another 36 mm beyond the contact marker.
    aim.y = (fish ? 0.02 : 0.017) + 0.036 * Math.sin(slope) + 0.007 * Math.cos(slope)
    aim.addScaledVector(axis.set(Math.sin(heading), 0.75, Math.cos(heading)), 0.092 * reach)
    poseAtTip(p, tool, aim, -half - slope - 0.55 * reach, heading, 0)
  } else {
    const flip = p.kind === 'flip'
    aim.set(clamp(aim.x, -0.067, 0.067), 0.053, clamp(aim.z, -0.03, 0.03))
    aim.y += flip ? 0.117 * Math.sin(depth * Math.PI) : 0.105 * reach
    // Start with one jaw on either face. Roll about the shaft while the
    // handle stays on the cook's side throughout the turn.
    poseAtTip(p, tool, aim, -1.87, heading, 0, half - (flip ? Math.PI * depth : 0))
  }
}

const lipHeight = { plate: 0.035, mix: RIM_HEIGHT, pan: 0.063, pot: 0.174, sheet: 0.032, rest: 0.032 }
export function pourPose(p, g, aim, origin, frame, yaw, steer) {
  const { tool, target, depth } = p
  const fish = target === 'sheet' && g.loc('salmon') === 'sheet'
  const steak = target === 'rest' || target === 'steak'
  aim.y = 0
  if (fish || steak) {
    aim.x = clamp(aim.x, -0.073, 0.073)
    if (steak) aim.z = clamp(aim.z, -0.041, 0.041)
    else if (aim.z > 0.01 && g.loc('asparagus') === 'sheet') aim.z = clamp(aim.z, 0.014, 0.084)
    else aim.z = clamp(aim.z, -0.079, -0.013)
  } else aim.clampLength(0, target === 'mix' ? 0.081 : 0.112)
  aim.applyQuaternion(frame).add(origin)
  // Streams fall under gravity even when the receiving dish is tilted.
  const rim = target === 'plate' && g.id === 'soup' ? 0.089 : (lipHeight[target] ?? 0.032)
  const ladle = tool === 'ladle'
  const bowl = tool === 'mix'
  // Ease into the final tilt so that the mouth is already pointing down
  // when the stream begins. A slight initial bank selects one ladle lip.
  const tipped = 1 - (1 - depth) ** 2
  const tilt = ladle
    ? 0.02 + 1.4 * tipped
    : tipped * (bowl ? 1.46 : tool.toLowerCase().includes('salt') ? 2.85 : 2.08)
  // Keep the base of an upright bottle above the vessel on approach.
  const clearance = (spoutHeight[tool] || 0) * Math.cos(tilt) + 0.054 * Math.sin(tilt)
  aim.y += rim + Math.max(0.085 + 0.077 * (1 - depth), clearance + 0.024)
  poseAtTip(p, tool, aim, ladle ? -1.92 : 0, yaw + 0.3 * steer, ladle ? 0 : tilt, ladle ? -tilt : 0)
  if (ladle) {
    lowestRim(offset, contact(p, aim), 0.041, 0.048, true)
    p.position.add(aim).sub(offset)
  }
  if (bowl) p.quaternion.multiply(turn.setFromAxisAngle(up, g.items.mix.yaw))
  p.flow = clamp((depth - 0.58) / 0.42, 0, 1)
  p.flowTarget = steak ? 'rest' : target
  p.outlet ??= new Vector3()
  p.outlet.copy(aim)
}
