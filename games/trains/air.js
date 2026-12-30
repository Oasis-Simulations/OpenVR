import * as T from 'three'

/** Light, weather and time shared by every world material. */
export const air = {
  time: { value: 0 },
  sun: { value: new T.Vector3(0, 1, 0) },
  fog: { value: new T.Color(0.5, 0.55, 0.62) },
  glow: { value: new T.Color(0.7, 0.62, 0.5) },
  density: { value: 0.00012 },
  fall: { value: 0.004 },
  wet: { value: 0 },
  snow: { value: 0 },
  night: { value: 0 },
  wind: { value: 0.4 },
  indoor: { value: 1 }, // ambient reaching the train, lowered inside tunnels
  eye: { value: new T.Vector3() }, // where the player looks from
  shift: { value: new T.Vector3() }, // floating origin of the world
}
const shared = { airTime: air.time, airSun: air.sun, airFog: air.fog, airGlow: air.glow, airDensity: air.density, airFall: air.fall, airWet: air.wet, airSnow: air.snow, airNight: air.night, airWind: air.wind, airIndoor: air.indoor, airShift: air.shift, airEye: air.eye }

const VERT = `
varying vec3 vAir;
uniform float airTime, airWind; uniform vec3 airSun, airShift, airEye;`
export const FRAG = `
varying vec3 vAir;
uniform float airTime, airDensity, airFall, airWet, airSnow, airNight, airIndoor; uniform vec3 airSun, airFog, airGlow, airShift;
vec3 airApply(vec3 color, vec3 at) {
  // Eyes lose color in the dark and drift toward blue.
  float dim = dot(color, vec3(0.2126, 0.7152, 0.0722)); color = mix(color, dim * vec3(0.82, 0.98, 1.22), airNight * 0.8 * (1.0 - smoothstep(0.004, 0.09, dim)));
  vec3 v = at - cameraPosition; float d = length(v); vec3 dir = v / max(d, 0.001);
  float dy = v.y * airFall; float k = abs(dy) < 0.001 ? 1.0 : (1.0 - exp(-dy)) / dy;
  float f = 1.0 - exp(-airDensity * d * k);
  vec3 c = mix(airFog, airGlow, pow(max(dot(dir, airSun), 0.0), 7.0) * 0.75);
  return mix(color, c, clamp(f, 0.0, 1.0));
}`

const DETAIL = `#ifdef USE_NORMALMAP_TANGENTSPACE
  { vec3 dn = vec3(texture2D(normalMap, vNormalMapUv).xy * 2.0 - 1.0, 0.0); dn.xy *= normalScale; dn.z = sqrt(max(0.04, 1.0 - dot(dn.xy, dn.xy))); normal = normalize(tbn * dn); }
  #endif`
const BENT = T.ShaderChunk.envmap_physical_pars_fragment.replace('vec4 envMapColor = textureCubeUV( envMap, envMapRotation * reflectVec, roughness );', 'ENV_BEND\nvec4 envMapColor = textureCubeUV( envMap, envMapRotation * reflectVec, roughness );')

/**
 * Adds distance haze, weather and optional shader code to a stock material.
 * hooks: { uniforms, vertexHead, position, vertexEnd, head, color, rough, metal, normal, light, end }
 * `detail` reads normal maps that keep something else in blue. `env` bends the
 * world-space direction `reflectVec` before the reflection lookup.
 */
export function atmosphere(material, hooks = {}, key = '') {
  material.fog = false
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, hooks.uniforms)
    s.vertexShader =
      VERT + (hooks.vertexHead ?? '') + '\n' +
      s.vertexShader
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + (hooks.objectNormal ?? ''))
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (hooks.position ?? ''))
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n' + (hooks.world ?? ''))
        .replace(
          '#include <fog_vertex>',
          `{ vec4 airW = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
          airW = instanceMatrix * airW;
          #endif
          vAir = (modelMatrix * airW).xyz; }\n` + (hooks.vertexEnd ?? ''),
        )
    s.fragmentShader =
      FRAG + (hooks.head ?? '') + '\n' +
      s.fragmentShader
        .replace('#include <map_fragment>', '#include <map_fragment>\n' + (hooks.color ?? ''))
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + (hooks.rough ?? ''))
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + (hooks.metal ?? ''))
        .replace('#include <normal_fragment_maps>', (hooks.detail ? DETAIL : '#include <normal_fragment_maps>') + '\n' + (hooks.normal ?? ''))
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + (hooks.emissive ?? ''))
        .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + (hooks.light ?? ''))
        .replace('#include <envmap_physical_pars_fragment>', hooks.env ? BENT.replace('ENV_BEND', hooks.env) : '#include <envmap_physical_pars_fragment>')
        .replace('#include <tonemapping_fragment>', (hooks.end ?? '') + (hooks.clear ? '\n' : '\ngl_FragColor.rgb = airApply(gl_FragColor.rgb, vAir);\n') + '#include <tonemapping_fragment>')
  }
  const id = 'air/' + key + (hooks.clear ? '/clear' : '')
  material.customProgramCacheKey = () => id
  return material
}
/** Dims indirect light by a GLSL expression, for occluded places. */
export const ambient = (expr) => `{ float amb = ${expr}; reflectedLight.indirectDiffuse *= amb; reflectedLight.indirectSpecular *= amb; }`
