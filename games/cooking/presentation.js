import * as T from 'three'
import {
  movable,
  tools,
  seasonings,
  fridgeItems,
  wells,
  mounts,
  clamp,
  COUNTER,
  BOARD,
  timerButtons,
} from './layout.js'
import { group, shade, half, PI, vec, mesh } from './geometry.js'
import {
  itemModel,
  dishStage,
  steakInPan,
  makerMark,
  panContents,
  potContents,
  plateModel,
  platedBroth,
  mixture,
  inTool,
  trayContents,
} from './dishes.js'
import { restPose } from './scene.js'
import { cutPoint, positionOf } from './targets.js'
import { digital } from './fixtures.js'
import { browning, eggStage, fishStage, brothLevel, steakFaces } from './cooking.js'
import { effects, landingGuide } from './effects.js'
import { bowlSurface, drops, stirredContents } from './liquid.js'
import { clockText } from './recipes.js'
import { createChef } from './instructor.js'
import { slicing } from './slicing.js'
import { boardMarks } from './board-marks.js'
import { restingSurfaces } from './resting-surfaces.js'
import { utensilTraces } from './utensil-traces.js'
import { liftPose } from './pointer-pose.js'

const temp = vec(),
  q = new T.Quaternion()
const clamp01 = (x) => clamp(x, 0, 1)
const duration = {
  cut: 0.295,
  stir: 0.426,
  scoop: 0.367,
  plate: 0.326,
  flip: 0.64,
  pour: 0.695,
  crack: 0.56,
  probe: 0.69,
  water: 0.715,
  baste: 0.62,
  wipe: 0.416,
}
const actionsWithoutTarget = {
  cut: 'board',
  flip: 'pan',
  stir: 'pot',
  baste: 'pan',
  water: 'sink',
  plate: 'plate',
  crack: 'mix',
}
const concealed = ['mix', 'pan', 'pot', 'plate', 'sheet']
const noHold = ['left', 'right', 'dial', 'fridge', 'oven', 'ovenTimer', 'timer', 'drawer', ...timerButtons]

function setChild(p, child) {
  p.clear()
  if (child) p.add(child)
}
export function presentation(view, g, volumes) {
  const { root, items, camera, renderer, controls } = view
  const fixed = {},
    content = {},
    shadow = {},
    base = {},
    last = {},
    actions = [null, null]
  const fx = effects(root, g, content)
  const settleBowl = bowlSurface(),
    spill = drops(root)
  const chef = createChef(root)
  const manual = {}
  const pointers = [
    { x: 0.13, y: -0.14 },
    { x: -0.13, y: -0.14 },
  ]
  const grip = [null, null]
  const gestures = [null, null]
  const placements = [null, null]
  const guides = [landingGuide(root), landingGuide(root)]
  const settling = new Map()
  const lifting = [null, null]
  const piles = { tomato: group(root), mozzarella: group(root) }
  for (const id of movable) {
    const m = mounts[id]
    const existing = items[id]
    if (existing) root.remove(existing)
    const object = (items[id] = group(root))
    object.name = id
    base[id] = group(object)
    if (existing) {
      existing.position.set(0, 0, 0)
      existing.quaternion.identity()
      base[id].add(existing)
    }
    content[id] = group(object)
    const w =
      id === 'plate'
        ? 0.445
        : id === 'knife'
          ? 0.085
          : id === 'sheet'
            ? 0.689
            : tools.includes(id)
              ? 0.148
              : Math.min(m.w * 1.67, 0.301)
    shadow[id] = shade(root, 0, 0, 0, w, id === 'knife' ? 0.494 : w, id === 'knife' ? 0.64 : 0.47)
  }
  for (const id of ['pot', 'pan']) fixed[id] = content[id]
  makerMark(base.mix, 0.12, 0.128, 0xffedc9)
  const updateTraces = utensilTraces(items, g)
  const markEvent = boardMarks(root, g)
  const rounds = slicing(g, base, content)
  restingSurfaces(root)
  const flow = {
    pan: stirredContents(content.pan, 11),
    pot: stirredContents(content.pot, 3.4),
    mix: stirredContents(content.mix, 6),
  }
  const probeScreen = digital(base.probe, 0, -0.017, 0.014, 0.054, 0.029, [0, 0, half])
  const steakPivot = group(items.pan, 0, 0.038, 0, -0.183)
  const steakFace = group(steakPivot)
  const wrapped = base.mitt.clone()
  root.add(wrapped)
  const turn = group(root)
  const strobe = new T.MeshBasicMaterial({
    color: 0xffbc59,
    transparent: true,
    opacity: 0.87,
    depthWrite: false,
    toneMapped: false,
  })
  const halo = mesh(turn, new T.RingGeometry(0.07, 0.073, 56), strobe, 0, 0, 0, [-half, 0, 0])
  halo.renderOrder = 3
  mesh(
    turn,
    new T.RingGeometry(0.073, 0.084, 56),
    new T.MeshBasicMaterial({ color: 0xff9423, transparent: true, opacity: 0.24, depthWrite: false }),
    0,
    0,
    0,
    [-half, 0, 0],
  )
  function poseItems() {
    for (const id of movable) {
      const object = items[id],
        loc = g.loc(id)
      const visible =
        !(loc === 'home' && wells.includes(id)) &&
        !concealed.includes(loc) &&
        !(id === 'steak' && g.load.tongs === 'raw')
      const held = g.held(id)
      object.visible = visible
      if (controls.stock[id]) controls.stock[id].visible = loc === 'home'
      const shadowObj = shadow[id]
      shadowObj.visible =
        visible &&
        !held &&
        loc !== 'oven' &&
        (!tools.includes(id) || id === 'towel' || id === 'knife' || loc !== 'home')
      if (!visible) continue
      if (!held) {
        const { x, y, z, flat } = positionOf(g, id)
        object.rotation.set(0, 0, 0)
        if (loc === 'home') restPose(id, object)
        else {
          object.position.set(x, y, z)
          if (flat)
            object.rotation.set(id === 'knife' ? 0 : -half, g.items[id].yaw, id === 'knife' ? half : 0, 'YXZ')
        }
        if (id === 'plate' && loc === 'pass') object.rotation.y = g.items.plate.yaw
        if (loc === 'home' && fridgeItems.includes(id)) object.position.y += 0.004
        if (id === 'knife' && loc === 'home') {
          shadowObj.rotation.z = -0.209
          shadowObj.position.set(0.172, BOARD + 0.001, 0.222)
        } else {
          if (id === 'knife') shadowObj.rotation.z = -g.items[id].yaw
          shadowObj.position.set(x, flat ? COUNTER + 0.001 : y + 0.0008, z)
        }
      }
    }
  }
  function updateItems(cracked) {
    const c = g.cook
    for (const id of [...fridgeItems, ...wells]) {
      if (items[id].visible) setChild(base[id], itemModel(g, id))
      if (piles[id]) {
        const extra = piles[id]
        extra.visible = !!(g.id === 'caprese' && g.held(id) && g.chopped(id) && c.plate[id] < 3)
        if (extra.visible) {
          const { x, y, z } = positionOf(g, id, g.items[id].from)
          extra.position.set(x, y, z)
          extra.rotation.y = g.items[id].restYaw ?? g.items[id].yaw
          setChild(extra, itemModel(g, id, true))
        }
      }
    }
    for (const id of ['tongs', 'spatula', 'ladle']) setChild(content[id], inTool(g, id))
    setChild(base.plate, plateModel(g))
    setChild(content.plate, platedBroth(g))
    content.plate.position.y = 0.02 + c.plate.soup * 0.021
    setChild(content.mix, mixture(g, cracked))
    setChild(content.sheet, trayContents(g))
    setChild(fixed.pan, panContents(g))
    setChild(fixed.pot, potContents(g))
    steakPivot.visible = g.loc('steak') === 'pan' && !c.plate.main && !g.load.tongs
    if (steakPivot.visible) {
      const portion = steakInPan(g)
      portion.position.y = -0.019
      setChild(steakFace, portion)
    }
  }
  // Direct manipulation owns the grip until release. For the short trip
  // back to a carrying pose, clear the rim first, then draw the hand back.
  function lift(id, hand, from) {
    if (!g.motion || renderer.xr.isPresenting || !from || g.hands[hand] !== id) return
    if (from.position.distanceToSquared(camera.position) > 2.4 ** 2) return
    const loaded = !!g.load[id]
    const heavy = ['plate', 'mix', 'sheet', 'pot', 'pan'].includes(id)
    lifting[hand] = {
      id,
      t: 0,
      duration: loaded ? 0.24 : heavy ? 0.22 : 0.165,
      clearance: loaded ? 0.11 : heavy ? 0.073 : 0.054,
      from: from.position.clone(),
      orientation: from.quaternion.clone(),
      eye: camera.position.clone(),
      look: camera.quaternion.clone(),
    }
  }
  function carry(obj, h, dt) {
    const move = lifting[h]
    if (!move) return
    // No lag on a drag, a new gesture, a station jump or a VR hand.
    if (
      !g.motion ||
      grip[h] ||
      gestures[h] ||
      pointers[h].drag ||
      g.hands[h] !== move.id ||
      camera.position.distanceToSquared(move.eye) > 0.38 ** 2 ||
      Math.abs(camera.quaternion.dot(move.look)) < 0.94
    ) {
      lifting[h] = null
      return
    }
    if (!g.paused) move.t += dt / move.duration
    if (move.t >= 1) {
      lifting[h] = null
      return
    }
    const t = move.t
    const remaining = 1 - t * t * (3 - 2 * t)
    obj.position.lerp(move.from, remaining)
    obj.position.y += move.clearance * 6.75 * t * (1 - t) ** 2
    obj.quaternion.slerp(move.orientation, remaining)
  }
  function action(e) {
    rounds.action(e)
    markEvent(e)
    if (e.type === 'start') {
      settling.clear()
      lifting.fill(null)
      spill.reset()
      actions.fill(null)
      last.stage = undefined
      gestures.fill(null)
      for (const vessel of Object.values(flow)) vessel.reset()
    }
    if (e.type === 'grab') {
      const source = items[e.id]
      actions[e.hand] = null
      if (source?.visible) lift(e.id, e.hand, source)
      else if (wells.includes(e.id))
        lift(e.id, e.hand, {
          position: vec().copy(positionOf(g, e.id, 'home')),
          quaternion: new T.Quaternion(),
        })
    }
    if (e.type === 'scoop' && !e.physical && !renderer.xr.isPresenting && g.motion) {
      // Assisted scoops start at the same depth and bank as a swipe.
      const from = {
        position: vec(),
        quaternion: new T.Quaternion(),
        tool: e.id,
        target: e.target,
        kind: 'dip',
        depth: 1,
      }
      liftPose(from, g, vec(), view.pose.yaw, 0)
      from.position.add(positionOf(g, e.target))
      lift(e.id, e.hand, from)
    }
    if (e.type === 'spill') spill.splash(e.point, e.velocity)
    if (
      e.type === 'place' &&
      g.motion &&
      ['loose', 'board', 'prepMat', 'rear', 'pass', 'home'].includes(e.place)
    ) {
      const obj = items[e.id]
      if (obj)
        settling.set(e.id, {
          t: 0,
          from: obj.position.clone(),
          orientation: obj.quaternion.clone(),
          place: e.place,
        })
    }
    if (e.type === 'serve') {
      chef.approve()
      actions.fill(null)
    }
    if (e.type === 'door' || e.type === 'start') last.door = 0.46
    if (e.type === 'switch' || e.type === 'start') renderer.shadowMap.needsUpdate = true
    if (!duration[e.type] || e.hand === undefined) return
    const id = e.type === 'cut' ? 'knife' : e.id || g.hands[e.hand]
    const target = e.target || actionsWithoutTarget[e.type] || g.guide().target
    let pos = volumes.get(target)?.center || items[target]?.position
    if (e.type === 'cut' && e.id) pos = vec().copy(e.cutPoint ?? cutPoint(g, e.id, g.items[e.id].cuts - 1))
    if (!pos) return
    actions[e.hand] = {
      id,
      physical: e.physical,
      crackPoint: e.crackPoint,
      hand: e.hand,
      type: e.type,
      target,
      to: pos.clone(),
      progress: 0,
    }
  }
  function defaultHeld(id, hand, p) {
    const pivot = pointers[hand]
    const heavy = id === 'plate' || id === 'mix' || id === 'sheet' || id === 'pot' || id === 'pan'
    const mixing = id === 'mix' && hand === 1
    const cut = id === 'knife'
    const tool = tools.includes(id)
    const thick = seasonings.includes(id) || id === 'towel'
    // A phone stacks the held-item button above the action button.
    // Keep small food visible and grabbable above both of them.
    const portraitFood = camera.aspect < 1 && !heavy && !tool && !thick
    const k = mixing ? 0.76 : heavy ? 0.675 : tool ? 0.5 : thick ? 0.517 : 0.459
    const vf = k * Math.tan((camera.fov * PI) / 360)
    if (pivot.drag) temp.set(vf * camera.aspect * pivot.drag.x, vf * pivot.drag.y, -k)
    else if (mixing) {
      // The whole rim is a working surface, including the edge nearest
      // the thumb. Keep it inside the view and above the controls.
      const portrait = camera.aspect < 1
      temp.set(
        -Math.min(0.21, camera.aspect * vf * (portrait ? 0.24 : 0.18)),
        -vf * (portrait ? 0.235 : 0.49),
        -k,
      )
    } else
      temp.set(
        (hand === 0 ? 1 : -1) *
          Math.min(heavy ? 0.239 : 0.276, camera.aspect * vf * (portraitFood ? 0.63 : 0.71)) +
          pivot.x * (portraitFood ? 0.02 : 0.035),
        -vf * (heavy ? 0.52 : thick ? 0.81 : tool ? 0.61 : portraitFood ? 0.42 : 0.63),
        -k,
      )
    temp.applyQuaternion(camera.quaternion).add(camera.position)
    // Draw the elbows back as the cook looks down. Preserve the point
    // under the finger along the camera ray and keep a supported vessel
    // clear of the board, including when walking up to the island.
    if (heavy && temp.y < BOARD + 0.028) {
      const ratio = (camera.position.y - BOARD - 0.028) / (camera.position.y - temp.y)
      temp.lerp(camera.position, 1 - ratio)
    }
    p.position.copy(temp)
    p.rotation.set(0, view.pose.yaw + g.items[id].yaw, 0, 'YXZ')
    if (cut) p.rotateY(0.41).rotateX(0.13)
    else if (tool && !['mitt', 'towel'].includes(id)) {
      p.rotateY(0.26).rotateX(g.load[id] ? -1.34 : -0.94)
      if (id === 'tongs' && g.load.tongs) p.rotateY(half)
    }
  }
  function perform(obj, id, to, kind, k, target) {
    const use = k === null ? 1 : clamp01(Math.min(k * 6, (1 - k) * 5))
    const f = k ?? 0.5
    const theta = f * 2 * PI
    const pt = temp.copy(to)
    let yaw = view.pose.yaw
    let a = 0,
      b = 0
    if (kind === 'cut') {
      pt.y = BOARD + 0.036 + Math.abs(Math.cos(PI * f)) * 0.117
      pt.z += 0.085
      yaw = 0
      a = -0.023
    } else if (kind === 'stir' || kind === 'baste') {
      pt.y += target === 'pot' ? 0.132 : 0.161
      pt.x += 0.067 * Math.cos(theta)
      pt.z += 0.06 + 0.052 * Math.sin(theta)
      a = -2.74
      if (kind === 'baste') pt.y += 0.072 * Math.sin(f * PI)
    } else if (kind === 'pour') {
      if (id === 'mix') {
        pt.y += 0.18
        pt.x += 0.119
        a = -0.12
        b = 1.32
      } else if (id === 'ladle') {
        pt.y += 0.261
        pt.z += 0.119
        a = -2.521
        b = -1.226
      } else {
        pt.y += 0.215 + 0.012 * Math.sin(theta * 3)
        pt.x += 0.16
        b = id.toLowerCase().includes('salt') ? 2.87 : 2.04
      }
    } else if (kind === 'flip') {
      pt.y += 0.045 + 0.134 * Math.sin(f * PI)
      pt.x += 0.085 * Math.cos(f * PI)
      pt.z += 0.132
      a = -2.1
      b = 0.92 * Math.cos(f * PI)
    } else if (kind === 'crack' || kind === 'wipe') {
      pt.y += 0.097 + 0.045 * Math.cos(theta)
      pt.x += 0.087 * Math.sin(theta)
    } else if (kind === 'water') {
      pt.y += 0.091
    } else {
      pt.y += 0.175
      pt.z += 0.103
      a = -2.42
      b = 0.13
    }
    obj.position.lerp(pt, use)
    q.setFromEuler(new T.Euler(a, yaw, b, 'YXZ'))
    obj.quaternion.slerp(q, use)
  }
  let grippedSteak = null
  function render(t, dt, hover) {
    if (!g.load.tongs) grippedSteak = null
    const c = g.cook
    const cracked = c.cracked - (actions.some((a) => a?.type === 'crack' && a.progress < 0.69) ? 1 : 0)
    const stage = [
      g.revision,
      cracked,
      Math.ceil(c.foam * 6),
      c.foam === 1,
      eggStage(c),
      ...steakFaces(c),
      c.onion > 210,
      fishStage(c),
      brothLevel(c),
      browning(c),
      dishStage(g),
    ].join('/')
    if (stage !== last.stage) {
      volumes.refresh()
      poseItems()
      updateItems(cracked)
      for (const id of movable) {
        const held = g.held(id)
        items[id].traverse((o) => {
          if (!o.isMesh) return
          o.userData.normalShadow ??= o.castShadow
          o.castShadow = !held && o.userData.normalShadow
        })
      }
      last.stage = stage
      renderer.shadowMap.needsUpdate = true
    }
    if (rounds.update(dt)) renderer.shadowMap.needsUpdate = true
    // Reset the transient poses even when another action interrupts a stroke.
    steakPivot.position.y = 0.038
    steakPivot.rotation.x = c.face * PI
    for (const id of movable) {
      const loc = g.loc(id)
      if (g.held(id) || !items[id].visible) continue
      if (['mix', 'plate', 'sheet'].includes(id) || loc === 'prepMat' || loc === 'board' || loc === 'loose') {
        const yaw = g.items[id].yaw
        if (items[id].rotation.y !== yaw) {
          items[id].rotation.y = yaw
          if (id === 'knife') shadow[id].rotation.z = -yaw
          renderer.shadowMap.needsUpdate = true
        }
      }
    }
    base.eggs.visible = !(g.held('eggs') && actions.some((a) => a?.type === 'crack'))
    wrapped.visible = false
    for (let hand = 0; hand < 2; hand++) {
      const id = g.hands[hand],
        hold = grip[hand],
        active = gestures[hand]
      const motion = actions[hand]
      if (motion) {
        motion.progress += dt / duration[motion.type]
        if (motion.progress >= 1) actions[hand] = null
      }
      if (id) {
        const obj = items[id]
        // Never attach an untracked VR tool to the desktop camera.
        obj.visible = !!hold || !renderer.xr.isPresenting
        if (!obj.visible) continue
        if (hold) {
          obj.position.copy(hold.position)
          obj.quaternion.copy(hold.orientation)
        } else {
          defaultHeld(id, hand, obj)
          if (active && active.tool === id) {
            obj.position.copy(active.position)
            obj.quaternion.copy(active.quaternion)
          } else if (
            motion &&
            !motion.physical &&
            motion.id === id &&
            motion.progress < 1 &&
            motion.type !== 'scoop'
          )
            perform(obj, id, motion.to, motion.type, motion.progress, motion.target)
        }
        carry(obj, hand, dt)
        if (id === 'tongs' && g.load.tongs) {
          // The steak is pinched between the jaws. Capture the bank on
          // pickup so a later wrist turn also turns the food. Pointer
          // scoops begin with the jaws vertical, exactly as on a flip.
          if (!hold) content.tongs.rotation.y = -half
          else if (grippedSteak !== g.items.steak) {
            const side = temp.set(1, 0, 0).applyQuaternion(hold.orientation).y
            const face = temp.set(0, 0, 1).applyQuaternion(hold.orientation).y
            content.tongs.rotation.y = Math.atan2(side, face)
          }
          grippedSteak = g.items.steak
        }
        if (g.items[id].withMitt) {
          wrapped.visible = true
          wrapped.position
            .set(
              id === 'sheet' ? 0.195 : id === 'pan' ? -0.272 : 0.188,
              id === 'sheet' ? 0.012 : id === 'pan' ? 0.081 : 0.137,
              id === 'pan' ? 0.158 : 0,
            )
            .applyQuaternion(obj.quaternion)
            .add(obj.position)
          wrapped.quaternion.copy(obj.quaternion)
          wrapped.rotateX(-half)
        }
      }
      if (motion?.type === 'flip') {
        const k = clamp01(motion.progress)
        steakPivot.position.y += Math.sin(k * PI) * 0.134
        steakPivot.rotation.x = (c.face ? k : 1 - k) * PI
      }
      const stirring = hold || active
      if (!g.paused && id && stirring?.stir) {
        flow[stirring.stir].touch(stirring.stirX, stirring.stirZ, stirring.immersion)
      } else if (!g.paused && !motion?.physical && motion?.type === 'stir') {
        const phase = motion.progress * PI * 2
        flow[motion.target]?.touch(0.63 * Math.cos(phase), 0.63 * Math.sin(phase))
      }
    }
    const fluidDt = g.paused ? 0 : dt
    flow.pan.step(fluidDt)
    flow.pot.step(fluidDt)
    flow.mix.step(fluidDt)
    for (const name of ['fridge', 'oven']) {
      const axis = name === 'fridge' ? 'y' : 'x',
        door = controls.doors[name]
      const target =
        (name === 'fridge' ? -1.78 : 1.54) *
        (manual.pull?.id === name ? manual.pull.value : Number(g.open[name]))
      door.rotation[axis] = T.MathUtils.damp(door.rotation[axis], target, 11, dt)
    }
    const showShelves = g.open.fridge || Math.abs(controls.doors.fridge.rotation.y) > 0.009
    for (const id of fridgeItems) {
      if (g.loc(id) === 'home') items[id].visible = shadow[id].visible = showShelves
    }
    const drawer = controls.doors.drawer
    drawer.position.z = T.MathUtils.damp(
      drawer.position.z,
      0.513 + 0.349 * (manual.pull?.id === 'drawer' ? manual.pull.value : Number(g.open.drawer)),
      14,
      dt,
    )
    if (g.loc('probe') === 'home') items.probe.position.z = drawer.position.z - 0.147
    if (manual.pull) last.door = 0.38
    if (last.door > 0) {
      last.door -= dt
      renderer.shadowMap.needsUpdate = true
    }
    controls.water.visible = g.water > 0
    const reading =
      c.lastReading === null || !g.probeDirty
        ? '--°C'
        : (Math.floor(c.lastReading * 10) / 10).toFixed(1) + '°C'
    probeScreen(reading, c.lastReading !== null && c.lastReading < 63 ? '#ff9742' : '#ccffbf')
    controls.water.rotation.y = t * 6
    controls.display(clockText(g.timer.remaining), g.timer.done ? '#ff8734' : '#dcffb5')
    controls.stove.countdown(clockText(g.timer.remaining))
    controls.stove.temperature(c.dial ? Math.round(c.degrees.oven) + '°C' : 'OFF')
    controls.stove.warmth.intensity = c.dial ? 2.76 : 0
    controls.stove.glow.emissiveIntensity = c.dial ? 5.5 : 0
    controls.stove.knob.rotation.z = T.MathUtils.damp(
      controls.stove.knob.rotation.z,
      (-c.dial * PI * 2) / 5,
      14,
      dt,
    )
    for (const key of ['left', 'right'])
      controls.knobs[key].rotation.z = T.MathUtils.damp(
        controls.knobs[key].rotation.z,
        -c.heat[key] * half,
        16,
        dt,
      )
    controls.bell.scale.y = g.completed ? 1 - 0.19 * Math.sin(t * 15) ** 2 : 1
    turn.visible = false
    const m = volumes.get(hover)
    const marked = (hover === 'mix' && g.held('eggs')) || placements.some((p) => p?.target === hover)
    if (m && !marked && m.id !== 'surface' && !noHold.includes(m.id) && m.w < 0.55 && m.id !== 'chef') {
      turn.visible = true
      turn.position.set(m.x, m.y - m.h * 0.45 + 0.006, m.z)
      if (wells.includes(m.id) && g.loc(m.id) === 'home') turn.position.y = COUNTER + 0.02
      turn.scale.set(m.w * 7, 1, m.d * 7)
      strobe.opacity = 0.65 + 0.24 * Math.sin(t * 4)
    }
    for (const [id, drop] of settling) {
      if (g.loc(id) !== drop.place) {
        settling.delete(id)
        continue
      }
      const obj = items[id],
        end = positionOf(g, id)
      // Ease the last few centimetres to rest. A distant pointer drop
      // should never sweep a knife through the rest of the kitchen.
      if (!g.paused) drop.t = g.motion ? Math.min(drop.t + dt / 0.16, 1) : 1
      const offset = temp.copy(drop.from).sub(end)
      offset.y = clamp(offset.y, 0.028, 0.145)
      offset.clampLength(0, 0.16)
      obj.position.copy(end).addScaledVector(offset, (1 - drop.t) ** 2)
      if (end.flat) {
        // Roll the utensil flat before its handle meets the counter. Keep
        // the fitted angle, even when it turned to fit a narrow ledge.
        drop.rest ??= obj.quaternion.clone()
        const k = Math.min(1, drop.t * 1.6)
        obj.quaternion.slerpQuaternions(drop.orientation, drop.rest, 1 - (1 - k) ** 2)
        obj.position.y += 0.045 * Math.sin(Math.PI * k)
      }
      if (drop.t >= 1) settling.delete(id)
      renderer.shadowMap.needsUpdate = true
    }
    for (let h = 0; h < 2; h++) guides[h](g.paused ? null : placements[h], items)
    chef.update(t, dt, renderer.xr.isPresenting ? view.player.position : camera.position, g)
    settleBowl(items.plate, content.plate, c.plate.soup, g.held('plate'), fluidDt)
    spill.update(fluidDt)
    updateTraces(fluidDt)
    return fx.update(
      t,
      actions,
      volumes,
      items,
      gestures,
      grip,
      renderer.xr.isPresenting ? renderer.xr.getCamera() : camera,
    )
  }
  return {
    set pull(v) {
      manual.pull = v
    },
    render,
    action,
    lift,
    pointers,
    grip,
    gestures,
    placements,
    chef,
  }
}
