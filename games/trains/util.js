export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
export const lerp = (a, b, t) => a + (b - a) * t
export const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const damp = (a, b, rate, dt) => lerp(b, a, Math.exp(-rate * dt))
export const approach = (a, b, step) => (a < b ? Math.min(b, a + step) : Math.max(b, a - step))
export const TAU = Math.PI * 2
export const MPH = 2.236936
export const KMH = 3.6

export function random(seed) {
  let s = seed >>> 0 || 1
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const hash = (x, y) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
/** Value noise in -1..1 with smooth derivatives. */
export function noise(x, y) {
  const xi = Math.floor(x),
    yi = Math.floor(y)
  let u = x - xi,
    v = y - yi
  u = u * u * u * (u * (u * 6 - 15) + 10)
  v = v * v * v * (v * (v * 6 - 15) + 10)
  const a = hash(xi, yi),
    b = hash(xi + 1, yi),
    c = hash(xi, yi + 1),
    d = hash(xi + 1, yi + 1)
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1
}
export function fbm(x, y, octaves = 4) {
  let sum = 0,
    amp = 0.5,
    f = 1
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise(x * f + i * 17.3, y * f - i * 9.1)
    amp *= 0.5
    f *= 2.03
  }
  return sum
}
export function ridge(x, y, octaves = 5) {
  let sum = 0,
    amp = 0.55,
    f = 1,
    weight = 1
  for (let i = 0; i < octaves; i++) {
    let n = 1 - Math.abs(noise(x * f + i * 31.7, y * f + i * 11.9))
    n *= n * weight
    weight = clamp(n * 1.8)
    sum += n * amp
    amp *= 0.5
    f *= 2.07
  }
  return sum
}
export const time = (s) => {
  const m = Math.floor(Math.abs(s) / 60)
  return (s < 0 ? '−' : '') + m + ':' + String(Math.floor(Math.abs(s) % 60)).padStart(2, '0')
}
export const clock = (s) => {
  const t = ((Math.floor(s) % 86400) + 86400) % 86400
  return [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60].map((v) => String(v).padStart(2, '0')).join(':')
}
