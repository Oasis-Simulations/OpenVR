import * as T from 'three'
import { batch, box, cylinder, mesh, rod } from './mesh.js'
import { clamp } from './catalog.js'
import { distanceAlong } from './race.js'

// Integrate the blade sweep over a short exposure. The disk never strobes
// backwards on a low-refresh screen, even as the ship banks over the camera.
function blades(group, radius, time, tail = false) {
  const material = new T.ShaderMaterial({
    uniforms: { time, rate: { value: tail ? 97 : 34 } },
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    vertexShader: `
      varying vec2 disc;
      void main(){
        disc=uv-.5;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,
    fragmentShader: `
      varying vec2 disc;
      uniform float rate,time;
      void main(){
        float r=2.*length(disc);
        if(r>1.) discard;
        float a=fract((atan(disc.y,disc.x)-time*rate)*.477465);
        float sweep=smoothstep(.32,.97,a)*(1.-smoothstep(.92,1.,a));
        float alpha=.105+.31*sweep+.13*step(.945,r);
        vec3 color=mix(vec3(.028,.036,.046),vec3(1.,.52,.09),step(.92,r));
        gl_FragColor=vec4(color,alpha*smoothstep(.02,.15,r));
        #include <colorspace_fragment>
      }
    `,
  })
  const o = mesh(group, new T.PlaneGeometry(2 * radius, 2 * radius), material)
  if (tail) {
    o.rotation.y = Math.PI / 2
    o.position.set(-0.34, 0.84, 6.66)
  } else {
    o.rotation.x = -Math.PI / 2
    o.position.set(0, 1.98, 0.22)
  }
}
function aircraft(time) {
  const body = new T.Group()
  const paint = (color, metalness = 0.18, roughness = 0.39) =>
    new T.MeshStandardMaterial({ color, metalness, roughness })
  const rescue = paint(0xff9605),
    black = paint(0x141b26),
    glass = paint(0x18374c, 0.72, 0.14)
  const cream = paint(0xfffbe4),
    steel = paint(0x637587, 0.52)
  const white = new T.MeshBasicMaterial({ color: 0xffffef })
  const red = new T.MeshBasicMaterial({ color: 0xff3823 })
  const egg = (mat, x, y, z, w, h, d) => {
    const o = mesh(body, new T.SphereGeometry(1, 16, 10), mat, x, y, z)
    o.scale.set(w, h, d)
    return o
  }
  egg(rescue, 0, 0, -0.22, 1.25, 1.19, 2.58)
  egg(black, 0, -0.39, -0.25, 1.18, 0.88, 2.4)
  egg(glass, 0, 0.26, -1.04, 1.235, 0.93, 1.92)
  egg(rescue, 0, 0.92, 0.58, 0.89, 0.61, 1.59)
  egg(cream, 0, -0.3, -0.43, 1.28, 0.49, 2.41)
  egg(black, 0, -0.91, -1.98, 0.51, 0.54, 0.55)
  egg(glass, 0, -1.05, -2.32, 0.33, 0.34, 0.29)
  egg(white, 0, -1.16, -2.51, 0.16, 0.16, 0.12)
  rod(body, rescue, [0, 0.19, 1.12], [0, 0.83, 6.94], 0.73, 12, 0.18)
  box(body, rescue, 0, 1.22, 6.8, 0.21, 2.23, 0.79).rotation.x = 0.34
  box(body, black, 0, 0.77, 5.68, 3.34, 0.115, 0.72).rotation.x = -0.097
  for (const sign of [-1, 1]) {
    const x = sign * 1.22
    box(body, rescue, sign * 1.55, 0.84, 5.68, 0.14, 0.63, 0.64)
    rod(body, rescue, [0, 1.075, -0.83], [sign * 1.05, -0.17, -1.95], 0.052)
    rod(body, black, [0, 1.14, -1.32], [0, 0.07, -2.94], 0.051)
    box(body, black, sign * 1.19, 0.23, -0.72, 0.15, 1.02, 0.09).rotation.x = 0.15
    box(body, rescue, sign * 1.18, 0.26, 0.33, 0.13, 1.26, 0.18)
    rod(body, steel, [sign * 0.51, 1.05, 1.2], [sign * 0.51, 1.05, 2.07], 0.26, 10, 0.2)
    rod(body, black, [sign * 0.51, 1.05, 2.06], [sign * 0.51, 1.05, 2.1], 0.166)
    rod(body, black, [x, -1.62, 1.68], [x, -1.62, -1.86], 0.085)
    rod(body, black, [x, -1.62, -1.86], [x, -1.45, -2.17], 0.083)
    for (const z of [-1.04, 1.13]) rod(body, steel, [sign * 0.68, -0.79, z], [x, -1.62, z], 0.069)
    egg(sign < 0 ? red : white, x, 0.16, 0.4, 0.094, 0.084, 0.23)
  }
  for (const z of [4.4, 4.82]) {
    const y = 0.19 + (z - 1.12) * 0.11
    rod(body, black, [0, y, z], [0, y + 0.024, z + 0.21], 0.768 - (z - 1.12) * 0.095, 10, 0.742 - (z - 1.12) * 0.095)
  }
  cylinder(body, steel, 0, 1.44, 0.22, 0.142, 1.13)
  cylinder(body, black, 0, 1.91, 0.22, 0.39, 0.2)
  egg(rescue, 0, 2.028, 0.22, 0.37, 0.175, 0.37)
  rod(body, steel, [-0.39, 0.84, 6.66], [0.27, 0.84, 6.66], 0.12)
  egg(red, 0, 2.35, 7.14, 0.16, 0.15, 0.144)
  batch(body)
  blades(body, 6.68, time)
  blades(body, 1.19, time, true)
  body.scale.setScalar(1.24)
  return { body, red }
}

function searchLight(group) {
  const geo = new T.CylinderGeometry(0.18, 4.6, 1, 22, 2, true)
  geo.translate(0, -0.5, 0)
  const mat = new T.ShaderMaterial({
    uniforms: { brightness: { value: 1 } },
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    vertexShader: `
      varying float height;
      varying vec3 N,V;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        N=normalMatrix*normal;
        V=-p.xyz;
        height=uv.y;
        gl_Position=projectionMatrix*p;
      }
    `,
    fragmentShader: `
      varying float height;
      varying vec3 N,V;
      uniform float brightness;
      void main(){
        float light=clamp(dot(normalize(N),normalize(V)),0.,1.);
        float a=pow(light,.68)*(.07+.38*pow(height,5.))*brightness;
        gl_FragColor=vec4(.78,.92,1.,a);
        #include <colorspace_fragment>
      }
    `,
  })
  const o = mesh(group, geo, mat)
  o.layers.set(3)
  return o
}

export class ChaseFlight {
  constructor(group, course, tunnel, ocean) {
    const { body, red } = aircraft(ocean.uniforms.time)
    this.body = body
    this.red = red
    this.course = course
    this.tunnel = tunnel
    this.beam = searchLight(group)
    this.spot = ocean.uniforms.spot.value
    this.down = new T.Vector3(0, -1, 0)
    this.light = new T.Vector3()
    this.at = {}
    this.position = body.position
    group.add(body)
  }
  update(t, b) {
    const { course, tunnel, body, position, beam, spot } = this
    // Hold beside the grid, run a parallel line along the course, then
    // climb clear of the covered channel. The racer can outrun this camera.
    const u = t - 2.7
    const d = 72 + 15 * t + 21.5 * (u + Math.sqrt(u * u + 2)) + 68 * (1 - Math.cos(t * 0.185))
    const lateral = 14 * Math.sin(t * 0.42 + 1.18) + 4 * Math.cos(0.73 * t + 0.91)
    const p = course.at(d, lateral, this.at)
    const lift = tunnel ? clamp((245 - Math.abs(distanceAlong(d, tunnel, course.length))) / 115) : 0
    const height =
      13.4 + Math.cos(t * 0.68 - 1.7) * 1.48 + Math.sin(t * 0.15) * 1.27 + 23 * lift * lift * (3 - 2 * lift)
    position.set(p.x, height, p.z)
    const visible = (p.x - b.x) ** 2 + (p.z - b.z) ** 2 < 485 ** 2
    body.visible = visible
    beam.visible = visible && lift < 0.64
    spot.z = beam.visible ? 1 - clamp(lift * 1.6) : 0
    if (!visible) return
    const yaw = p.heading - 0.25 * Math.sin(t * 0.42 + 1.18) + 0.76 * clamp(1 - t * 0.32)
    const bank = clamp(p.curve * 22 - 0.096 * Math.sin(0.42 * t), -0.41, 0.41)
    body.rotation.set(-0.093 + 0.036 * Math.cos(t * 0.68), -yaw, -bank, 'YXZ')
    this.red.color.set(Math.sin(t * 7.3) > 0.66 ? 0xffb791 : 0xe31204)
    if (!beam.visible) return
    beam.position.set(0, -1.16, -2.51).multiplyScalar(1.24).applyQuaternion(body.quaternion).add(position)
    const target = course.at(d - 5, lateral * 0.59 + Math.cos(t * 0.83) * 6, this.at)
    spot.set(target.x, target.z, spot.z)
    this.light.set(target.x, 0, target.z).sub(beam.position)
    beam.scale.y = this.light.length()
    beam.quaternion.setFromUnitVectors(this.down, this.light.normalize())
    beam.material.uniforms.brightness.value = spot.z
  }
}
