import * as T from '../vendor/three.module.min.js'
import { font, label, put } from './props.js'

/** The night market around the stall. Returns an animation function. */
export function buildStreet(scene) {
  scene.background = new T.Color(0x1d1238)
  scene.fog = new T.Fog(0x2a1746, 7, 26)
  scene.add(new T.HemisphereLight(0xb7a2ff, 0x6b3a46, 1.7))
  const lamp = new T.PointLight(0xffc48a, 6, 9, 1.4)
  lamp.position.set(0, 2, -0.3)
  scene.add(lamp)

  // Counter, roof and noren curtains.
  put(scene, new T.BoxGeometry(4.6, 0.1, 1.15), 0xb96a42, 0, 0.9, -0.95)
  put(scene, new T.BoxGeometry(4.6, 0.9, 0.12), 0x7c3b3a, 0, 0.45, -1.45)
  put(scene, new T.BoxGeometry(4.6, 0.09, 0.42), 0xe09a58, 0, 1.12, -1.72)
  for (const x of [-2.25, 2.25]) put(scene, new T.BoxGeometry(0.13, 3, 0.13), 0x7c3b3a, x, 1.5, -1.5)
  put(scene, new T.BoxGeometry(5, 0.12, 2.2), 0x8c4040, 0, 3.02, -1)
  for (let i = 0; i < 7; i++) {
    const cloth = put(scene, new T.PlaneGeometry(0.62, 0.46), new T.MeshLambertMaterial({ color: i % 2 ? 0xf7e6cf : 0xd9485a, side: T.DoubleSide, emissive: i % 2 ? 0x40352c : 0x3a0d18 }), (i - 3) * 0.66, 2.72, -1.5)
    cloth.rotation.x = 0.06
  }
  const ground = put(scene, new T.CircleGeometry(30, 40), 0x3a2850)
  ground.rotation.x = -Math.PI / 2

  // Paper lanterns: one instanced mesh, gently bobbing.
  const paper = new T.InstancedMesh(new T.SphereGeometry(0.2, 14, 10), new T.MeshBasicMaterial(), 46)
  const pose = new T.Object3D(), tint = new T.Color()
  const spots = Array.from({ length: 46 }, (_, i) => {
    const near = i < 4
    paper.setColorAt(i, tint.set([0xff7a5c, 0xffb45a, 0xff5f7e, 0xffd98a][i % 4]))
    return near ? [(i - 1.5) * 1.15, 2.68, -1.75, 0.6] : [((i * 37) % 23 - 11) * 0.9, 3 + (i * 7 % 5) * 0.55, -5 - (i * 13 % 14), 1.1]
  })
  scene.add(paper)

  // Stalls and rooftops across the street, with lit windows baked into one texture.
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const c = canvas.getContext('2d')
  c.fillStyle = '#35214f'
  c.fillRect(0, 0, 256, 256)
  for (let i = 0; i < 16; i++) {
    c.fillStyle = ['#ffc46b', '#5a3a72', '#ff8a6b', '#5a3a72', '#ffe0a0'][i * 7 % 5]
    c.fillRect(18 + i % 4 * 60, 18 + (i >> 2) * 60, 36, 40)
    c.fillStyle = '#35214f'
    c.fillRect(34 + i % 4 * 60, 18 + (i >> 2) * 60, 4, 40)
  }
  const windows = new T.CanvasTexture(canvas)
  windows.colorSpace = T.SRGBColorSpace
  const house = new T.MeshBasicMaterial({ map: windows })
  for (let i = 0; i < 11; i++) {
    const height = 3.5 + (i * 5 % 4) * 1.1, x = (i - 5) * 2.9, z = -13 - (i * 3 % 4) * 1.2
    put(scene, new T.BoxGeometry(2.7, height, 2), house, x, height / 2, z)
    const roof = put(scene, new T.ConeGeometry(2.3, 1.1, 4), i % 2 ? 0x59356e : 0x733a5e, x, height + 0.5, z)
    roof.rotation.y = Math.PI / 4
    roof.scale.z = 0.8
  }
  const moon = put(scene, new T.CircleGeometry(2.4, 40), new T.MeshBasicMaterial({ color: 0xfff0c2, fog: false }), 6, 12.5, -24)
  put(moon, new T.CircleGeometry(3.4, 40), new T.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.14, fog: false }), 0, 0, -0.05)

  const name = label(1.9, 0.5)
  name.position.set(0, 3.34, -0.95)
  name.print('name', (g, w, h) => {
    g.fillStyle = '#d9485a'; g.beginPath(); g.roundRect(4, 4, w - 8, h - 8, 30); g.fill()
    g.fillStyle = '#fff0c2'; g.font = font(82); g.fillText('MOONBOWL', w / 2, h / 2 + 4)
  })
  scene.add(name)

  return time => {
    spots.forEach(([x, y, z, s], i) => {
      pose.position.set(x, y + Math.sin(time + i) * 0.03, z)
      pose.scale.set(s, s * 1.2, s)
      pose.updateMatrix()
      paper.setMatrixAt(i, pose.matrix)
    })
    paper.instanceMatrix.needsUpdate = true
  }
}
