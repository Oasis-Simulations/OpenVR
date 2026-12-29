import * as T from 'three'
import { randomSource, TAU } from './catalog.js'
import { mesh } from './mesh.js'

// A handful of small flocks share one indexed mesh. Wing tips flex behind
// the shoulder stroke, and the flock climbs clear of an approaching boat.
const vertex = /* glsl */ `
  uniform vec2 racer;
  uniform float clockTime;
  attribute vec4 orbit;
  attribute vec3 flight;
  varying vec3 plumage;
  void main(){
    vec3 p=position;
    float t=clockTime;
    float phase=flight.x+t*flight.y;
    vec2 dir=vec2(cos(phase),sin(phase));
    vec2 center=orbit.xy+dir*orbit.z;
    float startled=1.-smoothstep(10.,64.,length(racer-center));
    float stroke=t*16.+flight.z*8.;
    float power=max(startled,smoothstep(-.25,.66,sin(t*1.86+flight.z)));
    float reach=abs(p.x);
    float flap=.13+.29*power*sin(stroke) + max(0.,reach-.72)*(.46*power*sin(stroke-.86)-.31);
    p.y+=sin(flap)*reach;
    p.x*=cos(flap);
    float bank=sign(flight.y)*.32+.16*sin(phase*3.);
    p.xy=mat2(cos(bank),sin(bank),-sin(bank),cos(bank))*p.xy;
    p*=.83+.15*sin(flight.z);
    p.xz=center+dir*p.x+vec2(dir.y,-dir.x)*p.z*sign(flight.y);
    p.y+=orbit.w+sin(phase*2.)*1.1+startled*8.;
    plumage=mix(vec3(.85,.88,.91),vec3(.018,.031,.049),smoothstep(.93,1.24,reach));
    if(position.z<-.43)plumage=vec3(1.,.42,.019);
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
  }
`
const fragment = /* glsl */ `
  varying vec3 plumage;
  void main(){
    gl_FragColor=vec4(plumage*(gl_FrontFacing?1.:.7),1.);
    #include <colorspace_fragment>
  }
`
export function gulls(group, course, clockTime) {
  const points = [0, 0.07, -0.59, 0, 0.16, -0.21, 0, -0.095, -0.09, 0, 0.025, 0.43, -0.14, 0, -0.09, 0.14, 0, -0.09]
  const cells = [0, 1, 4, 0, 5, 1, 0, 2, 5, 0, 4, 2, 1, 3, 4, 1, 5, 3, 2, 3, 5, 2, 4, 3]
  for (const s of [-1, 1]) {
    const n = points.length / 3
    points.push(
      0.08 * s,
      0.05,
      -0.15,
      0.62 * s,
      0.15,
      -0.21,
      1.18 * s,
      0.105,
      0.023,
      1.52 * s,
      0.03,
      0.22,
      1.09 * s,
      0.085,
      0.21,
      0.64 * s,
      0.118,
      0.114,
      0.07 * s,
      0.03,
      0.17,
      0.18 * s,
      0.032,
      0.49,
    )
    const wing = [0, 1, 5, 1, 2, 5, 2, 4, 5, 2, 3, 4, 5, 6, 0]
    for (const k of s < 0 ? wing.reverse() : wing) cells.push(k + n)
    cells.push(3, n + 7, n + 6)
  }
  const geo = new T.InstancedBufferGeometry()
  geo.setIndex(cells)
  geo.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  const orbit = [],
    flight = [],
    random = randomSource(804)
  for (const f of [0.106, 0.378, 0.64, 0.94]) {
    const p = course.at(f * course.length)
    const dir = random() > 0.5 ? 1 : -1,
      phase = random() * TAU
    for (let i = 0; i < 7; i++) {
      orbit.push(p.x + (random() - 0.5) * 9, p.z + (random() - 0.5) * 9, 15 + 8 * random(), 4.3 + random() * 6)
      flight.push(phase + i * 0.28, dir * (0.46 + random() * 0.082), random() * TAU)
    }
  }
  geo.setAttribute('orbit', new T.InstancedBufferAttribute(new Float32Array(orbit), 4))
  geo.setAttribute('flight', new T.InstancedBufferAttribute(new Float32Array(flight), 3))
  geo.instanceCount = flight.length / 3
  const racer = { value: new T.Vector2() }
  const material = new T.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    side: T.DoubleSide,
    uniforms: { clockTime, racer },
  })
  const birds = mesh(group, geo, material)
  birds.frustumCulled = false
  return (b) => racer.value.set(b.x, b.z)
}
