import * as T from 'three'
import { geometry } from './mesh.js'
import { waveGLSL } from './waves.js'
import { randomSource, TAU, clamp } from './catalog.js'

// A seamless tile of short wind waves. Integer spatial frequencies make
// all four borders periodic, including the slopes used for reflection.
function capillaries() {
  const n = 256,
    count = n * n,
    rng = randomSource(37181)
  const field = new Float32Array(count),
    cos = new Float32Array(n)
  for (let i = 0; i < n; i++) cos[i] = Math.cos((i * TAU) / n)
  for (let j = 0; j < 125; j++) {
    const f = 2.7 * Math.pow(26, rng()),
      a = (rng() - 0.5) * 2.9 + 0.68
    const u = Math.round(f * Math.cos(a)),
      v = Math.round(f * Math.sin(a))
    const phase = (rng() * n) | 0,
      g = (0.6 + 0.42 * rng()) / Math.pow(f, 1.17)
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) field[y * n + x] += cos[(x * u + y * v + phase) & 255] * g
    }
  }
  const pixels = new Uint8Array(count * 4)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = y * n + x
      const l = field[y * n + ((x - 1) & 255)],
        r = field[y * n + ((x + 1) & 255)]
      const b = field[((y - 1) & 255) * n + x],
        t = field[((y + 1) & 255) * n + x]
      pixels[4 * i] = clamp(0.5 + (r - l) * 0.86) * 255
      pixels[4 * i + 1] = clamp(0.5 + (t - b) * 0.86) * 255
      pixels[4 * i + 2] = clamp(0.5 + field[i] * 0.245) * 255
      pixels[4 * i + 3] = clamp(0.46 + (t + b + l + r - 4 * field[i]) * 1.55) * 255
    }
  const tex = new T.DataTexture(pixels, n, n)
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.magFilter = T.LinearFilter
  tex.generateMipmaps = true
  tex.needsUpdate = true
  return tex
}

// Bake an approximate water-depth field once per race. Share the exact
// waterline of the beach meshes, even on a circuit drawn in the builder.
function depthMap(coasts, bounds) {
  const e = new T.Box2(),
    path = new Path2D()
  for (const coast of coasts) {
    for (const [i, [x, z]] of coast.entries()) {
      e.expandByPoint({ x, y: z })
      if (i === 0) path.moveTo(x, z)
      else path.lineTo(x, z)
    }
    path.closePath()
  }
  e.expandByScalar(32)
  const size = e.getSize(new T.Vector2())
  const canvas = document.createElement('canvas')
  canvas.width = Math.min(2048, Math.ceil(size.x * 1.35))
  canvas.height = Math.min(2048, Math.ceil(size.y * 1.35))
  bounds.set(e.min.x, e.min.y, 1 / size.x, 1 / size.y)
  const ctx = canvas.getContext('2d', { alpha: false })
  ctx.scale(canvas.width / size.x, canvas.height / size.y)
  ctx.translate(-e.min.x, -e.min.y)
  ctx.lineJoin = 'round'
  for (let i = 24; i >= 1; i--) {
    ctx.lineWidth = i * 2
    ctx.strokeStyle = 'rgb(' + Math.round((255 * (25 - i)) / 25) + ',0,0)'
    ctx.stroke(path)
  }
  ctx.fillStyle = '#f00'
  ctx.fill(path)
  const map = new T.CanvasTexture(canvas)
  map.flipY = false
  return map
}

// The mesh follows the camera. Most of its triangles stay near the boat.
function surfaceMesh(n) {
  const xyz = [],
    idx = []
  const stretch = (u) => 17 * u + 76 * u ** 3 + 900 * u ** 11
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) {
      const k = j * (n + 1) + i
      xyz.push(stretch((i * 2) / n - 1), 0, stretch((j * 2) / n - 1))
      if (i && j) idx.push(k - n - 2, k - 1, k, k, k - n - 1, k - n - 2)
    }
  return geometry(xyz, idx)
}

const vertexShader = /*glsl*/ `
uniform float time,chop;
uniform mat4 reflectedVP;
varying vec3 p;
varying vec2 gradient;
varying vec4 projected;
${waveGLSL}
void main(){
  p=(modelMatrix*vec4(position,1.)).xyz;
  vec3 w=wavesAt(p.xz,time);
  float dist=length(p.xz-cameraPosition.xz);
  float strength=chop*(1.-smoothstep(120.,310.,dist));
  p.y=w.x*strength;
  gradient=w.yz*strength;
  projected=reflectedVP*vec4(p.x,0.,p.z,1.);
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`

const fragmentShader = /*glsl*/ `
uniform sampler2D capillary,reflection,coast;
uniform vec4 coastalBounds,cascades;
uniform float time,dusk,reflectOn,marina,chop;
uniform vec4 boats[12];
uniform float clearance[12];
uniform int count;
uniform vec3 sun,spot;
varying vec3 p;
varying vec2 gradient;
varying vec4 projected;
void main(){
  vec3 toEye=cameraPosition-p;
  float dist=length(toEye);
  vec3 eye=toEye/dist;
  float near=1.-smoothstep(15.,110.,dist);
  float mid=1.-smoothstep(50.,290.,dist);
  vec2 pos=p.xz;
  vec4 a=texture2D(capillary,pos*.078+time*vec2(.0095,-.006));
  vec4 b=texture2D(capillary,pos.yx*vec2(.161,-.185)-time*vec2(.019,.014));
  vec4 c=texture2D(capillary,pos*.47+time*vec2(-.033,.041)+.025*a.xy);
  vec4 d=texture2D(capillary,pos.yx*.943-time*vec2(.03,.073));
  vec2 ripple=((a.xy-.5)*.44+(b.yx-.5)*.31+(c.xy-.5)*.205+(d.yx-.5)*.094);
  vec2 slope=gradient+ripple*(.83+.46*near)*(.67+.33*chop);
  vec3 normal=normalize(vec3(-slope.x,1.,-slope.y));
  float cosine=clamp(dot(normal,eye),.001,1.);
  float glitter=clamp(dot(reflect(-eye,normal),sun),0.,1.);
  vec2 uv=projected.xy/projected.w*.5+.5;
  vec2 perturb=slope*vec2(.13,.28)*(.5+.5*near);
  vec2 lookup=clamp(uv+perturb,vec2(.002),vec2(.998));
  vec3 sky=texture2D(reflection,lookup).rgb;
  if(reflectOn<.5){
    sky=mix(vec3(.56,.8,1.),vec3(.55,.28,.23),dusk)*(.55+.25*a.b+.2*b.b);
  }
  float fresnel=.089+.78*pow(1.-cosine,2.88);
  float shoal=texture2D(capillary,pos*.0064+ripple*.025).b;
  float caustic=texture2D(capillary,pos*.036+ripple*.082+time*.0025).a;
  float shoalMix=clamp(shoal*1.44-.34+marina*.078,0.,1.);
  vec3 bottom=mix(vec3(.001,.085,.142),vec3(.008,.53,.56),shoalMix);
  float surf=0.;
  if(coastalBounds.z>0.){
    vec2 coords=(pos-coastalBounds.xy)*coastalBounds.zw;
    float shallow=texture2D(coast,coords).r;
    float shallows=smoothstep(.1,1.,shallow);
    bottom=mix(bottom,vec3(.125,.775,.59),shallows);
    float swash=shallow+p.y*.065+.051*(a.b+b.b-1.);
    float breaker=sin(55.*swash-time*2.5+a.b*1.4);
    surf=smoothstep(.734,.978,swash+.061*breaker)*smoothstep(.29,.67,.45*c.a+.36*b.b+.22*a.b);
    surf+=.27*smoothstep(.59,.92,swash)*smoothstep(.55,.94,breaker);
  }
  if(cascades.x<5000.) {
    vec2 da=pos-cascades.xy, db=pos-cascades.zw;
    float falls=min(dot(da,da),dot(db,db));
    surf+=(1.-smoothstep(12.,185.,falls))*(.45+.62*c.a+.48*a.b);
  }
  bottom*=.68+.32*caustic+.52*pow(caustic,4.);
  vec3 volume=mix(vec3(.002,.067,.133),bottom,clamp(cosine*2.7+.12,0.,1.));
  vec3 sea=mix(volume,vec3(.005,.028,.066)+.018*bottom,dusk);
  sea*=.77+.32*dot(normal,sun)+.26*(a.b+b.b-.85)+p.y*.21;
  float shadow=0.,edge=0.,airShadow=0.;
  for(int i=0;i<12;i++){
    if(i>=count)break;
    vec4 boat=boats[i];
    float lift=clearance[i];
    vec2 diff=pos-boat.xy+sun.xz*(lift*.53);
    if(dot(diff,diff)>101.)continue;
    vec2 v=vec2(dot(diff,boat.zw),dot(diff,vec2(boat.w,-boat.z)));
    float width=max(.18,1.92-.19*max(v.y-1.,0.));
    float r=length(vec2(v.x/width,v.y*.215));
    float airborne=smoothstep(.0,1.52,lift);
    float occlusion=1.-smoothstep(max(.22,.8-.055*lift),1.65+lift*.063,r+.108*(a.b-.5));
    shadow=max(shadow,occlusion*(1.-airborne));
    airShadow=max(airShadow,occlusion*airborne*(1.-smoothstep(3.,19.,lift)));
    edge=max(edge,(1.-smoothstep(.012,.19,abs(r-.97+.12*(b.b-.5))))*(1.-airborne));
  }
  sea*=1.-.82*shadow;
  fresnel=mix(fresnel,max(.49,fresnel),shadow);
  fresnel+=dusk*.18*(1.-fresnel);
  vec3 water=mix(sea,sky,fresnel);
  water+=pow(glitter,26.)*mix(vec3(.059,.09,.11),vec3(.18,.056,.009),dusk);
  water+=mix(vec3(.99,.98,.87),vec3(1.,.49,.14),dusk)*(pow(glitter,470.)*.58+pow(glitter,2200.)*6.5)*mid;
  float bubbles=edge*smoothstep(.6,.91,c.a*.56+d.a*.22+a.b*.39);
  float caps=smoothstep(.35,.46,length(slope))*smoothstep(.59,.84,b.b)*.37;
  water=mix(water,mix(vec3(.79,.98,1.),vec3(.56,.64,.82),dusk),clamp(bubbles*.64+caps+surf*.91,0.,1.));
  if(spot.z>0.) {
    float light=length(pos-spot.xy+ripple*1.75);
    float hot=1.-smoothstep(2.,5.2,light);
    float scud=sin(light*4.1-time*7.3+a.b)*.5+.5;
    water+=spot.z*(.16+.37*scud)*vec3(.56,.87,1.)*(hot+.23*exp(-light*.092));
  }
  water*=1.-airShadow*.58;
  float mist=smoothstep(100.,760.,dist)*.72;
  water=mix(water,mix(vec3(.081,.407,.568),vec3(.119,.099,.177),dusk),mist);
  gl_FragColor=vec4(max(water,vec3(.0)),1.);
  #include <colorspace_fragment>
}`

export class Ocean {
  constructor(scene) {
    this.reflection = new T.WebGLRenderTarget(640, 360, { type: T.UnsignedByteType })
    this.reflection.texture.colorSpace = T.SRGBColorSpace
    this.camera = new T.PerspectiveCamera()
    this.clip = new T.Plane()
    this.q = new T.Vector4()
    this.direction = new T.Vector3()
    this.uniforms = {
      coast: { value: null },
      cascades: { value: new T.Vector4(10000, 0, 0, 0) },
      coastalBounds: { value: new T.Vector4(0, 0, 0, 0) },
      capillary: { value: capillaries() },
      reflection: { value: this.reflection.texture },
      reflectedVP: { value: new T.Matrix4() },
      time: { value: 0 },
      chop: { value: 0.5 },
      dusk: { value: 0 },
      marina: { value: 1 },
      reflectOn: { value: 1 },
      spot: { value: new T.Vector3() },
      clearance: { value: new Float32Array(12) },
      boats: { value: Array.from({ length: 12 }, () => new T.Vector4()) },
      count: { value: 0 },
      sun: { value: new T.Vector3(-0.72, 0.5, -0.66).normalize() },
    }
    this.grids = [surfaceMesh(164), surfaceMesh(192), surfaceMesh(124)]
    this.mesh = new T.Mesh(
      this.grids[0],
      new T.ShaderMaterial({ vertexShader, fragmentShader, uniforms: this.uniforms, side: T.DoubleSide }),
    )
    this.mesh.frustumCulled = false
    scene.add(this.mesh)
  }
  setShoreline(coasts, cascades) {
    this.uniforms.spot.value.set(0, 0, 0)
    if (cascades) this.uniforms.cascades.value.set(cascades[0].x, cascades[0].z, cascades[1].x, cascades[1].z)
    else this.uniforms.cascades.value.set(10000, 0, 0, 0)
    const { coast, coastalBounds } = this.uniforms
    coast.value?.dispose()
    coastalBounds.value.set(0, 0, 0, 0)
    coast.value = coasts?.length ? depthMap(coasts, coastalBounds.value) : null
  }
  update(t, theme, chop, boats, marina, quality = 0) {
    this.mesh.geometry = this.grids[quality]
    const center = boats.at(-1).position
    const u = this.uniforms
    u.time.value = t
    u.dusk.value = theme
    u.chop.value = chop
    u.marina.value = marina ? 1 : 0
    u.sun.value.set(theme ? 0.375 : 0.176, theme ? 0.17 : 0.285, -0.85).normalize()
    u.count.value = 0
    for (const obj of boats) {
      const { x, y, z } = obj.position
      if (!obj.visible || (x - center.x) ** 2 + (z - center.z) ** 2 > 98 ** 2) continue
      u.clearance.value[u.count.value] = Math.max(0, y - 0.56)
      const heading = -obj.rotation.y
      u.boats.value[u.count.value++].set(x, z, Math.cos(heading), Math.sin(heading))
    }
  }
  render(renderer, scene, camera, scale) {
    const u = this.uniforms
    this.mesh.position.set(camera.position.x, 0, camera.position.z)
    u.reflectOn.value = scale > 0 ? 1 : 0
    if (!scale) return
    const mirror = this.camera
    camera.updateMatrixWorld()
    mirror.position.copy(camera.position)
    mirror.position.y *= -1
    const v = camera.getWorldDirection(this.direction)
    v.y *= -1
    mirror.up.set(0, 1, 0).applyQuaternion(camera.quaternion)
    mirror.up.y *= -1
    mirror.lookAt(v.add(mirror.position))
    mirror.updateMatrixWorld()
    const proj = mirror.projectionMatrix.copy(camera.projectionMatrix)
    // Reflection across the horizontal sea flips the camera's horizontal
    // basis. Mirror the off-axis projection used for the showroom as well.
    const m = proj.elements
    m[8] *= -1
    u.reflectedVP.value.multiplyMatrices(proj, mirror.matrixWorldInverse)
    // Oblique near plane: nothing below the waterline can reflect above it.
    const plane = this.clip.setComponents(0, 1, 0, 0.06).applyMatrix4(mirror.matrixWorldInverse)
    const { x, y, z } = plane.normal
    const q = this.q.set((Math.sign(x) + m[8]) / m[0], (Math.sign(y) + m[9]) / m[5], -1, (1 + m[10]) / m[14])
    const k = 2 / (x * q.x + y * q.y + z * q.z + plane.constant * q.w)
    m[2] = x * k
    m[6] = y * k
    m[10] = z * k + 1
    m[14] = plane.constant * k
    const prev = renderer.getRenderTarget()
    this.reflection.setSize(Math.ceil(renderer.domElement.width * scale), Math.ceil(renderer.domElement.height * scale))
    this.mesh.visible = false
    renderer.setRenderTarget(this.reflection)
    renderer.render(scene, mirror)
    renderer.setRenderTarget(prev)
    this.mesh.visible = true
  }
}
