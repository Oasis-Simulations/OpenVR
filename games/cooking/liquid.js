import {
  Vector3,
  Quaternion,
  Object3D,
  InstancedMesh,
  SphereGeometry,
  MeshStandardMaterial,
  DynamicDrawUsage,
} from 'three'
import { clamp, COUNTER } from './layout.js'
import { surfacePoint } from './worktop.js'
import { liquidSurface } from './liquid-surface.js'

const up = new Vector3(0, 1, 0)
const gravity = 9.81
const maxStep = 0.12
const finite = (p) => p && Number.isFinite(p.x + p.y + p.z)

// Keep the travelling wave in world coordinates. Turning the wrist about
// vertical must neither create a wave nor turn an existing one with the bowl.
function slosh() {
  const center = new Vector3(),
    previous = new Vector3(),
    velocity = new Vector3(),
    force = new Vector3(),
    slope = new Vector3(),
    rate = new Vector3(),
    normal = new Vector3(),
    inverse = new Quaternion()
  let tracking = false
  function pause() {
    tracking = false
    velocity.setScalar(0)
  }
  function reset() {
    pause()
    slope.setScalar(0)
    rate.setScalar(0)
  }
  function moving() {
    return velocity.lengthSq() + slope.lengthSq() + rate.lengthSq() > 1e-10
  }
  function step(vessel, dt, level, radius, depth, limit, push) {
    const q = vessel.quaternion
    if (!finite(vessel.position) || !finite(q) || !Number.isFinite(q.w)) {
      reset()
      return normal.copy(up)
    }
    // Track the liquid's centre of mass, including its arc about the grip.
    center
      .set(0, level - depth / 2, 0)
      .applyQuaternion(q)
      .add(vessel.position)
    if (tracking) force.subVectors(center, previous)
    else force.setScalar(0)
    previous.copy(center)
    if (dt > maxStep || force.lengthSq() > Math.min(0.18, dt * 4) ** 2) {
      reset()
    } else {
      // Low-pass tracked velocity before differentiating. A motion at a
      // constant speed has zero forcing. Starting and braking have opposite signs.
      force
        .divideScalar(dt)
        .sub(velocity)
        .multiplyScalar(1 - Math.exp(-20 * dt))
      velocity.add(force)
      force.divideScalar(gravity * dt)
      // A sweep heaps liquid ahead of the tool. The same wave can then
      // return from the wall after the tool leaves the vessel.
      if (push) {
        normal.set(push.x, 0, push.z).applyQuaternion(q)
        force.addScaledVector(normal, -6)
      }
      force.y = 0
      force.clampLength(0, 0.8)
      if (force.lengthSq() + slope.lengthSq() + rate.lengthSq() > 1e-10) {
        // First antisymmetric gravity wave of a round vessel. The exact
        // damped oscillator step is stable across headset and phone rates.
        const k = 1.841 / radius
        const w2 = gravity * k * Math.tanh(k * depth)
        const damping = 0.38 * Math.sqrt(w2)
        const w = Math.sqrt(w2 - damping * damping)
        const decay = Math.exp(-damping * dt)
        const c = decay * Math.cos(w * dt),
          s = (decay * Math.sin(w * dt)) / w
        normal.subVectors(slope, force)
        slope
          .copy(force)
          .addScaledVector(normal, c + s * damping)
          .addScaledVector(rate, s)
        rate.multiplyScalar(c - damping * s).addScaledVector(normal, -w2 * s)
      } else {
        slope.setScalar(0)
        rate.setScalar(0)
      }
    }
    tracking = true
    // Static liquid stays horizontal up to the available rim clearance.
    // Project gravity and inertia into the vessel only at the end.
    inverse.copy(q).invert()
    normal.copy(slope)
    normal.y = 1
    normal.applyQuaternion(inverse)
    normal.divideScalar(Math.max(normal.y, 0.01))
    normal.y = 0
    normal.clampLength(0, limit)
    normal.y = 1
    return normal.normalize()
  }
  return { step, moving, pause, reset }
}

// Inputs are in vessel radii. The optional immersion fraction lets a
// glancing tool displace less than a fully submerged one.
export function stirredContents(contents, drag) {
  const motion = slosh(),
    local = new Vector3()
  let stage, source, surface
  let x = 0,
    z = 0,
    lastX,
    lastZ,
    contact = 0,
    dimple = 0,
    omega = 0
  function touch(px, pz, immersion = 1) {
    contact = 0
    if (!Number.isFinite(px + pz + immersion)) return
    const wet = clamp((1.2 - Math.hypot(px, pz)) * 5, 0, 1)
    contact = wet * clamp(immersion, 0, 1)
    if (!contact) return
    x = px
    z = pz
  }
  function bind() {
    const next = contents.children?.[0]
    if (stage === next) return
    stage = next
    // Soup can also carry small oil droplets with the liquid finish.
    const mesh =
      stage?.children.find((o) => o.material?.userData?.finish === 'broth') ??
      stage?.children.find((o) => o.material?.userData?.finish === 'liquid')
    if (source !== mesh?.geometry) {
      const oldLevel = surface?.level
      surface?.geometry.dispose()
      source = mesh?.geometry
      surface = source && liquidSurface(source)
      if (!surface || oldLevel === undefined) motion.reset()
      else if (oldLevel !== surface.level) motion.pause()
    }
    if (surface) mesh.geometry = surface.geometry
  }
  function renderSurface(dt) {
    const { radius, level } = surface
    const vessel = contents.parent
    const p = contents.position
    const c = Math.cos(contents.rotation.y),
      s = Math.sin(contents.rotation.y)
    const width = vessel?.name === 'mix' ? 0.1 : vessel?.name === 'pan' ? 0.14 : 0.136
    // The wake is centred on the actual utensil, even as food rotates
    // underneath it. Thinner layers have less room to form a vortex.
    const tx = (x * width - p.x) / radius,
      tz = (z * width - p.z) / radius
    const depth = Math.max(0.003, level - (vessel?.name === 'mix' ? 0.011 : 0.016))
    const strength = Math.min(1, depth / 0.02)
    surface.deform(
      Math.min(0.009, (omega * omega * radius * radius) / (2 * gravity)) * strength,
      c * tx - s * tz,
      c * tz + s * tx,
      (c * p.x - s * p.z) * 5 * strength,
      (c * p.z + s * p.x) * 5 * strength,
      dimple * strength,
    )
    if (!vessel) return
    const lip = vessel.name === 'mix' ? 0.123 : vessel.name === 'pan' ? 0.057 : 0.168
    const limit = clamp((Math.min(depth, lip - level) - 0.002) / width, 0, 0.43)
    const n = motion.step(vessel, dt, level, width, depth, limit, p)
    local.set(c * n.x - s * n.z, n.y, c * n.z + s * n.x)
    stage.quaternion.setFromUnitVectors(up, local)
    // Rotate around the free surface, not around the base of the pot.
    stage.position.set(0, -level, 0).applyQuaternion(stage.quaternion)
    stage.position.y += level
  }
  function stop() {
    contact = dimple = omega = contents.position.x = contents.position.z = 0
    lastX = undefined
    motion.reset()
  }
  function step(dt) {
    if (!(dt > 0) || !Number.isFinite(dt)) {
      contact = 0
      lastX = undefined
      motion.pause()
      return
    }
    bind()
    if (dt > maxStep) stop()
    let vx = 0,
      vz = 0,
      grip = 0
    if (contact && lastX !== undefined) {
      const dx = x - lastX,
        dz = z - lastZ
      if (Math.hypot(dx, dz) < Math.min(0.97, 30 * dt)) {
        vx = dx / dt
        vz = dz / dt
        grip = 16 * contact
      }
    }
    // Torque is the signed area swept per second. A fold through the
    // centre pushes the food across the bottom without spinning it.
    const friction = drag + grip
    const target = grip ? (grip * clamp(vx * lastZ - vz * lastX, -7, 7)) / friction : 0
    const integral = friction ? -Math.expm1(-friction * dt) / friction : dt
    contents.rotation.y += target * dt + (omega - target) * integral
    omega += (target - omega) * friction * integral
    if (Math.abs(omega) < 0.0001) omega = 0
    const p = contents.position,
      follow = -Math.expm1(-dt * (10 + drag * 0.5))
    p.x += (0.0012 * vx * contact - p.x) * follow
    p.z += (0.0012 * vz * contact - p.z) * follow
    const distance = Math.sqrt(p.x * p.x + p.z * p.z)
    const max = surface ? 0.004 : 0.007
    if (distance > max) {
      p.x *= max / distance
      p.z *= max / distance
    } else if (distance < 0.000001) p.x = p.z = 0
    // The depression closes behind a lifted tool without reconnecting
    // its next stroke to the previous contact.
    dimple = contact || dimple * Math.exp(-dt * 24)
    if (dimple < 0.001) dimple = 0
    if (surface) renderSurface(dt)
    lastX = contact ? x : undefined
    lastZ = z
    contact = 0
  }
  function reset() {
    stop()
    contents.rotation.y = 0
    if (surface) {
      surface.deform(0, 0, 0, 0, 0, 0)
      stage.quaternion.identity()
      stage.position.setScalar(0)
    }
  }
  return { touch, step, reset }
}

export function bowlSurface() {
  const motion = slosh()
  return (bowl, broth, portions, carried, dt) => {
    // On a gentle set-down the liquid can still be moving relative to
    // its support. A distant placement is rejected by the tracking gate.
    if (!portions || (!carried && !motion.moving())) {
      motion.reset()
      broth.quaternion.identity()
      broth.position.x = broth.position.z = 0
      return
    }
    if (!(dt > 0) || !Number.isFinite(dt)) {
      motion.pause()
      return
    }
    const level = 0.02 + portions * 0.021,
      radius = 0.116 + portions * 0.009
    const depth = level - 0.016
    const limit = (Math.min(depth, 0.086 - level) - 0.002) / radius
    const n = motion.step(bowl, dt, level, radius, depth, limit)
    broth.quaternion.setFromUnitVectors(up, n)
    // The flared inner wall is wider on the side the liquid climbs.
    broth.position.x = -0.39 * radius * n.x
    broth.position.z = -0.39 * radius * n.z
  }
}

// One instanced pool holds two overlapping spills, including the beads
// that break away from the main stream and land on the worktop.
export function drops(root) {
  const beads = 16
  const bursts = Array.from({ length: 2 }, () => ({
    age: Infinity,
    origin: new Vector3(),
    stream: Array.from({ length: beads }, (_, i) => {
      const satellite = i % 4 === 3
      const spread = satellite ? 0.17 + 0.012 * i : 0.016
      const a = i * 2.39996
      return {
        delay: i * 0.008,
        radius: (satellite ? 0.0031 : 0.0051) + 0.00043 * (i % 3),
        stretch: satellite ? 0.35 : 1.35,
        offset: new Vector3(spread * Math.cos(a), satellite ? -0.07 : -0.28, spread * Math.sin(a)),
        velocity: new Vector3(),
        hit: 0,
        floor: 0,
      }
    }),
  }))
  const mesh = new InstancedMesh(
    new SphereGeometry(1, 7, 5),
    new MeshStandardMaterial({ color: 0xc53a0e, roughness: 0.19 }),
    beads * bursts.length,
  )
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  mesh.frustumCulled = false
  mesh.visible = false
  mesh.count = 0
  root.add(mesh)
  const dummy = new Object3D(),
    direction = new Vector3()
  let next = 0
  const flightTime = (vy, height) => (vy + Math.sqrt(vy * vy + 2 * gravity * height)) / gravity
  function splash(point, velocity) {
    if (!finite(point) || point.y < 0) return
    const burst = bursts[next]
    next = (next + 1) % bursts.length
    burst.origin.copy(point)
    if (finite(velocity)) direction.copy(velocity).clampLength(0, 1.4)
    else direction.setScalar(0)
    // Resolve the ballistic crossing once. A bead carried over the edge
    // of the worktop (or the sink) must keep falling past counter height.
    for (const bead of burst.stream) {
      const v = bead.velocity.addVectors(direction, bead.offset)
      bead.floor = 0
      if (point.y > COUNTER) {
        const t = flightTime(v.y, point.y - COUNTER)
        if (surfacePoint(dummy.position.copy(point).addScaledVector(v, t))) bead.floor = COUNTER
      }
      bead.hit = flightTime(v.y, point.y - bead.floor)
    }
    burst.age = 0
  }
  function reset() {
    for (const burst of bursts) burst.age = Infinity
    mesh.count = next = 0
    mesh.visible = false
  }
  function update(dt) {
    if (!(dt > 0) || !Number.isFinite(dt)) return
    let count = 0
    for (const burst of bursts) {
      if (burst.age === Infinity) continue
      burst.age += dt
      const { age, origin, stream } = burst
      let alive = false
      for (const bead of stream) {
        const t = age - bead.delay
        if (t < 0) break
        const { velocity, hit, floor, radius: r } = bead
        const landed = (t - hit) / 0.105
        if (landed >= 1) continue
        alive = true
        const flight = Math.min(t, hit)
        dummy.position.copy(origin).addScaledVector(velocity, flight)
        if (landed >= 0) {
          const width = r * (1.2 + 2.8 * Math.sqrt(landed)) * (1 - landed * landed)
          dummy.position.y = floor + 0.0003
          dummy.scale.set(width, r * 0.25 * (1 - landed), width)
          dummy.quaternion.identity()
        } else {
          dummy.position.y -= 0.5 * gravity * flight * flight
          direction.copy(velocity).y -= gravity * flight
          dummy.quaternion.setFromUnitVectors(up, direction.normalize())
          // The strand stretches along its trajectory, then surface
          // tension rounds each detached bead without changing its volume.
          const stretch = 1 + bead.stretch * clamp(1 - t * 3.5, 0, 1)
          const width = r / Math.sqrt(stretch)
          dummy.scale.set(width, r * stretch, width)
        }
        dummy.updateMatrix()
        mesh.setMatrixAt(count++, dummy.matrix)
      }
      if (!alive) burst.age = Infinity
    }
    mesh.count = count
    mesh.visible = count > 0
    if (count) mesh.instanceMatrix.needsUpdate = true
  }
  return { splash, update, reset }
}
