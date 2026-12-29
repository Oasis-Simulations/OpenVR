import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import marble from './assets/white_marble.webp'
import oak from './assets/white_oak_veneer.webp'
import stone from './assets/marble_01.webp'
import coast from './assets/coast.webp'
import tomato from './assets/tomato.webp'
import lemon from './assets/lemon.webp'
import beef from './assets/beef.webp'
import crust from './assets/crust.webp'
import fillet from './assets/fillet.webp'
import roast from './assets/roast.webp'
import broth from './assets/broth.webp'
import curds from './assets/curds.webp'

export const PI = Math.PI,
  TAU = 2 * PI,
  half = PI / 2
export const vec = (x, y, z) => new T.Vector3(x, y, z)
export const textures = {}
export const palette = {
  enamel: 0xfff6dc,
  brass: 0xdfa54d,
  copper: 0xdc7945,
  steel: 0xc5d0d9,
  iron: 0x222529,
  graphite: 0x343639,
  green: 0x224d40,
  teal: 0x10605c,
  rust: 0xaa4324,
  jade: 0x52846c,
  timber: 0xaf5b2f,
}
export function randomStream(n) {
  return () => ((n = (Math.imul(n, 1664525) + 1013904223) | 0) >>> 0) / 4294967296
}
export function canvasTexture(w, h, draw, srgb = true) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'), w, h)
  const tex = new T.CanvasTexture(c)
  if (srgb) tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}
function noise(lines) {
  const rnd = randomStream(987)
  return canvasTexture(
    512,
    512,
    (ctx, w, h) => {
      const image = ctx.createImageData(w, h)
      for (let y = 0; y < h; y++) {
        const row = lines ? rnd() * 0.37 : 0
        for (let x = 0; x < w; x++) {
          const i = (x + y * w) * 4,
            value = 255 * (row + rnd() * (lines ? 0.13 : 1))
          image.data.set([value, value, value, 255], i)
        }
      }
      ctx.putImageData(image, 0, 0)
    },
    false,
  )
}
export async function loadSurfaceMaps() {
  const loader = new T.TextureLoader()
  await Promise.all(
    Object.entries({
      marble,
      oak,
      stone,
      coast,
      tomato,
      lemon,
      beef,
      crust,
      fillet,
      roast,
      broth,
      curds,
    }).map(async ([name, url]) => {
      const map = await loader.loadAsync(url)
      map.colorSpace = T.SRGBColorSpace
      map.anisotropy = 8
      textures[name] = map
    }),
  )
  textures.fleck = noise(false)
  textures.brush = noise(true)
  for (const name of ['marble', 'oak', 'stone', 'fleck', 'brush']) {
    const map = textures[name]
    map.wrapS = map.wrapT = T.RepeatWrapping
  }
  textures.shadow = canvasTexture(256, 256, (c) => {
    const g = c.createRadialGradient(128, 128, 0, 128, 128, 128)
    for (const [s, a] of [
      [0, 1],
      [0.27, 0.9],
      [0.44, 0.65],
      [0.68, 0.22],
      [0.85, 0.06],
      [1, 0],
    ])
      g.addColorStop(s, 'rgba(22,9,3,' + a + ')')
    c.fillStyle = g
    c.fillRect(0, 0, 256, 256)
  })
}
const surfaces = {
  ceramic: { roughness: 0.23 },
  matte: { roughness: 0.81 },
  lacquer: { roughness: 0.32 },
  metal: { metalness: 0.88, roughness: 0.28 },
  steel: { metalness: 0.8, roughness: 0.35, bump: 'brush', bumpScale: 0.00023 },
  chrome: { metalness: 0.94, roughness: 0.14 },
  cast: { metalness: 0.45, roughness: 0.57, bump: 'fleck', bumpScale: 0.0002 },
  marble: { roughness: 0.33, map: 'marble' },
  wood: { roughness: 0.57, map: 'oak', bump: 'oak', bumpScale: 0.0013 },
  stone: { roughness: 0.61, map: 'stone' },
  skin: { roughness: 0.34, bump: 'fleck', bumpScale: 0.00014 },
  rind: { roughness: 0.55, bump: 'fleck', bumpScale: 0.00042 },
  leaf: { roughness: 0.41, side: T.DoubleSide },
  liquid: { roughness: 0.13 },
  cloth: { roughness: 0.86, bump: 'fleck', bumpScale: 0.00045 },
  tomato: { roughness: 0.36, map: 'tomato' },
  lemon: { roughness: 0.54, map: 'lemon' },
  beef: { roughness: 0.43, map: 'beef' },
  crust: { roughness: 0.41, map: 'crust', bump: 'crust', bumpScale: 0.0013 },
  glow: { basic: true },
  plain: { roughness: 0.62 },
  fillet: { roughness: 0.38, map: 'fillet', bump: 'fillet', bumpScale: 0.00061 },
  roast: { roughness: 0.47, map: 'roast', bump: 'roast', bumpScale: 0.00128 },
  curds: { roughness: 0.33, map: 'curds', bump: 'curds', bumpScale: 0.00059 },
  broth: { roughness: 0.265, map: 'broth', bump: 'broth', bumpScale: 0.00087 },
}
const mats = new Map()
export function paint(color, type = 'plain') {
  if (color?.isMaterial) return color
  const key = type + '-' + color
  if (mats.has(key)) return mats.get(key)
  const { basic, map, bump, ...settings } = surfaces[type]
  if (map && textures[map]) settings.map = textures[map]
  if (bump && textures[bump]) settings.bumpMap = textures[bump]
  const m = basic
    ? new T.MeshBasicMaterial({ color, toneMapped: false })
    : new T.MeshStandardMaterial({ color, ...settings })
  m.userData.finish = type
  mats.set(key, m)
  return m
}
export const metal = (col = palette.steel) => paint(col, 'metal')
export const ceramic = (col = palette.enamel) => paint(col, 'ceramic')
export const wood = (col = 0xffe4ba) => paint(col, 'wood')
export function add(parent, node, x = 0, y = 0, z = 0, rot) {
  node.position.set(x, y, z)
  if (Array.isArray(rot)) node.rotation.set(...rot)
  else if (rot) node.rotation.y = rot
  parent?.add(node)
  return node
}
export function group(parent, ...args) {
  return add(parent, new T.Group(), ...args)
}
export function mesh(parent, geo, material, ...args) {
  const m = new T.Mesh(geo, paint(material))
  m.castShadow = m.receiveShadow = !m.material.transparent && !m.material.isMeshBasicMaterial
  return add(parent, m, ...args)
}
// Additional samples on large flat surfaces carry the offline lighting.
// Small bevels keep the same number of segments regardless of panel size.
function panel(w, h, d, r, step) {
  const sizes = [w, h, d]
  const segments = sizes.map((s) => Math.ceil(s / step) + (r ? 2 : 0))
  const geo = new T.BoxGeometry(w, h, d, ...segments)
  if (!r) return geo
  const { position, normal, uv } = geo.attributes
  const pos = vec(),
    center = vec(),
    norm = vec()
  r = Math.min(r, w * 0.49, h * 0.49, d * 0.49)
  for (let i = 0; i < position.count; i++) {
    pos.fromBufferAttribute(position, i)
    norm.fromBufferAttribute(normal, i)
    for (let j = 0; j < 3; j++) {
      const a = sizes[j] * 0.5,
        f = pos.getComponent(j) / a
      const u = Math.abs(f) > 0.99999 ? Math.sign(f) * a : (f * (a - r) * segments[j]) / (segments[j] - 2)
      pos.setComponent(j, u)
      center.setComponent(j, T.MathUtils.clamp(u, r - a, a - r))
    }
    if (Math.abs(norm.y) > 0.9) uv.setXY(i, pos.x / w + 0.5, 0.5 - (Math.sign(norm.y) * pos.z) / d)
    else if (Math.abs(norm.z) > 0.9) uv.setXY(i, 0.5 + (Math.sign(norm.z) * pos.x) / w, pos.y / h + 0.5)
    norm.subVectors(pos, center).normalize()
    pos.copy(center).addScaledVector(norm, r)
    position.setXYZ(i, pos.x, pos.y, pos.z)
    normal.setXYZ(i, norm.x, norm.y, norm.z)
  }
  return geo
}
export function box(p, m, x, y, z, w, h, d, r = 0, rot) {
  const type = m.userData?.finish
  const step =
    (type === 'marble' && w < 1.76) || (type === 'wood' && Math.abs(y - 0.021) < 0.001)
      ? 0.035
      : type === 'steel' || type === 'marble'
        ? 0.073
        : type === 'stone'
          ? 0.12
          : 0.17
  const geo =
    Math.max(w, h, d) > 0.25 && w * h + w * d + h * d > 0.063
      ? panel(w, h, d, r, step)
      : r
        ? new RoundedBoxGeometry(w, h, d, 1, r)
        : new T.BoxGeometry(w, h, d)
  return mesh(p, geo, m, x, y, z, rot)
}
export function ball(p, m, x, y, z, w, h = w, d = w, n = 16, rot) {
  return mesh(
    p,
    new T.SphereGeometry(1, n, Math.max(5, Math.floor(n * 0.64))).scale(w, h, d),
    m,
    x,
    y,
    z,
    rot,
  )
}
export function cylinder(p, m, x, y, z, r, h, top = r, n = 24, rot) {
  return mesh(p, new T.CylinderGeometry(top, r, h, n), m, x, y, z, rot)
}
export function ring(p, m, x, y, z, r, tube, rot = [half, 0, 0], n = 32) {
  return mesh(p, new T.TorusGeometry(r, tube, 5, n), m, x, y, z, rot)
}
export function lathe(p, m, x, y, z, profile, n = 32, rot) {
  return mesh(
    p,
    new T.LatheGeometry(
      profile.map((a) => new T.Vector2(...a)),
      n,
    ),
    m,
    x,
    y,
    z,
    rot,
  )
}
export function rod(p, m, a, b, r, n = 7, r2 = r) {
  const start = vec(...a),
    end = vec(...b),
    mid = start.clone().lerp(end, 0.5)
  const obj = cylinder(p, m, mid.x, mid.y, mid.z, r, start.distanceTo(end), r2, n)
  obj.quaternion.setFromUnitVectors(vec(0, 1, 0), end.sub(start).normalize())
  return obj
}
export function tube(p, m, points, r, n = 8, segments = points.length * 3) {
  const curve = new T.CatmullRomCurve3(points.map((a) => vec(...a)))
  return mesh(p, new T.TubeGeometry(curve, segments, r, n), m)
}
export function slab(p, m, points, depth, bevel, x, y, z, rot) {
  const shape = new T.Shape(points.map((xy) => new T.Vector2(...xy)))
  const geo = new T.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
  })
  geo.translate(0, 0, -depth / 2)
  return mesh(p, geo, m, x, y, z, rot)
}
export function uv(node, sx, sy, ox = 0, oy = 0, swap = false) {
  const attr = node.geometry.attributes.uv
  for (let i = 0; i < attr.count; i++) {
    const a = attr.getX(i),
      b = attr.getY(i)
    attr.setXY(i, (swap ? b : a) * sx + ox, (swap ? a : b) * sy + oy)
  }
  return node
}
const shadeMats = new Map()
export function shade(p, x, y, z, w, d, opacity = 0.4, angle = 0) {
  if (!shadeMats.has(opacity)) {
    shadeMats.set(
      opacity,
      new T.MeshBasicMaterial({
        map: textures.shadow,
        transparent: true,
        opacity,
        depthWrite: false,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    )
  }
  const s = mesh(p, new T.PlaneGeometry(w, d), shadeMats.get(opacity), x, y + 0.0006, z, [-half, 0, angle])
  s.renderOrder = 1
  return s
}
export function sign(p, tex, x, y, z, w, h, rot, basic = false) {
  const material = basic
    ? new T.MeshBasicMaterial({ map: tex, toneMapped: false, transparent: true })
    : new T.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.52 })
  return mesh(p, new T.PlaneGeometry(w, h), material, x, y, z, rot)
}
export function lettering(label, bg, fg, size = 48, serif = false) {
  return canvasTexture(512, 128, (c, w, h) => {
    if (bg) {
      c.fillStyle = bg
      c.fillRect(0, 0, w, h)
    }
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillStyle = fg
    c.font = '800 ' + size + 'px ' + (serif ? 'Fraunces' : 'Manrope')
    c.fillText(label, w / 2, h / 2, w - 25)
  })
}

// Collapse fixed details into a draw per finish. Separate assemblies are used
// for moving parts, so picking doesn't depend on any individual triangle ID.
const batchedMaterials = new Map()
export function batch(root) {
  root.updateWorldMatrix(true, true)
  const inverse = root.matrixWorld.clone().invert()
  const buckets = new Map()
  root.traverse((o) => {
    if (!o.isMesh) return
    const mat = o.material
    const finish = mat.userData.finish
    const key = (finish || mat.uuid) + '-' + (o.castShadow ? 1 : 0)
    if (!buckets.has(key)) {
      if (finish && !batchedMaterials.has(finish)) {
        const m = mat.clone()
        m.color.set(0xffffff)
        m.vertexColors = true
        batchedMaterials.set(finish, m)
      }
      buckets.set(key, { geos: [], mat: finish ? batchedMaterials.get(finish) : mat, source: o })
    }
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()
    g.applyMatrix4(new T.Matrix4().multiplyMatrices(inverse, o.matrixWorld))
    if (finish && !g.attributes.color) {
      const rgb = new Float32Array(3 * g.attributes.position.count)
      for (let i = 0; i < rgb.length; i += 3) mat.color.toArray(rgb, i)
      g.setAttribute('color', new T.BufferAttribute(rgb, 3))
    }
    buckets.get(key).geos.push(g)
  })
  root.clear()
  for (const { geos, mat, source } of buckets.values()) {
    const obj = new T.Mesh(geos.length > 1 ? mergeGeometries(geos) : geos[0], mat)
    obj.renderOrder = source.renderOrder
    obj.castShadow = source.castShadow
    obj.receiveShadow = source.receiveShadow
    root.add(obj)
  }
  return root
}
