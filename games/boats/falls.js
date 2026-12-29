import * as T from 'three'
import { mesh } from './mesh.js'
import { randomSource } from './catalog.js'

const cascadeVertex = /* glsl */ `
  uniform float time;
  varying vec2 v;
  void main(){
    v=uv;
    vec3 p=position;
    float drop=1.-v.y;
    float swing=sin(v.x*21.3+.8*time)*.52+sin(v.x*48.-1.63*time)*.29;
    p.x*=.57+.51*drop+.051*swing;
    p.x+=swing*(.44+.74*drop);
    p.z+=-14.8+14.8*sqrt(drop)+swing*.7+sin(v.x*35.+time*5.)*.24;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
  }
`
const cascadeFragment = /* glsl */ `
  varying vec2 v;
  uniform sampler2D foamMap, noiseMap;
  uniform float time;
  void main(){
    float down=sqrt(max(0.,1.-v.y));
    vec2 flow=vec2(v.x,down);
    vec2 wind=texture2D(noiseMap,flow*vec2(.29,.46)-vec2(.027,.13)*time).rg-.5;
    vec2 p=vec2(v.x+.048*wind.r,down-time*.30);
    float thread=texture2D(foamMap,p*vec2(.9,.34)).r;
    vec4 spray=texture2D(noiseMap,p*vec2(2.4,.84)+wind*.099-vec2(0.,time*.07));
    float mist=texture2D(foamMap,p*vec2(1.8,.76)+spray.rg*.1).r;
    float streak=texture2D(noiseMap,vec2(v.x*.31,down*.035+.012*time)).b;
    float strands=streak*.51+thread*.54+mist*.32+spray.a*.28;
    float edge=abs(v.x-.5);
    float curtain=1.-smoothstep(.19,.49,edge-.18*(strands-.65)-wind.x*.14);
    float alpha=curtain*(.32+.67*smoothstep(.38,1.04,strands))*(1.-smoothstep(.89,1.,v.y));
    vec3 water=mix(vec3(.13,.37,.43),vec3(.95,1.,1.),smoothstep(.32,1.15,strands+.16*down));
    gl_FragColor=vec4(water,alpha);
    #include <colorspace_fragment>
  }
`
const mistVertex = /* glsl */ `
  uniform float time, screen;
  attribute vec3 flow;
  varying float opacity;
  void main(){
    float a=fract(flow.x+time*flow.y);
    vec3 p=position;
    p.y+=a*(4.+flow.z*6.);
    p.x+=sin(9.*flow.x+time*.87)*a*3.;
    p.z+=a*4.;
    vec4 view=modelViewMatrix*vec4(p,1.);
    gl_Position=projectionMatrix*view;
    gl_PointSize=min(256.,(5.+9.*a)*screen/max(1.,-view.z));
    opacity=(1.-smoothstep(.2,.98,a))*.53*smoothstep(0.,.18,a);
  }
`
const mistFragment = /* glsl */ `
  uniform sampler2D mistMap;
  varying float opacity;
  void main(){
    vec2 p=gl_PointCoord-.5;
    float cloud=texture2D(mistMap,gl_PointCoord).r;
    float a=(1.-smoothstep(.01,.25,dot(p,p)))*opacity*(.2+.9*cloud);
    gl_FragColor=vec4(.82,.97,1.,a);
    #include <colorspace_fragment>
  }
`

export function falls(group, course, assets, ocean) {
  const points = course.cascades
  if (!points) return
  const screen = { value: 720 }
  const uniforms = {
    time: ocean.uniforms.time,
    noiseMap: ocean.uniforms.capillary,
    foamMap: { value: assets.foam },
    mistMap: { value: assets.splash },
    screen,
  }
  const material = new T.ShaderMaterial({
    uniforms,
    vertexShader: cascadeVertex,
    fragmentShader: cascadeFragment,
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    forceSinglePass: true,
  })
  const spray = new T.ShaderMaterial({
    uniforms,
    vertexShader: mistVertex,
    fragmentShader: mistFragment,
    transparent: true,
    depthWrite: false,
  })
  const rng = randomSource(3126)
  const curtains = new T.Group()
  group.add(curtains)
  for (const [i, at] of points.entries()) {
    const root = new T.Group()
    root.rotation.y = -at.heading
    root.position.set(at.x, 0, at.z)
    curtains.add(root)
    for (let j = 0; j < 2; j++) {
      const w = (i ? 15 : 11) * (j ? 0.45 : 1)
      const fall = mesh(root, new T.PlaneGeometry(w, 57, 24, 18), material, (i ? 1 : -1) * j * 9.4, 26, -j * 3.3)
      fall.geometry.computeBoundingSphere()
      fall.geometry.boundingSphere.radius += 16
    }
    const pos = [],
      motion = []
    for (let n = 0; n < 86; n++) {
      pos.push((rng() - 0.5) * 19, -1 + rng() * 2.1, (rng() - 0.5) * 10)
      motion.push(rng(), 0.35 + rng() * 0.51, rng())
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
    geo.setAttribute('flow', new T.Float32BufferAttribute(motion, 3))
    const clouds = new T.Points(geo, spray)
    clouds.renderOrder = 3
    clouds.layers.set(3)
    geo.computeBoundingSphere()
    geo.boundingSphere.radius += 16
    root.add(clouds)
  }
  return (b, height) => {
    screen.value = height * 0.83
    curtains.visible = (b.x - course.arch.x) ** 2 + (b.z - course.arch.z) ** 2 < 474 ** 2
  }
}
