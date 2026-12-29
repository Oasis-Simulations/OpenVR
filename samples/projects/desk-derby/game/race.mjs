import {
  BoxGeometry, CanvasTexture, Color, CylinderGeometry, Mesh, MeshBasicMaterial, OctahedronGeometry, PerspectiveCamera, PlaneGeometry, Scene,
  SRGBColorSpace, Vector3, WebGLRenderer,
} from '../libs/three/three.module.min.js'
import { block, buildDesk, solids } from './desk.mjs'
import { buildKart } from './kart.mjs'
import { buildTrack, HALF_WIDTH, length, line, locate, SAMPLES, wrap } from './track.mjs'

const LAPS = 2, QUALIFY = 2
const STEP = length / SAMPLES

const scene = new Scene()
const camera = new PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 320)
const renderer = new WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.setSize(innerWidth, innerHeight)
document.body.append(renderer.domElement)
buildDesk(scene)
buildTrack(scene)

// Start gantry built from two matchsticks and a paper banner.
function canvasPlane(width, height, pixels, overlay) {
  const canvas = Object.assign(document.createElement('canvas'), { width: pixels, height: Math.round(pixels * height / width) })
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 4
  const mesh = new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({ map, transparent: true, fog: false, depthTest: !overlay, side: 2 }))
  mesh.renderOrder = overlay ? 6 : 0
  scene.add(mesh)
  let text
  return Object.assign(mesh, {
    draw(key, paint) {
      if (key === text) return
      text = key
      const g = canvas.getContext('2d')
      g.clearRect(0, 0, canvas.width, canvas.height)
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      paint(g, canvas.width, canvas.height)
      map.needsUpdate = true
    },
  })
}
const type = size => `800 ${size}px 'Arial Rounded MT Bold', 'Trebuchet MS', sans-serif`
const gate = line[0], across = Math.atan2(-gate.dx, -gate.dz)
for (const side of [-1, 1]) {
  const x = gate.x - gate.dz * side * (HALF_WIDTH + 0.9), z = gate.z + gate.dx * side * (HALF_WIDTH + 0.9)
  block(scene, new CylinderGeometry(0.2, 0.2, 5.4, 8), 0xf0cda0, x, 2.7, z)
  block(scene, new BoxGeometry(0.62, 0.7, 0.62), 0xd8573f, x, 5.6, z)
}
const banner = canvasPlane(9, 1.3, 1024)
banner.position.set(gate.x, 4.6, gate.z)
banner.rotation.y = across
banner.draw('gate', (g, w, h) => {
  g.fillStyle = '#fff5e6'; g.fillRect(0, 0, w, h)
  g.fillStyle = '#29262e'
  for (let i = 0; i < 32; i++) for (let k = 0; k < 2; k++) if ((i + k) % 2) { g.fillRect(i * 32, k * 16, 32, 16); g.fillRect(i * 32, h - 32 + k * 16, 32, 16) }
  g.font = type(76); g.fillText('DESK DERBY', w / 2, h / 2 + 4)
})

const player = { kart: buildKart(scene, 0xe2473b, 0xfff5e6), name: 'You' }
const rivals = [
  { kart: buildKart(scene, 0x2f8fc4, 0xffd23f), name: 'Bluebell', pace: 15, lane: -1.7 },
  { kart: buildKart(scene, 0x4fa35a, 0xfff5e6), name: 'Mossy', pace: 14.4, lane: 1.8 },
  { kart: buildKart(scene, 0x8a5fb0, 0xf2a03c), name: 'Plum', pace: 13.6, lane: 0 },
]
const racers = [player, ...rivals]

const starColor = new MeshBasicMaterial({ color: 0xffd23f })
const stars = Array.from({ length: 10 }, (_, i) => {
  const p = line[wrap(38 + i * 46)], side = [0, 2, -2][i % 3]
  const mesh = new Mesh(new OctahedronGeometry(0.5), starColor)
  mesh.position.set(p.x - p.dz * side, 1, p.z + p.dx * side)
  scene.add(mesh)
  return { mesh, wait: 0 }
})

const race = { phase: 'ready', countdown: 0, clock: 0, time: 0, ended: 0, boosts: 1, boosting: 0, place: 4, player, rivals, line, laps: LAPS }
window.game = race
const down = new Set()
const heading = new Vector3(), goal = new Vector3(), aim = new Vector3()

function grid() {
  racers.forEach((racer, i) => {
    const slot = wrap(-4 - i * 4), p = line[slot], side = i % 2 ? -1.6 : 1.6
    Object.assign(racer, { x: p.x - p.dz * side, z: p.z + p.dx * side, yaw: Math.atan2(-p.dx, -p.dz), speed: 0, steer: 0, index: slot, lap: -1, finished: 0, vx: 0, vz: 0 })
  })
  stars.forEach(star => { star.wait = 0 })
}

function start() {
  grid()
  Object.assign(race, { phase: 'countdown', countdown: 3, time: 0, boosts: 1, boosting: 0, place: 4 })
}

function press() {
  if (race.phase === 'racing') {
    if (race.boosts > 0 && race.boosting <= 0) { race.boosts--; race.boosting = 1.5 }
  } else if (race.phase === 'ready' || race.ended > 1) start()
}

addEventListener('keydown', e => {
  if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault()
  if (e.repeat) return
  down.add(e.code)
  if (e.code === 'Space') press()
  if (e.code === 'KeyR') start()
})
addEventListener('keyup', e => down.delete(e.code))
addEventListener('blur', () => down.clear())
renderer.domElement.addEventListener('click', press)
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
})

const progress = racer => racer.lap * SAMPLES + racer.index

function follow(racer) {
  const { index, side } = locate(racer.x, racer.z, racer.index)
  if (index - racer.index < -SAMPLES / 2) racer.lap++
  else if (index - racer.index > SAMPLES / 2) racer.lap--
  racer.index = index
  racer.side = side
}

function drive(dt) {
  const has = (...codes) => codes.some(code => down.has(code)) ? 1 : 0
  const gas = has('KeyW', 'ArrowUp'), brake = has('KeyS', 'ArrowDown')
  const turn = has('KeyA', 'ArrowLeft') - has('KeyD', 'ArrowRight')
  race.boosting -= dt
  const rough = Math.abs(player.side) > HALF_WIDTH + 0.5
  const top = race.boosting > 0 ? 24 : rough ? 7.5 : 16.5
  const wanted = race.boosting > 0 ? top : gas ? top : brake ? -5 : 0
  const pull = race.boosting > 0 ? 4 : brake && player.speed > 0 ? 2.6 : player.speed > top ? 2 : gas ? 1.1 : 0.7
  player.speed += (wanted - player.speed) * (1 - Math.exp(-pull * dt))
  player.steer += (turn - player.steer) * (1 - Math.exp(-9 * dt))
  const bite = Math.min(1, Math.abs(player.speed) / 5) * Math.sign(player.speed || 1)
  player.yaw += player.steer * bite * (2.35 - Math.min(0.7, Math.abs(player.speed) * 0.035)) * dt
  // Velocity trails the nose a little, which gives the tail its slide.
  const grip = 1 - Math.exp(-(rough ? 4 : 7) * dt)
  player.vx += (-Math.sin(player.yaw) * player.speed - player.vx) * grip
  player.vz += (-Math.cos(player.yaw) * player.speed - player.vz) * grip
  player.x += player.vx * dt
  player.z += player.vz * dt
  player.x = Math.max(-64, Math.min(58, player.x))
  player.z = Math.max(-51, Math.min(41, player.z))
  for (const [x, z, r] of solids) {
    const dx = player.x - x, dz = player.z - z, d = Math.hypot(dx, dz)
    if (d < r + 0.8) { player.x = x + dx / d * (r + 0.8); player.z = z + dz / d * (r + 0.8); player.speed *= 0.9 }
  }
  follow(player)
}

function chase(rival, dt) {
  // Aim along the lane a few metres ahead, easing off for bends.
  const reach = 9, p = line[wrap(rival.index + reach)], far = line[wrap(rival.index + 26)]
  const tx = p.x - p.dz * rival.lane, tz = p.z + p.dx * rival.lane
  const want = Math.atan2(rival.x - tx, rival.z - tz)
  const turn = Math.atan2(Math.sin(want - rival.yaw), Math.cos(want - rival.yaw))
  rival.steer += (Math.max(-1, Math.min(1, turn * 3)) - rival.steer) * Math.min(1, dt * 8)
  rival.yaw += Math.max(-2.6 * dt, Math.min(2.6 * dt, turn))
  const here = line[rival.index], bend = 1 - Math.max(0, here.dx * far.dx + here.dz * far.dz)
  // Mild catch-up both ways keeps the pack together without handing out wins.
  const gap = Math.max(-1, Math.min(1, (progress(player) - progress(rival)) / 90))
  const top = (rival.pace - bend * 3.4) * (1 + gap * 0.13)
  rival.speed += (top - rival.speed) * (1 - Math.exp(-1.1 * dt))
  rival.x -= Math.sin(rival.yaw) * rival.speed * dt
  rival.z -= Math.cos(rival.yaw) * rival.speed * dt
  follow(rival)
}

function bump() {
  for (let i = 0; i < racers.length; i++) for (let k = i + 1; k < racers.length; k++) {
    const a = racers[i], b = racers[k], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 0.01
    if (d > 1.55) continue
    const push = (1.55 - d) / 2 / d
    a.x -= dx * push; a.z -= dz * push
    b.x += dx * push; b.z += dz * push
  }
}

function step(dt) {
  if (race.phase === 'countdown') {
    race.countdown -= dt
    if (race.countdown <= 0) race.phase = 'racing'
    return
  }
  const live = race.phase === 'racing'
  if (live) {
    race.time += dt
    drive(dt)
  } else player.speed *= Math.exp(-1.5 * dt)
  if (race.phase !== 'ready') { rivals.forEach(rival => chase(rival, dt)); bump() }
  if (!live) return
  for (const star of stars) {
    star.wait -= dt
    if (star.wait <= 0 && race.boosts < 3 && Math.hypot(star.mesh.position.x - player.x, star.mesh.position.z - player.z) < 1.6) { star.wait = 8; race.boosts++ }
  }
  race.place = 1 + rivals.filter(rival => progress(rival) > progress(player)).length
  if (player.lap >= LAPS) {
    race.phase = race.place <= QUALIFY ? 'won' : 'lost'
    race.ended = 0
  }
}

const status = canvasPlane(5.2, 1.18, 1024, true), poster = canvasPlane(7, 3.7, 1024, true)
const ordinal = ['', '1st', '2nd', '3rd', '4th']
function card(g, w, h) {
  g.fillStyle = '#29262ee6'; g.beginPath(); g.roundRect(4, 4, w - 8, h - 8, 44); g.fill()
}

function signs() {
  const racing = race.phase === 'racing' || race.phase === 'countdown'
  status.visible = racing
  poster.visible = !racing
  status.position.set(player.x, 3.5, player.z)
  status.quaternion.copy(camera.quaternion)
  poster.position.set(player.x, 3.6, player.z)
  poster.quaternion.copy(camera.quaternion)
  if (racing) {
    const lap = Math.min(LAPS, Math.max(1, player.lap + 1)), count = race.phase === 'countdown' ? Math.ceil(race.countdown) : 0
    status.draw([race.place, lap, race.boosts, count, race.time < 1].join(), (g, w, h) => {
      card(g, w, h)
      if (count || race.time < 1) {
        g.fillStyle = count ? '#ffd23f' : '#7be08a'; g.font = type(170)
        return g.fillText(count || 'GO', w / 2, h / 2 + 8)
      }
      g.fillStyle = race.place <= QUALIFY ? '#ffd23f' : '#ff8d7d'; g.font = type(150); g.fillText(ordinal[race.place], 190, h / 2 + 8)
      g.fillStyle = '#fff5e6'; g.font = type(84); g.fillText(`Lap ${lap}/${LAPS}`, 560, h / 2 + 4)
      for (let i = 0; i < 3; i++) {
        g.save(); g.translate(800 + i * 74, h / 2); g.rotate(Math.PI / 4)
        g.fillStyle = i < race.boosts ? '#ffd23f' : '#ffffff22'; g.fillRect(-22, -22, 44, 44); g.restore()
      }
    })
  } else poster.draw(race.phase, (g, w, h) => {
    card(g, w, h)
    const [title, ...rest] = {
      ready: ['Desk Derby', 'Two laps. Finish in the top two.', 'W/S gas and brake     A/D steer', 'Grab gold, then Space or click to boost', 'Press Space to line up'],
      won: [race.place === 1 ? 'First place!' : 'Second place!', `Finished in ${race.time.toFixed(1)} seconds`, '', '', 'Press Space to race again'],
      lost: [ordinal[race.place] + ' place', 'Only the top two make the shelf.', 'Save a boost for the long back straight.', '', 'Press Space to try again'],
    }[race.phase]
    g.fillStyle = '#ffd23f'; g.font = type(120); g.fillText(title, w / 2, 118, w - 80)
    g.fillStyle = '#fff5e6'; g.font = type(46)
    rest.forEach((text, i) => g.fillText(text, w / 2, 248 + i * 76, w - 80))
  })
}

grid()
let last = performance.now(), snap = true
function loop() {
  const now = performance.now(), dt = Math.min((now - last) / 1000, 0.05)
  last = now
  race.clock += dt
  race.ended += dt
  step(dt)
  for (const racer of racers) {
    racer.kart.root.position.set(racer.x, 0.04, racer.z)
    racer.kart.root.rotation.y = racer.yaw
    racer.kart.pose(dt, Math.abs(racer.speed), racer.steer, race.clock)
  }
  for (const star of stars) {
    star.mesh.visible = star.wait <= 0
    star.mesh.rotation.y = race.clock * 2.4
  }
  const ease = snap ? 1 : 1 - Math.exp(-5.5 * dt)
  snap = false
  heading.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw))
  goal.set(player.x, 3.7, player.z).addScaledVector(heading, -7.2)
  camera.position.lerp(goal, ease)
  goal.set(player.x, 1.5, player.z).addScaledVector(heading, 5)
  aim.lerp(goal, ease)
  camera.lookAt(aim)
  signs()
  renderer.render(scene, camera)
  requestAnimationFrame(loop)
}
loop()
