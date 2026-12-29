import { group, ball, ring, tube, batch, paint, metal } from './geometry.js'

const shafts = new Set(['knife', 'spatula', 'tongs', 'spoon', 'ladle', 'whisk', 'probe'])
const rims = new Set(['plate', 'sheet', 'mix', 'bowl'])
const fitted = new Map()

function cuff(hand, glove, x, y, z, yaw) {
  const wrist = group(hand, x, y, z, yaw)
  ball(wrist, glove, 0, 0, 0, 0.035, 0.024, 0.033, 14)
  ball(wrist, 0xfbf3df, 0, 0, 0.024, 0.042, 0.029, 0.035, 14)
  ring(wrist, paint(0x154a4c, 'cloth'), 0, 0, 0.002, 0.035, 0.004, [0, 0, 0], 24).scale.y = 0.76
  ring(wrist, metal(0xdba86c), 0, 0, 0.015, 0.039, 0.002, [0, 0, 0], 24).scale.y = 0.74
}
function digit(hand, material, points, radius) {
  tube(hand, material, points, radius, 10)
  ball(hand, material, ...points.at(-1), radius, radius, radius, 11)
}

// The controller's aim axis runs along each shaft. Keep the index at
// the bolster and curl the fingertips beneath the handle, clear of the edge.
function handleGrip(hand, glove) {
  ball(hand, glove, 0.003, 0.03, 0.008, 0.036, 0.0215, 0.052, 20)
  ball(hand, glove, -0.013, 0.023, 0.018, 0.023, 0.019, 0.036, 15)
  cuff(hand, glove, 0.012, 0.034, 0.057, 0.22)
  for (let i = 0; i < 4; i++) {
    const z = -0.034 + i * 0.0205
    const r = 0.0105 - Math.max(i - 1, 0) * 0.0007
    ball(hand, glove, 0.015, 0.029, z, 0.0155, 0.016, r * 1.19, 12)
    digit(
      hand,
      glove,
      [
        [0.011, 0.03, z],
        [0.026, 0.022, z],
        [0.028, 0.001, z],
        [0.019, -0.012, z],
        [0.002, -0.017, z - 0.002],
        [-0.009, -0.012, z - 0.004],
      ],
      r,
    )
  }
  digit(
    hand,
    glove,
    [
      [-0.014, 0.027, 0.015],
      [-0.026, 0.021, -0.005],
      [-0.027, 0.01, -0.031],
      [-0.019, 0.004, -0.052],
    ],
    0.0135,
  )
}

// Keep the thumb on the rim and fingers below it. Deeper vessels need
// clearance for the curved wall, where a flat plate rests on the palm.
function supportGrip(hand, glove, id) {
  const deep = id === 'mix' || id === 'bowl'
  const edge = id === 'sheet' ? 0.065 : id === 'mix' ? 0.027 : 0.044
  const height = deep ? 0.095 : id === 'sheet' ? 0.038 : 0.046
  const x = edge + 0.014
  ball(hand, glove, x, 0.005, 0.009, 0.046, 0.022, 0.048, 18)
  cuff(hand, glove, x + 0.038, 0.002, 0.05, 0.79)
  for (let i = 0; i < 4; i++) {
    const z = -0.027 + i * 0.0205
    const tip = x - 0.105 + 0.005 * (i - 1) ** 2
    digit(
      hand,
      glove,
      [
        [x, 0.004, z],
        [x - 0.035, 0.008, z],
        [tip + 0.018, 0.003, z],
        [tip, 0.006, z - 0.001],
      ],
      0.0107 - 0.0005 * i,
    )
  }
  digit(
    hand,
    glove,
    [
      [x + 0.016, 0.005, -0.013],
      [x + 0.012, height * 0.73, -0.025],
      [edge + 0.004, height + 0.011, -0.027],
      [edge - (deep ? 0.009 : 0.026), height + 0.009, -0.021],
    ],
    0.013,
  )
}

// Nitrile gloves with a rolled cuff. The knuckles fold onto a handle when
// the grip closes and the index stays extended when pointing at a control.
export function glove(root, index) {
  const rig = group(root),
    hand = group(rig),
    palm = group(hand),
    glove = paint(0x307672, 'matte')
  const sign = index === 0 ? 1 : -1
  ball(palm, glove, 0, 0, 0.004, 0.044, 0.026, 0.053, 18)
  ball(palm, glove, -sign * 0.022, 0.003, 0.008, 0.026, 0.021, 0.041, 15)
  ball(palm, glove, 0, 0, 0.053, 0.035, 0.02, 0.033, 14)
  ball(palm, 0xfbf3df, 0, 0, 0.073, 0.042, 0.027, 0.029, 13)
  ring(palm, paint(0x154a4c, 'cloth'), 0, 0, 0.053, 0.035, 0.005, [0, 0, 0], 24).scale.y = 0.73
  ring(palm, metal(0xdba86c), 0, 0, 0.064, 0.037, 0.002, [0, 0, 0], 24).scale.y = 0.72
  batch(palm)
  const fingers = []
  for (let i = 0; i < 4; i++) {
    const f = group(hand, (i - 1.5) * 0.0194 * sign, 0, -0.029 + Math.max(0, i - 1) * 0.004)
    const len = [0.032, 0.035, 0.033, 0.027][i]
    ball(f, glove, 0, 0, -len * 0.5, 0.011, 0.012, len * 0.78, 10)
    const tip = group(f, 0, 0, -len)
    ball(tip, glove, 0, 0, -len * 0.45, 0.0097, 0.01, len * 0.76, 10)
    fingers.push([f, tip])
  }
  const thumb = group(hand, -sign * 0.031, 0.005, 0.01)
  ball(thumb, glove, 0, 0, -0.019, 0.015, 0.015, 0.039, 14)
  // Batch the stable contact poses on first use. Share their
  // geometry for either hand and mirror the whole grip for lefties.
  const grips = new Map()
  let active
  function update(position, orientation, hold, grip, trigger) {
    rig.visible = true
    rig.position.copy(position)
    rig.quaternion.copy(orientation)
    const pose = shafts.has(hold) ? 'handle' : rims.has(hold) ? hold : ''
    if (active) active.visible = false
    hand.visible = !pose
    if (pose) {
      if (!grips.has(pose)) {
        if (!fitted.has(pose)) {
          const model = group()
          if (pose === 'handle') handleGrip(model, glove)
          else supportGrip(model, glove, pose)
          fitted.set(pose, batch(model))
        }
        const model = fitted.get(pose).clone()
        rig.add(model)
        model.scale.x = sign
        grips.set(pose, model)
      }
      active = grips.get(pose)
      active.visible = true
      return
    }
    hand.position.set(0, 0, 0)
    hand.rotation.set(0, 0, sign * 0.66)
    if (hold) hand.translateY(-0.018)
    const curl = hold || grip ? 1 : 0.22
    for (let i = 0; i < 4; i++) {
      const [f, tip] = fingers[i]
      const bend = i === 0 && !hold && !trigger ? 0.065 : curl
      f.rotation.x = -bend * (1.22 + i * 0.068)
      f.rotation.y = (1.54 - i) * 0.066 * sign * (1 - bend)
      tip.rotation.x = -1.19 * bend
    }
    thumb.rotation.y = sign * (0.55 - 0.91 * curl)
    thumb.rotation.x = -0.146 - 0.46 * curl
  }
  return { hand: rig, update }
}
