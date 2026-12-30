import * as T from 'three'

/** Share of the usual roundness, lowered while outsides are built for a headset. */
export const finesse = { k: 1 }
// Smooth-edged solids for things seen up close. Everything is in meters.

function solid(pos, nor, uv, idx) {
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  return g
}

/** Block with softened edges. n = 0 is one bevel strip shaded as a curve. */
export function block(w, h, d, r, n = 0) {
  const H = [w / 2, h / 2, d / 2], pos = [], nor = [], uv = [], idx = []
  r = Math.min(r, H[0] * 0.98, H[1] * 0.98, H[2] * 0.98)
  const v = (p, m) => (pos.push(...p), nor.push(...m), uv.push(0, 0), pos.length / 3 - 1)
  // Turn each face outward whatever order its corners came in.
  const tri = (a, b, c) => {
    const A = pos.slice(a * 3, a * 3 + 3), B = pos.slice(b * 3, b * 3 + 3), C = pos.slice(c * 3, c * 3 + 3)
    const u = B.map((q, i) => q - A[i]), w2 = C.map((q, i) => q - A[i])
    const x = [u[1] * w2[2] - u[2] * w2[1], u[2] * w2[0] - u[0] * w2[2], u[0] * w2[1] - u[1] * w2[0]]
    const m = [0, 1, 2].map((i) => nor[a * 3 + i] + nor[b * 3 + i] + nor[c * 3 + i])
    x[0] * m[0] + x[1] * m[1] + x[2] * m[2] < 0 ? idx.push(a, c, b) : idx.push(a, b, c)
  }
  const quad = (a, b, c, e) => (tri(a, b, c), tri(a, c, e))
  if (!n) {
    const at = {}
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
      const s = [x, y, z]
      at[s] = [0, 1, 2].map((k) => v(s.map((q, i) => q * (i === k ? H[i] : H[i] - r)), s.map((q, i) => (i === k ? q : 0))))
      tri(...at[s])
    }
    for (let k = 0; k < 3; k++) {
      const a = (k + 1) % 3, b = (k + 2) % 3, c = (i, j, l) => { const s = [0, 0, 0]; s[k] = i; s[a] = j; s[b] = l; return at[s] }
      for (const e of [-1, 1]) quad(c(e, -1, -1)[k], c(e, 1, -1)[k], c(e, 1, 1)[k], c(e, -1, 1)[k])
      for (const i of [-1, 1]) for (const j of [-1, 1]) quad(c(-1, i, j)[a], c(1, i, j)[a], c(1, i, j)[b], c(-1, i, j)[b])
    }
  } else {
    // Each side carries a grid that wraps half way round its edges.
    const steps = []
    for (let i = 0; i <= n; i++) steps.push([-1, (-Math.PI / 4) * (1 - i / n)])
    for (let i = 0; i <= n; i++) steps.push([1, (Math.PI / 4) * (i / n)])
    const N = steps.length
    for (let k = 0; k < 3; k++) for (const e of [-1, 1]) {
      const a = (k + 1) % 3, b = (k + 2) % 3, base = pos.length / 3
      for (const [sa, ta] of steps) for (const [sb, tb] of steps) {
        const m = [0, 0, 0]
        m[k] = e
        m[a] = Math.tan(ta)
        m[b] = Math.tan(tb)
        const l = Math.hypot(...m), p = [0, 0, 0]
        p[k] = e * (H[k] - r)
        p[a] = sa * (H[a] - r)
        p[b] = sb * (H[b] - r)
        v(p.map((q, i) => q + (m[i] / l) * r), m.map((q) => q / l))
      }
      for (let i = 0; i < N - 1; i++) for (let j = 0; j < N - 1; j++) quad(base + i * N + j, base + i * N + j + 1, base + (i + 1) * N + j + 1, base + (i + 1) * N + j)
    }
  }
  return solid(pos, nor, uv, idx)
}

/** Turned solid about y. Points run [radius, height]; corners sharper than about 40 degrees stay crisp. */
export function turned(points, n = 28, arc = Math.PI * 2) {
  if (finesse.k < 1) n = Math.max(8, Math.round(n * finesse.k))
  const pos = [], nor = [], uv = [], idx = [], edge = points.slice(1).map((p, i) => { const x = p[0] - points[i][0], y = p[1] - points[i][1], l = Math.hypot(x, y) || 1; return [y / l, -x / l] })
  let along = 0
  for (let i = 0; i < edge.length; i++) {
    const pick = (j) => { const a = edge[i], b = edge[j]; if (!b || a[0] * b[0] + a[1] * b[1] < 0.76) return a; const x = a[0] + b[0], y = a[1] + b[1], l = Math.hypot(x, y); return [x / l, y / l] }
    const base = pos.length / 3, span = Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1])
    for (const [p, m, t] of [[points[i], pick(i - 1), along], [points[i + 1], pick(i + 1), along + span]])
      for (let k = 0; k <= n; k++) {
        const a = (k / n) * arc, s = Math.sin(a), c = Math.cos(a)
        pos.push(p[0] * s, p[1], p[0] * c)
        nor.push(m[0] * s, m[1], m[0] * c)
        uv.push(k / n, t)
      }
    for (let k = 0; k < n; k++) {
      const a = base + k, b = a + n + 1
      if (points[i][0] > 1e-6) idx.push(a, a + 1, b)
      if (points[i + 1][0] > 1e-6) idx.push(a + 1, b + 1, b)
    }
    along += span
  }
  return solid(pos, nor, uv, idx)
}
/** Cylinder about y with softened rims. */
export const drum = (r, h, b = 0.001, n = 24) => {
  b = Math.min(b, r * 0.5, h * 0.45)
  const q = b * 0.3
  return turned([[0, -h / 2], [r - b, -h / 2], [r - q, -h / 2 + q], [r, -h / 2 + b], [r, h / 2 - b], [r - q, h / 2 - q], [r - b, h / 2], [0, h / 2]], n)
}

/** Rounds the corners of a polygon. */
export function soften(points, r, n = 5) {
  if (!r) return points
  const out = []
  points.forEach((p, i) => {
    const a = points[(i + points.length - 1) % points.length], b = points[(i + 1) % points.length]
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1])
    const ua = [(a[0] - p[0]) / la, (a[1] - p[1]) / la], ub = [(b[0] - p[0]) / lb, (b[1] - p[1]) / lb]
    const half = Math.acos(Math.max(-1, Math.min(1, ua[0] * ub[0] + ua[1] * ub[1]))) / 2
    if (half > 1.5) return out.push(p)
    const cut = Math.min(r / Math.tan(half), la * 0.45, lb * 0.45), P = [p[0] + ua[0] * cut, p[1] + ua[1] * cut], Q = [p[0] + ub[0] * cut, p[1] + ub[1] * cut]
    // A conic arc is close enough to a circle here.
    const w = Math.sin(half)
    for (let k = 0; k <= n; k++) {
      const t = k / n, c0 = (1 - t) ** 2, c1 = 2 * w * t * (1 - t), c2 = t * t, s = c0 + c1 + c2
      out.push([(c0 * P[0] + c1 * p[0] + c2 * Q[0]) / s, (c0 * P[1] + c1 * p[1] + c2 * Q[1]) / s])
    }
  })
  return out
}
export const oblong = (w, h, r, n = 5) => soften([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], Math.min(r, w * 0.499, h * 0.499), n)

/** Plate standing on z = 0 with rounded corners and a soft front edge. */
export function slab(w, h, d, r = 0.008, b = 0.002, n = 5) {
  const pos = [], nor = [], uv = [], idx = []
  b = Math.min(b, d * 0.9, w * 0.3, h * 0.3)
  r = Math.max(r, b * 1.05)
  const line = oblong(w, h, r, n), N = line.length
  const out = line.map((p, i) => {
    const a = line[(i + N - 1) % N], q = line[(i + 1) % N], x = q[1] - a[1], y = a[0] - q[0], l = Math.hypot(x, y)
    return [x / l, y / l]
  })
  const steps = [[0, 0, 0], [d - b, 0, 0]]
  for (let i = 1; i <= 3; i++) { const a = (i / 3) * (Math.PI / 2); steps.push([d - b + Math.sin(a) * b, b * (1 - Math.cos(a)), a]) }
  steps.forEach(([z, inset, a]) => line.forEach((p, i) => {
    pos.push(p[0] - out[i][0] * inset, p[1] - out[i][1] * inset, z)
    nor.push(out[i][0] * Math.cos(a), out[i][1] * Math.cos(a), Math.sin(a))
    uv.push(p[0], p[1])
  }))
  for (let s = 0; s < steps.length - 1; s++) for (let i = 0; i < N; i++) {
    const a = s * N + i, b2 = s * N + ((i + 1) % N)
    idx.push(a, b2, b2 + N, a, b2 + N, a + N)
  }
  const top = (steps.length - 1) * N, mid = pos.length / 3
  pos.push(0, 0, d)
  nor.push(0, 0, 1)
  uv.push(0, 0)
  for (let i = 0; i < N; i++) idx.push(mid, top + i, top + ((i + 1) % N))
  return solid(pos, nor, uv, idx)
}

/** Closed cross-section: points with outward normals. */
export const ring = (r, n = 12) => Array.from({ length: n + 1 }, (_, i) => { const a = (i / n) * Math.PI * 2; return [Math.cos(a) * r, Math.sin(a) * r, Math.cos(a), Math.sin(a)] })
export function section(points, r = 0, n = 3) {
  const line = soften(points, r, n), N = line.length, out = []
  let area = 0
  line.forEach((p, i) => { const q = line[(i + 1) % N]; area += p[0] * q[1] - p[1] * q[0] })
  const s = area > 0 ? 1 : -1
  for (let i = 0; i < N; i++) {
    const p = line[i], q = line[(i + 1) % N], a = line[(i + N - 1) % N], c = line[(i + 2) % N]
    const nrm = (u, v) => { const x = v[1] - u[1], y = u[0] - v[0], l = Math.hypot(x, y) || 1; return [(x / l) * s, (y / l) * s] }
    const m = nrm(p, q), blend = (o) => { if (o[0] * m[0] + o[1] * m[1] < 0.76) return m; const x = o[0] + m[0], y = o[1] + m[1], l = Math.hypot(x, y); return [x / l, y / l] }
    out.push([...p, ...blend(nrm(a, p))], [...q, ...blend(nrm(q, c))])
  }
  return out
}
/**
 * Carries a cross-section along a path. With `up` the path lies in a plane and
 * corners are mitered; without it the section turns as little as possible.
 */
export function run(path, sect, { closed = false, up = null, caps = true } = {}) {
  const P = path.map((p) => (p.isVector3 ? p : new T.Vector3(...p))), n = P.length, pos = [], nor = [], uv = [], idx = [], K = sect.length
  const paired = sect.length % 2 === 0 && sect[0][0] !== sect[K - 1][0]
  const X = new T.Vector3(), Y = new T.Vector3(), t = new T.Vector3(), a = new T.Vector3(), b = new T.Vector3()
  let along = 0, last = null
  const count = closed ? n + 1 : n
  for (let i = 0; i < count; i++) {
    const p = P[i % n], q = closed || i ? P[(i - 1 + n) % n] : null, r = closed || i < n - 1 ? P[(i + 1) % n] : null
    if (q) a.subVectors(p, q).normalize()
    if (r) b.subVectors(r, p).normalize()
    if (!q) a.copy(b)
    if (!r) b.copy(a)
    t.addVectors(a, b).normalize()
    let stretch = 1
    if (up) {
      Y.copy(up)
      X.crossVectors(t, up).normalize()
      stretch = 1 / Math.max(0.35, t.dot(a))
    } else {
      if (!last) X.set(Math.abs(t.y) > 0.9 ? 1 : 0, Math.abs(t.y) > 0.9 ? 0 : 1, 0)
      else X.copy(last)
      X.addScaledVector(t, -X.dot(t)).normalize()
      last = (last ?? new T.Vector3()).copy(X)
      Y.crossVectors(t, X)
    }
    if (i) along += p.distanceTo(P[(i - 1 + n) % n])
    for (const [x, y, nx, ny] of sect) {
      pos.push(p.x + X.x * x * stretch + Y.x * y, p.y + X.y * x * stretch + Y.y * y, p.z + X.z * x * stretch + Y.z * y)
      nor.push(X.x * nx + Y.x * ny, X.y * nx + Y.y * ny, X.z * nx + Y.z * ny)
      uv.push(along, 0)
    }
  }
  const face = (i, j, k, l) => {
    // Orient by the stored normal so either travel direction works.
    const g = (m) => new T.Vector3(pos[m * 3], pos[m * 3 + 1], pos[m * 3 + 2]), A = g(i), N = g(j).sub(A).cross(g(k).sub(A))
    const s = N.x * (nor[i * 3] + nor[k * 3]) + N.y * (nor[i * 3 + 1] + nor[k * 3 + 1]) + N.z * (nor[i * 3 + 2] + nor[k * 3 + 2])
    s >= 0 ? idx.push(i, j, k, i, k, l) : idx.push(i, k, j, i, l, k)
  }
  for (let i = 0; i < count - 1; i++) for (let k = 0; k < K - 1; k += paired ? 2 : 1) face(i * K + k, i * K + k + 1, (i + 1) * K + k + 1, (i + 1) * K + k)
  if (!closed && caps) for (const [i, e] of [[0, -1], [n - 1, 1]]) {
    const c = pos.length / 3, d = new T.Vector3().subVectors(P[Math.min(n - 1, i + (e < 0 ? 1 : 0))], P[Math.max(0, i - (e < 0 ? 0 : 1))]).normalize().multiplyScalar(e)
    pos.push(P[i].x, P[i].y, P[i].z)
    nor.push(d.x, d.y, d.z)
    uv.push(0, 0)
    for (let k = 0; k < K; k++) {
      const m = i * K + k
      pos.push(pos[m * 3], pos[m * 3 + 1], pos[m * 3 + 2])
      nor.push(d.x, d.y, d.z)
      uv.push(0, 0)
    }
    for (let k = 0; k < K - 1; k += paired ? 2 : 1) face(c, c + 1 + k, c + 2 + k, c)
  }
  return solid(pos, nor, uv, idx)
}
/** Tube through points with bent corners. */
export function bent(points, r, bend = r * 3, n = 12) {
  const turns = finesse.k < 1 ? 3 : 5
  if (finesse.k < 1) n = Math.max(6, Math.round(n * finesse.k))
  const P = points.map((p) => new T.Vector3(...p)), out = [P[0]]
  for (let i = 1; i < P.length - 1; i++) {
    const a = P[i - 1].clone().sub(P[i]), b = P[i + 1].clone().sub(P[i]), cut = Math.min(bend, a.length() * 0.45, b.length() * 0.45)
    a.setLength(cut)
    b.setLength(cut)
    for (let k = 0; k <= turns; k++) { const t = k / turns; out.push(P[i].clone().addScaledVector(a, (1 - t) ** 2).addScaledVector(b, t * t)) }
  }
  out.push(P.at(-1))
  return run(out, ring(r, n))
}

/** Straight extrusion of a rounded outline along x. Outline points are [z, y]. */
export function prism(outline, w, r = 0.01, n = 4) {
  const line = soften(outline, r, n), side = run([[-w / 2, 0, 0], [w / 2, 0, 0]], section(line), { up: new T.Vector3(0, 1, 0), caps: false })
  const flat = T.ShapeUtils.triangulateShape(line.map((p) => new T.Vector2(...p)), []), pos = [...side.attributes.position.array], nor = [...side.attributes.normal.array], uv = [...side.attributes.uv.array], idx = [...side.index.array]
  for (const e of [-1, 1]) {
    const base = pos.length / 3
    for (const [z, y] of line) pos.push((e * w) / 2, y, z), nor.push(e, 0, 0), uv.push(z, y)
    for (const [a, b, c] of flat) {
      const [A, B, C] = [line[a], line[b], line[c]], area = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0])
      area * e < 0 ? idx.push(base + a, base + b, base + c) : idx.push(base + a, base + c, base + b)
    }
  }
  return solid(pos, nor, uv, idx)
}
/** Coiled cord between two points. */
export function coil(a, b, turns, r, wire) {
  const A = new T.Vector3(...a), D = new T.Vector3(...b).sub(A), L = D.length(), t = D.clone().normalize(), u = new T.Vector3(1, 0.01, 0).cross(t).normalize(), v = t.clone().cross(u), out = []
  const n = turns * 12
  for (let i = 0; i <= n; i++) {
    const k = i / n, q = k * turns * Math.PI * 2, e = Math.min(1, k * 12, (1 - k) * 12) * r
    out.push(A.clone().addScaledVector(D, k).addScaledVector(u, Math.cos(q) * e).addScaledVector(v, Math.sin(q) * e).add(new T.Vector3(0, -Math.sin(k * Math.PI) * L * 0.18, 0)))
  }
  return run(out, ring(wire, 6))
}
/** Smooth skin over a stack of closed rings of equal length. `caps` closes the ends. */
export function loft(rings, caps = true) {
  const N = rings[0].length, pos = rings.flat(2), idx = []
  for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < N; i++) {
    const a = j * N + i, b = j * N + ((i + 1) % N)
    idx.push(a, b, b + N, a, b + N, a + N)
  }
  if (caps) for (const [j, turn] of [[0, 1], [rings.length - 1, 0]]) {
    const c = pos.length / 3, r = rings[j]
    pos.push(...[0, 1, 2].map((k) => r.reduce((s, p) => s + p[k], 0) / N))
    for (let i = 0; i < N; i++) { const a = j * N + i, b = j * N + ((i + 1) % N); turn ? idx.push(c, b, a) : idx.push(c, a, b) }
  }
  // Face outward whichever way the rings were drawn.
  let volume = 0
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => pos.slice(idx[i + k] * 3, idx[i + k] * 3 + 3))
    volume += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])
  }
  if (volume < 0) for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]]
  const g = solid(pos, new Array(pos.length).fill(0), new Array((pos.length / 3) * 2).fill(0), idx)
  g.computeVertexNormals()
  return g
}
/** Open sheet that follows a smooth line of [x, y] points for a length of z. Normals face left of the line's direction. */
export function strip(line, length, bays = 1) {
  const pos = [], nor = [], uv = [], idx = [], N = line.length
  for (let j = 0; j <= bays; j++) line.forEach((p, i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(N - 1, i + 1)], x = b[0] - a[0], y = b[1] - a[1], l = Math.hypot(x, y)
    pos.push(p[0], p[1], (j / bays - 0.5) * length)
    nor.push(-y / l, x / l, 0)
    uv.push(0, 0)
  })
  for (let j = 0; j < bays; j++) for (let i = 0; i < N - 1; i++) {
    const a = j * N + i
    idx.push(a, a + N, a + 1, a + 1, a + N, a + N + 1)
  }
  return solid(pos, nor, uv, idx)
}
