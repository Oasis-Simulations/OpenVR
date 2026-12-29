import * as THREE from 'three'
import { v } from './props.js'
import { Battle, floorHeight, STEP } from './battle.js'
import { clamp } from './parts.js'

const blue = 0x169aff,
  red = 0xff3934,
  gold = 0xffbe30,
  violet = 0xd37aff
const team = [blue, red]
const up = v(0, 1, 0),
  normal = v()
const TAU = 2 * Math.PI
const random = Math.random
const additive = {
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  toneMapped: false,
}

function align(mesh, x, z, lift = 0) {
  const r = Math.hypot(x, z),
    s = 0.036 + 0.00192 * r * r
  normal.set(-x * s, 1, -z * s).normalize()
  mesh.position.set(x, floorHeight(r) + lift, z)
  mesh.quaternion.setFromUnitVectors(up, normal)
}

function glow(map, color) {
  return new THREE.Sprite(new THREE.SpriteMaterial({ ...additive, map, color }))
}

function ring(radius, width, color, angle = TAU) {
  return new THREE.Mesh(
    new THREE.RingGeometry(radius - width, radius, 64, 1, 0, angle).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ ...additive, color, side: THREE.DoubleSide }),
  )
}

// Run the same solver as the battle, just for the opening stretch before
// contact. In local play the scene turns around, so each preview is solved
// in the thrower's frame with their own top approaching from the near side.
function aimGuide(lowMotion) {
  const group = new THREE.Group()
  const arrow = new THREE.Shape()
  arrow.moveTo(0, 0.16)
  for (const [x, y] of [
    [0.275, -0.025],
    [0.275, -0.16],
    [0, 0.016],
    [-0.275, -0.16],
    [-0.275, -0.025],
  ])
    arrow.lineTo(x, y)
  const geometry = new THREE.ShapeGeometry(arrow).rotateX(-Math.PI / 2)
  const arrows = Array.from({ length: 6 }, () => {
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({ ...additive, color: 0xffd04e, side: THREE.DoubleSide }),
    )
    group.add(mesh)
    return mesh
  })
  const prev = {}
  let phase = 0
  function update(g, tops, dt) {
    const top = tops[g.turn]
    const origin = top.pivot.position
    const held = g.pull?.distance >= 0.105
    const fade = g.phase === 'drop' && prev.top === top ? clamp(1 - g.age / 0.25) : 0
    group.visible = held || fade > 0
    if (!group.visible) {
      prev.top = null
      return
    }
    if (
      held &&
      (prev.top !== top ||
        prev.power !== g.power ||
        prev.aim !== g.pull.aim ||
        prev.x !== origin.x ||
        prev.z !== origin.z)
    ) {
      Object.assign(prev, { top, power: g.power, aim: g.pull.aim, x: origin.x, z: origin.z })
      const preview = new Battle([top.build], [{ origin, power: g.power, aim: g.pull.aim }])
      const p = preview.tops[0]
      for (const [i, mesh] of arrows.entries()) {
        preview.advance((i === 0 ? 12 : 7) * STEP)
        align(mesh, p.x, p.z, 0.054)
        mesh.rotateY(Math.atan2(-p.vx, -p.vz))
        mesh.scale.setScalar(0.7 + i * 0.07)
      }
    }
    if (!lowMotion) phase += dt * 10
    for (const [i, mesh] of arrows.entries()) {
      const pulse = lowMotion ? 1 : 0.77 + 0.23 * Math.sin(phase - i * 0.84)
      mesh.material.opacity = (held ? 1 : fade) * pulse
    }
  }
  return { group, update }
}

// A ribbon of recent contact points, tapering with age and remaining
// tangent to the curved bowl. UVs carry a narrow, bright specular streak.
function ribbon(color) {
  const segments = 44
  const geo = new THREE.PlaneGeometry(1, 1, 1, segments - 1)
  const attr = geo.attributes.position
  attr.setUsage(THREE.DynamicDrawUsage)
  const colors = new Float32Array(attr.count * 4)
  const rgba = new THREE.BufferAttribute(colors, 4).setUsage(THREE.DynamicDrawUsage)
  geo.setAttribute('color', rgba)
  const material = new THREE.MeshBasicMaterial({
    ...additive,
    color,
    vertexColors: true,
    side: THREE.DoubleSide,
  })
  const mesh = new THREE.Mesh(geo, material)
  mesh.frustumCulled = false
  const history = Array.from({ length: segments }, () => ({ x: 0, z: 0, life: 0 }))
  let head = 0,
    count = 0
  function reset() {
    mesh.visible = false
    head = count = 0
  }
  function update(p, x, z, dt, energy) {
    if (
      dt > 0 &&
      energy > 0 &&
      (count === 0 || Math.hypot(history[head].x - x, history[head].z - z) > 0.019)
    ) {
      head = (head + 1) % segments
      Object.assign(history[head], { x, z, life: 1 })
      count = Math.min(segments, count + 1)
    }
    let path = count
    let dx = 0,
      dz = 0
    for (let i = 0; i < count; i++) {
      const point = history[(head - i + segments) % segments]
      point.life -= dt * (p.strike ? 1.84 : 2.94)
      if (point.life <= 0) {
        path = i
        break
      }
      if (i < count - 1) {
        const next = history[(head - i - 1 + segments) % segments]
        const distance = Math.max(0.001, Math.hypot(next.x - point.x, next.z - point.z))
        dx = (next.x - point.x) / distance
        dz = (next.z - point.z) / distance
      }
      const half = (0.035 + 0.125 * point.life) * (p.strike ? 1.44 : 1)
      for (let j = 0; j < 2; j++) {
        const d = j === 0 ? half : -half
        const u = point.x + d * dz,
          w = point.z - d * dx
        attr.setXYZ(i * 2 + j, u, floorHeight(Math.hypot(u, w)) + 0.038, w)
        rgba.setXYZW(i * 2 + j, 1, 1, 1, point.life ** 1.7 * energy * (j ? 0.27 : 1))
      }
    }
    count = path
    mesh.visible = count >= 2
    if (mesh.visible) {
      geo.setDrawRange(0, (count - 1) * 6)
      attr.needsUpdate = rgba.needsUpdate = true
    }
  }
  return { mesh, reset, update }
}

function contact(map, id, lowMotion) {
  const group = new THREE.Group()
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map, color: 0x000415, opacity: 0.9, transparent: true, depthWrite: false }),
  )
  const pool = new THREE.Mesh(
    shadow.geometry,
    new THREE.MeshBasicMaterial({ ...additive, map, color: team[id] }),
  )
  const trail = ribbon(team[id])
  const lines = new THREE.Group()
  for (let i = 0; i < 3; i++) {
    const arc = ring(
      1.04 + 0.056 * i,
      i === 0 ? 0.069 : 0.028,
      i === 1 ? 0xffffff : team[id],
      TAU * (i === 0 ? 0.48 : 0.31),
    )
    arc.rotation.y = i * 1.94
    arc.position.y = -0.078 + i * 0.055
    lines.add(arc)
  }
  const suction = glow(map, violet)
  const shadowGroup = new THREE.Group()
  shadowGroup.add(shadow, pool)
  pool.position.y = 0.011
  shadow.renderOrder = -4
  pool.renderOrder = -3
  group.add(shadowGroup, trail.mesh, lines, suction)
  let stealing = 0
  function update(top, p, dt, after) {
    group.visible = top.pivot.visible
    const { x, z, y } = top.pivot.position
    const hover = Math.max(0, y - top.radius * top.center - floorHeight(Math.hypot(x, z)))
    const down = p?.drop.landed && !p?.out
    const energy = p ? clamp(p.rpm / p.stats.maxRPM) : 0
    const intensity = p?.strike ? 1 : 0.38 + 0.44 * energy
    shadowGroup.visible = !p?.out
    align(shadowGroup, x, z, 0.032)
    shadow.scale.setScalar(2.43 + hover * 0.35)
    shadow.material.opacity = 0.94 / (1 + hover * 0.97)
    pool.scale.setScalar(2.68)
    pool.material.opacity = down ? intensity * 0.95 : 0.16
    lines.visible = energy > 0.04 && !!p && !p.out
    if (lines.visible) {
      lines.position.copy(top.pivot.position)
      lines.quaternion.copy(top.pivot.quaternion)
      lines.scale.setScalar(p.stats.radius)
      lines.rotateY(top.rotor.rotation.y * 0.68)
      for (const [i, arc] of lines.children.entries())
        arc.material.opacity = (i === 1 ? 0.44 : 0.78) * intensity
    }
    if (!lowMotion && down) trail.update(p, x, z, dt, after ? 0 : intensity)
    else trail.reset()
    stealing = Math.max(0, stealing - dt)
    suction.visible = stealing > 0
    if (suction.visible) {
      suction.position.copy(top.pivot.position)
      suction.scale.setScalar(2.79)
      suction.material.opacity = stealing * 2
    }
  }
  return {
    group,
    update,
    steal() {
      stealing = 0.48
    },
    reset() {
      trail.reset()
      stealing = 0
    },
  }
}

function numbers() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 100
  const ctx = canvas.getContext('2d')
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map, toneMapped: false, transparent: true, depthWrite: false }),
  )
  sprite.visible = false
  let age = 1
  function show(x, y, z, text) {
    ctx.clearRect(0, 0, 512, 100)
    ctx.font = 'italic 900 67px Exo'
    ctx.lineWidth = 12
    ctx.lineJoin = 'round'
    ctx.textAlign = 'center'
    ctx.strokeStyle = '#221348'
    ctx.fillStyle = '#fbd9ff'
    ctx.strokeText(text, 256, 70)
    ctx.fillText(text, 256, 70)
    map.needsUpdate = true
    age = 0
    sprite.position.set(x, y + 0.63, z)
    sprite.scale.set(2.76, 0.54, 1)
  }
  function update(dt, top) {
    age += dt
    sprite.visible = age < 0.78
    if (top && age < 0.4) {
      const follow = 1 - Math.exp(-14 * dt)
      sprite.position.x += (top.pivot.position.x - sprite.position.x) * follow
      sprite.position.z += (top.pivot.position.z - sprite.position.z) * follow
    }
    sprite.position.y += dt * 0.96
    sprite.material.opacity = clamp((0.78 - age) * 4)
  }
  return { sprite, show, update }
}

// Draw energy leaving the donor in a short spiral. Both ends are attached
// to moving tops, which can be several radii apart after a hard collision.
function siphon() {
  const count = 42
  const mesh = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(1),
    new THREE.MeshBasicMaterial(additive),
    count,
  )
  const spark = new THREE.Object3D()
  const color = new THREE.Color()
  mesh.frustumCulled = false
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  let age = 1,
    receiver = 0
  function start(id) {
    receiver = id
    age = 0
  }
  function update(tops, dt) {
    age += dt
    mesh.visible = age < 0.49
    if (!mesh.visible) return
    const from = tops[1 - receiver].pivot.position,
      to = tops[receiver].pivot.position
    const dx = to.x - from.x,
      dz = to.z - from.z
    const distance = Math.max(0.01, Math.hypot(dx, dz))
    let n = 0
    for (let i = 0; i < count; i++) {
      const u = (age - (0.2 * i) / count) / 0.29
      if (u <= 0 || u >= 1) continue
      const reach = Math.sin(Math.PI * u)
      const phi = TAU * (u + (2 * i) / count) + age * 14
      const curl = Math.cos(phi) * reach * 0.235
      spark.position.lerpVectors(from, to, u)
      spark.position.x += (curl * dz) / distance
      spark.position.z -= (curl * dx) / distance
      spark.position.y += 0.12 + (0.47 + 0.21 * Math.sin(phi)) * reach
      spark.scale.setScalar((0.043 + 0.032 * (1 - i / count)) * Math.sqrt(reach))
      spark.updateMatrix()
      mesh.setMatrixAt(n, spark.matrix)
      mesh.setColorAt(n++, color.set(i % 8 ? violet : 0xffe5ff).multiplyScalar(1.53))
    }
    mesh.count = n
    if (n) mesh.instanceColor.needsUpdate = mesh.instanceMatrix.needsUpdate = true
  }
  return { mesh, start, update }
}

function celebration() {
  const pieces = Array.from({ length: 218 }, (_, i) => ({
    side: i % 2 ? 1 : -1,
    speed: 1 + random() * 3.6,
    up: 8.4 + random() * 4.3,
    depth: random() * 4.8 - 2.5,
    delay: random() * 0.51,
    phase: random() * TAU,
  }))
  const mesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(0.122, 0.057),
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }),
    pieces.length,
  )
  const foil = new THREE.Object3D(),
    color = new THREE.Color()
  mesh.frustumCulled = false
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  const palette = [0xffcf30, 0xffffff, 0xffad1f]
  function update(time, winner) {
    mesh.visible = time >= 0 && time < 3.6
    if (!mesh.visible) return
    let n = 0
    for (const [i, p] of pieces.entries()) {
      const t = time - p.delay
      if (t <= 0) continue
      const y = 0.1 + p.up * t - 4.66 * t * t
      if (y < 0) continue
      const flutter = 7.33 * t + p.phase
      foil.position.set(
        p.side * (4.47 - p.speed * t) + 0.23 * Math.cos(flutter),
        y,
        p.depth + 0.28 * Math.sin(flutter),
      )
      foil.rotation.set(2.3 * flutter, 0.8 * flutter, flutter)
      foil.updateMatrix()
      mesh.setMatrixAt(n, foil.matrix)
      mesh.setColorAt(
        n++,
        color
          .set(i % 4 === 0 ? team[winner] : palette[i % 3])
          .multiplyScalar(0.72 + 0.63 * Math.sin(flutter) ** 2),
      )
    }
    mesh.count = n
    if (n) mesh.instanceColor.needsUpdate = mesh.instanceMatrix.needsUpdate = true
  }
  return { mesh, update }
}

function sparks(map, lowMotion) {
  const capacity = 234
  const root = new THREE.Group()
  const form = new THREE.OctahedronGeometry(1)
  const bolts = new THREE.InstancedMesh(form, new THREE.MeshBasicMaterial(additive), capacity)
  const chip = new THREE.Object3D()
  const colors = [0xff6017, 0xff9e1f, 0xffd938, 0xffffb9, 0xffed82, 0xffffff].map((c) => new THREE.Color(c))
  const bursts = Array.from({ length: 7 }, () => {
    const light = glow(map, gold)
    const wave = ring(1, 0.045, 0xffef96)
    root.add(light, wave)
    return { light, wave, remaining: 0, power: 0 }
  })
  let next = 0,
    flash = 0
  const slots = Array.from({ length: capacity }, () => ({
    life: 0,
    p: v(),
    velocity: v(),
    color: new THREE.Color(),
  }))
  const tangent = v(),
    color = new THREE.Color()
  root.add(bolts)
  bolts.frustumCulled = false
  bolts.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  bolts.count = 0
  function burst(x, y, z, power, hue, ground = true) {
    const effect = bursts[flash++ % bursts.length]
    const { light, wave } = effect
    const tint = hue ?? gold
    wave.material.color.set(tint)
    light.material.color.set(tint)
    light.position.set(x, y, z)
    if (ground) align(wave, x, z, 0.08)
    else wave.position.set(x, y, z)
    effect.remaining = 1
    effect.power = power
    const count = Math.round((lowMotion ? 10 : 38) * power)
    for (let i = 0; i < count; i++) {
      const p = slots[next++ % capacity]
      const angle = random() * TAU
      const speed = (1 + random() * 8) * power
      p.p.set(x, y, z)
      p.velocity.set(Math.cos(angle) * speed, random() * 8 * power - 0.57, Math.sin(angle) * speed)
      p.color.copy(hue && i % 5 !== 0 ? color.set(hue) : colors[i % colors.length])
      p.life = p.duration = 0.115 + random() * 0.47
      p.size = (0.019 + 0.022 * random()) * Math.min(1, power * 1.6)
      p.ground = ground
    }
  }
  function update(dt) {
    for (const event of bursts) {
      const { light, wave, power } = event
      const t = (event.remaining = clamp(event.remaining - dt * 3.24))
      wave.visible = t > 0
      light.visible = t > 0.22
      if (!t) continue
      light.material.opacity = (lowMotion ? 0.93 : 2.35) * power * t ** 2
      light.scale.setScalar(power * 3.96 * (0.46 + 0.6 * t))
      wave.scale.setScalar(0.18 + (1 - t) * power * 1.31)
      wave.material.opacity = 0.87 * t ** 2
    }
    let count = 0
    for (const p of slots) {
      if (p.life <= 0) continue
      p.life -= dt
      if (p.life <= 0) continue
      p.velocity.y -= 26 * dt
      p.p.addScaledVector(p.velocity, dt)
      const ground = p.ground ? floorHeight(Math.min(4.7, Math.hypot(p.p.x, p.p.z))) : -100
      if (p.p.y < ground) {
        p.p.y = ground + 0.016
        p.velocity.y *= -0.41
        p.velocity.x *= 0.68
        p.velocity.z *= 0.68
      }
      const life = p.life / p.duration
      const width = p.size * Math.sqrt(life)
      const length = width + Math.min(0.31, p.velocity.length() * 0.029) * life
      tangent.copy(p.velocity).normalize()
      chip.position.copy(p.p)
      chip.quaternion.setFromUnitVectors(up, tangent)
      chip.scale.set(width, length, width)
      chip.updateMatrix()
      bolts.setMatrixAt(count, chip.matrix)
      bolts.setColorAt(count++, color.copy(p.color).multiplyScalar((0.53 + life) * 2.2))
    }
    bolts.count = count
    if (count) {
      bolts.instanceMatrix.needsUpdate = true
      bolts.instanceColor.needsUpdate = true
    }
  }
  function clear() {
    for (const p of slots) p.life = 0
    for (const b of bursts) b.remaining = 0
  }
  return { root, burst, update, clear }
}

export function effects(root, map, lowMotion) {
  const group = new THREE.Group()
  const fire = sparks(map, lowMotion)
  const guide = aimGuide(lowMotion)
  const stream = siphon()
  const confetti = celebration()
  const contacts = team.map((_, i) => contact(map, i, lowMotion))
  const steals = team.map(numbers)
  const selection = v()
  root.add(group, confetti.mesh)
  group.add(
    fire.root,
    guide.group,
    stream.mesh,
    ...contacts.map((c) => c.group),
    ...steals.map((s) => s.sprite),
  )
  let mode = '',
    pending = false
  function event(g, e) {
    const { type, id, impact } = e
    if (type === 'upgrade') {
      pending = true
      return
    }
    if (!['hit', 'strike', 'steal', 'wall', 'land', 'counter'].includes(type)) return
    const side = g.turn ? -1 : 1
    const x = e.x * side,
      z = e.z * side
    const y = floorHeight(Math.hypot(x, z))
    if (type === 'hit') fire.burst(x, y + 0.46, z, clamp(impact, 0.42, 1.48))
    if (type === 'wall') fire.burst(x, y + 0.21, z, 0.23 + 0.51 * impact)
    if (type === 'land') fire.burst(x, y + 0.09, z, 0.51 + e.power * 0.31, team[id])
    if (type === 'strike') fire.burst(x, y + 0.37, z, 1.11, team[id])
    if (type === 'counter') fire.burst(x, y + 0.44, z, 1.28, 0x4adfff)
    if (type === 'steal') {
      contacts[id].steal()
      if (!lowMotion) stream.start(id)
      fire.burst(x, y + 0.36, z, 0.72, violet)
      steals[id].show(x, y + 0.29, z, '+' + e.amount + ' RPM')
    }
  }
  function update(g, tops, dt) {
    const current = g.garage.draft ? 'shop' : g.active ? 'playing' : 'idle'
    if (mode !== current) {
      mode = current
      fire.clear()
      contacts.forEach((c) => c.reset())
      steals.forEach((s) => s.update(2))
      stream.update(tops, 2)
    }
    group.visible = mode !== 'idle'
    const winner = g.battle?.result?.winner
    const victory = !lowMotion && g.phase === 'result' && g.finished && (winner === 0 || g.mode === 'local')
    confetti.update(victory ? g.age : -1, winner)
    guide.update(g, tops, dt)
    if (!group.visible) return
    stream.update(tops, dt)
    for (let i = 0; i < 2; i++) {
      contacts[i].group.visible = mode === 'playing' && tops[i].pivot.visible
      if (contacts[i].group.visible) contacts[i].update(tops[i], g.battle?.tops[i], dt, g.phase === 'settle')
      steals[i].update(dt, tops[i])
    }
    if (pending && g.garage.draft) {
      const draft = g.garage.draft,
        top = tops[draft.side]
      const layer = top.layers[draft.part]
      if (layer) {
        top.locate(draft.part, selection)
        fire.burst(selection.x, selection.y, selection.z, 0.84, gold, false)
      }
    }
    pending = false
    fire.update(dt)
  }
  return { event, update }
}
