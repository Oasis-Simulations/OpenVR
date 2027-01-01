import { Quaternion, Vector3 } from 'three'
import { seasonings, movable, pans } from './layout.js'
import { handPlace } from './game.js'
import { produce } from './recipes.js'
import { Sweep, Tilt, turnDelta, turnable, localPoint } from './motion.js'
import { EggTap, EGG_HALF, RIM_HEIGHT, RIM_RADIUS } from './eggs.js'
import { knifeContacts } from './blade.js'
import { sliceGuide } from './plating.js'
import { SET, canLiftSteak, brothSurface } from './cooking.js'
import { flatSize } from './worktop.js'
import { positionOf } from './targets.js'
import { counterPlan, transferPlan } from './placement.js'
import { inProtein, lowestRim, onFillet, onSpears, onSteak, spoonBottom, TongRoll } from './tool-contact.js'

const half = Math.PI / 2
const v = (...args) => new Vector3(...args)
const upAxis = v(0, 1, 0),
  yawOffset = new Quaternion()
const rotation = new Quaternion().setFromAxisAngle(v(1, 0, 0), -half)
const opposite = new Quaternion().setFromAxisAngle(upAxis, Math.PI)
export const toolTip = {
  knife: [0, -0.022, -0.094],
  spoon: [0, 0.153, 0],
  whisk: [0, 0.166, 0],
  tongs: [0, 0.147, 0],
  ladle: [0, 0.178, -0.016],
  spatula: [0, 0.152, 0],
  probe: [0, 0.1735, 0],
  towel: [0, 0.03, 0],
}
export const spoutHeight = {
  stock: 0.2195,
  pepper: 0.243,
  oil: 0.2925,
  stoveOil: 0.2925,
  searOil: 0.2925,
  salt: 0.1135,
  stoveSalt: 0.1135,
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
  if (pose.grasp && (pose.grasp.id !== id || (item && pose.grasp.item !== item))) pose.grasp = null
  let y = 0,
    z = 0,
    x = 0
  if (pose.grasp) {
    p.add(vec.copy(pose.grasp.offset).applyQuaternion(q))
    q.multiply(pose.grasp.rotation)
  } else if (id === 'knife') z = -0.091
  else if (id === 'pan') {
    x = 0.272
    y = -0.081
    z = -0.158
  } else if (id === 'pot') {
    // Both side loops are usable. Turning the symmetric pot also keeps
    // the attached mitt on the loop that was actually picked up.
    if (pose.farLoop) q.multiply(opposite)
    x = -0.194
    y = -0.147
  } else if (id === 'towel') y = -0.127
  else if (toolTip[id] || id === 'mitt') {
    q.multiply(rotation)
    y = id === 'probe' ? 0.034 : id === 'mitt' ? 0.044 : 0.071
  } else if (spoutHeight[id]) y = -spoutHeight[id] * 0.45
  else if (id === 'plate' || id === 'mix' || id === 'sheet') {
    // Grip a rim without putting the hand through the food.
    x = (index === 0 ? -1 : 1) * (id === 'sheet' ? 0.195 : id === 'mix' ? 0.085 : 0.113)
    y = 0.012
  } else if (id) {
    z = -0.05
    y = -0.01
  }
  p.add(vec.set(x, y, z).applyQuaternion(q))
  if (id !== 'pot') pose.farLoop = false
  if (item && turnable(id)) {
    const dir = vec.set(0, 0, 1).applyQuaternion(q)
    if (!pose.grasp) {
      const wrist = Math.atan2(dir.x, dir.z)
      if (pose.item !== item) pose.offset = turnDelta(wrist, item.yaw)
      q.multiply(yawOffset.setFromAxisAngle(upAxis, pose.offset))
      dir.set(0, 0, 1).applyQuaternion(q)
    }
    if (Math.abs(dir.y) < 0.93) item.yaw = Math.atan2(dir.x, dir.z)
  }
  pose.item = item
  if (toolTip[id]) pose.tip.fromArray(toolTip[id])
  else pose.tip.set(id === 'stock' ? 0.016 : 0, spoutHeight[id] ?? 0, 0)
  pose.tip.applyQuaternion(q).add(p)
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
function validPose(pose) {
  return (
    pose.tracked !== false &&
    Math.abs(pose.orientation.lengthSq() - 1) < 0.01 &&
    Number.isFinite(pose.position.lengthSq() + pose.tip.lengthSq() + pose.up.lengthSq())
  )
}
function atRim(id, p) {
  if (id === 'sheet')
    return Math.abs(p.x) <= 0.28 && Math.abs(p.z) <= 0.21 && (Math.abs(p.x) >= 0.17 || Math.abs(p.z) >= 0.125)
  const radius = id === 'mix' ? RIM_RADIUS : 0.157
  const r = Math.hypot(p.x, p.z)
  return r >= radius * 0.57 && r <= radius + 0.03
}
function rimHeight(id, deep) {
  return id === 'mix' ? RIM_HEIGHT : id === 'plate' && deep ? 0.089 : 0.033
}
function atGrip(id, p, deep) {
  if (turnable(id)) return p.y >= -0.046 && p.y <= rimHeight(id, deep) + 0.03 && atRim(id, p)
  if (id === 'knife') return p.z >= 0.032 && p.z <= 0.175 && Math.hypot(p.x, p.y) < 0.043
  if (flatSize[id]) return p.y >= -flatSize[id][2] - 0.012 && p.y < 0.024 && Math.hypot(p.x, p.z) < 0.043
  if (spoutHeight[id] || id === 'towel')
    return p.y >= 0 && p.y <= (spoutHeight[id] || 0.25) && Math.hypot(p.x, p.z) < 0.067
  return Math.hypot(p.x, p.y - 0.025, p.z) < 0.061
}
function fitsOpening(id, x, z, margin = 0) {
  if (id === 'sheet') return Math.abs(x) <= 0.245 + margin && Math.abs(z) <= 0.173 + margin
  if (id === 'rest') return Math.abs(x) <= 0.19 + margin && Math.abs(z) <= 0.135 + margin
  const r = id === 'mix' ? RIM_RADIUS - 0.005 : id === 'pot' ? 0.136 : id === 'pan' ? 0.159 : 0.15
  return Math.hypot(x, z) <= r + margin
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
    tilt = (pose.tilt = new Tilt()),
    egg = new EggTap(),
    roll = new TongRoll(),
    knife = knifeContacts(g, volumes, pose),
    local = v(),
    inverse = new Quaternion()
  let heldItem,
    spillStart = null,
    change,
    spoonFilled = null,
    touch = '',
    lastUse = -Infinity,
    lastSample = null,
    gripControl,
    door
  const touchPoint = v(),
    normal = v(),
    aim = v()
  const trigger = (id, opts) => app.use(id, h, { physical: true, ...opts })
  function owns(id) {
    // A mitt can acquire a hot handle without a second squeeze. An
    // unrelated trigger pickup must never inherit an old grip release.
    return id && (pose.owner === g.items[id] || (pose.owner === g.items.mitt && g.items[id].withMitt))
  }
  function reset(keepGrip = false) {
    const item = g.items[g.hands[h]]
    pose.stir = null
    pose.flow = 0
    pose.flowTarget = null
    gripControl = null
    if (!keepGrip) {
      pose.owner = pose.grasp = pose.item = null
      pose.farLoop = false
    }
    roll.reset()
    egg.reset()
    knife.reset()
    spillStart = spoonFilled = lastSample = null
    lastUse = -Infinity
    sweep.reset()
    // A completed measure belongs to the bottle, including a trigger
    // pickup with no physical grip. Interrupt only an unfinished pour.
    if (heldItem !== item || !tilt.complete) tilt.reset()
    heldItem = item
    touch = ''
  }
  // Keep a real rim grasp or a handoff rigid in the receiving wrist's
  // frame. A center or ray pickup still uses the fitted, mirrored grip.
  function anchor(id, position, q, origin, orientation) {
    inverse.copy(q).invert()
    pose.grasp = {
      id,
      item: g.items[id],
      offset: v().subVectors(origin, position).applyQuaternion(inverse),
      rotation: inverse.clone().multiply(orientation),
    }
  }
  function takeFromOther(position, q) {
    const id = g.hands[other],
      from = poses[other]
    if (!id || !validPose(from) || g.dirty || g.washing || pans.includes(id)) return false
    const item = g.items[id]
    if ((from.item && from.item !== item) || item.withMitt || (id === 'sheet' && g.cook.degrees.sheet > 52))
      return false
    local.subVectors(position, from.position).applyQuaternion(inverse.copy(from.orientation).invert())
    if (!atGrip(id, local, g.id === 'soup')) return false
    if (id === 'plate' || id === 'mix') {
      if (!g.moveVessel(other)) return false
    } else {
      // Never store then re-grab. That would clear the load, send dirty
      // tongs to the sink or reopen the drawer on a thermometer pass.
      g.hands[other] = null
      g.hands[h] = id
      item.place = handPlace(h)
      g.revision++
    }
    from.owner = from.grasp = null
    from.flow = 0
    from.stir = from.flowTarget = null
    if (from.tilt?.complete) tilt.complete = true
    heldItem = item
    anchor(id, position, q, from.position, from.orientation)
    g.emit('grab', { id, hand: h })
    volumes.refresh()
    return true
  }
  function hold(position, q) {
    const id = g.hands[h]
    if (!id) return
    pose.owner = g.items[id]
    poseGrip(pose, id, position, q, h, pose.owner)
  }
  function potLoop(point) {
    const pot = volumes.get('pot')
    if (!pot) return
    const x = point.x - pot.x
    const y = point.y - (pot.y - pot.h * 0.48 + 0.144)
    if (Math.abs(Math.abs(x) - 0.188) < 0.046 && Math.abs(point.z - pot.z) < 0.082 && Math.abs(y) < 0.064)
      return x < 0 ? -1 : 1
  }
  function gripStart(position, q, hit, inReach) {
    if (
      g.paused ||
      pose.tracked === false ||
      !Number.isFinite(position.x + position.y + position.z) ||
      !(Math.abs(q.lengthSq() - 1) < 0.01)
    )
      return
    // A trigger-held item can be taken into a physical grip at any time.
    if (g.hands[h]) return hold(position, q)
    reset()
    if (takeFromOther(position, q)) return hold(position, q)
    const loop = potLoop(position)
    let volume = loop ? volumes.get('potHandle') : volumes.near(position, 0.126)
    // Prefer contact at the palm. For assisted pickups use the displayed
    // head-to-hit range, falling back to ray length without a viewer.
    if (!volume) {
      const distance = hit?.distance ?? 0
      if (!hit || !Number.isFinite(distance) || distance < 0 || !(inReach ?? distance <= 1.5)) return
      volume = hit
    }
    const id = volume.id
    if (movable.includes(id) && g.loc(id) !== 'oven') {
      if (g.grab(id, h)) {
        const item = g.items[id]
        if (g.hands[h] === id && (turnable(id) || (flatSize[id] && item.from === 'loose'))) {
          // Loose tools pivot at the model origin, not the center of
          // their asymmetric bounding box. Keep the heading on pickup,
          // rolling a resting knife onto its working edge for cutting.
          aim.copy(positionOf(g, id, item.from))
          const orientation = yawOffset.setFromAxisAngle(upAxis, item.yaw)
          if (flatSize[id] && id !== 'knife') orientation.multiply(rotation)
          local.subVectors(position, aim).applyQuaternion(inverse.copy(orientation).invert())
          if (atGrip(id, local, g.id === 'soup')) anchor(id, position, q, aim, orientation)
        }
        volumes.refresh()
      }
    } else if (['left', 'right', 'dial', 'fridge', 'oven', 'drawer'].includes(id)) {
      gripControl = id
      change = q.clone()
      door = position.clone()
    } else if (id === 'potHandle' || id === 'panHandle') {
      pose.farLoop = loop < 0
      trigger(id)
    } else {
      if (id !== 'board') trigger(id)
    }
    hold(position, q)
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
      if (!validPose(heldPose) || pans.includes(id)) return false
      inverse.copy(heldPose.orientation).invert()
      normal.copy(upAxis).applyQuaternion(inverse)
      if (!(normal.y > 0.48)) return false
      out.subVectors(pos, heldPose.position).applyQuaternion(inverse)
      return true
    }
    const o = volumes.get(id)
    if (!o) return false
    out.set(pos.x - o.x, pos.y - (o.y - o.h * 0.48), pos.z - o.z)
    if (g.items[id]?.yaw) out.applyAxisAngle(upAxis, -g.items[id].yaw)
    return true
  }
  // After relative(), compare a world-space tool axis with the vessel's
  // own up direction. A probe can enter a tilted tray from the side.
  function relativeUp(id, direction) {
    return g.hands[other] === id ? aim.copy(direction).applyQuaternion(inverse).y : direction.y
  }
  // A drop travels vertically in the room, even when the receiving
  // dish is tilted. Test the point where it crosses the opening.
  function landing(id, pos, out) {
    if (!relative(id, pos, out)) return false
    if (g.hands[other] === id) {
      const rim = rimHeight(id, g.id === 'soup')
      const height = out.y
      if (height > rim) out.addScaledVector(normal, (rim - height) / normal.y)
      out.y = height
    }
    return true
  }
  // A fingertip can brush a rim, but a loaded utensil cannot deliver
  // through the underside. Check height along the receiving dish's own
  // normal, including when the support hand has tilted the plate.
  function aboveBase(id) {
    if (id === 'plate' && g.load[g.hands[h]]) return local.y >= 0.006
    return local.y >= (turnable(id) ? 0 : -0.015)
  }
  function heldTarget(pos) {
    const id = g.hands[other]
    if (!turnable(id) || !landing(id, pos, local)) return
    if (aboveBase(id) && local.y <= 0.286 && fitsOpening(id, local.x, local.z, 0.015)) return id
  }
  function receives(id, pos, guided = false) {
    const m = volumes.get(id)
    if (!over(m, pos, guided ? 0.038 : 0.027, guided ? 0.24 : 0.13)) return false
    if (!(turnable(id) || pans.includes(id) || id === 'rest')) return true
    return relative(id, pos, local) && aboveBase(id) && fitsOpening(id, local.x, local.z, 0.015)
  }
  function destination(pos, handId) {
    const moving = heldTarget(pos)
    if (moving) return moving
    if (handId === 'sheet' && receives('sheetStand', pos, true)) return 'sheetStand'
    if (handId === 'sheet' && g.open.oven && volumes.ovenMouth.distanceToPoint(pos) < 0.244) return 'oven'
    const guide = g.guide()
    if (contacts.includes(guide.target) && guide.with === handId && receives(guide.target, pos, true))
      return guide.target
    let best = null,
      d = Infinity
    for (const id of contacts) {
      const m = volumes.get(id)
      if (!receives(id, pos)) continue
      const gap = m.center.distanceTo(pos)
      if (gap < d) {
        best = id
        d = gap
      }
    }
    return best
  }
  function canWipe(tray) {
    // Let the edge of the towel overlap the food. A release high above
    // the tray or onto bare metal must not dry the protein.
    return (
      (tray === 'rest' || tray === 'sheet') &&
      g.loc(g.id) === tray &&
      relative(tray, pose.tip, local) &&
      local.y >= 0.008 &&
      local.y <= 0.092 &&
      (tray === 'rest' ? onSteak(local, false, -0.054) : onFillet(local, -0.056))
    )
  }
  function preview() {
    const id = g.hands[h]
    if (!owns(id) || g.paused || !validPose(pose)) return
    const point = toolTip[id] ? pose.tip : pose.position
    const spot = destination(point, id)
    const transfer = (id !== 'towel' || canWipe(spot)) && transferPlan(g, h, spot)
    if (transfer?.target === 'plate' && g.id === 'caprese' && landing('plate', point, local))
      return sliceGuide(g, transfer, local)
    if (transfer) return transfer
    if (spot === 'sink') return
    // Releasing over the board returns the knife to its reserved spot.
    // The blade can overhang the wood when laying the grip on clear marble.
    if (id === 'knife' && over(volumes.get('board'), pose.position, 0, 0.3)) return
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
    const id = g.hands[h]
    if (!owns(id)) return reset()
    const plan = !lost && preview()
    const point = toolTip[id] ? pose.tip : pose.position
    if (plan?.target === 'surface') {
      g.placeLoose(h, plan.point, plan.yaw, volumes.blocked)
      volumes.refresh()
    } else if (plan) {
      const spot = plan.target
      const inHand = spot === g.hands[other]
      if (inHand) landing(spot, point, touchPoint)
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
    pose.flowTarget = null
    // A held dial or handle is a grip with no inventory item. Sampling
    // the empty hand must not cancel it between movement frames.
    if (!id) {
      if (heldItem && !gripControl) reset()
      return
    }
    if (heldItem !== g.items[id] || (lastSample !== null && (t < lastSample || t - lastSample > 0.55)))
      reset(true)
    if (g.paused || !validPose(pose) || !Number.isFinite(t)) {
      reset(true)
      return
    }
    lastSample = t
    const p = pose.tip
    if (id === 'knife') {
      const edge = knife.sample(t)
      if (edge) trigger(edge.id, edge)
      return
    }
    const c = g.cook
    if (id === 'plate' && c.plate.soup) {
      // Yaw alone does not change up.y. Allow a brief wobble while
      // lifting. A partly filled bowl can tip farther before losing soup.
      if (pose.up.y < (c.plate.soup === 2 ? 0.88 : 0.74)) {
        spillStart ??= t
        if (t - spillStart > 0.32) {
          lowestRim(aim, pose, 0.089, 0.15)
          g.spill(h, false, aim)
          spillStart = null
        }
      } else spillStart = null
      return
    }
    const rinse = (produce.includes(id) && !g.items[id].clean) || (g.dirtyTool?.(id) && !g.load[id])
    if (rinse && over(volumes.get('sink'), p, 0.008, 0.161)) {
      roll.reset()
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
      const up = relativeUp('mix', pose.up)
      const crackPoint = egg.sample(local, up, t)
      if (crackPoint) trigger('mix', { crackPoint })
      return
    }
    const cupUp = id === 'ladle' ? lowestRim(aim, pose, 0.041, 0.048, true) : pose.up.y
    const pouring =
      seasonings.includes(id) ||
      (id === 'mix' && c.whisk >= 5 && g.loc('eggs') === 'mix') ||
      (id === 'ladle' && g.load.ladle)
    if (pouring) {
      // Use the mouth of the bottle, the dipping side of the bowl rim,
      // or the ladle cup. Require uninterrupted contact above one target.
      if (id === 'mix') lowestRim(aim, pose, RIM_HEIGHT, RIM_RADIUS - 0.003)
      else if (id !== 'ladle') aim.copy(p)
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
      const floor =
        target === 'mix'
          ? 0.074
          : target === 'pot'
            ? 0.119
            : target === 'plate' && g.id === 'soup'
              ? 0.055
              : 0.018
      const overTop =
        landing(target, aim, local) &&
        local.y >= floor &&
        local.y <= floor + 0.355 &&
        fitsOpening(target, local.x, local.z, 0.006) &&
        (target !== 'rest' ||
          (g.loc('steak') === 'rest' && !g.load.tongs && onSteak(local, false, -0.016))) &&
        (target !== 'sheet' ||
          (g.loc('salmon') === 'sheet' &&
            g.loc('sheet') !== 'oven' &&
            (onFillet(local, -0.018) || (g.loc('asparagus') === 'sheet' && onSpears(local, 0.018)))))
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
            relative('pot', aim, local) &&
            fitsOpening('pot', local.x, local.z, 0.006) &&
            local.y >= 0 &&
            local.y < 0.48
          g.spill(h, overPot, aim)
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
      if (
        !inside('pan', 0.16, 0.216, -0.006) ||
        c.foam < 1 ||
        c.degrees.pan < 75 ||
        g.loc('butter') !== 'pan' ||
        g.loc('steak') !== 'pan' ||
        c.plate.main ||
        g.load.tongs
      ) {
        spoonFilled = null
        return
      }
      const face = spoonBottom(pose, aim)
      relative('pan', aim, touchPoint)
      const radius = Math.hypot(touchPoint.x, touchPoint.z)
      if (face < -0.15 || (spoonFilled !== null && t - spoonFilled > 2.5)) spoonFilled = null
      if (
        face > 0.23 &&
        touchPoint.y >= -0.01 &&
        touchPoint.y <= 0.03 &&
        radius >= 0.06 &&
        radius <= 0.153 &&
        !onSteak(touchPoint, true, 0.012)
      )
        spoonFilled = t
      if (spoonFilled !== null && local.y >= 0.067 && onSteak(local, true, 0.003)) {
        spoonFilled = null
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
          ? 0.094
          : stir === 'pot'
            ? c.stock
              ? brothSurface(c, c.plate.soup) + 0.035
              : 0.099
            : 0.078
      if (!inside(stir, Math.min(radius * 1.12, stir === 'pot' ? 0.138 : 0.15), top, -0.006)) {
        sweep.reset()
        return
      }
      pose.stir = stir
      pose.immersion = Math.min(1, Math.max(0, (top - local.y) / 0.043))
      pose.stirX = local.x / radius
      pose.stirZ = local.z / radius
      if (sweep.sample(local.x, local.z, t, radius)) trigger(stir)
      return
    }
    if (id === 'tongs' && g.loc('steak') === 'pan' && !c.plate.main && !g.load.tongs && !canLiftSteak(c)) {
      if (!inside('pan', 0.14, roll.engaged ? 0.222 : 0.077, 0.011)) return roll.reset()
      if (local.y < 0.078 && !onSteak(local, true, -0.009)) return roll.reset()
      if (roll.sample(pose.orientation)) trigger('pan')
      return
    }
    let target
    if (id === 'ladle' && !g.load.ladle) {
      tilt.reset()
      const surface = brothSurface(c, c.plate.soup)
      // The lip has to break the surface. Dipping only the outside of
      // the cup or reaching through the wall cannot collect soup.
      if (
        cupUp > 0.61 &&
        inside('pot', 0.108, surface + 0.004, 0.011) &&
        relative('pot', aim, touchPoint) &&
        touchPoint.y <= surface + 0.007 &&
        fitsOpening('pot', touchPoint.x, touchPoint.z)
      )
        target = 'pot'
    } else if (id === 'probe' && !g.probeDirty) {
      const steak = g.id === 'steak'
      const vessel = steak ? 'pan' : 'sheet'
      if (
        (steak || g.id === 'salmon') &&
        g.loc(g.id) === vessel &&
        g.loc(vessel) !== 'oven' &&
        relative(vessel, p, local) &&
        inProtein(local, steak) &&
        relativeUp(vessel, pose.up) <= 0.2
      )
        target = vessel
    } else if (id === 'tongs') {
      if (g.load.tongs === 'raw' && inside('pan', 0.142, 0.087, 0.008)) target = 'pan'
      else if (!g.load.tongs && !c.plate.main) {
        const place = g.loc('steak')
        if (
          (place === 'rest' || place === 'pan') &&
          inside(place, 0.133, 0.076, 0.011) &&
          onSteak(local, place === 'pan', -0.009)
        )
          target = place
      }
    } else if (id === 'spatula' && !g.load.spatula && !c.plate.main) {
      const face = vec.set(0, 0, 1).applyQuaternion(pose.orientation)
      if (g.id === 'eggs' && g.loc('eggs') === 'pan' && inside('pan', 0.135, 0.061, 0.008) && face.y > 0.33)
        target = 'pan'
      if (
        g.id === 'salmon' &&
        c.roast &&
        g.loc('sheet') !== 'oven' &&
        g.loc('salmon') === 'sheet' &&
        inside('sheet', 0.154, 0.062, 0.009) &&
        (onFillet(local, -0.012) ||
          (g.loc('asparagus') === 'sheet' && local.y <= 0.05 && onSpears(local, 0.012))) &&
        relativeUp('sheet', face) > 0.33
      )
        target = 'sheet'
    } else if (id === 'mitt') {
      const loop = potLoop(p)
      if (loop) {
        target = 'potHandle'
        pose.farLoop = loop < 0
      } else if (over(volumes.get('panHandle'), p, 0.018, 0.025)) target = 'panHandle'
      if (
        g.id === 'salmon' &&
        g.open.oven &&
        relative('sheet', p, local) &&
        local.y >= -0.013 &&
        local.y <= 0.123 &&
        fitsOpening('sheet', local.x, local.z, 0.035) &&
        (g.loc('sheet') === 'oven' || g.guide().verb === 'Return tray')
      )
        target = 'sheet'
    } else if (id === 'towel') {
      const tray = g.id === 'salmon' ? 'sheet' : 'rest'
      if (canWipe(tray)) target = tray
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
  return { reset, gripStart, release, dragControl, sample, preview, holdsVessel: () => turnable(g.hands[h]) }
}
