import { landscape } from './landscape.js'
import { perimeter } from './perimeter.js'
import { finishLine } from './finish.js'
import { meadow } from './meadow.js'
import * as THREE from 'three'
import { elevation } from './race.js'

export function arena(scene, { sky: skyMap, turf, fir, masonry }, compact) {
  scene.fog = new THREE.FogExp2(0xcbe1f0, 0.0044)
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(390, 56, 28),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { skyMap: { value: skyMap } },
      vertexShader: `
      varying vec2 st;
      void main() {
        st = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
      fragmentShader: `
      uniform sampler2D skyMap;
      varying vec2 st;
      void main(){
        vec2 coord = vec2(fract(st.x-.42), clamp((st.y-.5)*2.,.002,.998));
        vec3 col = texture2D(skyMap,coord).rgb;
        col *= vec3(.77,1.02,1.15);
        gl_FragColor = vec4(mix(vec3(.75,.83,.86),col,smoothstep(-.04,.1,st.y-.5)), 1.);
        #include <colorspace_fragment>
      }`,
    }),
  )
  sky.renderOrder = -10
  scene.add(sky)
  const ambient = new THREE.HemisphereLight(0xe1f1ff, 0xd2cc9b, 1.54)
  scene.add(ambient)
  const sun = new THREE.DirectionalLight(0xfff0dd, 3.55)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 2, far: 105 })
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.bias = -0.00014
  sun.shadow.normalBias = 0.017
  sun.shadow.radius = 2
  scene.add(sun, sun.target)
  landscape(scene, fir, compact)
  const field = meadow(scene, turf, compact)
  const finish = finishLine(scene)
  const surround = perimeter(scene, masonry)
  const direction = new THREE.Vector3(-42, 36, 15)
  return (race, time, low) => {
    field(race, time, low)
    finish(race, time)
    surround(race, time)
    const { x, s } = race.player
    sky.position.set(x, elevation(s), -s)
    sun.target.position.set(x, elevation(s), -s - 5)
    sun.position.copy(sun.target.position).add(direction)
  }
}
