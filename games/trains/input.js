import * as T from 'three'
import { VIEWS } from './game.js'
import { clamp } from './util.js'

const V = new T.Vector3(), A = new T.Vector2(), B = new T.Vector2(), R = new T.Ray(), M = new T.Matrix4()
export const KEYS = [
  ['W / S', 'More power / less power, then brake'],
  ['Q / E', 'Train brake on / off'],
  ['Z / X', 'Locomotive brake on / off'],
  ['R / F', 'Reverser forward / back (steam: cutoff)'],
  ['Space', 'Horn or whistle'],
  ['O', 'Doors'],
  ['C', 'Acknowledge the alerter'],
  ['H', 'Headlights'],
  ['V', 'Wipers'],
  ['L', 'Cab light'],
  ['B', 'Bell'],
  ['G', 'Sanders'],
  ['Backspace', 'Emergency brake'],
  ['P', 'Autopilot'],
  ['1 – 6', 'Change view'],
  ['Arrows', 'Walk inside'],
  ['J, K, T', 'Steam: injector, fire door, shovel coal'],
  ['Esc', 'Pause'],
]

/** Lever and button presses shared by mouse, touch, keyboard and hands. */
export function pressControl(app, c, down) {
  const st = app.session.st, { sound } = app
  if (c.type === 'toggle') {
    if (!down) return
    c.write(st, (Math.round(c.read(st)) + 1) % c.states)
    sound.click('switch')
    app.service.activity()
  } else if (c.type === 'button' || c.type === 'item') {
    if (c.down === down) return
    c.down = down
    c.press?.(st, down)
    if (down) sound.click('switch')
  }
}
export const describe = (app, c) => {
  const v = c.type === 'toggle' || c.type === 'lever' ? c.say?.(c.read(app.session.st)) : c.say?.()
  return [c.label, v ?? '']
}

export function createInput(app) {
  const { canvas, camera } = app, held = new Map(), at = { x: 0, y: 0, on: false }
  let grab = null, hover = null, spin = null, pads = {}
  const playing = () => app.mode === 'drive'
  const st = () => app.session.st
  const c = () => app.service.controls

  /** Nearest control within reach of a point on the screen. */
  function pick(x, y) {
    const room = app.room
    if (!room || !playing()) return null
    A.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2)
    camera.updateMatrixWorld()
    R.origin.setFromMatrixPosition(camera.matrixWorld)
    R.direction.set(A.x, A.y, 0.5).unproject(camera).sub(R.origin).normalize()
    R.applyMatrix4(M.copy(room.group.matrixWorld).invert())
    let best = null, score = 1
    for (const k of room.controls) {
      if (k.fixed) continue
      V.copy(k.where).sub(R.origin)
      const far = V.dot(R.direction)
      if (far < 0.1 || far > 3.4) continue
      const miss = R.distanceToPoint(k.where), room2 = Math.max(k.reach * 1.15, far * 0.017)
      const q = miss / room2 + far * 0.01
      if (q < score) (score = q), (best = k)
    }
    return best
  }
  const screen = (k, value, out) => {
    const was = k.angle, a = k.from + ((value - k.min) / (k.max - k.min)) * (k.to - k.from)
    M.multiplyMatrices(k.base, new T.Matrix4()[k.wheel ? 'makeRotationZ' : 'makeRotationX'](a))
    V.copy(k.tip).applyMatrix4(M).applyMatrix4(app.room.group.matrixWorld).project(camera)
    k.angle = was
    return out.set((V.x * innerWidth) / 2, (-V.y * innerHeight) / 2)
  }
  function drag(dx, dy) {
    const k = grab, span = k.max - k.min
    let move, full
    if (k.wheel) move = ((dx - dy) / 420) * span
    else {
      // Follow the line between both ends of the swing. The local direction can
      // vanish where the handle moves straight toward the viewer.
      screen(k, k.min, A)
      screen(k, k.max, B)
      B.sub(A)
      const len = B.length()
      full = Math.max(110, len)
      if (len < 24) B.set(0, -1)
      else B.divideScalar(len)
      move = ((dx * B.x + dy * B.y) / full) * span
    }
    k.raw = clamp(k.raw + move, k.min, k.max)
    const raw = k.raw
    app.session.operate(k, raw)
    k.raw = raw
  }
  function release() {
    if (!grab) return
    const k = grab
    grab = null
    if (k.type === 'lever') {
      k.held = false
      if (k.spring) k.write(st(), k.min)
    } else pressControl(app, k, false)
  }
  const cursor = () => (canvas.style.cursor = grab ? 'grabbing' : hover ? 'pointer' : playing() || app.mode === 'menu' ? 'grab' : '')
  function setHover(k) {
    if (k === hover) return
    app.room?.hover(hover, false)
    hover = k
    app.room?.hover(k, true)
    cursor()
  }
  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus()
    canvas.setPointerCapture(e.pointerId)
    Object.assign(at, { x: e.clientX, y: e.clientY, on: true })
    app.held = true
    const k = e.button === 0 ? pick(e.clientX, e.clientY) : null
    app.sound.start()
    if (k && !grab) {
      grab = k
      setHover(k)
      if (k.type === 'lever') {
        k.held = true
        k.raw = k.read(st())
        if (k.spring) k.write(st(), k.max)
      } else pressControl(app, k, true)
    } else spin = { id: e.pointerId, x: e.clientX, y: e.clientY }
    cursor()
  })
  canvas.addEventListener('pointermove', (e) => {
    const dx = e.clientX - at.x, dy = e.clientY - at.y
    if (grab) {
      if (grab.type === 'lever' && !grab.spring) drag(dx, dy)
    } else if (spin?.id === e.pointerId) {
      const x = e.clientX - spin.x, y = e.clientY - spin.y
      spin.x = e.clientX
      spin.y = e.clientY
      turn(x, y)
    } else if (e.pointerType === 'mouse') setHover(pick(e.clientX, e.clientY))
    at.x = e.clientX
    at.y = e.clientY
  })
  const up = () => {
    release()
    spin = null
    app.held = false
    cursor()
  }
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)
  canvas.addEventListener('pointerleave', () => !grab && setHover(null))
  canvas.addEventListener('contextmenu', (e) => e.preventDefault())
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault()
    const dir = Math.sign(e.deltaY)
    const k = grab ?? (playing() ? pick(e.clientX, e.clientY) : null)
    if (k?.type === 'lever' && !k.spring) {
      const step = (k.max - k.min) / (k.steps || 20)
      app.session.operate(k, clamp(k.read(st()) - dir * step, k.min, k.max))
    } else if (app.inside || app.view === 'nose') app.fov = clamp(app.fov + dir * 3.5, 24, 78)
    else app.orbit.far = clamp(app.orbit.far * (1 + dir * 0.09), app.view === 'yard' ? 9 : 10, 90)
  }, { passive: false })
  function turn(x, y) {
    if (app.inside || app.view === 'nose') {
      const k = (app.fov / 62) * 0.0031
      app.look.yaw -= x * k
      app.look.pitch = clamp(app.look.pitch + y * k, -1.35, 1.1)
    } else {
      app.orbit.yaw += x * 0.0052
      app.orbit.pitch = clamp(app.orbit.pitch + y * 0.004, 0.02, 1.25)
    }
  }

  const once = {
    KeyO: () => st().act('doors', true, app.service.platformSide),
    KeyC: () => st().act('ack', true),
    KeyH: () => ((c().lights = (c().lights + 1) % 3), app.sound.click('switch')),
    KeyV: () => ((c().wipers = (c().wipers + 1) % 4), app.sound.click('switch')),
    KeyL: () => ((c().cabLight = !c().cabLight), app.sound.click('switch')),
    KeyB: () => (c().bell = !c().bell),
    KeyG: () => (c().sand = !c().sand),
    KeyJ: () => steam() && ((c().injector = !c().injector), app.sound.click('clunk')),
    KeyK: () => steam() && ((c().firedoor = !c().firedoor), app.sound.click('clunk')),
    KeyT: () => steam() && st().act('shovel', true),
    KeyP: () => autopilot(app),
    Backspace: () => st().act('emergency', true),
    KeyR: () => gear(1),
    KeyF: () => gear(-1),
    Tab: () => app.cycle(1),
  }
  const steam = () => app.service.train.traction === 'steam'
  function gear(dir) {
    if (steam()) {
      const now = c().reverser * c().cutoff, next = clamp(now + dir * 0.05, -0.75, 0.75)
      st().act('gear', true, Math.abs(next) < 0.045 ? 0 : next)
    } else st().act('reverser', true, clamp(c().reverser + dir, -1, 1))
    app.sound.click('notch')
  }
  const slide = (key, dir) => {
    c()[key] = clamp(c()[key] + dir * 0.05)
    app.session.auto = false
    app.service.activity()
  }
  const repeat = { KeyW: () => app.session.nudge(1), KeyS: () => app.session.nudge(-1), KeyQ: () => slide('brake', 1), KeyE: () => slide('brake', -1), KeyZ: () => slide('loco', 1), KeyX: () => slide('loco', -1) }
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || app.xr) return
    if (e.code === 'Escape') {
      if (app.mode === 'drive') app.pause(true)
      else if (app.mode === 'pause') app.pause(false)
      return
    }
    if (!playing() || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return
    if (e.target.tagName === 'BUTTON' && (e.code === 'Space' || e.code === 'Enter' || e.code === 'Tab')) return
    app.sound.start()
    const digit = /^Digit([1-6])$/.exec(e.code)
    if (digit) app.setView(VIEWS[digit[1] - 1].id)
    else if (e.code === 'Space') st().act('horn', true)
    else if (once[e.code]) e.repeat || once[e.code]()
    else if (repeat[e.code] || e.code.startsWith('Arrow')) {
      if (!held.has(e.code)) held.set(e.code, 0.34), repeat[e.code]?.()
    } else return
    e.preventDefault()
  })
  addEventListener('keyup', (e) => {
    held.delete(e.code)
    if (e.code === 'Space' && app.session?.st) st().act('horn', false)
  })
  const drop = () => {
    held.clear()
    up()
    if (app.service) app.service.controls.horn = false
  }
  addEventListener('blur', drop)
  document.addEventListener('visibilitychange', () => document.hidden && (drop(), app.xr || app.pause(true)))
  app.on('view', () => {
    if (grab) grab.held = false
    grab = hover = null
    app.fov = 62
  })
  app.on('mode', (m) => {
    if (m !== 'drive') up(), held.clear(), setHover(null)
    cursor()
  })

  const edge = (pad, i, run) => {
    const on = pad.buttons[i]?.pressed
    if (on && !pads[i]) run()
    pads[i] = on
  }
  function gamepad(dt) {
    const pad = navigator.getGamepads?.().find?.((p) => p?.connected && p.mapping === 'standard')
    if (!pad) return
    const dead = (v) => (Math.abs(v) < 0.16 ? 0 : v), pull = pad.buttons[7].value - pad.buttons[6].value
    edge(pad, 9, () => app.pause(app.mode === 'drive'))
    if (!playing()) return
    if (Math.abs(pull) > 0.04 || pads.pull) app.session.drive(pull)
    pads.pull = Math.abs(pull) > 0.04
    turn(-dead(pad.axes[2]) * dt * 700, -dead(pad.axes[3]) * dt * 500)
    if (dead(pad.axes[0]) || dead(pad.axes[1])) app.walk(dead(pad.axes[0]) * dt * 1.4, -dead(pad.axes[1]) * dt * 1.4)
    edge(pad, 0, once.KeyO)
    edge(pad, 1, once.KeyC)
    edge(pad, 2, once.KeyH)
    edge(pad, 3, () => app.cycle(1))
    edge(pad, 12, () => app.session.nudge(1))
    edge(pad, 13, () => app.session.nudge(-1))
    const horn = pad.buttons[5].pressed
    if (horn !== !!pads.horn) st().act('horn', (pads.horn = horn))
  }
  app.on('before', (dt) => {
    if (app.xr) return
    gamepad(dt)
    if (!playing()) return
    for (const [code, wait] of held) {
      if (code.startsWith('Arrow')) {
        const k = dt * 1.5
        if (app.inside && app.view !== 'lean') app.walk((code === 'ArrowRight') * k - (code === 'ArrowLeft') * k, (code === 'ArrowUp') * k - (code === 'ArrowDown') * k)
        else turn(((code === 'ArrowLeft') - (code === 'ArrowRight')) * dt * 420, ((code === 'ArrowUp') - (code === 'ArrowDown')) * dt * 300)
      } else if (wait - dt <= 0) held.set(code, 0.13), repeat[code]()
      else held.set(code, wait - dt)
    }
  })
  return { get hover() { return grab ?? hover }, get at() { return at }, pick, press: (code) => (once[code] ?? repeat[code])?.() }
}
export function autopilot(app, on = !app.session.auto) {
  app.session.auto = on
  app.emit('toast', on ? 'Autopilot is driving. Touch any control to take over.' : 'You have control.', 'good')
}
