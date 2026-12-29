import * as THREE from '../vendor/three.module.js'
import { ink, mono, rockShape, screen, vector } from './lines.js'

const NEEDED = 8, AIR = 110, FIELD = 105, REACH = 42
const CYAN = 0x5ff2ff, PINK = 0xff5fa8, LIME = 0xc8ff5a, AMBER = 0xffb347, VIOLET = 0x8f7bff

const view = document.getElementById('view')
const scene = new THREE.Scene()
scene.background = new THREE.Color(0x04050d)
scene.fog = new THREE.Fog(0x04050d, 50, 190)

// The pod is the parent of the camera, so the cockpit always travels with the pilot.
const pod = new THREE.Group()
const camera = new THREE.PerspectiveCamera(74, view.clientWidth / view.clientHeight, 0.05, 700)
pod.add(camera)
scene.add(pod)
const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.setSize(view.clientWidth, view.clientHeight)
view.appendChild(renderer.domElement)

// ---- Deep space ----
const scatter = (count, radius, spread, size, color) => {
  const spots = new Float32Array(count * 3), v = new THREE.Vector3()
  for (let i = 0; i < count; i++) v.randomDirection().multiplyScalar(radius + Math.random() * spread).toArray(spots, i * 3)
  const points = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(spots, 3)),
    new THREE.PointsMaterial({ color, size, sizeAttenuation: size < 1, fog: false }))
  points.frustumCulled = false
  scene.add(points)
  return points
}
const stars = scatter(1500, 420, 60, 1.6, 0xb9c8ff)
const dust = scatter(260, 0, 40, 0.09, 0x6f7dc0)
const planet = new THREE.Group()
planet.position.set(-190, 60, -330)
planet.rotation.set(0.4, 0, -0.35)
for (let i = -7; i <= 7; i++) {
  const r = 90 * Math.cos(i / 8 * Math.PI / 2), band = new THREE.EllipseCurve(0, 0, r, r).getPoints(80).map(p => new THREE.Vector3(p.x, 90 * Math.sin(i / 8 * Math.PI / 2), p.y))
  planet.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(band), new THREE.LineBasicMaterial({ color: i % 3 ? 0x3d3a8c : 0x8f7bff, fog: false })))
}
planet.add(new THREE.Mesh(new THREE.SphereGeometry(88, 40, 24), new THREE.MeshBasicMaterial({ color: 0x0a0a24, fog: false })))
for (const r of [120, 128, 142]) {
  const circle = new THREE.EllipseCurve(0, 0, r, r).getPoints(120).map(p => new THREE.Vector3(p.x, 0, p.y))
  planet.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(circle), new THREE.LineBasicMaterial({ color: PINK, fog: false })))
}
scene.add(planet)

// ---- The Halo: home dock ----
const halo = new THREE.Group()
halo.add(vector(new THREE.TorusGeometry(9, 1.1, 6, 24), CYAN, 1))
for (let i = 0; i < 6; i++) {
  const a = i / 6 * Math.PI * 2
  const cabin = vector(new THREE.BoxGeometry(3, 2.2, 3.4), i % 2 ? CYAN : AMBER)
  cabin.position.set(Math.cos(a) * 11, Math.sin(a) * 11, 0)
  cabin.rotation.z = a
  halo.add(cabin)
}
const gate = new THREE.Mesh(new THREE.CircleGeometry(7.8, 40), new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false }))
halo.add(gate)
scene.add(halo)

// ---- Rocks and crystal ----
const shapes = [0, 1, 2, 3].map(rockShape)
const rocks = Array.from({ length: 26 }, (_, i) => {
  const mesh = vector(shapes[i % 4], i % 3 ? PINK : VIOLET, 8)
  scene.add(mesh)
  return { mesh, radius: 1, health: 1, spin: new THREE.Vector3(), drift: new THREE.Vector3(), alive: false }
})
const shardShape = new THREE.OctahedronGeometry(0.75).scale(0.65, 1.3, 0.65)
const shardFill = new THREE.MeshBasicMaterial({ color: 0x5b8f1c })
const shards = Array.from({ length: 30 }, () => {
  const mesh = vector(shardShape, LIME, 1, shardFill)
  mesh.visible = false
  scene.add(mesh)
  return { mesh, velocity: new THREE.Vector3(), live: false }
})
const chips = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(120 * 3), 3)),
  new THREE.PointsMaterial({ color: LIME, size: 0.28 }))
chips.frustumCulled = false
scene.add(chips)
const chipState = Array.from({ length: 120 }, () => ({ at: new THREE.Vector3(0, -999, 0), velocity: new THREE.Vector3(), life: 0 }))
let nextChip = 0

// ---- Cockpit ----
const frame = [
  [-1.5, 0.85, -1.5, -0.75, -0.62, -1.35], [1.5, 0.85, -1.5, 0.75, -0.62, -1.35], [-1.5, 0.85, -1.5, 1.5, 0.85, -1.5],
  [-0.75, -0.62, -1.35, 0.75, -0.62, -1.35], [-0.75, -0.62, -1.35, -1.1, -0.85, -0.5], [0.75, -0.62, -1.35, 1.1, -0.85, -0.5],
  [-1.5, 0.85, -1.5, -1.3, 0.9, 0.4], [1.5, 0.85, -1.5, 1.3, 0.9, 0.4], [-1.1, -0.85, -0.5, 1.1, -0.85, -0.5],
]
for (const [ax, ay, az, bx, by, bz] of frame) {
  const a = new THREE.Vector3(ax, ay, az), b = new THREE.Vector3(bx, by, bz)
  const strut = vector(new THREE.CylinderGeometry(0.028, 0.028, a.distanceTo(b), 5), AMBER, 1)
  strut.position.copy(a).lerp(b, 0.5)
  strut.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())
  pod.add(strut)
}
const dash = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.85), new THREE.MeshBasicMaterial({ color: 0x0b1024 }))
dash.position.set(0, -0.74, -0.94)
dash.rotation.x = -1.25
pod.add(dash)
const gauges = screen(0.56, 0.34, 512), scope = screen(0.34, 0.34, 256), cargo = screen(0.56, 0.34, 512), message = screen(2.3, 1.15, 1024)
for (const [part, x, turn] of [[gauges, -0.5, 0.25], [scope, 0, 0], [cargo, 0.5, -0.25]]) {
  part.mesh.position.set(x, -0.53, -1.08)
  part.mesh.rotation.set(-0.5, turn, 0, 'YXZ')
  pod.add(part.mesh)
}
message.mesh.position.set(0, 0.12, -1.9)
pod.add(message.mesh)
const sight = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, -0.2, 0, 0, 0.2, 0, 0, 0.5, 0, 0, 0, 0.5, 0, 0, 0.2, 0, 0, -0.2, 0, 0, -0.5, 0], 3)), ink(LIME))
sight.position.z = -20
pod.add(sight)
const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1, 6).translate(0, 0.5, 0).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: LIME, fog: false }))
beam.position.set(0, -0.8, -1.4)
beam.visible = false
pod.add(beam)

// ---- State ----
const game = { phase: 'ready', air: AIR, hull: 100, crystals: 0, needed: NEEDED, yaw: 0, pitch: 0, velocity: new THREE.Vector3(), pod, halo, rocks, shards, cutting: false, clock: 0, ended: 0, shake: 0 }
window.game = game
const held = new Set()
let trigger = false
const nose = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), turnRate = { yaw: 0 }

function placeRock(rock, i) {
  const a = i * 2.39996, r = 32 + (i / rocks.length) * (FIELD - 40)
  rock.radius = 2.2 + (i * 7 % 5) * 0.75
  rock.mesh.position.set(Math.cos(a) * r, Math.sin(i * 1.9) * 17, Math.sin(a) * r)
  rock.mesh.scale.setScalar(rock.radius)
  rock.health = rock.radius * 0.34
  rock.spin.randomDirection().multiplyScalar(0.25)
  rock.drift.randomDirection().multiplyScalar(0.7)
  rock.alive = rock.mesh.visible = true
}

function launch(phase = 'flying') {
  Object.assign(game, { phase, air: AIR, hull: 100, crystals: 0, yaw: 0, pitch: 0, ended: 0, cutting: false })
  game.velocity.set(0, 0, 0)
  pod.position.set(0, 0, 21)
  rocks.forEach(placeRock)
  shards.forEach(shard => { shard.live = shard.mesh.visible = false })
}

function finish(phase, reason) {
  Object.assign(game, { phase, reason, ended: 0, cutting: false })
}

function engage() {
  if (game.phase === 'ready' || (game.phase !== 'flying' && game.ended > 1)) launch()
}

function shatter(rock) {
  rock.alive = rock.mesh.visible = false
  const count = rock.radius > 3.5 ? 2 : 1
  for (const shard of shards.filter(s => !s.live).slice(0, count)) {
    shard.live = shard.mesh.visible = true
    shard.mesh.position.copy(rock.mesh.position).add(v1.randomDirection())
    shard.velocity.randomDirection().multiplyScalar(1.5)
  }
  for (let i = 0; i < 36; i++) spray(rock.mesh.position, 9)
}

function spray(at, speed) {
  const chip = chipState[nextChip++ % chipState.length]
  chip.at.copy(at)
  chip.velocity.randomDirection().multiplyScalar(speed * (0.3 + Math.random()))
  chip.life = 0.9
}

// ---- Input ----
addEventListener('keydown', event => {
  if (['Space', 'ArrowUp', 'ArrowDown'].includes(event.code)) event.preventDefault()
  held.add(event.code)
  if (event.repeat) return
  if (event.code === 'Space') engage()
  if (event.code === 'KeyR') launch()
})
addEventListener('keyup', event => held.delete(event.code))
addEventListener('blur', () => { held.clear(); trigger = false })
renderer.domElement.addEventListener('pointerdown', event => {
  if (event.button !== 0) return
  if (document.pointerLockElement !== renderer.domElement) renderer.domElement.requestPointerLock()
  trigger = true
  engage()
})
addEventListener('pointerup', () => { trigger = false })
document.addEventListener('mousemove', event => {
  if (document.pointerLockElement !== renderer.domElement || game.phase !== 'flying') return
  game.yaw -= event.movementX * 0.0021
  game.pitch = THREE.MathUtils.clamp(game.pitch - event.movementY * 0.0021, -1.25, 1.25)
})
addEventListener('resize', () => {
  camera.aspect = view.clientWidth / view.clientHeight
  camera.updateProjectionMatrix()
  renderer.setSize(view.clientWidth, view.clientHeight)
})

// ---- Simulation ----
function fly(dt) {
  const on = (...codes) => codes.some(code => held.has(code)) ? 1 : 0
  turnRate.yaw += ((on('KeyA', 'ArrowLeft') - on('KeyD', 'ArrowRight')) * 1.25 - turnRate.yaw) * (1 - Math.exp(-8 * dt))
  game.yaw += turnRate.yaw * dt
  if (on('ArrowUp')) game.pitch = Math.min(1.25, game.pitch + dt)
  if (on('ArrowDown')) game.pitch = Math.max(-1.25, game.pitch - dt)
  const boost = on('ShiftLeft', 'ShiftRight')
  nose.set(0, 0, -1).applyEuler(pod.rotation.set(game.pitch, game.yaw, 0, 'YXZ'))
  const thrust = (on('KeyW') - on('KeyS') * 0.7) * (boost ? 34 : 19)
  game.velocity.addScaledVector(nose, thrust * dt).multiplyScalar(Math.exp(-1.25 * dt))
  pod.position.addScaledVector(game.velocity, dt)
  if (pod.position.length() > FIELD + 20) {
    pod.position.setLength(FIELD + 20)
    game.velocity.multiplyScalar(0.5)
  }
  game.air -= dt * (boost ? 1.8 : 1)

  for (const rock of rocks) {
    if (!rock.alive) continue
    v1.copy(pod.position).sub(rock.mesh.position)
    const room = rock.radius * 1.05 + 1.3, gap = v1.length()
    if (gap >= room) continue
    v1.multiplyScalar(1 / gap)
    const closing = -game.velocity.dot(v1)
    pod.position.copy(rock.mesh.position).addScaledVector(v1, room)
    if (closing > 0) game.velocity.addScaledVector(v1, closing * 1.5)
    if (closing > 3) {
      game.hull = Math.max(0, game.hull - closing * 2.2)
      game.shake = 0.5
    }
  }
}

function cut(dt) {
  game.cutting = trigger || held.has('Space')
  beam.visible = game.cutting
  if (!game.cutting) return
  // Find the first rock along the nose, with a little forgiveness on its size.
  let hit = null, range = REACH
  for (const rock of rocks) {
    if (!rock.alive) continue
    v1.copy(rock.mesh.position).sub(pod.position)
    const along = v1.dot(nose)
    if (along <= 0 || along - rock.radius > range) continue
    if (v1.addScaledVector(nose, -along).length() < rock.radius * 1.15) { hit = rock; range = Math.max(1, along - rock.radius * 0.8) }
  }
  beam.scale.set(1 + Math.sin(game.clock * 60) * 0.3, 1, range)
  beam.lookAt(v2.copy(pod.position).addScaledVector(nose, -range * 2))
  if (!hit) return
  hit.health -= dt
  spray(v2.copy(pod.position).addScaledVector(nose, range), 5)
  if (hit.health <= 0) shatter(hit)
}

function collect(dt) {
  for (const shard of shards) {
    if (!shard.live) continue
    v1.copy(pod.position).sub(shard.mesh.position)
    const range = v1.length()
    if (range < 15) shard.velocity.addScaledVector(v1, 26 * dt / range)
    shard.velocity.multiplyScalar(Math.exp(-0.7 * dt))
    shard.mesh.position.addScaledVector(shard.velocity, dt)
    shard.mesh.rotation.y += dt * 2
    if (range < 2.6) {
      shard.live = shard.mesh.visible = false
      game.crystals++
      game.air = Math.min(AIR, game.air + 2)
    }
  }
}

function tally() {
  const bar = (g, x, y, w, h, level, color) => {
    g.strokeStyle = color; g.lineWidth = 4; g.strokeRect(x, y, w, h)
    g.fillStyle = color; g.fillRect(x + 6, y + 6, (w - 12) * level, h - 12)
  }
  const air = Math.ceil(game.air), hull = Math.ceil(game.hull)
  gauges.draw(air + '/' + hull, (g, w, h) => {
    g.fillStyle = '#0b1024'; g.fillRect(0, 0, w, h)
    g.font = mono(48)
    const low = air < 30 ? '#ff5fa8' : '#5ff2ff'
    g.fillStyle = low; g.fillText('AIR  ' + air + 's', 30, 48); bar(g, 30, 82, w - 60, 46, Math.max(0, game.air / AIR), low)
    g.fillStyle = '#ffb347'; g.fillText('HULL ' + hull, 30, 182); bar(g, 30, 216, w - 60, 46, game.hull / 100, '#ffb347')
  })
  const full = game.crystals >= NEEDED
  cargo.draw(String(game.crystals), (g, w, h) => {
    g.fillStyle = '#0b1024'; g.fillRect(0, 0, w, h)
    g.font = mono(48); g.fillStyle = '#c8ff5a'; g.fillText(`CRYSTAL ${game.crystals}/${NEEDED}`, 30, 48)
    for (let i = 0; i < NEEDED; i++) {
      const x = 62 + i % 4 * 124, y = 122 + (i >> 2) * 66
      g.beginPath(); g.moveTo(x, y - 27); g.lineTo(x + 19, y); g.lineTo(x, y + 27); g.lineTo(x - 19, y); g.closePath()
      g.strokeStyle = '#c8ff5a'; g.lineWidth = 4; g.stroke()
      if (i < game.crystals) g.fill()
    }
    g.fillStyle = full ? '#5ff2ff' : '#8f9bd0'; g.font = mono(38)
    g.fillText(full ? 'DOCK AT THE HALO' : 'CUT THE ROCKS', 30, h - 34)
  })
  // Overhead scope, nose up, refreshed ten times a second.
  scope.draw(Math.floor(game.clock * 10), (g, w) => {
    const c = w / 2
    g.fillStyle = '#0b1024'; g.fillRect(0, 0, w, w)
    g.strokeStyle = '#2c4a78'; g.lineWidth = 3
    for (const r of [40, 80, 118]) { g.beginPath(); g.arc(c, c, r, 0, 7); g.stroke() }
    const blip = (at, color, size) => {
      const dx = at.x - pod.position.x, dz = at.z - pod.position.z, cos = Math.cos(game.yaw), sin = Math.sin(game.yaw)
      let x = (dx * cos - dz * sin) * 1.7, y = (dx * sin + dz * cos) * 1.7
      const far = Math.hypot(x, y)
      if (far > 116) { if (size < 9) return; x *= 116 / far; y *= 116 / far }
      g.fillStyle = color; g.beginPath(); g.arc(c + x, c + y, size, 0, 7); g.fill()
    }
    rocks.forEach(rock => rock.alive && blip(rock.mesh.position, '#ff5fa8', 5))
    shards.forEach(shard => shard.live && blip(shard.mesh.position, '#c8ff5a', 7))
    blip(halo.position, '#5ff2ff', 11)
    g.fillStyle = '#ffb347'; g.beginPath(); g.moveTo(c, c - 13); g.lineTo(c + 9, c + 10); g.lineTo(c - 9, c + 10); g.fill()
  })
}

const words = {
  ready: ['HALO SALVAGE', `Cut ${NEEDED} crystals from the drift, then dock.`, 'W/S thrust   A/D or mouse turn', 'Hold click or Space to cut   Shift boosts', 'PRESS SPACE TO LAUNCH'],
  won: ['DOCKED', '', '', '', 'PRESS SPACE TO FLY AGAIN'],
  lost: ['', '', '', '', 'PRESS SPACE TO RELAUNCH'],
}
function speak() {
  message.mesh.visible = game.phase !== 'flying'
  if (!message.mesh.visible) return
  message.draw(game.phase + game.reason, (g, w, h) => {
    const lines = [...words[game.phase]]
    if (game.phase === 'won') lines[1] = `Home with ${Math.ceil(game.air)} seconds of air and ${Math.ceil(game.hull)} hull.`
    if (game.phase === 'lost') { lines[0] = game.reason; lines[1] = `${game.crystals} of ${NEEDED} crystals aboard.` }
    g.fillStyle = '#070a18e8'; g.fillRect(0, 0, w, h)
    g.strokeStyle = '#5ff2ff'; g.lineWidth = 5; g.strokeRect(8, 8, w - 16, h - 16)
    g.textAlign = 'center'
    g.fillStyle = '#5ff2ff'; g.font = mono(96); g.fillText(lines[0], w / 2, 104, w - 80)
    lines.slice(1).forEach((line, i) => {
      g.font = mono(36)
      g.fillStyle = i === 3 ? '#c8ff5a' : '#d8dfff'
      g.fillText(line, w / 2, 214 + i * 74, w - 80)
    })
  })
}

launch('ready')
const timer = new THREE.Timer()
renderer.setAnimationLoop(time => {
  timer.update(time)
  const dt = Math.min(timer.getDelta(), 0.05)
  game.clock += dt
  game.ended += dt
  pod.rotation.set(game.pitch, game.yaw, 0, 'YXZ')
  if (game.phase === 'flying') {
    fly(dt)
    pod.rotation.set(game.pitch, game.yaw, 0, 'YXZ')
    cut(dt)
    collect(dt)
    if (game.hull <= 0) finish('lost', 'HULL BREACHED')
    else if (game.air <= 0) { game.air = 0; finish('lost', 'OUT OF AIR') }
    else if (game.crystals >= NEEDED && pod.position.distanceTo(halo.position) < 7) finish('won', '')
  } else beam.visible = false

  for (const rock of rocks) {
    if (!rock.alive) continue
    rock.mesh.rotation.x += rock.spin.x * dt
    rock.mesh.rotation.y += rock.spin.y * dt
    rock.mesh.position.addScaledVector(rock.drift, dt * Math.sin(game.clock * 0.2))
  }
  const spots = chips.geometry.attributes.position
  chipState.forEach((chip, i) => {
    chip.life -= dt
    if (chip.life <= 0) chip.at.y = -999
    chip.at.addScaledVector(chip.velocity, dt)
    chip.at.toArray(spots.array, i * 3)
  })
  spots.needsUpdate = true
  // Dust wraps around the pod to give a sense of speed.
  const motes = dust.geometry.attributes.position
  for (let i = 0; i < motes.count * 3; i++) {
    const here = pod.position.getComponent(i % 3)
    motes.array[i] = here + THREE.MathUtils.euclideanModulo(motes.array[i] - here + 30, 60) - 30
  }
  motes.needsUpdate = true
  stars.position.copy(pod.position)
  halo.rotation.z += dt * 0.12
  gate.material.opacity = game.crystals >= NEEDED ? 0.3 + Math.sin(game.clock * 5) * 0.15 : 0.08
  game.shake = Math.max(0, game.shake - dt)
  dash.material.color.setHex(game.shake > 0 ? 0x5a1030 : 0x0b1024)
  sight.visible = game.phase === 'flying'
  tally()
  speak()
  renderer.render(scene, camera)
})
