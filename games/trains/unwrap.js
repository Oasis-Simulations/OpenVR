import * as T from 'three'

/**
 * Lays every surface of a finished interior out on one square sheet, so light
 * worked out ahead of time can be painted back on. The layout depends only on
 * the geometry: the baking script and the game must run the same code.
 */
export function unwrap(group, space, tiny = 0, size = 2048, pad = 2) {
  const meshes = []
  group.updateMatrixWorld(true)
  const root = new T.Matrix4().copy(group.matrixWorld).invert()
  group.traverse((m) => {
    if (!m.isMesh || m.userData.plain || m.material.isMeshBasicMaterial || m.material.isShaderMaterial || (m.material.transparent && !m.userData.decal)) return
    // Shared shapes need their own copy to carry their own place on the sheet.
    m.geometry = m.geometry.index ? m.geometry.toNonIndexed() : m.userData.own ? m.geometry : m.geometry.clone()
    meshes.push(m)
  })
  let total = 0
  for (const m of meshes) total += m.geometry.attributes.position.count / 3
  const P = new Float32Array(total * 9), flat = new Uint8Array(total), parent = new Int32Array(total)
  let t = 0, hash = 2166136261 ^ 4 // the last number is the version of this layout
  const M = new T.Matrix4()
  for (const m of meshes) {
    M.multiplyMatrices(root, m.matrixWorld)
    const e = M.elements, p = m.geometry.attributes.position.array
    for (let i = 0; i < p.length; i += 9, t++) for (let k = 0; k < 9; k += 3) {
      const x = p[i + k], y = p[i + k + 1], z = p[i + k + 2]
      P[t * 9 + k] = e[0] * x + e[4] * y + e[8] * z + e[12]
      P[t * 9 + k + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]
      P[t * 9 + k + 2] = e[2] * x + e[6] * y + e[10] * z + e[14]
    }
  }
  const find = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]]
    return i
  }
  // Join neighbors that face the same way into one patch.
  const bits = 2 ** Math.ceil(Math.log2(total * 6 + 16)), keys = new Int32Array(bits * 2), held = new Int32Array(bits).fill(-1)
  const q = (v) => Math.round(v * 5000) | 0
  const vid = new Int32Array(total * 3)
  let next = 1
  const spot = new Int32Array(bits), sx = new Int32Array(bits), sy = new Int32Array(bits), sz = new Int32Array(bits)
  for (let i = 0; i < total * 3; i++) {
    const x = q(P[i * 3]), y = q(P[i * 3 + 1]), z = q(P[i * 3 + 2])
    hash = Math.imul(hash ^ x ^ Math.imul(y, 31) ^ Math.imul(z, 1009), 16777619)
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & (bits - 1)
    while (spot[h] && (sx[h] !== x || sy[h] !== y || sz[h] !== z)) h = (h + 1) & (bits - 1)
    if (!spot[h]) (spot[h] = next++), (sx[h] = x), (sy[h] = y), (sz[h] = z)
    vid[i] = spot[h]
  }
  for (let i = 0; i < total; i++) {
    parent[i] = i
    const a = i * 9, ux = P[a + 3] - P[a], uy = P[a + 4] - P[a + 1], uz = P[a + 5] - P[a + 2], vx = P[a + 6] - P[a], vy = P[a + 7] - P[a + 1], vz = P[a + 8] - P[a + 2]
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, X = Math.abs(x), Y = Math.abs(y) * 1.001, Z = Math.abs(z) * 1.002
    // Outsides of walls are never seen from within, so they get little room.
    let away = 0
    for (let k = 0; k < 3; k++) {
      const c = (P[a + k] + P[a + 3 + k] + P[a + 6 + k]) / 3, n = [x, y, z][k], top = [X, Y, Z]
      if (top[k] >= Math.max(...top) * 0.99 && ((c > space[1][k] + 0.012 && n > 0) || (c < space[0][k] - 0.012 && n < 0))) away = 6
    }
    flat[i] = away + (Y >= X && Y >= Z ? (y > 0 ? 2 : 3) : X >= Z ? (x > 0 ? 0 : 1) : z > 0 ? 4 : 5)
  }
  for (let i = 0; i < total; i++) for (let k = 0; k < 3; k++) {
    const a = vid[i * 3 + k], b = vid[i * 3 + ((k + 1) % 3)]
    if (a === b) continue
    const lo = Math.min(a, b), hi = Math.max(a, b)
    let h = (Math.imul(lo, 73856093) ^ Math.imul(hi, 19349663) ^ (flat[i] * 83492791)) & (bits - 1)
    const tag = hi * 12 + flat[i]
    while (held[h] >= 0 && (keys[h * 2] !== lo || keys[h * 2 + 1] !== tag)) h = (h + 1) & (bits - 1)
    if (held[h] < 0) (held[h] = i), (keys[h * 2] = lo), (keys[h * 2 + 1] = tag)
    else parent[find(i)] = find(held[h])
  }
  const patches = [], of = new Int32Array(total), named = new Map()
  for (let i = 0; i < total; i++) {
    const r = find(i)
    let c = named.get(r)
    if (c === undefined) named.set(r, (c = patches.length)), patches.push({ i: c, f: flat[i], u0: 1e9, v0: 1e9, u1: -1e9, v1: -1e9 })
    of[i] = c
    const o = patches[c], [ua, va] = AXES[(flat[i] % 6) >> 1]
    for (let k = 0; k < 9; k += 3) {
      const u = P[i * 9 + k + ua], v = P[i * 9 + k + va]
      if (u < o.u0) o.u0 = u
      if (u > o.u1) o.u1 = u
      if (v < o.v0) o.v0 = v
      if (v > o.v1) o.v1 = v
    }
  }
  // Frames and hoops would waste the sheet on the space they enclose, so cut them into short lengths.
  const cover = new Float64Array(patches.length), cut = new Map(), CELL = 0.3
  for (let i = 0; i < total; i++) {
    const [ua, va] = AXES[(flat[i] % 6) >> 1], a = i * 9
    cover[of[i]] += Math.abs((P[a + 3 + ua] - P[a + ua]) * (P[a + 6 + va] - P[a + va]) - (P[a + 6 + ua] - P[a + ua]) * (P[a + 3 + va] - P[a + va])) / 2
  }
  const hollow = patches.map((c) => Math.min(c.u1 - c.u0, c.v1 - c.v0) > 0.12 && Math.max(c.u1 - c.u0, c.v1 - c.v0) > CELL * 1.3 && cover[c.i] < 0.4 * (c.u1 - c.u0) * (c.v1 - c.v0))
  // A needle of a triangle could miss every spot on the sheet, so it stays with the wall beside its long edge.
  const beside = new Map(), long = new Int8Array(total), needle = new Uint8Array(total)
  const edge = (i, k) => {
    const a = vid[i * 3 + k], b = vid[i * 3 + ((k + 1) % 3)]
    return Math.min(a, b) * 4194304 + Math.max(a, b)
  }
  for (let i = 0; i < total; i++) {
    if (!hollow[of[i]]) continue
    const [ua, va] = AXES[(flat[i] % 6) >> 1], a = i * 9
    let most = 0
    for (let k = 0; k < 3; k++) {
      const b = a + ((k + 1) % 3) * 3, l = Math.hypot(P[b + ua] - P[a + k * 3 + ua], P[b + va] - P[a + k * 3 + va]), name = edge(i, k)
      if (l > most) (most = l), (long[i] = k)
      beside.has(name) ? beside.get(name).push(i) : beside.set(name, [i])
    }
    const area = Math.abs((P[a + 3 + ua] - P[a + ua]) * (P[a + 6 + va] - P[a + va]) - (P[a + 6 + ua] - P[a + ua]) * (P[a + 3 + va] - P[a + va]))
    needle[i] = most > 0.1 && area / most < 0.03 ? 1 : 0
  }
  const home = (i) => {
    const seen = new Set()
    while (needle[i] && !seen.has(i)) {
      seen.add(i)
      const near = beside.get(edge(i, long[i])).find((j) => !seen.has(j) && of[j] === of[i])
      if (near === undefined) break
      i = near
    }
    return i
  }
  const homes = Int32Array.from({ length: total }, (_, i) => (hollow[of[i]] ? home(i) : i))
  for (let i = 0; i < total; i++) {
    const old = patches[of[i]]
    if (!hollow[old.i]) continue
    const [ua, va] = AXES[(flat[i] % 6) >> 1], a = i * 9, h = homes[i] * 9, mid = (k) => Math.floor((P[h + k] + P[h + 3 + k] + P[h + 6 + k]) / 3 / CELL), key = old.i + ',' + mid(ua) + ',' + mid(va)
    let c = cut.get(key)
    if (!c) cut.set(key, (c = { i: patches.length, f: flat[i], u0: 1e9, v0: 1e9, u1: -1e9, v1: -1e9 })), patches.push(c)
    of[i] = c.i
    for (let k = 0; k < 9; k += 3) {
      const u = P[a + k + ua], v = P[a + k + va]
      if (u < c.u0) c.u0 = u
      if (u > c.u1) c.u1 = u
      if (v < c.v0) c.v0 = v
      if (v > c.v1) c.v1 = v
    }
  }
  // In a big, busy interior the smallest parts near each other share one spot.
  let kept = patches.filter((c) => !hollow[c.i])
  if (tiny) {
    const cells = new Map(), sum = new Float64Array(patches.length * 4)
    for (let i = 0; i < total; i++) for (let k = 0; k < 9; k++) (sum[of[i] * 4 + (k % 3)] += P[i * 9 + k]), k % 3 || sum[of[i] * 4 + 3]++
    for (const c of kept) {
      if (Math.max(c.u1 - c.u0, c.v1 - c.v0) > tiny) continue
      const n = sum[c.i * 4 + 3], key = [0, 1, 2].map((k) => Math.floor(sum[c.i * 4 + k] / n / (tiny * 2.5))).join() + c.f, first = cells.get(key)
      if (!first) cells.set(key, c)
      else (c.as = first), (first.u0 = Math.min(first.u0, c.u0)), (first.v0 = Math.min(first.v0, c.v0)), (first.u1 = Math.max(first.u1, c.u1)), (first.v1 = Math.max(first.v1, c.v1))
    }
    kept = kept.filter((c) => !c.as)
  }
  const lay = (scale) => {
    for (const c of kept) {
      const density = c.f > 5 ? scale * 0.12 : scale, w = (c.u1 - c.u0) * density, h = (c.v1 - c.v0) * density
      // Light changes slowly along a coach, so its long strips are stored shorter.
      c.turn = h > w
      c.w = Math.max(2, Math.ceil(Math.max(w, h) * (Math.max(c.u1 - c.u0, c.v1 - c.v0) > 6 ? 0.4 : 1))) + 1
      c.h = Math.max(2, Math.ceil(c.turn ? w : h)) + 1
    }
    const order = kept.slice().sort((a, b) => b.h - a.h || b.w - a.w || a.i - b.i)
    // Drop each patch onto the lowest stretch of skyline that holds it.
    let line = [[pad, pad, size - pad]] // x, y, width
    for (const c of order) {
      const w = c.w + pad, h = c.h + pad
      let best = null
      for (let i = 0; i < line.length; i++) {
        const x = line[i][0]
        if (x + w > size) break
        let y = 0, left = w
        for (let k = i; left > 0 && k < line.length; k++) (y = Math.max(y, line[k][1])), (left -= line[k][2])
        if (left > 0 || y + h > size) continue
        if (!best || y < best.y) best = { i, x, y }
        if (best.y === line[i][1] && h < 8) break
      }
      if (!best) return false
      c.x = best.x
      c.y = best.y
      const end = best.x + w, next = []
      for (const s of line) {
        if (s[0] + s[2] <= best.x || s[0] >= end) next.push(s)
        else {
          if (s[0] < best.x) next.push([s[0], s[1], best.x - s[0]])
          if (s[0] <= best.x) next.push([best.x, best.y + h, w])
          if (s[0] + s[2] > end) next.push([end, s[1], s[0] + s[2] - end])
        }
      }
      line = next
      for (let i = line.length - 1; i > 0; i--) if (line[i][1] === line[i - 1][1]) (line[i - 1][2] += line[i][2]), line.splice(i, 1)
    }
    return true
  }
  let lo = 8, hi = 520
  for (let k = 0; k < 9; k++) {
    const mid = (lo + hi) / 2
    lay(mid) ? (lo = mid) : (hi = mid)
  }
  lay(lo)
  t = 0
  for (const m of meshes) {
    const n = m.geometry.attributes.position.count, uv = new Float32Array(n * 2)
    for (let i = 0; i < n; i += 3, t++) {
      const c = patches[of[t]].as ?? patches[of[t]], [ua, va] = AXES[(c.f % 6) >> 1], du = c.u1 - c.u0 || 1, dv = c.v1 - c.v0 || 1
      for (let k = 0; k < 3; k++) {
        const a = (P[t * 9 + k * 3 + ua] - c.u0) / du, b = (P[t * 9 + k * 3 + va] - c.v0) / dv
        // Keep corners on texel centers so nothing outside the patch is read.
        uv[(i + k) * 2] = (c.x + 0.5 + (c.turn ? b : a) * (c.w - 1)) / size
        uv[(i + k) * 2 + 1] = (c.y + 0.5 + (c.turn ? a : b) * (c.h - 1)) / size
      }
    }
    m.geometry.setAttribute('uv1', new T.BufferAttribute(uv, 2))
  }
  return { hash: (hash >>> 0).toString(36), density: lo, patches: kept.length, triangles: total, meshes, rects: kept.map((c) => [c.x, c.y, c.w, c.h]) }
}
const AXES = [[2, 1], [0, 2], [0, 1]]
