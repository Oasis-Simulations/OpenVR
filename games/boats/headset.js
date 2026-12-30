import * as T from 'three'
import { enterXR, supports } from '../../src/xr.ts'
import { clamp, clock, difficulties, hulls, mod } from './catalog.js'
import { cameraModes } from './dialogs.js'

const bolt = '#efff29',
  cyan = '#7ffaff',
  ink = '#041626'
function deadzone(v) {
  const response = clamp((Math.abs(v) - 0.13) / 0.87)
  return Math.sign(v) * response * (0.68 + 0.32 * response)
}
const pressure = (button) => button?.value ?? (button?.pressed ? 1 : 0)

function surface(w, h, width) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.generateMipmaps = false
  map.minFilter = T.LinearFilter
  const mat = new T.MeshBasicMaterial({
    map,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    fog: false,
  })
  const plane = new T.Mesh(new T.PlaneGeometry(width, (width * h) / w), mat)
  plane.layers.set(3)
  plane.renderOrder = 100
  const ctx = canvas.getContext('2d')
  return {
    plane,
    ctx,
    paint() {
      ctx.clearRect(0, 0, w, h)
      map.needsUpdate = true
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
    },
  }
}

function letters(c, value, x, y, size, color = 'white', headline = false, max = 999) {
  c.fillStyle = color
  c.font = (headline ? 'italic 900 ' : '700 ') + size + 'px ' + (headline ? 'Exo' : 'Condensed')
  c.fillText(value, x, y, max)
}

function dashboard(game, display) {
  const { race: r, p, hud } = game
  const b = r.player
  display.paint()
  const c = display.ctx
  c.fillStyle = '#021425eb'
  c.beginPath()
  c.roundRect(4, 4, 1016, 202, 32)
  c.fill()
  c.strokeStyle = '#d6f9ffb3'
  c.lineWidth = 4
  c.stroke()
  c.drawImage(hud.ctx.canvas, 10, 6, 193, 193)
  letters(c, 'POS', 263, 43, 32)
  letters(c, b.position + '/' + r.order.length, 263, 117, 58, bolt, true, 130)
  letters(c, 'LAP', 403, 43, 32)
  letters(c, b.lap + '/' + r.laps, 403, 117, 58, 'white', true, 108)
  const value = Math.round(Math.abs(b.v) * (p.units ? 3.6 : 2.23694))
  letters(c, value, 591, 80, 100, b.boost ? cyan : 'white', true, 213)
  letters(c, p.units ? 'KM/H' : 'MPH', 591, 157, 34)
  const draft = b.draft > 0.17 && !b.air
  const loading = r.time < 0
  const turn = hud.turnDirection
  const line = turn ? (turn < 0 ? '‹‹  LEFT' : 'RIGHT  ››') : draft ? 'DRAFT' : hud.field.gap.toUpperCase()
  if (line) letters(c, line, 341, 175, turn ? 39 : 33, turn ? bolt : draft ? cyan : 'white', !!turn, 265)
  letters(c, loading ? 'LAUNCH' : clock(r.elapsed), 858, 54, 51, loading ? bolt : 'white', true)
  const fuel = 'BOOST   ' + Math.ceil(b.fuel) + ' L'
  letters(c, loading ? (b.spool >= 0.9 ? 'READY' : 'R TRIGGER') : fuel, 858, 115, 33, loading ? bolt : cyan)
  c.fillStyle = '#265066'
  c.fillRect(736, 148, 242, 28)
  c.fillStyle = loading ? bolt : b.fuel < 10 ? '#ff6847' : cyan
  c.fillRect(736, 148, 242 * (loading ? b.spool : b.fuel / b.props.capacity), 28)
  for (const side of [-1, 1]) {
    const strength = side < 0 ? hud.field.left : hud.field.right
    if (strength < 0.1) continue
    c.fillStyle = strength > 0.57 ? '#ffad30' : bolt
    c.beginPath()
    c.moveTo(512 + side * 512, 105)
    c.lineTo(512 + side * 474, 60)
    c.lineTo(512 + side * 474, 150)
    c.closePath()
    c.fill()
  }
}

function setupRows(game) {
  return [
    ['difficulty', 'Difficulty', difficulties],
    ['venue', 'Arena', game.courses.map((c) => c.def.name)],
    ['boat', 'Boat', hulls.map((h) => h.name)],
    ['laps', 'Laps', [1, 2, 3, 4, 5], 1],
    ['opponents', 'Opponents', Array.from({ length: 11 }, (_, i) => i + 1), 1],
    ['assist', 'Steering assist', ['Off', 'Light', 'Full']],
    ['auto', 'Auto throttle', ['Off', 'On']],
  ]
}

function setupMenu(display, setup, current) {
  display.paint()
  const c = display.ctx
  c.fillStyle = '#041627f7'
  c.fillRect(0, 0, 1024, 720)
  c.fillStyle = bolt
  c.fillRect(0, 0, 1024, 8)
  letters(c, 'RACE SETUP', 512, 59, 58, bolt, true)
  letters(c, 'Stick up / down to choose     •     Left / right to change', 512, 121, 32, cyan)
  setup.rows.forEach(([key, label, options], index) => {
    const at = 155 + index * 63
    const active = current === index
    const text = active ? ink : 'white'
    c.fillStyle = active ? bolt : '#14364e'
    c.fillRect(64, at, 896, 56)
    letters(c, label.toUpperCase(), 276, at + 30, 32, text)
    letters(c, String(options[setup.index[key]]).toUpperCase(), 695, at + 30, 34, text, true, 346)
    letters(c, '‹', 478, at + 24, 51, text)
    letters(c, '›', 913, at + 24, 51, text)
  })
  letters(c, 'RIGHT TRIGGER OR A TO START A NEW RACE', 512, 638, 34, bolt, true, 936)
  letters(c, 'B to cancel', 512, 688, 31)
}

function menu(game, display, choices, current, ready) {
  display.paint()
  const { race, p } = game,
    b = race.player,
    c = display.ctx
  const done = race.done
  c.fillStyle = '#041627f2'
  c.fillRect(0, 0, 1024, 720)
  c.fillStyle = bolt
  c.fillRect(0, 0, 1024, 8)
  const headline = done
    ? b.position === 1
      ? 'VICTORY'
      : 'FINISH   ' + b.position + ' / ' + race.boats.length
    : ready
      ? 'WAKE RUSH'
      : 'PAUSED'
  letters(c, headline, 512, 63, 68, bolt, true)
  const info = done
    ? clock(b.finish) + '    /    Best lap ' + clock(Math.min(...b.lapTimes))
    : [
        race.course.def.name,
        hulls[b.build.id].name,
        difficulties[race.level],
        p.laps + (p.laps === 1 ? ' lap' : ' laps'),
      ].join('    /    ')
  letters(c, info, 512, 130, 36, 'white', false, 958)
  const y = done ? 203 : 169
  choices.forEach(([, label], i) => {
    const at = y + i * 68
    c.fillStyle = current === i ? bolt : '#153c57'
    c.fillRect(124, at, 776, 58)
    letters(c, label, 512, at + 31, 34, current === i ? ink : 'white', true, 729)
  })
  letters(c, 'Stick to choose    •    Right trigger or A to select', 512, done ? 455 : 534, 32, cyan)
  const at = done ? 513 : 565
  const controls = [
    ['EITHER STICK', 'Steer'],
    ['RIGHT TRIGGER', 'Throttle'],
    ['EITHER GRIP', 'Boost'],
    ['LEFT TRIGGER', 'Brake'],
  ]
  controls.forEach(([key, action], i) => {
    const x = 26 + i * 244
    c.fillStyle = i === 2 ? '#0a596a' : '#163449'
    c.fillRect(x, at, 238, 91)
    letters(c, key, x + 119, at + 25, 29, i === 2 ? cyan : '#acccdb')
    letters(c, action.toUpperCase(), x + 119, at + 65, 33, 'white', true)
  })
  letters(
    c,
    'Click stick to jump    •    B  Pause    •    X  View    •    Y  Recenter',
    512,
    done ? 652 : 687,
    32,
    'white',
    false,
    972,
  )
}

export class Headset {
  constructor(game) {
    this.game = game
    this.previous = new Set()
    this.held = new Set()
    this.squeezed = new Set()
    this.available = false
    this.opening = false
    this.session = null
    supports('immersive-vr').then((ok) => {
      this.available = ok
      if (ok) game.renderMenu()
    })
  }
  init() {
    this.rig = new T.Group()
    this.camera = new T.PerspectiveCamera(70, 1, 0.065, 1550)
    this.camera.layers.enable(3)
    this.rig.add(this.camera)
    this.base = new T.Vector3()
    this.offset = new T.Vector3()
    this.forward = new T.Vector3()
    this.rotation = new T.Quaternion()
    this.probe = new T.PerspectiveCamera(112, 1.24, 0.065, 1550)
    this.panel = new T.Group()
    this.dashboard = surface(1024, 210, 1.39)
    this.menu = surface(1024, 720, 1.97)
    this.notice = surface(720, 151, 1.28)
    this.panel.add(this.dashboard.plane, this.menu.plane, this.notice.plane)
    this.menu.plane.position.set(0, -0.09, -1.86)
    this.dashboard.plane.position.set(0, -0.64, -1.76)
    this.dashboard.plane.rotation.x = -0.34
    this.notice.plane.position.set(0, 0.47, -2.13)
  }
  async enter() {
    if (this.session || this.opening || this.game.screen !== 'lobby') return
    const g = this.game,
      r = g.stage.renderer
    this.opening = true
    g.input.clear()
    g.audio.unlock()
    try {
      if (!this.rig) this.init()
      r.xr.setFramebufferScaleFactor([0.78, 1, 0.63][g.p.quality])
      const session = await enterXR(r)
      this.session = session
      session.addEventListener('end', () => this.end(), { once: true })
      // Some controllers provide squeeze events without an xr-standard
      // grip axis. Don't double-count devices that report both.
      session.addEventListener('squeezestart', ({ inputSource }) => this.squeezed.add(inputSource))
      session.addEventListener('squeezeend', ({ inputSource }) => this.squeezed.delete(inputSource))
      session.addEventListener('inputsourceschange', ({ removed }) => {
        for (const source of removed) this.squeezed.delete(source)
      })
      session.addEventListener('visibilitychange', () => {
        this.squeezed.clear()
        if (session.visibilityState !== 'visible') g.pause()
        this.waitForRelease = true
      })
      this.focus = true
      this.ready = true
      this.setup = null
      this.waitForRelease = true
      this.mode = 2
      this.selected = 0
      this.lastMenu = ''
      this.lastDraw = -1
      this.previous.clear()
      this.squeezed.clear()
      this.acceptHeld = false
      document.body.dataset.vr = 'true'
      g.stage.scene.add(this.rig, this.panel)
      g.start()
      g.pause()
    } catch {
      if (this.session) await this.session.end().catch(() => {})
      g.notice('VR unavailable. Check the headset connection and site permissions.')
    } finally {
      this.opening = false
    }
  }
  end() {
    const g = this.game
    this.session = null
    this.squeezed.clear()
    this.rig.removeFromParent()
    this.panel.removeFromParent()
    g.stage.renderer.xr.enabled = false
    delete document.body.dataset.vr
    g.input.clear()
    if (this.ready) g.home()
    else g.pause()
    g.last = 0
    g.dirty = true
    g.stage.resize()
  }
  choices() {
    if (this.game.race.done)
      return [
        ['restart', 'RACE AGAIN'],
        ['setup', 'RACE SETUP'],
        ['exit', 'EXIT VR'],
      ]
    return [
      ['resume', this.ready ? 'HOLD RIGHT TRIGGER TO RACE' : 'RESUME'],
      ...(this.ready ? [['setup', 'RACE SETUP']] : []),
      ['view', 'VIEW   /   ' + cameraModes[this.mode].toUpperCase()],
      [this.ready ? 'center' : 'reset', this.ready ? 'CENTER VIEW' : 'RESET BOAT'],
      ...(this.ready ? [] : [['setup', 'RESTART  /  RACE SETUP']]),
      ['exit', 'EXIT VR'],
    ]
  }
  run(id) {
    const g = this.game
    if (id === 'setup') {
      const rows = setupRows(g)
      const index = {}
      for (const [key, , , min = 0] of rows) index[key] = Number(g.p[key]) - min
      this.setup = { rows, index, previous: this.selected }
      this.selected = 0
      this.lastMenu = ''
      return
    }
    if (id === 'apply') {
      for (const [key, , , min = 0] of this.setup.rows) {
        const value = this.setup.index[key] + min
        g.p[key] = key === 'auto' ? Boolean(value) : value
      }
      g.save()
      this.setup = null
      id = 'restart'
    }
    if (id === 'view') {
      this.mode = (this.mode + 1) % 3
      return
    }
    if (id === 'center') {
      this.focus = true
      return
    }
    if (id === 'exit') {
      this.session.end().catch(() => {})
      return
    }
    this.ready = false
    this.selected = 0
    g.action(id === 'reset' ? 'resetBoat' : id)
  }
  haptics(strength, ms) {
    if (!this.session || !this.game.p.motion) return
    for (const src of this.session.inputSources)
      src.gamepad?.hapticActuators?.[0]?.pulse?.(strength, ms)?.catch(() => {})
  }
  controls(input) {
    const g = this.game,
      buttons = this.held
    buttons.clear()
    let vertical = 0
    const press = (key) => buttons.has(key) && !this.previous.has(key)
    for (const src of this.session.inputSources) {
      const pad = src.gamepad
      if (!pad?.buttons[1] && this.squeezed.has(src)) buttons.add('boost')
      if (!pad) continue
      const left = src.handedness === 'left',
        b = pad.buttons
      const x = deadzone(pad.axes[2] ?? pad.axes[0] ?? 0),
        y = deadzone(pad.axes[3] ?? pad.axes[1] ?? 0)
      if (Math.abs(x) > Math.abs(input.steer)) input.steer = x
      if (Math.abs(y) > Math.abs(vertical)) vertical = y
      // Ignore resting pressure on the brake. Losing thrust because the
      // opposite index finger is touching its trigger feels like a stall.
      const trigger = clamp((pressure(b[0]) - 0.055) / 0.915)
      if (left) input.brake = Math.max(input.brake, trigger)
      else {
        input.gas = Math.max(input.gas, trigger)
        if (trigger > (this.previous.has('trigger') ? 0.28 : 0.54)) buttons.add('trigger')
      }
      if (b[4]?.pressed) buttons.add(left ? 'view' : 'accept')
      if (b[5]?.pressed) buttons.add(left ? 'center' : 'back')
      if (pressure(b[1]) > (this.previous.has('boost') ? 0.23 : 0.46)) buttons.add('boost')
      if (b[3]?.pressed) buttons.add('jump')
    }
    if (this.setup && Math.abs(input.steer) > Math.abs(vertical)) {
      if (Math.abs(input.steer) > 0.54) buttons.add(input.steer < 0 ? 'left' : 'right')
    } else if (Math.abs(vertical) > 0.54) buttons.add(vertical < 0 ? 'up' : 'down')
    if (!buttons.has('accept')) this.acceptHeld = false
    if (!buttons.has('trigger') && !buttons.has('accept') && !buttons.has('back')) this.waitForRelease = false
    if (!this.waitForRelease) {
      if (press('center')) this.focus = true
      if (g.driving) {
        if (press('back')) g.pause()
        else if (press('view')) this.run('view')
        if (press('jump')) g.input.jumpPending = true
        input.jump ||= buttons.has('jump')
        input.boost ||= buttons.has('boost') || (buttons.has('accept') && !this.acceptHeld)
      } else {
        const choices = this.setup?.rows ?? this.choices()
        if (this.setup && press('back')) {
          this.selected = this.setup.previous
          this.setup = null
          this.lastMenu = ''
          g.audio.cue('back')
        } else if (this.setup && (press('left') || press('right'))) {
          const [key, , options] = choices[this.selected]
          const { index } = this.setup
          index[key] = mod(index[key] + (press('left') ? -1 : 1), options.length)
          this.lastMenu = ''
          g.audio.cue('select')
          this.haptics(0.12, 23)
        } else if (press('down') || press('up')) {
          this.selected = mod(this.selected + (press('down') ? 1 : -1), choices.length)
          g.audio.cue('select')
          this.haptics(0.12, 23)
        } else if (press('accept') || press('trigger')) {
          this.acceptHeld = buttons.has('accept')
          this.run(this.setup ? 'apply' : (choices[this.selected]?.[0] ?? 'resume'))
        } else if (press('back')) this.run(g.race.done || this.ready ? 'exit' : 'resume')
      }
    }
    this.held = this.previous
    this.previous = buttons
  }
  render(frame, dt, now) {
    const g = this.game,
      s = g.stage,
      r = s.renderer,
      b = g.race.view
    const viewer = frame.getViewerPose(r.xr.getReferenceSpace())
    if (!viewer) return
    const pose = viewer.transform
    this.rotation.copy(pose.orientation)
    if (this.focus) {
      this.base.copy(pose.position)
      this.forward.set(0, 0, -1).applyQuaternion(this.rotation)
      this.homeYaw = Math.atan2(-this.forward.x, -this.forward.z)
      this.focus = false
    }
    s.viewRace(dt)
    // Keep a level horizon. The tracked camera moves freely relative to
    // a seated origin. No chassis roll, artificial zoom or impact shake.
    const bow = this.mode === 2,
      wide = this.mode === 1
    const yaw = bow ? b.yaw : s.direction
    const f = bow ? 1.29 : wide ? -17.5 : -10.4
    const y = bow ? 2.18 + s.camY * 0.72 + b.y * 0.28 + b.pitch * f * 0.42 : s.camY + (wide ? 6.38 : 3.94)
    this.panel.position.set(b.x + Math.sin(yaw) * f, y, b.z - Math.cos(yaw) * f)
    this.panel.rotation.y = -yaw
    this.rig.rotation.y = -yaw - this.homeYaw
    this.rig.position
      .copy(this.panel.position)
      .sub(this.offset.copy(this.base).applyQuaternion(this.rig.quaternion))
    this.rig.updateMatrixWorld()
    this.probe.position.copy(pose.position).applyMatrix4(this.rig.matrixWorld)
    this.probe.quaternion.copy(this.rig.quaternion).multiply(this.rotation)
    this.forward.set(0, 0, -1).applyQuaternion(this.probe.quaternion)
    this.listenerYaw = Math.atan2(this.forward.x, -this.forward.z)
    s.cull(this.probe, viewer.views, this.rig)
    this.menu.plane.visible = !g.driving
    this.dashboard.plane.visible = g.driving
    this.notice.plane.visible = false
    if (g.driving) {
      this.lastMenu = ''
      if (now - this.lastDraw > 32 || now < this.lastDraw) {
        g.hud.update(null)
        dashboard(g, this.dashboard)
        this.lastDraw = now
      }
      const t = g.race.time
      const text =
        t < 0
          ? Math.ceil(-t) + '   /   ' + g.hud.tip
          : t < 0.84
            ? 'GO!'
            : g.race.player.wrong
              ? 'WRONG WAY'
              : t < g.hud.noticeEnd
                ? g.hud.nodes.callout.textContent
                : g.hud.tip
      this.notice.plane.visible = !!text
      if (text && text !== this.lastNotice) {
        this.notice.paint()
        const c = this.notice.ctx
        c.fillStyle = '#021425db'
        c.fillRect(0, 0, 720, 151)
        if (t < 0) {
          letters(c, text[0], 94, 78, 106, bolt, true)
          letters(c, g.hud.tip.toUpperCase(), 423, 78, 42, 'white', false, 518)
        } else letters(c, text, 360, 78, text.length < 9 ? 98 : 52, bolt, true, 657)
      }
      this.lastNotice = text
    } else {
      const signature = [g.overlay, this.ready, this.mode, this.selected, g.race.elapsed].join('/')
      if (signature !== this.lastMenu) {
        if (this.setup) setupMenu(this.menu, this.setup, this.selected)
        else menu(g, this.menu, this.choices(), this.selected, this.ready)
        this.lastMenu = signature
      }
    }
    // A single center-eye reflection texture is shared by the stereo views.
    // Disable XR just for the offscreen pass so Three uses the mirror camera.
    r.xr.enabled = false
    try {
      s.ocean.render(r, s.scene, this.probe, [0.25, 0.33, 0.18][g.p.quality])
    } finally {
      r.xr.enabled = true
    }
    r.render(s.scene, this.camera)
  }
}
