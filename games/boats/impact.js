import * as T from 'three'
import { waveGLSL } from './waves.js'
import { mesh } from './mesh.js'

// Expand a displaced ring of water from the point of impact. The player
// can look back or race straight through a landing made by another hull.
const ringVertex = /* glsl */ `
  uniform float time, chop;
  attribute vec4 splash;
  varying vec2 uvRing;
  varying vec2 state;
  ${waveGLSL}
  void main() {
    float age = max(0.,time-splash.z);
    state = vec2(age, splash.w);
    float r = 4.2+(8.+5.*splash.w)*age;
    uvRing = position.xy*1.55;
    vec2 p=splash.xy + uvRing * r;
    float dist = abs(length(uvRing)-.81);
    float lift = exp(-dist*dist*74.) * (1.-smoothstep(.08,1.16,age));
    float y = wavesAt(p,time).x*chop+.083 + (.35+.97*splash.w)*lift;
    gl_Position=projectionMatrix*viewMatrix*vec4(p.x,y,p.y,1.);
  }
`
const ringFragment = /* glsl */ `
  uniform float dusk;
  uniform sampler2D foamMap, noiseMap;
  varying vec2 uvRing;
  varying vec2 state;
  void main() {
    float age=state.x;
    float r=length(uvRing);
    vec2 flow = texture2D(noiseMap, uvRing*.39+age*.071).rg;
    float mesh=texture2D(foamMap, uvRing*(.8+.33*age)+flow*.23).r;
    float impact=r-.79+.21*(flow.y-.5);
    float wave=1.-smoothstep(.03,.32,abs(impact+.28*(.58-mesh)));
    float wash=(1.-smoothstep(.04,.81,r))*(1.-smoothstep(.0,.72,age));
    float alpha=(wave+wash)*(.2+mesh*.85)*(1.-smoothstep(.15,1.23,age))*(.61+.35*state.y);
    gl_FragColor=vec4(mix(vec3(.88,1.,1.),vec3(.59,.74,.96),dusk),min(1.,alpha));
    #include <colorspace_fragment>
  }
`

export class ImpactWaves {
  constructor(parent, uniforms) {
    const plane = new T.PlaneGeometry(2, 2, 32, 32)
    const geo = new T.InstancedBufferGeometry()
    geo.setIndex(plane.index)
    geo.setAttribute('position', plane.attributes.position)
    const array = new Float32Array(12 * 4)
    this.splashes = new T.InstancedBufferAttribute(array, 4).setUsage(T.DynamicDrawUsage)
    geo.setAttribute('splash', this.splashes)
    const mat = new T.ShaderMaterial({
      uniforms,
      vertexShader: ringVertex,
      fragmentShader: ringFragment,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      forceSinglePass: true,
    })
    this.surface = mesh(parent, geo, mat)
    this.surface.renderOrder = 3
    this.surface.frustumCulled = false
    this.surface.layers.set(3)
    this.reset()
  }
  reset() {
    this.surface.visible = false
    this.surface.geometry.instanceCount = 0
  }
  add(b, time) {
    const geo = this.surface.geometry
    if (geo.instanceCount === this.splashes.count) return
    this.splashes.setXYZW(geo.instanceCount++, b.x, b.z, time, b.wake)
    this.splashes.needsUpdate = true
    this.surface.visible = true
  }
  update(time) {
    const geo = this.surface.geometry,
      data = this.splashes
    for (let i = geo.instanceCount - 1; i >= 0; i--) {
      if (time - data.getZ(i) < 1.24) continue
      data.copyAt(i, data, --geo.instanceCount)
      data.needsUpdate = true
    }
    this.surface.visible = geo.instanceCount > 0
  }
}
