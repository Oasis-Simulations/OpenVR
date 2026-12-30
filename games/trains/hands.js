import * as T from 'three'
import { damp } from './util.js'

const V = new T.Vector3(), W = new T.Vector3(), Q = new T.Quaternion(), M = new T.Matrix4(), S = new T.Vector3(), UP = new T.Vector3(0, 1, 0)
// Joint order follows WebXR hand input: wrist, thumb ×4, four fingers ×5.
export const JOINTS = ['wrist', 'thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip', ...['index', 'middle', 'ring', 'pinky'].flatMap((f) => ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip'].map((j) => `${f}-finger-${j}`))]
export const TIP = 9
const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], ...[5, 10, 15, 20].flatMap((k) => [[0, k + 1], [k + 1, k + 2], [k + 2, k + 3], [k + 3, k + 4]]), [6, 11], [11, 16], [16, 21]]
const RADIUS = [0.019, 0.015, 0.0135, 0.0125, 0.0105, ...[0, 1, 2, 3].flatMap((i) => [0.014, 0.0135, 0.0118, 0.0108, 0.0092].map((r) => r * [1, 1.02, 0.98, 0.86][i]))]
const LENGTH = [[0.042, 0.026, 0.021], [0.046, 0.029, 0.022], [0.042, 0.027, 0.021], [0.034, 0.02, 0.019]]

/** A leather driving glove that works for tracked hands and controllers. */
export class Glove {
  constructor(parent, right) {
    this.sign = right ? 1 : -1
    this.at = JOINTS.map(() => new T.Vector3())
    this.curl = [0.3, 0.35, 0.4, 0.45]
    this.thumb = 0.3
    const leather = new T.MeshStandardMaterial({ color: 0x4b3222, roughness: 0.78, transparent: true }), cloth = new T.MeshStandardMaterial({ color: 0x18233a, roughness: 0.95, transparent: true })
    this.balls = new T.InstancedMesh(new T.SphereGeometry(1, 14, 10), leather, JOINTS.length + 1)
    this.bones = new T.InstancedMesh(new T.CylinderGeometry(1, 1, 1, 12, 1, true), leather, BONES.length)
    this.cuff = new T.Mesh(new T.CylinderGeometry(0.042, 0.035, 0.12, 24, 1).translate(0, 0.06, 0), cloth)
    this.elbow = new T.Vector3()
    this.group = new T.Group()
    this.group.add(this.balls, this.bones, this.cuff)
    for (const m of this.group.children) (m.frustumCulled = false), (m.renderOrder = 92)
    parent.add(this.group)
  }
  /** Builds joints from a controller grip pose. `pose`: open, point or fist. */
  shape(grip, pose, dt) {
    const want = pose === 'fist' ? [1, 1, 1, 1] : pose === 'point' ? [0, 1, 1, 1] : [0.16, 0.2, 0.24, 0.3]
    const x = this.sign, set = (i, a, b, c) => this.at[i].set(a * x, b, c).applyMatrix4(grip)
    for (let f = 0; f < 4; f++) this.curl[f] = damp(this.curl[f], want[f], 18, dt)
    this.thumb = damp(this.thumb, pose === 'open' ? 0 : 1, 18, dt)
    set(0, 0.03, 0.078, 0.012)
    const t = this.thumb
    set(1, 0.016, 0.055, -0.024)
    set(2, 0.002 - 0.012 * t, 0.024, -0.05 + 0.006 * t)
    set(3, -0.008 - 0.016 * t, -0.006 + 0.002 * t, -0.063 + 0.016 * t)
    set(4, -0.013 - 0.02 * t, -0.031 + 0.012 * t, -0.069 + 0.03 * t)
    for (let f = 0; f < 4; f++) {
      const k = 5 + f * 5, c = this.curl[f], z = -0.034 + f * 0.0215, spread = (1 - c) * (f - 1.2) * 0.09
      let a = 0.12 + c * 1.12, px = 0.028 - Math.abs(f - 1) * 0.002, py = -0.012 + Math.abs(f - 1) * 0.004, pz = z
      set(k, 0.029, 0.045, z * 0.6)
      set(k + 1, px, py, pz)
      LENGTH[f].forEach((l, i) => {
        px -= Math.sin(a) * l
        py -= Math.cos(a) * l
        pz += spread * l
        set(k + 2 + i, px, py, pz)
        a += 0.14 + c * (i ? 1.0 : 1.35)
      })
    }
  }
  /** Moves the finished glove, for example onto the lever it holds. */
  slide(offset) {
    for (const p of this.at) p.add(offset)
  }
  draw() {
    this.at.forEach((p, i) => this.balls.setMatrixAt(i, M.makeScale(RADIUS[i], RADIUS[i], RADIUS[i]).setPosition(p)))
    V.copy(this.at[0]).add(this.at[11]).multiplyScalar(0.5)
    this.balls.setMatrixAt(JOINTS.length, M.makeScale(0.026, 0.026, 0.026).setPosition(V))
    BONES.forEach(([a, b], i) => {
      const p = this.at[a], q = this.at[b], r = Math.min(RADIUS[a], RADIUS[b]) * 0.97
      V.subVectors(q, p)
      const l = V.length() || 1e-4
      Q.setFromUnitVectors(UP, V.divideScalar(l))
      this.bones.setMatrixAt(i, M.compose(W.addVectors(p, q).multiplyScalar(0.5), Q, S.set(r, l, r)))
    })
    // The sleeve runs from the wrist toward a relaxed elbow.
    V.subVectors(this.elbow, this.at[0]).normalize()
    this.cuff.quaternion.setFromUnitVectors(UP, V)
    this.cuff.position.copy(this.at[0]).addScaledVector(V, 0.012)
    this.balls.instanceMatrix.needsUpdate = this.bones.instanceMatrix.needsUpdate = true
  }
}
