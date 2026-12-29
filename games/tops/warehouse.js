import * as THREE from 'three'
import { Parts } from './props.js'

const PI = Math.PI,
  TAU = PI * 2
const charcoal = 0x0c1829,
  steel = 0x8196b0,
  slate = 0x354660,
  yellow = 0xffaa22,
  ice = 0xaddeff
const across = [0, 0, PI / 2],
  outward = [PI / 2, 0, 0]

function dimmed(parts, diffuse = 0.57) {
  const group = parts.group()
  for (const mesh of group.children) {
    const mat = (mesh.material = mesh.material.clone())
    if (mat.toneMapped) {
      mat.envMapIntensity = 0.34
      mat.color.setRGB(diffuse * 0.73, diffuse * 0.78, diffuse)
    }
  }
  return group
}

function luminous(map, color, width, height, x, y, z, opacity) {
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map,
      color,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity,
      toneMapped: false,
    }),
  )
  glow.scale.set(width, height, 1)
  glow.position.set(x, y, z)
  return glow
}

function workshopShell(room, spot) {
  const p = new Parts()
  p.box(0x121e36, 'rubber', 0, -10.53, 0, 55, 1, 54)
  p.box(0x121d2b, 'body', 0, 13.5, 0, 54, 0.43, 54)
  for (const dir of [-1, 1]) {
    p.box(0x1c3045, 'rubber', 0, 1.6, dir * 24, 53, 25, 0.57)
    p.box(0x1f3048, 'body', dir * 25, 1.6, 0, 0.57, 25, 51)
    for (let x = -22; x <= 22; x += 0.52) {
      p.box(0x233455, 'body', x, 1.6, dir * 23.59, 0.063, 24, 0.1)
    }
    for (let k = -4; k <= 4; k++) {
      p.box(slate, 'metal', k * 5.6, 1.6, dir * 23.43, 0.28, 24, 0.56)
      p.box(steel, 'metal', k * 5.6, 1.6, dir * 23.14, 0.6, 24, 0.08)
      p.box(0x122645, 'body', dir * 24.4, 1.6, k * 5.6, 0.84, 24, 0.49)
      p.box(steel, 'metal', k * 5.6, 12.73, 0, 0.18, 0.44, 50)
    }
    for (let j = 0; j < 4; j++) {
      const y = 7.41 + j * 0.49
      p.disc(j === 1 ? 0x934c2e : steel, 'metal', 0, y, dir * 22.52, 0.18, 48, 16, across)
      for (let k = -3; k <= 3; k++) p.disc(slate, 'metal', k * 5.6, y, dir * 22.52, 0.223, 0.21, 12, across)
    }
    // Catwalk with guardrails, steel floor joists and stairs.
    p.box(slate, 'body', 0, -0.49, dir * 21.25, 48, 0.68, 4.92)
    for (const h of [-0.19, -0.74]) p.box(steel, 'metal', 0, h, dir * 18.8, 48, 0.14, 0.26)
    for (const h of [0.09, 1.19, 2.16]) p.box(yellow, 'body', 0, h, dir * 18.88, 48, 0.083, 0.081)
    for (let x = -24; x <= 24; x += 3) {
      p.box(yellow, 'body', x, 1.025, dir * 18.91, 0.079, 2.22, 0.076)
      p.box(slate, 'metal', x, -2.05, dir * 20.69, 0.26, 0.37, 5.04, 0, [dir * 0.68, 0, 0])
    }
    for (let j = 0; j < 17; j++) {
      p.box(slate, 'metal', 14, -0.27 - 0.59 * j, dir * (18.7 - 0.58 * j), 3.9, 0.18, 0.62)
      p.box(yellow, 'body', 14, -0.21 - 0.59 * j, dir * (18.4 - 0.58 * j), 3.92, 0.13, 0.07)
    }
    p.box(yellow, 'body', 12, -3.07, dir * 14, 0.1, 0.12, 14, 0, [-dir * 0.8, 0, 0])
    for (let i = -3; i <= 3; i++) {
      p.box(charcoal, 'body', 0, 10.46, 6 * i, 49, 0.25, 0.34)
      for (const h of [10.32, 12.91]) p.box(slate, 'metal', 0, h, 6 * i, 50, 0.21, 0.36)
      for (let j = -6; j < 6; j++)
        p.box(slate, 'metal', 3.75 * j + 1.91, 11.56, 6 * i, 0.19, 4.44, 0.21, 0, [
          0,
          0,
          j % 2 ? 1.01 : -1.01,
        ])
      p.box(steel, 'metal', 24 * dir, -8, i * 6, 0.16, 4, 0.5)
    }
  }

  // Deep framed windows with separately lit panes.
  for (let j = -4; j < 4; j++) {
    const x = 5.6 * j + 2.8
    const c = new THREE.Color()
    p.box(steel, 'metal', x, 4.39, -23.36, 5.04, 5.23, 0.35)
    p.box(charcoal, 'body', x, 4.39, -23.13, 4.85, 4.98, 0.19)
    for (let i = 0; i < 4; i++)
      for (let k = 0; k < 4; k++) {
        const light = 0.66 - 0.083 * k + 0.077 * Math.sin(14 * i + j * 20 + k)
        c.setRGB(0.016 * light, 0.169 * light, 0.59 * light)
        p.box(c, 'light', x + (i - 1.5) * 1.17, 4.39 + (k - 1.5) * 1.19, -23, 1.08, 1.1, 0.12)
      }
    room.add(luminous(spot, 0x167de7, 11.2, 10.4, x, 4.41, -22.74, 0.62))
    p.box(slate, 'metal', x, 1.99, -22.96, 5.17, 0.17, 0.4)
    p.box(0x2b415c, 'body', x, -5.61, -23.11, 4.8, 8.21, 0.4)
    for (let k = 0; k < 11; k++) p.box(0x0e1d30, 'rubber', x, -9.34 + k * 0.68, -22.86, 4.8, 0.038, 0.2)
  }
  const fixtures = []
  for (const z of [-16.7, -6.41, 6.4, 14.23]) {
    for (let j = -2; j <= 2; j++) {
      const x = j * 7.49
      const h = z === -16.7 ? 7.18 : 9.85
      for (const side of [-1, 1]) p.disc(steel, 'metal', x + side * 1.43, (12 + h) / 2, z, 0.027, 12 - h, 8)
      p.box(charcoal, 'body', x, h, z, 4.19, 0.33, 0.86)
      p.box(steel, 'metal', x, h - 0.19, z, 4.28, 0.121, 0.98)
      for (const dz of [-0.23, 0.23]) p.box(ice, 'light', x, h - 0.33, z + dz, 3.99, 0.162, 0.32)
      const flare = luminous(spot, 0x92daff, 9.55, 3.6, x, h - 0.38, z + 0.67, 0.92)
      const haze = luminous(spot, 0x438aff, 11.54, 9.67, x, h - 1, z + 0.3, 0.34)
      room.add(flare, haze)
      fixtures.push({ flare, haze })
    }
  }

  for (let x = -19; x <= 19; x += 3.78) {
    p.box(0x465674, 'metal', x, -10, 0, 0.069, 0.02, 46)
    p.box(0x465674, 'metal', 0, -10, x, 48, 0.02, 0.069)
  }
  for (const side of [-1, 1]) {
    for (const x of [8.6, 17]) p.box(yellow, 'body', side * x, -9.97, 0, 0.16, 0.02, 45)
    p.box(0x303d54, 'metal', side * 22.27, -1, 0, 3.36, 1.1, 43)
    p.box(slate, 'metal', side * 20.48, -0.98, 0, 0.31, 1.31, 43)
    p.box(yellow, 'body', side * 20.48, 0.38, 0, 0.11, 0.1, 43)
    p.box(yellow, 'body', side * 20.48, 1.45, 0, 0.11, 0.1, 43)
    for (let j = -8; j <= 8; j++) p.box(yellow, 'body', side * 20.48, 0.63, 2.62 * j, 0.094, 1.98, 0.118)
  }
  room.add(dimmed(p, 0.49))
  return (t) => {
    for (const [i, light] of fixtures.entries()) {
      light.flare.material.opacity = 0.94 + 0.07 * Math.sin(1.51 * t + i * 6.7)
      light.haze.material.opacity = 0.35 + 0.04 * Math.sin(1.34 * t + i)
    }
  }
}

function equipment(room, spot) {
  const p = new Parts()
  let seed = 358173
  const rand = () => (seed = Math.imul(16807, seed) >>> 0) / 4294967296
  for (const [x, z, h] of [
    [-14, -14.1, 14.1],
    [13.05, -14.8, 14.8],
    [17.3, -8, 13],
    [4.8, -13, 10.63],
    [-16.91, 5.61, 13],
    [15.23, 9.14, 13],
    [-7.64, 17.4, 11.64],
  ]) {
    const depth = 2.4
    for (const a of [-1, 1])
      for (const b of [-1, 1]) {
        p.box(slate, 'metal', x + a * 2.84, h / 2 - 10, z + (b * depth) / 2, 0.18, h, 0.2)
        p.box(yellow, 'body', x + a * 2.84, -9.59, z + (b * depth) / 2, 0.28, 0.83, 0.26)
      }
    const count = Math.floor(h / 2)
    for (let j = 0; j < count; j++) {
      const y = -9.38 + 2.13 * j
      p.box(steel, 'metal', x, y, z, 5.71, 0.16, depth)
      p.box(j % 2 ? slate : 0xb7742f, 'body', x, y, z + 1.2, 5.71, 0.15, 0.16)
      for (let k = 0; k < 3; k++) {
        const size = rand() * 0.79 + 0.84
        if (rand() < 0.12) continue
        const xx = x + (k - 1) * 1.79,
          yy = y + 0.08 + size / 2
        const tint = [0x996343, 0x213d8a, 0x4678c7, 0x972b30, 0xb98755, 0x283451][Math.floor(rand() * 6)]
        p.box(tint, 'rubber', xx, yy, z, 1.54, size, 1.82)
        p.box(0x162336, 'body', xx, yy + size * 0.34, z, 1.61, 0.103, 1.88)
        p.box(0xc3bb95, 'body', xx + 0.32, yy, z + 0.92, 0.42, 0.28, 0.03)
        p.box(0x141b38, 'body', xx + 0.32, yy, z + 0.94, 0.26, 0.04, 0.02)
      }
    }
  }
  // Rolling tool chests.
  for (const [x, z] of [
    [-6.4, -14.62],
    [0, -13.5],
    [10, -8.5],
    [-10, 3.7],
    [-4.81, 17.6],
    [11.59, 13.74],
  ]) {
    p.box(0xa11726, 'body', x, -7.47, z, 4.41, 4.25, 2.56, 0.097)
    p.box(charcoal, 'rubber', x, -5.35, z, 4.63, 0.24, 2.69)
    for (let j = 0; j < 6; j++) {
      p.box(0xe13038, 'body', x, -5.83 - j * 0.61, z + 1.31, 3.98, 0.56, 0.11)
      p.box(steel, 'metal', x, -5.68 - j * 0.61, z + 1.39, 3.87, 0.094, 0.15)
    }
    for (const sign of [-1, 1]) {
      p.disc(charcoal, 'rubber', x + sign * 1.62, -9.74, z + 0.82, 0.29, 0.42, 12, outward)
    }
  }
  for (let j = -2; j <= 2; j++) {
    const x = 5.59 * j
    p.box(slate, 'metal', x, -3.14, -17.71, 0.39, 0.87, 0.32)
    p.box(0xffb356, 'light', x, -3.14, -17.48, 0.23, 0.64, 0.31)
    room.add(luminous(spot, 0xff9e47, 4.3, 4.31, x, -3.14, -17.27, 0.72))
  }
  // Work island and anti-static inspection pad.
  p.box(0x172739, 'body', 0, -5.87, 0.38, 14.14, 8.26, 8.24, 0.15)
  p.box(steel, 'metal', 0, -1.41, 0.49, 15.41, 0.67, 8.72, 0.12)
  p.box(0x152f49, 'rubber', 0, -1.052, 0.39, 15.28, 0.09, 8.61)
  for (let x = -12; x <= 12; x++) p.box(0x37688b, 'body', x * 0.6, -1, 0.28, 0.017, 0.008, 8.02)
  for (let z = -6; z <= 6; z++) p.box(0x37688b, 'body', 0, -1, 0.28 + 0.61 * z, 14.94, 0.008, 0.017)
  for (const side of [-1, 1]) {
    p.box(steel, 'metal', side * 5.91, -0.87, 0.4, 2.98, 0.29, 8.46)
    p.box(0x263245, 'body', side * 5.94, -0.73, 0.32, 2.79, 0.13, 8.02)
    for (let j = 0; j < 17; j++)
      p.box(yellow, 'body', side * 4.94, -0.64, -3.42 + j * 0.44, 0.49, 0.016, 0.18, 0, [0, -0.37, 0])
    for (let j = -2; j <= 2; j++) {
      p.disc(j % 2 ? 0x425e8b : 0x9799a0, 'metal', side * 6.24, -0.52, j * 1.26, 0.51, 0.26, 12)
      p.disc(charcoal, 'rubber', side * 6.24, -0.38, j * 1.26, 0.33, 0.07, 8)
      p.disc(steel, 'metal', side * 6.24, -0.31, j * 1.26, 0.21, 0.12, 6)
    }
  }
  room.add(dimmed(p, 0.64))
}

// The press head translates on two linear bearings. Its carriage follows
// the next tray as it indexes in, stamps the shell, and rolls back up.
function machine(room, map) {
  const machine = new THREE.Group(),
    p = new Parts()
  machine.position.set(-7.27, -0.37, -6.35)
  machine.scale.setScalar(0.87)
  room.add(machine)
  p.box(0x25334c, 'body', 4, -4, 0, 16.85, 7.36, 2.65)
  p.box(slate, 'metal', 4, -0.35, 0, 16.94, 0.57, 2.89)
  p.box(charcoal, 'rubber', 4, -0.021, 0, 16.62, 0.21, 2.56)
  for (let i = -5; i < 20; i++) {
    p.disc(steel, 'metal', i * 0.65, -0.021, 0, 0.176, 2.36, 10, outward)
    p.box(i % 2 ? yellow : charcoal, 'body', i * 0.65, -0.32, 1.45, 0.46, 0.46, 0.058, 0, [0, 0, -0.18])
  }
  p.box(0xb35618, 'body', -0.93, 2.61, -0.91, 0.78, 6.78, 0.75, 0.08)
  p.box(0xef7813, 'body', 0.14, 5.67, -0.51, 2.85, 0.71, 1.84, 0.071)
  p.box(charcoal, 'rubber', 0.35, 5.73, 0.458, 1.82, 0.41, 0.13, 0.04)
  for (let i = 0; i < 5; i++)
    p.box(i === 0 ? 0xff441e : 0xfcb42d, 'light', -0.31 + i * 0.3, 5.75, 0.57, 0.16, 0.147, 0.061)
  for (const dx of [-1, 1]) {
    p.disc(steel, 'metal', 0.28 + dx * 0.57, 4.4, -0.21, 0.114, 2.49, 16)
    p.box(slate, 'metal', 0.28 + dx * 0.57, 5.27, -0.21, 0.47, 0.28, 0.55)
  }
  p.disc(charcoal, 'rubber', 0.28, 4.02, 0, 0.337, 3.1, 24)
  p.disc(steel, 'metal', 0.28, 3.52, 0, 0.192, 3.4, 18)
  machine.add(dimmed(p))
  const head = new Parts()
  head.box(0xefa22f, 'body', 0.28, 1.28, -0.03, 1.64, 0.88, 1.37, 0.082)
  head.box(charcoal, 'rubber', 0.28, 1.31, 0.67, 1.43, 0.54, 0.053)
  for (let i = 0; i < 6; i++)
    head.box(yellow, 'body', -0.18 + i * 0.185, 1.31, 0.715, 0.074, 0.38, 0.036, 0, [0, 0, -0.27])
  head.disc(steel, 'metal', 0.28, 0.735, 0, 0.41, 0.38)
  head.disc(0x4dccff, 'light', 0.28, 0.653, 0, 0.425, 0.061)
  head.disc(charcoal, 'metal', 0.28, 0.52, 0, 0.237, 0.18)
  const ram = dimmed(head, 0.73)
  machine.add(ram)
  const belt = new Parts()
  for (let j = 0; j < 9; j++) {
    const x = j * 1.88
    belt.box(0x2c4777, 'body', x, 0.22, 0, 1.79, 0.19, 2.19)
    belt.disc(steel, 'metal', x, 0.33, 0, 0.69, 0.15, 20)
    belt.disc(slate, 'metal', x, 0.39, 0, 0.47, 0.146, 12)
    const rim = new THREE.TorusGeometry(0.483, 0.047, 6, 24).rotateX(PI / 2)
    belt.add(rim, j % 2 ? yellow : 0x249ef9, 'body', x, 0.45, 0)
  }
  const trays = dimmed(belt, 0.62)
  const spark = luminous(map, 0xc0edff, 2.86, 2.86, 0.28, 0.57, 0.61, 0)
  const streak = luminous(map, 0x3e9efb, 6.1, 0.5, 0.28, 0.56, 0.61, 0)
  machine.add(trays, spark, streak)
  const motes = new THREE.BufferGeometry()
  const attr = new THREE.Float32BufferAttribute(new Float32Array(108), 3)
  motes.setAttribute('position', attr)
  const sparks = new THREE.Points(
    motes,
    new THREE.PointsMaterial({
      map,
      color: 0xffd04c,
      transparent: true,
      depthWrite: false,
      size: 6.5,
      sizeAttenuation: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  )
  sparks.frustumCulled = false
  machine.add(sparks)
  const smooth = THREE.MathUtils.smoothstep
  let cycle = 0
  return (dt, equip) => {
    const before = cycle
    cycle = (cycle + dt * (equip ? 1.4 : 0.33)) % 1
    const contact = smooth(cycle, 0.35, 0.62) * (1 - smooth(cycle, 0.72, 1))
    trays.position.x = -5.36 + 1.88 * smooth(cycle, 0, 0.42)
    ram.position.y = (1 - contact) * 1.7
    const life = cycle - 0.581
    sparks.visible = life >= 0 && life < 0.245
    const flash = sparks.visible ? Math.exp(-life * 13) * (0.53 + 0.27 * Math.sin(life * 132)) : 0
    spark.material.opacity = flash * 1.57
    streak.material.opacity = flash
    if (sparks.visible) {
      for (let i = 0; i < attr.count; i++) {
        const time = life * (1.96 + Math.sin(i * 1.716))
        const side = Math.cos(i * 9.87),
          speed = Math.sin(i * 36.27)
        attr.setXYZ(
          i,
          0.28 + time * side * 6,
          0.48 + time * (2 + 2 * speed) - time * time * 11,
          0.48 + time * speed * 3,
        )
      }
      attr.needsUpdate = true
      sparks.material.opacity = 1 - life * 4
    }
    return before < 0.581 && life >= 0
  }
}

function ventilation(room) {
  const p = new Parts()
  p.box(slate, 'body', 0, 4.05, -21.61, 5.11, 5.39, 1.1)
  p.disc(steel, 'metal', 0, 4.11, -20.84, 2.45, 0.71, 36, outward)
  p.disc(charcoal, 'rubber', 0, 4.11, -20.35, 2.33, 0.35, 36, outward)
  for (let i = -2; i <= 2; i++) {
    const size = 2 * Math.sqrt(2.41 ** 2 - i ** 2)
    p.box(steel, 'metal', 0, 4.11 + i, -19.86, size, 0.06, 0.05)
    p.box(steel, 'metal', i, 4.11, -19.86, 0.06, size, 0.05)
  }
  room.add(dimmed(p))
  const blades = new Parts()
  for (let i = 0; i < 6; i++) {
    const a = (TAU * i) / 6
    blades.box(0x929fb9, 'metal', 1.23 * Math.cos(a), 1.23 * Math.sin(a), 0, 1.86, 0.57, 0.13, 0.058, [
      0.28,
      0,
      a + 0.21,
      'ZXY',
    ])
  }
  blades.disc(0x6e7f8c, 'metal', 0, 0, 0.11, 0.39, 0.31, 16, outward)
  const fan = dimmed(blades)
  fan.position.set(0, 4.11, -20.08)
  room.add(fan)
  return (t) => (fan.rotation.z = t * 2.1)
}

function dust(room, spot) {
  const geo = new THREE.BufferGeometry()
  const positions = new Float32Array(2200 * 3)
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = Math.random() * 39 - 19.5
    positions[i + 1] = Math.random() * 17 - 7
    positions[i + 2] = Math.random() * 36 - 21
  }
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  const particles = new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      map: spot,
      color: 0x88c4fc,
      size: 4.3,
      sizeAttenuation: false,
      opacity: 0.39,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  )
  room.add(particles)
  return (t) => {
    particles.position.y = Math.sin(t * 0.74) * 0.65
    particles.rotation.y = 0.194 * Math.sin(t * 0.29)
  }
}

export function makeWarehouse(spot) {
  const group = new THREE.Group()
  const lights = workshopShell(group, spot)
  equipment(group, spot)
  const stamp = machine(group, spot),
    fan = ventilation(group),
    dustInLight = dust(group, spot)
  let boost = 0
  return {
    group,
    interact() {
      boost = 0.67
    },
    update(time, dt) {
      boost = Math.max(0, boost - dt)
      lights(time)
      fan(time)
      dustInLight(time)
      return stamp(dt, boost > 0)
    },
  }
}
