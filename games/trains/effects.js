import * as T from 'three'
import { FRAG, air } from './air.js'
import { cabin } from './cabkit.js'

const MAX = 520
/** Smoke, steam and sparks as soft camera-facing sprites. */
export class Smoke {
  constructor(scene) {
    const g = new T.InstancedBufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
    g.setIndex([0, 1, 2, 0, 2, 3])
    this.a = new T.InstancedBufferAttribute(new Float32Array(MAX * 4), 4)
    this.b = new T.InstancedBufferAttribute(new Float32Array(MAX * 4), 4)
    this.a.setUsage(T.DynamicDrawUsage)
    this.b.setUsage(T.DynamicDrawUsage)
    g.setAttribute('aSpot', this.a)
    g.setAttribute('aLook', this.b)
    g.instanceCount = 0
    this.uniforms = { airTime: air.time, airSun: air.sun, airFog: air.fog, airGlow: air.glow, airDensity: air.density, airFall: air.fall, airWet: air.wet, airSnow: air.snow, airNight: air.night, airIndoor: air.indoor, airShift: air.shift, sunny: { value: new T.Color(1, 1, 1) } }
    const m = new T.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false,
      vertexShader: `attribute vec4 aSpot, aLook; varying vec2 vQ; varying vec4 vLook; varying vec3 vAir;
        void main(){ vQ = position.xy; vLook = aLook; float c = cos(aLook.w), s = sin(aLook.w); vec2 q = mat2(c, s, -s, c) * position.xy * aSpot.w;
          vec4 v = viewMatrix * vec4(aSpot.xyz, 1.0); v.xy += q; vAir = aSpot.xyz + (inverse(viewMatrix) * vec4(q, 0.0, 0.0)).xyz; gl_Position = projectionMatrix * v; }`,
      fragmentShader: `${FRAG}
        varying vec2 vQ; varying vec4 vLook; uniform vec3 sunny;
        float h(vec2 p){ uvec2 q = uvec2(ivec2(p) + 512) * uvec2(1597334673u, 3812015801u); uint n = (q.x ^ q.y) * 1597334673u; return float(n >> 8) / 16777215.0; }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main(){ float d = length(vQ); if (d > 1.0) discard;
          if (vLook.x > 1.5) { float k = smoothstep(1.0, 0.0, d); gl_FragColor = vec4(vec3(3.0, 1.5, 0.4) * vLook.y, k * vLook.y); }
          else {
            vec2 p = vQ * 2.2 + vLook.w * 3.7; float f = n(p) * 0.55 + n(p * 2.1) * 0.3 + n(p * 4.3) * 0.15;
            float a = smoothstep(1.0, 0.25, d + (f - 0.5) * 0.9) * vLook.y; if (a < 0.004) discard;
            vec3 up = vec3(vQ, sqrt(1.0 - d * d)); float l = 0.62 + 0.38 * clamp(dot(up, normalize((viewMatrix * vec4(airSun, 0.0)).xyz)), -1.0, 1.0);
            vec3 c = vec3(mix(0.09, 0.92, vLook.x)) * (airFog * (0.55 + 0.45 * f) * airIndoor + sunny * l * 0.34 * airIndoor) + vec3(1.0, 0.36, 0.08) * vLook.z * mix(1.0, 0.16, airNight);
            gl_FragColor = vec4(airApply(c, vAir), a); }
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
    this.mesh = new T.Mesh(g, m)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 6
    scene.add(this.mesh)
    this.list = []
    this.free = Array.from({ length: MAX }, () => ({}))
  }
  /** tone: 0 black smoke, 1 white steam, 2 spark. Position is in render space. */
  puff(x, y, z, vx, vy, vz, { size = 0.5, grow = 1.2, life = 3, tone = 1, alpha = 0.6, glow = 0, rise = 0.6, drag = 1.2 } = {}) {
    const p = this.free.pop()
    if (!p) return
    const s = air.shift.value
    Object.assign(p, { x: x + s.x, y: y + s.y, z: z + s.z, vx, vy, vz, size, grow, life, tone, alpha, glow, rise, drag, age: 0, turn: Math.random() * 6.3, spin: (Math.random() - 0.5) * 0.9 })
    this.list.push(p)
  }
  update(dt, camera, wind = 1) {
    const s = air.shift.value, c = camera
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i]
      p.age += dt
      if (p.age > p.life) {
        this.list[i] = this.list[this.list.length - 1]
        this.list.pop()
        this.free.push(p)
        continue
      }
      const k = Math.exp(-p.drag * dt)
      p.vx = p.vx * k + wind * 1.4 * (1 - k)
      p.vy = p.vy * k + p.rise * (1 - k)
      p.vz = p.vz * k + wind * 0.5 * (1 - k)
      if (p.tone === 2) p.vy -= 9 * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.z += p.vz * dt
      p.size += p.grow * dt * (1 - (0.6 * p.age) / p.life)
      p.turn += p.spin * dt
      p.d = (p.x - s.x - c.x) ** 2 + (p.y - s.y - c.y) ** 2 + (p.z - s.z - c.z) ** 2
    }
    this.list.sort((a, b) => b.d - a.d)
    this.list.forEach((p, i) => {
      const t = p.age / p.life, near = Math.min(1, Math.max(0, (Math.sqrt(p.d) - p.size * 0.5) / 2))
      this.a.setXYZW(i, p.x - s.x, p.y - s.y, p.z - s.z, p.size)
      this.b.setXYZW(i, p.tone, p.alpha * Math.min(1, t * 9) * (1 - t) ** 1.4 * (p.tone === 2 ? 1 : near), p.glow * (1 - t) ** 4, p.turn)
    })
    this.mesh.geometry.instanceCount = this.list.length
    this.mesh.visible = this.list.length > 0
    this.a.needsUpdate = this.b.needsUpdate = true
  }
  clear() {
    this.free.push(...this.list.splice(0))
  }
}

/** Falling rain or snow in a box that wraps around the viewer. */
export class Weather {
  constructor(scene) {
    const n = 5200, g = new T.InstancedBufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3))
    g.setIndex([0, 1, 2, 0, 2, 3])
    const seed = new Float32Array(n * 3)
    for (let i = 0; i < n * 3; i++) seed[i] = Math.random()
    g.setAttribute('aSeed', new T.InstancedBufferAttribute(seed, 3))
    this.u = { move: { value: new T.Vector3() }, speed: { value: new T.Vector3() }, eye: { value: new T.Vector3() }, snow: { value: 0 }, amount: { value: 0 }, airFog: air.fog, cabInv: cabin.inv, inside: { value: new T.Vector4() }, time: air.time, nearZ: { value: new T.Vector2() } }
    this.mesh = new T.Mesh(g, new T.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false,
      vertexShader: `attribute vec3 aSeed; uniform vec3 move, speed, eye; uniform float snow, time; uniform mat4 cabInv; uniform vec4 inside; uniform vec2 nearZ; varying vec2 vQ; varying float vA;
        void main(){ vec3 box = vec3(26.0, 15.0, 26.0); vec3 p = mod(aSeed * box + move, box) - box * 0.5;
          if (snow > 0.5) p.xz += vec2(sin(time * 1.3 + aSeed.x * 40.0), cos(time * 1.1 + aSeed.y * 40.0)) * 0.25;
          p += eye; vec3 dir = snow > 0.5 ? speed * 0.012 + vec3(0.0, -0.001, 0.0) : speed * 0.026; vec3 q = (cabInv * vec4(p, 1.0)).xyz;
          bool cut = inside.w > 0.5 && abs(q.x) < inside.x && q.y < inside.y && q.y > inside.z && q.z > nearZ.x && q.z < nearZ.y;
          vec4 a = viewMatrix * vec4(p, 1.0), b = viewMatrix * vec4(p + dir, 1.0); vec2 along = normalize(b.xy - a.xy + vec2(1e-5, 0.0)); vec2 side = vec2(-along.y, along.x);
          float w = snow > 0.5 ? 0.012 + 0.012 * aSeed.z : 0.0028 + 0.0002 * -a.z; vec4 v = mix(a, b, position.y);
          if (snow > 0.5) v.xy += along * (position.y - 0.5) * w * 2.0;
          v.xy += side * position.x * w; vQ = vec2(position.x, position.y * 2.0 - 1.0); vA = cut ? 0.0 : smoothstep(0.3, 1.4, -a.z) * smoothstep(13.0, 7.0, length(p - eye));
          gl_Position = cut ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * v; }`,
      fragmentShader: `uniform vec3 airFog; uniform float snow, amount; varying vec2 vQ; varying float vA;
        void main(){ float a = snow > 0.5 ? smoothstep(1.0, 0.2, length(vQ)) * 0.85 : (1.0 - abs(vQ.x)) * smoothstep(1.0, 0.4, abs(vQ.y)) * 0.34; gl_FragColor = vec4(airFog * (snow > 0.5 ? 1.35 : 1.6), a * vA * amount);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 7
    this.mesh.visible = false
    scene.add(this.mesh)
  }
  set(kind) {
    this.kind = kind === 'rain' || kind === 'snow' ? kind : null
    this.u.snow.value = kind === 'snow' ? 1 : 0
  }
  /** `velocity` is the viewer's own motion through the air. */
  update(dt, eye, velocity, covered, cab) {
    const want = this.kind && !covered ? 1 : 0
    this.u.amount.value += (want - this.u.amount.value) * Math.min(1, dt * 5)
    this.mesh.visible = !!this.kind && this.u.amount.value > 0.02
    if (!this.mesh.visible) return
    const s = this.u.speed.value.set(1.5 - velocity.x, this.u.snow.value ? -1.5 : -8.5, 0.6 - velocity.z)
    this.u.move.value.addScaledVector(s, dt)
    for (const k of ['x', 'y', 'z']) this.u.move.value[k] %= 26 * 15
    this.u.eye.value.copy(eye)
    if (cab) this.u.inside.value.set(cab.half + 0.05, 9, -2, 1), this.u.nearZ.value.set(cab.bounds.z0 - 0.6, cab.bounds.z1 + 30)
    else this.u.inside.value.w = 0
  }
}
