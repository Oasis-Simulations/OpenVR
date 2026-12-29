import * as THREE from './lib/three.module.min.js'
import { cabbage, frostbell, scenery, snail, thornbloom, tinted } from './models.js'
import { along, CELL, COLUMNS, FLOWERS, LIVES, PATH_LENGTH, road, ROWS, SNAILS, spot, WAVES } from './rules.js'

const container = document.querySelector('#game')
const renderer = new THREE.WebGLRenderer({ antialias: true })
container.append(renderer.domElement)
const scene = new THREE.Scene()
scene.background = new THREE.Color(0xcfeedd)
scene.fog = new THREE.Fog(0xcfeedd, 20, 46)
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 80)
camera.position.set(0, 9.4, 10.6)
camera.lookAt(0, 0.1, -0.4)

scene.add(new THREE.HemisphereLight(0xffffff, 0x9fc48a, 2.2))
const sun = new THREE.DirectionalLight(0xfff0cf, 1.8)
sun.position.set(-6, 12, 5)
scene.add(sun)

// The bed: mown grass with a sandy path, painted once.
const bed = document.createElement('canvas')
bed.width = COLUMNS * 64
bed.height = ROWS * 64
const ink = bed.getContext('2d')
for (let c = 0; c < COLUMNS; c++) for (let r = 0; r < ROWS; r++) {
  ink.fillStyle = (c + r) % 2 ? '#93d06f' : '#86c665'
  ink.fillRect(c * 64, r * 64, 64, 64)
}
for (const [width, color] of [[62, '#c99b62'], [50, '#f0cf95']]) {
  ink.strokeStyle = color
  ink.lineWidth = width
  ink.lineJoin = ink.lineCap = 'round'
  ink.beginPath()
  for (let d = 0; d <= PATH_LENGTH; d += 0.1) {
    const p = along(d)
    ink.lineTo((p.x / CELL + COLUMNS / 2) * 64, (p.z / CELL + ROWS / 2) * 64)
  }
  ink.stroke()
}
for (let i = 0; i < 160; i++) {
  ink.fillStyle = ['#ffffff', '#ffe27a', '#6fb554', '#6fb554'][i % 4]
  const c = i * 53 % COLUMNS, r = i * 31 % ROWS
  if (road.has(c + ',' + r)) continue
  ink.beginPath()
  ink.arc(c * 64 + i * 17 % 60, r * 64 + i * 41 % 60, i % 4 < 2 ? 2.5 : 4, 0, 7)
  ink.fill()
}
const lawnTexture = new THREE.CanvasTexture(bed)
lawnTexture.colorSpace = THREE.SRGBColorSpace
lawnTexture.anisotropy = 4
const lawn = new THREE.Mesh(new THREE.PlaneGeometry(COLUMNS * CELL, ROWS * CELL), new THREE.MeshLambertMaterial({ map: lawnTexture }))
lawn.rotation.x = -Math.PI / 2
const meadow = new THREE.Mesh(new THREE.CircleGeometry(44, 40), new THREE.MeshLambertMaterial({ color: 0xa9d98c }))
meadow.rotation.x = -Math.PI / 2
meadow.position.y = -0.2
scene.add(lawn, meadow, scenery(COLUMNS, ROWS, CELL))

const shapes = {
  thornbloom: thornbloom(), frostbell: frostbell(), cabbage: cabbage(),
  garden: snail(0xc9703f, 0xf0b070, false), racer: snail(0x4a9fd8, 0xffe27a, false), spiked: snail(0x7a4f9f, 0xc99be0, true),
}
const cabbages = Array.from({ length: LIVES }, (_, i) => {
  const mesh = new THREE.Mesh(shapes.cabbage, tinted)
  mesh.position.set(COLUMNS * CELL / 2 + 0.85 + i % 2 * 0.5, -0.05, -3.1 + (i >> 1) * 0.55)
  scene.add(mesh)
  return mesh
})

// The trowel: a tile marker, a ghost flower and a range ring.
const marker = new THREE.Mesh(new THREE.RingGeometry(CELL * 0.52, CELL * 0.64, 4, 1, Math.PI / 4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95 }))
marker.position.y = 0.04
const reach = new THREE.Mesh(new THREE.RingGeometry(0.975, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 }))
const ghostMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.55 })
const ghost = new THREE.Mesh(shapes.thornbloom, ghostMaterial)
scene.add(marker, reach, ghost)

const thornMaterial = new THREE.MeshBasicMaterial({ color: 0x8a3f1c })
const thornShape = new THREE.ConeGeometry(0.05, 0.28, 6).rotateX(-Math.PI / 2)
const pulseShape = new THREE.RingGeometry(0.9, 1, 36).rotateX(-Math.PI / 2)

class Sign {
  constructor(width, height, pixels) {
    this.canvas = document.createElement('canvas')
    this.canvas.width = pixels
    this.canvas.height = Math.round(pixels * height / width)
    this.texture = new THREE.CanvasTexture(this.canvas)
    this.texture.colorSpace = THREE.SRGBColorSpace
    this.texture.anisotropy = 4
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, fog: false }))
    scene.add(this.mesh)
  }
  update(key, draw) {
    if (key === this.key) return
    this.key = key
    const c = this.canvas.getContext('2d'), { width, height } = this.canvas
    c.clearRect(0, 0, width, height)
    c.fillStyle = '#7a4a2b'
    c.beginPath(); c.roundRect(0, 0, width, height, 34); c.fill()
    c.fillStyle = '#fff6df'
    c.beginPath(); c.roundRect(14, 14, width - 28, height - 28, 24); c.fill()
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    draw(c, width, height)
    this.texture.needsUpdate = true
  }
}
const lettering = (size, weight = 700) => `${weight} ${size}px 'Chalkboard SE', 'Comic Neue', 'Trebuchet MS', sans-serif`
const board = new Sign(11.4, 1.5, 1536)
board.mesh.position.set(0, 1.35, -ROWS * CELL / 2 - 1.05)
board.mesh.rotation.x = -0.45
const card = new Sign(7.6, 4.1, 1024)
card.mesh.position.set(0, 3.7, 1.6)
card.mesh.quaternion.copy(camera.quaternion)

const game = {
  phase: 'ready', nectar: 0, lives: LIVES, wave: 0, next: 0, wait: 0, kind: 'thornbloom', column: 5, row: 4, clock: 0, ended: 0, note: '', noteLeft: 0,
  flowers: [], snails: [], thorns: [], pulses: [], WAVES, FLOWERS, road, camera, spot,
}
window.game = game

function discard(list) {
  for (const { mesh } of list) scene.remove(mesh)
  list.length = 0
}
function begin() {
  for (const list of [game.flowers, game.snails, game.thorns, game.pulses]) discard(list)
  Object.assign(game, { phase: 'playing', nectar: 100, lives: LIVES, wave: 0, next: 0, wait: 6, ended: 0, column: 5, row: 4 })
}
function tell(text) { game.note = text; game.noteLeft = 1.8 }

function plant() {
  if (game.phase !== 'playing') {
    if (game.phase === 'ready' || game.ended > 0.8) begin()
    return
  }
  const { column, row } = game, here = game.flowers.find(f => f.column === column && f.row === row)
  const flower = FLOWERS[here ? here.kind : game.kind]
  if (road.has(column + ',' + row)) return tell('Not on the path')
  if (here?.level === 3) return tell('Already in full bloom')
  if (game.nectar < flower.cost) return tell('Not enough nectar')
  game.nectar -= flower.cost
  if (here) {
    here.level++
    here.pop = 0
    return
  }
  const mesh = new THREE.Mesh(shapes[game.kind], tinted), at = spot(column, row)
  mesh.position.set(at.x, 0, at.z)
  scene.add(mesh)
  game.flowers.push({ mesh, kind: game.kind, column, row, level: 1, ready: 0.3, pop: 0, ...at })
}

function move(dx, dy) {
  game.column = THREE.MathUtils.clamp(game.column + dx, 0, COLUMNS - 1)
  game.row = THREE.MathUtils.clamp(game.row + dy, 0, ROWS - 1)
}

// ---- Input ----
const STEPS = { KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] }
const holding = new Map()
addEventListener('keydown', event => {
  if (event.code === 'Space' || STEPS[event.code]) event.preventDefault()
  if (event.repeat) return
  if (STEPS[event.code]) { move(...STEPS[event.code]); holding.set(event.code, 0.3) }
  if (event.code === 'Space') plant()
  if (event.code === 'KeyE') game.kind = game.kind === 'thornbloom' ? 'frostbell' : 'thornbloom'
  if (event.code === 'KeyR') begin()
})
addEventListener('keyup', event => holding.delete(event.code))
addEventListener('blur', () => holding.clear())
const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2()
renderer.domElement.addEventListener('pointermove', event => {
  const box = renderer.domElement.getBoundingClientRect()
  pointer.set((event.clientX - box.left) / box.width * 2 - 1, 1 - (event.clientY - box.top) / box.height * 2)
  raycaster.setFromCamera(pointer, camera)
  const [hit] = raycaster.intersectObject(lawn)
  if (!hit) return
  game.column = Math.min(COLUMNS - 1, Math.floor(hit.uv.x * COLUMNS))
  game.row = Math.min(ROWS - 1, Math.floor((1 - hit.uv.y) * ROWS))
})
renderer.domElement.addEventListener('click', plant)
function resize() {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.setSize(innerWidth, innerHeight)
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
}
addEventListener('resize', resize)
resize()

// ---- Rules in motion ----
function release(dt) {
  game.wait -= dt
  if (game.wait > 0) return
  const wave = WAVES[game.wave]
  if (game.next < wave.length) {
    const [kind, gap] = wave[game.next++]
    const mesh = new THREE.Mesh(shapes[kind], tinted)
    mesh.scale.setScalar(kind === 'spiked' ? 1.35 : kind === 'racer' ? 0.85 : 1)
    scene.add(mesh)
    game.snails.push({ mesh, kind, health: SNAILS[kind].health, travelled: 0, chill: 0, hurt: 0 })
    game.wait = gap
  } else if (!game.snails.length) {
    if (game.wave === WAVES.length - 1) { game.phase = 'won'; game.ended = 0; return }
    game.wave++
    game.next = 0
    game.wait = 6
    game.nectar += 30
    tell('Wave cleared: 30 nectar')
  }
}

function hurt(snailHit, amount) {
  snailHit.health -= amount
  snailHit.hurt = 0.12
  if (snailHit.health <= 0 && !snailHit.gone) {
    snailHit.gone = true
    game.nectar += SNAILS[snailHit.kind].prize
  }
}

function crawl(dt) {
  for (const s of game.snails) {
    s.chill -= dt
    s.hurt -= dt
    s.travelled += SNAILS[s.kind].speed * (s.chill > 0 ? 0.5 : 1) * dt
    const p = along(s.travelled)
    s.mesh.position.set(p.x, s.hurt > 0 ? 0.08 : 0, p.z)
    s.mesh.rotation.y += Math.atan2(Math.sin(p.yaw - s.mesh.rotation.y), Math.cos(p.yaw - s.mesh.rotation.y)) * Math.min(1, dt * 8)
    s.mesh.scale.z = s.mesh.scale.x * (1 + Math.sin(game.clock * 6 + s.travelled) * 0.07)
    if (s.travelled >= PATH_LENGTH) {
      s.gone = true
      game.lives--
      if (game.lives <= 0) { game.phase = 'lost'; game.ended = 0 }
    }
  }
  game.snails = game.snails.filter(s => !s.gone || (scene.remove(s.mesh), false))
}

function tend(dt) {
  for (const f of game.flowers) {
    const type = FLOWERS[f.kind], range = type.range + (f.level - 1) * 0.35
    f.ready -= dt
    f.pop = Math.min(1, f.pop + dt * 4)
    f.mesh.scale.setScalar((0.95 + f.level * 0.2) * (1 + Math.sin(f.pop * Math.PI) * 0.3))
    const near = game.snails.filter(s => Math.hypot(s.mesh.position.x - f.x, s.mesh.position.z - f.z) < range)
    if (!near.length) continue
    const lead = near.reduce((a, b) => a.travelled > b.travelled ? a : b)
    if (f.kind === 'thornbloom') f.mesh.rotation.y = Math.atan2(f.x - lead.mesh.position.x, f.z - lead.mesh.position.z)
    if (f.ready > 0) continue
    f.ready = type.every
    if (f.kind === 'thornbloom') {
      const mesh = new THREE.Mesh(thornShape, thornMaterial)
      mesh.position.set(f.x, 0.62, f.z)
      scene.add(mesh)
      game.thorns.push({ mesh, target: lead, damage: type.damage * (1 + (f.level - 1) * 0.8) })
    } else {
      near.forEach(s => { s.chill = 1.6; hurt(s, type.damage * f.level) })
      const mesh = new THREE.Mesh(pulseShape, new THREE.MeshBasicMaterial({ color: 0x8fd0ff, transparent: true, depthWrite: false }))
      mesh.position.set(f.x, 0.08, f.z)
      scene.add(mesh)
      game.pulses.push({ mesh, age: 0, range })
    }
  }
  const goal = new THREE.Vector3()
  for (const t of game.thorns) {
    goal.copy(t.target.mesh.position).setY(0.35)
    t.mesh.lookAt(goal.x * -1 + t.mesh.position.x * 2, t.mesh.position.y * 2 - goal.y, t.mesh.position.z * 2 - goal.z)
    const left = t.mesh.position.distanceTo(goal), step = 11 * dt
    if (left > step) t.mesh.position.lerp(goal, step / left)
    else { t.gone = true; if (!t.target.gone) hurt(t.target, t.damage) }
  }
  game.thorns = game.thorns.filter(t => !t.gone || (scene.remove(t.mesh), false))
}

function show() {
  const type = FLOWERS[game.kind], at = spot(game.column, game.row), playing = game.phase === 'playing'
  const here = game.flowers.find(f => f.column === game.column && f.row === game.row)
  const free = !road.has(game.column + ',' + game.row)
  marker.visible = reach.visible = playing
  marker.position.set(at.x, 0.04, at.z)
  marker.material.color.setHex(!free ? 0xf0604f : game.nectar >= type.cost ? 0xffffff : 0xffc24a)
  reach.position.set(at.x, 0.05, at.z)
  reach.scale.setScalar(here ? FLOWERS[here.kind].range + (here.level - 1) * 0.35 : type.range)
  ghost.visible = playing && free && !here
  ghost.geometry = shapes[game.kind]
  ghost.position.set(at.x, 0, at.z)
  cabbages.forEach((mesh, i) => { mesh.visible = i < game.lives })

  const hint = game.noteLeft > 0 ? game.note : here ? (here.level < 3 ? `Grow for ${FLOWERS[here.kind].cost}` : 'Full bloom') : `${type.name}: ${type.cost}`
  board.mesh.visible = playing
  if (playing) board.update([game.nectar, game.wave, game.lives, hint, Math.ceil(game.wait)].join(), (c, w, h) => {
    c.font = lettering(70)
    c.fillStyle = '#c77a12'; c.fillText(`${Math.floor(game.nectar)} nectar`, 240, h / 2 + 4, 390)
    c.fillStyle = '#4d8f3f'; c.fillText(hint, w / 2, h / 2 + 4, 520)
    c.fillStyle = '#7a3f6a'
    c.fillText(game.next === 0 && !game.snails.length ? `Wave ${game.wave + 1} in ${Math.max(1, Math.ceil(game.wait))}` : `Wave ${game.wave + 1} of ${WAVES.length}`, w - 250, h / 2 + 4, 410)
  })
  card.mesh.visible = !playing
  if (!playing) card.update(game.phase, (c, w) => {
    const [title, ...lines] = {
      ready: ['Petal Siege', 'Snails want your ten cabbages.', 'Thornblooms sting. Frostbells slow a crowd.', 'Plant on a flower again to grow it.', 'Press Space to open the gate'],
      won: ['Garden saved', `${game.lives} of ${LIVES} cabbages left.`, 'All four waves turned back.', '', 'Press Space to replant'],
      lost: ['All eaten', `The snails won on wave ${game.wave + 1}.`, 'Cover the corners, where they pass twice.', '', 'Press Space to replant'],
    }[game.phase]
    c.fillStyle = '#d8405f'; c.font = lettering(120); c.fillText(title, w / 2, 122, w - 90)
    lines.forEach((text, i) => {
      c.fillStyle = i === 3 ? '#4d8f3f' : '#5a3a28'
      c.font = lettering(i === 3 ? 52 : 45, 600)
      c.fillText(text, w / 2, 244 + i * 78, w - 90)
    })
  })
}

let lastFrame = 0
const animate = now => {
  const dt = Math.min((now - lastFrame) / 1000, 0.05)
  lastFrame = now
  game.clock += dt
  game.noteLeft -= dt
  if (game.phase === 'playing') {
    for (const [code, left] of holding) {
      holding.set(code, left - dt)
      if (left - dt <= 0) { move(...STEPS[code]); holding.set(code, 0.11) }
    }
    release(dt)
    crawl(dt)
    tend(dt)
  } else game.ended += dt
  for (const p of game.pulses) {
    p.age += dt * 2
    p.mesh.scale.setScalar(Math.max(0.01, p.range * Math.min(1, p.age)))
    p.mesh.material.opacity = 1 - p.age
  }
  game.pulses = game.pulses.filter(p => p.age < 1 || (scene.remove(p.mesh), p.mesh.material.dispose(), false))
  show()
  renderer.render(scene, camera)
  requestAnimationFrame(animate)
}
requestAnimationFrame(animate)
