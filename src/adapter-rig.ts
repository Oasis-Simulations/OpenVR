import type { Matrix4, Object3D, PerspectiveCamera, Quaternion, Scene, Vector3 } from 'three'
import { wrap, type Heading } from './adapter-look.js'

type Constructor<T> = new (...args: any[]) => T

/** The class in an object's ancestry that defines `method` itself. Survives minified names and subclasses. */
export function classWith<T>(object: object, method: string): Constructor<T> | undefined {
  for (let proto = Object.getPrototypeOf(object); proto; proto = Object.getPrototypeOf(proto)) {
    if (Object.hasOwn(proto, method)) return proto.constructor
  }
}

/** Math and scene classes taken from the game's own copy of Three.js. */
export function gameClasses(camera: PerspectiveCamera) {
  const Vector = camera.position.constructor as Constructor<Vector3>
  const Quat = camera.quaternion.constructor as Constructor<Quaternion>
  const Matrix = camera.matrixWorld.constructor as Constructor<Matrix4>
  const Base = classWith<Object3D>(camera, 'traverse')
  const Camera = classWith<PerspectiveCamera>(camera, 'setFocalLength')
  if (!Base || !Camera) throw Error('OpenVR adapter: expected a THREE.PerspectiveCamera.')
  return { Vector, Quat, Matrix, Base, Camera }
}

/**
 * Places the tracked headset in the game world. The game camera is only ever read.
 * The rig is rebuilt from it each frame, so camera writes cannot accumulate and the
 * player's real height is never added to the game's eye height.
 */
export function createRig(sample: PerspectiveCamera, unitsPerMeter: number, levelHorizon: boolean) {
  const { Vector, Quat, Matrix, Base, Camera } = gameClasses(sample)
  const node = new Base()
  const overlayNode = new Base()
  const eye = new Camera()
  const overlayEye = new Camera()
  node.add(eye)
  overlayNode.add(overlayEye)
  node.matrixAutoUpdate = overlayNode.matrixAutoUpdate = false

  const Y = new Vector(0, 1, 0), X = new Vector(1, 0, 0)
  const up = new Vector(), v = new Vector(), scale = new Vector(), one = new Vector(1, 1, 1)
  const basis = new Quat(), inverse = new Quat(), turnBy = new Quat()
  const m = new Matrix()
  const camera = { position: new Vector(), quaternion: new Quat(), heading: { yaw: 0, pitch: 0 } as Heading }
  const head = { position: new Vector(), quaternion: new Quat(), tracked: false }
  // Head position, in tracking space, that coincides with the game camera.
  const anchor = new Vector()
  const position = new Vector(), quaternion = new Quat()

  /** Yaw and pitch in the game's own up axis. */
  function heading(q: Quaternion): Heading {
    inverse.copy(basis).invert()
    v.set(0, 0, -1).applyQuaternion(q).applyQuaternion(inverse)
    const pitch = Math.asin(Math.max(-1, Math.min(1, v.y)))
    // Looking straight up or down, the top of the view gives the direction instead.
    if (Math.abs(v.y) > 0.995) {
      const sign = -Math.sign(v.y)
      v.set(0, 1, 0).applyQuaternion(q).applyQuaternion(inverse).multiplyScalar(sign)
    }
    return { yaw: Math.atan2(-v.x, -v.z), pitch }
  }
  function fromHeading({ yaw, pitch }: Heading, out: Quaternion) {
    return out.copy(basis).multiply(turnBy.setFromAxisAngle(Y, yaw)).multiply(turnBy.setFromAxisAngle(X, pitch))
  }

  const rig = {
    camera, head, node, eye, position, quaternion,
    /** World yaw of the tracking space. */
    yaw: 0,
    heading, fromHeading,

    /** Read the game's camera, including any parent it is attached to. */
    readCamera(source: PerspectiveCamera) {
      source.updateWorldMatrix(true, false)
      source.matrixWorld.decompose(camera.position, camera.quaternion, scale)
      basis.setFromUnitVectors(Y, up.copy(source.up).normalize())
      camera.heading = heading(camera.quaternion)
    },
    headYaw() {
      v.set(0, 0, -1).applyQuaternion(head.quaternion)
      if (Math.abs(v.y) > 0.995) v.set(0, 1, 0).applyQuaternion(head.quaternion).multiplyScalar(-Math.sign(v.y))
      return Math.atan2(-v.x, -v.z)
    },
    recenter() { anchor.copy(head.position) },
    place() {
      fromHeading({ yaw: rig.yaw, pitch: levelHorizon ? 0 : camera.heading.pitch }, quaternion)
      position.copy(anchor).multiplyScalar(-unitsPerMeter).applyQuaternion(quaternion).add(camera.position)
      node.matrix.compose(position, quaternion, one)
      node.matrixWorld.copy(node.matrix)
    },
    /** Rotate the world around the player's head, not around the play space origin. */
    turn(angle: number) {
      v.copy(head.position).sub(anchor).applyAxisAngle(Y, -angle)
      anchor.copy(head.position).sub(v)
      rig.yaw = wrap(rig.yaw + angle)
    },
    /** Tracking space (metres) to the game world. */
    toWorld(local: Vector3, out: Vector3) {
      return out.copy(local).multiplyScalar(unitsPerMeter).applyQuaternion(quaternion).add(position)
    },
    /** Match lens and layers without touching the game camera. */
    prepareEye(source: PerspectiveCamera) {
      eye.near = Math.min(source.near, 0.1 * unitsPerMeter)
      eye.far = source.far
      eye.layers.mask = source.layers.mask
      return eye
    },
    /** A second scene drawn over the first, such as a weapon view model, with its own camera. */
    prepareOverlay(source: PerspectiveCamera) {
      source.updateWorldMatrix(true, false)
      m.compose(camera.position, camera.quaternion, one).invert().multiply(node.matrixWorld)
      source.matrixWorld.decompose(v, turnBy, scale)
      overlayNode.matrix.compose(v, turnBy, one).multiply(m)
      overlayNode.matrixWorld.copy(overlayNode.matrix)
      overlayEye.near = source.near
      overlayEye.far = source.far
      overlayEye.layers.mask = source.layers.mask
      return overlayEye
    },
    Vector, Quat, Matrix,
  }
  return rig
}

export type Rig = ReturnType<typeof createRig>

/** Turn the game's camera to a heading. Only for cameras that hang directly in the scene. */
export function writeHeading(rig: Rig, camera: PerspectiveCamera, heading: Heading) {
  rig.fromHeading(heading, camera.quaternion)
  camera.updateMatrixWorld()
}

export const isFree = (camera: PerspectiveCamera) =>
  !camera.parent || !!(camera.parent as Scene).isScene
