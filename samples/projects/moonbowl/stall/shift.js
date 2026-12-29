import * as T from '../vendor/three.module.min.js'
import { customer, font, INGREDIENTS, label, put, serving } from './props.js'
import { buildStreet } from './street.js'

const GOAL = 8, STRIKES = 3
const kinds = Object.keys(INGREDIENTS)

export function openStall(host) {
  const view = new T.WebGLRenderer({ antialias: true })
  const world = new T.Scene()
  const eye = new T.PerspectiveCamera(66, innerWidth / innerHeight, 0.05, 60)
  eye.rotation.order = 'YXZ'
  eye.position.set(0, 1.62, 0.42)
  host.append(view.domElement)
  const swayLanterns = buildStreet(world)

  // Everything you can pick: six tubs, then the bowl itself.
  const targets = []
  const ring = put(world, new T.TorusGeometry(0.17, 0.012, 8, 32), new T.MeshBasicMaterial({ color: 0xffe08a }))
  ring.rotation.x = Math.PI / 2
  kinds.forEach((kind, i) => {
    const column = i < 3 ? i - 3.05 : i - 1.95
    const tub = new T.Group()
    tub.position.set(column * 0.43, 0.95, -0.95 + Math.abs(column) * 0.11)
    put(tub, new T.CylinderGeometry(0.155, 0.13, 0.13, 20, 1, true), 0xf2dfc4, 0, 0.065, 0).material = new T.MeshLambertMaterial({ color: 0xf2dfc4, side: T.DoubleSide })
    put(tub, new T.CylinderGeometry(0.146, 0.146, 0.01, 20), INGREDIENTS[kind].color === '#d9803a' ? 0xc06a2c : 0x8c4040, 0, 0.09, 0)
    const pile = serving(kind)
    pile.position.y = 0.095
    pile.scale.setScalar(1.5)
    tub.add(pile)
    const tag = label(0.34, 0.09, 256)
    tag.position.set(0, 0.05, 0.2)
    tag.rotation.x = -0.75
    tag.print(kind, (c, w, h) => {
      c.fillStyle = '#2a1746'; c.beginPath(); c.roundRect(0, 0, w, h, 16); c.fill()
      c.fillStyle = INGREDIENTS[kind].color; c.font = font(42); c.fillText(INGREDIENTS[kind].label, w / 2, h / 2 + 2, w - 16)
    })
    tub.add(tag)
    world.add(tub)
    targets.push({ kind, group: tub })
  })

  const bowl = new T.Group()
  bowl.position.set(0, 0.95, -0.82)
  const profile = [[0, 0], [0.09, 0], [0.09, 0.02], [0.17, 0.09], [0.195, 0.14], [0.183, 0.14], [0.15, 0.08], [0, 0.05]].map(p => new T.Vector2(...p))
  put(bowl, new T.LatheGeometry(profile, 32), new T.MeshLambertMaterial({ color: 0x3f7fc2, side: T.DoubleSide, emissive: 0x0c1c38 }))
  const filling = new T.Group()
  bowl.add(filling)
  world.add(bowl)
  // Selection order runs left to right, with the bowl in the middle.
  targets.splice(3, 0, { kind: 'serve', group: bowl })

  const seats = [-1.15, 0, 1.15].map((x, i) => {
    const guest = customer(i)
    guest.position.set(x, 0.86, -2.15)
    world.add(guest)
    const ticket = label(0.86, 0.6)
    ticket.position.set(x, 2.2, -1.95)
    world.add(ticket)
    return { guest, ticket, order: null, patience: 0, limit: 1, mood: 0, wait: 0, x }
  })
  const slate = label(0.9, 0.31)
  slate.position.set(0, 1.19, -1.42)
  slate.rotation.x = -0.12
  world.add(slate)
  const poster = label(1.9, 1.1, 1024)
  poster.position.set(0, 1.66, -1.4)
  world.add(poster)
  const dot = put(world, new T.CircleGeometry(0.006, 16), new T.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true }))
  dot.renderOrder = 9

  const steam = Array.from({ length: 7 }, (_, i) => {
    const puff = put(world, new T.SphereGeometry(0.03, 8, 6), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.12, depthWrite: false }))
    puff.phase = i / 7
    return puff
  })

  const shift = {
    phase: 'ready', served: 0, strikes: 0, bowl: [], selected: 3, message: '', messageLeft: 0, time: 0, ended: 0,
    seats, targets, camera: eye,
  }
  window.game = shift
  const look = { yaw: 0, pitch: -0.2 }
  const caster = new T.Raycaster(), middle = new T.Vector2(), away = new T.Vector3()
  let pointedAt = null

  function say(text) { shift.message = text; shift.messageLeft = 2 }

  function newOrder(seat) {
    // Every bowl has noodles and broth. Toppings grow from one to four over the shift.
    const toppings = kinds.slice(2)
    const count = Math.min(4, 1 + Math.floor(shift.served / 2) + Math.floor(Math.random() * 2))
    while (toppings.length > count) toppings.splice(Math.floor(Math.random() * toppings.length), 1)
    seat.order = ['noodles', 'broth', ...toppings]
    seat.limit = seat.patience = Math.max(19, 36 - shift.served * 2)
  }

  function open() {
    Object.assign(shift, { phase: 'serving', served: 0, strikes: 0, selected: 3 })
    clearBowl()
    seats.forEach((seat, i) => { seat.order = null; seat.mood = 0; seat.wait = 0.4 + i * 7 })
    say('Match a ticket, then pick the bowl')
  }

  function clearBowl() {
    shift.bowl = []
    filling.clear()
  }

  function addToBowl(kind) {
    if (shift.bowl.includes(kind)) return say(INGREDIENTS[kind].label + ' is already in')
    const i = shift.bowl.push(kind) - 1
    const piece = serving(kind)
    const spread = kind === 'noodles' || kind === 'broth' ? 0 : 0.075, angle = kinds.indexOf(kind) * 1.57
    piece.position.set(Math.cos(angle) * spread, 0.075 + (kind === 'broth' ? 0 : 0.02) + i * 0.001, Math.sin(angle) * spread)
    if (kind === 'broth') piece.scale.set(2.05, 0.9, 2.05)
    if (kind === 'noodles') piece.scale.setScalar(1.25)
    filling.add(piece)
  }

  function serve() {
    if (!shift.bowl.length) return say('Fill the bowl first')
    const made = [...shift.bowl].sort().join()
    const seat = seats.filter(s => s.order && [...s.order].sort().join() === made).sort((a, b) => a.patience - b.patience)[0]
    clearBowl()
    if (!seat) {
      // A wrong bowl costs everyone some patience.
      seats.forEach(s => { s.patience -= 5 })
      return say('Nobody ordered that')
    }
    seat.order = null
    seat.mood = 1
    seat.wait = 2.5
    shift.served++
    say(['Perfect!', 'Slurp!', 'So good!'][shift.served % 3])
    if (shift.served >= GOAL) close('won')
  }

  function close(phase) {
    shift.phase = phase
    shift.ended = 0
  }

  function pick() {
    if (shift.phase !== 'serving') {
      if (shift.phase === 'ready' || shift.ended > 0.8) open()
      return
    }
    const { kind } = targets[shift.selected]
    if (kind === 'serve') serve()
    else addToBowl(kind)
  }

  addEventListener('keydown', ev => {
    if (ev.code === 'Space') ev.preventDefault()
    if (ev.repeat) return
    if (ev.code === 'KeyA' || ev.code === 'ArrowLeft') shift.selected = (shift.selected + targets.length - 1) % targets.length
    if (ev.code === 'KeyD' || ev.code === 'ArrowRight') shift.selected = (shift.selected + 1) % targets.length
    if (ev.code === 'KeyS' || ev.code === 'KeyW') shift.selected = 3
    if (ev.code === 'Space' || ev.code === 'KeyE' || ev.code === 'Enter') pick()
    if (ev.code === 'KeyR') shift.phase === 'serving' ? clearBowl() : open()
  })
  view.domElement.onclick = () => {
    if (document.pointerLockElement !== view.domElement) view.domElement.requestPointerLock?.()
    pick()
  }
  document.onmousemove = ev => {
    if (document.pointerLockElement !== view.domElement) return
    look.yaw = Math.max(-1.1, Math.min(1.1, look.yaw - ev.movementX * 0.002))
    look.pitch = Math.max(-1, Math.min(0.6, look.pitch - ev.movementY * 0.002))
  }
  const resize = () => {
    view.setPixelRatio(Math.min(devicePixelRatio, 2))
    view.setSize(innerWidth, innerHeight)
    eye.aspect = innerWidth / innerHeight
    eye.updateProjectionMatrix()
  }
  addEventListener('resize', resize)
  resize()

  function tickSeats(dt) {
    for (const seat of seats) {
      if (seat.order) {
        seat.patience -= dt
        if (seat.patience > 0) continue
        seat.order = null
        seat.mood = -1
        seat.wait = 4
        shift.strikes++
        say('A guest walked out')
        if (shift.strikes >= STRIKES) return close('lost')
      } else if ((seat.wait -= dt) <= 0) {
        seat.mood = 0
        newOrder(seat)
      }
    }
  }

  function drawTicket(seat) {
    seat.ticket.visible = Boolean(seat.order) && shift.phase === 'serving'
    if (!seat.ticket.visible) return
    const left = Math.max(0, Math.ceil(seat.patience / seat.limit * 24) / 24)
    seat.ticket.print(seat.order.join() + left, (c, w, h) => {
      c.fillStyle = '#fff4dc'; c.beginPath(); c.roundRect(6, 6, w - 12, h - 12, 22); c.fill()
      seat.order.forEach((kind, i) => {
        const x = 34 + i % 2 * 236, y = 56 + (i >> 1) * 82
        c.fillStyle = INGREDIENTS[kind].color
        c.beginPath(); c.arc(x + 20, y, 21, 0, 7); c.fill()
        c.lineWidth = 5; c.strokeStyle = '#3a2030'; c.stroke()
        c.textAlign = 'left'; c.fillStyle = '#3a2030'; c.font = font(42)
        c.fillText(INGREDIENTS[kind].label, x + 50, y + 2, 180)
      })
      c.fillStyle = '#d8c6a8'; c.fillRect(34, h - 58, w - 68, 26)
      c.fillStyle = left > 0.35 ? '#3fae7a' : '#e0485a'; c.fillRect(34, h - 58, (w - 68) * left, 26)
    })
  }

  const posters = {
    ready: ['Moonbowl', 'Read a ticket. Fill the bowl. Hand it over.', 'Look and click, or A/D and Space.   R empties the bowl.', `Serve ${GOAL}. Three walkouts close the stall.`, 'Press Space to open'],
    won: ['Sold out!', `${GOAL} happy guests under the moon.`, '', '', 'Press Space for another night'],
    lost: ['Lights out', 'Three guests left hungry.', '', '', 'Press Space to reopen'],
  }

  let before = null
  function tick(ms) {
    requestAnimationFrame(tick)
    const dt = Math.min(0.05, (ms - (before ?? ms)) / 1000)
    before = ms
    shift.time += dt
    if (shift.phase === 'serving') tickSeats(dt)
    else shift.ended += dt
    if ((shift.messageLeft -= dt) <= 0) shift.message = ''

    eye.rotation.set(look.pitch, look.yaw, 0)
    eye.updateMatrixWorld()
    // Looking at something new selects it. A and D still work when the view is still.
    caster.setFromCamera(middle, eye)
    const seen = targets.findIndex(target => caster.intersectObject(target.group, true).length > 0)
    if (seen !== pointedAt && seen >= 0) shift.selected = seen
    pointedAt = seen
    dot.position.set(0, 0, -0.9).applyMatrix4(eye.matrixWorld)
    dot.quaternion.copy(eye.quaternion)
    dot.visible = shift.phase === 'serving'

    targets.forEach((target, i) => {
      const lift = i === shift.selected && shift.phase === 'serving' ? 0.035 : 0
      target.group.position.y += (0.95 + lift - target.group.position.y) * Math.min(1, dt * 14)
    })
    ring.visible = shift.phase === 'serving'
    ring.position.copy(targets[shift.selected].group.position).y += 0.012
    ring.scale.setScalar((shift.selected === 3 ? 1.25 : 1) + Math.sin(shift.time * 6) * 0.03)

    for (const seat of seats) {
      const { guest } = seat, here = shift.phase !== 'serving' || seat.order || (seat.mood && seat.wait > 0.6)
      const goalZ = here ? -2.15 : -3.6
      guest.position.z += (goalZ - guest.position.z) * Math.min(1, dt * 5)
      guest.position.y = 0.86 + Math.abs(Math.sin(shift.time * (seat.mood > 0 ? 9 : 2) + seat.x)) * (seat.mood > 0 ? 0.13 : 0.02)
      guest.scale.y = 1 + Math.sin(shift.time * 2 + seat.x) * 0.012
      guest.visible = guest.position.z > -3.5
      const cross = seat.mood < 0 || (seat.order && seat.patience < seat.limit * 0.35)
      guest.userData.mouth.rotation.z = cross ? 0 : Math.PI
      const blink = (shift.time + seat.x) % 3.4 < 0.12 ? 0.1 : 1
      guest.userData.eyes.forEach(e => { e.scale.y = blink })
      drawTicket(seat)
    }
    steam.forEach(puff => {
      const t = (shift.time * 0.45 + puff.phase) % 1
      puff.position.set(bowl.position.x + Math.sin(puff.phase * 40 + t * 3) * 0.05, 1.1 + t * 0.45, bowl.position.z)
      puff.scale.setScalar(0.6 + t * 1.6)
      puff.visible = shift.bowl.includes('broth')
      puff.material.opacity = 0.16 * (1 - t)
    })
    swayLanterns(shift.time)

    slate.visible = shift.phase === 'serving'
    slate.print([shift.served, shift.strikes, shift.message].join(), (c, w, h) => {
      c.fillStyle = '#2a1746ee'; c.beginPath(); c.roundRect(0, 0, w, h, 24); c.fill()
      c.fillStyle = '#ffe08a'; c.font = font(54)
      c.fillText(`${shift.served} / ${GOAL} served`, w / 2 - 70, 54)
      c.fillStyle = '#ff7a8a'
      c.fillText('✕'.repeat(shift.strikes) + '·'.repeat(STRIKES - shift.strikes), w - 80, 54)
      c.fillStyle = '#fff4dc'; c.font = font(37)
      c.fillText(shift.message || 'Bowl: ' + (shift.bowl.length ? shift.bowl.length + ' in' : 'empty'), w / 2, 124, w - 40)
    })
    poster.visible = shift.phase !== 'serving'
    if (poster.visible) poster.print(shift.phase, (c, w, h) => {
      c.fillStyle = '#2a1746f2'; c.beginPath(); c.roundRect(4, 4, w - 8, h - 8, 48); c.fill()
      c.lineWidth = 8; c.strokeStyle = '#ffb45a'; c.stroke()
      const [title, ...rest] = posters[shift.phase]
      c.fillStyle = '#ffe08a'; c.font = font(120); c.fillText(title, w / 2, 124)
      rest.forEach((line, i) => {
        c.font = font(i === 3 ? 52 : 37)
        c.fillStyle = i === 3 ? '#ff9a7a' : '#fff4dc'
        c.fillText(line, w / 2, 252 + i * 84, w - 90)
      })
    })
    view.render(world, eye)
  }
  requestAnimationFrame(tick)
}
