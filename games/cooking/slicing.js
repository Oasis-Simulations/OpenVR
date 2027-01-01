import { Box3 } from 'three'
import { boardRemainder, boardSlice } from './food.js'
import { batch, group, half } from './geometry.js'
import { indexSurface } from './indexed.js'
import { cutPlanes, roundEnd } from './targets.js'

// Only the few tenths of a second around contact need independent parts.
// Keep them in the ingredient's local frame so a turn of the board portion
// also turns the pivot, the cut face and any rounds already on the wood.
function compact(obj) {
  batch(obj)
  for (const m of obj.children) indexSurface(m.geometry)
  return obj
}

// Project the baked rim and face vertices onto the board normal. The
// contact moves from the lip to the curved skin as an end piece tips.
function support(mesh, s, c, scale, pitch) {
  const x = s * Math.cos(pitch),
    y = -c * scale * Math.cos(pitch),
    z = Math.sin(pitch)
  let height = -Infinity
  for (let j = 0; j < mesh.children.length; j++) {
    const v = mesh.children[j].geometry.attributes.position.array
    for (let i = 0; i < v.length; i += 3) height = Math.max(height, x * v[i] + y * v[i + 1] + z * v[i + 2])
  }
  return height
}

function assembly(id) {
  const root = group()
  const planes = cutPlanes[id]
  const pieces = []
  for (let i = 0; i <= planes.length; i++) {
    const { mount, shadow, h } = boardSlice(root, id, i)
    const mesh = compact(mount)
    const { x, y } = mesh.position,
      tilt = -mesh.rotation.z,
      pitch = mesh.rotation.x
    const right = new Box3().setFromObject(mesh, true).max.x
    // Measure the actual, slightly uneven edge after its in-plane spin.
    const box = new Box3()
    for (const { geometry } of mesh.children) {
      geometry.computeBoundingBox()
      box.union(geometry.boundingBox)
    }
    const r = box.max.x
    const plane = planes[i] ?? roundEnd(id)
    let left = planes[i - 1] ?? -roundEnd(id)
    if (i > 0 && i < planes.length) left = Math.max(left, pieces[i - 1].right)
    // Allow for the bevel and the relief of both freshly exposed faces.
    const clearance = 0.0007 + ((box.max.y - h) * (plane - left)) / h
    pieces.push({
      mesh,
      shadow,
      x,
      y,
      tilt,
      pitch,
      right,
      r,
      h,
      plane,
      width: plane - left - 2 * clearance,
      clearance,
      paired: i === planes.length - 1,
      slide: x + r * Math.cos(tilt) + h * Math.sin(tilt) - plane,
      rise: y - support(mesh, Math.sin(tilt), Math.cos(tilt), 1, pitch),
      time: Infinity,
    })
  }
  const rest = [null]
  for (let i = 1; i < planes.length; i++) {
    const part = group(root)
    boardRemainder(part, id, i)
    rest.push(compact(part))
  }
  return { root, id, pieces, rest }
}

const settle = 0.055
function setDown(piece) {
  piece.mesh.position.set(piece.x, piece.y, 0)
  piece.mesh.rotation.set(piece.pitch, 0, -piece.tilt)
  piece.mesh.scale.y = 1
  piece.time = Infinity
}

function pose(piece) {
  const { mesh, time, duration, tilt, r, h } = piece
  if (time >= duration + settle) return setDown(piece)
  const t = Math.min(1, Math.max(0, time / duration))
  // Gravity accelerates the opening round. After impact the near edge
  // rocks once against its support, with almost no lift on soft cheese.
  const u = Math.max(0, (time - duration) / settle)
  const rock = piece.rebound * Math.sin(Math.PI * u) * (1 - u) ** 2
  const angle = half - (half - tilt) * t * (0.25 + 0.75 * t) + rock
  const c = Math.cos(angle),
    s = Math.sin(angle)
  const open = Math.min(1, c / Math.cos(tilt))
  // Knife guides span a wider section of the whole fruit than one
  // serving. Expose the face at the knife, easing the thickness down
  // as the rounded outside rolls out of view.
  const thickness = h + (piece.width - h) * (1 - open) ** 2
  // The last two rounds separate like falling dominoes. Keep the lower
  // edge of the leading one clear of the heel until it too starts moving.
  const lead = piece.paired && piece.slide > 0 ? 0.02 * open * (1 - open) : 0
  mesh.scale.y = thickness / h
  mesh.rotation.set(piece.pitch * open, 0, -angle)
  mesh.position.set(
    piece.plane - r * c - thickness * s + piece.slide * open - piece.clearance * (1 - open) ** 2 - lead,
    support(mesh, s, c, mesh.scale.y, mesh.rotation.x) + piece.rise * open ** 2,
    0,
  )
}

export function slicing(g, base, content) {
  const models = {},
    active = []
  function finish(rig) {
    if (rig.cover) {
      rig.cover.removeFromParent()
      rig.cover = null
    }
    rig.root.removeFromParent()
    base[rig.id].visible = true
    active.splice(active.indexOf(rig), 1)
  }
  function action(e) {
    if (e.type === 'start') {
      while (active.length) finish(active.at(-1))
      return
    }
    const { id } = e
    if ((e.type === 'grab' || e.type === 'place') && models[id]?.root.parent) finish(models[id])
    if (e.type !== 'cut' || !g.motion || g.loc(id) !== 'board') return
    if (id !== 'mozzarella' && id !== 'lemon' && !(id === 'tomato' && g.id !== 'soup')) return
    const count = g.items[id].cuts
    const last = cutPlanes[id].length
    if (count < 1 || count > last) return
    const rig = (models[id] ??= assembly(id))
    // Desktop taps start an automatic stroke. Pointer and tracked-hand
    // cuts arrive at real edge contact and start separating immediately.
    let delay = e.physical ? 0 : 0.132
    if (!rig.root.parent) {
      active.push(rig)
      rig.count = count - 1
      rig.portion = g.items[id]
      for (const piece of rig.pieces) setDown(piece)
      if (delay && !rig.count) {
        // Reuse the whole ingredient that updateItems is about to replace.
        rig.cover = base[id].children[0]
        if (rig.cover) rig.root.add(rig.cover)
        else delay = 0
      }
      content[id].add(rig.root)
      base[id].visible = false
    }
    if (count <= rig.count) return
    const speed = Number.isFinite(e.speed) ? Math.min(1, Math.max(0, e.speed * 0.45)) : 0
    const duration = (id === 'lemon' ? 0.194 : id === 'mozzarella' ? 0.238 : 0.215) - speed * 0.032
    for (let i = rig.count; i < (count === last ? count + 1 : count); i++) {
      const piece = rig.pieces[i]
      piece.time = -delay - (i === last ? 0.045 : 0)
      piece.duration = duration
      piece.rebound = (id === 'mozzarella' ? 0.019 : 0.043) * (1 + 0.43 * speed)
    }
    rig.count = count
    rig.changed = true
  }
  function update(dt) {
    let changed = false
    for (let i = active.length - 1; i >= 0; i--) {
      const rig = active[i]
      const { id, pieces, portion, rest } = rig
      if (
        !g.motion ||
        portion !== g.items[id] ||
        portion.place !== 'board' ||
        portion.cuts !== rig.count ||
        g.held(id)
      ) {
        finish(rig)
        changed = true
        continue
      }
      const elapsed = g.paused ? 0 : dt
      if (!elapsed && !rig.changed) continue
      rig.changed = false
      let count = 0,
        moving = false
      for (let j = 0; j < rig.count; j++) {
        pieces[j].time += elapsed
        if (pieces[j].time >= 0) count = j + 1
        else moving = true
      }
      const last = rest.length
      if (rig.count === last) pieces[last].time += elapsed
      if (rig.cover && count) {
        rig.cover.removeFromParent()
        rig.cover = null
      }
      for (let j = 1; j < rest.length; j++) rest[j].visible = count === j
      const contact = count === last && g.id === 'caprese' ? Math.min(1, pieces[last - 1].time * 10) : 0
      for (let j = 0; j < pieces.length; j++) {
        const part = pieces[j]
        part.mesh.visible = j < count || count === last
        if (part.shadow) part.shadow.visible = contact > 0
        if (!part.mesh.visible) continue
        if (part.time !== Infinity) {
          pose(part)
          if (part.time !== Infinity) moving = true
          changed = true
        }
        if (part.shadow?.visible) {
          part.shadow.position.x = part.mesh.position.x
          const span = Math.cos(part.mesh.rotation.z) / Math.cos(part.tilt)
          part.shadow.scale.x = contact * Math.max(0.01, span)
        }
      }
      if (!moving) finish(rig)
    }
    return changed
  }
  return { action, update }
}
