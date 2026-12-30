import * as T from 'three'
import { grain, surface } from './art.js'
import { atmosphere } from './air.js'

const cache = new Map()
/** Standard materials for running gear and fittings. */
export function metal(name) {
  if (cache.has(name)) return cache.get(name)
  const make = {
    chassis: () => grimy({ color: 0x383532, roughness: 0.7, metalness: 0.12 }, 1),
    wheel: () => grimy({ color: 0xb9bcbd, roughness: 0.8, metalness: 0.9 }, 0.5, true),
    gray: () => grimy({ color: 0x5d6468, roughness: 0.6, metalness: 0.3 }, 0.3),
    black: () => std({ color: 0x0c0d0e, roughness: 0.5, metalness: 0.1 }, 1),
    rubber: () => std({ color: 0x0a0a0a, roughness: 0.9 }, 1),
    trim: () => std({ color: 0xffffff, roughness: 0.5, metalness: 0.15 }),
    steel: () => std({ color: 0xb9bcbd, roughness: 0.3, metalness: 0.92 }, 0.25),
    rods: () => std({ color: 0x8b8983, roughness: 0.36, metalness: 0.92 }, 0.5),
    rust: () => std({ color: 0x5a3a2b, roughness: 0.92, metalness: 0.15 }, 2),
    chrome: () => std({ color: 0xe6e8e9, roughness: 0.1, metalness: 1 }),
    brass: () => std({ color: 0xb08a46, roughness: 0.27, metalness: 0.95 }, 0.3),
    copper: () => std({ color: 0x84553c, roughness: 0.42, metalness: 0.9 }, 0.5),
    white: () => std({ color: 0xe6e6e2, roughness: 0.5 }, 1),
    yellow: () => std({ color: 0xe0b020, roughness: 0.5 }, 1),
    red: () => std({ color: 0x9c1710, roughness: 0.45 }, 1),
    porcelain: () => std({ color: 0x6b2c1c, roughness: 0.2 }),
    glass: () => std({ color: 0x0b1013, roughness: 0.04, metalness: 0.1 }),
    lens: () => std({ color: 0xdfe6ea, roughness: 0.08, metalness: 0.6 }),
    lamp: () => new T.MeshBasicMaterial({ color: new T.Color(7, 6.4, 5.2) }),
    ditch: () => new T.MeshBasicMaterial({ color: new T.Color(6, 5.4, 4.2) }),
    tail: () => new T.MeshBasicMaterial({ color: new T.Color(5, 0.14, 0.06) }),
    dark: () => std({ color: 0x050505, roughness: 1 }),
    wood: () => scan('weathered_brown_planks', { roughness: 0.75 }),
    coal: () => scan('gravel_stones', { color: 0x1a1a1c, roughness: 0.42, metalness: 0.15 }),
    grain: () => std({ color: 0x8a8f91, roughness: 0.62, metalness: 0.4 }, 1),
  }[name]
  const m = make()
  m.name = name
  cache.set(name, m)
  return m
}
const lit = { light: 'reflectedLight.indirectDiffuse *= airIndoor; reflectedLight.indirectSpecular *= airIndoor;', color: 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.83, 0.88), 0.0);' }
/** Metal under the floor: dry brake dust and mud over oily steel. `polish` keeps pale areas bright. */
function grimy(options, bump, polish = false) {
  const m = new T.MeshStandardMaterial({ ...options, vertexColors: true, normalMap: grain() })
  m.normalScale.setScalar(bump * 0.35)
  return atmosphere(m, {
    vertexHead: 'varying vec3 vPart, vPartN;', vertexEnd: 'vPart = position; vPartN = objectNormal;',
    head: `varying vec3 vPart, vPartN; float gDust, gOil;
      float gh(vec2 p){ uvec2 q = uvec2(ivec2(p)) * uvec2(1597334673u, 3812015801u); uint n = (q.x ^ q.y) * 1597334673u; return float(n >> 8) / 16777215.0; }
      float gn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(gh(i), gh(i + vec2(1, 0)), f.x), mix(gh(i + vec2(0, 1)), gh(i + vec2(1, 1)), f.x), f.y); }`,
    color: `{ vec2 gp = vec2(vPart.z + vPart.x * 0.8, vPart.y + vPart.x * 0.3) + 60.0; float g1 = gn(gp * 3.1) * 0.55 + gn(gp * 17.0) * 0.45, g2 = gn(gp * vec2(23.0, 6.0) + 30.0);
      ${polish ? 'float keep = smoothstep(0.3, 0.5, vColor.r); gDust = (0.25 + 0.4 * g1) * (1.0 - keep); gOil = 0.0;' : 'gDust = clamp((g1 * 0.85 + 0.28 * smoothstep(1.3, 0.2, vPart.y) + 0.35 * smoothstep(0.5, 1.0, vPartN.y) - 0.18) * smoothstep(3.0, 1.3, vPart.y), 0.0, 0.85); gOil = smoothstep(0.62, 0.8, g2 * 0.6 + g1 * 0.4) * (1.0 - gDust);'}
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.135, 0.104, 0.078) * (0.7 + 0.5 * g1) * (0.55 + 0.45 * min(1.0, vColor.g * 1.4)), gDust);
      diffuseColor.rgb *= 1.0 - 0.6 * gOil; }`,
    rough: 'roughnessFactor = mix(roughnessFactor, 0.95, gDust); roughnessFactor = mix(roughnessFactor, 0.32, gOil);' + (polish ? ' roughnessFactor = mix(roughnessFactor, 0.27, smoothstep(0.3, 0.5, vColor.r));' : ''),
    metal: polish ? 'metalnessFactor = mix(0.15, 0.95, smoothstep(0.3, 0.5, vColor.r));' : 'metalnessFactor *= 1.0 - gDust;',
    light: lit.light,
  }, polish ? 'wheel' : 'grimy')
}
function std(options, bump = 0) {
  const m = new T.MeshStandardMaterial({ ...options, vertexColors: true })
  if (bump) (m.normalMap = grain()), m.normalScale.setScalar(bump * 0.35)
  return atmosphere(m, lit, 'metal')
}
function scan(id, options) {
  return atmosphere(new T.MeshStandardMaterial({ ...options, ...surface(id), vertexColors: true }), lit, 'metal')
}
/** Solid painted panels that match a livery color, for hoods and boilers. */
export function enamel(color, options = {}) {
  const key = 'enamel' + color + JSON.stringify(options)
  if (!cache.has(key)) {
    const { wear = 0.2, ...rest } = options
    const m = new T.MeshPhysicalMaterial({ color, roughness: 0.38, clearcoat: 0.42, clearcoatRoughness: 0.24, normalMap: grain(), vertexColors: true, side: T.DoubleSide, ...rest })
    m.normalScale.setScalar(0.05)
    cache.set(key, atmosphere(m, {
      uniforms: { wear: { value: wear } },
      vertexHead: 'varying vec3 vPart, vPartN;', vertexEnd: 'vPart = position; vPartN = objectNormal;',
      head: `varying vec3 vPart, vPartN; uniform float wear; float eDirt;
        float eh(vec2 p){ uvec2 q = uvec2(ivec2(p)) * uvec2(1597334673u, 3812015801u); uint n = (q.x ^ q.y) * 1597334673u; return float(n >> 8) / 16777215.0; }
        float en(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(eh(i), eh(i + vec2(1, 0)), f.x), mix(eh(i + vec2(0, 1)), eh(i + vec2(1, 1)), f.x), f.y); }`,
      color: `vec2 ep = vec2(vPart.z, vPart.y + vPart.x * 0.7) + 60.0; float eg = en(ep * vec2(1.7, 1.1)) * 0.5 + en(ep * vec2(7.0, 2.0)) * 0.3 + en(ep * 29.0) * 0.2;
        float eRun = en(vec2(vPart.z * 9.0 + 40.0, vPart.y * 0.5 + 20.0)) * en(vec2(vPart.z * 31.0 + 90.0, vPart.y * 0.9 + 20.0)); diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), diffuseColor.rgb, 0.86) * 0.92; eDirt = clamp(wear * (eg * 0.9 + eRun * 0.9 + smoothstep(2.4, 0.6, vPart.y) * 0.8 + smoothstep(0.6, 1.0, vPartN.y) * 0.4), 0.0, 0.9); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.1, 0.085, 0.07), eDirt);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.83, 0.88), airSnow * smoothstep(0.7, 0.95, vPartN.y) * 0.8);`,
      rough: 'roughnessFactor = mix(roughnessFactor, 0.85, eDirt); roughnessFactor *= mix(1.0, 0.5, airWet);',
      // Dust and orange peel break up the mirror image seen along a panel.
      light: 'float eGraze = mix(0.3, 1.0, smoothstep(0.02, 0.45, abs(dot(geometryNormal, geometryViewDir)))); reflectedLight.indirectSpecular *= eGraze; clearcoatSpecularIndirect *= eGraze;' + lit.light,
    }, 'enamel'))
  }
  return cache.get(key)
}
