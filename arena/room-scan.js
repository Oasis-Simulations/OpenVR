import {
  BufferAttribute, BufferGeometry, DoubleSide, Matrix4, Mesh, MeshBasicMaterial,
  ShapeUtils, Vector2, Vector3 as V,
} from 'three'

// In room mode the rig has identity transform. All distances below are metres in
// local-floor space. The collision map is intentionally bounded to the play area.
const cell = .1, size = 160, count = size * size
const horizontalFurniture = /^(couch|sofa|bed|cabinet|storage|seat)$/

function geometryFor(surface, pose) {
  const points = [], faces = []
  if (surface.planeSpace) {
    // XRPlane polygons (including concave rooms) live in the plane's local XZ.
    const outline = Array.from(surface.polygon, p => new Vector2(p.x, p.z))
    if (outline.length < 3 || outline.some(p => !Number.isFinite(p.x + p.y))) return
    const triangles = ShapeUtils.triangulateShape(outline, [])
    for (const p of outline) points.push(p.x, 0, p.y)
    for (const tri of triangles) faces.push(...tri)
  }
  const vertices = surface.planeSpace ? new Float32Array(points) : surface.vertices?.slice()
  let indices = surface.planeSpace ? faces : surface.indices
  if (!vertices?.length || !indices?.length || vertices.length % 3 || indices.length % 3) return
  if (!vertices.every(Number.isFinite) || !indices.every(i => i >= 0 && i < vertices.length / 3)) return
  let position = new BufferAttribute(vertices, 3).applyMatrix4(pose)
  const label = surface.semanticLabel || ''
  const horizontal = surface.planeSpace && Math.abs(pose.elements[5]) > .95
  const height = pose.elements[13]
  if (horizontal && height > .18 && height < 1.95 && horizontalFurniture.test(label)) {
    // Some room setups expose a single top polygon for a solid couch. Extend
    // only its perimeter down, preserving orientation and any concave outline.
    const n = position.count, coords = Array.from(position.array)
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      coords.push(position.getX(i), 0, position.getZ(i))
      faces.push(i, j, j + n, j + n, i + n, i)
    }
    position = new BufferAttribute(new Float32Array(coords), 3)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', position)
  geometry.setIndex(Array.isArray(indices) ? indices : new BufferAttribute(indices.slice(), 1))
  return { geometry, floorPlane: horizontal && (label === 'floor' || Math.abs(height) <= .12), label }
}

// Project individual triangles rather than the bounding box of a mesh. A single
// Quest mesh can contain every wall, object, and floor of the entire room.
function rasterize({ geometry, label }, grid) {
  const { floor, tops, blocked, x0, z0 } = grid
  const position = geometry.attributes.position, indices = geometry.index.array
  const a = new V(), b = new V(), c = new V(), u = new V(), v = new V(), normal = new V()
  function edge(p, q) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(q.x - p.x), Math.abs(q.z - p.z)) * 2))
    for (let k = 0; k <= n; k++) {
      const t = k / n, x = Math.floor(p.x + (q.x - p.x) * t), z = Math.floor(p.z + (q.z - p.z) * t)
      const y = p.y + (q.y - p.y) * t
      if (x >= 0 && x < size && z >= 0 && z < size && y > .12) {
        const i = x + z * size
        blocked[i] = Math.max(blocked[i], Math.min(3.6, y))
      }
    }
  }
  if (label === 'ceiling') return
  for (let j = 0; j < indices.length; j += 3) {
    a.fromBufferAttribute(position, indices[j])
    b.fromBufferAttribute(position, indices[j + 1])
    c.fromBufferAttribute(position, indices[j + 2])
    if (Math.min(a.y, b.y, c.y) > 2.02 || Math.max(a.y, b.y, c.y) < -2.5) continue
    normal.crossVectors(u.subVectors(b, a), v.subVectors(c, a)).normalize()
    for (const p of [a, b, c]) { p.x = (p.x - x0) / cell; p.z = (p.z - z0) / cell }
    const x1 = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)))
    const x2 = Math.min(size - 1, Math.floor(Math.max(a.x, b.x, c.x)))
    const z1 = Math.max(0, Math.floor(Math.min(a.z, b.z, c.z)))
    const z2 = Math.min(size - 1, Math.floor(Math.max(a.z, b.z, c.z)))
    if (x1 > x2 || z1 > z2) continue
    if (Math.abs(normal.y) < .9) {
      // Wall tops define the obstruction. Do not turn a low riser into a wall.
      if (Math.abs(normal.y) < .55 && Math.max(a.y, b.y, c.y) > .22) {
        edge(a, b); edge(b, c); edge(c, a)
      }
      continue
    }
    const dx = b.x - a.x, dz = b.z - a.z, ex = c.x - a.x, ez = c.z - a.z
    const det = dx * ez - dz * ex
    if (Math.abs(det) < 1e-8) continue
    for (let z = z1; z <= z2; z++) for (let x = x1; x <= x2; x++) {
      const px = x + .5 - a.x, pz = z + .5 - a.z
      const s = (px * ez - pz * ex) / det, t = (pz * dx - px * dz) / det
      if (s < -1e-6 || t < -1e-6 || s + t > 1.000001) continue
      const y = a.y + s * (b.y - a.y) + t * (c.y - a.y)
      const i = x + z * size
      if (Math.abs(y) < .115 || (label === 'floor' && Math.abs(y) < .35)) floor[i] = 1
      else if (!tops[i] || y > tops[i]) tops[i] = y
    }
  }
}

function findSteps(grid) {
  const { tops, point, blocked, steps, floor } = grid
  const visited = new Uint8Array(count), treads = []
  for (let i = 0; i < count; i++) {
    if (!tops[i] || visited[i]) continue
    // Components of nearly coplanar patches are independent of triangle splits.
    const cells = [i], p = new V()
    visited[i] = 1
    for (let j = 0; j < cells.length; j++) {
      const k = cells[j]
      p.x += k % size; p.z += Math.floor(k / size); p.y += tops[k]
      for (const n of [k - size, k + size, k - 1, k + 1]) {
        if (!tops[n] || visited[n] || Math.abs(n % size - k % size) > 1 || Math.abs(tops[n] - tops[i]) > .046) continue
        visited[n] = 1
        cells.push(n)
      }
    }
    if (cells.length < 8 || cells.length > 148) continue
    p.divideScalar(cells.length)
    // Principal axes recover tread width and depth on rotated stairways.
    let xx = 0, zz = 0, xz = 0
    for (const k of cells) {
      const x = k % size - p.x, z = Math.floor(k / size) - p.z
      xx += x * x; zz += z * z; xz += x * z
    }
    const disc = Math.hypot(xx - zz, 2 * xz)
    const width = cell * Math.sqrt(1 + 6 * (xx + zz + disc) / cells.length)
    const depth = cell * Math.sqrt(1 + 6 * (xx + zz - disc) / cells.length)
    if (depth < .13 || depth > .54 || width < Math.max(.47, depth * 1.25) || width > 3.3) continue
    const yaw = Math.atan2(2 * xz, xx - zz) / 2
    const along = new V(Math.cos(yaw), 0, Math.sin(yaw))
    treads.push({ cells, p: point(p.x, p.z, p.y), along })
  }
  treads.sort((a, b) => a.p.y - b.p.y)
  const paths = []
  for (const first of treads) {
    if (first.used) continue
    const run = [first]
    let last = first, stride
    for (const next of treads) {
      if (next.used || next.p.y < last.p.y + .085) continue
      if (next.p.y > last.p.y + .27) break
      const step = next.p.clone().sub(last.p)
      const d = Math.hypot(step.x, step.z)
      if (d < .155 || d > .51 || Math.abs(step.dot(first.along)) > d * .64) continue
      if (Math.abs(next.along.dot(first.along)) < .84) continue
      if (stride && (stride.distanceTo(step) > .17 || Math.abs(stride.y - step.y) > .063)) continue
      // Average the flight direction so a jagged edge on the first tread does
      // not accumulate a lateral error across the climb.
      stride = next.p.clone().sub(first.p).divideScalar(run.length)
      run.push(next)
      last = next
    }
    if (run.length < 3 || Math.min(Math.abs(first.p.y), Math.abs(last.p.y)) > .28) continue
    const path = run.map(t => t.p)
    // Supply a waypoint just across the floor seam for the transition between
    // a walking animation and an ordered climb. Keep paths in ascending order.
    const below = first.p.y < 0, end = below ? last : first
    const landing = end.p.clone().addScaledVector(stride, below ? 1 : -1).setY(0)
    const k = grid.index(landing.x, landing.z)
    if (k < 0 || blocked[k] > .33) continue
    for (const tread of run) {
      tread.used = true
      for (const k of tread.cells) {
        steps[k] = tread.p.y
        if (blocked[k] < tread.p.y + .28) blocked[k] = 0
      }
    }
    blocked[k] = 0
    floor[k] = 1
    if (below) path.push(landing)
    else path.unshift(landing)
    paths.push(path)
  }
  return paths
}

// Compress neighboring cells of the same height into a small set of boxes
// consumable by the same line-of-sight and impact code as the virtual arena.
function colliders({ blocked, tops, steps, x0, z0 }) {
  const heights = new Uint8Array(count), boxes = []
  for (let i = 0; i < count; i++) {
    const height = Math.max(blocked[i], steps[i] ? 0 : tops[i])
    if (height > .14) heights[i] = Math.round(height * 10)
  }
  for (let i = 0; i < count; i++) {
    const h = heights[i]
    if (!h) continue
    const x = i % size, z = Math.floor(i / size)
    let w = 1, d = 1
    while (x + w < size && heights[i + w] === h) w++
    rows: while (z + d < size) {
      for (let j = 0; j < w; j++) if (heights[i + d * size + j] !== h) break rows
      d++
    }
    for (let k = 0; k < d; k++) heights.fill(0, i + k * size, i + k * size + w)
    boxes.push({ minX: x0 + x * cell, maxX: x0 + (x + w) * cell, minZ: z0 + z * cell, maxZ: z0 + (z + d) * cell, height: h / 10 })
  }
  return boxes
}

function layout(surfaces, player) {
  const x0 = Math.round(player.x) - size * cell / 2, z0 = Math.round(player.z) - size * cell / 2
  function index(x, z) {
    const a = Math.floor((x - x0) / cell), b = Math.floor((z - z0) / cell)
    return a < 0 || a >= size || b < 0 || b >= size ? -1 : a + b * size
  }
  const point = (x, z, y) => new V(x0 + (x + .5) * cell, y, z0 + (z + .5) * cell)
  const floor = new Uint8Array(count), tops = new Float32Array(count)
  const blocked = new Float32Array(count), steps = new Float32Array(count)
  const grid = { x0, z0, index, point, floor, tops, blocked, steps }
  for (const surface of surfaces) rasterize(surface, grid)
  const stairs = findSteps(grid), boxes = colliders(grid)
  // A tiny fragment of floor in a partial scan must not confine the whole game.
  const area = floor.reduce((sum, v) => sum + v, 0) * cell * cell
  const hasFloor = area > 1.5 && (floor[index(player.x, player.z)] === 1 || surfaces.some(s => s.label === 'floor'))
  const floorY = (x, z) => steps[index(x, z)] || 0
  function contains(p, radius = 0) {
    const k = index(p.x, p.z)
    if (k < 0 || (hasFloor && !floor[k] && !steps[k])) return false
    const n = Math.ceil(radius / cell)
    for (let dx = -n; dx <= n; dx++) for (let dz = -n; dz <= n; dz++) {
      if ((dx * dx + dz * dz) * cell * cell > radius * radius + .0001) continue
      const i = k + dx + dz * size
      if (i < 0 || i >= count || Math.abs(k % size - i % size) > n) return false
      if (hasFloor && !floor[i] && !steps[i]) return false
      if (blocked[i] > .14 || (!steps[i] && tops[i] > .14)) return false
    }
    return true
  }
  const spawns = [], covers = []
  function add(list, p) {
    if (list.every(q => p.distanceToSquared(q) > .66 * .66)) list.push(p)
  }
  // Probe all around the viewer. Stop at full walls, but keep the first clear
  // point behind waist-high objects as a crouched ambush position.
  if (hasFloor || boxes.length) for (let j = 0; j < 48; j++) {
    const angle = j * Math.PI / 24, dx = Math.sin(angle), dz = Math.cos(angle)
    let cover = false, far
    for (let d = .12; d <= 6.5; d += .08) {
      const p = new V(player.x + dx * d, 0, player.z + dz * d)
      const k = index(p.x, p.z)
      if (k < 0) break
      const h = Math.max(blocked[k], steps[k] ? 0 : tops[k])
      if (h >= 1.7) break
      if (h > .37) cover = true
      if (d < 1.4 || steps[k] || !contains(p, .35)) continue
      if (cover) { add(covers, p); break }
      if (hasFloor) far = p
    }
    if (far) add(spawns, far)
  }
  return { surfaces: surfaces.length, floor: hasFloor, boxes, spawns, covers, stairs, floorY, contains }
}

function empty() {
  return { surfaces: 0, floor: false, boxes: [], spawns: [], covers: [], stairs: [],
    floorY: () => 0, contains: () => true }
}

// Request mesh-detection and plane-detection as optional XR session features.
// All scan data stays in memory for this session; no camera or network access.
export function createRoomScan(scene) {
  const material = new MeshBasicMaterial({ colorWrite: false, depthWrite: true, side: DoubleSide })
  const tracked = new Map()
  let current = empty(), next = -Infinity, manualOpening = false
  // A broad floor polygon may bridge a stairwell. Keep occlusion from actual
  // mesh triangles, removing only the coarse substitute across the opening.
  function openFloor(enabled) {
    manualOpening = enabled
    const stairwell = manualOpening || current.stairs.some(path => path[0].y < 0)
    for (const s of tracked.values()) s.mesh.visible = !(stairwell && s.floorPlane)
  }
  function release(surface) {
    const record = tracked.get(surface)
    scene.remove(record.mesh)
    record.geometry.dispose()
    tracked.delete(surface)
  }
  function update(frame, referenceSpace, timeMs, player) {
    if (timeMs < next) return null
    next = timeMs + 480
    const seen = new Set()
    let changed = false
    for (const name of ['detectedMeshes', 'detectedPlanes']) {
      let detected
      try { detected = frame[name] } catch { continue }
      if (!detected) continue
      for (const surface of detected) {
        let pose
        try { pose = frame.getPose(surface.meshSpace || surface.planeSpace, referenceSpace) } catch { continue }
        const matrix = pose?.transform?.matrix
        if (!matrix || !matrix.every(Number.isFinite)) continue
        const prior = tracked.get(surface)
        // A tracked surface can move without changing lastChangedTime.
        if (prior && prior.stamp === surface.lastChangedTime &&
          matrix.every((v, i) => Math.abs(v - prior.transform.elements[i]) < (i < 12 ? .004 : .015))) {
          seen.add(surface)
          continue
        }
        const transform = new Matrix4().fromArray(matrix)
        const data = geometryFor(surface, transform)
        if (!data) continue
        if (prior) release(surface)
        const mesh = new Mesh(data.geometry, material)
        mesh.renderOrder = -100
        scene.add(mesh)
        tracked.set(surface, { ...data, mesh, transform, stamp: surface.lastChangedTime })
        seen.add(surface)
        changed = true
      }
    }
    for (const surface of tracked.keys()) if (!seen.has(surface)) {
      release(surface)
      changed = true
    }
    if (!changed) return null
    const surfaces = Array.from(tracked.values())
    current = surfaces.length ? layout(surfaces, player) : empty()
    openFloor(manualOpening)
    return current
  }
  function dispose() {
    for (const surface of tracked.keys()) release(surface)
    material.dispose()
    current = empty()
  }
  return { get current() { return current }, update, openFloor, dispose }
}
