import * as THREE from 'three'
import { v } from './props.js'
import { player } from './players.js'
import { makeLauncher, restGrip } from './rip-model.js'
import { floorHeight, STRIKE_WARNING } from './battle.js'
import { clamp } from './parts.js'
import { fallDistance } from './launcher.js'
import { COUNTDOWN } from './game.js'

const PI = Math.PI
const ease = THREE.MathUtils.damp
const ramp = (n) => THREE.MathUtils.smoothstep(n, 0, 1)

export function duel(root, faces, crests, lowMotion) {
  const launchers = [0, 1].map(makeLauncher)
  const people = [player(faces, crests, true), player(faces, crests, false)]
  const undo = new THREE.Quaternion()
  const cursor = new THREE.Vector2(),
    offset = new THREE.Vector2(),
    inverse = new THREE.Matrix4()
  let dragging = false,
    lastCamera
  function drag(dx, dy) {
    if (!dragging || (dx === 0 && dy === 0)) cursor.set(handle.x, handle.y)
    offset.set(dx, dy)
    dragging = true
  }
  function screenTarget(camera, model, length) {
    // Intersect the view ray at the depth of the hand, bringing it
    // towards the player on a downstroke. The last constraint keeps the
    // handle from going back through the mouth of the launcher.
    point.copy(restGrip).applyMatrix4(model.matrix).applyMatrix4(camera.matrixWorldInverse)
    const depth = -point.z - length * clamp((offset.y / innerHeight) * 4.9, 0.02, 1.64)
    const scale = depth * Math.tan((camera.fov * PI) / 360)
    target.set(
      ((2 * (cursor.x + offset.x)) / innerWidth - 1) * scale * camera.aspect,
      (1 - (2 * (cursor.y + offset.y)) / innerHeight) * scale,
      -depth,
    )
    target.applyMatrix4(camera.matrixWorld).applyMatrix4(inverse.copy(model.matrix).invert())
    target.sub(restGrip)
    if (target.x < -0.086) {
      target.z += (-0.086 - target.x) * 0.92
      target.x = -0.086
    }
    target.clampLength(0, 3.1)
    extension.copy(target)
    target.add(restGrip)
  }
  const point = v(),
    target = v(),
    left = v(),
    right = v()
  const lastGrip = restGrip.clone()
  const focus = { x: 0, y: 0 }
  const handle = { x: 0, y: 0 }
  const home = [v(-1.5, 3.1, 3), v(1.5, 3.1, -3)]
  const mounts = [v(), v()]
  // XR poses are relative to a comfortable rest position, in decimeters.
  const anchor = v(),
    extension = v()
  const current = [v(), v()]
  let shot = null,
    distance = 0,
    take = 0,
    handedness = 1
  for (const { root: model } of launchers) root.add(model)
  for (const { mesh } of people) root.add(mesh)

  function hide() {
    launchers.forEach((l) => (l.root.visible = false))
    people.forEach((p) => (p.mesh.visible = false))
    distance = take = 0
    shot = null
    dragging = false
    lastGrip.copy(restGrip)
  }

  function release(g) {
    const sign = g.turn ? -1 : 1
    // A fast flick can start and end between animation frames.
    if (dragging && lastCamera)
      screenTarget(lastCamera, launchers[g.turn].root, clamp(g.pull.distance, 0, 1.19))
    for (let i = 0; i < 2; i++) {
      const p = current[i]
      const { x, y, z } = p
      mounts[i].set(sign * x, y, sign * z)
    }
    // Copy by value: the recoil animation must never move the release.
    shot = { distance: g.pull.distance, anchor: anchor.clone(), extension: extension.clone(), dragging }
    dragging = false
    g.release(mounts.map((p) => p.clone()))
    if (!g.battle) shot = null
  }

  function update(g, tops, camera, time, dt, xr) {
    lastCamera = camera
    const near = g.turn,
      sign = near ? -1 : 1
    if (!g.pull) dragging = false
    const fight = g.battle
    const only = g.mode === 'solo'
    const after = g.phase === 'settle' ? g.age : 0
    const progress = fight ? (g.phase === 'drop' ? g.age : fight.dropTime + fight.time + after) : 0
    const recoil = ramp(progress * 3.85)
    const retreat = ramp((progress - 0.095) / 0.53)
    const rise = g.phase === 'countdown' && g.turn === 0 && !lowMotion ? 1 - ramp(g.age / 0.44) : 0
    const enter = xr ? 0 : rise
    const rivalPull =
      g.phase === 'armed' ? 1 : g.phase === 'countdown' ? ramp((g.age - COUNTDOWN + 0.22) / 0.22) : 0
    const rival = 1 - near
    const follow = fight ? fight.tops[near].x * sign * 0.064 : 0
    focus.x = ease(focus.x, follow, 5, dt)
    focus.y = ease(focus.y, fight ? 0.46 : 0.14, 6, dt)
    distance = g.pull?.distance ?? (fight ? (shot?.distance ?? 1) * (1 - recoil) : ease(distance, 0, 24, dt))
    take = g.pull ? 1 : ease(take, 0, 14, dt)
    const breath = lowMotion || xr ? 0 : 0.032 * Math.sin(time * 2.7)
    for (let j = 0; j < 2; j++) {
      const local = j === 0
      const id = local ? near : rival
      const { root: model, grip, set } = launchers[id]
      const person = people[j]
      const top = tops[id]
      const p = fight?.tops[id]
      const present = local || !only
      model.visible = present
      top.pivot.visible = present
      person.mesh.visible = present
      if (!present) continue
      person.mesh.position.y = -10.07 - (local ? 0 : 7 * enter)
      const side = local ? 1 : -1
      const mirror = local && xr ? handedness : 1
      model.scale.x = mirror
      const base = current[id].copy(home[j])
      if (local && xr) {
        base.x *= mirror
        base.add(shot?.anchor ?? anchor)
      }
      base.y += breath * (local ? 1 : -1)
      const extensionLength = local ? distance : fight ? 1 - recoil : 0.15 * rivalPull
      const length = clamp(extensionLength, 0, 1.19)
      model.position.copy(base)
      model.position.x -= side * (retreat * (local ? 1.47 : 1.2) + 0.06 * length)
      model.position.y +=
        0.2 * recoil -
        0.12 * length +
        Math.sin(PI * recoil) * 0.29 -
        4.37 * retreat -
        (local ? 1.5 : 1.22) * rise
      if (!local) model.position.y -= 7 * enter
      model.position.z += side * ((local ? 3.92 : 3.33) * retreat + 0.48 * rise)
      // Turn the first player's recorded mount around with the table.
      // Replaying their shot must retain the height and angle they chose.
      const locked = !local && near === 1 && g.launches[0]?.origin
      if (locked) {
        model.position.x += sign * locked.x - home[j].x + side * 0.06 * length
        model.position.y += locked.y - home[j].y + breath + 0.12 * length
        model.position.z += sign * locked.z - home[j].z
      }
      model.rotation.set(
        0.03 + 0.28 * recoil,
        (j ? PI : 0) + (-0.25 + 0.24 * retreat) * mirror,
        (0.071 + length * 0.069 + 0.14 * recoil) * mirror,
        'YXZ',
      )
      model.updateMatrix()
      if (local && xr && (g.pull || shot)) {
        target.copy(shot?.extension ?? extension).multiplyScalar(1 - recoil)
        target.applyQuaternion(undo.copy(model.quaternion).invert())
        target.x *= mirror
        target.add(restGrip)
      } else if (local && dragging && g.pull) screenTarget(camera, model, length)
      else if (local && shot?.dragging)
        target
          .copy(shot.extension)
          .multiplyScalar(1 - recoil)
          .add(restGrip)
      else if (local && !fight && !g.pull) target.copy(lastGrip).lerp(restGrip, 1 - Math.exp(-32 * dt))
      else {
        const aim = local ? (g.pull?.aim ?? (fight ? g.launches[near].aim : 0)) : 0
        target.set((1.39 + aim * 1.07) * length, -0.52 * length, (1.61 - aim * 0.66) * length).add(restGrip)
      }
      if (local) lastGrip.copy(target)
      set(target, length, ramp(progress * 16))
      left.set(-1.09, 0.791, 0.19).applyMatrix4(model.matrix)
      right
        .copy(grip.position)
        .add(point.set(0, -0.01, 0.18))
        .applyMatrix4(model.matrix)
      if (local) {
        handlePoint(grip, model, camera)
        if (fight) right.lerp(point.set(3.57, 0.44, 6.49), recoil)
        else right.lerp(point.set(2.63 * mirror, 2.43 + breath - 1.7 * rise, 5.35), 1 - take)
      } else if (fight) {
        right.x -= 2.77 * recoil
        right.z -= retreat * 0.94
        right.y += Math.sin(recoil * PI) * 0.65 - 1.6 * retreat
      }
      if (retreat > 0.37) {
        const rest = ramp((retreat - 0.37) / 0.63)
        right.lerp(
          point.set(side * (local ? 3.9 : 3.29), local ? -0.94 : 0.24, side * (local ? 7.3 : 5.6)),
          rest,
        )
      }
      const cheer = after > 0 && fight.result.winner === id ? ramp(after / 0.62) : 0
      if (local && cheer && !xr) {
        const pump = ramp(after / 0.45) * (1 - ramp((after - 0.88) / 0.45))
        right.lerp(point.set(2.06, 3.66 + 0.28 * Math.sin(after * 12), 5.18), pump)
      } else if (!local && cheer) {
        right.lerp(point.set(-3.52, 6.91, -6.1), cheer)
        right.y += 0.28 * Math.sin(after * 12)
      }
      if (!local && g.warning) {
        const wind = ramp((g.battle.time - g.battle.attackAt + STRIKE_WARNING) * 3.7)
        right.lerp(point.set(-2.15, 4.66, -5.24), wind)
      } else if (!local && fight && fight.time - fight.counterAt < 0.52) {
        const recoil = 1 - ramp((fight.time - fight.counterAt) / 0.52)
        right.lerp(point.set(-2.99, 4.81, -6.4), recoil)
      } else if (!local && p?.strike) {
        const drive = p.strike / 0.48
        right.lerp(point.set(-1.86, 2.76 + 1.64 * drive, -3.52 - drive * 1.32), ramp(drive * 1.8))
      }
      person.update(
        time,
        mirror === 1 ? left : right,
        mirror === 1 ? right : left,
        focus,
        id,
        0.18 + 0.58 * retreat,
        cheer,
        top.build.core,
      )
      if (!p) {
        const { pivot, rotor } = top
        pivot.position.copy(model.position)
        current[id].copy(model.position)
        pivot.quaternion.copy(model.quaternion)
        pivot.scale.setScalar(top.radius)
        rotor.rotation.y = length * 26
        top.spread(0)
        top.mountedRotation ??= new THREE.Quaternion()
        top.mountedRotation.copy(pivot.quaternion)
        top.wind = rotor.rotation.y
      } else spinning(g, top, p, sign, progress, after)
    }
  }

  function handlePoint(grip, model, camera) {
    point.copy(grip.position).applyMatrix4(model.matrix).project(camera)
    handle.x = ((1 + point.x) * innerWidth) / 2
    handle.y = ((1 - point.y) * innerHeight) / 2
  }

  const neutral = new THREE.Quaternion()
  function spinning(g, top, p, sign, progress, after) {
    const { pivot, rotor } = top
    pivot.scale.setScalar(p.stats.radius)
    top.spread(0)
    const launch = g.launches[p.id]
    const { drop } = p
    const t = clamp(progress / drop.duration)
    const onFloor = drop.landed
    const height = onFloor ? 0 : Math.max(0, drop.height - fallDistance(drop.power, progress))
    const hitTime = Math.max(0, progress - drop.duration)
    const stopped = p.rpm <= 0
    const tilt = stopped ? ramp(after / 0.45) : 0
    const precession = hitTime * 11.8 + p.id * PI
    const spinAfter = stopped ? 0.22 * (1 - Math.exp(-after * 9)) : after
    const spin = 4.5 + (p.startRPM / p.stats.maxRPM) * 29
    rotor.rotation.y =
      top.wind +
      Math.min(progress, drop.duration) * spin +
      p.angle +
      spinAfter * (4.5 + (29 * p.rpm) / p.stats.maxRPM)
    const x = p.x * sign,
      z = p.z * sign
    const r = Math.hypot(x, z),
      base = floorHeight(r)
    const yaw = p.wobble + tilt * (1.17 - p.wobble)
    const slope = 0.03 + 0.00143 * r * r
    const floorOffset = p.stats.radius * Math.max(0.98 * top.center * Math.cos(yaw), 0.95 * Math.sin(yaw))
    const bounce = onFloor ? Math.sin(hitTime * 27) * 0.072 * Math.exp(-hitTime * 12) : 0
    pivot.position.set(x, base + floorOffset + height + bounce, z)
    if (!onFloor) {
      const origin = launch.origin
      if (origin) {
        pivot.position.x += (origin.x * sign - x) * (1 - t)
        pivot.position.z += (origin.z * sign - z) * (1 - t)
      }
      pivot.position.y = drop.bottom + height
      pivot.quaternion.copy(top.mountedRotation ?? neutral).slerp(neutral, t)
      return
    }
    const wobble = stopped ? Math.sin(after * 19) * Math.exp(-after * 3) * 0.39 : 0
    const theta = stopped ? g.battle.time * 11.8 + spinAfter * 7 : precession
    pivot.rotation.set(
      -z * slope + Math.cos(theta) * (yaw + wobble),
      0,
      x * slope + Math.sin(theta) * (yaw + wobble),
      'ZXY',
    )
    if (p.out) {
      pivot.position.x += p.vx * sign * after * 0.85
      pivot.position.z += p.vz * sign * after * 0.85
      pivot.position.y += 5.81 * after - 14 * after ** 2
      pivot.rotation.z += after * 8
      pivot.visible = pivot.position.y > -9
    }
  }
  return {
    anchor,
    extension,
    handle,
    hide,
    release,
    update,
    drag,
    set handedness(value) {
      handedness = value
    },
  }
}
