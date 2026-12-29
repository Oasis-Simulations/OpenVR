import { clamp } from './race.js'

export function stick(x = 0, y = 0, dead = 0.18) {
  const size = Math.hypot(x, y)
  if (!Number.isFinite(size) || size <= dead) return [0, 0]
  const factor = Math.min(1, (size - dead) / (0.95 - dead)) / size
  return [x * factor, y * factor]
}

export function readPads(pads, sources) {
  let move = [0, 0],
    look = [0, 0],
    connected = false,
    confirm = false,
    pause = false,
    restart = false
  const motors = []
  const pressed = (pad, i) => Boolean(pad.buttons?.[i]?.pressed)
  const strongest = (a, b) => (Math.hypot(...a) >= Math.hypot(...b) ? a : b)
  for (const { handedness, gamepad } of sources ?? []) {
    if (!gamepad) continue
    const axes = gamepad.axes
    // xr-standard reserves 0 and 1 for a touchpad. Some devices supply
    // only the stick pair, so use that pair when no touchpad slot exists.
    const i = axes.length >= 4 ? 2 : 0
    if (handedness === 'left') {
      move = stick(axes[i], axes[i + 1])
      restart ||= pressed(gamepad, 4)
    } else if (handedness === 'right') {
      look = stick(axes[i], axes[i + 1])
      confirm ||= pressed(gamepad, 4)
      pause ||= pressed(gamepad, 5)
    }
    confirm ||= pressed(gamepad, 0)
    motors.push(gamepad)
  }
  for (const pad of pads ?? []) {
    if (!pad || pad.connected === false || pad.mapping === 'xr-standard') continue
    connected = true
    const { axes } = pad
    move = strongest(move, stick(axes[0], axes[1]))
    look = strongest(look, stick(axes[2], axes[3]))
    confirm ||= pressed(pad, 0)
    pause ||= pressed(pad, 9) || pressed(pad, 1)
    restart ||= pressed(pad, 2)
    motors.push(pad)
  }
  return { move, look, confirm, pause, restart, connected, motors }
}

const motionKeys = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight']
const hasTouch = () => matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 0

export function createInput(canvas, actions) {
  const keys = new Set()
  const movePad = document.querySelector('#move')
  const lookPad = document.querySelector('#look')
  const touch = new Map()
  let mode = hasTouch() ? 'touch' : 'keyboard'
  let drag,
    dx = 0,
    dy = 0,
    touchMove = [0, 0],
    touchLook = [0, 0],
    previous = {}
  let motors = [],
    snapArmed = true,
    requireNeutral = false,
    wasConnected = false
  const engaged = () => !actions.isMenu()
  const setMode = (next) => {
    if (document.body.dataset.input === next) return
    mode = next
    document.body.dataset.input = mode
  }
  setMode(mode)

  function clear() {
    keys.clear()
    drag = null
    dx = dy = 0
    touch.clear()
    touchMove = [0, 0]
    touchLook = [0, 0]
    for (const pad of [movePad, lookPad]) {
      pad.classList.remove('engaged')
      pad.querySelector('i').style.transform = ''
    }
    requireNeutral = true
  }

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.altKey || e.ctrlKey) return
    if (motionKeys.includes(e.code)) {
      e.preventDefault()
      if (!e.repeat && engaged()) {
        setMode('keyboard')
        keys.add(e.code)
        actions.movement()
      }
      return
    }
    if (e.repeat) return
    if (e.code === 'Escape' || e.code === 'KeyP') actions.pause()
    else if (e.code === 'KeyR') actions.restart()
    else if (e.code === 'KeyM') actions.mute()
    else if (e.code === 'KeyF') actions.fullscreen()
    else if ((e.code === 'Space' || e.code === 'Enter') && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault()
      actions.confirm()
    }
  })
  window.addEventListener('keyup', (e) => keys.delete(e.code))
  window.addEventListener('blur', () => {
    if (!actions.xr()) {
      clear()
      actions.suspend()
    }
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clear()
      actions.suspend()
    }
  })
  window.addEventListener('gamepaddisconnected', () => {
    clear()
    actions.suspend()
  })
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'touch') setMode('touch')
    },
    { capture: true },
  )

  function startPad(e, pad, floating) {
    if (!engaged() || [...touch.values()].some((state) => state.pad === pad)) return
    const rect = pad.getBoundingClientRect()
    const state = {
      pad,
      radius: Math.max(34, rect.width * 0.365),
      x: floating ? e.clientX : rect.left + rect.width * 0.5,
      y: floating ? e.clientY : rect.top + rect.height * 0.5,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    touch.set(e.pointerId, state)
    pad.classList.add('engaged')
    updatePad(e, state)
    e.preventDefault()
  }
  function updatePad(e, state) {
    const x = (e.clientX - state.x) / state.radius,
      y = (e.clientY - state.y) / state.radius
    const d = Math.max(1, Math.hypot(x, y))
    state.pad.querySelector('i').style.transform =
      'translate(' + (x / d) * state.radius + 'px,' + (y / d) * state.radius + 'px)'
    if (state.pad === movePad) {
      touchMove = stick(x, y, 0.13)
      if (touchMove[0] || touchMove[1]) actions.movement()
    } else touchLook = stick(x, y, 0.13)
  }
  for (const pad of [movePad, lookPad]) {
    pad.addEventListener('pointerdown', (e) => startPad(e, pad, false))
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (!engaged()) return
    if (e.pointerType === 'touch') {
      if (e.clientX < innerWidth * 0.46 && e.clientY > innerHeight * 0.43) startPad(e, movePad, true)
      else {
        canvas.setPointerCapture(e.pointerId)
        drag = e.pointerId
      }
    } else if (e.button === 0) {
      if (mode !== 'gamepad') setMode('keyboard')
      canvas.setPointerCapture(e.pointerId)
      drag = e.pointerId
    }
  })
  window.addEventListener('pointermove', (e) => {
    if (!engaged()) return
    const state = touch.get(e.pointerId)
    if (state) updatePad(e, state)
    else if (e.pointerId === drag) {
      const rate = e.pointerType === 'touch' ? 0.0045 : 0.003
      dx += e.movementX * rate
      dy += e.movementY * rate
    }
  })
  function lift(e) {
    if (e.pointerId === drag) drag = null
    const state = touch.get(e.pointerId)
    if (!state) return
    if (state.pad === movePad) touchMove = [0, 0]
    else touchLook = [0, 0]
    state.pad.querySelector('i').style.transform = ''
    state.pad.classList.remove('engaged')
    touch.delete(e.pointerId)
  }
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'])
    window.addEventListener(event, lift)

  function sample(dt, session) {
    let devices
    try {
      devices = navigator.getGamepads?.()
    } catch {
      /* blocked in some embeds */
    }
    const pad = readPads(devices, session?.inputSources)
    motors = pad.motors
    if (pad.connected && (!wasConnected || pad.move.some(Boolean) || pad.look.some(Boolean) || pad.confirm))
      setMode('gamepad')
    if (!pad.connected && wasConnected && mode === 'gamepad') setMode(hasTouch() ? 'touch' : 'keyboard')
    wasConnected = pad.connected
    const edges = ['pause', 'restart', 'confirm'].filter((key) => pad[key] && !previous[key])
    previous = pad
    if (edges.length) actions[edges[0]]()
    if (requireNeutral) {
      if (!pad.move.some(Boolean)) requireNeutral = false
      else pad.move = [0, 0]
    }
    const key = (a, b) => Number(keys.has(a) || keys.has(b))
    const x = pad.move[0] + touchMove[0] + key('KeyD', 'ArrowRight') - key('KeyA', 'ArrowLeft')
    const forward = -pad.move[1] - touchMove[1] + key('KeyW', 'ArrowUp') - key('KeyS', 'ArrowDown')
    const turn = clamp(pad.look[0] + touchLook[0], -1, 1)
    const tilt = clamp(pad.look[1] + touchLook[1], -1, 1)
    let yaw = dx + turn * dt * 2.56
    const pitch = dy + tilt * dt * 1.65
    dx = dy = 0
    if (session) {
      yaw = 0
      if (Math.abs(turn) < 0.32) snapArmed = true
      if (snapArmed && Math.abs(turn) > 0.64) {
        yaw = (Math.sign(turn) * Math.PI) / 6
        snapArmed = false
      }
    }
    return { x, forward, yaw, pitch }
  }
  function rumble(power, ms) {
    for (const pad of motors) {
      try {
        const effect =
          pad.hapticActuators?.[0]?.pulse?.(power, ms) ??
          pad.vibrationActuator?.playEffect?.('dual-rumble', {
            startDelay: 0,
            duration: ms,
            strongMagnitude: power,
            weakMagnitude: power * 0.65,
          })
        effect?.catch(() => {})
      } catch {
        /* Haptics are optional. */
      }
    }
  }
  return {
    sample,
    clear,
    rumble,
    get mode() {
      return mode
    },
  }
}
