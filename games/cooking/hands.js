import { Quaternion, Vector3 } from 'three'
import { seasonings, movable } from './layout.js'
import { produce } from './recipes.js'
import { Sweep, Tilt, turnDelta, turnable, localPoint } from './motion.js'
import { EggTap, EGG_HALF } from './eggs.js'
import { knifeContacts } from './blade.js'
import { SET, canLiftSteak, brothSurface } from './cooking.js'
import { flatSize } from './worktop.js'
import { counterPlan, transferPlan } from './placement.js'

const half = Math.PI / 2
const v = (...args) => new Vector3(...args)
const upAxis = v(0, 1, 0),
  yawOffset = new Quaternion()
const rotation = new Quaternion().setFromAxisAngle(v(1, 0, 0), -half)
export const toolTip = {
  knife: [0, -0.022, -0.094],
  spoon: [0, 0.153, 0],
  whisk: [0, 0.166, 0],
  tongs: [0, 0.147, 0],
  ladle: [0, 0.185, -0.018],
  spatula: [0, 0.152, 0],
  probe: [0, 0.169, 0],
  towel: [0, 0.03, 0],
}
export const spoutHeight = {
  stock: 0.212,
  pepper: 0.234,
  oil: 0.279,
  stoveOil: 0.279,
  searOil: 0.279,
  salt: 0.11,
  stoveSalt: 0.11,
}
const one = new Quaternion(),
  vec = v()
export function vibrate(pad, amount = 0.18, ms = 24) {
  try {
    const motor = pad?.hapticActuators?.[0]
    const pulse = motor
      ? motor.pulse(amount, ms)
      : pad?.vibrationActuator?.playEffect?.('dual-rumble', {
          duration: ms,
          strongMagnitude: amount,
          weakMagnitude: amount * 0.5,
          startDelay: 0,
        })
    pulse?.catch(() => {})
  } catch {}
}

export function poseGrip(pose, id, position, orientation, index, item) {
  const p = pose.position.copy(position),
    q = pose.orientation.copy(orientation)
  let y = 0,
    z = 0,
    x = 0
  if (id === 'knife') z = -0.091
  else if (id === 'pan') {
    x = 0.272
    y = -0.081
    z = -0.158
  } else if (id === 'pot') {
    x = -0.188
    y = -0.137
  } else if (id === 'towel') y = -0.127
  else if (toolTip[id] || id === 'mitt') {
    q.multiply(rotation)
    y = id === 'probe' ? 0.034 : id === 'mitt' ? 0.044 : 0.071
  } else if (spoutHeight[id]) y = -spoutHeight[id] * 0.45
  else if (id === 'plate' || id === 'mix' || id === 'sheet') {
    // Grip a rim without putting the hand through the food.
    x = (index === 0 ? -1 : 1) * (id === 'sheet' ? 0.195 : id === 'mix' ? 0.085 : 0.113)
    y = 0.012
  } else {
    z = -0.05
    y = -0.01
  }
  p.add(vec.set(x, y, z).applyQuaternion(q))
  if (item && turnable(id)) {
    const dir = vec.set(0, 0, 1).applyQuaternion(q)
    // Poses and worktops are in world coordinates. Keep the offset of
    // the actual grasp so picking up a dish from the side never snaps it.
    const wrist = Math.atan2(dir.x, dir.z)
    if (pose.item !== item) pose.offset = turnDelta(wrist, item.yaw)
    q.multiply(yawOffset.setFromAxisAngle(upAxis, pose.offset))
    if (Math.abs(dir.y) < 0.93) item.yaw = turnDelta(0, wrist + pose.offset)
  }
  pose.item = item
  const [tx, ty, tz] = toolTip[id] || [0, spoutHeight[id] ?? 0, 0]
  pose.tip.set(tx, ty, tz).applyQuaternion(q).add(p)
  pose.up.set(0, 1, 0).applyQuaternion(q)
}
export function heldPose() {
  return { position: v(), orientation: new Quaternion(), tip: v(), up: v(), outlet: v(), flow: 0 }
}
// XR squeeze/select events and gamepad readings can arrive on different
// frames. Use the latest transition, so a stale held bit can't trap a tool.
export function buttonState(button, signal, previous) {
  const pad = !!button
  const eventChanged = signal !== undefined && signal !== previous?.signal
  const down = eventChanged ? signal : pad !== previous?.pad ? pad : previous.down
  return { pad, signal, down }
}
function covers(o, p, side) {
  const { x, z } = localPoint({ x: p.x - o.x, z: p.z - o.z }, o.turn?.yaw)
  return Math.abs(x) <= o.w / 2 + side && Math.abs(z) <= o.d / 2 + side
}
function over(o, p, side = 0.027, vertical = 0.13) {
  return o && covers(o, p, side) && p.y >= o.y - o.h * 0.5 - 0.057 && p.y <= o.y + o.h * 0.5 + vertical
}
function dialAngle(q1, q2) {
  const delta = one.copy(q1).invert().multiply(q2)
  return turnDelta(0, 2 * Math.atan2(delta.z, delta.w))
}
const contacts = [
  'mix',
  'plate',
  'sheet',
  'board',
  'prepMat',
  'rest',
  'pan',
  'pot',
  'frontPan',
  'rearPan',
  'frontPot',
  'rearPot',
  'sink',
  'counter',
  'oven',
]
export function handActions(index, app, g, volumes, poses) {
  const h = index,
    pose = poses[h],
    other = 1 - h
  const sweep = new Sweep(),
    tilt = new Tilt(),
    egg = new EggTap(),
    knife = knifeContacts(g, volumes, pose),
    local = v(),
    inverse = new Quaternion()
  let held,
    spillStart = null,
    change,
    spoonFilled = false,
    touch = '',
    lastUse = -10,
    gripControl,
    began = false,
    flipped = false,
    roll,
    door
  const touchPoint = v(),
    aim = v()
  const trigger = (id, opts) => app.use(id, h, { physical: true, ...opts })
  function reset(keepGrip = false) {
    held = null
    pose.stir = null
    pose.flow = 0
    gripControl = roll = null
    began = !!keepGrip && began
    flipped = false
    egg.reset()
    knife.reset()
    spillStart = null
    spoonFilled = false
    sweep.reset()
    tilt.reset()
    touch = ''
  }
  function gripStart(position, q, hit) {
    if (g.paused || g.hands[h]) return
    reset()
    began = true
    const volume = volumes.near(position, 0.126) || hit
    if (!volume || volume.distance > 1.5) return
    const id = volume.id
    if (movable.includes(id) && g.loc(id) !== 'oven') {
      if (g.grab(id, h)) volumes.refresh()
    } else if (['left', 'right', 'dial', 'fridge', 'oven', 'drawer'].includes(id)) {
      gripControl = id
      change = q.clone()
      door = position.clone()
    } else if (id === 'potHandle' || id === 'panHandle') {
      trigger(id)
    } else {
      if (id !== 'board') trigger(id)
      began = !!g.hands[h]
    }
  }
  function dragControl(position, q) {
    if (!gripControl || g.paused) return
    if (change && ['left', 'right', 'dial'].includes(gripControl)) {
      const angle = dialAngle(change, q)
      if (Math.abs(angle) > 0.39) {
        trigger(gripControl, { reverse: angle > 0, tuning: true })
        change.copy(q)
      }
    } else if (door) {
      const z = position.z - door.z,
        side = door.x - position.x,
        lift = door.y - position.y
      const along = gripControl === 'fridge' ? side : gripControl === 'oven' ? lift : 0
      const delta = Math.abs(along) > Math.abs(z) ? along : z
      if ((!g.open[gripControl] && delta > 0.08) || (g.open[gripControl] && delta < -0.08)) {
        trigger(gripControl)
        door = null
      }
    }
  }
  // Work in vessel space. A mixing bowl or plate in the second hand
  // moves and tilts independently of the world and of the active tool.
  function relative(id, pos, out) {
    if (g.hands[other] === id) {
      const heldPose = poses[other]
      if (heldPose.tracked === false || vec.set(0, 1, 0).applyQuaternion(heldPose.orientation).y < 0.48)
        return false
      out.subVectors(pos, heldPose.position).applyQuaternion(inverse.copy(heldPose.orientation).invert())
      return true
    }
    const o = volumes.get(id)
    if (!o) return false
    out.set(pos.x - o.x, pos.y - (o.y - o.h * 0.48), pos.z - o.z)
    if (g.items[id]?.yaw) out.applyAxisAngle(upAxis, -g.items[id].yaw)
    return true
  }
  function heldTarget(pos) {
    const id = g.hands[other]
    if (!turnable(id) || !relative(id, pos, local)) return
    if (local.y < -0.03 || local.y > 0.286) return
    if (
      id === 'sheet'
        ? Math.abs(local.x) < 0.269 && Math.abs(local.z) < 0.192
        : Math.hypot(local.x, local.z) < (id === 'mix' ? 0.126 : 0.162)
    )
      return id
  }
  function destination(pos, handId) {
    const moving = heldTarget(pos)
    if (moving) return moving
    if (handId === 'sheet' && g.open.oven && volumes.ovenMouth.distanceToPoint(pos) < 0.244) return 'oven'
    const guide = g.guide(),
      wanted = volumes.get(guide.target)
    if (contacts.includes(guide.target) && guide.with === handId && over(wanted, pos, 0.038, 0.24))
      return guide.target
    let best = null,
      d = Infinity
    for (const id of contacts) {
      const m = volumes.get(id)
      if (!over(m, pos)) continue
      const gap = m.center.distanceTo(pos)
      if (gap < d) {
        best = id
        d = gap
      }
    }
    return best
  }
  function preview() {
    const id = g.hands[h]
    if (!id || !began || g.paused || pose.tracked === false) return
    const point = toolTip[id] ? pose.tip : pose.position
    const spot = destination(point, id)
    const transfer = transferPlan(g, h, spot)
    if (transfer) return transfer
    if (spot === 'sink') return
    // The forgiving zone just outside a vessel is for aiming food into it.
    // It mustn't swallow a release on the clear counter beside the vessel.
    if (spot && !toolTip[id] && !['board', 'prepMat'].includes(spot)) {
      const vessel = volumes.get(spot)
      if (!vessel || covers(vessel, point, 0)) return
    }
    let heading
    if (flatSize[id]) {
      const shaft =
        id === 'knife' ? vec.set(0, 0, 1).applyQuaternion(pose.orientation) : vec.copy(pose.up).negate()
      if (Math.hypot(shaft.x, shaft.z) > 0.2) heading = Math.atan2(shaft.x, shaft.z)
    }
    return counterPlan(g, volumes, h, pose.position, heading)
  }
  function release(lost = false) {
    gripControl = null
    if (!began) return
    const plan = !lost && preview()
    began = false
    const id = g.hands[h]
    if (!id) return
    const point = toolTip[id] ? pose.tip : pose.position
    if (plan?.target === 'surface') {
      g.placeLoose(h, plan.point, plan.yaw, volumes.blocked)
      volumes.refresh()
    } else if (plan) {
      const spot = plan.target
      const inHand = spot === g.hands[other]
      if (inHand) relative(spot, point, touchPoint)
      trigger(spot, {
        point: inHand ? touchPoint : volumes.relative(spot, point),
        local: inHand,
        dropping: true,
      })
    }
    if (g.hands[h] === id) {
      g.putBack(h)
      volumes.refresh()
    }
    reset()
  }
  function sample(t) {
    const id = g.hands[h]
    pose.stir = null
    pose.flow = 0
    // A held dial or handle is a grip with no inventory item. Sampling
    // the empty hand must not cancel it between movement frames.
    if (!id && gripControl) return
    if (held !== id) {
      reset(true)
      held = id
    }
    if (!id || g.paused || !Number.isFinite(pose.tip.x + pose.tip.y + pose.tip.z + t)) {
      reset(true)
      return
    }
    const p = pose.tip
    if (id === 'knife') {
      const edge = knife.sample(t)
      if (edge) trigger(edge.id, { accuracy: edge.accuracy })
      return
    }
    const c = g.cook
    if (id === 'plate' && c.plate.soup) {
      // Yaw alone does not change up.y. Allow a brief wobble while
      // lifting. A partly filled bowl can tip farther before losing soup.
      if (pose.up.y < (c.plate.soup === 2 ? 0.88 : 0.74)) {
        spillStart ??= t
        if (t - spillStart > 0.32) {
          const rim = vec.set(0, -1, 0).applyQuaternion(inverse.copy(pose.orientation).invert())
          rim.y = 0
          rim.normalize().multiplyScalar(0.143)
          rim.y = 0.083
          rim.applyQuaternion(pose.orientation).add(pose.position)
          g.spill(h, false, rim)
          spillStart = null
        }
      } else spillStart = null
      return
    }
    const rinse =
      (produce.includes(id) && !g.items[id].clean) ||
      (id === 'probe' && g.probeDirty) ||
      (id === 'tongs' && g.tongsDirty)
    if (rinse && over(volumes.get('sink'), pose.position, 0.008, 0.161)) {
      if (touch !== 'sink') {
        touch = 'sink'
        trigger('sink')
      }
      return
    }
    if (touch === 'sink') touch = ''
    if (id === 'eggs' && g.id === 'eggs') {
      aim.copy(p).addScaledVector(pose.up, EGG_HALF)
      if (!relative('mix', aim, local)) return egg.reset()
      const up = g.hands[other] === 'mix' ? aim.copy(pose.up).applyQuaternion(inverse).y : pose.up.y
      const crackPoint = egg.sample(local, up, t)
      if (crackPoint) trigger('mix', { crackPoint })
      return
    }
    const cupUp = id === 'ladle' ? vec.set(0, -0.342, 0.94).applyQuaternion(pose.orientation).y : pose.up.y
    const pouring =
      seasonings.includes(id) ||
      (id === 'mix' && c.whisk >= 5 && g.loc('eggs') === 'mix') ||
      (id === 'ladle' && g.load.ladle)
    if (pouring) {
      // Use the mouth of the bottle, the dipping side of the bowl rim,
      // or the ladle cup. Require uninterrupted contact above one target.
      if (id === 'mix') {
        const down = vec.set(0, -1, 0).applyQuaternion(inverse.copy(pose.orientation).invert())
        down.y = 0
        aim.copy(down.normalize().multiplyScalar(0.109))
        aim.y = 0.121
        aim.applyQuaternion(pose.orientation).add(pose.position)
      } else aim.copy(p)
      const target =
        id === 'mix'
          ? 'pan'
          : id === 'ladle'
            ? 'plate'
            : {
                caprese: 'plate',
                eggs: 'mix',
                soup: 'pot',
                steak: id.toLowerCase().includes('oil') ? 'pan' : 'rest',
                salmon: 'sheet',
              }[g.id]
      const wide = target === 'rest' || target === 'sheet'
      const floor =
        target === 'mix'
          ? 0.074
          : target === 'pot'
            ? 0.119
            : target === 'plate' && g.id === 'soup'
              ? 0.055
              : 0.018
      const overTop =
        relative(target, aim, local) &&
        local.y >= floor &&
        local.y <= floor + 0.355 &&
        (wide
          ? Math.abs(local.x) < 0.24 && Math.abs(local.z) < 0.175
          : Math.hypot(local.x, local.z) < (target === 'mix' ? 0.134 : 0.168))
      const amount = tilt.sample(cupUp, t, overTop, target)
      if (amount > 0) {
        pose.flow = amount
        pose.flowTarget = target
        pose.outlet.copy(aim)
      }
      if (amount === 1) {
        if (!trigger(target, { explicitPour: true })) tilt.reset()
        touch = ''
        spillStart = null
      } else if (id === 'ladle' && !overTop && cupUp < 0.35) {
        spillStart ??= t
        if (t - spillStart > 0.24) {
          const overPot =
            relative('pot', p, local) &&
            Math.hypot(local.x, local.z) < 0.142 &&
            local.y >= 0 &&
            local.y < 0.48
          g.spill(h, overPot, p)
          touch = ''
          tilt.reset()
          spillStart = null
        }
      } else spillStart = null
      return
    }
    const inside = (target, radius, top, bottom = -0.013) =>
      relative(target, p, local) &&
      Math.hypot(local.x, local.z) < radius &&
      local.y >= bottom &&
      local.y < top
    if (id === 'spoon' && g.id === 'steak' && g.handsOn) {
      if (!inside('pan', 0.164, 0.196)) {
        spoonFilled = false
        return
      }
      const radius = Math.hypot(local.x, local.z)
      if (local.y <= 0.054 && radius >= 0.081) spoonFilled = true
      if (spoonFilled && local.y >= 0.067 && radius < 0.078) {
        spoonFilled = false
        trigger('pan')
      }
      return
    }
    const stir =
      id === 'whisk' && c.whisk < 5
        ? 'mix'
        : id === 'spoon'
          ? g.id === 'steak'
            ? 'pan'
            : 'pot'
          : id === 'spatula' && g.loc('eggs') === 'pan' && !c.plate.main && !g.load.spatula && c.eggPeak < SET
            ? 'pan'
            : null
    if (stir) {
      const radius = stir === 'pot' ? 0.136 : stir === 'pan' ? 0.14 : 0.1
      const top =
        stir === 'mix'
          ? 0.104
          : stir === 'pot'
            ? c.stock
              ? brothSurface(c, c.plate.soup) + 0.035
              : 0.099
            : 0.078
      if (!inside(stir, radius * 1.12, top)) {
        sweep.reset()
        return
      }
      pose.stir = stir
      pose.stirX = local.x / radius
      pose.stirZ = local.z / radius
      if (sweep.sample(local.x, local.z, t, radius)) trigger(stir)
      return
    }
    if (id === 'tongs' && g.loc('steak') === 'pan' && !c.plate.main && !g.load.tongs && !canLiftSteak(c)) {
      if (!inside('pan', 0.138, roll === null || roll === undefined ? 0.086 : 0.222)) {
        roll = null
        flipped = false
        return
      }
      // Compare the two sides of the tongs against gravity, not the
      // headset yaw. This rejects looking around with the tool pitched.
      const side = vec.set(1, 0, 0).applyQuaternion(pose.orientation).y
      const normal = vec.set(0, 0, 1).applyQuaternion(pose.orientation).y
      if (Math.hypot(side, normal) < 0.145) return
      const bank = Math.atan2(side, normal)
      roll ??= bank
      const angle = Math.abs(turnDelta(roll, bank))
      if (!flipped && angle > 1.05) {
        flipped = true
        trigger('pan')
      }
      return
    }
    let target
    if (id === 'ladle' && !g.load.ladle) {
      tilt.reset()
      if (cupUp > 0.61 && inside('pot', 0.123, brothSurface(c, c.plate.soup) + 0.012, 0.016)) target = 'pot'
    } else if (id === 'probe' && !g.probeDirty) {
      if (
        g.id === 'steak' &&
        g.loc('steak') === 'pan' &&
        inside('pan', 0.102, 0.065, 0.015) &&
        Math.abs(local.z) < 0.058
      )
        target = 'pan'
      if (
        g.id === 'salmon' &&
        g.loc('sheet') !== 'oven' &&
        g.loc('salmon') === 'sheet' &&
        inside('sheet', 0.111, 0.076, 0.019) &&
        Math.abs(local.x) < 0.082 &&
        local.z <= 0.019
      )
        target = 'sheet'
    } else if (id === 'tongs') {
      if (g.load.tongs === 'raw' && inside('pan', 0.142, 0.087)) target = 'pan'
      else if (!g.load.tongs && g.loc('steak') === 'rest' && inside('rest', 0.131, 0.076)) target = 'rest'
      else if (!g.load.tongs && g.loc('steak') === 'pan' && inside('pan', 0.133, 0.074)) target = 'pan'
    } else if (id === 'spatula' && !g.load.spatula && !c.plate.main) {
      if (g.id === 'eggs' && g.loc('eggs') === 'pan' && inside('pan', 0.137, 0.067)) target = 'pan'
      if (g.id === 'salmon' && c.roast && g.loc('sheet') !== 'oven' && inside('sheet', 0.156, 0.069))
        target = 'sheet'
    } else if (id === 'mitt') {
      for (const key of ['potHandle', 'panHandle']) if (over(volumes.get(key), p, 0.018, 0.025)) target = key
      if (
        g.id === 'salmon' &&
        g.open.oven &&
        inside('sheet', 0.28, 0.123) &&
        (g.loc('sheet') === 'oven' || g.guide().verb === 'Return tray')
      )
        target = 'sheet'
    } else if (id === 'towel') {
      const tray = g.id === 'salmon' ? 'sheet' : 'rest'
      if (g.loc(g.id) === tray && inside(tray, 0.134, 0.085)) target = tray
    }
    if (!target) {
      touch = ''
      return
    }
    if (touch !== target && t - lastUse > 0.095) {
      touch = target
      lastUse = t
      trigger(target)
    }
  }
  return { reset, gripStart, release, dragControl, sample, preview }
}
