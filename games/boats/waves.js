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
export function surface(x, z, t, chop = 1) {
  let y = 0
  for (const w of waves) y += w[3] * Math.sin(w[0] * x + w[1] * z + w[2] * t)
  return y * chop
}
export const waveGLSL = `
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
  return w;
}`
// Analytic partial derivatives also used by the wave shader. Reuse a
// caller-owned target when sampling several hundred floating markers.
export function swell(x, z, t, chop, target) {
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
  target.set(-dx, h, -dz)
  return target
}
