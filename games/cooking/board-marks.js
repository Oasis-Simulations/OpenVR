import * as T from 'three'
import { COUNTER, clamp, mounts } from './layout.js'
import { cutPoint } from './targets.js'

// The oak in equipment.cuttingBoard is turned slightly on the counter.
// Its printed grain is 644 x 418 mm at 42.4 mm above the marble. Inset
// the entire decal past even the rounded corners of the routed groove.
const board = mounts.board,
  angle = -0.017
const cos = Math.cos(angle),
  sin = Math.sin(angle)
const width = 896,
  height = 560,
  mm = 588 / width

// Half the depth under the knife (mm), wet wood tint, film radius and
// maximum number of little seeds or fragments left on the board.
const food = {
  tomato: [48, 0xb74612, 13, 2],
  lemon: [38, 0x9a6714, 12, 0],
  mozzarella: [45, 0xc7ac78, 8, 0],
  onion: [46, 0x956038, 7, 2],
  chives: [21, 0x57601a, 4, 4],
  garlic: [16, 0xb18a42, 6, 3],
  asparagus: [42, 0x737033, 4, 3],
}

// Paint in millimetres across and along the edge. DataTexture row zero
// is the near edge of the board. Visit only the footprint of each stroke.
function brush(data, x, z, yaw) {
  const c = Math.cos(yaw),
    s = Math.sin(yaw)
  return (across, along, rx, rz, color, opacity, turn = 0, bend = 0, soft = false) => {
    const cx = x + c * across + s * along,
      cz = z - s * across + c * along
    const co = Math.cos(yaw + turn),
      si = Math.sin(yaw + turn)
    const w = rx * (1 + Math.abs(bend))
    const dx = w * Math.abs(co) + rz * Math.abs(si)
    const dz = w * Math.abs(si) + rz * Math.abs(co)
    const left = Math.max(0, Math.floor(width / 2 + (cx - dx) / mm))
    const right = Math.min(width, Math.ceil(width / 2 + (cx + dx) / mm))
    const top = Math.max(0, Math.floor(height / 2 - (cz + dz) / mm))
    const bottom = Math.min(height, Math.ceil(height / 2 - (cz - dz) / mm))
    const sharp = soft ? 1 : Math.min(rx, rz) / mm + 0.55
    for (let j = top; j < bottom; j++) {
      const b = (height / 2 - j - 0.5) * mm - cz
      for (let i = left; i < right; i++) {
        const a = (i + 0.5 - width / 2) * mm - cx
        const v = (si * a + co * b) / rz
        const u = (co * a - si * b) / rx - bend * v * v
        const coverage = 1 - u * u - v * v
        if (coverage <= 0) continue
        const k = 4 * (j * width + i)
        const alpha = opacity * Math.min(1, coverage * sharp)
        const under = ((1 - alpha) * data[k + 3]) / 255
        const mix = alpha / (alpha + under)
        data[k] += ((color >> 16) - data[k]) * mix
        data[k + 1] += (((color >> 8) & 255) - data[k + 1]) * mix
        data[k + 2] += ((color & 255) - data[k + 2]) * mix
        data[k + 3] = 255 * (alpha + under)
      }
    }
  }
}

function impression(dab, e, g, item) {
  const { id } = e
  const [radius, stain, film, fragments] = food[id]
  const wet = id === 'tomato' || id === 'lemon'
  const press = id === 'garlic' && g.id === 'steak'
  const speed = Number.isFinite(e.speed) ? Math.max(0, e.speed) : 0.55
  const force = speed / (speed + 0.55)
  const draw = Number.isFinite(e.draw) ? clamp(e.draw / 0.09, 0, 1) : 0
  // The reported point already includes tracking error. Bias the liquid
  // back toward the food without displacing the edge a second time.
  const bias = Number.isFinite(e.offset) ? clamp(-e.offset * 180, -5, 5) : 0
  let seed = 731 * item.cuts + id.charCodeAt(0)
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const reach = radius * (0.72 + rnd() * 0.39) + 5 + draw * 15
  const center = radius * (rnd() - 0.5) * 0.4
  const span = press ? 17 : film * (0.86 + force * 0.28)
  dab(bias, 0, span, radius + 5 * draw, stain, wet ? 0.18 : 0.1, 0, rnd() - 0.5, true)
  if (!press) {
    dab(0, center, 0.66, reach, 0x56250e, 0.12 + 0.12 * force)
    dab(-0.73, center, 0.52, reach * 0.78, 0xfff0be, 0.16)
  }

  // The curved meniscus catches a narrow strip of window light. Keep
  // that glint on the left even when the ingredient has been turned.
  const light = -item.yaw
  const lx = Math.cos(light),
    lz = -Math.sin(light)
  for (let i = 0; i < (wet ? 9 : 3); i++) {
    const side = rnd() < 0.5 ? -1 : 1
    const x = bias + (rnd() - 0.5) * span * (i < 3 ? 1.1 : 2.4)
    const z = side * radius * (i < 3 ? rnd() * 0.76 : 0.64 + rnd() * 0.62)
    const r = wet && i < 3 ? 3.4 + rnd() * 3.8 : 0.85 + rnd() * (1.5 + force)
    const arc = 0.36 + rnd() * 0.39
    dab(x, z, r, r * (1 + rnd() * 0.55), stain, wet ? 0.22 : 0.13, light)
    dab(
      x - lx * r * 0.71,
      z - lz * r * 0.71,
      0.63,
      r * arc,
      0xfffbd7,
      0.32 + rnd() * 0.32,
      light,
      r * arc * arc,
    )
  }

  const count = press ? 5 : Math.round(fragments * (0.61 + 0.39 * rnd()))
  for (let i = 0; i < count; i++) {
    const x = bias + (rnd() - 0.5) * (press ? 32 : 25)
    const z = (rnd() - 0.5) * radius * 2.32
    const a = rnd() * Math.PI
    const size = 0.69 + rnd() * 0.47
    if (id === 'tomato') {
      dab(x, z, 2.73, 3.91 * size, 0xd7620b, 0.33, a)
      dab(x, z, 1.43, 2.35 * size, 0x976017, 0.72, a)
      dab(x - lx * 0.31, z - lz * 0.31, 1.14, 2.03 * size, 0xffdd84, 0.95, a)
    } else if (id === 'chives' || id === 'asparagus') {
      dab(x, z, 1.56 * size, 2.42 * size, id === 'chives' ? 0x35641a : 0x72842d, 0.89, a)
      dab(x, z, 0.76 * size, 1.59 * size, 0xaac65c, 0.72, a)
    } else if (id === 'onion') {
      dab(x, z, 1.17, 5.17 * size, 0x8d2859, 0.62, a, 1.14)
      dab(x + Math.cos(a), z - Math.sin(a), 1.04, 4.7 * size, 0xffe9db, 0.8, a, 1.12)
    } else {
      dab(x, z, 1.81 * size, 2.72 * size, 0x966128, 0.44, a)
      dab(x - lx * 0.43, z - lz * 0.43, 1.45 * size, 2.56 * size, 0xffefb9, 0.87, a, 0.48)
    }
  }
}

export function boardMarks(root, g) {
  const data = new Uint8ClampedArray(width * height * 4)
  const map = new T.DataTexture(new Uint8Array(data.buffer), width, height)
  map.colorSpace = T.SRGBColorSpace
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.anisotropy = 2
  const material = new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false })
  const mesh = new T.Mesh(new T.PlaneGeometry((width * mm) / 1000, (height * mm) / 1000), material)
  mesh.name = 'Cutting board marks'
  mesh.position.set(board.x, COUNTER + 0.0428, board.z)
  mesh.rotation.set(-Math.PI / 2, angle, 0, 'YXZ')
  mesh.renderOrder = 0.5 // above the grain, below contact shadows
  mesh.visible = false
  mesh.addEventListener('removed', () => {
    mesh.geometry.dispose()
    material.dispose()
    map.dispose()
  })
  root.add(mesh)
  return function markEvent(e) {
    if (e.type === 'start' && mesh.visible) {
      data.fill(0)
      mesh.visible = false
    }
    if (e.type !== 'cut' || !Object.hasOwn(food, e.id)) return
    const item = g.items[e.id]
    const at = e.cutPoint ?? cutPoint(g, e.id, item.cuts - 1)
    const dx = (at.x - board.x) * 1000,
      dz = (at.z - board.z) * 1000
    const x = dx * cos - dz * sin,
      z = dx * sin + dz * cos
    if (!Number.isFinite(x + z + item.yaw)) return
    if (Math.abs(x) > (width * mm) / 2 || Math.abs(z) > (height * mm) / 2) return
    impression(brush(data, x, z, item.yaw - angle), e, g, item)
    mesh.visible = true
    map.needsUpdate = true
  }
}
