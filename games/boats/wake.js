import * as T from 'three'
import { waveGLSL } from './waves.js'
import { trailSize, stern, wakeWidth } from './wash.js'
import { clamp, randomSource } from './catalog.js'
import { mesh } from './mesh.js'

// Disturbed water is left at world-space positions. Re-project the ribbon
// onto the current wave field instead of towing a static triangle around.
const wakeVertex = /*glsl*/ `
  uniform float time,chop;
  varying vec2 coord;
  varying vec3 state;
  attribute vec3 flow;
  ${waveGLSL}
  void main(){
    vec3 p=position;
    coord=uv;
    state=flow;
    p.y=wavesAt(p.xz,time).x*chop+.073+.26*exp(-abs(abs(uv.x)-.69)*13.)*flow.y*max(0.,1.-flow.x*.4);
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
  }`
const wakeFragment = /*glsl*/ `
  uniform sampler2D noiseMap,foamMap;
  uniform float time,dusk;
  varying vec2 coord;
  varying vec3 state;
  void main(){
    float age=state.x;
    vec2 uv=coord;
    vec4 a=texture2D(noiseMap,uv*vec2(.9,.05)+vec2(0.,time*.042));
    vec4 b=texture2D(noiseMap,uv*vec2(1.8,.11)+a.xy*.059-time*.024);
    vec4 c=texture2D(noiseMap,uv*vec2(5.2,.27)+a.yx*.094);
    float x=abs(uv.x+(a.b-.5)*.16+.12*(b.b-.5));
    float eddy=abs(x-.697-.046*(b.a-.57));
    float ridge=(1.-smoothstep(.012,.218,eddy))+.22*(1.-smoothstep(.036,.095,abs(x-.885)));
    float mesh=texture2D(foamMap,uv*vec2(1.48,.165)+.28*b.xy+vec2(0.,.19*time)).r;
    float foam=.28*a.b+.33*b.b+.27*c.a+.65*mesh;
    float strands=smoothstep(.48,1.17,foam+.16*ridge-.15*age);
    float water=(1.-smoothstep(.23,.96,x))*.59*exp(-age*.89);
    float wash=clamp(ridge*(.17+strands)+water*(.34+strands),0.,1.)*exp(-.48*age);
    float jet=(1.-smoothstep(.087,.35,abs(x-.245)))*exp(-age*3.33);
    vec3 col=mix(vec3(.022,.41,.61),vec3(.97,1.,1.),clamp(strands+.41*jet,0.,1.));
    col*=mix(vec3(1.),vec3(.74,.78,1.),dusk);
    col+=vec3(.23,.9,.97)*jet*state.z;
    float strength=clamp(wash+jet*.48,0.,.92)*state.y*(1.-smoothstep(2.15,3.22,age));
    gl_FragColor=vec4(col,strength);
    #include <colorspace_fragment>
  }`

const sprayVertex = /*glsl*/ `
  uniform float size;
  attribute vec3 motion;
  varying float fade;
  varying float mist;
  varying float seed;
  void main(){
    vec4 mv=modelViewMatrix*vec4(position,1.);
    gl_Position=projectionMatrix*mv;
    gl_PointSize=clamp(motion.x*size/max(1.,-mv.z),1.2,168.);
    fade=motion.y*smoothstep(1.,3.8,-mv.z);
    mist=step(.19,motion.x);
    seed=motion.z;
  }`
const sprayFragment = /*glsl*/ `
  uniform sampler2D mistMap;
  uniform float dusk;
  varying float fade;
  varying float seed;
  varying float mist;
  void main(){
    vec2 p=gl_PointCoord-.5;
    float r=dot(p,p)*4.;
    if(r>1.) discard;
    vec2 uv=gl_PointCoord;
    if(seed>.5)uv.x=1.-uv.x;
    float cloud=texture2D(mistMap,vec2(uv.x,1.-uv.y)).r;
    float alpha=(1.-smoothstep(.11,1.,r))*fade*mix(.92,cloud*.74,mist);
    gl_FragColor=vec4(mix(vec3(.94,.99,1.),vec3(.66,.79,1.),dusk),alpha);
    #include <colorspace_fragment>
  }`

const jetVertex = /*glsl*/ `
  varying vec2 v;
  uniform float time;
  void main(){
    v=uv;
    vec3 p=position;
    p.xy*=1.+.068*sin(time*42.+p.z*12.);
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
  }`
const jetFragment = /*glsl*/ `
  varying vec2 v;
  uniform sampler2D noiseMap;
  uniform float time;
  void main(){
    vec4 n=texture2D(noiseMap,vec2(v.x,v.y-time*2.6)*.4);
    float d=1.-v.y;
    float alpha=pow(max(.0,1.-d+.27*(n.b-.5)),1.68);
    gl_FragColor=vec4(mix(vec3(.015,.48,1.),vec3(.89,1.,1.),pow(alpha,3.)),alpha);
    #include <colorspace_fragment>
  }`

const sections = trailSize + 1,
  cross = 7,
  perBoat = sections * cross,
  maxDrops = 4800
const attr = (n, k) => new T.BufferAttribute(new Float32Array(n * k), k).setUsage(T.DynamicDrawUsage)
function effect(shader, frag, uniforms, extra = {}) {
  return new T.ShaderMaterial({
    uniforms,
    vertexShader: shader,
    fragmentShader: frag,
    depthWrite: false,
    transparent: true,
    ...extra,
  })
}
export class Wake {
  constructor(group, boats, models, ocean, assets) {
    this.boats = boats
    this.rng = randomSource(2877)
    this.airtime = boats.map(() => 0)
    this.drops = new Float32Array(maxDrops * 10)
    this.start = 0
    this.time = { value: 0 }
    this.size = { value: 640 }
    const uniforms = {
      mistMap: { value: assets.splash },
      foamMap: { value: assets.foam },
      time: this.time,
      noiseMap: ocean.uniforms.capillary,
      dusk: ocean.uniforms.dusk,
      chop: ocean.uniforms.chop,
      size: this.size,
    }
    const n = perBoat * boats.length
    const surface = new T.BufferGeometry(),
      idx = []
    this.pos = attr(n, 3)
    this.flow = attr(n, 3)
    this.uv = attr(n, 2)
    surface.setAttribute('position', this.pos)
    surface.setAttribute('uv', this.uv)
    surface.setAttribute('flow', this.flow)
    for (let m = 0; m < boats.length; m++)
      for (let j = 1; j < sections; j++)
        for (let i = 1; i < cross; i++) {
          const k = m * perBoat + j * cross + i
          idx.push(k - cross - 1, k - 1, k, k, k - cross, k - cross - 1)
        }
    surface.setIndex(idx)
    const ribbon = mesh(
      group,
      surface,
      effect(wakeVertex, wakeFragment, uniforms, { side: T.DoubleSide, forceSinglePass: true }),
    )
    ribbon.layers.set(3)
    ribbon.renderOrder = 2
    ribbon.frustumCulled = false
    this.spray = new T.BufferGeometry()
    this.xyz = attr(maxDrops, 3)
    this.motion = attr(maxDrops, 3)
    this.spray.setAttribute('position', this.xyz)
    this.spray.setAttribute('motion', this.motion)
    const points = new T.Points(this.spray, effect(sprayVertex, sprayFragment, uniforms))
    points.frustumCulled = false
    points.renderOrder = 4
    points.layers.set(3)
    group.add(points)
    const jet = effect(jetVertex, jetFragment, uniforms, {
      blending: T.AdditiveBlending,
      side: T.DoubleSide,
      forceSinglePass: true,
    })
    const cone = new T.CylinderGeometry(0.35, 0.024, 1, 13, 3, true)
    cone.rotateX(-Math.PI * 0.5)
    cone.translate(0, 0, 0.5)
    this.jets = models.map((o) =>
      o.userData.nozzles.map((x) => {
        const m = mesh(o, cone, jet, x, 0.38, o.userData.stern + 0.67)
        m.layers.set(3)
        m.renderOrder = 3
        return m
      }),
    )
  }
  addDrop(x, y, z, u, v, w, size, alpha, life) {
    const a = this.drops,
      i = (this.start++ % maxDrops) * 10
    a[i] = x
    a[i + 1] = y
    a[i + 2] = z
    a[i + 3] = u
    a[i + 4] = v
    a[i + 5] = w
    a[i + 6] = size
    a[i + 7] = alpha
    a[i + 8] = life
    a[i + 9] = this.rng()
  }
  mist(b, amount, burst) {
    const rnd = this.rng,
      sin = Math.sin(b.travel),
      cos = Math.cos(b.travel)
    const v = clamp(b.v / 62, 0, 1.32)
    for (let i = 0; i < amount; i++) {
      const dir = rnd() > 0.5 ? 1 : -1
      const side = (b.build.id === 1 ? 1.25 : 1.6) * dir
      const forward = burst ? rnd() * 7 - 3.5 : -3.8 + Math.pow(rnd(), 1.3) * 5.65
      const height = burst ? b.y + 0.23 : b.y + 0.16 + rnd() * 0.35
      const long = b.v * (burst ? 0.23 : 0.56 + rnd() * 0.29)
      const lat = (burst ? 3 + rnd() * 14 : (3 + rnd() * 6.5) * v * (1 + dir * b.rate * 0.34)) * dir
      const up = burst ? 4 + rnd() * 12 : (1.7 + rnd() * 5.04) * v
      const cloud = rnd() > 0.56
      this.addDrop(
        b.x + sin * forward + cos * side,
        height,
        b.z - cos * forward + sin * side,
        sin * long + cos * lat,
        up,
        -cos * long + sin * lat,
        cloud ? 0.68 + rnd() * 1.47 : 0.017 + rnd() * 0.063,
        cloud ? 0.27 + rnd() * 0.28 : 0.82,
        rnd() * 0.22 + (burst ? 0.52 : 0.23),
      )
    }
  }
  update(t, dt, height, quality = 0) {
    this.time.value = t
    this.size.value = height * 0.88
    const player = this.boats.at(-1)
    for (const b of this.boats) {
      const distance = Math.hypot(b.x - player.x, b.z - player.z)
      const history = b.trail,
        current = stern(b, t),
        power = current.power
      for (const jet of this.jets[b.id]) {
        jet.visible = b.boost
        jet.scale.z = 3.6 + 0.63 * Math.sin(t * 53) + 0.47 * Math.cos(t * 90)
        jet.rotation.x = -b.pitch - 0.056
      }
      if (this.airtime[b.id] > 0.19 && !b.air && distance < 88 && !b.reset) this.mist(b, b.player ? 340 : 133, true)
      this.airtime[b.id] = b.air
      let tail = current
      for (let j = 0; j < sections; j++) {
        const a = j === 0 ? current : history[j - 1]
        if (a) tail = a
        const age = Math.max(0, t - tail.time)
        const width = wakeWidth(b.build.id, age, current.path - tail.path)
        const start = b.id * perBoat + j * cross
        for (let m = 0; m < cross; m++) {
          const x = (m / (cross - 1)) * 2 - 1,
            k = start + m
          this.pos.setXYZ(k, tail.x + tail.c * x * width, 0, tail.z + tail.s * x * width)
          this.uv.setXY(k, x, tail.path)
          this.flow.setXYZ(k, age, a ? tail.power : 0, tail.boost)
        }
      }
      if (power > 0.08 && distance < 210 && dt > 0) {
        const count = (b.player ? 1740 : distance < 62 ? 699 : 230) * (1 + b.wash * 0.68)
        this.mist(b, Math.floor(count * power * dt * (quality === 2 ? 0.54 : 1) + this.rng()), false)
      }
    }
    this.uv.needsUpdate = this.pos.needsUpdate = this.flow.needsUpdate = true
    const a = this.drops
    let j = 0
    for (let i = 0; i < a.length; i += 10) {
      if (a[i + 8] <= 0) continue
      a[i] += a[i + 3] * dt
      a[i + 1] += a[i + 4] * dt - 10 * dt * dt
      a[i + 2] += a[i + 5] * dt
      a[i + 4] -= 20 * dt
      a[i + 8] -= dt
      this.xyz.setXYZ(j, a[i], a[i + 1], a[i + 2])
      this.motion.setXYZ(j, a[i + 6], a[i + 7] * clamp(a[i + 8] * 4), a[i + 9])
      j++
    }
    this.spray.setDrawRange(0, j)
    this.xyz.needsUpdate = this.motion.needsUpdate = true
  }
}
