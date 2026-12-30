import * as T from 'three'
import { FILM } from './film.js'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }'
/** Camera finishing for flat screens: contact shading, bloom, grading. */
export class Post {
  constructor(renderer) {
    this.renderer = renderer
    this.size = new T.Vector2()
    this.ao = new T.ShaderMaterial({
      uniforms: { depth: { value: null }, near: { value: 0.1 }, far: { value: 1 }, texel: { value: new T.Vector2() }, proj: { value: new T.Vector2() } },
      vertexShader: VERT,
      fragmentShader: `varying vec2 vUv; uniform sampler2D depth; uniform float near, far; uniform vec2 texel, proj;
        float z(vec2 u){ float d = texture2D(depth, u).r; return near * far / (far - d * (far - near)); }
        vec3 at(vec2 u){ float d = z(u); return vec3((u * 2.0 - 1.0) * proj * d, -d); }
        void main(){ vec3 p = at(vUv); if (-p.z > 220.0) { gl_FragColor = vec4(1.0); return; }
          vec3 a = at(vUv + vec2(texel.x, 0.0)) - p, b = p - at(vUv - vec2(texel.x, 0.0)), c = at(vUv + vec2(0.0, texel.y)) - p, d = p - at(vUv - vec2(0.0, texel.y));
          vec3 n = normalize(cross(abs(a.z) < abs(b.z) ? a : b, abs(c.z) < abs(d.z) ? c : d));
          float r = mix(0.09, 0.9, smoothstep(1.5, 14.0, -p.z)), px = clamp(r / (-p.z * proj.y) * 0.5, 0.004, 0.12), spin = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832, o = 0.0;
          for (int i = 0; i < 11; i++) { float k = (float(i) + 0.6) / 11.0, t = spin + float(i) * 2.399; vec3 q = at(vUv + vec2(cos(t) * proj.y / proj.x, sin(t)) * px * k) - p; float l = length(q); o += max(dot(n, q) / (l + 1e-4) - 0.12, 0.0) * smoothstep(r * 1.6, r * 0.3, l); }
          gl_FragColor = vec4(clamp(1.0 - o / 11.0 * 2.1, 0.0, 1.0)); }`,
      depthTest: false, depthWrite: false,
    })
    this.final = new T.ShaderMaterial({
      uniforms: { map: { value: null }, bloom: { value: null }, shade: { value: null }, texel: { value: new T.Vector2() }, toneMappingExposure: { value: 1 }, time: { value: 0 }, vignette: { value: 0.26 }, mood: { value: 0 } },
      vertexShader: VERT,
      fragmentShader: `varying vec2 vUv; uniform sampler2D map, bloom, shade; uniform vec2 texel; uniform float time, vignette, mood;
        #define saturate(a) clamp(a, 0.0, 1.0)
        uniform float toneMappingExposure;
${FILM}
        void main(){ vec3 c = texture2D(map, vUv).rgb; float s = 0.0; for (int x = -1; x <= 2; x++) for (int y = -1; y <= 2; y++) s += texture2D(shade, vUv + (vec2(x, y) - 0.5) * texel).r; s /= 16.0;
          c *= mix(1.0, s, 0.68); c += texture2D(bloom, vUv).rgb * 0.16; vec2 q = vUv - 0.5; c *= 1.0 - vignette * smoothstep(0.2, 0.75, dot(q, q) * 1.6); c = film(c * toneMappingExposure);
          float l = dot(c, vec3(0.3, 0.59, 0.11)); c = mix(vec3(l), c, 1.02);
          c = mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
          float g = fract(sin(dot(gl_FragCoord.xy + time, vec2(12.9898, 78.233))) * 43758.5453) - 0.5; gl_FragColor = vec4(c + g * 0.014, 1.0); }`,
      depthTest: false, depthWrite: false, toneMapped: false,
    })
    const pass = (body, extra = {}) => new T.ShaderMaterial({ uniforms: { map: { value: null }, texel: { value: new T.Vector2() }, ...extra }, vertexShader: VERT, fragmentShader: 'varying vec2 vUv; uniform sampler2D map; uniform vec2 texel;' + body, depthTest: false, depthWrite: false, toneMapped: false })
    // Bright areas shrink through a chain of targets, then blend back up.
    this.pick = pass(`uniform float exposure; void main(){ vec3 c = vec3(0.0); for (int x = 0; x < 2; x++) for (int y = 0; y < 2; y++) { vec3 s = min(texture2D(map, vUv + (vec2(x, y) * 2.0 - 1.0) * texel).rgb, vec3(24.0)); float l = max(s.r, max(s.g, s.b)) * exposure; c += s * max(l - 1.5, 0.0) / max(l, 1e-3); } gl_FragColor = vec4(c * 0.25, 1.0); }`, { exposure: { value: 1 } })
    this.down = pass(`void main(){ vec3 c = texture2D(map, vUv).rgb * 4.0; for (int x = 0; x < 2; x++) for (int y = 0; y < 2; y++) c += texture2D(map, vUv + (vec2(x, y) * 2.0 - 1.0) * texel).rgb; gl_FragColor = vec4(c / 8.0, 1.0); }`)
    this.up = pass(`uniform float gain; void main(){ vec3 c = vec3(0.0); for (int i = 0; i < 8; i++) { float a = float(i) * 0.7854; c += texture2D(map, vUv + vec2(cos(a), sin(a)) * texel * 1.4).rgb; } gl_FragColor = vec4(c / 8.0 * gain, 1.0); }`, { gain: { value: 1 } })
    this.up.blending = T.CustomBlending
    this.up.blendSrc = this.up.blendDst = T.OneFactor
    this.quad = new FullScreenQuad(this.final)
  }
  resize(w, h, samples) {
    if (this.w === w && this.h === h && this.samples === samples) return
    Object.assign(this, { w, h, samples })
    this.main?.dispose()
    this.half?.dispose()
    this.chain?.forEach((t) => t.dispose())
    this.main = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, samples, depthTexture: new T.DepthTexture(w, h, T.UnsignedIntType) })
    const hw = Math.ceil(w / 2), hh = Math.ceil(h / 2)
    this.half = new T.WebGLRenderTarget(hw, hh, { depthBuffer: false })
    this.chain = [4, 8, 16, 32, 64].map((k) => new T.WebGLRenderTarget(Math.max(2, Math.ceil(w / k)), Math.max(2, Math.ceil(h / k)), { type: T.HalfFloatType, depthBuffer: false }))
    this.final.uniforms.texel.value.set(1 / hw, 1 / hh)
    this.ao.uniforms.texel.value.set(1 / w, 1 / h)
  }
  render(scene, camera, { exposure, shade = true, bloom = true, time = 0 }) {
    const r = this.renderer
    r.setRenderTarget(this.main)
    r.render(scene, camera)
    const u = this.ao.uniforms, f = this.final.uniforms
    if (shade) {
      u.depth.value = this.main.depthTexture
      u.near.value = camera.near
      u.far.value = camera.far
      const t = Math.tan((camera.fov * Math.PI) / 360)
      u.proj.value.set(t * camera.aspect, t)
      this.quad.material = this.ao
      r.setRenderTarget(this.half)
      this.quad.render(r)
    }
    f.map.value = this.main.texture
    f.shade.value = shade ? this.half.texture : white()
    if (bloom) {
      const auto = r.autoClear, run = (m, from, to) => {
        m.uniforms.map.value = from.texture
        m.uniforms.texel.value.set(1 / from.width, 1 / from.height)
        this.quad.material = m
        r.setRenderTarget(to)
        this.quad.render(r)
      }
      this.pick.uniforms.exposure.value = exposure
      run(this.pick, this.main, this.chain[0])
      for (let i = 1; i < this.chain.length; i++) run(this.down, this.chain[i - 1], this.chain[i])
      r.autoClear = false
      for (let i = this.chain.length - 1; i > 0; i--) (this.up.uniforms.gain.value = 0.75), run(this.up, this.chain[i], this.chain[i - 1])
      r.autoClear = auto
      f.bloom.value = this.chain[0].texture
    } else f.bloom.value = black()
    f.toneMappingExposure.value = exposure
    f.time.value = (time * 60) % 1000
    this.quad.material = this.final
    r.setRenderTarget(null)
    this.quad.render(r)
  }
}
let W, B
const solid = (v) => {
  const t = new T.DataTexture(new Uint8Array([v, v, v, 255]), 1, 1)
  t.needsUpdate = true
  return t
}
const white = () => (W ??= solid(255)), black = () => (B ??= solid(0))
