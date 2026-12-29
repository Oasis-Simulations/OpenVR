import * as T from 'three'
import { enterXR, supports } from '../../src/xr.ts'
import { clamp, clock, hulls, mod } from './catalog.js'
import { cameraModes } from './dialogs.js'

const bolt = '#efff29',
  cyan = '#7ffaff',
  ink = '#041626'
const deadzone = (v) => Math.sign(v) * clamp((Math.abs(v) - 0.14) / 0.86)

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
  if (b.draft > 0.17 && !b.air) letters(c, 'DRAFT', 340, 176, 30, cyan)
  letters(c, clock(r.elapsed), 858, 54, 51, 'white', true)
  letters(c, 'BOOST   ' + Math.ceil(b.fuel) + ' L', 858, 119, 33, cyan)
  c.fillStyle = '#265066'
  c.fillRect(736, 148, 242, 28)
  c.fillStyle = b.fuel < 10 ? '#ff6847' : cyan
  c.fillRect(736, 148, (242 * b.fuel) / b.props.capacity, 28)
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
  letters(c, headline, 512, 70, 75, bolt, true)
  const info = done
    ? clock(b.finish) + '    /    Best lap ' + clock(Math.min(...b.lapTimes))
    : race.course.def.name +
      '    /    ' +
      hulls[b.build.id].name +
      '    /    ' +
      p.laps +
      (p.laps === 1 ? ' lap' : ' laps')
  letters(c, info, 512, 147, 37, 'white', false, 958)
  const y = choices.length > 3 ? 202 : 260
  choices.forEach(([, label], i) => {
    const at = y + i * 76
    c.fillStyle = current === i ? bolt : '#153c57'
    c.fillRect(160, at, 704, 66)
    letters(c, label, 512, at + 34, 36, current === i ? ink : 'white', true)
  })
  letters(c, 'Stick to choose    •    A or trigger to select', 512, 592, 35, cyan)
  letters(
    c,
    'Steer with the stick    •    Right trigger for throttle    •    Left trigger to brake',
    512,
    645,
    28,
    'white',
    false,
    976,
  )
  letters(
    c,
    'A to boost   •   Stick click to jump   •   B to pause   •   X for view   •   Y to center',
    512,
    686,
    28,
    'white',
    false,
    976,
  )
}

export class Headset {
  constructor(game) {
    this.game = game
    this.previous = new Set()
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
      session.addEventListener('visibilitychange', () => {
        if (session.visibilityState !== 'visible') g.pause()
        this.waitForRelease = true
      })
      this.focus = true
      this.ready = true
      this.waitForRelease = true
      this.mode = 2
      this.selected = 0
      this.lastMenu = ''
      this.lastDraw = -1
      this.previous.clear()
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
        ['exit', 'EXIT VR'],
      ]
    return [
      ['resume', this.ready ? 'START RACE' : 'RESUME'],
      ['view', 'VIEW   /   ' + cameraModes[this.mode].toUpperCase()],
      [this.ready ? 'center' : 'reset', this.ready ? 'CENTER VIEW' : 'RESET BOAT'],
      ...(this.ready ? [] : [['restart', 'RESTART']]),
      ['exit', 'EXIT VR'],
    ]
  }
  run(id) {
    const g = this.game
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
      buttons = new Set()
    let vertical = 0
    const press = (key) => buttons.has(key) && !this.previous.has(key)
    for (const src of this.session.inputSources) {
      const pad = src.gamepad
      if (!pad) continue
      const left = src.handedness === 'left',
        b = pad.buttons
      const x = deadzone(pad.axes[2] ?? pad.axes[0] ?? 0),
        y = deadzone(pad.axes[3] ?? pad.axes[1] ?? 0)
      if (Math.abs(x) > Math.abs(input.steer)) input.steer = x
      if (Math.abs(y) > Math.abs(vertical)) vertical = y
      const trigger = b[0]?.value ?? 0
      if (left) input.brake = Math.max(input.brake, trigger)
      else input.gas = Math.max(input.gas, trigger)
      if (trigger > 0.57) buttons.add('trigger')
      if (b[4]?.pressed) buttons.add(left ? 'view' : 'accept')
      if (b[5]?.pressed) buttons.add(left ? 'center' : 'back')
      if (b[1]?.pressed) buttons.add(left ? 'reset' : 'boost')
      if (b[3]?.pressed) buttons.add('jump')
    }
    if (vertical < -0.56) buttons.add('up')
    if (vertical > 0.56) buttons.add('down')
    if (!buttons.size) this.waitForRelease = false
    if (!this.waitForRelease) {
      if (press('center')) this.focus = true
      if (g.driving) {
        if (press('back')) g.pause()
        else if (press('view')) this.run('view')
        else if (press('reset')) g.action('resetBoat')
        if (press('jump')) g.input.jumpPending = true
        input.jump ||= buttons.has('jump')
        input.boost ||= buttons.has('accept') || buttons.has('boost')
      } else {
        const choices = this.choices()
        if (press('down') || press('up')) {
          this.selected = mod(this.selected + (press('down') ? 1 : -1), choices.length)
          g.audio.cue('select')
          this.haptics(0.12, 23)
        } else if (press('accept') || press('trigger')) this.run(choices[this.selected]?.[0] ?? 'resume')
        else if (press('back')) this.run(g.race.done || this.ready ? 'exit' : 'resume')
      }
    }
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
    const y = bow ? b.y + 2.18 + b.pitch * f : s.camY + (wide ? 6.38 : 3.94)
    this.panel.position.set(b.x + Math.sin(yaw) * f, y, b.z - Math.cos(yaw) * f)
    this.panel.rotation.y = -yaw
    this.rig.rotation.y = -yaw - this.homeYaw
    this.rig.position.copy(this.panel.position).sub(this.offset.copy(this.base).applyQuaternion(this.rig.quaternion))
    this.rig.updateMatrixWorld()
    this.probe.position.copy(pose.position).applyMatrix4(this.rig.matrixWorld)
    this.probe.quaternion.copy(this.rig.quaternion).multiply(this.rotation)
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
          ? String(Math.ceil(-t))
          : t < 0.84
            ? 'GO!'
            : g.race.player.wrong
              ? 'WRONG WAY'
              : t < g.hud.noticeEnd
                ? g.hud.nodes.callout.textContent
                : ''
      this.notice.plane.visible = !!text
      if (text && text !== this.lastNotice) {
        this.notice.paint()
        const c = this.notice.ctx
        c.fillStyle = '#021425db'
        c.fillRect(0, 0, 720, 151)
        letters(c, text, 360, 78, 98, bolt, true, 657)
      }
      this.lastNotice = text
    } else {
      const signature = [g.overlay, this.ready, this.mode, this.selected, g.race.elapsed].join('/')
      if (signature !== this.lastMenu) {
        menu(g, this.menu, this.choices(), this.selected, this.ready)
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
