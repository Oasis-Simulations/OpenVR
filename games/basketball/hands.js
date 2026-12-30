import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import leftModel from './assets/hand-left.glb'
import rightModel from './assets/hand-right.glb'

export const JOINTS = [
  'wrist',
  'thumb-metacarpal',
  'thumb-phalanx-proximal',
  'thumb-phalanx-distal',
  'thumb-tip',
  ...['index', 'middle', 'ring', 'pinky'].flatMap((f) =>
    ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip'].map((part) => f + '-finger-' + part),
  ),
]
const TIPS = [4, 9, 14, 19, 24]
const KNUCKLES = [6, 11, 16, 21]
// Parent of each joint along its finger.
const PARENT = JOINTS.map((_, i) => (i === 0 ? -1 : i === 1 || (i > 4 && i % 5 === 0) ? 0 : i - 1))

export const TONES = {
  light: 0xd9b59c,
  tan: 0xb98d6c,
  medium: 0x96694a,
  brown: 0x6a452f,
  deep: 0x432b1f,
}

const a = new THREE.Vector3(),
  b = new THREE.Vector3(),
  c = new THREE.Vector3()
const at = (m, i, out) => out.set(m[i * 16 + 12], m[i * 16 + 13], m[i * 16 + 14])

// Fill the facts the grip logic needs from 25 world joint matrices.
// Index 0 is the right hand.
export function describe(state, joints, right) {
  at(joints, 0, a)
  state.wrist.x = a.x
  state.wrist.y = a.y
  state.wrist.z = a.z
  c.set(0, 0, 0)
  for (const k of KNUCKLES) c.add(at(joints, k, b))
  c.multiplyScalar(0.25)
  state.palm.x = (c.x + a.x) / 2
  state.palm.y = (c.y + a.y) / 2
  state.palm.z = (c.z + a.z) / 2
  // Index knuckle × little knuckle points out of a right palm.
  at(joints, 6, b).sub(a)
  at(joints, 21, c).sub(a)
  b.cross(c)
  if (!right) b.negate()
  b.normalize()
  state.normal.x = b.x
  state.normal.y = b.y
  state.normal.z = b.z
  at(joints, 9, b).add(at(joints, 14, c)).multiplyScalar(0.5)
  state.pad.x = b.x
  state.pad.y = b.y
  state.pad.z = b.z
  for (let i = 0; i < 5; i++) {
    const tip = (state.tips[i] ??= { x: 0, y: 0, z: 0 })
    at(joints, TIPS[i], b)
    tip.x = b.x
    tip.y = b.y
    tip.z = b.z
  }
}

function load(bytes) {
  return new Promise((resolve, reject) => {
    new GLTFLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '', resolve, reject)
  })
}

const m = new THREE.Matrix4(),
  local = new THREE.Matrix4(),
  bend = new THREE.Matrix4(),
  basis = new THREE.Matrix4(),
  vx = new THREE.Vector3(),
  vy = new THREE.Vector3(),
  vz = new THREE.Vector3()
const probe = { wrist: {}, palm: {}, normal: {}, pad: {}, tips: [] }

export async function createHands(scene, tone = 'medium') {
  const skin = new THREE.MeshStandardMaterial({ color: TONES[tone], roughness: 0.66, metalness: 0 })
  const models = await Promise.all([load(rightModel), load(leftModel)])
  const hands = models.map((gltf, index) => {
    const root = gltf.scene
    const mesh = root.getObjectByProperty('type', 'SkinnedMesh')
    mesh.material = skin
    mesh.frustumCulled = false
    mesh.castShadow = true
    mesh.receiveShadow = true
    const bones = JOINTS.map((name) => root.getObjectByName(name))
    root.updateMatrixWorld(true)
    const rest = bones.map((bone) => bone.matrixWorld.clone())
    // Each joint relative to its parent, for posing without tracking.
    const offset = rest.map((matrix, i) => (PARENT[i] < 0 ? new THREE.Matrix4() : rest[PARENT[i]].clone().invert().multiply(matrix)))
    root.visible = false
    scene.add(root)
    const joints = new Float32Array(25 * 16)
    const apply = () => {
      for (let i = 0; i < 25; i++) {
        m.fromArray(joints, i * 16)
        m.decompose(bones[i].position, bones[i].quaternion, bones[i].scale)
      }
      root.visible = true
    }
    return {
      right: index === 0,
      root,
      joints,
      apply,
      hide() {
        root.visible = false
      },
      // A posed hand at a wrist matrix. `curl` runs from flat to a fist.
      pose(wrist, curl = 0.25, thumb = 0.2) {
        wrist.toArray(joints, 0)
        for (let i = 1; i < 25; i++) {
          m.fromArray(joints, PARENT[i] * 16)
          local.copy(offset[i])
          const part = i < 5 ? i : (i % 5) + 5
          const amount = i < 5 ? thumb * [0, 0.25, 0.5, 0.6, 0][i] : curl * [0.12, 1.15, 1.45, 0.95, 0][part - 5]
          if (amount) local.multiply(bend.makeRotationX(-amount))
          m.multiply(local).toArray(joints, i * 16)
        }
        apply()
      },
      // Rest the palm on a ball. `into` points from the palm to the
      // ball's centre and `along` is where the fingers reach.
      seat(centre, into, along, r, curl = 0.3, thumb = 0.3) {
        vy.copy(into).negate().normalize()
        vz.copy(along).negate()
        vz.addScaledVector(vy, -vz.dot(vy)).normalize()
        vx.crossVectors(vy, vz)
        basis.makeBasis(vx, vy, vz)
        this.pose(basis, curl, thumb)
        describe(probe, joints, index === 0)
        const gap = r + 0.012
        basis.setPosition(
          centre.x - probe.palm.x - probe.normal.x * gap,
          centre.y - probe.palm.y - probe.normal.y * gap,
          centre.z - probe.palm.z - probe.normal.z * gap,
        )
        this.pose(basis, curl, thumb)
      },
    }
  })
  return {
    hands,
    setTone(name) {
      skin.color.set(TONES[name] ?? TONES.medium)
    },
  }
}
