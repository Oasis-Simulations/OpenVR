import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3 as V } from 'three'

const forward = dir => new V(dir.x, 0, dir.z).normalize()
const groundDistance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const same = (a, b) => a.distanceToSquared(b) < .09

// Manually marked surfaces stay in local-floor space and live only for this session.
// A couch is measured along its front edge. Narrow boxes approximate rotated faces
// for the same ray and movement tests used in the arena.
export function couch(a, b, eye, height) {
  const mid = a.clone().lerp(b, .5).setY(0)
  const along = forward(b.clone().sub(a))
  const away = new V(-along.z, 0, along.x)
  if (away.dot(mid.clone().sub(eye)) < 0) away.negate()
  const width = groundDistance(a, b), depth = .68
  const center = mid.clone().addScaledVector(away, depth / 2)
  const boxes = []
  const n = Math.ceil(width / .16), m = Math.ceil(depth / .16)
  const halfX = .5 * (Math.abs(along.x) * width / n + Math.abs(away.x) * depth / m)
  const halfZ = .5 * (Math.abs(along.z) * width / n + Math.abs(away.z) * depth / m)
  if (Math.min(Math.abs(along.x), Math.abs(along.z)) < .04) {
    const dx = (Math.abs(along.x) * width + Math.abs(away.x) * depth) / 2
    const dz = (Math.abs(along.z) * width + Math.abs(away.z) * depth) / 2
    boxes.push({ minX: center.x - dx, maxX: center.x + dx, minZ: center.z - dz, maxZ: center.z + dz, height })
  } else {
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
      const p = a.clone().addScaledVector(along, (i + .5) * width / n).addScaledVector(away, (j + .5) * depth / m)
      boxes.push({ minX: p.x - halfX, maxX: p.x + halfX, minZ: p.z - halfZ, maxZ: p.z + halfZ, height })
    }
  }
  const back = mid.clone().addScaledVector(away, depth + .46)
  return { kind: 'cover', center, width, depth, height, yaw: Math.atan2(-along.z, along.x), boxes,
    routes: [-1, 1].map(sign => [back.clone().addScaledVector(along, sign * width * .17),
      back.clone().addScaledVector(along, sign * (width * .5 + .42))]) }
}

export function stairPath(a, b) {
  const start = a.y < b.y ? a : b, end = a.y < b.y ? b : a
  const count = Math.max(2, Math.round((end.y - start.y) / .18))
  return Array.from({ length: count + 1 }, (_, i) => start.clone().lerp(end, i / count))
}

export function stairHeight(paths, x, z) {
  let result, closest = .55
  for (const path of paths) for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i]
    const dx = b.x - a.x, dz = b.z - a.z
    const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)))
    const d = Math.hypot(a.x + dx * t - x, a.z + dz * t - z)
    if (d < closest) { closest = d; result = a.y + t * (b.y - a.y) }
  }
  return result
}

function throughWall(path, boxes) {
  return path.some((p, i) => {
    const a = path[i - 1] ?? p
    const count = Math.max(1, Math.ceil(p.distanceTo(a) / .12))
    for (let j = 1; j <= count; j++) {
      const q = a.clone().lerp(p, j / count)
      if (boxes.some(b => b.height > Math.max(1.5, q.y + .5) && q.x >= b.minX - .16 && q.x <= b.maxX + .16 &&
        q.z >= b.minZ - .16 && q.z <= b.maxZ + .16)) return true
    }
    return false
  })
}

export function roomLayout(scan, entries, player, view) {
  const covers = entries.filter(e => e.kind === 'cover')
  const boxes = [...(scan?.boxes ?? []), ...covers.flatMap(c => c.boxes)]
  const clear = (p, r = .27) => {
    if (scan?.floor && !scan.contains(p, r)) return false
    return !boxes.some(b => p.x > b.minX - r && p.x < b.maxX + r && p.z > b.minZ - r && p.z < b.maxZ + r)
  }
  const paths = []
  const routes = []
  const add = (kind, path, manual = false) => {
    if (!path.length || kind !== 'stairs' && !clear(path[0])) return
    if (kind === 'stairs' && throughWall(path, boxes)) return
    if (routes.some(r => same(r.path[0], path[0]))) return
    if (kind === 'stairs' && manual) paths.push(path)
    routes.push({ kind, path, manual })
  }
  for (const e of [...entries].reverse()) {
    if (e.kind === 'spot') add('spot', [e.p], true)
    if (e.kind === 'stairs') add('stairs', e.path, true)
    if (e.kind === 'cover') for (const path of e.routes) add('cover', clear(path[1]) ? path : [path[0]], true)
  }
  for (const path of scan?.stairs ?? []) add('stairs', path)
  for (const p of scan?.covers ?? []) add('cover', [p])
  for (const p of scan?.spawns ?? []) add('floor', [p])
  const dir = forward(view)
  if (!dir.lengthSq()) dir.z = -1
  const right = new V(-dir.z, 0, dir.x)
  // In a room with no scan the original facing direction is used for the
  // first two targets. More entry points are available around the player.
  for (const radius of [2.7, 1.9, 3.65]) for (const angle of [-.4,.42,1.1,-1.27,2.18,-2.4,3.1,.09]) {
    const p = player.clone().setY(0).addScaledVector(dir, Math.cos(angle) * radius)
      .addScaledVector(right, Math.sin(angle) * radius)
    // A sparse scan may only contain walls. Don't sample across one.
    const blocked = boxes.some(b => {
      if (b.height < 1.65) return false
      for (let i = 1; i < 52; i++) {
        const t = i / 52, x = player.x + (p.x - player.x) * t, z = player.z + (p.z - player.z) * t
        if (x >= b.minX - .04 && x <= b.maxX + .04 && z >= b.minZ - .04 && z <= b.maxZ + .04) return true
      }
      return false
    })
    if (!blocked) add('floor', [p])
  }
  return {
    boxes, routes, clear, floorY: (x, z) => stairHeight(paths, x, z) ?? scan?.floorY(x, z) ?? 0,
    hasSteps: !!paths.length || !!scan?.stairs.length,
  }
}

// XR setup uses a ray at an adjustable elevation. A player standing upstairs
// can mark the bottom of a flight with a negative offset without leaving the landing.
export class RoomSetup {
  constructor(scene) {
    this.entries = []
    this.mode = 'spot'
    this.level = 0
    this.height = 1.1
    this.masks = new Group()
    scene.add(this.masks)
    this.material = new MeshBasicMaterial({ colorWrite: false, depthWrite: true })
  }
  select(mode) {
    this.mode = mode
    this.level = 0
    this.first = null
  }
  adjust(dir) {
    if (this.mode === 'stairs') this.level = Math.max(-3.6, Math.min(3.6, +(this.level + dir * .18).toFixed(2)))
    if (this.mode === 'cover') this.height = Math.max(.5, Math.min(2.2, +(this.height + dir * .1).toFixed(1)))
  }
  target(origin, dir, player) {
    const t = (this.level - origin.y) / dir.y
    if (!Number.isFinite(t) || t < .1 || t > 10) return null
    const p = origin.clone().addScaledVector(dir, t)
    if (groundDistance(player, p) < .68) return null
    return p
  }
  mark(p, player, scan) {
    if (!p) return 'Point at a surface 0.7–10 m away'
    if (this.entries.length >= 12) return 'Undo a marker before adding another'
    if (this.mode === 'spot') {
      if (groundDistance(player, p) < 1.2) return 'Choose a spot at least 1.2 m away'
      this.entries.push({ kind: 'spot', p })
      return 'Spawn marked'
    }
    if (!this.first) {
      this.first = p
      return this.mode === 'cover' ? 'Mark the other end of the front edge' : 'Set the other landing height, then mark it'
    }
    const a = this.first, d = groundDistance(a, p)
    if (d < .46 || d > 7) return 'Choose a span between 0.5 and 7 m'
    if (this.mode === 'cover') {
      const entry = couch(a, p, player, this.height)
      const mask = new Mesh(new BoxGeometry(entry.width, entry.height, entry.depth), this.material)
      mask.rotation.y = entry.yaw
      mask.position.copy(entry.center).setY(entry.height / 2)
      mask.renderOrder = -200
      this.masks.add(mask)
      entry.mask = mask
      this.entries.push(entry)
    } else {
      const slope = Math.abs(a.y - p.y) / d
      if (slope < .1 || slope > 1.6) return 'Adjust height to match the rise of the stairs'
      const path = stairPath(a, p)
      const boxes = [...(scan?.boxes ?? []), ...this.entries.flatMap(e => e.boxes ?? [])]
      if (throughWall(path, boxes)) return 'Wall blocks this route. Mark a different landing.'
      this.entries.push({ kind: 'stairs', path })
      this.level = 0
    }
    this.first = null
    return this.mode === 'cover' ? 'Cover saved' : 'Stair route saved'
  }
  undo() {
    if (this.first) { this.first = null; return }
    const last = this.entries.pop()
    if (last?.mask) {
      this.masks.remove(last.mask)
      last.mask.geometry.dispose()
    }
  }
  dispose() {
    while (this.entries.length) this.undo()
    this.masks.removeFromParent()
    this.material.dispose()
  }
}
