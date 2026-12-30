import * as T from 'three'

// One sun with several nested shadow maps: a sharp one around the viewer and
// wider ones beyond. The extra maps ride on lights that emit nothing.
const C = T.ShaderChunk, body = C.lights_fragment_begin
const [, before, , after] = body.match(/^([^]*?)(#if \( ?NUM_DIR_LIGHTS > 0 ?\) && defined\( ?RE_Direct ?\)[^]*?#pragma unroll_loop_end\s*#endif)([^]*)$/) ?? []
if (!after) throw Error('The stock light shader has changed')
C.lights_fragment_begin = before + `
float sunSeen = 1.0;
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
  getDirectionalLightInfo( directionalLights[ 0 ], directLight );
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  if ( receiveShadow ) sunSeen = sunShadow();
  directLight.color *= sunSeen;
  #endif
  RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif` + after
const look = (i) => `getShadow( directionalShadowMap[ ${i} ], directionalLightShadows[ ${i} ].shadowMapSize, 1.0, directionalLightShadows[ ${i} ].shadowBias, directionalLightShadows[ ${i} ].shadowRadius, vDirectionalShadowCoord[ ${i} ] )`
const rim = (i) => `smoothstep( 0.84, 0.97, sunRim( vDirectionalShadowCoord[ ${i} ].xyz ) )`
C.shadowmap_pars_fragment += `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
float sunRim( vec3 c ) { vec3 e = abs( c * 2.0 - 1.0 ); return max( e.x, max( e.y, e.z ) ); }
float sunShadow() {
  float k0 = ${rim(0)};
  #if NUM_DIR_LIGHT_SHADOWS == 1
    return mix( k0 < 1.0 ? ${look(0)} : 1.0, 1.0, k0 );
  #else
    float s0 = k0 < 1.0 ? ${look(0)} : 1.0;
    if ( k0 <= 0.0 ) return s0;
    float k1 = ${rim(1)}, s1 = k1 < 1.0 ? ${look(1)} : 1.0;
    #if NUM_DIR_LIGHT_SHADOWS > 2
      if ( k1 > 0.0 ) { float k2 = ${rim(2)}; s1 = mix( s1, mix( k2 < 1.0 ? ${look(2)} : 1.0, 1.0, k2 ), k1 ); }
    #else
      s1 = mix( s1, 1.0, k1 );
    #endif
    return mix( s0, s1, k0 );
  #endif
}
#endif`

export class Sun {
  constructor(scene) {
    this.lights = []
    this.scene = scene
    this.color = new T.Color(1, 1, 1)
    this.power = 1
    this.frame = 0
  }
  /** plan: [half width, map size, meters of travel or frames between updates, how far ahead] */
  span(plan) {
    for (const l of this.lights) l.shadow.dispose?.(), l.shadow.map?.dispose(), l.target.removeFromParent(), l.removeFromParent()
    this.lights = plan.map(([half, size, wait, ahead], i) => {
      const l = new T.DirectionalLight(0xffffff, i ? 0 : 1), s = l.shadow, cam = s.camera
      l.castShadow = true
      cam.left = cam.bottom = -half
      cam.right = cam.top = half
      cam.near = 1
      cam.far = 680
      cam.updateProjectionMatrix()
      s.mapSize.set(size, size)
      s.autoUpdate = false
      s.needsUpdate = true
      const texel = (half * 2) / size
      s.bias = -(0.004 + texel * 0.9) / 680
      s.normalBias = texel * 1.1
      s.radius = i ? 1.2 : 1.6
      cam.userData.far = half > 150
      Object.assign(l.userData, { half, texel, wait, ahead, at: new T.Vector3(1e9, 0, 0) })
      this.scene.add(l, l.target)
      return l
    })
    this.stale = true
    this.tint()
  }
  tint() {
    this.lights.forEach((l, i) => (l.color.copy(this.color), (l.intensity = i ? 0 : this.power)))
  }
  follow(eye, ahead, dir) {
    const r = (this.r ??= new T.Vector3()).set(0, 1, 0).cross(dir).normalize(), u = (this.u ??= new T.Vector3()).copy(dir).cross(r)
    const c = (this.c ??= new T.Vector3())
    this.frame++
    this.lights.forEach((l, i) => {
      const { half, texel, wait, at } = l.userData, shift = l.userData.ahead
      c.copy(eye).addScaledVector(ahead, half * shift)
      if (!this.stale && (wait > 8 ? at.distanceTo(c) < wait : (this.frame + i) % wait)) return
      at.copy(c)
      // Snap to whole texels so edges do not crawl.
      const p = Math.round(c.dot(r) / texel) * texel, q = Math.round(c.dot(u) / texel) * texel
      l.target.position.set(0, 0, 0).addScaledVector(r, p).addScaledVector(u, q).addScaledVector(dir, c.dot(dir))
      l.position.copy(l.target.position).addScaledVector(dir, 340)
      l.target.updateMatrixWorld()
      l.updateMatrixWorld()
      l.shadow.needsUpdate = true
    })
    this.stale = false
  }
}
