import * as THREE from 'three'
import { speedFor, backspinAxis } from './physics.js'
import { assist, SOFT } from './hold.js'
import { SPOTS } from './game.js'

const EYE = 1.72
const LOAD = 1.5
const LOW = 0.72,
  SPAN = 0.5
const KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal']

// Mouse, keyboard and touch. The shot is loaded like a real one: the
// ball comes up to the set point and leaves at the pace you let it go.
export function createDesktop(view, game, hands, hud, canvas) {
  const { camera, player } = view
  const d = { yaw: 0, pitch: 0.2, arc: 52, charge: 0, charging: false, ball: null, wait: 0, lift: 0, locked: false }
  const keys = new Set()
  const offset = new THREE.Vector3(),
    forward = new THREE.Vector3(),
    right = new THREE.Vector3(),
    up = new THREE.Vector3(0, 1, 0),
    into = new THREE.Vector3(),
    along = new THREE.Vector3(),
    centre = new THREE.Vector3(),
    rest = new THREE.Vector3()
  let need = null,
    began = 0,
    drag = null

  d.face = () => {
    d.yaw = game.player.yaw
    const far = Math.hypot(game.player.x, game.player.z)
    d.pitch = Math.atan2(3.05 - EYE, Math.max(1.5, far)) * 0.9
    // Close in, only a high arc leaves the rim open.
    d.arc = far < 3 ? 62 : far < 4 ? 56 : 52
  }
  const open = () => !game.menu

  function start() {
    if (!open() || !d.ball || d.charging) return
    d.charging = true
    d.charge = 0
  }
  function releasePoint(out) {
    out.set(0.12, 0.4, -0.32).applyAxisAngle(up, d.yaw)
    out.x += game.player.x
    out.y += EYE
    out.z += game.player.z
    return out
  }
  function finish(seconds) {
    if (!d.charging) return
    d.charging = false
    const b = d.ball
    if (!b) return
    if (d.charge < 0.05) return
    const p = releasePoint(new THREE.Vector3())
    // The dot is aimed along the sight line. Send the ball through the
    // point on that line at the rim's distance.
    const reach = Math.hypot(game.player.x, game.player.z)
    const tx = game.player.x - Math.sin(d.yaw) * reach,
      tz = game.player.z - Math.cos(d.yaw) * reach
    const hx = tx - p.x,
      hz = tz - p.z,
      span = Math.hypot(hx, hz) || 1
    const elevation = (d.arc * Math.PI) / 180
    const speed = need ? need * (LOW + SPAN * d.charge) : 4 + 8 * d.charge
    const rate = SOFT * speed
    const raw = { x: (hx / span) * Math.cos(elevation) * speed, y: Math.sin(elevation) * speed, z: (hz / span) * Math.cos(elevation) * speed }
    const fixed = assist(p, raw, rate, game.settings.assist, b)
    const v = { x: fixed.x, y: fixed.y, z: fixed.z }
    const flat = Math.hypot(v.x, v.z) || 1
    const axis = backspinAxis(v.x / flat, v.z / flat)
    const w = { x: axis.x * rate, y: 0, z: axis.z * rate }
    const from = { x: p.x, y: p.y, z: p.z }
    game.world.launch(b, from, v, w)
    game.shoot({ type: 'shot', ball: b, p: from, feet: { x: game.player.x, z: game.player.z }, v, raw, w, spin: rate, measured: false, helped: fixed.helped, reason: 'flat', held: seconds - began })
    d.ball = null
    d.wait = 0.55
    d.lift = 0
  }
  d.charge01 = (on, seconds = 0) => (on ? start() : finish(seconds))

  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !open()) return
    if (!d.locked) {
      canvas.requestPointerLock?.()?.catch?.(() => {})
      return
    }
    start()
  })
  addEventListener('mouseup', (e) => e.button === 0 && finish(performance.now() / 1000))
  document.addEventListener('pointerlockchange', () => {
    d.locked = document.pointerLockElement === canvas
    if (!d.locked) d.charging = false
    d.onlock?.(d.locked)
  })
  addEventListener('mousemove', (e) => {
    if (!d.locked || !open()) return
    d.yaw -= e.movementX * 0.0021
    d.pitch = Math.max(-1.2, Math.min(1.35, d.pitch - e.movementY * 0.0021))
  })
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      d.arc = Math.max(35, Math.min(65, d.arc - Math.sign(e.deltaY)))
    },
    { passive: false },
  )
  // One finger looks around.
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || !open()) return
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY }
  })
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return
    d.yaw += (e.clientX - drag.x) * 0.0045
    d.pitch = Math.max(-1.2, Math.min(1.35, d.pitch + (e.clientY - drag.y) * 0.0045))
    drag.x = e.clientX
    drag.y = e.clientY
  })
  const lift = (e) => drag && e.pointerId === drag.id && (drag = null)
  canvas.addEventListener('pointerup', lift)
  canvas.addEventListener('pointercancel', lift)

  addEventListener('keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
    if (e.code === 'KeyM' || (e.code === 'Escape' && !d.locked)) return d.onmenu?.()
    if (!open()) return
    keys.add(e.code)
    const spot = KEYS.indexOf(e.code)
    if (spot >= 0 && spot < SPOTS.length) game.go(spot)
    else if (e.code === 'BracketRight') game.go((game.player.spot + 1) % SPOTS.length)
    else if (e.code === 'BracketLeft') game.go((game.player.spot + SPOTS.length - 1) % SPOTS.length)
    else if (e.code === 'KeyR') game.callRack()
    else if (e.code === 'KeyQ') d.arc = Math.max(35, d.arc - 1)
    else if (e.code === 'KeyE') d.arc = Math.min(65, d.arc + 1)
    else if (e.code === 'Space') {
      e.preventDefault()
      start()
    }
  })
  addEventListener('keyup', (e) => {
    keys.delete(e.code)
    if (e.code === 'Space') finish(performance.now() / 1000)
  })
  addEventListener('blur', () => keys.clear())

  d.leave = () => {
    // The headset takes over: put the ball back and step aside.
    if (d.ball) {
      game.home(d.ball)
      d.ball = null
    }
    d.charging = false
    hud.meter(null)
    for (const hand of hands.hands) hand.hide()
  }

  d.update = (dt, seconds) => {
    if (open()) {
      const ahead = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0),
        side = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0)
      if (ahead || side) {
        const pace = (keys.has('ShiftLeft') ? 4.6 : 2.6) * dt
        const n = Math.hypot(ahead, side)
        game.walk(
          game.player.x + ((-Math.sin(d.yaw) * ahead + Math.cos(d.yaw) * side) / n) * pace,
          game.player.z + ((-Math.cos(d.yaw) * ahead - Math.sin(d.yaw) * side) / n) * pace,
        )
      }
    }
    player.position.set(game.player.x, 0, game.player.z)
    player.rotation.set(0, d.yaw, 0)
    camera.position.set(0, EYE, 0)
    camera.rotation.set(d.pitch, 0, 0)
    player.updateMatrixWorld(true)

    // A ball is always on its way to the hands.
    d.wait = Math.max(0, d.wait - dt)
    if (!d.ball && !d.wait) {
      let best = null,
        near = Infinity
      for (const b of game.balls) {
        if (!b.racked) continue
        const far = Math.hypot(b.p.x - game.player.x, b.p.z - game.player.z)
        if (far < near) {
          near = far
          best = b
        }
      }
      if (best) {
        d.ball = best
        best.held = true
        best.asleep = false
        game.grabbed(best)
        game.events.push({ type: 'grab', ball: best })
        d.lift = 0
        rest.copy(best.p)
      }
    }
    if (d.charging) {
      if (d.charge === 0) {
        began = seconds
        need = speedFor(releasePoint(offset), (d.arc * Math.PI) / 180, SOFT * 7.1, d.ball)
      }
      d.charge = Math.min(1, d.charge + dt / LOAD)
    }
    const b = d.ball
    if (b) {
      d.lift = Math.min(1, d.lift + dt * 3.2)
      const k = d.charging ? Math.min(1, d.charge * 2.6) : 0
      const ease = k * k * (3 - 2 * k)
      // From the waist up to the set point beside the sight line.
      offset.set(0.2 - 0.05 * ease, -0.36 + 0.5 * ease, -0.52 + 0.1 * ease).applyAxisAngle(up, d.yaw)
      centre.set(game.player.x + offset.x, EYE + offset.y, game.player.z + offset.z)
      const arrive = d.lift * d.lift * (3 - 2 * d.lift)
      centre.lerpVectors(rest, centre, arrive)
      b.p.x = centre.x
      b.p.y = centre.y
      b.p.z = centre.z
      b.v.x = b.v.y = b.v.z = 0
      forward.set(-Math.sin(d.yaw), 0, -Math.cos(d.yaw))
      right.set(Math.cos(d.yaw), 0, -Math.sin(d.yaw))
      // The shooting hand slides under the ball as the wrist cocks.
      into.copy(up).addScaledVector(forward, 0.25 + 0.5 * ease)
      along.copy(forward).multiplyScalar(1 - 1.7 * ease).addScaledVector(up, 0.75 * ease)
      hands.hands[0].seat(centre, into, along, b.r, 0.26, 0.45)
      into.copy(right).addScaledVector(up, 0.15)
      along.copy(forward).multiplyScalar(1 - 0.6 * ease).addScaledVector(up, 0.25 + 0.75 * ease)
      hands.hands[1].seat(centre, into, along, b.r, 0.26, 0.45)
    } else for (const hand of hands.hands) hand.hide()

    if (d.charging && b) {
      const speed = need ? need * (LOW + SPAN * d.charge) : 4 + 8 * d.charge
      hud.meter(d.charge, need ? (1 - LOW) / SPAN : null, `${speed.toFixed(1)} m/s · ${d.arc}° arc`)
    } else hud.meter(null)
    hud.hint(
      !d.locked && !matchMedia('(pointer: coarse)').matches
        ? 'Click the court to take aim'
        : d.charging
          ? 'Let go at the green mark'
          : `Hold to load a shot · ${d.arc}° arc`,
    )
  }
  d.face()
  return d
}
