import { Quaternion, Ray, Vector3 } from 'three'
import { buttonState } from './hands.js'
import { clamp, nearestStation, stationPose, walk } from './layout.js'

const up = new Vector3(0, 1, 0)
export function trackedTransform(pose, allowEstimated = false) {
  if (!pose?.transform || (pose.emulatedPosition && !allowEstimated)) return null
  const { position: p, orientation: q } = pose.transform
  if (!p || !q) return null
  const length = q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w
  return Number.isFinite(p.x + p.y + p.z) && Math.abs(length - 1) < 0.01 ? pose.transform : null
}

// Reserve the named hands first. A gaze pointer or a newly enumerated hand
// must not take over the controller that's already carrying something.
export function controllerSources(sources, hands) {
  const slots = [null, null]
  let unnamed
  for (const source of sources) {
    if (source.targetRayMode !== 'tracked-pointer') continue
    if (source.handedness === 'none') {
      unnamed ??= []
      unnamed.push(source)
      continue
    }
    const h = source.handedness === 'left' ? 1 : 0
    const current = slots[h]
    if (
      !current ||
      (current.hand && !source.hand) ||
      (!!current.hand === !!source.hand && source === hands[h].source)
    )
      slots[h] = source
  }
  if (unnamed) {
    for (const h of [0, 1]) {
      if (!slots[h] && unnamed.includes(hands[h].source)) slots[h] = hands[h].source
    }
    for (const source of unnamed) {
      const free = slots.indexOf(null)
      if (free !== -1 && !slots.includes(source)) slots[free] = source
    }
  }
  return slots
}

export class Controller {
  position = new Vector3()
  orientation = new Quaternion()
  ray = new Ray()
  local = new Vector3()
  source = null
  signal = {}
  seen = false

  bind(source) {
    this.source = source
    this.signal = {}
    this.last = this.press = this.pad = this.alignment = null
    this.seen = this.continuous = this.hasTrackedGrip = false
    this.hover = this.hit = this.aim = this.grip = null
  }

  event(type) {
    const s = this.signal
    if (type === 'selectstart') s.trigger = s.started = true
    if (type === 'select') s.tap = s.started
    if (type === 'selectend') s.trigger = false
    if (type === 'squeezestart') {
      s.grip = true
      s.completed = false
    }
    if (type === 'squeeze') s.completed = true
    if (type === 'squeezeend') {
      s.grip = false
      s.ended = true
    }
  }

  read(frame, space) {
    const { source, signal: s, last } = this
    const rayPose = frame?.getPose(source.targetRaySpace, space)
    const palmPose = source.gripSpace ? frame?.getPose(source.gripSpace, space) : rayPose
    // Some runtimes report both spaces as estimated from the first frame.
    // Once a source has supplied real tracking, a fallback estimate is
    // a tracking loss. Never join a stroke across these two kinds of pose.
    const estimated = !this.hasTrackedGrip && !!rayPose?.emulatedPosition && !!palmPose?.emulatedPosition
    const aim = trackedTransform(rayPose, estimated)
    const grip = trackedTransform(palmPose, estimated)
    if (grip && !estimated && !this.hasTrackedGrip) {
      this.hasTrackedGrip = true
      this.seen = false
      this.alignment = null
    }
    // A controller's pointing axis can be ~45° away from the handle.
    // Learn that rigid offset once. A stabilised or missing ray must not
    // steer a knife, pour a bottle or remove a tool from a tracked palm.
    if (grip && aim && !this.alignment) {
      this.alignment = new Quaternion()
        .copy(grip.orientation)
        .invert()
        .multiply(this.orientation.copy(aim.orientation))
        .normalize()
    }
    // A 35 cm jump in a single headset frame breaks the stroke, even
    // when the runtime didn't report an intervening untracked pose.
    const seen = !!(grip && this.alignment)
    this.continuous = seen && this.seen && this.local.distanceToSquared(grip.position) < 0.35 ** 2
    this.seen = seen
    this.aim = aim
    this.grip = grip
    if (seen) this.local.copy(grip.position)
    this.pad = seen ? source.gamepad : null
    const b = source.gamepad?.buttons
    const trigger = buttonState(b?.[0]?.pressed, s.trigger, last?.trigger)
    const gripButton = buttonState(b?.[1]?.pressed, s.grip, last?.grip)
    const a = !!b?.[4]?.pressed,
      back = !!b?.[5]?.pressed
    // An XR squeeze can be cancelled one frame after its gamepad bit
    // falls. Wait one poll for confirmation, then return the item safely.
    // Completed squeezes and gamepad-only releases still resolve at once.
    const ending = !!last?.pending || (!!last?.grip.down && (!gripButton.down || !!s.ended))
    const pending = this.continuous && ending && !last.pending && !s.ended && !!s.grip && !s.completed
    const squeeze = this.continuous && !ending && !last.grip.down && gripButton.down
    this.press = {
      trigger: trigger.down,
      grip: gripButton.down || pending,
      a: this.continuous && !last.a && a,
      b: this.continuous && !last.back && back,
      // A completed tap can fit between frames. A cancelled selectend
      // has no select event, and a grip edge owns its frame.
      select: this.continuous && !last.trigger.down && (trigger.down || !!s.tap) && !ending && !squeeze,
      squeeze,
      pending,
      released: ending && !pending,
      cancelled: !this.continuous || (!!(last?.pending || s.ended) && (!s.completed || gripButton.down)),
    }
    this.last = { trigger, grip: gripButton, a, back, pending }
    if (this.press.released || s.ended) s.completed = false
    if (this.press.released && !gripButton.down && s.grip) s.grip = gripButton.signal = false
    s.started = s.tap = s.ended = false
  }

  project(player) {
    this.position.copy(this.grip.position).applyQuaternion(player.quaternion).add(player.position)
    this.orientation
      .copy(this.grip.orientation)
      .multiply(this.alignment)
      .premultiply(player.quaternion)
      .normalize()
    if (!this.aim) return
    this.ray.origin.copy(this.aim.position).applyQuaternion(player.quaternion).add(player.position)
    this.ray.direction
      .set(0, 0, -1)
      .applyQuaternion(this.aim.orientation)
      .applyQuaternion(player.quaternion)
      .normalize()
  }
}

// Resolve both hands before menu shortcuts can consume the frame. Only
// a tracked, completed squeeze may transfer an item. On a handoff the
// receiving hand needs the old hand's pose before it lets go.
export function resolveGrips(hands, interrupted) {
  for (const { press, events, continuous } of hands) {
    if (!press) continue
    if ((press.released || press.pending) && (interrupted || press.cancelled)) events.release(true)
    if (interrupted || !continuous || press.select) events.reset(press.grip)
  }
  if (interrupted) return
  for (const { press, events, position, orientation, hit, inReach } of hands) {
    if (press?.squeeze && !press.a && !press.b)
      events.gripStart(position, orientation, hit?.ui ? null : hit, inReach)
  }
  // A simultaneous drop into the other hand's dish must use its held
  // pose, before setting that dish down and refreshing the worktop.
  let vessel
  for (const { press, events } of hands) {
    if (!press?.released || press.cancelled) continue
    if (!vessel && events.holdsVessel()) vessel = events
    else events.release()
  }
  vessel?.release()
}

// The camera and both controllers share this rigid transform. Station
// travel only changes the horizontal origin and heading. Bending down to
// pick something up must not recalibrate seated height on the next trip.
export function kitchenRig(player) {
  const head = new Vector3(),
    offset = new Vector3(),
    next = new Vector3(),
    forward = new Vector3(),
    right = new Vector3()
  let landing,
    request,
    reset = false,
    worldYaw = 0,
    turnReady = false,
    walkReady = false
  const atLanding = () => landing && Math.hypot(landing.x - head.x, landing.z - head.z) < 0.65
  const station = () => (atLanding() ? landing.id : nearestStation(head))
  function go(id, goal) {
    request = { ...stationPose(id, goal, true), id }
  }
  function recenter() {
    if (atLanding()) request = { ...landing }
    else go(station())
    request.calibrate = true
  }
  function originChanged() {
    reset = true
  }
  function update(transform, hands, dt, paused, seated) {
    // During a deep nod, the projected forward vector can vanish or
    // reverse. Blend in the horizontal heading implied by the ear-to-ear
    // axis before that happens, without a sudden switch as the head rolls.
    forward.set(0, 0, -1).applyQuaternion(transform.orientation)
    right.set(1, 0, 0).applyQuaternion(transform.orientation)
    const upright = right.z * forward.x - right.x * forward.z
    const support = Math.max(0, 0.25 - upright)
    const localYaw = Math.atan2(-forward.x - support * right.z, -forward.z + support * right.x)
    let jumped = !!request || reset
    if (jumped) {
      // Absorb a reference-space reset at the last visible head pose.
      const { x, z, yaw } = request ?? { x: head.x, z: head.z, yaw: worldYaw }
      player.rotation.set(0, yaw - localYaw, 0)
      offset.copy(transform.position).applyQuaternion(player.quaternion)
      let y = player.position.y
      if (!landing || request?.calibrate) y = (seated ? 1.477 : clamp(offset.y, 1.32, 1.91)) - offset.y
      else if (reset) y = head.y - offset.y
      player.position.set(x - offset.x, y, z - offset.z)
      if (request) landing = request
      request = null
      reset = false
    }
    head.copy(transform.position).applyQuaternion(player.quaternion).add(player.position)
    const x = stick(hands[1].pad, 0),
      z = stick(hands[1].pad, 1),
      turn = stick(hands[0].pad, 0)
    const magnitude = Math.hypot(x, z)
    if (paused || jumped || !hands[1].continuous) walkReady = false
    if (paused || jumped || !hands[0].continuous) turnReady = false
    if (hands[1].seen && magnitude <= 0.17) walkReady = true
    if (hands[0].seen && Math.abs(turn) < 0.29) turnReady = true
    if (!paused && turnReady && Math.abs(turn) > 0.68) {
      turnReady = false
      const angle = (-Math.sign(turn) * Math.PI) / 6
      player.position.sub(head).applyAxisAngle(up, angle).add(head)
      player.rotation.y += angle
      jumped = true
    }
    worldYaw = localYaw + player.rotation.y
    if (!paused && walkReady && magnitude > 0.17) {
      const c = Math.cos(worldYaw),
        s = Math.sin(worldYaw)
      const speed = (Math.min(0.05, dt) * 1.29 * Math.min(1, (magnitude - 0.17) / 0.83)) / magnitude
      next.copy(head)
      walk(next, (x * c + z * s) * speed, (-x * s + z * c) * speed, 0.165)
      player.position.add(offset.subVectors(next, head))
      head.copy(next)
    }
    player.updateMatrixWorld(true)
    return jumped
  }
  return { head, go, recenter, originChanged, update, station, heading: () => worldYaw }
}

function stick(pad, axis) {
  const value = pad?.axes?.[axis + 2] ?? pad?.axes?.[axis]
  return Number.isFinite(value) ? clamp(value, -1, 1) : 0
}
