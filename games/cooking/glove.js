import { group, ball, ring, batch, paint, metal } from './geometry.js'

// Nitrile gloves with a rolled cuff. The knuckles fold onto a handle when
// the grip closes and the index stays extended when pointing at a control.
export function glove(root, index) {
  const hand = group(root),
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
  function update(position, orientation, hold, grip, trigger) {
    hand.visible = true
    hand.position.copy(position)
    hand.quaternion.copy(orientation)
    hand.rotateZ(sign * 0.66)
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
  return { hand, update }
}
