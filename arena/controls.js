import { clamp } from './match.js'

export function controls(state, canvas, action, look, unlock) {
  const held = new Set(), touches = new Map()
  const keyMap = { KeyB: 'buy', KeyQ: 'ability0', KeyE: 'ability1', KeyC: 'ability2', KeyR: 'reload',
    KeyH: 'help', KeyF: 'switch', Digit1: 'rifle', Digit2: 'pistol', Escape: 'pause', Enter: 'start' }
  let locked = false, requesting = false, entering = state.picker
  let gripStart = null, fireTap = false
  let mouse = false, aim = false, trigger = false, modifier = false, previous = new Set(), turn = 0
  let lastX = 0, lastY = 0, drag = false, lastMode = ''
  const buttons = state.picker ? null : document.getElementById('actions')
  const active = () => state.screen === 'game'

  function clear() {
    gripStart = null
    held.clear()
    touches.clear()
    mouse = fireTap = aim = drag = false
    state.stick.x = state.stick.y = 0
  }
  function pause() {
    clear()
    if (active() && !state.xr) action('pause')
  }
  function layout(items) {
    state.buttons = items
    if (!buttons) return
    if (state.xr) { if (buttons.childElementCount) buttons.replaceChildren(); lastMode = ''; return }
    const mode = items.map(i => i.id + i.label + i.x + i.y + i.w).join(',')
    if (lastMode === mode) return
    lastMode = mode
    buttons.replaceChildren()
    for (const { id, label, x, y, w, h } of items) {
      const b = document.createElement('button')
      b.style.cssText = 'left:' + x * 100 + '%;top:' + y * 100 + '%;width:' + w * 100 + '%;height:' + h * 100 + '%'
      b.textContent = label
      b.dataset.action = id
      b.onpointerenter = b.onfocus = () => { state.focus = id }
      b.onpointerleave = b.onblur = () => { if (state.focus === id) state.focus = null }
      b.onpointerdown = e => {
        unlock()
        if (id === 'fire') { b.setPointerCapture(e.pointerId); mouse = fireTap = true }
      }
      if (id === 'fire') b.onpointerup = b.onpointercancel = () => { mouse = false }
      b.onclick = () => { if (id !== 'fire') action(id) }
      buttons.append(b)
    }
  }

  // A game mounted inside the headset does not own the page's controls.
  const input = { layout, read, clear, capture, aim: () => aim || modifier }
  if (state.picker) return input

  document.addEventListener('keydown', e => {
    if (state.xr || e.metaKey || e.ctrlKey || e.altKey) return
    if (e.code === 'Enter' && document.activeElement?.tagName === 'BUTTON') return
    held.add(e.code)
    const id = keyMap[e.code]
    if (id && !e.repeat) {
      e.preventDefault()
      unlock()
      action(id)
    }
  })
  document.addEventListener('keyup', e => held.delete(e.code))
  async function capture() {
    if (!canvas.requestPointerLock || requesting || document.pointerLockElement) return
    requesting = true
    try {
      await canvas.requestPointerLock()
      if (!active() && document.pointerLockElement === canvas) document.exitPointerLock()
    } catch {
      // Embedded views can deny lock. Mouse drag remains available in that case.
    } finally { requesting = false }
  }
  document.addEventListener('pointerlockchange', () => {
    const wasLocked = locked
    locked = document.pointerLockElement === canvas
    if (wasLocked && !locked && active() && !state.xr) pause()
  })
  window.addEventListener('blur', pause)
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause() })
  document.addEventListener('contextmenu', e => e.preventDefault())
  canvas.onpointerdown = e => {
    if (state.xr) return
    unlock()
    if (!active()) return
    if (e.pointerType === 'touch') {
      e.preventDefault()
      state.touch = true
      canvas.setPointerCapture(e.pointerId)
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY, walk: e.clientX < innerWidth * .4 })
      return
    }
  }
  // Pointer events only report the first button pressed and the final release.
  // Mouse events preserve independent aim and fire while chording both buttons.
  canvas.onmousedown = e => {
    if (!active() || state.xr) return
    if (!document.pointerLockElement) {
      capture()
      lastX = e.clientX; lastY = e.clientY
      drag = true
    }
    if (e.button === 0) mouse = fireTap = true
    if (e.button === 2) aim = true
  }
  document.addEventListener('pointermove', e => {
    if (!active() || state.xr) return
    const touch = touches.get(e.pointerId)
    if (touch) {
      const dx = e.clientX - touch.x, dy = e.clientY - touch.y
      if (touch.walk) {
        state.stick.x = clamp(dx / 55, -1, 1)
        state.stick.y = clamp(dy / 55, -1, 1)
      } else {
        look(dx * .005, dy * .005)
        touch.x = e.clientX; touch.y = e.clientY
      }
    } else if (document.pointerLockElement === canvas) {
      look(e.movementX * .00205, e.movementY * .00205)
    } else if (drag) {
      look((e.clientX - lastX) * .004, (e.clientY - lastY) * .004)
      lastX = e.clientX; lastY = e.clientY
    }
  })
  const release = e => {
    if (touches.get(e.pointerId)?.walk) state.stick.x = state.stick.y = 0
    touches.delete(e.pointerId)
  }
  document.addEventListener('mouseup', e => {
    if (e.button === 0) mouse = false
    if (e.button === 2) aim = false
    if (!e.buttons) drag = false
  })
  document.addEventListener('pointerup', release)
  document.addEventListener('pointercancel', release)
  window.addEventListener('wheel', e => { if (active() && !state.xr && e.deltaY) action('switch') })

  function navigate(delta) {
    const items = state.buttons.filter(b => state.screen === 'buy' || !b.id.startsWith('ability'))
    const i = items.findIndex(b => b.id === state.focus)
    state.focus = items[(Math.max(i, 0) + delta + items.length) % items.length]?.id
  }
  function read(dt, sources) {
    const next = new Set()
    const pressed = (pad, k) => !!pad?.buttons[k]?.pressed
    const axis = n => Math.abs(n || 0) <= .17 ? 0 : Math.sign(n) * (Math.min(Math.abs(n), 1) - .17) / .83
    let x = 0, y = 0, yaw = 0
    if (state.xr) {
      if (state.pinch) next.add('fire')
      if (state.gesture?.menu) next.add('pause')
      let gripPresent = false
      for (const source of sources) {
        const pad = source.gamepad
        if (!pad || source.hand || source.handedness === 'none') continue
        const left = source.handedness === 'left'
        if (left) {
          x = axis(pad.axes[2]); y = axis(pad.axes[3])
          gripPresent = true
          if (pressed(pad, 1)) gripStart ??= performance.now()
          else if (gripStart != null) {
            if (active() && performance.now() - gripStart < 350) next.add('switch')
            gripStart = null
          }
        }
        else yaw = axis(pad.axes[2])
        for (const [i, id] of Object.entries(left ? { 0: 'aim', 4: 'reload', 5: 'buy' }
          : { 0: 'fire', 1: 'ability2', 3: 'pause', 4: 'ability0', 5: 'ability1' })) if (pressed(pad, i)) next.add(id)
      }
      if (!gripPresent) gripStart = null
      if (active() && !state.match.room && Math.abs(yaw) > .65 && !turn) { turn = Math.sign(yaw); look(turn * Math.PI / 6, 0) }
      if (Math.abs(yaw) < .32) turn = 0
    } else {
      const pad = Array.from(navigator.getGamepads?.() ?? []).find(p => p && p.mapping === 'standard')
      state.pad = !!pad
      if (pad) {
        x = axis(pad.axes[0]); y = axis(pad.axes[1])
        if (active()) {
          const speed = n => axis(n) * Math.abs(axis(n)) * dt * 3.15
          look(speed(pad.axes[2]), speed(pad.axes[3]))
        }
        for (const [i, id] of ['ability0', 'ability1', 'reload', 'buy', 'switch', 'ability2', 'aim', 'fire', 'help', 'pause', '', '', 'prev', 'next', 'prev', 'next'].entries()) {
          if (id && pressed(pad, i)) next.add(id)
        }
      }
      x += Number(held.has('KeyD')) - Number(held.has('KeyA')) + state.stick.x
      y += Number(held.has('KeyS')) - Number(held.has('KeyW')) + state.stick.y
    }
    // A trigger or pinch used to launch the game must be released first.
    if (entering) { previous = next; entering = false }
    modifier = next.has('aim')
    const playing = active()
    trigger = playing && next.has('fire') && !previous.has('wait')
    if (!playing && next.has('fire')) next.add('wait')
    if (previous.has('wait') && next.has('fire')) next.add('wait')
    for (const id of next) {
      if (previous.has(id) || id === 'aim' || id === 'wait') continue
      if (!playing && (id === 'fire' || id === 'ability0')) {
        if (state.focus) action(state.focus)
        else if (state.match.room && state.screen === 'welcome' && id === 'fire') action('reload')
        else if (id === 'ability0' && state.screen === 'welcome') action('start')
      } else if (!playing && (id === 'prev' || id === 'next')) navigate(id === 'next' ? 1 : -1)
      else if (id !== 'fire') action(id)
    }
    previous = next
    // A quick tap may start and end between two rendered frames.
    const firing = mouse || fireTap || trigger
    fireTap = false
    return { x, y, firing, aiming: aim || modifier }
  }
  return input
}
