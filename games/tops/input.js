import { clamp } from './parts.js'

const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
const confirm = (key) => key === 'Space' || key === 'Enter' || key === 'NumpadEnter'
const length = () => clamp(Math.min(innerWidth, innerHeight) * 0.235, 88, 205)

export function vibrate(gamepad, amount, ms) {
  if (!gamepad) return
  const intensity = clamp(amount)
  try {
    const motor = gamepad.hapticActuators?.[0]
    const effect = motor?.pulse
      ? motor.pulse(intensity, ms)
      : gamepad.vibrationActuator?.playEffect?.('dual-rumble', {
          duration: ms,
          weakMagnitude: intensity,
          strongMagnitude: intensity * 0.68,
        })
    effect?.catch(() => {})
  } catch {
    // Haptics are optional and some browsers expose an inactive actuator.
  }
}

export function inputs(g, view, hud, dispatch, unlock) {
  const canvas = view.renderer.domElement
  const xr = () => view.renderer.xr.isPresenting
  const armed = () => !g.menu && g.phase === 'armed'
  let pointer,
    charge,
    stick,
    gamepad,
    buttons = [],
    nextMove = 0
  const steering = new Set()
  let direction = '',
    lastNeutral = 0,
    needsNeutral = true
  let previousMode = ''
  function device(mode) {
    if (previousMode === mode) return
    previousMode = mode
    hud.setInput(mode)
  }
  if (navigator.maxTouchPoints) device('touch')

  function release() {
    if (g.pull) view.combat.release(g)
  }
  function cancel() {
    g.cancel()
    charge = stick = pointer = null
    steering.clear()
    needsNeutral = true
  }
  function suspend() {
    if (xr()) return
    cancel()
    g.pause()
  }
  function aim(e) {
    const { clientX: x, clientY: y, timeStamp: time } = e
    const { startX, startY } = pointer
    if (!g.pull) return
    const dx = x - startX,
      dy = y - startY
    view.combat.drag(dx, dy)
    g.pull.restUntil(time)
    g.draw(time, Math.hypot(dx, dy) / pointer.reach, dx / pointer.reach)
    if (g.pull.distance >= 1.2) {
      release()
      pointer = null
    }
  }
  function down(e) {
    if (xr() || e.button !== 0 || !e.isPrimary) return
    unlock()
    device(e.pointerType === 'touch' ? 'touch' : 'pointer')
    if (e.target !== canvas && e.target.closest('button')?.dataset.do !== 'pull') return
    const shop = !!g.garage.draft
    if (g.pull || pointer || charge || stick) return
    if (!shop && !(g.active && !g.menu && ['countdown', 'armed'].includes(g.phase))) {
      if (!g.menu && g.phase === 'battle' && g.mode === 'cpu' && g.battle.canStrike(0)) dispatch('strike')
      return
    }
    const { clientX: x, clientY: y } = e
    pointer = { id: e.pointerId, x, y, startX: x, startY: y, shop, reach: length(), travel: 0 }
    canvas.setPointerCapture(e.pointerId)
    e.preventDefault()
    if (armed()) {
      g.grab(e.timeStamp)
      view.combat.drag(0, 0)
    }
  }
  function move(e) {
    if (pointer?.id !== e.pointerId) return
    const { clientX: x, clientY: y } = e
    const { x: a, y: b } = pointer
    pointer.x = x
    pointer.y = y
    pointer.travel += Math.hypot(x - a, y - b)
    if (pointer.shop && g.garage.draft) {
      const scale = 4.8 / Math.min(innerWidth, innerHeight)
      view.display.spin((x - a) * scale, (y - b) * scale)
    } else if (armed()) {
      if (!g.pull) g.grab(e.timeStamp)
      const events = e.getCoalescedEvents?.() ?? []
      for (const sample of events) if (pointer) aim(sample)
      if (pointer) aim(e)
    } else {
      // During the countdown a hand can already be resting on the grip.
      // Motion before the cue never counts towards launch speed.
      pointer.startX = x
      pointer.startY = y
    }
  }
  function up(e) {
    if (pointer?.id !== e.pointerId) return
    if (pointer.shop && g.garage.draft && pointer.travel < 6) {
      const layer = view.display.hitLayer(view.camera, e.clientX, e.clientY)
      if (layer) dispatch('part:' + layer)
    } else if (g.pull) {
      aim(e)
      release()
    } else if (g.phase === 'countdown') hud.notice('Wait for “Rip!”', 840)
    pointer = null
  }
  document.addEventListener('pointerdown', down)
  document.addEventListener('pointermove', move)
  document.addEventListener('pointerup', up)
  for (const name of ['pointercancel', 'lostpointercapture']) {
    document.addEventListener(name, (e) => {
      if (pointer?.id === e.pointerId) cancel()
    })
  }
  canvas.addEventListener('contextmenu', (e) => e.preventDefault())
  window.addEventListener('blur', suspend)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) suspend()
  })
  window.addEventListener('gamepaddisconnected', (e) => {
    if (e.gamepad.index === gamepad?.index && previousMode === 'gamepad') suspend()
  })

  function press(code, ms) {
    if (g.menu || ['ready', 'result', 'handoff'].includes(g.phase)) {
      hud.activate()
    } else if (armed() && !pointer && !stick && !charge && g.grab(ms)) {
      charge = { code, start: ms }
    } else if (g.phase === 'battle') dispatch('strike')
  }
  function held(ms) {
    if (!charge || !g.pull) return
    // An accessible alternative for a digital key without displacement.
    const power = clamp((ms - charge.start) / 850)
    const direction = Number(steering.has('ArrowRight')) - Number(steering.has('ArrowLeft'))
    g.draw(ms, power, power * direction * 0.85)
    g.pull.power = power
  }
  function lift(code, ms) {
    if (charge?.code !== code) return
    held(ms)
    charge = null
    release()
  }
  function back() {
    cancel()
    dispatch(!g.menu && g.phase === 'result' ? 'setup' : 'back')
  }
  function keyboard(e) {
    if (xr() || e.ctrlKey || e.altKey || e.metaKey) return
    const k = e.code
    if (e.type === 'keyup') {
      steering.delete(k)
      if (confirm(k)) lift(k, e.timeStamp)
      return
    }
    unlock()
    if (k === 'Tab') {
      device('keyboard')
      hud.tab(e.shiftKey)
      e.preventDefault()
      return
    }
    if (!confirm(k) && !arrows[k] && !['KeyX', 'KeyF', 'KeyM', 'KeyP', 'Escape'].includes(k)) return
    e.preventDefault()
    device('keyboard')
    if (e.repeat && !arrows[k]) return
    if (k === 'Escape' || k === 'KeyP') back()
    else if (k === 'KeyF') dispatch('fullscreen')
    else if (k === 'KeyM') dispatch('sound')
    else if (k === 'KeyX' && g.garage.draft) dispatch('spread')
    else if (arrows[k] && armed()) steering.add(k)
    else if (arrows[k]) hud.navigate(...arrows[k])
    else if (confirm(k)) press(k, e.timeStamp)
  }
  window.addEventListener('keydown', keyboard)
  window.addEventListener('keyup', keyboard)

  function pad(ms, dt) {
    let pad
    try {
      pad = Array.from(navigator.getGamepads?.() ?? []).find(
        (p) => p?.connected && p.mapping !== 'xr-standard',
      )
    } catch {}
    if (!pad) {
      if (gamepad && previousMode === 'gamepad') {
        suspend()
        device('pointer')
      }
      gamepad = null
      buttons = []
      return
    }
    if (!gamepad) device('gamepad')
    gamepad = pad
    const next = pad.buttons.map((b) => b.pressed)
    const pressed = (i) => next[i] && !buttons[i]
    const released = (i) => buttons[i] && !next[i]
    if (next.some((_, i) => pressed(i))) {
      device('gamepad')
      unlock()
    }
    const [x = 0, y = 0, rx = 0, ry = 0] = pad.axes
    const trigger = pad.buttons[7]?.value ?? 0
    if (pressed(1) || pressed(9)) back()
    else if (pressed(0)) press('pad', ms)
    if (released(0)) lift('pad', ms)
    if (pressed(2) && g.garage.draft) dispatch('spread')
    if ((pressed(2) || pressed(7)) && g.phase === 'battle') dispatch('strike')
    buttons = next
    if (g.menu || !g.active) {
      if (g.garage.draft && (Math.abs(rx) > 0.17 || Math.abs(ry) > 0.17)) {
        view.display.spin(rx * dt * 3, Math.abs(ry) > 0.17 ? ry * dt * 2 : 0)
      }
      const dx = next[14] ? -1 : next[15] ? 1 : Math.abs(x) > 0.5 ? Math.sign(x) : 0
      const dy = next[12] ? -1 : next[13] ? 1 : Math.abs(y) > 0.5 ? Math.sign(y) : 0
      const dir = dx + ',' + dy
      if ((dx || dy) && (direction !== dir || ms > nextMove)) {
        device('gamepad')
        hud.navigate(dx, dx ? 0 : dy)
        nextMove = ms + (direction === dir ? 185 : 390)
      }
      direction = dir
    }
    if (!armed() || charge || pointer) {
      stick = null
      needsNeutral = Math.max(ry, trigger) > 0.16
      return
    }
    // Lock the chosen analog control until it goes neutral. The trigger
    // has a displacement axis of its own, leaving the stick free to aim.
    const extension = stick === 'trigger' ? trigger : stick === 'stick' ? ry : Math.max(ry, trigger)
    if (extension < 0.12) {
      lastNeutral = ms
      needsNeutral = false
      if (stick) {
        stick = null
        release()
      }
    } else if (!needsNeutral) {
      if (!stick && extension > 0.16) {
        device('gamepad')
        if (g.grab(Math.max(ms - 45, lastNeutral))) stick = trigger > ry ? 'trigger' : 'stick'
      }
      if (stick === 'trigger') g.draw(ms, trigger, rx * trigger)
      else if (stick) g.draw(ms, clamp(Math.hypot(rx, ry)), rx)
    }
  }

  return {
    update(ms, dt) {
      if (xr()) return
      if (g.menu && g.active && (pointer || charge || stick)) cancel()
      if (charge && !g.pull) charge = null
      pad(ms, dt)
      if (pointer && !pointer.shop && armed() && !g.pull) {
        g.grab(ms)
        view.combat.drag(0, 0)
      }
      held(ms)
    },
    cancel,
    suspend,
    pulse(amount, ms) {
      if (previousMode === 'gamepad') vibrate(gamepad, amount, ms)
    },
  }
}
