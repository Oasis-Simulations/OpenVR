import {
  AdditiveBlending, BoxGeometry, BufferAttribute, Color, ConeGeometry, CylinderGeometry, DoubleSide, Fog, Group, HemisphereLight,
  InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, OctahedronGeometry, PerspectiveCamera,
  PlaneGeometry, PointLight, Scene, SphereGeometry, TorusGeometry, Vector2, Vector3, WebGLRenderer,
} from './three/three.module.min.js'
import { card, floorTexture, moonTexture, paintingTexture, wallTexture } from './art.js'

// # wall, o column, 1-4 relics, P start, X way out.
const PLAN = [
  '###############',
  '#1...#...#...2#',
  '#..o.......o..#',
  '#....#...#....#',
  '###.###.###.###',
  '#.............#',
  '#..o..o.o..o..#',
  '#.............#',
  '###.###.###.###',
  '#....#...#....#',
  '#3.o.......o.4#',
  '#....#.P.#....#',
  '#######X#######',
]
const CELL = 2.4, WALL_HEIGHT = 3.6
const at = (column, row) => new Vector3((column - 7) * CELL, 0, (row - 6) * CELL)
const tile = (x, z) => PLAN[Math.round(z / CELL + 6)]?.[Math.round(x / CELL + 7)] ?? '#'

const canvas = document.getElementById('museum')
const renderer = new WebGLRenderer({ canvas, antialias: true })
const scene = new Scene()
const camera = new PerspectiveCamera(72, 1, 0.05, 60)
camera.rotation.order = 'YXZ'
scene.background = new Color(0x060914)
scene.fog = new Fog(0x060914, 9, 34)
scene.add(new HemisphereLight(0x9ab4ff, 0x3a2c22, 1.5))
const torch = new PointLight(0xffc98a, 14, 11, 1.6)
scene.add(torch)

// ---- Building ----
const walls = [], columns = [], relicSpots = []
let start, exit
PLAN.forEach((row, r) => [...row].forEach((mark, c) => {
  if (mark === '#') walls.push(at(c, r))
  if (mark === 'o') columns.push(at(c, r))
  if (mark === 'P') start = at(c, r)
  if (mark === 'X') exit = at(c, r)
  if (mark > '0' && mark < '5') relicSpots[mark - 1] = at(c, r)
}))

function repeat(geometry, material, spots, y) {
  const mesh = new InstancedMesh(geometry, material, spots.length)
  spots.forEach((spot, i) => mesh.setMatrixAt(i, new Matrix4().makeTranslation(spot.x, y, spot.z)))
  scene.add(mesh)
}
repeat(new BoxGeometry(CELL, WALL_HEIGHT, CELL), new MeshLambertMaterial({ map: wallTexture() }), walls, WALL_HEIGHT / 2)
const stone = new MeshLambertMaterial({ color: 0xb9bccb })
const brass = new MeshLambertMaterial({ color: 0xd6a552, emissive: 0x2c1d08 })
repeat(new CylinderGeometry(0.42, 0.48, WALL_HEIGHT, 14), stone, columns, WALL_HEIGHT / 2)
repeat(new CylinderGeometry(0.62, 0.66, 0.3, 14), brass, columns, 0.15)
repeat(new CylinderGeometry(0.66, 0.5, 0.35, 14), brass, columns, WALL_HEIGHT - 0.17)

const size = new Vector2(PLAN[0].length * CELL, PLAN.length * CELL)
const tiles = floorTexture()
tiles.repeat.set(PLAN[0].length, PLAN.length)
const floor = new Mesh(new PlaneGeometry(size.x, size.y), new MeshLambertMaterial({ map: tiles }))
floor.rotation.x = -Math.PI / 2
const ceiling = new Mesh(new PlaneGeometry(size.x, size.y), new MeshBasicMaterial({ color: 0x0e1730 }))
ceiling.rotation.x = Math.PI / 2
ceiling.position.y = WALL_HEIGHT
scene.add(floor, ceiling)

const moonlight = new MeshBasicMaterial({ map: moonTexture(), transparent: true, blending: AdditiveBlending, opacity: 0.42, depthWrite: false })
for (const [c, r] of [[2, 6], [7, 6], [12, 6], [7, 2], [7, 10], [3, 1.5], [11, 9.5]]) {
  const patch = new Mesh(new PlaneGeometry(1.9, 3.8), moonlight)
  patch.position.copy(at(c, r)).setY(0.012)
  patch.rotation.set(-Math.PI / 2, 0, 0.3)
  scene.add(patch)
}

// Paintings share an atlas. Each entry: column, row, facing in quarter turns, picture.
const gallery = new MeshLambertMaterial({ map: paintingTexture(), emissive: 0x221d18 })
const hangings = [[3, 0, 0, 0], [7, 0, 0, 1], [11, 0, 0, 2], [0, 6, 1, 3], [14, 6, 3, 0], [1, 4, 0, 2], [5, 4, 0, 0], [9, 4, 0, 3], [13, 4, 0, 1], [1, 8, 2, 1], [5, 8, 2, 3], [9, 8, 2, 2], [13, 8, 2, 0], [3, 12, 2, 1], [11, 12, 2, 3], [0, 2, 1, 1], [14, 2, 3, 3]]
for (const [c, r, facing, picture] of hangings) {
  const shape = new PlaneGeometry(1.35, 1.35), uv = shape.attributes.uv
  for (let i = 0; i < 4; i++) uv.setXY(i, (uv.getX(i) + picture % 2) / 2, (uv.getY(i) + (picture < 2 ? 1 : 0)) / 2)
  const work = new Mesh(shape, gallery)
  work.rotation.y = facing * Math.PI / 2
  work.position.copy(at(c, r)).setY(2.15).add(new Vector3(0, 0, CELL / 2 + 0.03).applyAxisAngle(new Vector3(0, 1, 0), work.rotation.y))
  scene.add(work)
}

// The vault door lifts once the last relic is taken.
const door = new Mesh(new BoxGeometry(CELL, WALL_HEIGHT, 0.3), new MeshLambertMaterial({ color: 0x7c3f34, emissive: 0x240c08 }))
door.position.copy(exit).setY(WALL_HEIGHT / 2)
const doorway = new Mesh(new PlaneGeometry(CELL * 0.92, WALL_HEIGHT * 0.9), new MeshBasicMaterial({ color: 0x9fe8c4 }))
doorway.position.copy(exit).setY(WALL_HEIGHT * 0.45).z += 0.5
doorway.rotation.y = Math.PI
scene.add(door, doorway)

// ---- Relics ----
const gold = new MeshLambertMaterial({ color: 0xffc95e, emissive: 0x7a4a10 })
const jade = new MeshLambertMaterial({ color: 0x6fe0b4, emissive: 0x135a44 })
const rose = new MeshLambertMaterial({ color: 0xff8f8f, emissive: 0x6a1c2c })
function buildRelic(kind) {
  const piece = new Group()
  if (kind === 0) { // crown
    const band = new Mesh(new TorusGeometry(0.17, 0.035, 8, 20), gold)
    band.rotation.x = Math.PI / 2
    piece.add(band)
    for (let i = 0; i < 6; i++) {
      const spike = new Mesh(new ConeGeometry(0.045, 0.2, 5), i % 2 ? gold : rose)
      spike.position.set(Math.cos(i * Math.PI / 3) * 0.17, 0.11, Math.sin(i * Math.PI / 3) * 0.17)
      piece.add(spike)
    }
  } else if (kind === 1) { // vase
    const profile = [[0, -0.2], [0.09, -0.2], [0.17, -0.02], [0.13, 0.12], [0.06, 0.18], [0.1, 0.26]].map(p => new Vector2(...p))
    piece.add(new Mesh(new LatheGeometry(profile, 16), jade))
  } else if (kind === 2) piece.add(new Mesh(new OctahedronGeometry(0.22), rose))
  else { // sun disc
    piece.add(new Mesh(new CylinderGeometry(0.15, 0.15, 0.05, 20).rotateX(Math.PI / 2), gold))
    for (let i = 0; i < 10; i++) {
      const ray = new Mesh(new BoxGeometry(0.03, 0.11, 0.03), gold)
      ray.position.set(Math.sin(i * Math.PI / 5) * 0.22, Math.cos(i * Math.PI / 5) * 0.22, 0)
      ray.rotation.z = -i * Math.PI / 5
      piece.add(ray)
    }
  }
  return piece
}
const spotCone = new MeshBasicMaterial({ color: 0xffdf9e, transparent: true, opacity: 0.09, blending: AdditiveBlending, depthWrite: false, side: DoubleSide })
const relics = relicSpots.map((spot, i) => {
  const pedestal = new Mesh(new BoxGeometry(0.62, 1.05, 0.62), stone)
  pedestal.position.copy(spot).setY(0.52)
  const trim = new Mesh(new BoxGeometry(0.72, 0.07, 0.72), brass)
  trim.position.copy(spot).setY(1.06)
  const shine = new Mesh(new ConeGeometry(0.75, WALL_HEIGHT - 1, 18, 1, true), spotCone)
  shine.position.copy(spot).setY(1 + (WALL_HEIGHT - 1) / 2)
  const piece = buildRelic(i)
  piece.position.copy(spot).setY(1.42)
  scene.add(pedestal, trim, shine, piece)
  return { piece, shine, spot, taken: false }
})

// ---- Sentries ----
const SIGHT = 9, HALF_ANGLE = 0.44
const beamShape = new ConeGeometry(Math.tan(HALF_ANGLE) * 6.5, 6.5, 20, 1, true).translate(0, -3.25, 0).rotateX(Math.PI / 2)
const beamFade = new Float32Array(beamShape.attributes.position.count * 3)
for (let i = 0; i < beamShape.attributes.position.count; i++) beamFade.fill(1 - Math.abs(beamShape.attributes.position.getZ(i)) / 6.6, i * 3, i * 3 + 3)
beamShape.setAttribute('color', new BufferAttribute(beamFade, 3))
const casing = new MeshLambertMaterial({ color: 0xe8ecf5, emissive: 0x20242e })
const routes = [
  [[1, 5], [13, 5], [13, 7], [1, 7]],
  [[2, 3], [4, 2], [10, 2], [12, 3], [10, 2], [7, 1], [4, 2]],
  [[12, 9], [10, 10], [4, 10], [2, 9], [4, 10], [10, 10]],
]
const sentries = routes.map((route, index) => {
  const body = new Group()
  body.add(new Mesh(new SphereGeometry(0.32, 18, 12), casing))
  const ring = new Mesh(new TorusGeometry(0.46, 0.04, 6, 24), brass)
  ring.rotation.x = Math.PI / 2
  const lens = new Mesh(new SphereGeometry(0.13, 12, 8), new MeshBasicMaterial({ color: 0x7fe9ff }))
  lens.position.z = -0.26
  const beam = new Mesh(beamShape, new MeshBasicMaterial({
    color: 0x7fe9ff, vertexColors: true, transparent: true, opacity: 0.4, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
  }))
  beam.position.z = -0.3
  beam.rotation.x = -0.14
  body.add(ring, lens, beam)
  scene.add(body)
  return { body, ring, lens, beam, index, route: route.map(([c, r]) => at(c, r)), leg: 0, facing: 0, sees: false }
})

// ---- Text ----
const ledgerCard = card(512, 256), noticeCard = card(1024, 560)
// Held low in the left hand: relic count, exposure and a hint.
const ledger = new Mesh(new PlaneGeometry(0.46, 0.23), new MeshBasicMaterial({ map: ledgerCard.texture, fog: false }))
const notice = new Mesh(new PlaneGeometry(2.4, 1.31), new MeshBasicMaterial({ map: noticeCard.texture, transparent: true, fog: false, depthTest: false }))
notice.renderOrder = 5
scene.add(ledger, notice)

function drawLedger(hint) {
  const exposure = Math.ceil(state.exposure * 20) / 20
  ledgerCard.write([state.held, exposure, hint].join('|'), (c, w, h) => {
    c.fillStyle = '#0f1830'; c.fillRect(0, 0, w, h)
    c.strokeStyle = '#d6a552'; c.lineWidth = 6; c.strokeRect(8, 8, w - 16, h - 16)
    c.textAlign = 'left'
    c.textBaseline = 'middle'
    c.font = "600 40px 'Gill Sans', 'Trebuchet MS', sans-serif"
    c.fillStyle = '#f3e4c2'
    c.fillText('RELICS', 34, 58)
    for (let i = 0; i < 4; i++) {
      c.save(); c.translate(262 + i * 60, 58); c.rotate(Math.PI / 4)
      c.fillStyle = i < state.held ? '#ffc95e' : '#2d3a5c'
      c.fillRect(-16, -16, 32, 32); c.restore()
    }
    c.fillStyle = '#f3e4c2'
    c.fillText('SEEN', 34, 126)
    c.fillStyle = '#2d3a5c'; c.fillRect(234, 108, 238, 36)
    c.fillStyle = exposure > 0.6 ? '#ff5d4d' : '#7fe9ff'; c.fillRect(234, 108, 238 * exposure, 36)
    c.fillStyle = '#ffc95e'
    c.fillText(hint, 34, 198, w - 68)
  })
}

const notices = {
  ready: ['NIGHT CURATOR', 'Four relics were swapped for forgeries. Take them back.', 'WASD walk     Mouse look     C crouch     E take', 'Stay out of the sentry beams. Click or press Space.'],
  lost: ['CAUGHT', 'A sentry held you in its beam too long.', 'Crouching halves how far they can see.', 'Press Space to slip back in.'],
  won: ['CLEAN EXIT', 'All four relics are safe.', '', 'Press Space for another night.'],
}
function drawNotice() {
  notice.visible = state.phase !== 'playing'
  if (!notice.visible) return
  noticeCard.write(state.phase + state.seconds.toFixed(0), (c, w, h) => {
    const [title, ...lines] = notices[state.phase]
    if (state.phase === 'won') lines[1] = `Time inside: ${state.seconds.toFixed(0)} seconds`
    c.clearRect(0, 0, w, h)
    c.fillStyle = '#0b1226ee'; c.fillRect(0, 0, w, h)
    c.strokeStyle = '#d6a552'; c.lineWidth = 5
    c.strokeRect(14, 14, w - 28, h - 28); c.strokeRect(26, 26, w - 52, h - 52)
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillStyle = '#ffc95e'
    c.font = "600 104px 'Gill Sans', 'Trebuchet MS', sans-serif"
    c.fillText(title, w / 2, 134, w - 120)
    c.fillStyle = '#f3e4c2'
    c.font = "38px 'Gill Sans', 'Trebuchet MS', sans-serif"
    lines.forEach((line, i) => c.fillText(line, w / 2, 262 + i * 88, w - 120))
  })
}

// ---- Rules ----
const state = { phase: 'ready', held: 0, exposure: 0, seconds: 0, crouched: false, yaw: 0, pitch: 0, height: 1.65, position: new Vector3(), relics, sentries, exit }
window.game = state
const pressed = {}

function restart(phase) {
  state.phase = phase
  state.held = state.exposure = state.seconds = state.yaw = state.pitch = 0
  state.position.copy(start)
  relics.forEach(relic => { relic.taken = false; relic.piece.visible = relic.shine.visible = true })
  sentries.forEach(sentry => {
    sentry.leg = 0
    sentry.body.position.copy(sentry.route[0]).setY(1.75)
    sentry.facing = Math.atan2(sentry.route[0].x - sentry.route[1].x, sentry.route[0].z - sentry.route[1].z)
  })
  door.position.y = WALL_HEIGHT / 2
}

const reachable = () => relics.find(relic => !relic.taken && Math.hypot(relic.spot.x - state.position.x, relic.spot.z - state.position.z) < 1.9)

function take() {
  if (state.phase !== 'playing') return restart('playing')
  const relic = reachable()
  if (!relic) return
  relic.taken = true
  relic.piece.visible = relic.shine.visible = false
  state.held++
}

function solid(x, z) {
  const radius = 0.32
  for (const dx of [-radius, radius]) for (const dz of [-radius, radius]) {
    const mark = tile(x + dx, z + dz)
    if (mark === '#' || (mark === 'X' && state.held < 4)) return true
  }
  return [...columns, ...relicSpots].some(spot => Math.hypot(spot.x - x, spot.z - z) < 0.82)
}

function clearView(from, to) {
  const distance = Math.hypot(to.x - from.x, to.z - from.z)
  for (let d = 0.3; d < distance; d += 0.3) {
    const x = from.x + (to.x - from.x) * d / distance, z = from.z + (to.z - from.z) * d / distance
    if (tile(x, z) === '#' || columns.some(spot => Math.hypot(spot.x - x, spot.z - z) < 0.45)) return false
  }
  return true
}

function walk(dt) {
  state.crouched = Boolean(pressed.KeyC || pressed.ShiftLeft || pressed.ControlLeft)
  if (pressed.ArrowLeft) state.yaw += 1.9 * dt
  if (pressed.ArrowRight) state.yaw -= 1.9 * dt
  const ahead = (pressed.KeyW || pressed.ArrowUp ? 1 : 0) - (pressed.KeyS || pressed.ArrowDown ? 1 : 0)
  const aside = (pressed.KeyD ? 1 : 0) - (pressed.KeyA ? 1 : 0)
  const step = (state.crouched ? 1.6 : 3.1) * dt / Math.max(1, Math.hypot(ahead, aside))
  const sin = Math.sin(state.yaw), cos = Math.cos(state.yaw)
  const x = state.position.x + (cos * aside - sin * ahead) * step
  const z = state.position.z + (-sin * aside - cos * ahead) * step
  // Separate axes let you slide along a wall.
  if (!solid(x, state.position.z)) state.position.x = x
  if (!solid(state.position.x, z)) state.position.z = z
}

function patrol(dt) {
  let worst = 0
  for (const sentry of sentries) {
    const place = sentry.body.position
    const dx = state.position.x - place.x, dz = state.position.z - place.z
    const distance = Math.hypot(dx, dz)
    const offset = Math.atan2(-dx, -dz) - sentry.facing
    const off = Math.abs(Math.atan2(Math.sin(offset), Math.cos(offset)))
    const range = state.crouched ? SIGHT * 0.5 : SIGHT
    sentry.sees = state.phase === 'playing' && distance < range && off < HALF_ANGLE && clearView(place, state.position)
    if (sentry.sees) worst = Math.max(worst, 0.55 + 1.2 * (1 - distance / range))

    const goal = sentry.sees ? state.position : sentry.route[sentry.leg]
    const wanted = Math.atan2(place.x - goal.x, place.z - goal.z)
    const turn = Math.atan2(Math.sin(wanted - sentry.facing), Math.cos(wanted - sentry.facing))
    sentry.facing += Math.sign(turn) * Math.min(Math.abs(turn), 1.9 * dt)
    if (!sentry.sees && Math.abs(turn) < 0.2) {
      const left = Math.hypot(goal.x - place.x, goal.z - place.z), step = Math.min(left, 1.8 * dt)
      if (left < 0.1) sentry.leg = (sentry.leg + 1) % sentry.route.length
      else { place.x += (goal.x - place.x) / left * step; place.z += (goal.z - place.z) / left * step }
    }
    place.y = 1.75 + Math.sin(state.clock * 2 + sentry.index * 2) * 0.07
    sentry.body.rotation.y = sentry.facing
    sentry.ring.rotation.z += dt
    const alarm = sentry.sees ? 0xff5d4d : 0x7fe9ff
    sentry.lens.material.color.setHex(alarm)
    sentry.beam.material.color.setHex(alarm)
  }
  state.exposure = Math.max(0, state.exposure + (worst || -0.3) * dt)
  if (state.exposure >= 1) { state.exposure = 1; state.phase = 'lost' }
}

// ---- Input ----
canvas.addEventListener('mousedown', event => {
  if (event.button !== 0) return
  if (document.pointerLockElement !== canvas) canvas.requestPointerLock?.()
  take()
})
document.addEventListener('mousemove', event => {
  if (document.pointerLockElement !== canvas) return
  state.yaw -= event.movementX * 0.0023
  state.pitch = Math.max(-1.2, Math.min(1.2, state.pitch - event.movementY * 0.0023))
})
window.addEventListener('keydown', event => {
  if (!event.repeat) {
    if (event.code === 'KeyE') take()
    if (event.code === 'Space' && state.phase !== 'playing') restart('playing')
    if (event.code === 'KeyR') restart('playing')
  }
  if (['Space', 'ArrowUp', 'ArrowDown'].includes(event.code)) event.preventDefault()
  pressed[event.code] = true
})
window.addEventListener('keyup', event => { pressed[event.code] = false })
window.addEventListener('blur', () => { for (const code in pressed) pressed[code] = false })
function fit() {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(window.innerWidth, window.innerHeight, false)
  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
}
window.addEventListener('resize', fit)

// ---- Loop ----
let previous = performance.now()
state.clock = 0
restart('ready')
fit()

function frame(now) {
  requestAnimationFrame(frame)
  const dt = Math.min((now - previous) / 1000, 0.05)
  previous = now
  state.clock += dt
  if (state.phase === 'playing') {
    state.seconds += dt
    walk(dt)
    if (state.held === 4 && Math.hypot(exit.x - state.position.x, exit.z - state.position.z) < 1.2) state.phase = 'won'
  }
  patrol(state.phase === 'lost' ? 0 : dt)
  if (state.held === 4) door.position.y = Math.min(WALL_HEIGHT * 1.45, door.position.y + dt * 2.5)
  for (const relic of relics) {
    relic.piece.rotation.y += dt * 0.8
    relic.piece.position.y = 1.42 + Math.sin(state.clock * 1.8 + relic.spot.x) * 0.04
  }

  state.height += ((state.crouched ? 1.05 : 1.65) - state.height) * Math.min(1, dt * 9)
  camera.position.set(state.position.x, state.height, state.position.z)
  camera.rotation.set(state.pitch, state.yaw, 0)
  camera.updateMatrixWorld()
  torch.position.copy(camera.position)
  ledger.position.set(-0.34, -0.33, -0.85).applyMatrix4(camera.matrixWorld)
  ledger.quaternion.copy(camera.quaternion)
  ledger.rotateX(-0.35)
  ledger.rotateY(0.2)
  notice.position.set(0, 0, -2.2).applyMatrix4(camera.matrixWorld)
  notice.quaternion.copy(camera.quaternion)
  drawLedger(state.held === 4 ? 'Leave by the south door' : reachable() ? 'Press E to take it' : state.crouched ? 'Crouched' : 'Find the lit pedestals')
  drawNotice()
  ledger.visible = !notice.visible
  renderer.render(scene, camera)
}
requestAnimationFrame(frame)
