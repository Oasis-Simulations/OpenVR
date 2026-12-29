import { clamp } from './catalog.js'

const driving = [
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ShiftLeft',
  'ShiftRight',
  'Space',
  'KeyQ',
]
const shortcuts = { KeyC: 'camera', KeyR: 'resetBoat', KeyP: 'pause' }
const deadzone = (v) => Math.sign(v) * clamp((Math.abs(v) - 0.12) / 0.88)

export class Input {
  constructor(game) {
    this.game = game
    this.device = navigator.maxTouchPoints > 0 || matchMedia('(pointer:coarse)').matches ? 'touch' : 'keys'
    this.keys = new Set()
    this.touches = new Map()
    this.wasPressed = []
    const canvas = game.stage.canvas
    addEventListener('keydown', (e) => this.down(e))
    addEventListener('keyup', (e) => this.keys.delete(e.code))
    addEventListener('blur', () => this.suspend())
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.suspend()
      game.audio.volume()
    })
    document.addEventListener('pointerdown', (e) => this.press(e))
    document.addEventListener('pointermove', (e) => this.move(e))
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
      document.addEventListener(type, (e) => this.release(e))
    canvas.addEventListener('dblclick', () => game.stage.resetView())
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (!this.preview) return
        e.preventDefault()
        const stage = game.stage
        stage.targetZoom = clamp(stage.targetZoom * Math.exp(e.deltaY * 0.0006), 0.83, 1.48)
      },
      { passive: false },
    )
    canvas.addEventListener('contextmenu', (e) => e.preventDefault())
    document.addEventListener('click', (e) => {
      const button = e.target.closest('button[data-action]')
      if (button && !button.disabled) game.action(button.dataset.action)
    })
    document.addEventListener('input', (e) => {
      const range = e.target.dataset.volume
      if (range) game.volume(range, e.target)
      if (e.target.id === 'raceNumber') {
        const field = e.target
        field.value = field.value.replace(/[^0-9]/g, '')
        if (field.value) {
          game.build.number = Number(field.value)
          game.stage.showBoat(game.build)
        }
      }
    })
    document.addEventListener('focusin', (e) => {
      if (e.target.id === 'raceNumber') e.target.select()
    })
    document.addEventListener('focusout', (e) => {
      if (e.target.id === 'raceNumber') e.target.value = String(game.build.number).padStart(2, '0')
    })
  }
  get preview() {
    return !this.game.overlay && ['lobby', 'garage'].includes(this.game.screen)
  }
  use(device) {
    if (this.device === device) return
    if (device !== 'touch' && this.touches.size) return
    this.device = device
    this.game.hud?.useDevice(device)
  }
  clear() {
    this.keys.clear()
    this.drag = null
    for (const element of this.touches.values()) element.classList.remove('held')
    this.touches.clear()
    this.game.stage.lookBack = false
  }
  suspend() {
    this.clear()
    if (this.game.driving) this.game.action('pause')
  }
  down(e) {
    const g = this.game,
      k = e.code
    if (e.ctrlKey || e.metaKey || e.altKey) {
      if ((e.ctrlKey || e.metaKey) && k === 'KeyZ' && g.screen === 'builder' && !e.target.matches('input')) {
        e.preventDefault()
        g.action('undo')
      }
      return
    }
    if (!e.repeat) g.audio.unlock()
    if (g.headset.session && !g.driving && !['Escape', 'KeyM'].includes(k)) return
    if (k === 'Escape') {
      e.preventDefault()
      if (!e.repeat) g.back()
      return
    }
    if (e.target.matches('input')) {
      if (k === 'Enter') e.target.blur()
      return
    }
    if (g.finishing && ['Enter', 'Space', 'NumpadEnter'].includes(k)) {
      e.preventDefault()
      if (!e.repeat) g.results()
      return
    }
    this.use('keys')
    if (k === 'KeyM' || k === 'KeyF') {
      if (!e.repeat) g.action(k === 'KeyF' ? 'full' : 'mute')
      return
    }
    if (g.driving) {
      if (driving.includes(k)) {
        e.preventDefault()
        this.keys.add(k)
      } else if (shortcuts[k] && !e.repeat) g.action(shortcuts[k])
      return
    }
    if (k === 'KeyP' && g.overlay === 'pause' && !e.repeat) {
      g.action('resume')
      return
    }
    if (e.target.matches('button') && ['Enter', 'Space'].includes(k)) return
    if (e.repeat && !k.startsWith('Arrow')) return
    if (k === 'Enter' || k === 'NumpadEnter') {
      e.preventDefault()
      this.confirm()
    } else if (k.startsWith('Arrow')) {
      e.preventDefault()
      if (g.screen === 'lobby' && !g.overlay && document.activeElement === document.body) {
        if (k === 'ArrowLeft' || k === 'ArrowRight') g.action('boat:' + (k === 'ArrowLeft' ? -1 : 1))
        else g.action('arena:' + ((g.p.venue + (k === 'ArrowUp' ? -1 : 1) + g.courses.length) % g.courses.length))
      } else this.navigate(k.slice(5))
    } else if (g.screen === 'lobby' && !g.overlay) {
      if (k === 'KeyB') g.action('builder')
      if (k === 'KeyX') g.action('custom')
    } else if (g.screen === 'builder' && ['Delete', 'Backspace'].includes(k)) {
      e.preventDefault()
      g.action('erase')
    }
  }
  press(e) {
    const g = this.game
    g.audio.unlock()
    if (e.pointerType === 'touch' || e.pointerType === 'pen') this.use('touch')
    const target = e.target.closest('[data-hold]')
    if (target && g.driving) {
      e.preventDefault()
      target.setPointerCapture(e.pointerId)
      target.classList.add('held')
      this.touches.set(e.pointerId, target)
    } else if (this.preview && e.target === g.stage.canvas && e.button === 0 && !this.drag) {
      const stage = g.stage
      this.drag = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        yaw: stage.targetYaw,
        elevation: stage.targetElevation,
      }
      e.target.setPointerCapture(e.pointerId)
    }
  }
  move(e) {
    const d = this.drag
    if (!d || d.id !== e.pointerId || !this.preview) return
    const stage = this.game.stage
    stage.targetYaw = d.yaw - ((e.clientX - d.x) * 5) / Math.min(innerWidth, innerHeight)
    stage.targetElevation = clamp(d.elevation + ((e.clientY - d.y) * 1.3) / innerHeight, 0.09, 1.21)
  }
  release(e) {
    if (this.drag?.id === e.pointerId) this.drag = null
    const target = this.touches.get(e.pointerId)
    if (target) {
      this.touches.delete(e.pointerId)
      if (![...this.touches.values()].includes(target)) target.classList.remove('held')
    }
  }
  get panel() {
    return this.game.overlay ? this.game.modal : this.game.ui
  }
  confirm() {
    const focused = document.activeElement
    if (this.panel.contains(focused) && focused.matches('button')) focused.click()
    else this.panel.querySelector('button.primary:not(:disabled)')?.click()
  }
  navigate(direction) {
    const sel = document.activeElement
    const list = [...this.panel.querySelectorAll('button:not(:disabled),input[type=range]')].filter(
      (el) => el.offsetWidth,
    )
    if (!list.includes(sel)) {
      ;(this.panel.querySelector('.primary:not(:disabled)') ?? list[0])?.focus()
      return
    }
    const horizontal = ['Left', 'Right'].includes(direction)
    const sign = ['Left', 'Up'].includes(direction) ? -1 : 1
    if (sel.matches('input') && horizontal) {
      sel.value = +sel.value + sign * 5
      sel.dispatchEvent(new Event('input', { bubbles: true }))
      return
    }
    const from = sel.getBoundingClientRect()
    let choice = null,
      best = Infinity
    for (const el of list) {
      if (el === sel) continue
      const to = el.getBoundingClientRect()
      const dx = to.x + to.width / 2 - from.x - from.width / 2,
        dy = to.y + to.height / 2 - from.y - from.height / 2
      const along = sign * (horizontal ? dx : dy),
        cross = Math.abs(horizontal ? dy : dx)
      if (along < 4 || along < cross * 0.26) continue
      const score = along + cross * 2.4
      if (score < best) {
        choice = el
        best = score
      }
    }
    choice?.focus()
  }
  poll(dt) {
    const g = this.game
    let pad
    if (!this.blocked)
      try {
        pad = navigator.getGamepads?.().find((p) => p?.connected && p.buttons.length >= 10)
      } catch {
        this.blocked = true
      }
    this.pad = pad
    const buttons = pad?.buttons.map((b) => b.pressed) ?? []
    const pressed = (i) => buttons[i] && !this.wasPressed[i]
    const axis = deadzone(pad?.axes[0] ?? 0)
    const spin = deadzone(pad?.axes[2] ?? 0),
      tilt = deadzone(pad?.axes[3] ?? 0)
    if (this.preview && (spin || tilt)) {
      const stage = g.stage
      stage.targetYaw -= spin * dt * 2.38
      stage.targetElevation = clamp(stage.targetElevation + tilt * dt * 1.04, 0.09, 1.21)
    }
    const gas = pad?.buttons[7]?.value ?? 0,
      brake = pad?.buttons[6]?.value ?? 0
    if (!g.headset.session && pad && (Math.abs(axis) > 0.18 || buttons.some(Boolean) || gas > 0.1 || brake > 0.1)) {
      this.use('pad')
      g.audio.unlock()
      if (g.finishing) {
        if (pressed(0) || pressed(1) || pressed(9)) g.results()
      } else if (pressed(9))
        g.action(
          g.driving
            ? 'pause'
            : g.overlay === 'pause'
              ? 'resume'
              : g.screen === 'lobby' && !g.overlay
                ? 'start'
                : 'back',
        )
      else if (g.driving) {
        if (pressed(2)) g.action('resetBoat')
        if (pressed(3)) g.action('camera')
      } else if (pressed(1)) g.back()
      else if (pressed(0)) this.confirm()
      else if (this.preview && g.screen === 'lobby' && (pressed(4) || pressed(5)))
        g.action('boat:' + (pressed(4) ? -1 : 1))
      else for (const [i, dir] of ['Up', 'Down', 'Left', 'Right'].entries()) if (pressed(i + 12)) this.navigate(dir)
    }
    this.wasPressed = buttons
    const key = (...keys) => keys.some((k) => this.keys.has(k))
    const held = (name) => {
      for (const el of this.touches.values()) if (el.dataset.hold === name) return true
      return false
    }
    const left = key('KeyA', 'ArrowLeft') || held('left')
    const right = key('KeyD', 'ArrowRight') || held('right')
    g.stage.lookBack = !!(g.driving && (key('KeyQ') || buttons[5]))
    return {
      steer: left || right ? Number(right) - Number(left) : axis,
      gas: key('KeyW', 'ArrowUp') || held('gas') ? 1 : gas,
      brake: key('KeyS', 'ArrowDown') || held('brake') ? 1 : brake,
      boost: !!(key('ShiftLeft', 'ShiftRight', 'Space') || held('boost') || buttons[0]),
    }
  }
  rumble(strength, duration) {
    if (this.device !== 'pad' || !this.game.p.motion) return
    const actuator = this.pad?.vibrationActuator
    actuator
      ?.playEffect?.('dual-rumble', { duration, strongMagnitude: strength, weakMagnitude: strength * 0.55 })
      ?.catch(() => {})
  }
}
