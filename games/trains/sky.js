import * as T from 'three'
import { skyInfo, skyTexture } from './art.js'
import { FRAG, air } from './air.js'
import { reflect, unreflect } from './interior.js'
import { Sun } from './sunlight.js'
import { clamp } from './util.js'

// Sky scan, sun and exposure for each hour and kind of weather.
const CLEAR = 'kloofendal_43d_clear_puresky',
  FAIR = 'kloofendal_48d_partly_cloudy_puresky',
  GRAY = 'kloofendal_overcast_puresky',
  SUNSET = 'belfast_sunset_puresky',
  DAWN = 'qwantani_dawn_puresky',
  NIGHT = 'qwantani_night_puresky'
const LOOK = {
  day: { sky: CLEAR, gain: 1, sun: [4.6, 4.35, 3.95], exposure: 1.12 },
  dawn: { sky: DAWN, gain: 0.85, sun: [2.6, 1.75, 1.1], exposure: 1.25, low: 0.2 },
  gold: { sky: SUNSET, gain: 0.95, sun: [3.9, 2.35, 1.15], exposure: 1.18, low: 0.235 },
  night: { sky: NIGHT, gain: 0.045, sun: [0.15, 0.19, 0.27], exposure: 2.9, night: 1, tint: [0.72, 0.92, 1.3] },
}
export function lookFor(hour, weather) {
  const l = { night: 0, ...LOOK[hour], fog: 0.00008, fall: 0.0035, wet: 0, snow: 0, wind: 0.35 }
  const dull = hour === 'night' ? 0.024 : hour === 'day' ? 0.8 : 0.42
  if (weather === 'cloud') {
    if (hour === 'day') l.sky = FAIR
    l.fog = 0.00013
  } else if (weather === 'rain') Object.assign(l, { sky: GRAY, gain: dull * 0.72, sun: l.sun.map((v) => v * 0.06), fog: 0.00055, fall: 0.002, wet: 1, wind: 1, dull: true })
  else if (weather === 'fog') Object.assign(l, { sky: GRAY, gain: dull, sun: l.sun.map((v) => v * 0.1), fog: 0.0042, fall: 0.006, wind: 0.12, wet: 0.35, dull: true })
  else if (weather === 'snow') Object.assign(l, { sky: GRAY, gain: dull * 1.05, sun: l.sun.map((v) => v * 0.1), fog: 0.0011, fall: 0.002, snow: 1, wind: 0.55, dull: true })
  if (l.dull && hour !== 'day' && hour !== 'night') l.tint = [1.1, 0.95, 0.86]
  return l
}

const DOME = {
  vertexShader: `varying vec3 vDir; varying vec3 vAir; void main(){ vDir = position; vAir = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }`,
  fragmentShader:
    `uniform sampler2D map; uniform float yaw, rows, gain, disc, haze; uniform vec3 tint, below;` +
    FRAG.replace('varying vec3 vAir;', 'varying vec3 vAir; varying vec3 vDir;') +
    `
    float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec3 d = normalize(vDir);
      float u = (atan(d.z, d.x) + yaw) / 6.2831853, v = acos(clamp(d.y, -1.0, 1.0)) / 3.14159265;
      vec2 at = vec2(u, 1.0 - min(v, rows - 0.004) / rows);
      vec3 q = textureLod(map, at, 0.0).rgb; q *= q;
      vec3 c = q / max(vec3(0.004), 1.0 - q) * gain * tint;
      // The scan clips the sun. Draw a clean disc with a soft corona.
      float s = dot(d, airSun);
      c += disc * (vec3(1.0, 0.93, 0.8) * smoothstep(0.999978, 0.999988, s) * 60.0 + airGlow * pow(max(s, 0.0), 900.0) * 1.4);
      vec3 hz = mix(airFog, airGlow, pow(max(s, 0.0), 7.0) * 0.75);
      c = mix(c, hz, haze * exp(-max(d.y, 0.0) * mix(16.0, 2.2, haze * haze)));
      c = mix(c, below, smoothstep(0.0, -0.03, d.y));
      gl_FragColor = vec4(c + (grain(gl_FragCoord.xy) - 0.5) * 0.004, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
}

export class Sky {
  constructor(renderer, scene) {
    this.renderer = renderer
    this.scene = scene
    this.pmrem = new T.PMREMGenerator(renderer)
    this.uniforms = {
      map: { value: null }, yaw: { value: 0 }, rows: { value: 0.56 }, gain: { value: 1 }, disc: { value: 1 }, haze: { value: 0.3 },
      tint: { value: new T.Vector3(1, 1, 1) }, below: { value: new T.Color(0.2, 0.2, 0.18) },
      airTime: air.time, airSun: air.sun, airFog: air.fog, airGlow: air.glow, airDensity: air.density, airFall: air.fall, airWet: air.wet, airSnow: air.snow, airNight: air.night, airIndoor: air.indoor, airShift: air.shift,
    }
    const mat = new T.ShaderMaterial({ ...DOME, uniforms: this.uniforms, side: T.BackSide, depthWrite: false, depthTest: true })
    this.dome = new T.Mesh(new T.SphereGeometry(1, 48, 32), mat)
    this.dome.frustumCulled = false
    this.dome.renderOrder = -5
    scene.add(this.dome)
    this.sun = new Sun(scene)
    this.textures = new Map()
  }
  async set(hour, weather, { heading = 0, ground = [0.1, 0.1, 0.07] } = {}) {
    const look = (this.look = lookFor(hour, weather))
    if (!this.textures.has(look.sky)) this.textures.set(look.sky, await skyTexture(look.sky))
    if (this.look !== look) return
    const info = skyInfo(look.sky),
      u = this.uniforms
    // Turn the sky so the sun lights the train from ahead and to one side.
    const [sx, sy, sz] = info.sun
    const from = Math.atan2(sz, sx),
      to = heading - Math.PI / 2 + (hour === 'day' ? 0.85 : 0.62)
    u.yaw.value = from - to
    const el = look.low ?? Math.asin(clamp(sy, 0.12, 0.92)),
      flat = Math.cos(el)
    air.sun.value.set(Math.cos(to) * flat, Math.sin(el), Math.sin(to) * flat).normalize()
    u.map.value = this.textures.get(look.sky)
    u.rows.value = info.rows
    u.gain.value = look.gain
    u.disc.value = look.dull ? 0 : look.night ? 0.004 : 1
    u.tint.value.set(...(look.tint ?? [1, 1, 1]))
    const h = info.horizon
    const tint = look.tint ?? [1, 1, 1]
    air.fog.value.setRGB(h[0] * look.gain * tint[0], h[1] * look.gain * tint[1], h[2] * look.gain * tint[2])
    if (look.dull) air.fog.value.multiplyScalar(1.05)
    const s = look.sun
    air.glow.value.copy(air.fog.value)
    if (!look.dull) air.glow.value.add(new T.Color(s[0] * 0.13, s[1] * 0.12, s[2] * 0.1))
    air.density.value = look.fog
    air.fall.value = look.fall
    air.wet.value = look.wet
    air.snow.value = look.snow
    air.night.value = look.night
    air.wind.value = look.wind
    u.haze.value = look.dull ? (weather === 'fog' ? 1 : 0.8) : 0.3
    const peak = Math.max(...s)
    this.sun.color.setRGB(s[0] / peak, s[1] / peak, s[2] / peak)
    this.sun.power = peak
    this.sun.tint()
    this.sun.stale = true
    // Ground bounce for reflections and undersides.
    const e = (info.light[1] * look.gain + s[1] * Math.sin(el)) / Math.PI
    u.below.value.setRGB(ground[0] * e, ground[1] * e, ground[2] * e)
    if (look.snow) u.below.value.setRGB(0.75 * e, 0.77 * e, 0.8 * e)
    // Average radiance above and below the horizon, for lighting interiors.
    this.ambient = { sky: new T.Color(...info.light.map((v, i) => (v * look.gain * tint[i]) / Math.PI)), ground: u.below.value, toward: air.sun.value }
    this.beam = new T.Color(...s)
    this.changes = (this.changes ?? 0) + 1
    this.bake()
    return look
  }
  /** Takes the reflections seen inside a cab or coach. */
  snapshot(room, matrix) {
    const u = this.uniforms, disc = u.disc.value
    u.disc.value = 0
    reflect(this.pmrem, this.scene, room, matrix)
    u.disc.value = disc
  }
  /** Starts over after the browser has replaced a lost graphics context. */
  reset() {
    this.pmrem = new T.PMREMGenerator(this.renderer)
    this.env = null
    this.changes++
    unreflect()
    this.bake()
  }
  bake() {
    const scene = new T.Scene(),
      u = this.uniforms,
      disc = u.disc.value
    u.disc.value = 0
    scene.add(this.dome)
    const old = this.env
    const xr = this.renderer.xr.enabled
    this.renderer.xr.enabled = false
    this.env = this.pmrem.fromScene(scene, 0, 0.1, 10)
    this.renderer.xr.enabled = xr
    old?.dispose()
    u.disc.value = disc
    this.scene.add(this.dome)
    this.scene.environment = this.env.texture
  }
}
