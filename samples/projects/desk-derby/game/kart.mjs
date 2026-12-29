import { BoxGeometry, CylinderGeometry, Group, SphereGeometry, TorusGeometry } from '../libs/three/three.module.min.js'
import { bake, block } from './desk.mjs'

/** A tin wind-up racer about 1.9 m long, nose towards -Z. */
export function buildKart(scene, color, trim) {
  const root = new Group(), body = new Group()
  root.add(body)
  scene.add(root)
  block(body, new BoxGeometry(1, 0.34, 1.75), color, 0, 0.42, 0)
  block(body, new CylinderGeometry(0.5, 0.5, 1, 16, 1, false, 0, Math.PI).rotateZ(Math.PI / 2), color, 0, 0.42, -0.87).scale.set(1, 0.34, 0.9)
  block(body, new BoxGeometry(0.24, 0.36, 1.77), trim, 0, 0.425, 0)
  block(body, new BoxGeometry(0.82, 0.3, 0.2), trim, 0, 0.72, 0.62)
  block(body, new SphereGeometry(0.24, 14, 10), 0xf4c9a0, 0, 1.02, 0.18)
  block(body, new SphereGeometry(0.27, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), trim, 0, 1.05, 0.18)
  block(body, new BoxGeometry(0.4, 0.34, 0.3), 0x39424c, 0, 0.72, 0.2)
  block(body, new BoxGeometry(1.25, 0.08, 0.34), trim, 0, 1.02, 0.92)
  bake(body)
  const key = new Group()
  key.position.set(0, 0.55, 1)
  block(key, new CylinderGeometry(0.05, 0.05, 0.35, 8).rotateX(Math.PI / 2), 0xe8c15a, 0, 0, 0.12)
  for (const side of [-0.17, 0.17]) block(key, new TorusGeometry(0.13, 0.045, 6, 14), 0xe8c15a, side, 0, 0.32)
  bake(key)
  body.add(key)
  const wheels = [[-0.58, -0.62], [0.58, -0.62], [-0.58, 0.6], [0.58, 0.6]].map(([x, z]) => {
    const hub = new Group()
    hub.position.set(x, 0.3, z)
    const tyre = block(hub, new CylinderGeometry(0.3, 0.3, 0.24, 14).rotateZ(Math.PI / 2), 0x2d3036)
    block(tyre, new BoxGeometry(0.26, 0.12, 0.4), 0xe8c15a)
    bake(tyre)
    root.add(hub)
    return { hub, tyre, front: z < 0 }
  })
  return {
    root,
    pose(dt, speed, steer, bob) {
      key.rotation.z += dt * (1 + speed * 0.35)
      body.rotation.z += (steer * speed * 0.009 - body.rotation.z) * Math.min(1, dt * 8)
      body.position.y = Math.sin(bob * 23) * 0.012 * Math.min(1, speed / 6)
      for (const { hub, tyre, front } of wheels) {
        tyre.rotation.x -= speed * dt / 0.3
        if (front) hub.rotation.y = steer * 0.35
      }
    },
  }
}
