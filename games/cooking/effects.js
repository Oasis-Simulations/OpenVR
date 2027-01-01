import * as T from 'three'
import { half, TAU, group, paint, ball, cylinder, batch, randomStream, mesh, vec } from './geometry.js'
import { clamp } from './layout.js'
import { heatEffects } from './heat-effects.js'
import { brothSurface } from './cooking.js'
import { cutPoint } from './targets.js'
import { RIM_RADIUS, RIM_HEIGHT, rimPoint } from './eggs.js'
import { rimPin } from './rim.js'

// A rounded footprint in metres. One reusable plane per hand, including
// the translucent fill and the darker edge for light marble.
export function landingGuide(root) {
  const size = new T.Vector2()
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: { size: { value: size }, radius: { value: 0 } },
    vertexShader: `
      varying vec2 p;
      uniform vec2 size;
      void main() {
        p = position.xy * (size + 0.032);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
      }`,
    fragmentShader: `
      varying vec2 p;
      uniform vec2 size;
      uniform float radius;
      void main() {
        vec2 q = abs(p) - 0.5 * size + radius;
        float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
        float aa = max(fwidth(d), 0.0005);
        float edge = 1.0 - smoothstep(0.005, 0.005 + aa, abs(d));
        float line = 1.0 - smoothstep(0.0025, 0.0025 + aa, abs(d));
        vec3 green = mix(vec3(0.02, 0.78, 0.29), vec3(0.005, 0.14, 0.061), edge);
        float alpha = max(0.25 * (1.0 - smoothstep(0.0, aa, d)), edge);
        gl_FragColor = vec4(mix(green, vec3(0.2, 1.0, 0.36), line), alpha);
        #include <colorspace_fragment>
      }`,
  })
  const pad = new T.Mesh(new T.PlaneGeometry(1, 1), mat)
  root.add(pad)
  pad.renderOrder = 5
  return (plan, items) => {
    pad.visible = !!plan
    if (!plan) return
    const { shape, center, vessel, yaw, lift } = plan
    size.set(shape.w, shape.d)
    mat.uniforms.radius.value = Math.min(shape.round ? 0.3 : 0.022, shape.w / 2, shape.d / 2)
    if (vessel) {
      pad.position
        .set(plan.offset?.x || 0, lift, plan.offset?.z || 0)
        .applyQuaternion(items[vessel].quaternion)
        .add(items[vessel].position)
      pad.quaternion.copy(items[vessel].quaternion)
    } else {
      pad.position.copy(center)
      pad.position.y += 0.004
      pad.rotation.set(0, yaw, 0)
    }
    pad.rotateX(-half)
  }
}

function eggGuide(root) {
  const guide = group(root)
  const outline = group(guide)
  const bright = (color, opacity = 1) =>
    new T.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      toneMapped: false,
      side: T.DoubleSide,
    })
  const glow = bright(0xffb000)
  for (const [size, mat, order] of [
    [0.014, glow, 4],
    [0.006, bright(0xcd6405), 5],
    [0.0045, bright(0xffcb24), 6],
    [0.002, bright(0xfff6b0), 7],
  ]) {
    const layer = mesh(outline, new T.TorusGeometry(RIM_RADIUS, size, 8, 72), mat, 0, RIM_HEIGHT + 0.002, 0, [
      half,
      0,
      0,
    ])
    layer.renderOrder = order
  }
  const arrow = group(guide)
  const shape = new T.Shape()
  shape.moveTo(0, 0)
  for (const [x, y] of [
    [-24, 25],
    [-9, 25],
    [-9, 51],
    [9, 51],
    [9, 25],
    [24, 25],
  ])
    shape.lineTo(x, y)
  shape.closePath()
  const tip = new T.ShapeGeometry(shape)
  for (const [scale, color, order] of [
    [1.24, 0x663a0e, 8],
    [1.13, 0xfff9d8, 9],
    [1, 0xffb30f, 10],
  ]) {
    const m = mesh(arrow, tip, bright(color), 0, (1 - scale) * 0.025, 0)
    m.scale.setScalar(scale * 0.001)
    m.renderOrder = order
  }
  return (visible, bowl, camera, t) => {
    guide.visible = visible
    if (!visible) return
    outline.position.copy(bowl.position)
    outline.quaternion.copy(bowl.quaternion)
    const pulse = 0.5 + 0.5 * Math.cos(t * 5)
    glow.opacity = 0.14 + 0.2 * pulse
    rimPin(bowl, camera, arrow.position)
    arrow.position.y += 0.015 + pulse * 0.038
    arrow.quaternion.setFromRotationMatrix(camera.matrixWorld)
  }
}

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
    const contact = action.crackPoint ?? rimPoint(-Math.PI / 4)
    const lift = 1 - (1 - Math.min(1, k / 0.32)) ** 2
    assembly.position.set(contact.x * (1 - lift), RIM_HEIGHT + 0.025 + 0.072 * lift, contact.z * (1 - lift))
    assembly.position.applyQuaternion(bowl.quaternion).add(bowl.position)
    assembly.quaternion.copy(bowl.quaternion)
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1
      halves[i].position.x = side * f * 0.057
      halves[i].rotation.z = side * f * 0.83
      halves[i].scale.setScalar(clamp((1 - k) * 5, 0, 1))
    }
    crumb.visible = k > 0.14 && k < 0.33
    crumb.scale.setScalar(0.42 + k * 2)
    const drop = clamp((k - 0.22) / 0.47, 0, 1)
    const dy = -0.169 * drop * drop
    const a = ((n - 1) * TAU) / 3
    yolk.visible = k > 0.19 && drop < 1
    yolk.position.set(Math.cos(a) * 0.039 * drop, dy, Math.sin(a) * 0.039 * drop)
    white.visible = k > 0.18 && k < 0.76
    white.position.copy(yolk.position).multiplyScalar(0.5)
    white.scale.set(1 - drop * 0.72, 0.041 + Math.abs(dy) * 8, 1 - drop * 0.72)
  }
}

export function effects(root, g, content = null) {
  const egg = crackedEgg(root)
  const highlightEgg = eggGuide(root)
  const heat = heatEffects(root, g, content)
  const stream = cylinder(root, paint(0xe8a11b, 'liquid'), 0, 0, 0, 0.006, 0.1, 0.004, 10)
  stream.material = stream.material.clone()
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
  function update(t, actions, volumes, items, gestures, grip, camera) {
    const c = g.cook
    const power = heat(t, items, camera)
    egg(
      actions.find((a) => a?.type === 'crack'),
      items.mix,
      c.cracked,
    )
    const guide = g.guide(),
      v = volumes.get(guide.target)
    highlightEgg(
      g.assist && !g.paused && g.held('eggs') && g.id === 'eggs',
      items.mix,
      camera,
      g.motion ? t : 0,
    )
    dash.visible = g.assist && guide.gesture === 'cut' && guide.with === 'knife' && !!v
    if (dash.visible) {
      const id = guide.target
      dash.position.copy(cutPoint(g, id))
      dash.rotation.y = g.items[id].yaw
      dash.scale.z = id === 'garlic' || id === 'chives' ? 0.53 : 1
      marker.opacity = 0.63 + 0.35 * Math.sin(t * 5)
    }
    stream.visible = flakes.visible = false
    for (let hand = 0; hand < 2; hand++) {
      const action = actions[hand]
      const held = grip[hand] || gestures[hand]
      const live = held?.flow > 0 && held.flow < 1
      const basting = action?.type === 'baste'
      if (!live && (!action?.to || (!basting && (action.type !== 'pour' || action.physical)))) continue
      const k = live ? 0.21 + 0.62 * held.flow : action.progress
      if (k < 0.21 || k > 0.83) continue
      const id = live ? g.hands[hand] : action.id
      const dest = live ? held.flowTarget : action.target
      const vessel = items[dest]
      const v = target.copy(live ? volumes.get(dest)?.center || held.outlet : action.to)
      if (vessel) {
        v.copy(vessel.position)
        v.y +=
          {
            plate: g.id === 'soup' ? 0.052 : 0.038,
            pot: c.stock ? brothSurface(c, c.plate.soup) : 0.048,
            mix: 0.058,
            pan: basting && !live ? 0.059 : 0.021,
            sheet: 0.047,
          }[dest] || 0.014
      }
      if (live) {
        // A real stream falls from the moving spout under gravity.
        // Pouring along the rim should not send liquid to the center.
        v.x = held.outlet.x
        v.z = held.outlet.z
      }
      if (['pepper', 'salt', 'stoveSalt'].includes(id)) {
        flakes.visible = true
        flakes.position.set(v.x, v.y + 0.154 - 0.19 * k, v.z)
        flakes.scale.y = 0.47
        flakes.children.forEach((o) => o.material.color.set(id === 'pepper' ? 0x3b281c : 0xfffaf1))
        flakes.rotation.y = k * 4
      } else {
        stream.visible = true
        const tool = items[id]
        if (!g.held(id) || !tool) {
          stream.visible = false
          continue
        }
        if (live) spout.copy(held.outlet)
        else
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
    return power
  }
  return { update }
}
