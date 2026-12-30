import * as T from 'three'
import { waveGLSL } from './waves.js'
import { trailSize, stern, wakeWidth } from './wash.js'
import { clamp, randomSource } from './catalog.js'
import { ImpactWaves } from './impact.js'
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
    float ridge=(1.-smoothstep(.012,.238,eddy))+.26*(1.-smoothstep(.036,.105,abs(x-.885)));
    float mesh=texture2D(foamMap,uv*vec2(1.48,.165)+.28*b.xy+vec2(0.,.19*time)).r;
    float foam=.28*a.b+.33*b.b+.27*c.a+.65*mesh;
    float strands=smoothstep(.47,1.07,foam+.2*ridge-.113*age);
    float water=(1.-smoothstep(.22,.91,x))*.81*exp(-age*1.49);
    float wash=clamp(ridge*(.23+strands)+water*(.21+strands),0.,1.)*exp(-.31*age);
    float jet=(1.-smoothstep(.074,.35,abs(x-.265)))*exp(-age*2.75);
    vec3 col=mix(vec3(.03,.44,.64),vec3(.95,1.,1.),clamp(strands+.37*jet,0.,1.));
    col*=mix(vec3(1.),vec3(.65,.76,.98),dusk);
    col+=vec3(.20,1.,1.4)*jet*state.z;
    float strength=clamp(wash+jet*.6,0.,.96)*state.y*(1.-smoothstep(1.92,3.19,age));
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
    if(abs(seed)>.5)uv.x=1.-uv.x;
    float cloud=texture2D(mistMap,vec2(uv.x,1.-uv.y)).r;
    float alpha=(1.-smoothstep(.11,1.,r))*fade*mix(.92,cloud*.74,mist);
    vec3 light=mix(vec3(.94,.99,1.),vec3(.66,.79,1.),dusk);
    if(seed<0.) light=mix(vec3(.01,.87,1.),vec3(.82,1.,1.),1.-smoothstep(.01,.35,r));
    gl_FragColor=vec4(light,alpha);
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
    float flow=v.y*1.21+time*2.7;
    vec4 n=texture2D(noiseMap,vec2(v.x,flow));
    vec4 m=texture2D(noiseMap,vec2(v.x*3.,flow*.43+n.r*.13));
    float heat=clamp(v.y + .34*(n.b-.4)+.3*(m.a-.6),0.,1.);
    float alpha=heat*smoothstep(.04,.63,v.y)*(.38+.62*heat);
    gl_FragColor=vec4(mix(vec3(.012,.45,1.),vec3(.88,1.,1.),pow(heat,3.)),alpha);
    #include <colorspace_fragment>
  }`

const sections = trailSize + 1,
  cross = 7,
  perBoat = sections * cross,
  maxDrops = 4800,
  maxBoats = 12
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
  constructor(group, ocean, assets) {
    // Reserve one field of ribbons. The player can change the opponent
    // count in the marina while these buffers are being prepared.
    this.airtime = new Float32Array(maxBoats)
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
      cascades: ocean.uniforms.cascades,
      size: this.size,
    }
    this.impacts = new ImpactWaves(group, uniforms)
    const n = perBoat * maxBoats
    const surface = new T.BufferGeometry(),
      idx = []
    this.surface = surface
    this.current = Array.from({ length: maxBoats }, () => ({}))
    this.pos = attr(n, 3)
    this.flow = attr(n, 3)
    this.uv = attr(n, 2)
    surface.setAttribute('position', this.pos)
    surface.setAttribute('uv', this.uv)
    surface.setAttribute('flow', this.flow)
    for (let m = 0; m < maxBoats; m++)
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
    this.exhaust = mesh(group, cone, jet)
    this.exhaust.layers.set(3)
    this.exhaust.renderOrder = 3
  }
  attach(boats, models) {
    this.reset(boats)
    this.exhaust.removeFromParent()
    this.jets = models.map((o) =>
      o.userData.nozzles.map((x) => {
        const m = this.exhaust.clone()
        m.position.set(x, o.userData.nozzles.length === 1 ? 0.22 : 0.354, o.userData.stern + 0.67)
        o.add(m)
        return m
      }),
    )
  }
  reset(boats) {
    this.boats = boats
    this.rng = randomSource(2877)
    this.impacts.reset()
    this.airtime.fill(0)
    this.drops.fill(0)
    this.start = 0
  }
  // A short cyan burst marks an actual pickup. Advect it with the hull
  // for a moment so the player can see it at racing speed.
  collect(b, x, z) {
    const sin = Math.sin(b.travel),
      cos = Math.cos(b.travel)
    for (let i = 0; i < 86; i++) {
      const angle = this.rng() * Math.PI * 2,
        speed = 5 + this.rng() * 11
      const long = b.v * (0.47 + 0.38 * this.rng())
      this.addDrop(
        x,
        2.5 + this.rng() * 2.2,
        z,
        sin * long + Math.cos(angle) * speed,
        this.rng() * 9 - 1.5,
        -cos * long + Math.sin(angle) * speed,
        0.041 + this.rng() * 0.135,
        0.97,
        0.29 + this.rng() * 0.29,
        true,
      )
    }
  }
  addDrop(x, y, z, u, v, w, size, alpha, life, cyan = false) {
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
    a[i + 9] = this.rng() * (cyan ? -1 : 1)
  }
  // A loaded pump pushes a short fan of water out of each nozzle even
  // before the boat is moving fast enough to leave a planing wake.
  jetWash(b, power, dt) {
    if (power < 0.06) return
    const rnd = this.rng
    const sin = Math.sin(b.yaw),
      cos = Math.cos(b.yaw)
    for (const jet of this.jets[b.id]) {
      const { x, y, z } = jet.position
      const count = Math.floor((b.player ? 274 : 116) * power * dt + rnd())
      for (let i = 0; i < count; i++) {
        const out = power * (4.6 + rnd() * 8.2) - b.v * 0.61
        const cross = (rnd() - 0.5) * (2.5 + 3 * power)
        const side = x + (rnd() - 0.5) * 0.48
        this.addDrop(
          b.x - sin * z + cos * side,
          b.y + y - b.pitch * z + b.roll * side,
          b.z + cos * z + sin * side,
          -sin * out + cos * cross,
          0.4 + rnd() * 2.62 * power,
          cos * out + sin * cross,
          rnd() > 0.28 ? 0.51 + rnd() * 1.28 : 0.018 + rnd() * 0.063,
          0.41 + rnd() * 0.49,
          0.29 + rnd() * 0.15,
        )
      }
    }
  }
  mist(b, amount, burst) {
    const rnd = this.rng,
      sin = Math.sin(b.travel),
      cos = Math.cos(b.travel)
    const v = clamp(b.v / 62, 0, 1.4)
    const turn = clamp(0.48 * b.rate + 1.97 * b.skid, -1, 1)
    for (let i = 0; i < amount; i++) {
      // The outside chine throws a taller, wider plume while carving.
      const dir = rnd() > 0.5 + turn * 0.18 ? 1 : -1
      const outside = Math.max(0, -dir * turn)
      const side = (b.build.id === 1 ? 1.25 : 1.64) * dir
      const forward = burst ? rnd() * 7 - 3.5 : -3.8 + Math.pow(rnd(), 1.42) * 5.65
      const height = burst ? b.y + 0.26 : b.y + 0.17 + rnd() * 0.39
      const long = b.v * (burst ? 0.36 + rnd() * 0.52 : 0.54 + rnd() * 0.32)
      const lat = (burst ? 4 + rnd() * 15 : (3.4 + rnd() * 6.1) * v * (1 + outside * 0.69)) * dir
      const up = burst ? 4 + rnd() * 13 : (1.4 + rnd() * 5.68) * v * (1 + outside * 0.63)
      const cloud = rnd() > 0.47
      this.addDrop(
        b.x + sin * forward + cos * side,
        height,
        b.z - cos * forward + sin * side,
        sin * long + cos * lat,
        up,
        -cos * long + sin * lat,
        cloud ? 0.62 + rnd() * (1.67 + outside * 0.8) : 0.014 + rnd() * 0.066,
        cloud ? 0.32 + rnd() * 0.34 : 0.84,
        rnd() * 0.22 + (burst ? 0.52 : 0.23),
      )
    }
  }
  update(t, dt, height, quality = 0) {
    this.time.value = t
    this.size.value = height * 0.88
    const player = this.boats.at(-1)
    this.impacts.update(t)
    let visible = 0
    for (const b of this.boats) {
      const distance = Math.sqrt((b.x - player.x) ** 2 + (b.z - player.z) ** 2)
      const history = b.trail,
        current = stern(b, t, this.current[b.id]),
        power = current.power
      for (const jet of this.jets[b.id]) {
        jet.visible = b.burn > 0.035 && distance < 240
        if (!jet.visible) continue
        const flicker = 0.31 * Math.sin(t * 52 + b.id) + 0.19 * Math.cos(t * 71)
        jet.scale.set(0.55 + 0.56 * b.burn, 0.55 + 0.56 * b.burn, (4.24 + flicker) * b.burn)
        jet.rotation.x = -b.pitch - 0.056
        jet.rotation.y = b.steer * 0.13
      }
      if (t < 1.1 && dt > 0 && !b.air && !b.ramp && distance < 65) {
        this.jetWash(b, t < 0 ? b.spool : b.launch, dt)
      }
      if (this.airtime[b.id] > 0.19 && !b.air && !b.ramp && distance < 124 && !b.reset) {
        this.impacts.add(b, t)
        this.mist(b, b.player ? 390 : 137, true)
      }
      this.airtime[b.id] = b.air
      if (distance > 315 || !history.length || t <= 0) continue
      const base = visible++ * perBoat
      let tail = current
      for (let j = 0; j < sections; j++) {
        const a = j === 0 ? current : history[j - 1]
        if (a) tail = a
        const age = Math.max(0, t - tail.time)
        const width = wakeWidth(b.build.id, age, current.path - tail.path)
        const start = base + j * cross
        for (let m = 0; m < cross; m++) {
          const x = (m / (cross - 1)) * 2 - 1,
            k = start + m
          this.pos.setXYZ(k, tail.x + tail.c * x * width, 0, tail.z + tail.s * x * width)
          this.uv.setXY(k, x, tail.path)
          this.flow.setXYZ(k, age, a ? tail.power : 0, tail.boost)
        }
      }
      if (power > 0.08 && distance < 210 && dt > 0) {
        const count =
          (b.player ? 2050 : distance < 62 ? 699 : 230) *
          (1 + b.wash * 0.55 + Math.abs(b.skid) * 1.23 + b.wake * 0.63)
        this.mist(b, Math.floor(count * power * dt * (quality === 2 ? 0.54 : 1) + this.rng()), false)
      }
    }
    this.surface.setDrawRange(0, visible * (sections - 1) * (cross - 1) * 6)
    upload(this.uv, visible * perBoat)
    upload(this.pos, visible * perBoat)
    upload(this.flow, visible * perBoat)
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
    upload(this.xyz, j)
    upload(this.motion, j)
  }
}

// Only transfer the active prefix. A small field of distant boats has no
// need to upload the full worst-case spray and ribbon buffers every frame.
function upload(attr, count) {
  if (!count) return
  attr.clearUpdateRanges()
  attr.addUpdateRange(0, count * attr.itemSize)
  attr.needsUpdate = true
}
