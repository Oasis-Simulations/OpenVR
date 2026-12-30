import * as T from 'three'
import { air, atmosphere } from './air.js'

// Each plant is one camera-facing quad that picks between four baked angles,
// with baked normals and occlusion so it still responds to the sun.
const HEAD = `
attribute vec3 iPos; attribute vec4 iForm; attribute vec4 iTint; attribute float iLayer;
varying vec3 vPlantUv; varying vec2 vPlantMix; varying vec3 vPlantR, vPlantF, vPlantT; varying float vPlantFar, vPlantSeen;
uniform float plantNear[PLANTS]; uniform float plantSpan;
`
const PLACE = (toward) => `
  vec3 pw = (modelMatrix * vec4(iPos, 1.0)).xyz;
  vec3 pf = ${toward}; float pd = length(pf); pf.y = 0.0; pf = normalize(pf);
  vec3 pr = vec3(pf.z, 0.0, -pf.x);
  float sway = sin(airTime * 1.3 + pw.x * 0.11 + pw.z * 0.17) * 0.018 + sin(airTime * 3.7 + pw.x * 0.5) * 0.006;
  transformed = iPos + pr * (position.x + sway * airWind * position.y * position.y) * iForm.x + vec3(0.0, position.y * iForm.y, 0.0);
  float pa = (atan(pf.x, pf.z) - iForm.z) * iTint.w / 1.5707963; float pk = floor(pa); float pt = pa - pk;
  float pu = clamp(iTint.w * position.x + 0.5, 0.004, 0.996);
  vPlantUv = vec3((mod(pk, 4.0) + pu) * 0.25, position.y, iLayer);
  vPlantMix = vec2((mod(pk + 1.0, 4.0) + pu) * 0.25, smoothstep(0.35, 0.65, pt));
  vPlantR = pr * iTint.w; vPlantF = pf; vPlantT = iTint.xyz; vPlantFar = pd;
  vPlantSeen = mix(1.0, smoothstep(plantSpan - 9.0, plantSpan + 9.0, distance(pw, airEye)), plantNear[int(iLayer + 0.5)]); if (vPlantSeen <= 0.0) transformed = vec3(0.0, -1e5, 0.0);`
// Morph between the two nearest angles. Explicit gradients avoid seams.
const PICK = `
  vec2 pgx = dFdx(vPlantUv.xy), pgy = dFdy(vPlantUv.xy); vec3 pAt2 = vec3(vPlantMix.x, vPlantUv.yz); float pm1 = vPlantMix.y;
  vec4 pc = textureGrad(plantColor, vPlantUv, pgx, pgy);
  if (pm1 > 0.01) { vec4 p2 = textureGrad(plantColor, pAt2, pgx, pgy); float w1 = pc.a * (1.0 - pm1) + 0.0001, w2 = p2.a * pm1; pc = vec4((pc.rgb * w1 + p2.rgb * w2) / (w1 + w2), max(w1, w2) * (1.0 + 0.9 * (1.0 - abs(pm1 * 2.0 - 1.0)))); }`

export class Plants {
  constructor(arrays, gain, near, span) {
    this.info = arrays.info
    const u = { plantColor: { value: arrays.color }, plantNormal: { value: arrays.normal }, plantGain: { value: gain }, plantNear: { value: near }, plantSpan: { value: span } }
    const top = HEAD.replace('PLANTS', gain.length)
    const head = `precision highp sampler2DArray; uniform sampler2DArray plantColor, plantNormal; uniform vec4 plantGain[${gain.length}];
      varying vec3 vPlantUv; varying vec2 vPlantMix; varying vec3 vPlantR, vPlantF, vPlantT; varying float vPlantFar, vPlantSeen;
`
    this.material = atmosphere(
      new T.MeshStandardMaterial({ roughness: 0.82, metalness: 0, side: T.DoubleSide, alphaToCoverage: true }),
      {
        uniforms: u,
        vertexHead: top,
        position: PLACE('cameraPosition - pw'),
        // Look up shade from just outside the plant, so its own flat stand-in
        // in the shadow map does not cut it in half.
        world: `#ifdef USE_SHADOWMAP
          worldPosition.xyz += airSun * iForm.x * 0.6;
          #endif`,
        head,
        color: 'if (vPlantSeen < 1.0 && fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) * 0.98 + 0.01 < 1.0 - vPlantSeen) discard;' + PICK + `
          float cover = smoothstep(0.24, 0.62, pc.a * mix(1.0, 1.35, smoothstep(40.0, 300.0, vPlantFar)));
          if (cover < 0.05) discard;
          vec4 pm = textureGrad(plantNormal, pm1 > 0.5 ? pAt2 : vPlantUv, pgx, pgy);
          vec3 leaf = pc.rgb * vPlantT * plantGain[int(vPlantUv.z + 0.5)].rgb; float low = plantGain[int(vPlantUv.z + 0.5)].w; leaf = min(leaf * mix(1.3, 0.8, low), vec3(0.85));
          leaf = mix(leaf, vec3(0.78, 0.81, 0.86), airSnow * smoothstep(0.42, 0.85, pm.g) * 0.85);
          diffuseColor = vec4(leaf, cover);`,
        normal: `vec2 pq = pm.rg * 2.0 - 1.0;
          vec3 pN = normalize(vPlantR * pq.x + vec3(0.0, 1.0, 0.0) * pq.y + vPlantF * sqrt(max(0.05, 1.0 - dot(pq, pq)))); pN = normalize(mix(pN, vec3(0.0, 1.0, 0.0), 0.22 + low * 0.55));
          normal = normalize((viewMatrix * vec4(pN, 0.0)).xyz);`,
        light: `float pao = mix(pm.b * (0.72 + 0.28 * vPlantUv.y), 0.6 + 0.4 * vPlantUv.y, low);
          reflectedLight.indirectDiffuse *= pao * 1.25; reflectedLight.directDiffuse *= mix(0.6, 1.1, pao);
          // Sunlight glows through leaves seen against the light.
          vec3 pv = normalize(vAir - cameraPosition);
          float back = pow(max(dot(pv, airSun), 0.0), 3.0);
          reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * back * 0.2 * pao;
          reflectedLight.directSpecular *= 0.3; reflectedLight.indirectSpecular *= 0.35 * pao;`,
      },
      'plants' + gain.length,
    )
    // Shadows use the angle the sun sees.
    this.depth = new T.MeshDepthMaterial({ side: T.DoubleSide })
    this.depth.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, u, { airTime: air.time, airWind: air.wind, airSun: air.sun, airEye: air.eye })
      s.vertexShader = 'uniform float airTime, airWind; uniform vec3 airSun, airEye;' + top + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + PLACE('airSun + vec3(0.0001, 0.0, 0.0)'))
      s.fragmentShader = head + s.fragmentShader.replace('#include <map_fragment>', PICK + 'if (pc.a < 0.4 || vPlantSeen < 0.5) discard;')
    }
    this.depth.customProgramCacheKey = () => 'plant-depth' + gain.length
    this.quad = new T.PlaneGeometry(1, 1)
    this.quad.translate(0, 0.5, 0)
  }
  /** items: flat list of [x, y, z, layer, scale, yaw, r, g, b, flip] */
  mesh(items, shadows = true) {
    const n = items.length
    const g = new T.InstancedBufferGeometry()
    g.index = this.quad.index
    g.attributes.position = this.quad.attributes.position
    g.attributes.normal = this.quad.attributes.normal
    g.attributes.uv = this.quad.attributes.uv
    const pos = new Float32Array(n * 3),
      form = new Float32Array(n * 4),
      tint = new Float32Array(n * 4),
      layer = new Float32Array(n)
    const box = new T.Box3(),
      v = new T.Vector3()
    items.forEach((p, i) => {
      const f = this.info[p[3]],
        w = f.w * p[4],
        h = f.h * p[4]
      pos.set([p[0], p[1], p[2]], i * 3)
      form.set([w, h, p[5], 0], i * 4)
      tint.set([p[6], p[7], p[8], p[9]], i * 4)
      layer[i] = p[3]
      box.expandByPoint(v.set(p[0] - w / 2, p[1], p[2] - w / 2)).expandByPoint(v.set(p[0] + w / 2, p[1] + h, p[2] + w / 2))
    })
    g.setAttribute('iPos', new T.InstancedBufferAttribute(pos, 3))
    g.setAttribute('iForm', new T.InstancedBufferAttribute(form, 4))
    g.setAttribute('iTint', new T.InstancedBufferAttribute(tint, 4))
    g.setAttribute('iLayer', new T.InstancedBufferAttribute(layer, 1))
    g.instanceCount = n
    g.boundingBox = box
    g.boundingSphere = box.getBoundingSphere(new T.Sphere())
    const m = new T.Mesh(g, this.material)
    m.customDepthMaterial = this.depth
    m.castShadow = shadows
    m.receiveShadow = true
    return m
  }
}
