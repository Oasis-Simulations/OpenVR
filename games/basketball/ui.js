import * as THREE from 'three'
import { HOOP, COURT, BALLS } from './physics.js'
import { NETS } from './net.js'
import { ASSISTS } from './hold.js'
import { IDEAL } from './shots.js'
import { MODES, SPOTS, OPTIONS } from './game.js'

const FACE = "'Barlow Condensed', 'Arial Narrow', sans-serif"
const TEXT = "Barlow, system-ui, sans-serif"
const INK = '#f2efe6',
  DIM = '#a9b0a8',
  GOOD = '#7fe08f',
  FAIR = '#f1c45b',
  POOR = '#f0856a',
  ORANGE = '#f07b3a'
const tint = (band) => (band === 2 ? GOOD : band === 1 ? FAIR : POOR)

const NAMES = {
  assist: 'Assist',
  power: 'Arm power',
  ball: 'Ball',
  net: 'Net',
  rim: 'Rim',
  trail: 'Shot trail',
  tone: 'Hands',
  sound: 'Sound',
}
export function valueName(key, value) {
  switch (key) {
    case 'assist':
      return ASSISTS[value].label
    case 'power':
      return '×' + value.toFixed(1)
    case 'ball':
      return BALLS[value].label
    case 'net':
      return value === 'chain' ? 'Chain' : 'Nylon'
    case 'rim':
      return value === 'double' ? 'Double' : 'Single'
    case 'trail':
      return value === 'off' ? 'Off' : 'On'
    case 'tone':
      return value[0].toUpperCase() + value.slice(1)
    case 'sound':
      return value ? 'On' : 'Off'
  }
}
const NOTES = {
  assist: {
    sim: 'Nothing is corrected. What leaves your hand is what flies.',
    pro: 'Trims 30% of small misses in aim and pace.',
    standard: 'Trims 55% of near misses. Your arc is never changed.',
    arcade: 'Trims 80% of near misses, for a relaxed session.',
  },
}

const clock = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0')
const cm = (m) => Math.round(Math.abs(m) * 100)
const pct = (made, taken) => (taken ? Math.round((made / taken) * 100) + '%' : '–')

export function drillLine(g) {
  const d = g.drill
  if (!d) return ''
  if (g.mode === 'tour')
    return d.state === 'done'
      ? `Finished in ${d.shots} shots, ${clock(d.time)}${d.record ? ' · new best' : ''}`
      : `Spot ${d.step + 1} of 6 · ${d.shots} shots · ${clock(d.time)}`
  if (g.mode === 'line') return `In a row ${d.streak} · best ${g.bests.line}`
  if (d.state === 'buzzer') return `Time. Last ball is in the air · ${d.score} pts`
  return d.state === 'done'
    ? `Time. ${d.score} points${d.record ? ' · new best' : ''}`
    : `${clock(Math.ceil(d.time))} · ${d.score} pts · best ${g.bests.clock}`
}

// The facts of the last shot, as label and value pairs.
export function shotFacts(shot, grade) {
  const centre = shot.depth - HOOP.inner
  const facts = [
    ['Entry angle', shot.entry ? Math.round(shot.entry) + '°' : '–', tint(grade.arc)],
    ['Depth', shot.entry ? cm(centre) + ' cm ' + (centre >= 0 ? 'past centre' : 'short of centre') : 'short', tint(grade.depth)],
    ['Left / right', shot.entry ? (cm(shot.side) ? cm(shot.side) + ' cm ' + (shot.side > 0 ? 'right' : 'left') : 'dead centre') : '–', tint(grade.line)],
    ['Release', `${shot.speed.toFixed(2)} m/s at ${Math.round(shot.angle)}°`, INK],
    ['Backspin', shot.spin.toFixed(1) + ' rev/s' + (shot.measured ? '' : ' est.'), shot.measured ? tint(grade.touch) : DIM],
  ]
  if (shot.need) facts.push(['Pace', (shot.pace >= 0 ? '+' : '−') + Math.abs(shot.pace * 100).toFixed(1) + '% of ideal', Math.abs(shot.pace) < 0.012 ? GOOD : Math.abs(shot.pace) < 0.03 ? FAIR : POOR])
  return facts
}

// The rim from above with the shooter at the bottom, and the ball's
// centre where it came down through rim height.
function rimDiagram(c, cx, cy, R, shot, r) {
  const k = R / HOOP.inner
  c.save()
  c.lineWidth = Math.max(2, R * 0.07)
  c.strokeStyle = 'rgba(255,255,255,0.28)'
  c.beginPath()
  c.moveTo(cx - R * 1.7, cy - R - 0.151 * k)
  c.lineTo(cx + R * 1.7, cy - R - 0.151 * k)
  c.stroke()
  c.strokeStyle = ORANGE
  c.beginPath()
  c.arc(cx, cy, R, 0, Math.PI * 2)
  c.stroke()
  // The pocket the best shooters hit.
  c.fillStyle = 'rgba(127,224,143,0.22)'
  c.beginPath()
  c.arc(cx, cy + R - (shot?.ideal ?? IDEAL.depth) * k, 0.05 * k, 0, Math.PI * 2)
  c.fill()
  if (shot?.entry) {
    const x = cx + Math.max(-2.2, Math.min(2.2, shot.side / HOOP.inner)) * R,
      y = cy + R - Math.max(-1.6, Math.min(3.6, shot.depth / HOOP.inner)) * R
    c.fillStyle = shot.made ? 'rgba(240,123,58,0.5)' : 'rgba(240,133,106,0.32)'
    c.beginPath()
    c.arc(x, y, r * k, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = INK
    c.beginPath()
    c.arc(x, y, Math.max(2.5, R * 0.07), 0, Math.PI * 2)
    c.fill()
  }
  c.restore()
}

// Half the court from above with every attempt of the session.
function shotChart(c, x, y, w, h, shots) {
  const k = Math.min(w / (COURT.halfWidth * 2), h / 11.2)
  const ox = x + w / 2,
    oy = y + (-COURT.baseline + 0.1) * k
  const px = (v) => ox + v * k,
    pz = (v) => oy + v * k
  c.save()
  c.strokeStyle = 'rgba(255,255,255,0.3)'
  c.lineWidth = 2
  c.strokeRect(px(-COURT.halfWidth), pz(COURT.baseline), COURT.halfWidth * 2 * k, 11 * k)
  c.strokeRect(px(-COURT.laneHalf), pz(COURT.baseline), COURT.laneHalf * 2 * k, (COURT.freeThrow - COURT.baseline) * k)
  c.beginPath()
  c.arc(px(0), pz(COURT.freeThrow), COURT.laneHalf * k, 0, Math.PI)
  c.stroke()
  const turn = Math.acos(COURT.corner / COURT.arc)
  c.beginPath()
  c.moveTo(px(COURT.corner), pz(COURT.baseline))
  c.lineTo(px(COURT.corner), pz(Math.sin(turn) * COURT.arc))
  c.arc(px(0), pz(0), COURT.arc * k, turn, Math.PI - turn)
  c.lineTo(px(-COURT.corner), pz(COURT.baseline))
  c.stroke()
  c.strokeStyle = ORANGE
  c.beginPath()
  c.arc(px(0), pz(0), Math.max(3, HOOP.inner * k), 0, Math.PI * 2)
  c.stroke()
  for (const s of shots.slice(-120)) {
    if (s.z > 9.4) continue
    c.fillStyle = s.made ? GOOD : POOR
    c.globalAlpha = s.made ? 0.95 : 0.7
    c.beginPath()
    c.arc(px(s.x), pz(s.z), s.made ? 5 : 4, 0, Math.PI * 2)
    c.fill()
  }
  c.restore()
}

function panelTexture(width, height, anisotropy) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = anisotropy
  return { canvas, c: canvas.getContext('2d'), texture }
}

// The scoreboard wired to the fence behind the basket.
export function createBoard(view, game) {
  const W = 1024,
    H = 512
  const { canvas, c, texture } = panelTexture(W, H, view.anisotropy)
  const group = new THREE.Group()
  const face = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.7), new THREE.MeshStandardMaterial({ map: texture, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: 0.55, roughness: 0.5, metalness: 0 }))
  const back = new THREE.Mesh(new THREE.BoxGeometry(3.52, 1.82, 0.06), new THREE.MeshStandardMaterial({ color: 0x15191a, roughness: 0.6, metalness: 0.4 }))
  back.position.z = -0.034
  back.castShadow = true
  group.add(back, face)
  group.position.set(-4.7, 2.35, COURT.fence.back + 0.12)
  view.scene.add(group)
  let seen = -1,
    second = -1

  function draw() {
    const s = game.session
    c.fillStyle = '#0d1211'
    c.fillRect(0, 0, W, H)
    c.textBaseline = 'alphabetic'
    c.fillStyle = ORANGE
    c.font = `700 44px ${FACE}`
    c.textAlign = 'left'
    c.fillText(MODES[game.mode].label.toUpperCase(), 36, 62)
    c.fillStyle = DIM
    c.font = `600 26px ${TEXT}`
    c.fillText(game.drill ? drillLine(game) : SPOTS[game.player.spot].label, 36, 100)

    c.fillStyle = INK
    c.font = `700 150px ${FACE}`
    c.fillText(`${s.made}/${s.shots.length}`, 36, 252)
    c.font = `700 54px ${FACE}`
    c.fillStyle = DIM
    c.fillText(pct(s.made, s.shots.length), 40, 312)
    c.font = `600 30px ${TEXT}`
    c.fillStyle = INK
    c.fillText(`${s.points} pts`, 36, 378)
    c.fillText(`Streak ${s.streak}`, 36, 420)
    c.fillStyle = DIM
    c.fillText(`Best ${Math.max(s.best, game.bests.streak)}`, 36, 462)

    shotChart(c, 330, 36, 330, 250, s.shots)
    const form = s.form()
    c.font = `600 22px ${TEXT}`
    c.fillStyle = DIM
    c.textAlign = 'center'
    if (form) {
      c.fillText(`Last ${form.count}: ${Math.round(form.entry)}° in, ±${form.entrySpread.toFixed(1)}°`, 495, 330)
      c.fillText(`depth ±${cm(form.depthSpread)} cm · line ±${cm(form.sideSpread)} cm`, 495, 360)
    } else c.fillText('Four shots unlock your consistency', 495, 345)
    c.font = `600 21px ${TEXT}`
    c.fillStyle = '#6f7770'
    wrap(c, game.tip, 495, 410, 320, 27, 3)

    const shot = game.last
    c.textAlign = 'center'
    if (shot) {
      const g = game.lastGrade
      c.fillStyle = shot.made ? GOOD : POOR
      c.font = `700 58px ${FACE}`
      c.fillText(shot.label.toUpperCase(), 850, 72)
      rimDiagram(c, 850, 208, 74, shot, game.balls[0].r)
      c.font = `700 62px ${FACE}`
      c.fillStyle = tint(g.arc)
      c.fillText(shot.entry ? Math.round(shot.entry) + '°' : '–', 770, 398)
      c.fillStyle = g.score >= 75 ? GOOD : g.score >= 55 ? FAIR : POOR
      c.fillText(g.letter, 930, 398)
      c.font = `600 21px ${TEXT}`
      c.fillStyle = DIM
      c.fillText('entry', 770, 428)
      c.fillText('form ' + g.score, 930, 428)
      c.fillText(`${shot.speed.toFixed(1)} m/s · ${Math.round(shot.angle)}° · ${shot.spin.toFixed(1)} rev/s`, 850, 474)
    } else {
      rimDiagram(c, 850, 208, 74, null, game.balls[0].r)
      c.font = `600 24px ${TEXT}`
      c.fillStyle = DIM
      c.fillText('Your next shot lands here', 850, 398)
    }
    texture.needsUpdate = true
  }
  return {
    group,
    update() {
      const tick = game.mode === 'free' ? 0 : Math.floor(game.drill.time)
      if (seen === game.revision && tick === second) return
      seen = game.revision
      second = tick
      draw()
    },
  }
}

function wrap(c, text, x, y, width, line, most) {
  const words = text.split(' ')
  let row = '',
    n = 0
  for (const word of words) {
    if (c.measureText(row + word).width > width && row) {
      c.fillText(row.trim(), x, y + n * line)
      row = ''
      if (++n >= most) return
    }
    row += word + ' '
  }
  c.fillText(row.trim(), x, y + n * line)
}

// A courtside stand: the coach's notes, and switches to press with a finger.
const PW = 1000,
  PH = 700
const KEYS = [
  { id: 'prev', x: 20, y: 344, w: 150, h: 100, label: '◀' },
  { id: 'next', x: 830, y: 344, w: 150, h: 100, label: '▶' },
  { id: 'mode', x: 20, y: 456, w: 315, h: 104 },
  { id: 'assist', x: 345, y: 456, w: 310, h: 104 },
  { id: 'ball', x: 665, y: 456, w: 315, h: 104 },
  { id: 'net', x: 20, y: 572, w: 184, h: 104 },
  { id: 'rim', x: 214, y: 572, w: 184, h: 104 },
  { id: 'power', x: 408, y: 572, w: 184, h: 104 },
  { id: 'trail', x: 602, y: 572, w: 184, h: 104 },
  { id: 'reset', x: 796, y: 572, w: 184, h: 104 },
]
export function createPanel(view, game) {
  const { c, texture } = panelTexture(PW, PH, view.anisotropy)
  const SIZE = { w: 0.6, h: 0.42 }
  const station = new THREE.Group()
  const group = new THREE.Group()
  const face = new THREE.Mesh(new THREE.PlaneGeometry(SIZE.w, SIZE.h), new THREE.MeshStandardMaterial({ map: texture, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: 0.5, roughness: 0.45 }))
  const body = new THREE.Mesh(new THREE.BoxGeometry(SIZE.w + 0.03, SIZE.h + 0.03, 0.022), new THREE.MeshStandardMaterial({ color: 0x1a1e20, roughness: 0.55, metalness: 0.5 }))
  body.position.z = -0.0125
  body.castShadow = true
  group.add(body, face)
  group.position.set(-0.52, 1.02, -0.44)
  group.rotation.set(-0.85, 0.87, 0, 'YXZ')
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1, 12).translate(0, 0.5, 0), body.material)
  post.position.set(-0.56, 0, -0.475)
  post.castShadow = true
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.19, 0.022, 24).translate(0, 0.011, 0), body.material)
  foot.position.copy(post.position)
  foot.castShadow = foot.receiveShadow = true
  station.add(group, post, foot)
  view.scene.add(station)

  let seen = -1,
    second = -1,
    hot = '',
    hotUntil = 0,
    quiet = 0
  // Where each fingertip was a moment ago, in front of the glass or not.
  const depth = [null, null],
    when = [0, 0]
  let rate = -1
  const local = new THREE.Vector3(),
    inverse = new THREE.Matrix4()

  const caption = (id) => {
    const s = game.settings
    switch (id) {
      case 'mode':
        return ['Drill', MODES[game.mode].label]
      case 'reset':
        return ['Stats', 'Reset']
      default:
        return [NAMES[id], valueName(id, s[id])]
    }
  }
  function draw() {
    c.fillStyle = '#0f1413'
    c.fillRect(0, 0, PW, PH)
    c.textBaseline = 'alphabetic'
    const shot = game.last,
      s = game.session
    c.textAlign = 'left'
    c.font = `700 46px ${FACE}`
    if (shot) {
      const g = game.lastGrade
      c.fillStyle = shot.made ? GOOD : POOR
      c.fillText(shot.label.toUpperCase(), 28, 58)
      c.textAlign = 'right'
      c.fillStyle = g.score >= 75 ? GOOD : g.score >= 55 ? FAIR : POOR
      c.fillText(`${g.letter} · ${g.score}`, 690, 58)
      c.textAlign = 'left'
      const facts = shotFacts(shot, g)
      facts.slice(0, 6).forEach(([name, value, color], i) => {
        const x = 28 + (i % 2) * 340,
          y = 104 + Math.floor(i / 2) * 58
        c.font = `600 20px ${TEXT}`
        c.fillStyle = DIM
        c.fillText(name.toUpperCase(), x, y)
        c.font = `600 28px ${TEXT}`
        c.fillStyle = color
        c.fillText(value, x, y + 30)
      })
      rimDiagram(c, 842, 138, 82, shot, game.balls[0].r)
    } else {
      c.fillStyle = ORANGE
      c.fillText('PARKSIDE', 28, 58)
      c.font = `600 26px ${TEXT}`
      c.fillStyle = DIM
      wrap(c, 'Cup a ball on the rack with your hand, or scoop it up on an open palm. Shoot the way you would outside: it leaves when your hand stops pushing it.', 28, 108, 640, 36, 4)
      rimDiagram(c, 842, 138, 82, null, game.balls[0].r)
    }
    c.font = `600 24px ${TEXT}`
    c.fillStyle = INK
    c.textAlign = 'left'
    wrap(c, game.tip, 28, 292, 660, 30, 2)
    c.textAlign = 'right'
    c.fillStyle = DIM
    c.fillText(`${s.made}/${s.shots.length} · ${pct(s.made, s.shots.length)} · ${s.points} pts`, 972, 292)
    if (game.drill) c.fillText(drillLine(game), 972, 324)

    c.textAlign = 'center'
    c.fillStyle = '#1b2322'
    c.fillRect(180, 344, 640, 100)
    c.fillStyle = INK
    c.font = `700 40px ${FACE}`
    c.fillText(SPOTS[game.player.spot].label.toUpperCase(), 500, 390)
    c.font = `600 20px ${TEXT}`
    c.fillStyle = DIM
    const spot = SPOTS[game.player.spot]
    // How often the headset is really reporting the hands. Slower
    // tracking reads a release less finely.
    const hz = Math.round(Math.max(...(game.tracking?.hz ?? [0])))
    c.fillText(`${Math.hypot(spot.x, spot.z).toFixed(2)} m to the rim${hz ? ` · hands tracked at ${hz} Hz` : ''}`, 500, 424)
    for (const key of KEYS) {
      c.fillStyle = hot === key.id ? ORANGE : '#26302e'
      c.beginPath()
      c.roundRect(key.x, key.y, key.w, key.h, 16)
      c.fill()
      if (key.label) {
        c.fillStyle = INK
        c.font = `700 52px ${FACE}`
        c.fillText(key.label, key.x + key.w / 2, key.y + key.h / 2 + 18)
      } else {
        const [name, value] = caption(key.id)
        c.font = `600 19px ${TEXT}`
        c.fillStyle = hot === key.id ? '#2a1408' : DIM
        c.fillText(name.toUpperCase(), key.x + key.w / 2, key.y + 36)
        c.font = `700 ${value.length > 14 || (key.w < 200 && value.length > 8) ? 26 : 34}px ${FACE}`
        c.fillStyle = INK
        c.fillText(value, key.x + key.w / 2, key.y + 78)
      }
    }
    texture.needsUpdate = true
  }

  function press(id) {
    const modes = Object.keys(MODES)
    if (id === 'prev') game.go((game.player.spot + SPOTS.length - 1) % SPOTS.length)
    else if (id === 'next') game.go((game.player.spot + 1) % SPOTS.length)
    else if (id === 'mode') game.setMode(modes[(modes.indexOf(game.mode) + 1) % modes.length])
    else if (id === 'reset') game.resetStats()
    else game.cycle(id)
  }

  return {
    station,
    place(x, z, yaw) {
      station.position.set(x, 0, z)
      station.rotation.y = yaw
      station.updateMatrixWorld(true)
    },
    // A fingertip in world space. Returns the switch it pressed.
    touch(i, tip, seconds) {
      inverse.copy(face.matrixWorld).invert()
      local.set(tip.x, tip.y, tip.z).applyMatrix4(inverse)
      const inside = Math.abs(local.x) < SIZE.w / 2 && Math.abs(local.y) < SIZE.h / 2
      // A press is a fingertip coming through the glass from the front.
      // One that arrives from behind, or round the edge, is not.
      const was = seconds - when[i] < 0.2 ? depth[i] : null
      depth[i] = local.z
      when[i] = seconds
      if (!inside || was === null || was <= 0.008 || local.z > 0.008 || local.z < -0.08 || seconds < quiet) return ''
      const px = (local.x / SIZE.w + 0.5) * PW,
        py = (0.5 - local.y / SIZE.h) * PH
      const key = KEYS.find((k) => px >= k.x && px <= k.x + k.w && py >= k.y && py <= k.y + k.h)
      if (!key) return ''
      quiet = seconds + 0.3
      hot = key.id
      hotUntil = seconds + 0.22
      press(key.id)
      seen = -1
      return key.id
    },
    update(seconds) {
      if (hot && seconds > hotUntil) {
        hot = ''
        seen = -1
      }
      const tick = game.mode === 'free' ? 0 : Math.floor(game.drill.time)
      const hz = Math.round(Math.max(...(game.tracking?.hz ?? [0])))
      if (seen === game.revision && tick === second && hz === rate) return
      seen = game.revision
      second = tick
      rate = hz
      draw()
    },
  }
}

const el = (tag, cls, text) => {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (text !== undefined) node.textContent = text
  return node
}

// The flat-screen display. In a headset the same facts are on the stand.
export function createHud(root, game, actions) {
  root.innerHTML = ''
  const tally = el('header', 'tally')
  const card = el('section', 'card')
  card.hidden = true
  const aim = el('div', 'aim')
  const meter = el('div', 'meter')
  meter.hidden = true
  const fill = el('i', 'fill'),
    mark = el('i', 'mark'),
    read = el('span', 'read')
  meter.append(fill, mark, read)
  const hint = el('p', 'hint')
  const bar = el('nav', 'bar')
  const menuButton = el('button', '', 'Menu')
  menuButton.dataset.do = 'menu'
  const vrButton = el('button', 'vr', 'Enter VR')
  vrButton.dataset.do = 'vr'
  vrButton.hidden = true
  bar.append(vrButton, menuButton)
  const shoot = el('button', 'shoot', 'Hold to shoot')
  shoot.dataset.do = 'shoot'
  const toast = el('div', 'toast')
  const menu = el('div', 'menu')
  menu.setAttribute('role', 'dialog')
  menu.setAttribute('aria-label', 'Parkside menu')
  root.append(tally, card, aim, meter, hint, bar, shoot, toast, menu)
  const diagram = el('canvas')
  diagram.width = diagram.height = 168

  let seen = -1,
    second = -1,
    vr = false,
    toastTimer = 0

  function drawMenu() {
    const s = game.settings
    menu.innerHTML = ''
    const sheet = el('div', 'sheet')
    const head = el('div', 'head')
    head.append(el('h1', '', 'Parkside'), el('p', '', 'An open court, a rack of balls and real ball flight. Every release is measured: speed, arc, backspin, and where it came down on the rim.'))
    const go = el('div', 'go')
    const play = el('button', 'primary', game.menu === 'start' ? 'Step onto the court' : 'Back to the court')
    play.dataset.do = 'play'
    go.append(play)
    if (vr) {
      const enter = el('button', 'primary alt', 'Enter VR · play with your hands')
      enter.dataset.do = 'vr'
      go.append(enter)
    } else go.append(el('p', 'note', 'Open this page in a headset browser to shoot with your own hands. Here you can play with a mouse or a touch screen.'))
    // Only the copy on the Oasis catalog carries data-home, so only it offers the way back.
    if (document.documentElement.dataset.home === '/') {
      const home = el('a', 'home', 'Back to simulations')
      home.href = '/'
      go.append(home)
    }
    head.append(go)
    sheet.append(head)

    const drills = el('section')
    drills.append(el('h2', '', 'Drills'))
    const row = el('div', 'grid two')
    for (const [id, mode] of Object.entries(MODES)) {
      const b = el('button', game.mode === id ? 'on' : '')
      b.dataset.mode = id
      b.append(el('b', '', mode.label), el('small', '', mode.blurb))
      row.append(b)
    }
    drills.append(row)
    sheet.append(drills)

    const spots = el('section')
    spots.append(el('h2', '', 'Shooting spots'))
    const list = el('div', 'grid four')
    SPOTS.forEach((spot, i) => {
      const b = el('button', game.player.spot === i ? 'on' : '')
      b.dataset.spot = i
      b.append(el('b', '', spot.label), el('small', '', `${Math.hypot(spot.x, spot.z).toFixed(1)} m${i < 12 ? ' · key ' + '1234567890-='[i] : ''}`))
      list.append(b)
    })
    spots.append(list)
    sheet.append(spots)

    const setup = el('section')
    setup.append(el('h2', '', 'Setup'))
    const opts = el('div', 'grid four')
    for (const key of Object.keys(OPTIONS)) {
      const b = el('button')
      b.dataset.set = key
      b.append(el('small', '', NAMES[key]), el('b', '', valueName(key, s[key])))
      opts.append(b)
    }
    setup.append(opts, el('p', 'note', NOTES.assist[s.assist] + ' Arm power scales a headset throw for small rooms.'))
    const reset = el('button', 'plain', 'Reset this session’s stats')
    reset.dataset.do = 'reset'
    setup.append(reset)
    sheet.append(setup)

    const how = el('section')
    how.append(el('h2', '', 'How to play'))
    const ul = el('ul', 'how')
    for (const line of [
      'Headset, bare hands: cup a ball with your fingers or scoop it onto an open palm. Bring it to your set point and shoot. It leaves when your hand stops pushing it, and wrist snap becomes backspin. Press the switches on the stand with a fingertip.',
      'Headset, controllers: squeeze to hold and let go at the top of the stroke. Flick a thumbstick to change spots.',
      'Mouse: click the court, aim the dot at the rim, hold the button to load and let go at the green mark. Wheel or Q and E change the arc. W A S D walk. 1 to = or [ and ] change spots. M opens this menu.',
      'Touch: drag to look, then hold the shoot button.',
    ])
      ul.append(el('li', '', line))
    how.append(ul)
    sheet.append(how)
    menu.append(sheet)
  }

  root.addEventListener('click', (e) => {
    const b = e.target.closest('button')
    if (!b) return
    if (b.dataset.mode) game.setMode(b.dataset.mode)
    else if (b.dataset.spot) game.go(+b.dataset.spot)
    else if (b.dataset.set) game.cycle(b.dataset.set)
    else if (b.dataset.do === 'reset') game.resetStats()
    else if (b.dataset.do && b.dataset.do !== 'shoot') actions[b.dataset.do]?.()
    if (game.menu) drawMenu()
  })
  shoot.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    shoot.setPointerCapture(e.pointerId)
    actions.charge(true)
  })
  const let_go = () => actions.charge(false)
  shoot.addEventListener('pointerup', let_go)
  shoot.addEventListener('pointercancel', let_go)

  let menuShown = null
  const hud = {
    setVR(ok) {
      vr = ok
      vrButton.hidden = !ok
      if (game.menu) drawMenu()
    },
    say(text) {
      toast.textContent = text
      toast.classList.add('show')
      clearTimeout(toastTimer)
      toastTimer = setTimeout(() => toast.classList.remove('show'), 1600)
    },
    meter(charge, mark01, text) {
      meter.hidden = charge === null
      if (charge === null) return
      fill.style.width = Math.round(charge * 1000) / 10 + '%'
      mark.style.left = mark01 * 100 + '%'
      mark.hidden = mark01 === null
      read.textContent = text
      meter.classList.toggle('sweet', mark01 !== null && Math.abs(charge - mark01) < 0.035)
    },
    hint(text) {
      if (hint.textContent !== text) hint.textContent = text
    },
    update() {
      if (menuShown !== game.menu) {
        menuShown = game.menu
        menu.hidden = !game.menu
        root.classList.toggle('open', !!game.menu)
        if (game.menu) drawMenu()
      }
      const tick = game.mode === 'free' ? 0 : Math.floor(game.drill.time)
      if (seen === game.revision && tick === second) return
      seen = game.revision
      second = tick
      const s = game.session
      tally.innerHTML = ''
      tally.append(el('b', '', MODES[game.mode].label), el('span', 'big', `${s.made}/${s.shots.length}`), el('span', '', pct(s.made, s.shots.length)), el('span', '', `${s.points} pts`), el('span', '', `Streak ${s.streak}`))
      tally.append(el('em', '', game.drill ? drillLine(game) : SPOTS[game.player.spot].label))
      const shot = game.last
      card.hidden = !shot
      if (shot) {
        const g = game.lastGrade
        card.innerHTML = ''
        const top = el('div', 'top')
        const name = el('b', shot.made ? 'made' : 'miss', shot.label)
        const mark = el('span', 'grade', `${g.letter} ${g.score}`)
        mark.style.color = g.score >= 75 ? GOOD : g.score >= 55 ? FAIR : POOR
        top.append(name, mark)
        if (shot.helped) top.append(el('i', 'tag', 'assisted'))
        const dl = el('dl')
        for (const [label, value, color] of shotFacts(shot, g)) {
          const dd = el('dd', '', value)
          dd.style.color = color
          dl.append(el('dt', '', label), dd)
        }
        const c = diagram.getContext('2d')
        c.clearRect(0, 0, 168, 168)
        rimDiagram(c, 84, 92, 46, shot, game.balls[0].r)
        const body = el('div', 'body')
        body.append(dl, diagram)
        card.append(top, body, el('p', 'cue', game.tip))
      }
    },
  }
  return hud
}
