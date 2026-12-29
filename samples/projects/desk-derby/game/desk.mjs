import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry, Color, ConeGeometry, CylinderGeometry, DirectionalLight, Fog, Group, HemisphereLight, Mesh,
  MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, RepeatWrapping, SphereGeometry, SRGBColorSpace, TorusGeometry,
} from '../libs/three/three.module.min.js'

const paint = {}
export const matte = color => paint[color] ??= new MeshLambertMaterial({ color })
export function block(parent, geometry, color, x = 0, y = 0, z = 0) {
  const mesh = new Mesh(geometry, matte(color))
  mesh.position.set(x, y, z)
  parent.add(mesh)
  return mesh
}

const tinted = new MeshLambertMaterial({ vertexColors: true })
/** Flatten a finished group into one vertex-coloured mesh, so a whole prop is one draw call. */
export function bake(root) {
  root.updateMatrixWorld(true)
  const inverse = root.matrixWorld.clone().invert(), out = { position: [], normal: [], color: [] }
  root.traverse(mesh => {
    if (!mesh.isMesh) return
    const g = (mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone()).applyMatrix4(inverse.clone().multiply(mesh.matrixWorld))
    out.position.push(g.attributes.position.array)
    out.normal.push(g.attributes.normal.array)
    const color = new Float32Array(g.attributes.position.array.length)
    for (let i = 0; i < color.length; i += 3) mesh.material.color.toArray(color, i)
    out.color.push(color)
  })
  const geometry = new BufferGeometry()
  for (const [name, arrays] of Object.entries(out)) {
    const joined = new Float32Array(arrays.reduce((n, a) => n + a.length, 0))
    arrays.reduce((at, a) => { joined.set(a, at); return at + a.length }, 0)
    geometry.setAttribute(name, new BufferAttribute(joined, 3))
  }
  root.clear()
  root.add(new Mesh(geometry, tinted))
}
const group = (parent, x, z, turn = 0) => {
  const g = new Group()
  g.position.set(x, 0, z)
  g.rotation.y = turn
  parent.add(g)
  return g
}

function pencil(parent, x, z, turn, color, long = 15) {
  const g = group(parent, x, z, turn)
  const lie = shape => shape.rotateZ(Math.PI / 2)
  block(g, lie(new CylinderGeometry(0.55, 0.55, long, 6)), color, 0, 0.5, 0)
  block(g, lie(new CylinderGeometry(0.55, 0.14, 1.6, 6)), 0xf0cda0, long / 2 + 0.8, 0.5, 0)
  block(g, lie(new ConeGeometry(0.15, 0.42, 6)), 0x33323a, long / 2 + 1.75, 0.5, 0).rotation.z = Math.PI
  block(g, lie(new CylinderGeometry(0.58, 0.58, 0.9, 12)), 0xc9ced1, -long / 2 - 0.4, 0.5, 0)
  block(g, lie(new CylinderGeometry(0.52, 0.52, 0.8, 12)), 0xf08c9a, -long / 2 - 1.2, 0.5, 0)
}

function mug(parent, x, z) {
  const g = group(parent, x, z, 0.7)
  block(g, new CylinderGeometry(4, 3.7, 8, 28), 0xf3b63f, 0, 4, 0)
  block(g, new CylinderGeometry(3.55, 3.55, 0.1, 28), 0x5a3424, 0, 7.98, 0)
  block(g, new TorusGeometry(4, 0.14, 8, 36), 0xf7cb6d, 0, 8, 0).rotation.x = Math.PI / 2
  block(g, new TorusGeometry(2, 0.55, 8, 20), 0xf3b63f, 4.6, 4.3, 0)
}

function books(parent, x, z, turn) {
  const g = group(parent, x, z, turn)
  const covers = [0x2f6f8f, 0xd8573f, 0x4d8b5e, 0x7a5296]
  covers.forEach((color, i) => {
    const book = group(g, 0, 0, (i % 2 ? 1 : -1) * 0.09 * i)
    book.position.y = i * 1.75
    block(book, new BoxGeometry(12 - i, 1.6, 8.4 - i * 0.6), color, 0, 0.8, 0)
    block(book, new BoxGeometry(11.7 - i, 1.24, 8.45 - i * 0.6), 0xf7efdc, 0.24, 0.8, 0.05)
  })
}

function duck(parent, x, z, turn) {
  const g = group(parent, x, z, turn)
  block(g, new SphereGeometry(1.5, 18, 12), 0xffd23f, 0, 1.1, 0).scale.set(1.25, 0.85, 1)
  block(g, new SphereGeometry(0.95, 18, 12), 0xffd23f, 1, 2.7, 0)
  block(g, new ConeGeometry(0.4, 0.8, 10), 0xf28a2e, 2, 2.6, 0).rotation.z = -Math.PI / 2
  for (const side of [-0.42, 0.42]) block(g, new SphereGeometry(0.14, 8, 6), 0x29262e, 1.65, 2.95, side)
}

// Solid props as circles: x, z, radius.
export const solids = [[6, 6, 5], [-32, 3, 6.6], [32, -15, 2], [8, -17, 2.6], [-13, 7, 2]]

export function buildDesk(scene) {
  scene.background = new Color(0x2d565c)
  scene.fog = new Fog(0x2d565c, 60, 190)
  scene.add(new HemisphereLight(0xfff2dc, 0x6a5040, 2.1))
  const lamp = new DirectionalLight(0xffe2b0, 1.9)
  lamp.position.set(30, 50, 10)
  scene.add(lamp)

  const canvas = Object.assign(document.createElement('canvas'), { width: 512, height: 512 })
  const g = canvas.getContext('2d')
  g.fillStyle = '#b97b48'; g.fillRect(0, 0, 512, 512)
  for (let i = 0; i < 90; i++) {
    g.strokeStyle = i % 3 ? '#a96c3c55' : '#cf9560'
    g.lineWidth = 1 + i % 4
    g.beginPath(); g.moveTo(0, i * 6)
    g.bezierCurveTo(150, i * 6 + 14 * Math.sin(i), 350, i * 6 - 14 * Math.sin(i * 0.7), 512, i * 6)
    g.stroke()
  }
  g.fillStyle = '#8f5a31'; g.fillRect(0, 0, 512, 4)
  const wood = new CanvasTexture(canvas)
  wood.colorSpace = SRGBColorSpace
  wood.wrapS = wood.wrapT = RepeatWrapping
  wood.repeat.set(4, 5)
  const top = new Mesh(new PlaneGeometry(130, 100), new MeshLambertMaterial({ map: wood }))
  top.rotation.x = -Math.PI / 2
  top.position.set(-3, 0, -5)
  scene.add(top)
  const clutter = new Group()
  scene.add(clutter)
  block(clutter, new BoxGeometry(58, 0.06, 34), 0x3f7f7a, 4, -0.01, 8)

  mug(clutter, 6, 6)
  books(clutter, -32, 3, 0.35)
  duck(clutter, 32, -15, 2.4)
  duck(clutter, -13, 7, -0.6)
  pencil(clutter, 10, 14.5, 0.06, 0xe9b32e, 22)
  pencil(clutter, -22, -26, -0.5, 0x3f8fbf)
  pencil(clutter, 52, 2, 1.45, 0xd8573f, 20)
  // Eraser, dice, sticky notes and a ruler.
  const eraser = group(clutter, 8, -17, 0.5)
  block(eraser, new BoxGeometry(4.6, 1.6, 2.4), 0xf5f1ea, 0, 0.8, 0)
  block(eraser, new BoxGeometry(2.9, 1.66, 2.46), 0x3b6fb5, -0.9, 0.8, 0)
  for (const [x, z, turn, color] of [[-52, 24, 0.2, 0xffe169], [-46, 28, -0.25, 0xff9fb0], [44, 32, 0.3, 0x9fe3c0]]) {
    for (let i = 0; i < 3; i++) block(group(clutter, x, z, turn + i * 0.05), new BoxGeometry(8, 0.12, 8), color, 0, 0.07 + i * 0.13, 0)
  }
  block(group(clutter, 4, 36, -0.04), new BoxGeometry(62, 0.3, 5), 0xf0c95a, 0, 0.15, 0)
  for (let i = 0; i < 30; i++) block(clutter, new BoxGeometry(0.16, 0.02, i % 5 ? 1.1 : 2.2), 0x4a3a28, -25 + i * 2, 0.32, 34.6 + i * 0.08)

  // Shelves of tall books close off the other three sides.
  const spines = [0xb5503f, 0x2f6f8f, 0xe0a83c, 0x4d8b5e, 0x7a5296, 0xe8dcc4, 0x35505c]
  for (const [x, z, turn] of [[96, -5, -Math.PI / 2], [-100, -5, Math.PI / 2], [-3, 84, Math.PI]]) {
    const shelf = group(clutter, x, z, turn)
    for (let i = 0; i < 26; i++) block(shelf, new BoxGeometry(5.4 + i % 3 * 0.7, 26 + i * 7 % 5 * 3, 12), spines[i * 5 % 7], -82 + i * 6.6, 13 + i * 7 % 5 * 1.5, 0)
    block(shelf, new BoxGeometry(190, 3, 16), 0x6b4630, 0, -1.6, 0)
    block(shelf, new BoxGeometry(190, 3, 16), 0x6b4630, 0, 44, 0)
  }
  bake(clutter)

  // On the last side a dark wall and a tall window full of evening light.
  const wall = new Mesh(new PlaneGeometry(260, 110), new MeshBasicMaterial({ color: 0x2a4f58, fog: false }))
  wall.position.set(0, 30, -95)
  scene.add(wall)
  for (let i = 0; i < 6; i++) {
    const pane = new Mesh(new PlaneGeometry(20, 24), new MeshBasicMaterial({ color: [0xf7b77a, 0xf09a72, 0xe88672][i % 3], fog: false }))
    pane.position.set(-22 + i % 3 * 22, 22 + (i > 2 ? 26 : 0), -94)
    scene.add(pane)
  }
  const orb = new Mesh(new CircleGeometry(6, 32), new MeshBasicMaterial({ color: 0xffe9b8, fog: false }))
  orb.position.set(4, 27, -93.8)
  scene.add(orb)
}
