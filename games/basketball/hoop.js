import * as THREE from 'three'
import { HOOP } from './physics.js'

const H = HOOP

function face() {
  // A steel park board: white enamel, an orange shooter's square and
  // the grey arcs left by ten thousand bank shots.
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 598
  const c = canvas.getContext('2d')
  const k = canvas.width / H.boardW
  c.fillStyle = '#e9e8e2'
  c.fillRect(0, 0, canvas.width, canvas.height)
  let seed = 7
  const next = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  for (let i = 0; i < 260; i++) {
    const x = (0.5 + (next() + next() + next() - 1.5) * 0.36) * canvas.width,
      y = (0.56 + (next() + next() - 1) * 0.42) * canvas.height
    const r = (0.035 + next() * 0.06) * k
    c.strokeStyle = `rgba(70,62,54,${0.012 + next() * 0.035})`
    c.lineWidth = 1 + next() * 5
    c.beginPath()
    c.arc(x, y, r, next() * 6.3, next() * 6.3 + 0.7 + next() * 2.4)
    c.stroke()
  }
  c.strokeStyle = '#d4551c'
  c.lineWidth = 0.051 * k
  // The square is 24 by 18 inches with its lower edge level with the ring.
  const top = canvas.height - (H.y - H.boardBottom + 0.457) * k
  c.strokeRect(canvas.width / 2 - 0.305 * k, top, 0.61 * k, 0.457 * k)
  c.strokeStyle = '#23272a'
  c.lineWidth = 0.05 * k
  c.strokeRect(0.025 * k, 0.025 * k, canvas.width - 0.05 * k, canvas.height - 0.05 * k)
  // Rain streaks below the bolts.
  for (let i = 0; i < 26; i++) {
    const x = next() * canvas.width
    const g = c.createLinearGradient(0, 0, 0, canvas.height * (0.3 + next() * 0.6))
    g.addColorStop(0, 'rgba(96,84,66,0.10)')
    g.addColorStop(1, 'rgba(96,84,66,0)')
    c.fillStyle = g
    c.fillRect(x, 0, 2 + next() * 5, canvas.height)
  }
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

export function createHoop(view, net) {
  const group = new THREE.Group()
  const steel = new THREE.MeshStandardMaterial({ color: 0x8f969a, metalness: 0.86, roughness: 0.42 })
  const dark = new THREE.MeshStandardMaterial({ color: 0x1d2023, metalness: 0.55, roughness: 0.5 })
  const enamel = new THREE.MeshStandardMaterial({ map: face(), metalness: 0.12, roughness: 0.38 })
  const orange = new THREE.MeshStandardMaterial({ color: 0xd24a17, metalness: 0.35, roughness: 0.42 })
  const add = (geometry, material, parent = group) => {
    const m = new THREE.Mesh(geometry, material)
    m.castShadow = m.receiveShadow = true
    parent.add(m)
    return m
  }

  // Gooseneck post. The same centre line as the physics capsules.
  const spine = new THREE.CatmullRomCurve3(
    [
      [0, 0, H.poleZ],
      [0, 1.6, H.poleZ],
      [0, 2.8, H.poleZ],
      [0, 3.16, H.poleZ + 0.1],
      [0, 3.36, H.poleZ + 0.42],
      [0, 3.4, H.poleZ + 0.9],
      [0, 3.4, H.boardZ - 0.06],
    ].map((p) => new THREE.Vector3(...p)),
    false,
    'catmullrom',
    0.3,
  )
  add(new THREE.TubeGeometry(spine, 48, H.poleR, 20), steel)
  add(new THREE.CylinderGeometry(0.19, 0.19, 0.02, 28).translate(0, 0.012, H.poleZ), steel)
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4
    add(new THREE.CylinderGeometry(0.016, 0.016, 0.03, 6).translate(Math.cos(a) * 0.15, 0.03, H.poleZ + Math.sin(a) * 0.15), dark)
  }

  // Backboard with its welded frame.
  const y = H.boardBottom + H.boardH / 2,
    z = H.boardZ - H.boardT / 2
  const board = add(new THREE.BoxGeometry(H.boardW, H.boardH, H.boardT), [dark, dark, dark, dark, enamel, dark])
  board.position.set(0, y, z)
  for (const dy of [-0.32, 0.32]) add(new THREE.BoxGeometry(H.boardW - 0.1, 0.05, 0.05).translate(0, y + dy, z - 0.04), dark)
  for (const dx of [-0.62, 0, 0.62]) add(new THREE.BoxGeometry(0.05, H.boardH - 0.08, 0.05).translate(dx, y, z - 0.04), dark)
  add(new THREE.BoxGeometry(0.3, 0.3, 0.012).translate(0, 3.4, z - 0.07), steel)

  // The ring moves as one piece when it is struck.
  const ring = new THREE.Group()
  ring.position.set(0, H.ringY, H.boardZ)
  group.add(ring)
  const torus = () => new THREE.TorusGeometry(H.ring, H.rod, 14, 72).rotateX(Math.PI / 2)
  add(torus().translate(0, 0, -H.boardZ), orange, ring)
  const second = add(torus().translate(0, -0.019, -H.boardZ), orange, ring)
  const span = -H.boardZ - H.ring + 0.012
  add(new THREE.BoxGeometry(0.15, 0.01, span).translate(0, 0.004, span / 2), orange, ring)
  add(new THREE.BoxGeometry(0.15, 0.13, 0.008).translate(0, -0.05, 0.005), orange, ring)
  for (const side of [-1, 1]) {
    // Braces under the neck.
    const brace = add(new THREE.CylinderGeometry(0.006, 0.006, 0.19, 8), orange, ring)
    brace.position.set(side * 0.062, -0.05, 0.085)
    brace.rotation.x = 0.98
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    add(
      new THREE.TorusGeometry(0.008, 0.0022, 6, 10, Math.PI * 1.3)
        .rotateY(-a)
        .translate(Math.sin(a) * H.ring, -H.rod - 0.005, Math.cos(a) * H.ring - H.boardZ),
      orange,
      ring,
    )
  }

  // Net cords as one instanced draw.
  const cord = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true).translate(0, 0.5, 0)
  const nylon = new THREE.MeshStandardMaterial({ color: 0xf1efe8, roughness: 0.85 })
  const chain = new THREE.MeshStandardMaterial({ color: 0xb9bdc0, roughness: 0.32, metalness: 0.95 })
  const cords = new THREE.InstancedMesh(cord, nylon, net.cords.length)
  cords.castShadow = true
  cords.frustumCulled = false
  cords.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  group.add(cords)

  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    up = new THREE.Vector3(0, 1, 0),
    q = new THREE.Quaternion(),
    scale = new THREE.Vector3(),
    m = new THREE.Matrix4()
  let shake = 0,
    phase = 0,
    tiltX = 0,
    tiltZ = 0
  function update(dt, doubleRim) {
    second.visible = doubleRim
    const chained = net.kind === 'chain'
    cords.material = chained ? chain : nylon
    const width = chained ? 0.0032 : 0.0024
    const p = net.positions
    for (let i = 0; i < net.cords.length; i++) {
      const [from, to] = net.cords[i]
      a.fromArray(p, from * 3)
      b.fromArray(p, to * 3).sub(a)
      const length = b.length()
      q.setFromUnitVectors(up, b.divideScalar(length || 1))
      cords.setMatrixAt(i, m.compose(a, q, scale.set(width, length, width)))
    }
    cords.instanceMatrix.needsUpdate = true
    // A struck ring rings at its first bending mode, near 40 Hz, and is
    // drawn slower so the eye can follow it.
    phase += dt * 62
    shake *= Math.exp(-dt * 7)
    ring.rotation.x = Math.sin(phase) * shake * tiltX
    ring.rotation.z = Math.sin(phase * 1.13) * shake * tiltZ
  }
  function strike(speed, x, z) {
    const amount = Math.min(0.02, speed * 0.0035)
    if (amount < shake) return
    shake = amount
    phase = 0
    tiltX = 0.4 + 0.6 * Math.max(0, z / H.ring)
    tiltZ = -x / H.ring
  }
  view.scene.add(group)
  return { group, update, strike }
}
