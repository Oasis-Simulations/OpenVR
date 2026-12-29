import * as T from 'three'
import {
  half,
  TAU,
  group,
  paint,
  ball,
  cylinder,
  batch,
  randomStream,
  canvasTexture,
  ring,
  mesh,
  vec,
} from './geometry.js'
import { mounts, clamp } from './layout.js'
import { cutPoint } from './targets.js'

function crackedEgg(root) {
  const assembly = group(root)
  const shell = new T.MeshStandardMaterial({ color: 0xe7b689, roughness: 0.69, side: T.DoubleSide })
  const halves = [-1, 1].map((side) => {
    const geo = new T.SphereGeometry(1, 24, 16, 0, Math.PI)
    const points = geo.attributes.position
    for (let j = 0; j < points.count; j++) {
      const x = points.getX(j),
        y = points.getY(j),
        z = points.getZ(j)
      // Match the edges across a jagged break in the egg.
      const edge = z < 0.001 ? side * 0.0031 * Math.sin(23 * Math.atan2(y, -side * x)) : 0
      points.setXYZ(j, x * 0.025, y * 0.025, z * (0.032 + side * 0.003) + edge)
    }
    geo.computeVertexNormals()
    return mesh(assembly, geo, shell, 0, 0, 0, [0, side * half, 0])
  })
  const yolk = ball(assembly, paint(0xff9610, 'liquid'), 0, 0, 0, 0.019, 0.017, 0.019, 18)
  const clear = new T.MeshPhysicalMaterial({
    color: 0xffefb7,
    transparent: true,
    opacity: 0.62,
    roughness: 0.13,
    depthWrite: false,
  })
  const white = ball(assembly, clear, 0, 0, 0, 0.011, 0.061, 0.012, 12)
  const crumb = group(assembly)
  const rng = randomStream(222)
  for (let i = 0; i < 9; i++) {
    const x = 0.018 + rng() * 0.048
    ball(
      crumb,
      0xeab485,
      (i % 2 ? 1 : -1) * x,
      rng() * 0.021,
      rng() * 0.05 - 0.025,
      0.00165,
      0.001,
      0.0019,
      5,
    )
  }
  batch(crumb)
  return (action, bowl, n) => {
    assembly.visible = !!action
    if (!action) return
    const k = action.progress
    const f = clamp((k - 0.12) * 2.9, 0, 1)
    assembly.position.copy(bowl.position)
    assembly.position.y += 0.236 - 0.051 * Math.sin(Math.PI * k)
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1
      halves[i].position.x = side * f * 0.057
      halves[i].rotation.z = side * f * 0.83
      halves[i].scale.setScalar(clamp((1 - k) * 5, 0, 1))
    }
    crumb.visible = k > 0.14 && k < 0.33
    crumb.scale.setScalar(0.42 + k * 2)
    const drop = clamp((k - 0.22) / 0.47, 0, 1)
    const dy = -0.124 * drop * drop
    const a = ((n - 1) * TAU) / 3
    yolk.visible = k > 0.19 && drop < 1
    yolk.position.set(Math.cos(a) * 0.039 * drop, dy, Math.sin(a) * 0.039 * drop)
    white.visible = k > 0.18 && k < 0.76
    white.position.copy(yolk.position).multiplyScalar(0.5)
    white.scale.set(1 - drop * 0.72, 0.041 + Math.abs(dy) * 8, 1 - drop * 0.72)
  }
}

function burner(root, id) {
  const m = mounts[id]
  const flames = group(root, m.x, 0.957, m.z)
  const rng = randomStream(712)
  const flameMaterial = new T.MeshBasicMaterial({
    color: 0x2665ff,
    transparent: true,
    opacity: 0.8,
    blending: T.AdditiveBlending,
    depthWrite: false,
  })
  const core = new T.MeshBasicMaterial({
    color: 0x6ee8ff,
    transparent: true,
    opacity: 0.76,
    depthWrite: false,
    blending: T.AdditiveBlending,
  })
  for (let i = 0; i < 36; i++) {
    const a = (i * TAU) / 36,
      jet = group(flames, 0, 0, 0, a)
    const h = 0.034 + rng() * 0.017
    cylinder(jet, flameMaterial, 0, 0.016, 0.121, 0.0087, h, 0.0003, 6, [0.8, 0, 0])
    cylinder(jet, core, 0, 0.012, 0.118, 0.0063, h * 0.7, 0.0006, 6, [0.8, 0, 0])
  }
  ring(flames, flameMaterial, 0, 0.005, 0, 0.112, 0.006)
  batch(flames)
  return (level, t) => {
    flames.visible = !!level
    if (level) {
      flames.scale.y = (level / 3 + 0.28) * (0.9 + Math.sin(t * 32) * 0.083 + Math.sin(t * 52) * 0.045)
      flames.rotation.y = 0.016 * Math.sin(t * 16)
      flameMaterial.opacity = 0.53 + 0.1 * level + 0.06 * Math.sin(t * 41)
    }
  }
}
function steam(root, id) {
  const { x, y, z } = mounts[id]
  const vapor = group(root, x, y + 0.056, z)
  const rng = randomStream(82)
  const tex = canvasTexture(112, 112, (c) => {
    const grad = c.createRadialGradient(56, 56, 0, 56, 56, 56)
    grad.addColorStop(0, 'rgba(255,255,255,.9)')
    grad.addColorStop(0.48, 'rgba(255,255,255,.36)')
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    c.fillStyle = grad
    c.fillRect(0, 0, 112, 112)
  })
  const puffs = Array.from({ length: 14 }, () => {
    const s = new T.Sprite(
      new T.SpriteMaterial({
        map: tex,
        depthWrite: false,
        transparent: true,
        opacity: 0,
        rotation: TAU * rng(),
      }),
    )
    vapor.add(s)
    return s
  })
  const bubbles = new T.InstancedMesh(
    new T.SphereGeometry(1, 8, 5),
    new T.MeshStandardMaterial({
      color: 0xffebbd,
      roughness: 0.11,
      opacity: 0.63,
      transparent: true,
      depthWrite: false,
    }),
    65,
  )
  bubbles.frustumCulled = false
  const dummy = new T.Object3D()
  root.add(bubbles)
  return (power, t, liquid, burn = false, center = mounts[id]) => {
    bubbles.visible = vapor.visible = power > 0.015
    if (!vapor.visible) return
    vapor.position.copy(center)
    vapor.position.y += liquid
    puffs.forEach((puff, i) => {
      const progress = (t * (0.52 + 0.16 * Math.sin(i)) + i * 0.38) % 1
      const scale = 0.059 + progress * 0.151
      puff.position.set(
        Math.sin(47 * i) * 0.091 + progress * 0.088 * Math.sin(t * 2 + i * 3),
        progress * 0.37,
        Math.cos(2.718 * i) * 0.076,
      )
      puff.scale.set(scale, scale * 1.74, 1)
      puff.material.rotation = 0.59 * Math.sin(t * 0.714 + i)
      puff.material.opacity = 0.204 * power * Math.sin(Math.PI * progress)
      puff.material.color.set(burn ? 0x8e8070 : 0xfffdf7)
    })
    bubbles.count = Math.ceil(power * 60)
    for (let i = 0; i < bubbles.count; i++) {
      const a = 2.4 * i,
        r = 0.027 + 0.087 * Math.abs(Math.sin(i * 5))
      dummy.position.set(center.x + Math.sin(a) * r, center.y + liquid, center.z + Math.cos(a) * r)
      const s = power * (0.003 + 0.006 * Math.sin(t * 12 + i * 7) ** 2)
      dummy.scale.set(s, s * 0.85, s)
      dummy.updateMatrix()
      bubbles.setMatrixAt(i, dummy.matrix)
    }
    bubbles.instanceMatrix.needsUpdate = true
  }
}
export function effects(root, g) {
  const egg = crackedEgg(root)
  const left = burner(root, 'pan'),
    right = burner(root, 'pot')
  const steamPan = steam(root, 'pan'),
    steamPot = steam(root, 'pot')
  const stream = cylinder(root, paint(0xe8a11b, 'liquid'), 0, 0, 0, 0.006, 0.1, 0.004, 10)
  const up = vec(0, 1, 0),
    spout = vec(),
    target = vec(),
    delta = vec()
  const flakes = group(root)
  for (let i = 0; i < 24; i++)
    ball(
      flakes,
      i % 4 ? 0xfffaee : 0xf1d9bc,
      0.06 * Math.cos(i * 7),
      i * 0.009,
      0.06 * Math.sin(i * 17),
      0.0019,
      0.0015,
      0.002,
      6,
    )
  batch(flakes)
  flakes.children.forEach((o) => {
    o.material = o.material.clone()
  })
  const dash = group(root)
  const marker = new T.MeshBasicMaterial({
    color: 0xfff4c9,
    transparent: true,
    opacity: 0.97,
    depthTest: false,
    depthWrite: false,
  })
  for (let k = -4; k <= 4; k++) {
    const m = cylinder(dash, marker, 0, 0, k * 0.014, 0.0014, 0.008, 0.0014, 6, [half, 0, 0])
    m.renderOrder = 6
  }
  function update(t, actions, volumes, items) {
    const c = g.cook
    left(c.heat.left, t)
    right(c.heat.right, t)
    const sizzling =
      (g.id === 'steak' && g.loc('steak') === 'pan') || (g.id === 'eggs' && g.loc('butter') === 'pan')
    const boiling = g.id === 'soup' && g.loc('onion') === 'pot'
    const panPower = sizzling ? clamp((c.degrees.pan - 58) / 118, 0, 0.99) : 0
    const potPower = boiling ? clamp((c.degrees.pot - 66) / 36, 0, c.stock ? 0.99 : 0.54) : 0
    steamPan(panPower, t, g.loc('eggs') === 'pan' ? 0.036 : 0.026, c.burn > 32, items.pan.position)
    steamPot(
      potPower,
      t,
      c.stock
        ? 0.128 - 0.017 * (c.plate.soup + (g.load.ladle ? 1 : 0))
        : g.loc('tomato') === 'pot'
          ? 0.058
          : 0.037,
      c.burn > 32,
      items.pot.position,
    )
    egg(
      actions.find((a) => a?.type === 'crack'),
      items.mix,
      c.cracked,
    )
    const guide = g.guide(),
      v = volumes.get(guide.target)
    dash.visible = g.assist && guide.gesture === 'cut' && guide.with === 'knife' && !!v
    if (dash.visible) {
      const id = guide.target
      dash.position.copy(cutPoint(g, id))
      dash.scale.z = id === 'garlic' || id === 'chives' ? 0.53 : 1
      marker.opacity = 0.63 + 0.35 * Math.sin(t * 5)
    }
    stream.visible = flakes.visible = false
    for (const action of actions) {
      if (!action || !['pour', 'baste'].includes(action.type) || !action.to) continue
      const k = action.progress
      if (k < 0.21 || k > 0.83) continue
      const vessel = items[action.target]
      const v = target.copy(action.to)
      if (vessel) {
        v.copy(vessel.position)
        v.y +=
          {
            plate: g.id === 'soup' ? 0.052 : 0.038,
            pot: 0.097,
            mix: 0.058,
            pan: action.type === 'baste' ? 0.059 : 0.021,
            sheet: 0.047,
          }[action.target] || 0.014
      }
      if (['pepper', 'salt', 'stoveSalt'].includes(action.id)) {
        flakes.visible = true
        flakes.position.set(v.x, v.y + 0.154 - 0.19 * k, v.z)
        flakes.scale.y = 0.47
        flakes.children.forEach((o) => o.material.color.set(action.id === 'pepper' ? 0x3b281c : 0xfffaf1))
        flakes.rotation.y = k * 4
      } else {
        stream.visible = true
        const id = action.id,
          tool = items[id]
        if (!g.held(id) || !tool) {
          stream.visible = false
          continue
        }
        spout
          .set(
            id === 'mix' ? -0.108 : 0,
            { stock: 0.21, ladle: 0.181, spoon: 0.154, mix: 0.117 }[id] ?? 0.29,
            0,
          )
          .applyQuaternion(tool.quaternion)
          .add(tool.position)
        if (spout.distanceTo(v) > 0.43 || spout.y < v.y + 0.007) {
          stream.visible = false
          continue
        }
        delta.subVectors(spout, v)
        stream.position.lerpVectors(v, spout, 0.5)
        stream.material.color.set(id === 'ladle' ? 0xd23c11 : id === 'mix' ? 0xffbd20 : 0xf0b51d)
        const size =
          (id === 'mix' || id === 'ladle' ? 2.6 : id === 'stock' ? 1.45 : 0.76) *
          Math.sin(((k - 0.21) / 0.62) * Math.PI) ** 0.45
        stream.scale.set(size, delta.length() * 10, size)
        stream.quaternion.setFromUnitVectors(up, delta.normalize())
      }
    }
    return { panPower, potPower }
  }
  return { update }
}
