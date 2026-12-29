import * as T from 'three'
import { stationPose, stationOrder, nearestStation, walk, clamp, movable, seasonings } from './layout.js'
import { pointerMotion } from './motion.js'

const REACH = 2.17
const now = () => performance.now() * 0.001
const xz = new T.Vector3(),
  direction = new T.Vector3(),
  pointer = new T.Vector2(),
  raycaster = new T.Raycaster()
const isMenuKey = (e) => e.metaKey || e.ctrlKey || e.altKey
const moves = [
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ShiftLeft',
  'ShiftRight',
]
function gestureFor(g, id) {
  const held = g.hands[0]
  if (
    held === 'knife' &&
    ((g.loc(id) === 'board' && !g.chopped(id)) || (id === 'board' && g.guide().gesture === 'cut'))
  )
    return 'cut'
  if (
    (held === 'whisk' && id === 'mix' && g.cook.whisk < 5) ||
    (held === 'spoon' && (id === 'pan' || id === 'pot')) ||
    (held === 'spatula' && id === 'pan' && g.guide().gesture === 'stir')
  )
    return 'stir'
  if (held === 'tongs' && id === 'pan' && g.loc('steak') === 'pan' && g.guide().gesture === 'flip')
    return 'flip'
  if (
    (seasonings.includes(held) && ['plate', 'mix', 'sheet', 'rest', 'pot', 'pan', 'steak'].includes(id)) ||
    (held === 'mix' && id === 'pan') ||
    (held === 'ladle' && g.load.ladle && id === 'plate')
  )
    return 'pour'
}
export function desktopInput(app, view, g, volumes, visuals) {
  const { pose, camera, renderer } = view
  const canvas = renderer.domElement
  let hover = null,
    press = null,
    point = null,
    lastJump = 0,
    fade = 0,
    bob = 0,
    stickId,
    joyX = 0,
    joyY = 0
  const keys = new Set()
  function project(o) {
    if (!o?.center) return
    const v = xz.copy(o.center).project(camera)
    if (v.z >= 1 || v.z < 0) return
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    const x = (v.x + 1) * w * 0.5,
      y = (1 - v.y) * h * 0.5
    const distance = o.center.distanceTo(camera.position)
    const radius = Math.abs((o.w * h) / (4 * Math.tan((camera.fov * Math.PI) / 360) * distance))
    return { x, y, radius, distance, visible: x > 16 && x < w - 16 && y > 20 && y < h - 30 }
  }
  function ray(x, y) {
    pointer.set((2 * x) / canvas.clientWidth - 1, 1 - (2 * y) / canvas.clientHeight)
    raycaster.setFromCamera(pointer, camera)
    return volumes.raycast(raycaster.ray)
  }
  function active() {
    if (g.paused) return
    if (press?.motion) return volumes.get(press.hit.id)
    if (hover && hover.id !== 'surface') return hover
    const guide = g.guide()
    if (g.assist) {
      const o = volumes.get(guide.target),
        v = project(o)
      if (v?.visible && v.distance <= REACH) return o
    }
    if (!point || !g.assist) {
      const center = ray(canvas.clientWidth * 0.5, canvas.clientHeight * 0.5)
      if (center?.id !== 'surface') return center
    }
  }
  function cancel() {
    keys.clear()
    press = null
    hover = null
    point = null
    resetStick()
    visuals.pointers[0].drag = null
    visuals.gestures[0] = null
    canvas.classList.remove('dragging')
  }
  function go(id, focus) {
    cancel()
    const o = focus && volumes.get(focus)
    const start = stationPose(id, o)
    Object.assign(pose, start)
    camera.fov = Math.min(85, 63 + Math.max(0, 1.22 - camera.aspect) * 24)
    camera.updateProjectionMatrix()
    camera.position.set(pose.x, pose.eye, pose.z)
    if (o) {
      direction.copy(o.center).sub(camera.position)
      const yaw = Math.atan2(-direction.x, -direction.z),
        pitch = Math.atan2(direction.y, Math.hypot(direction.x, direction.z))
      const yawDiff = Math.atan2(Math.sin(yaw - start.yaw), Math.cos(yaw - start.yaw))
      const fit = Math.max(0.08, Math.min(0.44, camera.aspect * 0.285))
      pose.yaw += yawDiff - clamp(yawDiff, -fit, fit)
      pose.pitch += pitch - start.pitch - clamp(pitch - start.pitch, -0.19, 0.15)
    }
    bob = 0
    view.updateCamera()
    if (g.motion) {
      lastJump = now()
      fade = 1
    }
  }
  function apply(hit, opts = {}) {
    if (!hit) return false
    const { id } = hit
    const distance = hit.distance ?? hit.center.distanceTo(camera.position)
    if (distance > REACH && id !== 'surface') {
      go(hit.station, id)
      return false
    }
    if (distance > REACH) return false
    const point = volumes.relative(id, hit.point)
    const result = app.use(id, 0, { point, ...opts })
    hover = null
    return result
  }
  function interact(reverse = false) {
    const id = active()?.id
    const guide = g.guide()
    if (guide.wait && (!id || id === guide.target) && g.assist) {
      g.hurry = !g.hurry
      return
    }
    const hit = active()
    if (!hit) {
      if (g.assist) app.help()
      else g.feedback('Aim at an ingredient, tool or work surface.')
    } else apply(hit, { reverse })
    point = null
    hover = null
  }
  function down(e) {
    if (g.paused || renderer.xr.isPresenting || press || e.button > 2) return
    app.unlock()
    canvas.focus({ preventScroll: true })
    canvas.setPointerCapture(e.pointerId)
    const x = e.clientX,
      y = e.clientY
    let hit = ray(x, y)
    const kind = e.button === 0 && hit && hit.distance <= REACH ? gestureFor(g, hit.id) : null
    if (kind === 'cut' && hit.id === 'board' && g.guide().gesture === 'cut')
      hit = volumes.get(g.guide().target) || hit
    const center = kind && project(hit)
    const radius = center ? Math.max(26, Math.min(140, center.radius)) : 0
    const motion = center ? pointerMotion(kind, center.x, center.y, radius, now()) : null
    if (motion) {
      motion.sy = y
      motion.sample(x, y, now())
    }
    press = {
      button: e.button,
      hit,
      dx: x,
      dy: y,
      x,
      y,
      time: now(),
      moved: false,
      drag: false,
      motion,
      kind,
      pointer: e.pointerId,
    }
    point = { x, y }
    hover = hit
  }
  function evaluateMotion(e) {
    const { motion, kind, hit, x, y } = e
    const o = volumes.get(hit.id)
    if (!o || gestureFor(g, hit.id) !== kind) return
    const dx = x - motion.x,
      dy = y - motion.y,
      r = motion.radius
    const center = o.center.clone()
    let progress
    if (kind === 'cut') {
      center.x += clamp(dx / r, -1, 1) * 0.078
      progress = 0.5 * clamp((y - motion.sy) / (0.58 * r), 0, 1)
    } else if (kind === 'stir') progress = ((Math.atan2(dy, dx) / Math.PI + 2) % 2) * 0.5
    else progress = clamp((now() - e.time) * 0.87, 0.19, 0.65)
    visuals.gestures[0] = { kind, to: center, progress, target: hit.id }
    if (kind === 'cut' && (Math.abs(dx) > r * 1.27 || Math.abs(dy) > r * 1.65)) return
    if (motion.sample(x, y, now())) {
      const error = Math.abs(dx) / r
      if (app.use(hit.id, 0, { accuracy: clamp(1 - error * 0.59, 0, 1) })) motion.did++
      if (kind !== 'stir') visuals.gestures[0] = null
    }
  }
  function move(e) {
    if (g.paused || renderer.xr.isPresenting || stickId === e.pointerId) return
    const x = e.clientX,
      y = e.clientY
    const pivot = visuals.pointers[0]
    pivot.x = (2 * x) / canvas.clientWidth - 1
    pivot.y = 1 - (2 * y) / canvas.clientHeight
    if (!press) {
      point = { x, y }
      hover = ray(x, y)
      return
    }
    if (press.pointer !== e.pointerId) return
    const a = press
    const dx = x - a.x,
      dy = y - a.y
    a.x = x
    a.y = y
    if (!a.moved) {
      if (Math.hypot(x - a.dx, y - a.dy) < (e.pointerType === 'touch' ? 9 : 5)) return
      a.moved = true
      const id = a.hit?.id
      if (
        a.button === 0 &&
        !a.motion &&
        id &&
        movable.includes(id) &&
        a.hit.distance <= REACH &&
        !g.hands[0]
      ) {
        a.drag = g.grab(id, 0)
        volumes.refresh()
      }
      canvas.classList.add('dragging')
    }
    if (a.motion) {
      evaluateMotion(a)
      return
    }
    if (a.drag) {
      point = { x, y }
      hover = ray(x, y)
      const p = visuals.pointers[0]
      p.drag = { x: pointer.x, y: pointer.y }
      return
    }
    const sens = 1.38 / canvas.clientHeight
    pose.yaw -= dx * sens
    pose.pitch = clamp(pose.pitch - dy * sens, -1.49, 1.39)
    point = null
    hover = null
    view.updateCamera()
  }
  function up(e) {
    if (press?.pointer !== e.pointerId) return
    const a = press
    press = null
    visuals.gestures[0] = null
    visuals.pointers[0].drag = null
    canvas.classList.remove('dragging')
    point = null
    hover = null
    if (g.paused) return
    if (a.drag) {
      const hit = ray(e.clientX, e.clientY)
      if (hit && hit.distance <= REACH) apply(hit, { dropping: true })
    } else if (!a.moved && !a.motion?.did) {
      if (a.button === 0) apply(a.hit, { reverse: e.shiftKey })
      else if (['dial', 'left', 'right'].includes(a.hit?.id)) apply(a.hit, { reverse: true })
      else {
        g.putBack(0)
        volumes.refresh()
      }
    } else if (a.motion && !a.motion.did && g.assist)
      g.feedback(
        {
          cut: 'Slice down across the food.',
          stir: 'Trace a wider circle inside the rim.',
          pour: 'Tip forward or hold to pour.',
          flip: 'Lift and turn with an upward stroke.',
        }[a.kind],
      )
  }
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', cancel)
  canvas.addEventListener('pointerleave', (e) => {
    if (!press && !e.relatedTarget?.closest?.('#target')) {
      point = null
      hover = null
    }
  })
  canvas.addEventListener('contextmenu', (e) => e.preventDefault())
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (g.paused || renderer.xr.isPresenting) return
      if (e.ctrlKey) return
      e.preventDefault()
      const obj = ray(e.clientX, e.clientY)
      if (['dial', 'left', 'right'].includes(obj?.id)) {
        if (!press && now() - lastJump > 0.14) {
          apply(obj, { reverse: e.deltaY > 0 })
          lastJump = now()
        }
      } else {
        camera.fov = clamp(camera.fov + e.deltaY * 0.043, 39, 85)
        camera.updateProjectionMatrix()
      }
    },
    { passive: false },
  )
  window.addEventListener('keydown', (e) => {
    if (renderer.xr.isPresenting || isMenuKey(e)) return
    if (e.repeat && !moves.includes(e.code)) return
    const key = e.code
    if (key === 'Escape' || key === 'KeyP') {
      e.preventDefault()
      app.command('back')
      return
    }
    if (key === 'KeyM') return app.command('toggle:sound')
    if (key === 'KeyF') return app.command('full')
    if (g.menu) {
      if (g.menu === 'book') {
        if (key === 'KeyR' || key === 'KeyB') {
          e.preventDefault()
          app.command('back')
        }
        if (key === 'ArrowRight' || key === 'ArrowLeft')
          app.command('select:' + ((app.selected + (key === 'ArrowRight' ? 1 : 4)) % 5))
        if (+e.key > 0 && +e.key <= 5) app.command('select:' + (Number(e.key) - 1))
      }
      if (g.menu === 'stations' && stationOrder[+e.key - 1]) app.command('go:' + stationOrder[+e.key - 1])
      return
    }
    if (moves.includes(key)) {
      if (!e.repeat) app.unlock()
      e.preventDefault()
      keys.add(key)
      return
    }
    const shortcut = {
      KeyE: 'interact',
      KeyQ: 'return',
      KeyH: 'help',
      KeyT: 'timer',
      Tab: 'book',
      KeyR: 'book',
      KeyB: 'book',
      KeyG: 'stations',
      Space: 'hint',
    }
    const action =
      shortcut[key] || (+e.key && stationOrder[+e.key - 1] ? 'go:' + stationOrder[+e.key - 1] : null)
    if (action) {
      e.preventDefault()
      if (action === 'interact' && e.shiftKey) {
        app.unlock()
        interact(true)
      } else if (action === 'hint' && g.guide().wait) app.command('hurry')
      else app.command(action)
    }
  })
  window.addEventListener('keyup', (e) => keys.delete(e.code))
  window.addEventListener('blur', cancel)
  const stick = document.getElementById('stick')
  const thumb = stick.firstElementChild
  function resetStick() {
    joyX = joyY = 0
    stickId = undefined
    thumb.style.transform = ''
  }
  function stickMove(e) {
    if (stickId !== e.pointerId) return
    const r = stick.getBoundingClientRect()
    const x = e.clientX - r.left - r.width * 0.5,
      y = e.clientY - r.top - r.height * 0.5
    const f = 1 / Math.max(0.3 * r.width, Math.hypot(x, y))
    joyX = x * f
    joyY = y * f
    thumb.style.transform = 'translate(' + joyX * 0.26 * r.width + 'px,' + joyY * 0.26 * r.height + 'px)'
  }
  stick.addEventListener('pointerdown', (e) => {
    stickId = e.pointerId
    stick.setPointerCapture(stickId)
    stickMove(e)
  })
  stick.addEventListener('pointermove', stickMove)
  stick.addEventListener('lostpointercapture', resetStick)
  function frame(dt) {
    if (g.paused) return
    if (fade) {
      fade = Math.max(0, 1 - (now() - lastJump) * 5.3)
      document.getElementById('blink').style.opacity = String(fade * 0.38)
    }
    if (press?.motion?.kind === 'pour' && !press.motion.did) evaluateMotion(press)
    const h = keys.has('ArrowLeft') - keys.has('ArrowRight')
    const v = keys.has('ArrowUp') - keys.has('ArrowDown')
    const x = keys.has('KeyD') - keys.has('KeyA') + joyX
    const z = keys.has('KeyS') - keys.has('KeyW') + joyY
    if (h || v || x || z) {
      pose.yaw += h * dt * 1.65
      pose.pitch = clamp(pose.pitch + v * dt * 1.28, -1.49, 1.39)
      const speed =
        (Math.min(dt, 0.066) * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 2.12 : 1.41)) /
        Math.max(1, Math.hypot(x, z))
      const c = Math.cos(pose.yaw),
        s = Math.sin(pose.yaw)
      walk(pose, (c * x + s * z) * speed, (-s * x + c * z) * speed)
      if (x || z) bob += dt * 10.8
      hover = point = null
    }
    view.updateCamera()
    if (g.motion && (x || z)) {
      camera.position.y += 0.009 * Math.sin(bob)
      camera.updateMatrixWorld()
    }
    if (point && !press?.motion) hover = ray(point.x, point.y)
    canvas.style.cursor = press?.moved ? 'grabbing' : hover ? 'pointer' : 'grab'
  }
  function needsFocus(guide) {
    const o = volumes.get(guide.target),
      p = project(o)
    if (!p?.visible || p.distance > REACH) return true
    if (camera.aspect < 1.02 && (p.y < 139 || p.y > canvas.clientHeight - 96)) return true
    return false
  }
  function highlight(id) {
    hover = volumes.get(id)
  }
  return {
    active,
    project,
    apply,
    go,
    highlight,
    interact,
    frame,
    cancel,
    needsFocus,
    station: () => nearestStation(pose),
  }
}
