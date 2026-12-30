import * as T from 'three'
import { finishMap, picture, surface } from './art.js'
import { atmosphere } from './air.js'
import { bakes } from './bakes.js'

const dot = (v) => {
  const t = new T.DataTexture(new Uint8Array([v, v, v, 255]), 1, 1)
  t.needsUpdate = true
  return t
}
/** Light inside the vehicle someone is sitting in, shared by every surface of it. */
export const cabin = {
  inv: { value: new T.Matrix4() },
  lo: { value: new T.Vector3(-1.4, 1, -9) },
  hi: { value: new T.Vector3(1.4, 3.6, -6) },
  mid: { value: new T.Vector3(0, 2.6, -7) },
  turn: { value: new T.Matrix3() }, // which way the vehicle faced when its reflections were taken
  bake: { value: dot(0) }, // share of light reaching each surface from the sky, the ground and the lamps (or the fire)
  gain: { value: new T.Vector3() }, // undoes the sheet's packing; zero while there is no sheet
  mean: { value: new T.Vector3(0.25, 0.08, 0.3) },
  sky: { value: new T.Color(0.6, 0.7, 0.9) },
  ground: { value: new T.Color(0.2, 0.2, 0.15) },
  lamp: { value: new T.Color(0, 0, 0) },
  glow: { value: new T.Color(0, 0, 0) },
  beam: { value: new T.Color(0, 0, 0) }, // sunlight scattered around inside
  fire: { value: new T.Vector4(0, 1.6, 0, 0) },
  flame: { value: new T.Color(1, 0.36, 0.09) },
  night: { value: 0 },
  wear: { value: null },
}
const uniforms = {
  cabInv: cabin.inv, cabLo: cabin.lo, cabHi: cabin.hi, cabMid: cabin.mid, cabTurn: cabin.turn, cabBake: cabin.bake, cabMean: cabin.mean, cabGain: cabin.gain,
  cabSky: cabin.sky, cabGround: cabin.ground, cabLamp: cabin.lamp, cabGlow: cabin.glow, cabBeam: cabin.beam, cabFire: cabin.fire, cabFlame: cabin.flame, cabNight: cabin.night, cabWear: cabin.wear,
}
const HEAD = `uniform mat4 cabInv; uniform vec3 cabLo, cabHi, cabMid, cabMean, cabGain, cabSky, cabGround, cabLamp, cabGlow, cabBeam, cabFlame; uniform mat3 cabTurn; uniform vec4 cabFire; uniform float cabNight;
  uniform sampler2D cabBake, cabWear; varying vec2 vBake, vKit; uniform float wear; vec3 cabHere; vec3 cabWorn;`
// Reflections were taken from one point. Trace to the walls so they line up from anywhere.
const BEND = `{ vec3 rd = normalize(mat3(cabInv) * reflectVec), rp = (cabInv * vec4(vAir, 1.0)).xyz; rd += step(abs(rd), vec3(1e-4)) * 1e-4;
  vec3 rf = (mix(cabLo, cabHi, step(0.0, rd)) - rp) / rd; float rt = max(0.02, min(rf.x, min(rf.y, rf.z))); reflectVec = normalize(cabTurn * mix(rd, normalize(rp + rd * rt - cabMid), step(all(greaterThan(rp, cabLo)) && all(lessThan(rp, cabHi)) ? 0.5 : 2.0, 1.0))); }`
// The curve on daylight lifts deep shade, much as eyes do on stepping inside.
// Hands, sun and dust leave their mark. Real black plastic still returns some light.
const COLOR = `
  cabHere = vBake.x > 0.0 ? texture2D(cabBake, vBake).rgb : vec3(0.0); cabHere *= cabHere * cabGain; cabHere.rg = 1.7 * pow(cabHere.rg, vec2(0.74));
  cabWorn = texture2D(cabWear, vKit * 0.55).rgb * vec3(1.0, texture2D(cabWear, vKit.yx * 1.3 + 0.37).g, 1.0);`
const AFTER = `
  #ifdef USE_NORMALMAP
  roughnessFactor *= mix(1.0, texture2D(normalMap, vNormalMapUv).b * 2.0, 0.6);
  #endif
  { vec3 wn = inverseTransformDirection(normalize(vNormal), viewMatrix); float up = smoothstep(0.55, 0.95, wn.y), corner = vBake.x > 0.0 ? smoothstep(0.75, 0.1, (cabHere.r + cabHere.g) / (cabMean.r + cabMean.g)) : 0.0;
    float dusty = (up * 0.16 + corner * 0.1) * cabWorn.b * wear + corner * 0.1 * wear;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.19, 0.17, 0.145), dusty); diffuseColor.rgb *= 1.0 + (cabWorn.r - 0.5) * 0.07 * wear; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.25 + 0.03, cabWorn.g * 0.3 * wear);
    roughnessFactor = clamp(roughnessFactor + (cabWorn.r - 0.45) * 0.2 * wear + dusty * 0.5 + cabWorn.g * 0.08 * wear, 0.05, 1.0); }`
const LIGHT = `{
  vec3 cq = (cabInv * vec4(vAir, 1.0)).xyz, cn = mat3(cabInv) * inverseTransformDirection(normal, viewMatrix);
  #ifdef FLAT_SHADED
  vec3 cg = cn;
  #else
  vec3 cg = mat3(cabInv) * inverseTransformDirection(normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0), viewMatrix);
  #endif
  // Surfaces that move, such as hands, take the average light at the desk.
  vec3 lit = vBake.x > 0.0 ? cabHere * (1.0 + 0.7 * dot(cn - cg, vec3(0.0, 0.7, -0.7))) : cabMean * (0.72 + 0.5 * dot(cn, normalize(vec3(0.0, 0.75, -0.65))));
  vec3 e = (lit.r * cabSky + lit.g * cabGround + (lit.r * 0.5 + lit.g) * cabBeam) * airIndoor + lit.b * cabLamp + (lit.r + 0.05) * cabGlow;
  vec3 cl = cabFire.xyz - cq; float c2 = dot(cl, cl);
  e += cabFlame * cabFire.w * max(0.1 + 0.9 * dot(cn, cl) / sqrt(c2), 0.0) / (c2 + 0.25);
  reflectedLight.indirectDiffuse = material.diffuseContribution * max(e, vec3(0.0));
  float so = clamp((lit.r + lit.g + lit.b * 0.4) / (cabMean.r + cabMean.g + cabMean.b * 0.4), 0.0, 1.0);
  reflectedLight.indirectSpecular *= mix(0.35, 1.0, sqrt(so)) * mix(0.2, 1.0, airIndoor);
}`

/** Lights a material as part of the interior. */
export function lit(material, extra = {}, key = '', wear = 0) {
  material.userData.lit = true
  material.envMap = env
  rooms.add(material)
  return atmosphere(material, {
    ...extra,
    detail: !extra.plain,
    uniforms: { ...uniforms, wear: { value: wear }, ...extra.uniforms },
    vertexHead: '\nuniform vec3 cabGain;\n#ifndef USE_UV1\n attribute vec2 uv1;\n#endif\nvarying vec2 vBake, vKit;' + (extra.vertexHead ?? ''),
    vertexEnd: 'vBake = uv1 * step(0.0001, cabGain.x); vKit = uv;' + (extra.vertexEnd ?? ''),
    head: HEAD + (extra.head ?? ''),
    color: COLOR + (extra.color ?? ''),
    metal: (extra.plain ? '' : AFTER) + 'diffuseColor.rgb = diffuseColor.rgb * 0.97 + 0.012 * (1.0 - metalnessFactor);',
    env: BEND,
    light: LIGHT,
  }, 'lit' + key)
}
const rooms = new Set()
/** Copies of an interior material need its reflections kept up to date too. */
export const adopt = (material) => rooms.add(material)
let env = null
/** Gives every interior surface the reflections taken from inside this vehicle. */
export function mirror(texture) {
  env = texture
  for (const m of rooms) m.envMap = texture
}

const store = new Map()
// detail scan, repeats per meter, bump, roughness, metalness, wear
const FINISH = {
  paint: ['peel', 2.2, 0.22, 0.42, 0, 1], // sprayed steel and fiberglass
  matte: ['mould', 5, 0.5, 0.62, 0, 1], // grained molding
  plastic: ['mould', 9, 0.22, 0.4, 0, 0.8],
  metal: ['brushed', 3, 0.12, 0.24, 0.95, 0.7],
  brushed: ['brushed', 2.5, 0.35, 0.42, 0.9, 1],
  soft: ['leather', 3.2, 0.75, 0.5, 0, 0.7],
  cloth: ['cloth', 3.5, 0.9, 0.95, 0, 0.6],
  rubber: ['rubber', 4, 0.35, 0.66, 0, 0.8],
  floor: ['rubber', 1.6, 0.6, 0.72, 0, 1],
  tread: ['tread', 1.6, 0.9, 0.5, 0.75, 1],
  moquette: ['cloth', 5, 0.9, 0.95, 0, 0.5],
  carpet: ['cloth', 2.6, 1, 0.98, 0, 1],
  veneer: ['peel', 1.4, 0.1, 0.3, 0, 0.6],
}
const PATTERN = {
  // Woven seat cloth: a small repeating figure with uneven yarn.
  moquette: `{ vec2 p = vKit / 0.034; vec2 i = floor(p), f = fract(p) - 0.5; float odd = mod(i.x + i.y, 2.0), yarn = texture2D(cabWear, vKit * 3.1).r, near = 1.0 - smoothstep(0.1, 0.4, fwidth(p.x) + fwidth(p.y));
    float fig = smoothstep(0.36, 0.3, abs(f.x) + abs(f.y)) - smoothstep(0.17, 0.11, abs(f.x) + abs(f.y)) * (0.4 + odd * 0.6);
    diffuseColor.rgb *= 0.92 + (fig * mix(0.55, -0.28, odd)) * near + (yarn - 0.5) * 0.3; diffuseColor.rgb += fig * odd * near * vec3(0.022, 0.016, 0.008); }`,
  carpet: `{ float a = texture2D(cabWear, vKit * 2.3).r, b = texture2D(cabWear, vKit.yx * 9.0 + 0.3).r; diffuseColor.rgb *= 0.72 + a * 0.3 + b * 0.3; }`,
  // Polished veneer: long grain, darker pores, slow drift in tone.
  veneer: `{ vec2 k = vKit + 0.02 * vec2(texture2D(cabWear, vKit * vec2(0.9, 0.35)).r, 0.0); float a = texture2D(cabWear, k * vec2(3.2, 0.16)).r, b = texture2D(cabWear, k.yx * vec2(0.5, 11.0) + 0.21).r, c = texture2D(cabWear, k * vec2(38.0, 1.1) + 0.6).r;
    diffuseColor.rgb *= mix(vec3(0.5, 0.42, 0.36), vec3(1.32, 1.24, 1.12), smoothstep(0.2, 0.8, a * 0.62 + b * 0.38)) * (1.0 - 0.3 * smoothstep(0.55, 0.85, c)); }`,
}
/** Interior finishes. Color comes from the parts themselves. */
export function finish(name) {
  if (store.has(name)) return store.get(name)
  let m
  if (name === 'glass') m = lit(new T.MeshPhysicalMaterial({ color: 0x050607, roughness: 0.06, transparent: true, opacity: 0.1, depthWrite: false }), { plain: true }, 'glass')
  else if (FINISH[name]) {
    const [scan, repeat, bump, roughness, metalness, wear] = FINISH[name]
    m = new T.MeshStandardMaterial({ vertexColors: true, roughness, metalness, normalMap: finishMap(scan, repeat) })
    m.normalScale.setScalar(bump)
    lit(m, PATTERN[name] ? { color: PATTERN[name] } : {}, PATTERN[name] ? name : 'kit', wear)
  } else {
    const [id, o, bump] = { wood: ['weathered_brown_planks', { roughness: 0.75 }, 1], coal: ['gravel_stones', { color: 0x1c1c1e, roughness: 0.4, metalness: 0.2 }, 1.4] }[name]
    m = new T.MeshStandardMaterial({ vertexColors: true, ...surface(id), ...o })
    m.normalScale.setScalar(bump)
    lit(m, { plain: true, vertexEnd: 'vMapUv *= 1.6; vNormalMapUv *= 1.6;' }, 'scan')
  }
  // Near faces cast the shadow, so walls and ceilings stay light-tight at the corners.
  m.shadowSide = T.FrontSide
  m.name = name
  cabin.wear.value ??= finishMap('wear')
  store.set(name, m)
  return m
}

const sheets = new Map()
/** Loads the light worked out for one interior. Falls back to an even light. */
export async function baked(room) {
  const b = bakes[room.id]
  if (!b || b.hash !== room.layout?.hash) {
    if (b) console.warn('Baked light is out of date for ' + room.id)
    return
  }
  if (!sheets.has(room.id)) {
    const t = new T.Texture()
    t.flipY = false
    t.colorSpace = T.NoColorSpace
    t.minFilter = T.LinearMipmapLinearFilter
    t.anisotropy = 4
    sheets.set(room.id, picture(b.src).then((i) => ((t.image = i), (t.needsUpdate = true), t)))
  }
  const sheet = await sheets.get(room.id)
  Object.assign(room, { mean: b.mean.map((v, i) => (i < 2 ? 1.7 * v ** 0.74 : v)), gain: b.gain, glow: sheet })
}
export const forget = (id) => {
  sheets.get(id)?.then((t) => t.dispose())
  sheets.delete(id)
}

const N = new T.Vector3(), S = new T.Vector3(), Q = new T.Quaternion(), M = new T.Matrix4()
/**
 * Points the shared light at this vehicle. `lamp` is the ceiling light, `night`
 * runs from 0 in daylight to 1 in the dark, `sun` is the sun's color times power.
 */
export function light(room, matrix, { ambient, sun, lamp = 0, night = 0 }) {
  cabin.inv.value.copy(matrix).invert()
  const [a, b] = room.space
  cabin.lo.value.fromArray(a)
  cabin.hi.value.fromArray(b)
  cabin.bake.value = room.glow ?? blank
  cabin.mean.value.fromArray(room.mean ?? [0.22, 0.06, 0.32])
  room.glow ? cabin.gain.value.fromArray(room.gain) : cabin.gain.value.setScalar(0)
  // Eyes adapt to the room, not to the glare outside.
  cabin.sky.value.copy(ambient.sky).multiplyScalar(ADAPT)
  cabin.ground.value.copy(ambient.ground).multiplyScalar(ADAPT)
  cabin.night.value = night
  cabin.glow.value.setRGB(0.05, 0.075, 0.1).multiplyScalar(night * 0.25)
  // Sun that falls through the windows brightens everything a little.
  N.copy(ambient.toward).transformDirection(cabin.inv.value)
  const through = Math.max(0, -N.z) * 0.8 + Math.abs(N.x) * 0.45
  cabin.beam.value.copy(sun).multiplyScalar(0.12 * through * ADAPT)
  if (room.furnace) {
    // The third part of the sheet holds firelight here, so the lamp is a plain point.
    cabin.lamp.value.setRGB(1, 0.36, 0.09).multiplyScalar(room.furnace.heat * 2.2)
    cabin.fire.value.set(...room.dome, lamp * 0.5)
    cabin.flame.value.setRGB(1, 0.8, 0.55)
  } else {
    cabin.lamp.value.setRGB(1, 0.86, 0.68).multiplyScalar(lamp)
    cabin.fire.value.w = 0
  }
}
const ADAPT = 1.6, blank = cabin.bake.value
let taken = null
/** Records what the interior reflects, from about where its occupant sits. */
export function reflect(generator, scene, room, matrix) {
  const [a, b] = room.space
  cabin.mid.value.set((a[0] + b[0]) / 2, room.eye[1] - 0.1, Math.min(room.eye[2] - 0.25, (a[2] + b[2]) / 2 + 0.4))
  N.copy(cabin.mid.value).applyMatrix4(matrix)
  cabin.turn.value.setFromMatrix4(M.extractRotation(matrix))
  const old = taken
  taken = generator.fromScene(scene, 0, 0.05, 4000, { position: N })
  mirror(taken.texture)
  old?.dispose()
}
export const unreflect = () => {
  mirror(null)
  taken?.dispose()
  taken = null
}
