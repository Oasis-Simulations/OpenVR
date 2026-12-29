import * as THREE from '../vendor/three.module.js'
import { createBoat } from './boat.js'
import { createHud } from './hud.js'
import { createIsles, ISLES, LAMP_HEIGHT } from './isles.js'
import { createSea, waveHeight } from './sea.js'
import { glow } from './shape.js'

const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.1, 700)
const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.setSize(innerWidth, innerHeight)
document.body.append(renderer.domElement)

const sea = createSea(scene, ISLES)
scene.fog = new THREE.Fog(sea.horizon.getHex(), 45, 170)
const skyLight = new THREE.HemisphereLight(0xb9a8dc, 0x7a4a4c, 2.1)
const sunLight = new THREE.DirectionalLight(0xffa070, 1.8)
sunLight.position.set(-30, 26, -40)
scene.add(skyLight, sunLight)
const isles = createIsles(scene)
const beacons = isles.filter(isle => isle.beacon)
const boat = createBoat(scene)
const hud = createHud(scene)

// A gold needle floats above the mast and points to the nearest dark lighthouse.
const needle = new THREE.Mesh(new THREE.ConeGeometry(0.3, 1.3, 4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd36e }))
scene.add(needle)

const sparkSpots = [[14, -24], [-18, -30], [30, -72], [-34, -74], [56, -22], [36, 12], [-28, 8], [-58, -14], [10, -58], [-40, -36]]
const sparkShape = new THREE.OctahedronGeometry(0.42)
const sparks = sparkSpots.map(([x, z]) => {
  const mesh = new THREE.Mesh(sparkShape, new THREE.MeshBasicMaterial({ color: 0xffc85e }))
  mesh.position.set(x, 1, z)
  mesh.add(glow(0xff8a3a, 2.6, 0.7))
  scene.add(mesh)
  return { mesh, wait: 0 }
})

const gloamHomes = [[20, -38], [-14, -64], [-40, -60], [54, -14], [-30, 20], [24, -90]]
// A hunched cloak: a lathed hood whose hem is pulled into tatters.
const gloamBody = new THREE.LatheGeometry([[0, 1.5], [0.3, 1.32], [0.52, 0.85], [0.46, 0.42], [0.85, -0.1], [0.75, -0.7], [1.1, -1.3]].map(p => new THREE.Vector2(...p)), 10)
for (let i = 0, p = gloamBody.attributes.position; i < p.count; i++) {
  if (p.getY(i) < -1.2) p.setY(i, i % 14 < 7 ? -1.9 : -0.9)
  if (p.getY(i) > 1.2) p.setZ(i, p.getZ(i) + 0.3)
}
const gloamSkin = new THREE.MeshLambertMaterial({ color: 0x3a2a5e, emissive: 0x1d1038, flatShading: true, side: THREE.DoubleSide })
const gloamEye = new THREE.MeshBasicMaterial({ color: 0x9ff5e4 })
const gloams = gloamHomes.map(([x, z], i) => {
  const root = new THREE.Group()
  root.add(new THREE.Mesh(gloamBody, gloamSkin))
  for (const side of [-0.24, 0.24]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), gloamEye)
    eye.position.set(side, 0.85, -0.52)
    root.add(eye)
  }
  root.add(glow(0x5a4aff, 4, 0.35))
  scene.add(root)
  return { root, home: new THREE.Vector3(x, 1.6, z), wait: 0, phase: i * 1.7 }
})

const emberShape = new THREE.OctahedronGeometry(0.2)
const embers = Array.from({ length: 6 }, () => {
  const mesh = new THREE.Mesh(emberShape, new THREE.MeshBasicMaterial({ color: 0xffe0a0 }))
  mesh.add(glow(0xff7a2a, 2.4))
  mesh.visible = false
  scene.add(mesh)
  return { mesh, life: 0, target: null, velocity: new THREE.Vector3() }
})

let audio
function chime(...notes) {
  audio ??= window.AudioContext && new AudioContext()
  if (!audio || audio.state === 'suspended') return audio?.resume()
  notes.forEach((frequency, i) => {
    const tone = audio.createOscillator(), volume = audio.createGain(), at = audio.currentTime + i * 0.09
    tone.type = 'triangle'
    tone.frequency.value = frequency
    volume.gain.setValueAtTime(0.0001, at)
    volume.gain.exponentialRampToValueAtTime(0.09, at + 0.015)
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.35)
    tone.connect(volume).connect(audio.destination)
    tone.start(at)
    tone.stop(at + 0.4)
  })
}

const game = { phase: 'ready', flame: 100, lit: 0, speed: 0, reload: 0, time: 0, dawn: 0, position: boat.root.position, get heading() { return boat.root.rotation.y }, beacons, gloams }
window.game = game
const keys = new Set()
const forward = new THREE.Vector3(), gaze = new THREE.Vector3(), scratch = new THREE.Vector3()
let note = '', noteLeft = 0

function say(text, seconds = 3) { note = text; noteLeft = seconds }

function reset() {
  boat.root.position.set(0, 0, -17)
  boat.root.rotation.y = 0
  Object.assign(game, { flame: 100, lit: 0, speed: 0, reload: 0 })
  isles.forEach(isle => isle.setLit(false))
  sparks.forEach(spark => { spark.wait = 0; spark.mesh.visible = true })
  gloams.forEach(gloam => { gloam.wait = 0; gloam.root.position.copy(gloam.home); gloam.root.visible = true })
  embers.forEach(ember => { ember.life = 0; ember.mesh.visible = false })
  say('Follow the gold needle')
}

function begin() {
  reset()
  game.phase = 'playing'
  chime(392, 523, 659)
}

function finish(phase) {
  game.phase = phase
  chime(...(phase === 'won' ? [523, 659, 784, 1047] : [330, 262, 196]))
}

function throwEmber() {
  const ember = embers.find(e => e.life <= 0)
  if (!ember || game.reload > 0) return
  game.reload = 0.45
  game.flame -= 2
  boat.lantern.getWorldPosition(ember.mesh.position)
  // Help the throw find whatever is roughly ahead: gloams first, then dark lamps.
  let best = 0.35
  ember.target = null
  for (const target of [...gloams.filter(g => g.wait <= 0), ...beacons.filter(b => !b.lit)]) {
    if (target.beacon) scratch.set(target.x, LAMP_HEIGHT, target.z)
    else scratch.copy(target.root.position)
    scratch.sub(ember.mesh.position)
    const reach = Math.hypot(scratch.x, scratch.z)
    if (reach > (target.beacon ? 24 : 20)) continue
    const aim = (scratch.x * forward.x + scratch.z * forward.z) / reach + (target.beacon ? 0 : 0.15)
    if (aim > best) { best = aim; ember.target = target }
  }
  ember.velocity.copy(forward).multiplyScalar(24).setY(3)
  ember.life = 1.6
  ember.mesh.visible = true
  chime(700)
}

function action() {
  if (game.phase === 'playing') throwEmber()
  else if (game.phase === 'ready' || game.settle > 0.8) begin()
}

addEventListener('keydown', event => {
  if (event.repeat) return
  keys.add(event.code)
  if (event.code === 'Space') { event.preventDefault(); action() }
  if (event.code === 'KeyR') begin()
})
addEventListener('keyup', event => keys.delete(event.code))
addEventListener('blur', () => keys.clear())
renderer.domElement.addEventListener('pointerdown', event => { if (event.button === 0) action() })
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
})

function sail(dt) {
  const held = (...codes) => codes.some(code => keys.has(code)) ? 1 : 0
  const throttle = held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown') * 0.55
  const steer = held('KeyA', 'ArrowLeft') - held('KeyD', 'ArrowRight')
  const sprint = held('ShiftLeft', 'ShiftRight') && throttle > 0
  const wanted = throttle * (sprint ? 15.5 : 10.5)
  game.speed += (wanted - game.speed) * (1 - Math.exp(-(throttle ? 1.3 : 0.8) * dt))
  boat.root.rotation.y += steer * dt * (0.45 + Math.min(1, Math.abs(game.speed) / 6) * 0.85) * (game.speed < -0.5 ? -1 : 1)
  forward.set(-Math.sin(boat.root.rotation.y), 0, -Math.cos(boat.root.rotation.y))
  boat.root.position.addScaledVector(forward, game.speed * dt)
  game.flame -= dt * (sprint ? 3.2 : 2)

  for (const isle of isles) {
    const dx = boat.root.position.x - isle.x, dz = boat.root.position.z - isle.z
    const away = Math.hypot(dx, dz), shore = isle.r * 1.15 + 1.5
    if (away < shore) {
      boat.root.position.x = isle.x + dx / away * shore
      boat.root.position.z = isle.z + dz / away * shore
      game.speed *= Math.exp(-3 * dt)
    }
    if (!isle.beacon && away < shore + 5 && game.flame < 100) {
      game.flame = Math.min(100, game.flame + 38 * dt)
      say('The Hearth feeds your flame', 1)
    }
  }
  // The open sea ends in a strong current that turns you back.
  const edge = Math.hypot(boat.root.position.x, boat.root.position.z + 30)
  if (edge > 105) {
    boat.root.position.x *= 105 / edge
    boat.root.position.z = (boat.root.position.z + 30) * 105 / edge - 30
    say('The current pushes you home', 1)
  }
  return steer
}

function drift(dt) {
  for (const spark of sparks) {
    spark.wait -= dt
    spark.mesh.visible = spark.wait <= 0
    spark.mesh.rotation.y += dt * 2
    spark.mesh.position.y = 1 + Math.sin(game.time * 2 + spark.mesh.position.x) * 0.2
    if (spark.wait <= 0 && Math.hypot(spark.mesh.position.x - boat.root.position.x, spark.mesh.position.z - boat.root.position.z) < 2.7) {
      spark.wait = 25
      game.flame = Math.min(100, game.flame + 14)
      say('Caught a drifting spark', 1.5)
      chime(880, 1175)
    }
  }
  for (const gloam of gloams) {
    gloam.wait -= dt
    gloam.root.visible = gloam.wait <= 0
    if (gloam.wait > 0) continue
    const at = gloam.root.position
    scratch.copy(boat.root.position).sub(at).setY(0)
    const range = scratch.length()
    const hunting = range < 24
    if (!hunting) scratch.copy(gloam.home).sub(at).setY(0)
    if (scratch.length() > 0.5) at.addScaledVector(scratch.normalize(), dt * (hunting ? 4.6 : 2.5))
    at.y = 1.7 + Math.sin(game.time * 2 + gloam.phase) * 0.35
    if (hunting) gloam.root.rotation.y = Math.atan2(-scratch.x, -scratch.z)
    if (range < 2.2) {
      game.flame -= 16
      gloam.wait = 9
      at.copy(gloam.home)
      say('A gloam drank your flame', 2)
      chime(180, 140)
    }
  }
}

function flyEmbers(dt) {
  for (const ember of embers) {
    if (ember.life <= 0) continue
    ember.life -= dt
    const at = ember.mesh.position, target = ember.target
    if (target) {
      if (target.beacon) scratch.set(target.x, LAMP_HEIGHT, target.z)
      else scratch.copy(target.root.position)
      scratch.sub(at)
      if (scratch.length() < 1.3) {
        ember.life = 0
        if (target.beacon && !target.lit) {
          target.setLit(true)
          game.lit++
          game.flame = Math.min(100, game.flame + 30)
          say(target.name + ' burns again')
          chime(523, 784, 1047)
          if (game.lit === beacons.length) finish('won')
        } else if (!target.beacon && target.wait <= 0) {
          target.wait = 14
          at.copy(target.home)
          target.root.position.copy(target.home)
          say('Gloam banished', 1.5)
          chime(660, 440)
        }
      } else ember.velocity.lerp(scratch.normalize().multiplyScalar(26), 1 - Math.exp(-9 * dt))
    } else ember.velocity.y -= 9 * dt
    at.addScaledVector(ember.velocity, dt)
    if (at.y < 0) ember.life = 0
    ember.mesh.visible = ember.life > 0
  }
}

function placeCamera(ease) {
  forward.set(-Math.sin(boat.root.rotation.y), 0, -Math.cos(boat.root.rotation.y))
  const at = boat.root.position
  scratch.set(at.x, 5.4, at.z).addScaledVector(forward, -10.5)
  camera.position.lerp(scratch, ease)
  scratch.set(at.x, 2.4, at.z).addScaledVector(forward, 7)
  gaze.lerp(scratch, ease)
  camera.lookAt(gaze)
  hud.status.position.set(at.x, 6.7, at.z)
  hud.status.quaternion.copy(camera.quaternion)
  hud.banner.position.set(at.x, 6.1, at.z).addScaledVector(forward, 2.5)
  hud.banner.quaternion.copy(camera.quaternion)
}

const instructions = ['Five lighthouses have gone dark.', 'Carry the flame out before it dies.', 'W A S D sail    Space or click throw ember', 'Press Space to cast off']
const clock = new THREE.Timer()
reset()
placeCamera(1)

renderer.setAnimationLoop(() => {
  clock.update()
  const dt = Math.min(clock.getDelta(), 0.05)
  game.time += dt
  game.settle = game.phase === 'won' || game.phase === 'lost' ? game.settle + dt : 0
  game.reload -= dt
  let steer = 0
  if (game.phase === 'playing') {
    steer = sail(dt)
    drift(dt)
    flyEmbers(dt)
    if (game.phase === 'playing' && game.flame <= 0) { game.flame = 0; finish('lost') }
  } else game.speed *= Math.exp(-dt)

  const dawnGoal = game.phase === 'won' ? 1 : game.lit / beacons.length * 0.7
  game.dawn += (dawnGoal - game.dawn) * (1 - Math.exp(-0.8 * dt))
  boat.update(dt, game.time, { speed: game.speed, steer, flame: game.flame / 100, wave: waveHeight })
  isles.forEach(isle => isle.update(game.time))
  sea.update(game.time, boat.root.position, game.flame / 100, game.dawn)
  scene.fog.color.copy(sea.horizon)
  skyLight.intensity = 2.1 + game.dawn * 0.9
  placeCamera(1 - Math.exp(-3.2 * dt))

  // Point at the nearest unlit beacon, or at the Hearth when the flame runs low.
  const dark = beacons.filter(b => !b.lit).sort((a, b) =>
    Math.hypot(a.x - boat.root.position.x, a.z - boat.root.position.z) - Math.hypot(b.x - boat.root.position.x, b.z - boat.root.position.z))
  const goal = game.flame < 25 ? isles[0] : dark[0]
  needle.visible = game.phase === 'playing' && Boolean(goal)
  if (goal) {
    needle.position.copy(boat.root.position).setY(5.5 + Math.sin(game.time * 4) * 0.1)
    needle.lookAt(2 * needle.position.x - goal.x, needle.position.y, 2 * needle.position.z - goal.z)
    noteLeft -= dt
    const range = Math.hypot(goal.x - boat.root.position.x, goal.z - boat.root.position.z)
    if (noteLeft <= 0) note = goal.beacon && range < 24 ? 'In range: throw an ember' : `${goal.name}  ${Math.round(range)} m`
  }
  hud.status.visible = game.phase === 'playing'
  hud.showStatus(game.flame, game.lit, beacons.length, note)
  if (game.phase === 'ready') hud.showBanner('Ember Isles', instructions)
  else if (game.phase === 'won') hud.showBanner('Dawn returns', ['All five beacons are burning.', `${Math.round(game.flame)} flame left`, 'Press Space to sail again'])
  else if (game.phase === 'lost') hud.showBanner('The flame went out', [`${game.lit} of ${beacons.length} beacons lit`, 'Drifting sparks and the Hearth refill it.', 'Press Space to try again'])
  else hud.showBanner('')
  renderer.render(scene, camera)
})
