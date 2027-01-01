import { tactileEvent } from './haptics.js'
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
import { spoutHeight } from './hands.js'
import { RIM_HEIGHT, RIM_RADIUS } from './eggs.js'
import { rimPin } from './rim.js'
import { sliceGuide } from './plating.js'
import { rayPlan, transferPlan } from './placement.js'
import { flatSize } from './worktop.js'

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
    lastWheel = -Infinity,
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
    // At the tray bench a short landscape screen puts the middle of the
    // open door under the walking stick. Aim along the same hinge, on
    // the nearer side of the actual door, keeping it directly tappable.
    const projected =
      o.id === 'oven' && o.pin && g.open.oven
        ? direction.copy(center).setX(center.x + clamp((camera.position.x - center.x) * 0.38, -0.28, 0.28))
        : center
    const v = xz.copy(projected).project(camera)
    if (v.z >= 1 || v.z < 0) return
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    const x = (v.x + 1) * w * 0.5,
      y = (1 - v.y) * h * 0.5
    const distance = projected.distanceTo(camera.position)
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
  function modelHit(obj) {
    obj.updateWorldMatrix(true, true)
    return raycaster.intersectObject(obj).find(({ object }) => {
      for (let part = object; part; part = part.parent) if (!part.visible) return false
      return true
    })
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
    const sight = cast(x, y)
    const hit = volumes.raycast(sight)
    // The whisk leans out of the crock, above its box and in front of
    // the spare spoon. Check the actual loops near the crown, allowing
    // for the small gap where the wires meet at the tip.
    if (g.loc('whisk') === 'home' && hit?.id !== 'whisk') {
      const obj = view.items.whisk
      const [radius, tip] = flatSize.whisk
      const end = direction.set(0, tip, 0).applyQuaternion(obj.quaternion).add(obj.position)
      const gap = sight.distanceSqToPoint(end)
      if (gap < (2 * radius) ** 2) {
        const point =
          gap < 0.005 ** 2 ? sight.closestPointToPoint(end, new T.Vector3()) : modelHit(obj)?.point
        const distance = point?.distanceTo(sight.origin) ?? Infinity
        const spare = hit?.id === 'spoon' && hit.station === 'prep' && g.loc('spoon') === 'home'
        if (distance <= REACH && (!hit || distance <= hit.distance || spare))
          return { ...volumes.get('whisk'), distance, point }
      }
    }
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
  // A single pointer can select the visible guide dot through a dish in
  // the support hand or recover a loose item behind a fixture. Keep the
  // rest of the scene, two-finger gestures and releases on their own rays.
  function aim(x, y, touch, start = false) {
    const hit = ray(x, y, touch)
    if (press?.drag) return hit
    const direct = start ? work.eggTarget(hit, x, y, touch, REACH) : hit
    if (!g.assist || !direct) return direct
    const { target, pickup, wait } = g.guide()
    if (wait || direct.id === target) return direct
    if (direct.id !== g.hands[1] && !(pickup && g.loc(target) === 'loose')) return direct
    const o = volumes.get(target)
    const p = project(o)
    if (!p?.visible || p.distance > REACH || Math.hypot(x - p.x, y - p.y) > (touch ? 10 : 7)) return direct
    return hit?.id === target ? hit : { ...o, distance: p.distance }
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
  // A station shortcut should land with the whole receiving rim in
  // reach. Keep the familiar wider view when it already fits. Only do
  // this on explicit travel, never while the cook is walking or aiming.
  function clippedReceiver(id) {
    const tool = g.hands[0]
    if (!g.assist || !tool) return
    const guide = g.guide()
    const vessel = tool === 'eggs' && g.id === 'eggs' ? 'mix' : guide.with === tool && guide.target
    if (!['mix', 'plate', 'pot', 'pan'].includes(vessel) || g.held(vessel)) return
    const o = volumes.get(vessel)
    if (o?.station !== id) return
    Object.assign(pose, stationPose(id))
    view.updateCamera()
    const radius = vessel === 'mix' ? RIM_RADIUS : Math.min(o.w, o.d) / 2
    for (let i = 0; i < 16; i++) {
      const angle = (i * Math.PI) / 8
      direction.set(o.x + radius * Math.sin(angle), o.y + o.h * 0.5, o.z + radius * Math.cos(angle))
      const p = project({ center: direction, w: 0 })
      if (!p || p.x < 6 || p.x > canvas.clientWidth - 6 || p.y < 6 || p.y > canvas.clientHeight - 6) return o
    }
  }
  function go(id, focus) {
    cancel()
    camera.fov = Math.min(85, 63 + Math.max(0, 1.22 - camera.aspect) * 24)
    camera.updateProjectionMatrix()
    const o = focus ? volumes.get(focus) : clippedReceiver(id)
    const start = stationPose(id, o)
    Object.assign(pose, start)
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
  function canSupport(id) {
    const held = g.hands[0]
    return (
      !g.hands[1] &&
      (held === 'plate' || (held === 'mix' && g.loc('eggs') !== 'pan')) &&
      movable.includes(id) &&
      !turnable(id) &&
      id !== 'pan' &&
      id !== 'pot'
    )
  }
  function supportVessel(id) {
    if (!canSupport(id) || !g.moveVessel(0)) return false
    volumes.refresh()
    return true
  }
  // Use the same ceramic contact for the preview and release. From a
  // shallow angle the top of the pickup box can be across the centre
  // from the visible rim. A supported dish also turns with the camera.
  function contactPoint(hit) {
    const { id } = hit
    let contact = hit.point
    if (contact && id === 'plate' && g.id === 'caprese' && ['tomato', 'mozzarella'].includes(g.hands[0])) {
      raycaster.set(camera.position, direction.subVectors(contact, camera.position).normalize())
      contact = modelHit(view.items.plate)?.point ?? contact
    }
    return id === g.hands[1] && contact
      ? localPoint({ x: contact.x - hit.x, z: contact.z - hit.z }, pose.yaw)
      : volumes.relative(id, contact)
  }
  function apply(hit, opts = {}) {
    if (!hit) return false
    const plan = rayPlan(g, volumes, 0, hit, REACH)
    if (hit.id === 'surface') {
      if (!plan) return g.feedback('Use the clear counter or the highlighted destination.')
      return app.use('surface', 0, { point: plan.point, heading: plan.yaw, blocked: volumes.blocked })
    }
    // A release can rinse or give recipe feedback on a work surface. It
    // can't operate a switch, open a door or put down the other hand.
    if (
      opts.dropping &&
      !plan &&
      !['sink', 'tap', 'board', 'prepMat', 'rest', 'plate', 'sheet', 'pan', 'pot', 'mix'].includes(hit.id) &&
      !['board', 'prepMat', 'rest'].includes(g.loc(hit.id)) &&
      !(hit.id === 'oven' && g.hands[0] === 'sheet') &&
      !(hit.id === 'counter' && g.hands[0] === 'plate')
    )
      return false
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
    const point = contactPoint(hit)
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
  function action(e) {
    if (!touching || !navigator.vibrate) return
    const response = tactileEvent(g, e)
    if (!response?.touch) return
    try {
      navigator.vibrate(response.touch)
    } catch {
      // Embedded browsers and device settings can prohibit vibration.
    }
  }
  // One gesture owns its points until the last finger lifts. The movement
  // stick has an independent capture, including when the OS cancels a touch.
  const fingers = new Map()
  const work = pointerWork(app, view, g, volumes, visuals, project, cast, targetVolume, modelHit)
  const pointAt = (x, y) => ({ x, y })
  const centerOf = (a, b) => pointAt((a.x + b.x) / 2, (a.y + b.y) / 2)
  const twistAngle = (a, b) =>
    Math.hypot(a.x - b.x, a.y - b.y) > 10 ? Math.atan2(b.y - a.y, b.x - a.x) : null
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
    if (undo && a?.fromSupport && g.hands[0] === a.carried && g.moveVessel(0)) volumes.refresh()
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
    hover = inside(x, y) ? aim(x, y) : null
  }
  function viewChanged() {
    const a = press
    if (!a) return
    if (a.drag) {
      // A stroke belongs to the old projection. Keep carrying the tool
      // while the other thumb walks it to a different work surface.
      if (a.motion) {
        a.motion = null
        visuals.gestures[0] = null
        setPointer(a.x, a.y, true)
      }
    } else if (a.motion || a.rim || a.twist) clearPress()
    else if (!a.moved || a.knob || a.door) {
      // Never operate a control that has moved away from the finger.
      const hit = aim(a.dx, a.dy, a.touch)
      if (hit?.id !== a.hit?.id || hit?.distance <= REACH !== a.near) clearPress()
      else {
        a.hit = hit
        a.lead = null
      }
    }
  }
  function heldAt(x, y, touch) {
    const id = g.hands[0]
    if (!id) return
    const obj = view.items[id]
    // Test the full shaft, including the end behind the grip. At arm's
    // length the visible handle and tip can be hundreds of pixels apart.
    const height = spoutHeight[id] || (id === 'towel' ? 0.25 : 0)
    if (flatSize[id] || height) {
      const [radius, tip, handle] = flatSize[id] || [mounts[id].w * 0.46, height, 0]
      const along = (v, length) =>
        v
          .set(0, id === 'knife' ? 0 : length, id === 'knife' ? -length : 0)
          .applyQuaternion(obj.quaternion)
          .add(obj.position)
      const pixel =
        (2 * obj.position.distanceTo(camera.position) * Math.tan((camera.fov * Math.PI) / 360)) /
        canvas.clientHeight
      const sight = cast(x, y)
      const grip = along(direction, -handle)
      const gap = sight.distanceSqToSegment(grip, along(xz, tip))
      if (gap > (radius + (touch ? 10 : 3) * pixel) ** 2) return
      // Give the grip a full finger's width. At the tapered blade, leave
      // the bare wood alongside it available for turning the camera.
      if (
        id === 'knife' &&
        sight.distanceSqToSegment(grip, obj.position) > radius ** 2 &&
        gap > ((touch ? 3 : 1) * pixel) ** 2 &&
        !modelHit(obj)
      )
        return
      return id
    }
    const p = project({ center: obj.position, w: mounts[id].w })
    if (!p) return
    const dx = Math.abs(p.x - x),
      dy = Math.abs(p.y - y)
    if (dx < Math.max(35, p.radius) && dy < Math.max(60, p.radius)) return id
  }
  function turnTarget(hit) {
    const held = g.hands[0]
    if (press?.drag) return press.carried
    if (press?.rim) return press.rim.id
    if (turnable(held)) return held
    if (hit && (hit.distance ?? hit.center?.distanceTo(camera.position)) <= REACH) {
      const place = g.loc(hit.id)
      if ((turnable(hit.id) && place !== 'oven') || ['loose', 'board', 'prepMat'].includes(place))
        return hit.id
    }
    if (held && held !== 'pan' && held !== 'pot') return held
  }
  // Measure a rim drag in the horizontal plane of the ceramic. Its far
  // edge can be nearly flat on screen, especially at the serving counter.
  function rimPoint(center, x, y) {
    const sight = cast(x, y)
    const d = (center.y - sight.origin.y) / sight.direction.y
    if (!(d > 0 && d <= REACH)) return
    const p = sight.at(d, xz)
    return pointAt(p.x - center.x, p.z - center.z)
  }
  function startRim(id, x, y, exact = false) {
    if (!turnable(id) || g.loc(id) === 'oven' || (id === 'mix' && g.hands[0] === 'eggs')) return
    const center = view.items[id].position.clone()
    center.y += id === 'mix' ? RIM_HEIGHT : id === 'sheet' ? 0.032 : g.id === 'soup' ? 0.091 : 0.035
    const start = rimPoint(center, x, y)
    if (!start) return
    const { x: dx, y: dz } = start
    let edge = Math.hypot(dx, dz) / (id === 'mix' ? RIM_RADIUS : 0.151)
    if (id === 'sheet') {
      const yaw = g.items.sheet.yaw + (g.held(id) ? pose.yaw : 0)
      const p = localPoint({ x: dx, z: dz }, yaw)
      edge = 2 * Math.max(Math.abs(p.x) / mounts.sheet.w, Math.abs(p.z) / mounts.sheet.d)
    }
    if (exact ? edge >= 0.93 && edge <= 1.07 : edge >= 0.62 && edge <= 1.19)
      return { id, center, start, angle: Math.atan2(dz, dx) }
  }
  function drag(a, id) {
    if (!id) return false
    if (g.hands[1] === id) {
      if (!g.moveVessel(1)) return false
      a.fromSupport = true
      volumes.refresh()
    } else if (!g.held(id)) {
      if (id.endsWith('Handle')) {
        if (!app.use(id)) return false
        id = id.slice(0, 3)
      } else {
        a.supported = supportVessel(id)
        if (!g.grab(id)) {
          if (a.supported && g.moveVessel(1)) volumes.refresh()
          return false
        }
      }
      if (g.hands[0] !== id) return false
      volumes.refresh()
      a.picked = id
    }
    a.drag = true
    a.carried = id
    return true
  }
  function pickingUp(a) {
    if (!a?.picked) return false
    // Allow grip wobble, but make a nearby counter reachable even on a
    // small phone. The landing outline and release use the same threshold.
    const threshold = a.touch ? (tools.includes(a.picked) ? 24 : 16) : 8
    return Math.hypot(a.x - a.dx, a.y - a.dy) < threshold
  }
  function chooseTwist(a, second) {
    const p = fingers.get(a.pointer)
    const mid = centerOf(p, second)
    const start = ray(p.x, p.y),
      center = ray(mid.x, mid.y),
      end = ray(second.x, second.y)
    const items = [center, start, end].filter((o) => o && o.distance <= REACH)
    const knob = items.find((o) => dial(o.id))
    const dish = items.find((o) => turnable(o.id) && g.loc(o.id) !== 'oven')
    const single = items.find((o) => movable.includes(o.id) && !['pan', 'pot', 'sheet'].includes(o.id))
    const target =
      a.carried || knob?.id || (turnable(g.hands[0]) ? g.hands[0] : dish?.id) || g.hands[0] || single?.id
    a.moved = true
    a.motion = null
    a.rim = null
    // A second finger turns an existing grab about its first contact. A
    // fresh two-finger lift instead carries the item under the midpoint.
    a.twist = {
      target,
      first: p,
      second,
      start: mid,
      angle: twistAngle(p, second),
      travel: 0,
      button: knob,
      anchored: a.drag,
    }
    if (!a.drag) {
      a.x = a.dx = mid.x
      a.y = a.dy = mid.y
    }
    visuals.gestures[0] = null
    visuals.pull = null
    canvas.classList.add('dragging')
  }
  function twist(a) {
    const [p, b] = fingers.values()
    const m = a.twist
    if (!m.target) return
    const mid = centerOf(p, b),
      next = twistAngle(p, b)
    // A pinch through zero has no heading. Resume from the first stable
    // pair instead of applying a half-turn as the fingers separate.
    const delta = m.angle === null || next === null ? 0 : turnDelta(m.angle, next)
    m.angle = next
    m.travel += delta
    if (dial(m.target)) {
      while (Math.abs(m.travel) >= 0.49) {
        apply(m.button, { reverse: m.travel < 0, tuning: true })
        m.travel -= Math.sign(m.travel) * 0.49
      }
      return
    }
    if (delta) g.turn(m.target, -delta)
    // The two pointermove events arrive separately. During a wide turn
    // the midpoint can travel far before the second contact catches up.
    if (!a.drag && g.loc(m.target) !== 'pass' && Math.abs(m.travel) < 0.42) {
      const together = (p.x - m.first.x) * (b.x - m.second.x) + (p.y - m.first.y) * (b.y - m.second.y)
      if (together > 0 && Math.hypot(mid.x - m.start.x, mid.y - m.start.y) > 19) drag(a, m.target)
    }
    a.x = m.anchored ? p.x + a.offsetX : mid.x
    a.y = m.anchored ? p.y + a.offsetY : mid.y
    if (a.drag) setPointer(a.x, a.y, true)
    else point = hover = null
  }
  function down(e) {
    if (g.paused || renderer.xr.isPresenting || e.button > 2 || fingers.size >= 2 || stickId === e.pointerId)
      return
    if (press && (e.pointerType !== 'touch' || !press.touch || fingers.has(e.pointerId))) return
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
    const hit = aim(x, y, isTouch, true)
    const id = hit?.id
    const near = hit?.distance <= REACH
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
      offsetX: 0,
      offsetY: 0,
      motion: null,
      propped: heldAt(x, y, isTouch),
      near,
    })
    if (e.button === 0 && near) {
      // The green overlap sits above the ceramic and can appear across
      // the centre of the plate from its footprint at a shallow angle.
      // Save the displayed target before a finger changes the preview.
      const pad = visuals.placements[0]
      if (isTouch && id === 'plate' && pad?.vessel === id && pad.id === g.hands[0] && pad.offset) {
        const plate = view.items.plate
        const center = xz
          .set(pad.offset.x, pad.lift, pad.offset.z)
          .applyQuaternion(plate.quaternion)
          .add(plate.position)
        const pin = project({ center: center.clone(), w: pad.shape.w })
        if (pin && Math.hypot(x - pin.x, y - pin.y) <= clamp(pin.radius * 0.4, 3, 9)) a.slice = pad.offset
      }
      work.begin(a, hit)
      if (dial(id)) a.knob = { x, y }
      if (door(id) && !(id === 'oven' && g.held('sheet'))) a.door = { id, start: g.open[id] }
    }
    if (e.button === 0 && !a.motion) {
      // A dish in either hand can cover a control or extend past its
      // selection box. Test the lip in its own plane before deciding
      // between a tangential turn and a drag of the background object.
      const carried = startRim(g.hands[0], x, y) || startRim(g.hands[1], x, y)
      if (carried) {
        a.rim = carried
        a.knob = a.door = null
      } else if (!a.knob && !a.door) {
        a.rim = near && startRim(id, x, y)
        if (!a.rim && !g.hands[0] && id === 'prepMat') a.rim = startRim('mix', x, y, true)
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
    // Browsers can deliver a full stroke, including its lift, in one
    // pointermove. Keep the sample order and process the endpoint once.
    const samples = fingers.size === 1 && e.getCoalescedEvents?.()
    if (samples) for (const p of samples) sample(a, e.pointerId, p.clientX, p.clientY)
    sample(a, e.pointerId, x, y)
  }
  function firstMove(a, dx, dy, rim) {
    a.moved = true
    canvas.classList.add('dragging')
    if (a.button !== 0 || a.motion) return
    if (a.lead && dy > Math.abs(dx)) {
      const { x, y } = a
      a.x = a.dx
      a.y = a.dy
      work.begin(a, a.lead)
      a.x = x
      a.y = y
      a.rim = null
      if (a.motion) return
    }
    const id = a.hit?.id,
      held = g.hands[0]
    // A visible tool can overlap a drawer, dial or a second utensil.
    // Keep taps available through it, and a sideways look over bare wood.
    const overWood = held === 'knife' && (id === 'board' || id === 'surface')
    if (a.propped === held && (tools.includes(held) || spoutHeight[held])) {
      a.rim = a.knob = a.door = null
      return drag(a, held)
    }
    if (a.knob || a.door) return
    if (a.rim) {
      const { start } = a.rim
      const radial = rim && Math.abs(Math.hypot(rim.x, rim.y) - Math.hypot(start.x, start.y))
      if (rim && radial <= 0.66 * Math.hypot(rim.x - start.x, rim.y - start.y)) return
      const dish = a.rim.id
      a.rim = null
      if (dish === held || (!held && g.hands[1] === dish)) return drag(a, dish)
    }
    if (a.near && (id === 'panHandle' || id === 'potHandle')) return drag(a, id)
    if (
      a.near &&
      movable.includes(id) &&
      id !== 'pan' &&
      id !== 'pot' &&
      (!held || canSupport(id) || g.willPickUp(id, held) || (tools.includes(id) && !g.load[held]))
    )
      return drag(a, id)
    if (overWood ? dy > Math.abs(dx) : a.propped === held) drag(a, held)
  }
  function sample(a, pointerId, x, y) {
    const previous = fingers.get(pointerId)
    if (!previous || (previous.x === x && previous.y === y)) return
    fingers.set(pointerId, pointAt(x, y))
    if (fingers.size === 2) {
      twist(a)
      return
    }
    if (a.pointer !== pointerId) return
    x += a.offsetX
    y += a.offsetY
    const dx = x - (a.moved ? a.x : a.dx),
      dy = y - (a.moved ? a.y : a.dy)
    a.x = x
    a.y = y
    const distance = Math.hypot(x - a.dx, y - a.dy)
    if (a.motion?.kind === 'crack') a.motion.drift = Math.max(a.motion.drift || 0, distance)
    const id = a.hit?.id
    const rim = a.rim && rimPoint(a.rim.center, x, y)
    if (!a.moved) {
      if (distance < (a.touch ? 8 : 4)) return
      firstMove(a, dx, dy, rim)
    }
    if (a.twist && !a.drag) return
    if (a.knob || a.door) {
      moveControl(a)
      return
    }
    if (a.rim) {
      const theta = rim && Math.hypot(rim.x, rim.y) > 0.035 ? Math.atan2(rim.y, rim.x) : null
      if (theta !== null && a.rim.angle !== null) g.turn(a.rim.id, -turnDelta(a.rim.angle, theta))
      a.rim.angle = theta
      point = hover = null
      return
    }
    if (a.motion) {
      const m = a.motion
      // Once a loaded utensil clears its vessel, carry the portion to a
      // plate in the other hand. A ladle still has to tip to serve soup.
      if (
        m.kind === 'dip' &&
        m.did &&
        g.hands[0] === m.tool &&
        g.load[m.tool] &&
        Math.hypot(x - m.x, y - m.y) > 1.2 * m.radius
      ) {
        drag(a, m.tool)
        visuals.gestures[0] = null
      } else {
        work.track(a)
        if (!a.drag || m.valid || m.did || m.attempted) return
      }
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
    if (!a || !fingers.has(e.pointerId)) return
    const out = !inside(e.clientX, e.clientY)
    // The final position is sometimes reported only on pointerup. Never
    // turn an OS cancellation or a release off the canvas into a stroke.
    if (!out && !g.paused && !renderer.xr.isPresenting) sample(a, e.pointerId, e.clientX, e.clientY)
    if (!fingers.delete(e.pointerId)) return
    if (fingers.size) {
      // Continue smoothly from the remaining contact without an implicit
      // drop, pickup or look movement when the original finger is released.
      const [id, p] = fingers.entries().next().value
      a.pointer = id
      a.offsetX = a.x - p.x
      a.offsetY = a.y - p.y
      if (a.drag) a.twist = null
      a.knob = a.door = null
      return
    }
    const lost = out || g.paused || renderer.xr.isPresenting || (a.drag && !inside(a.x, a.y))
    if (!lost && a.motion?.kind === 'pour' && !a.motion.attempted) work.track(a)
    if (!lost && !a.drag && a.motion?.did && ['dip', 'cut', 'probe', 'stir', 'baste'].includes(a.motion.kind))
      visuals.lift?.(a.motion.tool, 0, visuals.gestures[0])
    clearPress(lost)
    if (lost) return
    if ((a.twist && !a.drag) || (a.rim && a.moved)) return
    if (a.door && a.moved) {
      if (a.open !== undefined && g.open[a.door.id] !== a.open) apply(a.hit)
      return
    }
    if (a.knob && a.moved) return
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
      if (pickingUp(a) || a.carried !== g.hands[0]) return
      const hit = ray(a.x, a.y)
      if (!hit || hit.distance > REACH) return
      if (!gestureFor(g, hit.id, 0, { dropping: true })) apply(hit, { dropping: true })
    } else if (
      !a.moved ||
      (timerButtons.includes(a.hit?.id) && Math.hypot(e.clientX - a.dx, e.clientY - a.dy) < 18)
    ) {
      if (a.button === 0) apply(a.hit, a.slice ? { point: a.slice, local: true } : { reverse: e.shiftKey })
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
      // Shift-wheel can arrive as a horizontal scroll on a trackpad.
      const units = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : 1
      const delta = (e.deltaY || (e.shiftKey && e.deltaX)) * units
      if (!delta) return
      const item = e.shiftKey && turnTarget(obj)
      if (item) g.turn(item, -clamp(delta * 0.005, -0.62, 0.62))
      else if (dial(obj?.id)) {
        if (!press && now() - lastWheel > 0.14) {
          apply(obj, { reverse: delta > 0, tuning: true })
          lastWheel = now()
        }
      } else {
        camera.fov = clamp(camera.fov + delta * 0.043, 39, 85)
        camera.updateProjectionMatrix()
        viewChanged()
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
    const length = Math.hypot(x, y)
    const dead = r.width * 0.055
    const f = length > dead ? Math.min(1, (length - dead) / (0.3 * r.width - dead)) / length : 0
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
    if (press?.drag && press.carried !== g.hands[0]) clearPress()
    if (g.hands[1] === 'mix' && g.guide().with === 'mix' && !press) {
      g.putBack(0, true)
      g.moveVessel(1)
      volumes.refresh()
    }
    if (fade) {
      fade = Math.max(0, 1 - (now() - lastJump) * 5.3)
      document.getElementById('blink').style.opacity = String(fade * 0.38)
    }
    const turn = keys.has('KeyZ') - keys.has('KeyX')
    if (turn) {
      const id = turnTarget(hover)
      if (id) g.turn(id, turn * dt * 2.95)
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
    } else if (press?.motion?.kind === 'pour' && !press.motion.attempted) work.track(press)
    view.updateCamera()
    if (g.motion && (x || z)) {
      camera.position.y += 0.009 * Math.sin(bob)
      camera.updateMatrixWorld()
    }
    if (h || v || x || z) viewChanged()
    if (point && !press?.motion) hover = inside(point.x, point.y) ? aim(point.x, point.y, press?.touch) : null
    if (g.hands[0] && !press?.motion && (!press?.moved || press.drag) && !pickingUp(press)) {
      // On a touchscreen the finger may be up between pick and place.
      // Leave the receiving slot lit until the user aims somewhere else.
      const goal = !point && g.assist && g.guide()
      const guided = goal && goal.with === g.hands[0] && !needsFocus(goal)
      const plan = guided ? transferPlan(g, 0, goal.target) : rayPlan(g, volumes, 0, hover, REACH)
      const aim = !guided && plan?.target === 'plate' && hover?.id === 'plate' && contactPoint(hover)
      if (!press?.slice || press.moved)
        visuals.placements[0] = sliceGuide(g, plan, aim && localPoint(aim, g.items.plate.yaw))
    }
    canvas.style.cursor = press?.moved ? 'grabbing' : hover ? 'pointer' : 'grab'
  }
  function needsFocus(guide) {
    const o = targetVolume(guide.target),
      p = project(o)
    if (!p?.visible || p.distance > REACH) return true
    if (camera.aspect < 1.02 && (p.y < 139 || p.y > canvas.clientHeight - 96)) return true
    if (guide.gesture && !g.held(guide.target)) {
      // A whisk needs a circle, and a slice needs space for the stroke.
      // Keep the whole working area reachable, even on a narrow phone.
      const margin = Math.min(canvas.clientWidth * 0.26, Math.max(28, p.radius * 1.18))
      if (p.x < margin || p.x > canvas.clientWidth - margin) return true
    }
    // Avoid sending a finger onto a movement control or a return button.
    // A visible but covered marker needs the same focus cue as one offscreen.
    if (p.y > canvas.clientHeight - 170 && (p.x < 150 || p.x > canvas.clientWidth - 220)) {
      const covered = document.elementFromPoint?.(p.x, p.y)
      if (covered?.closest?.('#stick, #hand, #support, #nav')) return true
    }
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
