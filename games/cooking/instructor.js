import { indexSurface } from './indexed.js'
import { MathUtils } from 'three'
import {
  group,
  ball,
  tube,
  lathe,
  cylinder,
  ring,
  paint,
  metal,
  half,
  TAU,
  batch,
  sign,
  lettering,
  randomStream,
} from './geometry.js'
import { clamp, mounts } from './layout.js'

const skin = 0xc27b50,
  hair = 0x3a201b,
  coat = 0xeadfce,
  red = 0xb5200e
function face(head) {
  const staticFace = group(head)
  const cheek = paint(0xc87a4c, 'matte')
  ball(staticFace, skin, 0, 0.02, 0.004, 0.114, 0.141, 0.113, 30)
  ball(staticFace, cheek, 0, -0.041, 0.026, 0.098, 0.09, 0.093, 26)
  for (const s of [-1, 1]) {
    ball(staticFace, skin, 0.109 * s, -0.021, -0.005, 0.022, 0.031, 0.017)
    ring(staticFace, metal(0xffbc48), s * 0.115, -0.054, 0.001, 0.017, 0.0032, [0, 0, 0], 20)
    ball(staticFace, 0xc97555, 0.054 * s, -0.043, 0.084, 0.036, 0.024, 0.024, 18)
    for (let k = 0; k < 4; k++)
      ball(
        staticFace,
        0x9d5532,
        s * (0.041 + 0.008 * k),
        -0.032 - 0.007 * Math.sin(k * 2.69),
        0.109 - 0.003 * k,
        0.0014,
        0.0014,
        0.0012,
        7,
      )
    tube(
      staticFace,
      hair,
      [
        [s * 0.017, 0.034, 0.11],
        [s * 0.043, 0.046, 0.105],
        [s * 0.071, 0.041, 0.084],
        [s * 0.078, 0.037, 0.076],
      ],
      0.0049,
      7,
      11,
    )
    for (let i = 0; i < 4; i++)
      ball(
        staticFace,
        hair,
        s * (0.09 + 0.007 * Math.sin(i)),
        0.086 - 0.03 * i,
        -0.002,
        0.031,
        0.052,
        0.047,
        12,
      )
    tube(
      staticFace,
      0x482117,
      [
        [s * 0.068, 0.124, 0.038],
        [s * 0.097, 0.067, 0.061],
        [s * 0.103, 0.012, 0.047],
        [s * 0.094, -0.044, 0.044],
      ],
      0.012,
      8,
    )
  }
  ball(staticFace, skin, 0, -0.008, 0.107, 0.013, 0.033, 0.014, 14)
  ball(staticFace, 0xc97953, 0, -0.029, 0.123, 0.017, 0.013, 0.012, 16)
  ball(staticFace, 0x411d18, 0, -0.062, 0.115, 0.036, 0.012, 0.004, 22)
  tube(
    staticFace,
    0xfdf6df,
    [
      [-0.031, -0.057, 0.116],
      [0, -0.061, 0.12],
      [0.03, -0.057, 0.116],
    ],
    0.0043,
    7,
  )
  tube(
    staticFace,
    0x9f3d2c,
    [
      [-0.038, -0.055, 0.108],
      [-0.029, -0.066, 0.114],
      [0, -0.074, 0.115],
      [0.029, -0.065, 0.114],
      [0.039, -0.054, 0.108],
    ],
    0.0038,
    7,
  )
  ball(staticFace, hair, 0, 0.055, -0.035, 0.122, 0.124, 0.115, 22)
  ball(staticFace, hair, 0, 0.011, -0.143, 0.082, 0.081, 0.074, 16)
  for (let i = -4; i <= 4; i++)
    ball(
      staticFace,
      0x492317,
      0.021 * i,
      0.095 - 0.006 * Math.abs(i),
      0.069 - 0.0017 * i * i,
      0.042,
      0.039,
      0.051,
      16,
      [0.12, 0, -0.427],
    )
  const hat = group(staticFace, 0, 0.112, 0, [0, 0.03, 0.052])
  cylinder(hat, paint(coat, 'cloth'), 0, 0.018, 0, 0.135, 0.079, 0.139, 36)
  ring(hat, coat, 0, -0.018, 0, 0.135, 0.0047)
  ball(hat, coat, 0, 0.083, 0, 0.174, 0.081, 0.166, 24)
  for (let i = 0; i < 15; i++) {
    const a = (TAU * i) / 15
    ball(hat, coat, 0.124 * Math.cos(a), 0.081, 0.122 * Math.sin(a), 0.061, 0.082, 0.062, 14, [
      0.33 * Math.sin(a),
      0,
      -0.33 * Math.cos(a),
    ])
  }
  batch(staticFace)
  // Batch by moving part instead of by side. Both eyes blink together,
  // and both irises can lead the head without adding a draw call.
  const eyes = group(head, 0, 0.002, 0.105)
  const whites = group(eyes),
    pupils = group(eyes)
  for (const s of [-1, 1]) {
    const eye = group(whites, 0.046 * s, 0, 0, [0, 0.311 * s, 0])
    const iris = group(pupils, 0.046 * s, 0, 0, [0, 0.311 * s, 0])
    ball(eye, 0x51291a, 0, 0.002, 0, 0.025, 0.021, 0.009, 19)
    ball(eye, 0xfff2e5, 0, 0, 0.0008, 0.024, 0.018, 0.011, 18)
    ball(iris, 0x5c311d, -0.003 * s, 0.001, 0.009, 0.013, 0.016, 0.006, 17)
    ball(iris, 0x281710, -0.003 * s, 0.001, 0.013, 0.009, 0.011, 0.004, 15)
    ball(iris, 0xfff9e2, -0.003 * s - 0.003, 0.007, 0.017, 0.0039, 0.0039, 0.002, 9)
    tube(
      eye,
      0x291211,
      [
        [s * 0.014, 0.016, 0],
        [s * 0.023, 0.01, 0.003],
        [s * 0.03, 0.012, 0],
      ],
      0.0021,
      6,
    )
  }
  batch(whites)
  batch(pupils)
  return { eyes, pupils }
}
function arm(p, s) {
  const g = group(p, 0.211 * s, 0.373, 0.006, [0, 0, 0.19 * s])
  const upper = group(g)
  cylinder(upper, coat, 0, -0.105, 0, 0.068, 0.231, 0.079, 18)
  ball(upper, coat, 0, -0.016, 0, 0.081, 0.082, 0.082, 18)
  cylinder(upper, coat, 0, -0.226, 0, 0.075, 0.051, 0.076, 16)
  ring(upper, 0x264f3d, 0, -0.241, 0, 0.075, 0.0034)
  ball(upper, skin, 0, -0.264, 0, 0.054, 0.071, 0.055)
  batch(upper)
  const elbow = group(g, 0, -0.266, 0, [-1.16, -s * 0.32, 0])
  cylinder(elbow, skin, 0, -0.103, 0, 0.032, 0.218, 0.053, 16)
  ball(elbow, skin, 0, -0.226, 0.008, 0.045, 0.064, 0.026)
  for (let i = -1; i < 3; i++) {
    const y = -0.297 + 0.008 * (i - 0.33) ** 2
    ball(elbow, skin, 0.018 * i - 0.009, y, 0, 0.0102, 0.044, 0.013, 10, [0, 0, 0.029 * i])
  }
  ball(elbow, skin, -0.043 * s, -0.231, 0, 0.019, 0.043, 0.019, 12, [0, 0, -0.44 * s])
  batch(elbow)
  return { upper: g, elbow }
}

function pulse(t, start, peak, release, end) {
  return MathUtils.smoothstep(t, start, peak) - MathUtils.smoothstep(t, release, end)
}

export function createChef(root) {
  const body = group(root, 4.166, 1.025, 0.448, -half)
  const clothes = group(body)
  lathe(
    clothes,
    paint(coat, 'cloth'),
    0,
    0,
    0,
    [
      [0, -0.192],
      [0.213, -0.184],
      [0.179, 0.042],
      [0.219, 0.159],
      [0.233, 0.317],
      [0.219, 0.397],
      [0.15, 0.455],
      [0.098, 0.469],
      [0, 0.482],
    ],
    28,
  ).scale.z = 0.664
  cylinder(clothes, skin, 0, 0.478, 0, 0.063, 0.138, 0.071)
  cylinder(clothes, coat, 0, 0.447, 0, 0.123, 0.066, 0.104, 24).scale.z = 0.81
  lathe(
    clothes,
    paint(0x19483c, 'cloth'),
    0,
    0.001,
    0,
    [
      [0.218, -0.22],
      [0.184, 0.041],
      [0.196, 0.087],
      [0.196, 0.093],
      [0.186, 0.093],
    ],
    32,
  ).scale.z = 0.698
  tube(
    clothes,
    0xc5b9a8,
    [
      [0.075, 0.107, 0.139],
      [0.092, 0.269, 0.144],
      [0.092, 0.391, 0.135],
      [0.072, 0.426, 0.102],
    ],
    0.0025,
    6,
  )
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      ball(clothes, metal(0xd79949), 0.069 * s, 0.067 + i * 0.073, 0.127 + 0.005 * i, 0.01, 0.01, 0.005, 12)
    }
    tube(
      clothes,
      red,
      [
        [s * 0.012, 0.453, -0.067],
        [s * 0.094, 0.448, -0.022],
        [s * 0.089, 0.431, 0.062],
        [0, 0.371, 0.142],
      ],
      0.024,
      11,
      17,
    )
    ball(clothes, red, s * 0.023, 0.342, 0.156, 0.019, 0.062, 0.012, 14, [0, 0, s * 0.54])
  }
  ball(clothes, red, 0, 0.375, 0.147, 0.033, 0.029, 0.022)
  sign(
    clothes,
    lettering('Lucia', null, '#16432b', 89, true),
    -0.131,
    0.329,
    0.128,
    0.092,
    0.032,
    [0, -0.395, 0],
  )
  batch(clothes)
  const head = group(body, 0, 0.636, 0.023)
  const { eyes, pupils } = face(head)
  const left = arm(body, 1),
    right = arm(body, -1)
  // The instructor is assembled after the room's static indexing pass.
  body.traverse((part) => {
    if (part.isMesh) indexSurface(part.geometry)
  })
  const random = randomStream(419)
  const eyeX = body.position.x - head.position.z
  const eyeY = body.position.y + head.position.y
  const plateYaw = Math.atan2(mounts.counter.z - body.position.z, eyeX - mounts.counter.x)
  const inspection = 1.24
  let cook, motion, blink, pitch, elapsed, replyAt
  let pending = false

  // Start with both hands clear of the marble, even on the first frame.
  right.elbow.rotation.set(-1.52, 0.32, 0.3)
  function offer(lift, turn) {
    const shoulder = 0.16 + 0.052 * lift,
      palm = -0.32 + 1.08 * turn
    if (left.upper.rotation.z === shoulder && left.elbow.rotation.y === palm) return
    left.upper.rotation.z = shoulder
    left.elbow.rotation.set(-1.5 - 0.15 * lift, palm, -0.24 - 0.06 * lift)
  }
  function rest() {
    pitch = 0.06
    head.rotation.set(pitch, 0, 0, 'YXZ')
    eyes.scale.y = 1
    pupils.position.set(0, 0, 0)
    offer(0, 0)
    blink = -2.5 - random()
    elapsed = 0
    replyAt = Infinity
  }
  rest()

  function update(t, dt, player, g) {
    // A restart replaces cook even when the same recipe is selected again.
    if (cook !== g.cook || motion !== g.motion) {
      const resuming = cook === g.cook && motion === false
      cook = g.cook
      motion = g.motion
      rest()
      if (resuming && g.loc('plate') === 'pass') elapsed = inspection
      if (resuming || !g.completed) pending = false
    }
    // The result screen keeps running. Pausing or inspecting a photo does not.
    if (motion === false || (g.paused && g.menu !== 'result') || !(dt > 0)) return

    // Inspect once on arrival. A quick bell waits for eye contact, while a
    // late bell gets a fresh glance. Only a successful serve earns a reply.
    if (g.loc('plate') === 'pass' && g.canServe && !g.completed?.failed) {
      if (pending && g.completed && replyAt === Infinity) {
        if (elapsed > 3) elapsed = 0
        replyAt = Math.max(inspection, elapsed + 0.15)
      }
      elapsed += dt
    } else {
      elapsed = 0
      replyAt = Infinity
    }
    pending = false
    const glance = pulse(elapsed, 0.04, 0.17, 0.72, 0.88)
    const reply = elapsed - replyAt
    const stars = g.completed?.stars ?? 0
    const nod = 0.045 * stars * pulse(reply, 0.04, 0.24, 0.29, 0.63)
    const tilt = (stars >= 2 ? -0.035 : 0.07) * pulse(reply, 0, 0.32, 0.61, 1.04)
    const gesture = Math.max(0, (stars - 1) * 0.5)
    offer(gesture * pulse(reply, 0.1, 0.48, 0.74, 1.24), gesture * pulse(reply, 0.17, 0.58, 0.81, 1.18))

    // The desktop camera supplies eye height. In XR the player is a floor
    // offset, so use a seated or standing sight line instead of looking down.
    const dx = eyeX - player.x,
      dz = player.z - body.position.z
    const height = player.y > 1 ? player.y : g.seated ? 1.477 : 1.55
    const yaw = MathUtils.lerp(clamp(Math.atan2(dz, dx), -0.62, 0.62), plateYaw, glance)
    const playerPitch = clamp(Math.atan2(eyeY - height, Math.hypot(dx, dz)), -0.16, 0.2)
    const down = MathUtils.lerp(playerPitch, 0.34, glance)
    const follow = 1 - Math.exp(-9 * dt)
    const turn = (clamp(yaw, -0.48, 0.48) - head.rotation.y) * follow
    pitch += (down - pitch) * follow
    head.rotation.set(pitch + nod, head.rotation.y + clamp(turn, -2 * dt, 2 * dt), tilt)
    pupils.position.x = clamp((yaw - head.rotation.y) * 0.016, -0.0036, 0.0036)
    pupils.position.y = clamp((pitch + nod - down - 0.22 * glance) * 0.013, -0.0028, 0.001)

    blink += dt
    if (blink > 0.2) blink -= 3 + 2.6 * random()
    eyes.scale.y = 1 - 0.93 * pulse(blink, 0, 0.067, 0.095, 0.2)
  }
  return {
    update,
    approve() {
      pending = true
    },
    body,
  }
}
