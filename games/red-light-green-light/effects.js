import * as THREE from 'three'
import { elevation } from './race.js'
import { lightGlow } from './scenery.js'

export function gunfire(scene) {
  const glow = lightGlow()
  const flash = (color) =>
    new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glow,
        color,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    )
  const shots = Array.from({ length: 16 }, () => {
    const ray = new THREE.Mesh(
      new THREE.CylinderGeometry(0.011, 0.018, 1, 4),
      new THREE.MeshBasicMaterial({ color: 0xffdf91, transparent: true, depthWrite: false }),
    )
    const muzzle = flash(0xffbd56)
    const spark = flash(0xffe1a8)
    scene.add(ray, muzzle, spark)
    return { ray, muzzle, spark, age: 1 }
  })
  const up = new THREE.Vector3(0, 1, 0)
  let next = 0
  function fire(point, player = false) {
    const item = shots[next++ % shots.length]
    const { x, s } = point
    const tower = [-5, 38, 71, 112].reduce((a, b) => (Math.abs(s - b) < Math.abs(s - a) ? b : a))
    const side = x > 0 ? -1 : 1
    const from = new THREE.Vector3(side * 22.9, elevation(tower) + 10.54, -tower)
    const to = new THREE.Vector3(x, elevation(s) + (player ? 1.21 : 1.32), -s)
    const ray = item.ray
    ray.position.lerpVectors(from, to, 0.5)
    ray.scale.y = from.distanceTo(to)
    ray.quaternion.setFromUnitVectors(up, to.clone().sub(from).normalize())
    item.muzzle.position.copy(from)
    item.spark.position.copy(to)
    item.age = 0
  }
  function update(dt) {
    for (const item of shots) {
      const { ray, muzzle, spark, age } = item
      ray.visible = age < 0.082
      spark.visible = muzzle.visible = age < 0.17
      if (!spark.visible) continue
      ray.material.opacity = Math.max(0, 0.9 - age * 11)
      spark.material.opacity = muzzle.material.opacity = Math.max(0, 1 - age * 6)
      spark.scale.setScalar(0.72 + age * 2.5)
      muzzle.scale.setScalar(2.3 + age * 12)
      item.age += dt
    }
  }
  function clear() {
    for (const item of shots) item.age = 1
  }
  return { fire, update, clear }
}
