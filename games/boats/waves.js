// Wind waves use metres and seconds. The renderer and the buoyancy sampler
// use exactly the same phase, so a crest lifts the bow before the stern.
export const waves = [
  [0.254, 0.142, 1.49, 0.246],
  [-0.171, 0.39, 1.89, 0.156],
  [0.61, -0.23, 2.38, 0.109],
  [-0.43, -0.71, 2.71, 0.064],
  [1.16, 0.55, 3.25, 0.042],
  [0.93, -1.75, 3.99, 0.02],
]
// Each curtain at the arch sends waves across the channel. The amplitude
// and its radial derivative both taper to zero at the edge of the pool.
function waterfallWave(x, z, t) {
  const d2 = x * x + z * z
  if (d2 >= 112 * 112) return 0
  const radius = Math.sqrt(d2 + 1)
  return 0.83 * (1 - radius / 112) ** 2 * Math.sin(0.317 * radius - 2.83 * t)
}
export function surface(x, z, t, chop = 1, cascades) {
  let y = 0
  for (const w of waves) y += w[3] * Math.sin(w[0] * x + w[1] * z + w[2] * t)
  if (cascades) {
    const a = cascades[0],
      b = cascades[1]
    y += waterfallWave(x - a.x, z - a.z, t) + waterfallWave(x - b.x, z - b.z, t)
  }
  return y * chop
}
export const waveGLSL = `
uniform vec4 cascades;
vec3 waterfallWave(vec2 p,float t) {
  float d=dot(p,p);
  if(d>=12544.)return vec3(0.);
  float r=sqrt(d+1.);
  float a=.317*r-2.83*t;
  float f=1.-r/112.;
  return .83*f*vec3(f*sin(a),p/r*(f*.317*cos(a)-2./112.*sin(a)));
}
vec3 wavesAt(vec2 p,float t) {
  vec3 w=vec3(0.);
  ${waves
    .map(
      ([x, z, f, h]) => `{
    vec2 k=vec2(${x},${z});
    float a=dot(p,k)+${f}*t;
    w+=vec3(sin(a),k*cos(a))*${h};
  }`,
    )
    .join('\n')}
  if(cascades.x<5000.) w+=waterfallWave(p-cascades.xy,t)+waterfallWave(p-cascades.zw,t);
  return w;
}`
// Analytic partial derivatives also used by the wave shader. Reuse a
// caller-owned target when sampling several hundred floating markers.
export function swell(x, z, t, chop, target, cascades) {
  let h = 0,
    dx = 0,
    dz = 0
  for (const w of waves) {
    const a = x * w[0] + z * w[1] + t * w[2]
    const scale = w[3] * chop
    const slope = Math.cos(a) * scale
    h += Math.sin(a) * scale
    dx += w[0] * slope
    dz += w[1] * slope
  }
  if (cascades)
    for (const p of cascades) {
      const u = x - p.x,
        v = z - p.z,
        d = u * u + v * v
      if (d >= 112 * 112) continue
      const r = Math.sqrt(d + 1),
        a = 0.317 * r - 2.83 * t,
        f = 1 - r / 112
      const slope = (0.83 * f * chop * (f * 0.317 * Math.cos(a) - (2 / 112) * Math.sin(a))) / r
      dx += u * slope
      dz += v * slope
      h += 0.83 * f * f * chop * Math.sin(a)
    }
  target.set(-dx, h, -dz)
  return target
}
