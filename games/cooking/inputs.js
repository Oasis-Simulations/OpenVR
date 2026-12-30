import * as T from 'three'
import {
  stationPose,
  stationOrder,
  nearestStation,
  walk,
  clamp,
  movable,
  tools,
  mounts,
  timerButtons,
} from './layout.js'
import { turnDelta, turnable, localPoint } from './motion.js'
import { pointerWork } from './manipulation.js'
import { gestureFor, instructions } from './technique.js'
import { toolTip } from './hands.js'
import { rimPin } from './rim.js'
import { rayPlan, transferPlan } from './placement.js'

const REACH = 2.17
const now = () => performance.now() * 0.001
const xz = new T.Vector3(),
  direction = new T.Vector3(),
  pointer = new T.Vector2(),
  raycaster = new T.Raycaster()
const isMenuKey = (e) => e.metaKey || e.ctrlKey || e.altKey
// Short vibration on contact. Avoid buzzing for every pointer sample
// or playing another tap for a chapter change during a knife stroke.
const pulse = {
  grab: 9,
  place: 11,
  door: 16,
  switch: 7,
  cut: 23,
  crack: 34,
  stir: 6,
  scoop: 12,
  baste: 9,
  flip: 17,
  probe: 8,
  pour: 10,
  plate: 13,
  warn: [34, 44, 34],
  alarm: [80, 64, 80],
}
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
  'KeyZ',
  'KeyX',
]
export function desktopInput(app, view, g, volumes, visuals) {
  const { pose, camera, renderer } = view
  const canvas = renderer.domElement
  const ticket = document.getElementById('ticket')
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
    const landing = visuals.placements[0]
    const slot = landing?.target === o.id && (o.id === 'board' || o.id === 'prepMat')
    const center =
      o.id === 'mix' && g.hands[0] === 'eggs'
        ? rimPin(view.items.mix, camera)
        : slot
          ? direction.copy(landing.center)
          : (o.pin ?? o.center)
    const v = xz.copy(center).project(camera)
    if (v.z >= 1 || v.z < 0) return
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    const x = (v.x + 1) * w * 0.5,
      y = (1 - v.y) * h * 0.5
    const distance = center.distanceTo(camera.position)
    const radius = Math.abs((o.w * h) / (4 * Math.tan((camera.fov * Math.PI) / 360) * distance))
    return {
      x,
      y,
      radius,
      distance,
      landing: !!landing && landing.target === o.id,
      visible: x > 16 && x < w - 16 && y > 20 && y < h - 30,
    }
  }
  function cast(x, y) {
    pointer.set((2 * x) / canvas.clientWidth - 1, 1 - (2 * y) / canvas.clientHeight)
    raycaster.setFromCamera(pointer, camera)
    return raycaster.ray
  }
  function targetVolume(id) {
    if (!id || id !== g.hands[1]) return volumes.get(id)
    const obj = view.items[id],
      mount = mounts[id]
    const center = obj.position.clone()
    center.y += id === 'mix' ? 0.063 : g.id === 'soup' ? 0.052 : 0.032
    return {
      ...mount,
      id,
      center,
      x: center.x,
      y: center.y,
      z: center.z,
      distance: center.distanceTo(camera.position),
    }
  }
  function ray(x, y, touch = false) {
    const support = g.hands[1]
    if (support) {
      const o = targetVolume(support),
        p = project(o)
      if (p && Math.hypot(x - p.x, (y - p.y) * 1.42) < p.radius) {
        const sight = cast(x, y)
        const distance = (o.y - sight.origin.y) / sight.direction.y
        return { ...o, point: distance > 0 && distance < 2 ? sight.at(distance, new T.Vector3()) : o.center }
      }
    }
    const hit = volumes.raycast(cast(x, y))
    if (!touch || hit?.distance > REACH || (hit && hit.id !== 'surface')) return hit
    // The appliance switches are much smaller than a fingertip. Resolve
    // touches between them to the nearest projected center.
    let nearest = hit,
      best = 16
    for (const id of timerButtons) {
      const o = volumes.get(id),
        p = project(o)
      if (!p?.visible || p.distance > REACH) continue
      const d = Math.hypot(x - p.x, y - p.y)
      if (d < best) {
        best = d
        nearest = { ...o, distance: p.distance }
      }
    }
    return nearest
  }
  function active() {
    if (g.paused) return
    if (press?.motion) return targetVolume(press.hit.id)
    if (press?.drag) return hover
    if (hover?.id === 'surface' && visuals.placements[0]?.target === 'surface') return hover
    if (press?.moved) return
    if (hover && hover.id !== 'surface') return hover
    const guide = g.guide()
    if (g.assist) {
      const o = targetVolume(guide.target),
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
    clearPress(true)
    resetStick()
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
      // Keep the whole working area in view on both sides of the target.
      const fit = Math.max(0.035, Math.min(0.2, camera.aspect * 0.14))
      pose.yaw += yawDiff - clamp(yawDiff, -fit, fit)
      pose.pitch += pitch - start.pitch - clamp(pitch - start.pitch, -0.14, 0.1)
    }
    bob = 0
    view.updateCamera()
    if (g.motion) {
      lastJump = now()
      fade = 1
    }
  }
  // A free support hand can hold the plate or mixing bowl while the
  // working hand picks up an ingredient, whisk or seasoning.
  function supportVessel(id) {
    const held = g.hands[0]
    if (!held || id === held || !movable.includes(id) || ['pan', 'pot', 'sheet', 'plate', 'mix'].includes(id))
      return false
    if (held === 'mix' && g.loc('eggs') === 'pan') return false
    if (g.moveVessel(0)) {
      volumes.refresh()
      return true
    }
    return false
  }
  function apply(hit, opts = {}) {
    if (!hit) return false
    const plan = rayPlan(g, volumes, 0, hit, REACH)
    if (hit.id === 'surface') {
      if (!plan) return g.feedback('Use the clear counter or the highlighted destination.')
      return app.use('surface', 0, { point: plan.point, heading: plan.yaw, blocked: volumes.blocked })
    }
    if (plan && (opts.dropping || !g.willPickUp(hit.id, plan.id, opts))) hit = { ...hit, id: plan.target }
    const { id } = hit
    const distance = hit.distance ?? hit.center.distanceTo(camera.position)
    if (distance > REACH && id !== 'surface') {
      go(hit.station, id)
      return false
    }
    if (distance > REACH) return false
    if (id === 'board' && g.held('knife')) return g.feedback('Aim the blade at the food on the board.')
    if (id === g.hands[1] && !g.hands[0]) {
      const ok = g.moveVessel(1)
      volumes.refresh()
      hover = null
      return ok
    }
    const supported = !opts.dropping && supportVessel(id)
    const point =
      id === g.hands[1] && hit.point
        ? localPoint({ x: hit.point.x - hit.x, z: hit.point.z - hit.z }, pose.yaw)
        : volumes.relative(id, hit.point)
    const result = app.use(id, id === 'counter' && g.hands[1] === 'plate' ? 1 : 0, { point, ...opts })
    if (supported && !result) {
      g.moveVessel(1)
      volumes.refresh()
    }
    hover = null
    if (result && id === 'drawer' && g.open.drawer && pose.z < 1.4) go('prep', 'drawer')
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
  let touching = false
  window.addEventListener(
    'pointerdown',
    (e) => {
      touching = e.pointerType === 'touch'
    },
    true,
  )
  function action({ type }) {
    if (!touching || !g.haptics || !pulse[type] || !navigator.vibrate) return
    try {
      navigator.vibrate(pulse[type])
    } catch {
      // Embedded browsers and device settings can prohibit vibration.
    }
  }
  // One gesture owns its points until the last finger lifts. The movement
  // stick has an independent capture, including when the OS cancels a touch.
  const fingers = new Map()
  const work = pointerWork(app, view, g, volumes, visuals, project, cast, targetVolume)
  const pointAt = (x, y) => ({ x, y })
  const centerOf = (a, b) => pointAt((a.x + b.x) / 2, (a.y + b.y) / 2)
  const angle = (a, b) => Math.atan2(b.y - a.y, b.x - a.x)
  const dial = (id) => ['left', 'right', 'dial'].includes(id)
  const door = (id) => ['drawer', 'fridge', 'oven'].includes(id)
  const inside = (x, y) => x >= 0 && x < canvas.clientWidth && y >= 0 && y < canvas.clientHeight
  const capture = (element, id) => {
    try {
      element.setPointerCapture(id)
    } catch {
      /* A cancelled system touch may already be gone. */
    }
  }
  function clearPress(undo = false) {
    const a = press
    press = null
    fingers.clear()
    if (undo && a?.drag && a.picked && g.hands[0] === a.picked) {
      g.putBack(0, true)
      if (a.supported) g.moveVessel(1)
      volumes.refresh()
    }
    hover = point = null
    visuals.pointers[0].drag = null
    visuals.placements[0] = null
    visuals.gestures[0] = null
    visuals.pull = null
    canvas.classList.remove('dragging')
  }
  function setPointer(x, y, drag) {
    const pivot = visuals.pointers[0]
    pivot.x = clamp((2 * x) / canvas.clientWidth - 1, -1, 1)
    pivot.y = clamp(1 - (2 * y) / canvas.clientHeight, -1, 1)
    if (drag) pivot.drag = pointAt(pivot.x, pivot.y)
    point = pointAt(x, y)
    hover = inside(x, y) ? ray(x, y) : null
  }
  function heldAt(x, y) {
    const id = g.hands[0]
    if (!id) return
    const obj = view.items[id]
    const p = project({ center: obj.position, w: mounts[id].w })
    if (!p) return
    const dx = Math.abs(p.x - x),
      dy = Math.abs(p.y - y)
    if (dx < Math.max(35, p.radius) && dy < Math.max(60, p.radius)) return id
    if (tools.includes(id)) {
      const tip = toolTip[id]
      if (!tip) return
      const v = new T.Vector3().fromArray(tip).applyQuaternion(obj.quaternion).add(obj.position)
      const edge = project({ center: v, w: 0.084 })
      if (edge && Math.hypot(edge.x - x, edge.y - y) < Math.max(30, edge.radius)) return id
    }
  }
  function drag(a, id) {
    if (!id) return false
    if (!g.held(id)) {
      if (id.endsWith('Handle')) {
        if (!app.use(id)) return false
        id = id.slice(0, 3)
      } else {
        a.supported = supportVessel(id)
        if (!g.grab(id)) {
          if (a.supported) g.moveVessel(1)
          return false
        }
      }
      if (g.hands[0] !== id) return false
      volumes.refresh()
      a.picked = id
    }
    if (g.hands[1] === id) return false
    a.drag = true
    a.carried = id
    return true
  }
  function chooseTwist(a, second) {
    const p = fingers.get(a.pointer)
    const mid = centerOf(p, second)
    const start = a.hit,
      center = ray(mid.x, mid.y),
      end = ray(second.x, second.y)
    const items = [center, start, end].filter((o) => o && o.distance <= REACH)
    const knob = items.find((o) => dial(o.id))
    const dish = items.find((o) => turnable(o.id) && g.loc(o.id) !== 'oven')
    const single = items.find((o) => g.loc(o.id) === 'board' || g.loc(o.id) === 'loose')
    const target =
      a.carried || knob?.id || (turnable(g.hands[0]) ? g.hands[0] : dish?.id) || g.hands[0] || single?.id
    a.moved = true
    a.motion = null
    a.rim = null
    a.twist = { target, start: mid, angle: angle(p, second), travel: 0, button: knob }
    a.x = mid.x
    a.y = mid.y
    visuals.gestures[0] = null
    visuals.pull = null
    canvas.classList.add('dragging')
  }
  function twist(a) {
    const [p, b] = fingers.values()
    const m = a.twist
    if (!m.target) return
    const mid = centerOf(p, b),
      next = angle(p, b)
    const delta = turnDelta(m.angle, next)
    m.angle = next
    m.travel += delta
    if (dial(m.target)) {
      while (Math.abs(m.travel) >= 0.49) {
        apply(m.button, { reverse: m.travel < 0, tuning: true })
        m.travel -= Math.sign(m.travel) * 0.49
      }
      return
    }
    if (Math.hypot(p.x - b.x, p.y - b.y) > 10) g.turn(m.target, -delta)
    const shift = Math.hypot(mid.x - m.start.x, mid.y - m.start.y)
    if (!a.drag && shift > 19 && g.loc(m.target) !== 'pass' && Math.abs(m.travel) < 0.42) drag(a, m.target)
    a.x = mid.x
    a.y = mid.y
    if (a.drag) setPointer(a.x, a.y, true)
    else point = hover = null
  }
  function down(e) {
    if (g.paused || renderer.xr.isPresenting || e.button > 2 || fingers.size >= 2 || stickId === e.pointerId)
      return
    if (press && (e.pointerType !== 'touch' || !press.touch)) return
    app.unlock()
    canvas.focus({ preventScroll: true })
    capture(canvas, e.pointerId)
    const x = e.clientX,
      y = e.clientY,
      isTouch = e.pointerType === 'touch'
    fingers.set(e.pointerId, pointAt(x, y))
    if (press) {
      chooseTwist(press, pointAt(x, y))
      return
    }
    const hit = work.eggTarget(ray(x, y, isTouch), x, y, isTouch, REACH)
    const id = hit?.id
    const near = hit && hit.distance <= REACH
    const a = (press = {
      button: e.button,
      hit,
      dx: x,
      dy: y,
      x,
      y,
      touch: isTouch,
      moved: false,
      drag: false,
      pointer: e.pointerId,
      time: now(),
      motion: null,
      propped: heldAt(x, y),
      near,
    })
    if (e.button === 0 && near) {
      work.begin(a, hit)
      if (dial(id)) a.knob = { x, y }
      if (door(id) && !(id === 'oven' && g.held('sheet'))) a.door = { id, start: g.open[id] }
      if (turnable(id) && g.loc(id) !== 'oven' && !a.motion && !(id === 'mix' && g.hands[0] === 'eggs')) {
        const p = project(hit)
        if (p && Math.hypot(x - p.x, y - p.y) > 0.49 * p.radius)
          a.rim = { id, p, angle: angle(p, a), start: pointAt(x, y) }
      }
    }
    if (!a.motion && e.button === 0 && g.hands[0] === 'knife' && !a.knob && !a.door) {
      // Begin a slice in the air just beyond the food. A tap in this space
      // must still resolve to the original object, never to the ingredient.
      a.lead = work.leadIn(x, y, REACH)
    }
    point = pointAt(x, y)
    hover = hit
  }
  function moveControl(a) {
    if (a.knob) {
      const dx = a.x - a.knob.x,
        dy = a.knob.y - a.y
      const travel = Math.abs(dx) > Math.abs(dy) ? dx : dy
      const step = a.touch ? 22 : 16
      const ticks = Math.floor(Math.abs(travel) / step)
      if (ticks) {
        a.tuned = true
        for (let i = 0; i < Math.min(ticks, 4); i++) apply(a.hit, { reverse: travel < 0, tuning: true })
        const fraction = (ticks * step) / Math.abs(travel)
        a.knob = pointAt(a.knob.x + dx * fraction, a.knob.y - dy * fraction)
      }
    }
    if (a.door) {
      const { id, start } = a.door,
        dx = a.x - a.dx,
        dy = a.y - a.dy
      const travel = id === 'fridge' && Math.abs(dx) > Math.abs(dy) ? -dx : dy
      const scale = clamp(canvas.clientHeight * 0.11, 46, 94)
      const value = clamp((start ? 1 : 0) + travel / scale, 0, 1)
      visuals.pull = { id, value }
      a.open = start ? value > 0.66 : value >= 0.34
    }
  }
  function move(e) {
    if (g.paused || renderer.xr.isPresenting || stickId === e.pointerId) return
    const x = e.clientX,
      y = e.clientY,
      a = press
    if (!a) {
      if (e.pointerType !== 'touch') setPointer(x, y, false)
      return
    }
    if (!fingers.has(e.pointerId)) return
    fingers.set(e.pointerId, pointAt(x, y))
    if (fingers.size === 2) {
      twist(a)
      return
    }
    if (a.pointer !== e.pointerId) return
    const dx = x - a.x,
      dy = y - a.y
    a.x = x
    a.y = y
    const distance = Math.hypot(x - a.dx, y - a.dy)
    if (a.motion?.kind === 'crack') a.motion.drift = Math.max(a.motion.drift || 0, distance)
    const id = a.hit?.id
    if (!a.moved) {
      if (distance < (a.touch ? 8 : 4)) return
      a.moved = true
      canvas.classList.add('dragging')
      if (a.lead && y > a.dy && y - a.dy > Math.abs(x - a.dx)) {
        a.x = a.dx
        a.y = a.dy
        work.begin(a, a.lead)
        a.x = x
        a.y = y
        a.rim = null
      }
      if (a.rim) {
        const { start, p } = a.rim
        const radial = Math.abs((x - start.x) * (start.x - p.x) + (y - start.y) * (start.y - p.y))
        if (radial > 0.66 * distance * Math.hypot(start.x - p.x, start.y - p.y)) a.rim = null
      }
      if (!a.rim && !a.motion && !a.door && !a.knob && a.button === 0) {
        if (a.near && (id === 'panHandle' || id === 'potHandle')) drag(a, id)
        else if (
          a.near &&
          movable.includes(id) &&
          !['pan', 'pot'].includes(id) &&
          (!g.hands[0] ||
            (g.guide().pickup && g.guide().target === id) ||
            (tools.includes(id) && !g.load[g.hands[0]]))
        )
          drag(a, id)
        else if (g.held('knife') && (id === 'board' || id === 'surface')) {
          // Drag down to bring the knife in. A sideways look gesture
          // should still work over bare wood with a tool in hand.
          if (y - a.dy > Math.abs(x - a.dx)) drag(a, g.hands[0])
        } else if (a.propped) drag(a, g.hands[0])
      }
    }
    if (a.twist && !a.drag) return
    if (a.knob || a.door) {
      moveControl(a)
      return
    }
    if (a.rim) {
      const theta = angle(a.rim.p, a)
      g.turn(a.rim.id, -turnDelta(a.rim.angle, theta))
      a.rim.angle = theta
      point = hover = null
      return
    }
    if (a.motion) {
      work.track(a)
      if (!a.drag || a.motion.valid || a.motion.did || a.motion.attempted) return
      a.motion = null
    }
    if (a.drag) {
      setPointer(x, y, true)
      hover = work.eggTarget(hover, x, y, a.touch, REACH)
      if (hover?.distance <= REACH && gestureFor(g, hover.id) && !a.twist) work.begin(a, hover)
      return
    }
    if (a.near && timerButtons.includes(id)) return
    const sens = 1.38 / canvas.clientHeight
    pose.yaw -= dx * sens
    pose.pitch = clamp(pose.pitch - dy * sens, -1.49, 1.39)
    point = hover = null
    view.updateCamera()
  }
  function up(e) {
    const a = press
    if (!a || !fingers.delete(e.pointerId)) return
    if (fingers.size) {
      // Continue smoothly from the remaining contact without an implicit
      // drop, pickup or look movement when the original finger is released.
      const [id, p] = fingers.entries().next().value
      a.pointer = id
      a.x = a.dx = p.x
      a.y = a.dy = p.y
      a.knob = a.door = null
      return
    }
    const out = !inside(e.clientX, e.clientY)
    clearPress(out || g.paused)
    if (out || g.paused) return
    if ((a.twist && !a.drag) || (a.rim && a.moved)) return
    if (a.door && a.moved) {
      if (a.open !== undefined && g.open[a.door.id] !== a.open) apply(a.hit)
      return
    }
    if (a.knob && a.tuned) return
    // A fingertip commonly drifts several pixels on a tap. Allow that
    // wobble, but never turn a completed swipe or a drag into a second egg.
    if (
      a.motion?.kind === 'crack' &&
      !a.drag &&
      !a.motion.attempted &&
      a.motion.lip.tap &&
      Math.max(a.motion.drift || 0, Math.hypot(e.clientX - a.dx, e.clientY - a.dy)) <= (a.touch ? 14 : 6) &&
      g.hands[0] === 'eggs'
    ) {
      app.use('mix', 0, { physical: true, crackPoint: a.motion.lip.local })
      return
    }
    if (a.motion && (a.moved || a.motion.did || a.motion.attempted)) {
      if (!a.motion.attempted && g.assist) g.feedback(instructions[a.motion.kind])
      return
    }
    if (a.drag) {
      // A thumb can drift along the handle during pickup. Keep the tool
      // in hand until there is an intentional move to another surface.
      if (
        a.picked &&
        tools.includes(a.picked) &&
        a.touch &&
        Math.hypot(e.clientX - a.dx, e.clientY - a.dy) < 60
      )
        return
      const hit = ray(e.clientX, e.clientY)
      if (!hit || hit.distance > REACH) return
      if (
        hit.id === 'surface' ||
        [
          'plate',
          'mix',
          'pan',
          'pot',
          'rest',
          'sheet',
          'board',
          'prepMat',
          'sink',
          'tap',
          'counter',
          'oven',
          'frontPan',
          'rearPan',
          'frontPot',
          'rearPot',
        ].includes(hit.id) ||
        g.loc(hit.id) === 'board' ||
        g.loc(hit.id) === 'prepMat'
      ) {
        if (gestureFor(g, hit.id, 0, { dropping: true })) return
        apply(hit, { dropping: true })
      }
    } else if (
      !a.moved ||
      a.knob ||
      (timerButtons.includes(a.hit?.id) && Math.hypot(e.clientX - a.dx, e.clientY - a.dy) < 18)
    ) {
      if (a.button === 0) apply(a.hit, { reverse: e.shiftKey })
      else if (dial(a.hit?.id)) apply(a.hit, { reverse: true })
      else {
        g.putBack(0)
        volumes.refresh()
      }
    }
  }
  function cancelTouch(e) {
    if (fingers.has(e.pointerId)) clearPress(true)
  }
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', cancelTouch)
  canvas.addEventListener('lostpointercapture', cancelTouch)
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
      const item = turnable(g.hands[0]) ? g.hands[0] : obj?.id
      if (e.shiftKey && turnable(item)) g.turn(item, -clamp(e.deltaY * 0.005, -0.62, 0.62))
      else if (['dial', 'left', 'right'].includes(obj?.id)) {
        if (!press && now() - lastJump > 0.14) {
          apply(obj, { reverse: e.deltaY > 0, tuning: true })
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
  const stickFingers = new Map()
  function resetStick() {
    joyX = joyY = 0
    stickFingers.clear()
    stickId = undefined
    thumb.style.transform = ''
  }
  function stickMove(e) {
    if (!stickFingers.has(e.pointerId)) return
    stickFingers.set(e.pointerId, e)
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
    if (g.paused) return
    capture(stick, e.pointerId)
    stickFingers.set(e.pointerId, e)
    stickId ??= e.pointerId
    stickMove(e)
  })
  stick.addEventListener('pointermove', stickMove)
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    stick.addEventListener(event, (e) => {
      if (!stickFingers.delete(e.pointerId) || e.pointerId !== stickId) return
      const next = stickFingers.values().next().value
      if (!next) return resetStick()
      stickId = next.pointerId
      stickMove(next)
    })
  }
  function frame(dt) {
    visuals.placements.fill(null)
    if (g.paused) return
    if (g.hands[1] === 'mix' && g.guide().with === 'mix' && !press) {
      g.putBack(0, true)
      g.moveVessel(1)
      volumes.refresh()
    }
    if (fade) {
      fade = Math.max(0, 1 - (now() - lastJump) * 5.3)
      document.getElementById('blink').style.opacity = String(fade * 0.38)
    }
    if (press?.motion?.kind === 'pour' && !press.motion.attempted) work.track(press)
    const turn = keys.has('KeyZ') - keys.has('KeyX')
    if (turn) {
      const id = g.hands[0] || hover?.id
      if (turnable(id) || g.loc(id) === 'board') g.turn(id, turn * dt * 2.95)
    }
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
      if (!press?.drag) hover = point = null
      if (press?.motion) clearPress(true)
    }
    view.updateCamera()
    if (g.motion && (x || z)) {
      camera.position.y += 0.009 * Math.sin(bob)
      camera.updateMatrixWorld()
    }
    if (point && !press?.motion) hover = ray(point.x, point.y)
    if (g.hands[0] && !press?.motion && (!press?.moved || press.drag)) {
      // On a touchscreen the finger may be up between pick and place.
      // Leave the receiving slot lit until the user aims somewhere else.
      const goal = !point && g.assist && g.guide()
      visuals.placements[0] =
        goal && goal.with === g.hands[0] && !needsFocus(goal)
          ? transferPlan(g, 0, goal.target)
          : rayPlan(g, volumes, 0, hover, REACH)
    }
    canvas.style.cursor = press?.moved ? 'grabbing' : hover ? 'pointer' : 'grab'
  }
  function needsFocus(guide) {
    const o = targetVolume(guide.target),
      p = project(o)
    if (!p?.visible || p.distance > REACH) return true
    if (camera.aspect < 1.02 && (p.y < 139 || p.y > canvas.clientHeight - 96)) return true
    // A reachable tool can be behind the lesson card in landscape.
    // Offer a single jump to bring the tool clear of the card.
    if (p.x < canvas.clientWidth * 0.65 && p.y < canvas.clientHeight * 0.65) {
      const rect = ticket.getBoundingClientRect()
      if (p.x < rect.right + 10 && p.y < rect.bottom + 10) return true
    }
    return false
  }
  function highlight(id) {
    hover = volumes.get(id)
  }
  return {
    get busy() {
      return !!(press?.moved || press?.motion?.did)
    },
    active,
    action,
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
