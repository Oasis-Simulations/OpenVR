import { Quaternion, Vector3 } from 'three'
import { BOARD, COUNTER, seasonings, movable, wells, fridgeItems } from './layout.js'
import { produce } from './recipes.js'
import { Blade, Sweep, Tilt } from './motion.js'
import { cutPoint, surfacePoint } from './targets.js'

const half = Math.PI / 2
const v = (...args) => new Vector3(...args)
const rotation = new Quaternion().setFromAxisAngle(v(1, 0, 0), -half)
const toolTip = {
  knife: [0, -0.022, -0.094],
  spoon: [0, 0.153, 0],
  whisk: [0, 0.166, 0],
  tongs: [0, 0.147, 0],
  ladle: [0, 0.185, -0.018],
  spatula: [0, 0.152, 0],
  probe: [0, 0.169, 0],
  towel: [0, 0.03, 0],
}
const anIngredient = (id) => wells.includes(id) || fridgeItems.includes(id)
const height = {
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

export function poseGrip(pose, id, position, orientation, index) {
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
  } else if (height[id]) y = -height[id] * 0.45
  else if (id === 'plate' || id === 'mix' || id === 'sheet') {
    // Grip a rim without putting the hand through the food.
    x = (index === 0 ? -1 : 1) * (id === 'sheet' ? 0.195 : id === 'mix' ? 0.085 : 0.113)
    y = 0.012
  } else {
    z = -0.05
    y = -0.01
  }
  p.add(vec.set(x, y, z).applyQuaternion(q))
  const [tx, ty, tz] = toolTip[id] || [0, height[id] ?? 0, 0]
  pose.tip.set(tx, ty, tz).applyQuaternion(q).add(p)
  pose.up.set(0, 1, 0).applyQuaternion(q)
}
export function heldPose() {
  return { position: v(), orientation: new Quaternion(), tip: v(), up: v() }
}
function over(o, p, side = 0.027, vertical = 0.13) {
  return (
    o &&
    Math.abs(o.x - p.x) <= o.w / 2 + side &&
    Math.abs(o.z - p.z) <= o.d / 2 + side &&
    p.y >= o.y - o.h * 0.5 - 0.057 &&
    p.y <= o.y + o.h * 0.5 + vertical
  )
}
function onSurface(volumes, p) {
  if (p.y > COUNTER + 0.265 || p.y < COUNTER - 0.072) return
  const point = surfacePoint(p)
  if (!point) return
  for (const o of volumes.all()) {
    if (Math.abs(p.x - o.x) < o.w * 0.5 + 0.025 && Math.abs(p.z - o.z) < o.d * 0.5 + 0.025) return
  }
  return point
}
function dialAngle(q1, q2) {
  const delta = one.copy(q1).invert().premultiply(q2)
  return 2 * Math.atan2(delta.z, delta.w)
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
    blade = new Blade()
  let held,
    change,
    touch = '',
    lastUse = -10,
    gripControl,
    began = false,
    flipped = false,
    roll,
    door
  const touchPoint = v(),
    aim = v()
  const trigger = (id, opts) => app.use(id, h, opts)
  function reset(keepGrip = false) {
    held = null
    gripControl = roll = null
    began = !!keepGrip && began
    flipped = false
    blade.reset()
    sweep.reset()
    tilt.reset()
    touch = ''
  }
  function gripStart(position, q, hit) {
    if (g.paused) return
    began = true
    if (g.hands[h]) return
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
      trigger(id)
      began = false
    }
  }
  function dragControl(position, q) {
    if (!gripControl || g.paused) return
    if (change && ['left', 'right', 'dial'].includes(gripControl)) {
      const angle = dialAngle(change, q)
      if (Math.abs(angle) > 0.39) {
        trigger(gripControl, { reverse: angle > 0 })
        change.copy(q)
      }
    } else if (door) {
      const delta = position.z - door.z
      if ((!g.open[gripControl] && delta > 0.08) || (g.open[gripControl] && delta < -0.08)) {
        trigger(gripControl)
        door = null
      }
    }
  }
  function heldTarget(pos) {
    const id = g.hands[other]
    if (!id || !['plate', 'mix', 'sheet'].includes(id)) return
    const center = poses[other].position
    if (
      Math.abs(pos.x - center.x) < (id === 'sheet' ? 0.28 : 0.174) &&
      Math.abs(pos.z - center.z) < 0.192 &&
      pos.y - center.y > -0.065 &&
      pos.y - center.y < 0.276
    )
      return id
  }
  function destination(pos, handId) {
    const moving = heldTarget(pos)
    if (moving) return moving
    if (handId === 'sheet' && g.open.oven && volumes.ovenMouth.distanceToPoint(pos) < 0.244) return 'oven'
    const guide = g.guide()
    const wanted = volumes.get(guide.target)
    if (guide.with === handId && over(wanted, pos, 0.039, 0.17)) return guide.target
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
  function release() {
    gripControl = null
    if (!began) return
    began = false
    const id = g.hands[h]
    if (!id || g.paused) return
    const point = toolTip[id] ? pose.tip : pose.position
    const spot = destination(point, id)
    if (
      spot &&
      (anIngredient(id) ||
        id === 'sheet' ||
        id === 'plate' ||
        (id === 'mix' && g.loc('eggs') === 'mix') ||
        id === 'pan' ||
        id === 'pot' ||
        g.load[id] ||
        (id === 'mitt' && touch !== spot) ||
        id === 'towel')
    ) {
      const relative =
        spot === g.hands[other]
          ? touchPoint.subVectors(point, poses[other].position).clone()
          : volumes.relative(spot, point)
      trigger(spot, { point: relative, dropping: true })
    }
    if (g.hands[h] === id) {
      const p = !spot && onSurface(volumes, pose.position)
      if (!p || !g.placeLoose(h, p)) g.putBack(h)
      volumes.refresh()
    }
    reset()
  }
  function sample(t) {
    const id = g.hands[h]
    if (held !== id) {
      held = id
      blade.reset()
      tilt.reset()
      sweep.reset()
      roll = null
      touch = ''
    }
    if (!id || g.paused || (id !== 'knife' && id !== 'eggs' && t - lastUse < 0.095)) return
    const guide = g.guide()
    const p = pose.tip
    const act = (key, options) => {
      lastUse = t
      return trigger(key, options)
    }
    if (id === 'knife') {
      let food,
        d = 0.137
      for (const o of volumes.all()) {
        if (g.loc(o.id) !== 'board' || g.chopped(o.id)) continue
        const dx = Math.hypot(o.x - p.x, o.z - p.z)
        if (dx < d) {
          d = dx
          food = o
        }
      }
      if (!food || Math.abs(pose.up.y) < 0.42) {
        blade.reset()
        return
      }
      if (touch !== food.id) {
        touch = food.id
        blade.reset()
      }
      aim.set(food.x, BOARD, food.z)
      const stroke = blade.sample(p, t, aim, cutPoint(g, food.id).x)
      if (stroke) act(food.id, { accuracy: stroke.accuracy })
      return
    }
    // Resolve contact from the utensil tip, including when a player works
    // ahead of the current hint or holds a bowl in their other hand.
    const at = (id) => over(volumes.get(id), p, 0.032, 0.1) || heldTarget(p) === id
    const rinse =
      (produce.includes(id) && !g.items[id].clean) ||
      (id === 'probe' && g.probeDirty) ||
      (id === 'tongs' && g.tongsDirty)
    let target = guide.target,
      gesture = guide.with === id ? guide.gesture : null
    if (rinse && over(volumes.get('sink'), pose.position, 0.008, 0.161)) target = 'sink'
    else if ((id === 'whisk' && g.cook.whisk < 5) || id === 'eggs') {
      target = 'mix'
      gesture = 'stir'
    } else if (id === 'spoon' && (at('pot') || at('pan'))) {
      target = at('pot') ? 'pot' : 'pan'
      gesture = 'stir'
    } else if (id === 'spatula' && at('pan') && g.loc('eggs') === 'pan' && g.cook.heat.left) {
      target = 'pan'
      gesture = 'stir'
    } else if (id === 'tongs' && at('pan') && g.loc('steak') === 'pan' && g.cook.heat.left) {
      target = 'pan'
      gesture = 'flip'
    } else if (
      seasonings.includes(id) ||
      (id === 'mix' && g.cook.whisk >= 5 && g.loc('eggs') === 'mix') ||
      (id === 'ladle' && g.load.ladle)
    ) {
      const possible =
        id === 'mix' ? ['pan'] : id === 'ladle' ? ['plate'] : ['plate', 'pot', 'pan', 'rest', 'sheet', 'mix']
      target = possible.find((slot) => heldTarget(p) === slot || over(volumes.get(slot), p, 0.045, 0.356))
      if (!target) {
        tilt.reset()
        return
      }
      gesture = 'pour'
    } else if (id === 'probe' && g.id === 'steak' && at('pan') && g.loc('steak') === 'pan') target = 'pan'
    else if (id === 'probe' && g.id === 'salmon' && at('sheet') && g.loc('salmon') === 'sheet')
      target = 'sheet'
    else if (guide.with !== id) {
      touch = ''
      sweep.reset()
      return
    }
    const vol = volumes.get(target)
    const overTarget = over(vol, p, 0.032, 0.1) || heldTarget(p) === target
    if (target === 'sink') {
      const inside = over(vol, pose.position, 0.008, 0.161)
      if (inside && touch !== 'sink') {
        touch = 'sink'
        act('sink')
      }
      if (!inside) touch = ''
      return
    }
    if (id === 'eggs' && target === 'mix') {
      const center = vol?.center || poses[other].position
      const stroke = blade.sample(p, t, aim.set(center.x, center.y + 0.061, center.z))
      if (stroke) act('mix')
      return
    }
    if (gesture === 'stir') {
      const center = vol?.center || poses[other].position
      const radius = target === 'pot' ? 0.133 : target === 'pan' ? 0.139 : 0.093
      if (!overTarget || p.y > center.y + 0.073) {
        sweep.reset()
        return
      }
      if (sweep.sample(p.x - center.x, p.z - center.z, t, radius)) act(target)
      return
    }
    if (gesture === 'pour') {
      // Rotate a bottle about its measured spout. A ladle's cup faces
      // local Z, so rolling the wrist spills the contents into the bowl.
      const up = id === 'ladle' ? vec.set(0, 0, 1).applyQuaternion(pose.orientation).y : pose.up.y
      const close = over(vol, p, 0.076, 0.356) || heldTarget(p) === target
      if (tilt.sample(up, t, close) === 1) act(target, { explicitPour: true })
      return
    }
    if (id === 'tongs' && gesture === 'flip') {
      if (!overTarget) {
        roll = null
        flipped = false
        return
      }
      if (!roll) roll = pose.orientation.clone()
      if (!flipped && roll.angleTo(pose.orientation) > 1.05) {
        flipped = true
        act(target)
      }
      return
    }
    if (!overTarget) {
      touch = ''
      return
    }
    // Dip below the rim before scooping. A new contact is required for
    // every transfer. The trigger remains an alternative to each motion.
    if (touch === target || (vol && p.y > vol.y + vol.h * 0.55 + 0.056)) return
    if (['probe', 'tongs', 'ladle', 'spatula', 'towel', 'mitt'].includes(id)) {
      touch = target
      act(target)
    }
  }
  return { reset, gripStart, release, dragControl, sample }
}
