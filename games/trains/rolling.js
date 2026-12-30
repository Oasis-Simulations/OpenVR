import * as T from 'three'
import { buildVehicle } from './bodies.js'
import { plainAxle } from './running.js'
import { makeConsist } from './catalog.js'
import { dispose } from './mesher.js'

const A = { x: 0, y: 0, z: 0, h: 0 }, B = { ...A }, C = { ...A }
const M = new T.Matrix4(), N = new T.Matrix4(), Q = new T.Quaternion(), P = new T.Vector3(), ONE = new T.Vector3(1, 1, 1), X = new T.Vector3(1, 0, 0)
const F = new T.Vector3(), R = new T.Vector3(), U = new T.Vector3(), H = new T.Vector3(), I = new T.Matrix4()

/** Fittings too small to make out from far away. */
const FINE = new Set(['trim', 'chassis', 'steel', 'rods', 'rubber', 'gray', 'lens'])
const fittings = (v) => {
  const list = [...v.group.children, ...v.shell.children].filter((m) => m.isMesh && m.userData.own && FINE.has(m.material.name))
  return v.car.kind === 'coach' ? list : list.filter((m) => /chassis|steel|rods|rubber/.test(m.material.name))
}

/** A complete train that follows the track vehicle by vehicle. */
export class Rolling {
  constructor(train, colors, setup, only) {
    this.train = train
    this.cars = makeConsist(train, setup)
    if (only) this.cars = this.cars.slice(0, only)
    this.group = new T.Group()
    this.vehicles = this.cars.map((car) => {
      const v = buildVehicle(car, colors, train)
      v.car = car
      v.flip = !!car.tail
      v.pivots ??= v.bogies.length > 1 ? [v.bogies[0].z, v.bogies[v.bogies.length - 1].z] : [-v.length / 3, v.length / 3]
      v.seed = Math.random() * 100
      this.group.add(v.group)
      return v
    })
    const last = this.cars[this.cars.length - 1]
    this.length = last.offset + last.length / 2
    this.rock = { roll: 0, heave: 0 }
    // How far away wheels and trucks are still drawn, in meters.
    this.reach = 600
    // Half the width of the cab when its floor hides what turns beneath it.
    this.tuck = 0
  }
  get lead() {
    return this.vehicles[0]
  }
  lights(level, tail = true) {
    this.vehicles.forEach((v, i) => v.setLamps(i === 0 ? level : 0, tail && i === this.vehicles.length - 1))
  }
  /**
   * Places the train with its front at track position s.
   * `local(s, d, out)` returns a pose in render space.
   */
  place(local, s, d, dist, speed = 0, time = 0, dir = 1, near = null) {
    for (const v of this.vehicles) {
      const [a, b] = v.flip ? [-v.pivots[1], -v.pivots[0]] : v.pivots
      const c = s - dir * v.car.offset
      local(c - dir * a, d, A)
      local(c - dir * b, d, B)
      F.set(A.x - B.x, A.y - B.y, A.z - B.z)
      const span = F.length()
      F.divideScalar(span)
      const roll = -((A.roll ?? 0) + (B.roll ?? 0)) / 2 * dir
      R.set(-F.z, 0, F.x).normalize()
      U.crossVectors(R, F)
      // Suspension: small irregular sway that grows with speed.
      const q = Math.min(1, speed / 40), t = c * 0.21 + v.seed
      const sway = (Math.sin(t) * 0.5 + Math.sin(t * 2.73 + 1) * 0.3) * 0.0032 * q, bob = Math.sin(t * 1.9 + 2) * 0.004 * q
      Q.setFromAxisAngle(F, roll + sway)
      R.applyQuaternion(Q)
      U.applyQuaternion(Q)
      const k = -a / (b - a)
      P.set(A.x + (B.x - A.x) * k, A.y + (B.y - A.y) * k + bob, A.z + (B.z - A.z) * k)
      const side = v.flip ? -1 : 1
      M.makeBasis(R.multiplyScalar(side), U, F.multiplyScalar(-side))
      M.setPosition(P)
      v.group.matrixAutoUpdate = false
      v.group.matrix.copy(M)
      v.group.matrixWorldNeedsUpdate = true
      v.pose = { s: c, d }
      // Running gear loses detail with distance, then drops out of sight.
      const gap = near ? P.distanceTo(near) - v.length / 2 : 0, inside = near && this.tuck && v === this.lead && Math.abs(H.subVectors(near, P).dot(R) / R.lengthSq()) < this.tuck
      const shown = gap < this.reach && !inside
      v.fine ??= fittings(v)
      for (const m of v.fine) {
        m.visible = gap < this.reach * 0.42 && !(inside && m.material.name === 'chassis')
        m.castShadow = gap < this.reach * 0.25
      }
      for (const w of v.wheelsets ?? []) {
        if (w.near) w.mesh.geometry = gap < this.reach * 0.07 ? w.near : plainAxle(w.r)
        w.mesh.visible = shown
        w.mesh.castShadow = gap < this.reach * 0.25
      }
      for (const g of v.bogies) g.group.visible = shown
      if (gap > this.reach) continue
      // Bogies turn to follow the rail beneath them.
      I.copy(M).invert()
      for (const g of v.bogies) {
        if (g.fixed) {
          g.group.matrix.makeTranslation(0, 0, g.z)
          continue
        }
        local(c - dir * (v.flip ? -g.z : g.z), d, C)
        const h = C.h + (dir < 0 ? Math.PI : 0) + (v.flip ? Math.PI : 0)
        N.makeRotationY(-h)
        N.setPosition(C.x, C.y, C.z)
        g.group.matrix.multiplyMatrices(I, N)
        // Keep the vertical play small so frames never touch the body.
        g.group.matrix.elements[13] *= 0.6
      }
      const turned = dist * side
      for (const w of v.wheelsets ?? []) {
        w.list.forEach(([g, z, off = 0], i) => {
          Q.setFromAxisAngle(X, -turned / w.r - off)
          M.compose(P.set(0, w.r, z), Q, ONE)
          if (g.group) M.premultiply(g.group.matrix)
          w.mesh.setMatrixAt(i, M)
        })
        w.mesh.instanceMatrix.needsUpdate = true
      }
      for (const g of v.bogies) g.group.matrixWorldNeedsUpdate = true
      v.motion?.(turned)
    }
  }
  /** Track distance of the nearest vehicle to a train position. */
  free() {
    for (const v of this.vehicles) {
      v.free?.()
      dispose(v.group)
    }
    this.group.removeFromParent()
  }
}
