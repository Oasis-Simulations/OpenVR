import { Matrix4, Vector3 as V } from 'three'

// WebXR distances are in metres. Use XR animation timestamps (milliseconds)
// for all thresholds, independent of display refresh rate and game time.
const holdMs = 420
const fingers = ['index', 'middle', 'ring', 'pinky']

function joint(frame, space, source, name) {
  const jointSpace = source.hand.get(name)
  if (!jointSpace) return null
  const p = frame.getJointPose(jointSpace, space)?.transform.position
  return p ? new V(p.x, p.y, p.z) : null
}

function leftPose(frame, space, source) {
  if (!source.hand) {
    const grip = source.gripSpace && frame.getPose(source.gripSpace, space)
    const ray = source.targetRaySpace && frame.getPose(source.targetRaySpace, space)
    const pos = grip ?? ray
    if (!pos || !source.gamepad) return null
    const buttons = source.gamepad.buttons
    return {
      p: new V().copy(pos.transform.position),
      dir: new V(0, 0, -1).applyQuaternion((ray ?? grip).transform.orientation),
      contact: !!buttons[0]?.pressed, released: !buttons[0]?.pressed, open: !!buttons[1]?.pressed,
    }
  }

  const wrist = joint(frame, space, source, 'wrist')
  const base = fingers.map(f => joint(frame, space, source, f + '-finger-phalanx-proximal'))
  const tips = fingers.map(f => joint(frame, space, source, f + '-finger-tip'))
  const thumb = joint(frame, space, source, 'thumb-tip')
  if (!wrist || !base[0] || !base[3] || !thumb || !tips[1]) return null
  // On the LEFT hand, pinky × index points out through the palm.
  const p = base[0].clone().lerp(base[3], .5).lerp(wrist, .45)
  const normal = new V().crossVectors(base[3].clone().sub(wrist), base[0].clone().sub(wrist))
  if (normal.lengthSq() < 1e-7) return null
  const width = base[0].distanceTo(base[3])
  const scale = Math.max(.78, Math.min(1.2, width / .062))
  const gap = thumb.distanceTo(tips[1]) / scale
  const open = tips.every((tip, i) => {
    if (!tip || !base[i]) return false
    const finger = tip.clone().sub(base[i])
    return finger.length() > .036 * scale && finger.normalize().dot(base[i].sub(wrist).normalize()) > .68
  })
  return { p, dir: normal.normalize(), contact: gap < .025, released: gap > .041, open: open && gap > .052 }
}

// Use a short displacement window, not a single noisy velocity sample. Both
// the tracked hand and the hand relative to the head must travel outward.
// Measuring before applying the rig avoids a cast when the stick moves it.
function flick(history, sample, rig, forward) {
  const old = history[0]
  if (!old || sample.t - old.t < 32) return null
  const delta = sample.p.clone().sub(old.p)
  const distance = delta.length()
  if (distance < .08 || distance < .00085 * (sample.t - old.t) || distance > .65) return null
  const dir = delta.transformDirection(rig)
  if (dir.dot(forward) < .48 || sample.reach - old.reach < .055) return null
  const lateral = dir.x * -forward.z + dir.z * forward.x
  // A straight toss from the left hand bends left. A cross-body toss bends right.
  const left = lateral < .14
  dir.lerp(forward, .36).normalize()
  return { type: 'flash', dir, left }
}

/**
 * update(frame, space, rig.matrixWorld, eye, forward, timeMs, enabled).
 * right matches a controller pose in reference space. left, leftDirection,
 * and the cast origin and direction are world-space vectors. Disabling spells
 * still allows the right pinch to point and select on the menu.
 */
export function createGestures() {
  let tracked, lastTime, lastContact, primedUntil, held, freshFlick, palmStart, latched, lowered
  let pinched = false, waitRelease = false, menuSince, menuLatch = false
  const history = [], inverse = new Matrix4()

  function clearLeft() {
    tracked = null
    lastTime = lastContact = primedUntil = -Infinity
    held = false
    freshFlick = palmStart = lowered = null
    history.length = 0
  }
  function reset() {
    clearLeft()
    // The eye latch survives transient loss of a pose or a pause, but
    // must not carry over into another session.
    latched = pinched = waitRelease = menuLatch = false
    menuSince = undefined
  }
  reset()

  function rightPose(frame, space, src) {
    const pose = src?.targetRaySpace && frame.getPose(src.targetRaySpace, space)
    const index = pose && joint(frame, space, src, 'index-finger-tip')
    const thumb = pose && joint(frame, space, src, 'thumb-tip')
    if (!index || !thumb) {
      // Reacquiring an already held pinch must not select twice.
      if (pinched) waitRelease = true
      pinched = false
      return null
    }
    const gap = index.distanceTo(thumb)
    const pressed = !!src.gamepad?.buttons[0]?.pressed || gap < (pinched || waitRelease ? .032 : .019)
    if (!pressed) waitRelease = false
    pinched = pressed && !waitRelease
    return { position: pose.transform.position, quaternion: pose.transform.orientation, pressed: pinched }
  }

  function update(frame, space, rig, eye, forward, t, enabled = true) {
    let left, right
    for (const src of frame.session.inputSources) {
      if (src.handedness === 'right' && src.hand) right = src
      if (src.handedness === 'left' && (!left || src.hand)) left = src
    }
    const out = { right: rightPose(frame, space, right), left: null, leftHand: !!left?.hand,
      leftDirection: null, primed: false, charge: 0, cast: null }
    if (left?.hand) {
      const index = joint(frame, space, left, 'index-finger-tip')
      const thumb = joint(frame, space, left, 'thumb-tip')
      if (index && thumb && index.distanceTo(thumb) < .023) {
        menuSince ??= t
        if (t - menuSince >= 620 && !menuLatch) { out.menu = true; menuLatch = true }
      } else {
        menuSince = undefined
        if (index && thumb) menuLatch = false
      }
    } else menuSince = undefined
    if (tracked !== left || t < lastTime || t - lastTime > 120 || !enabled) clearLeft()
    const pose = left && leftPose(frame, space, left)
    if (!pose) return out
    const { p, dir, contact, released, open } = pose
    out.left = p.clone().applyMatrix4(rig)
    out.leftDirection = dir.transformDirection(rig)
    if (!enabled) return out
    tracked = left
    lastTime = t

    const localEye = eye.clone().applyMatrix4(inverse.copy(rig).invert())
    const reach = p.distanceTo(localEye)
    const extended = reach > .34 && out.left.clone().sub(eye).dot(forward) > .27
    const showing = open && extended && dir.dot(forward) > .56
    // A cast consumes the pose. Require lowering or closing the hand before
    // another eye, even if the throwing motion ended with the palm open.
    if (showing) lowered = null
    else {
      lowered ??= t
      if (t - lowered >= 110) latched = false
    }
    if (contact) {
      if (!held) history.length = 0
      held = true
      lastContact = t
      primedUntil = -Infinity
    }
    if (out.leftHand && t - lastContact > 130) held = false
    const release = held && released
    if (release) {
      held = false
      if (out.leftHand) primedUntil = t + 1100
    }
    if (held || release || t < primedUntil) {
      palmStart = null
      out.primed = held || t < primedUntil
      while (history.length && t - history[0].t > 108) history.shift()
      const sample = { p, t, reach }
      const motion = flick(history, sample, rig, forward)
      history.push(sample)
      if (motion) freshFlick = { motion, t }
      const toss = out.leftHand ? t < primedUntil : release
      if (toss && freshFlick && t - freshFlick.t <= 110) {
        out.cast = { ...freshFlick.motion, origin: out.left.clone() }
        out.primed = false
        primedUntil = -Infinity
      }
      if (release || out.cast) freshFlick = null
      if ((out.leftHand && t < primedUntil) || out.cast) { latched = true; lowered = null }
      return out
    }
    if (!showing || latched) { palmStart = null; return out }
    palmStart ??= t
    out.charge = Math.min(1, (t - palmStart) / holdMs)
    if (out.charge === 1) {
      latched = true
      out.cast = { type: 'eye', origin: out.left.clone(), dir: dir.clone().lerp(forward, .3).normalize(), left: true }
    }
    return out
  }
  return { update, reset }
}
