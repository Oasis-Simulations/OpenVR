import * as T from 'three'
import { fonts, ground, manifest, skies, trees } from './assets.js'
import { finishes } from './finishes.js'

const image = (src, tries = 3) =>
  new Promise((ok, no) => {
    const i = new Image()
    i.onload = () => ok(i)
    // The hosted edition loads pictures over the network, so a dropped request gets another go.
    i.onerror = () => (tries > 1 ? setTimeout(() => image(src, tries - 1).then(ok, no), 600) : no(Error('Could not load an image')))
    i.src = src
  })
export async function loadFonts() {
  const faces = [
    new FontFace('Overpass', `url(${fonts.overpass})`, { weight: '100 900' }),
    new FontFace('B612', `url(${fonts.mono})`),
  ]
  await Promise.all(faces.map(async (f) => document.fonts.add(await f.load())))
}

const cache = new Map()
const once = (key, make) => {
  if (!cache.has(key)) cache.set(key, make())
  return cache.get(key)
}
export function scratch(w, h) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return [c, c.getContext('2d', { willReadFrequently: true })]
}
export function arrayTexture(data, w, h, n, color) {
  const t = new T.DataArrayTexture(data, w, h, n)
  t.format = T.RGBAFormat
  t.type = T.UnsignedByteType
  if (color) t.colorSpace = T.SRGBColorSpace
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.minFilter = T.LinearMipmapLinearFilter
  t.magFilter = T.LinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

/** Stacks scanned materials into texture arrays: color and normal.xy/roughness. */
export async function groundArrays(ids, size) {
  const images = await Promise.all(ids.map((id) => image(ground[id])))
  const a = new Uint8Array(size * size * 4 * ids.length),
    b = new Uint8Array(size * size * 4 * ids.length)
  const [, x] = scratch(size, size * 2)
  images.forEach((img, i) => {
    x.drawImage(img, 0, 0, size, size * 2)
    a.set(x.getImageData(0, 0, size, size).data, i * size * size * 4)
    b.set(x.getImageData(0, size, size, size).data, i * size * size * 4)
  })
  return { color: arrayTexture(a, size, size, ids.length, true), normal: arrayTexture(b, size, size, ids.length), mean: ids.map((id) => manifest.ground[id].mean) }
}

/** Fills see-through texels with the plant's own color, so small mips keep it. */
function bleed(d) {
  const mean = [0, 0, 0]
  let n = 1
  for (let i = 0; i < d.length; i += 28) if (d[i + 3] > 140) (mean[0] += d[i]), (mean[1] += d[i + 1]), (mean[2] += d[i + 2]), n++
  for (let k = 0; k < 3; k++) mean[k] /= n
  for (let i = 0; i < d.length; i += 4) {
    const a = Math.min(1, d[i + 3] / 170)
    if (a < 1) for (let k = 0; k < 3; k++) d[i + k] = mean[k] + (d[i + k] - mean[k]) * a
  }
  return d
}

/** Four-angle plant sprites, one species per layer. */
export async function plantArrays(ids, w = 1024, h = 512) {
  const pairs = await Promise.all(ids.map((id) => Promise.all(trees[id].map(image))))
  const a = new Uint8Array(w * h * 4 * ids.length),
    b = new Uint8Array(w * h * 4 * ids.length)
  const [, x] = scratch(w, h)
  // Rows are flipped so v runs upward from the roots.
  x.setTransform(1, 0, 0, -1, 0, h)
  pairs.forEach(([c, n], i) => {
    x.clearRect(0, 0, w, h)
    x.drawImage(c, 0, 0, w, h)
    a.set(bleed(x.getImageData(0, 0, w, h).data), i * w * h * 4)
    x.drawImage(n, 0, 0, w, h)
    b.set(x.getImageData(0, 0, w, h).data, i * w * h * 4)
  })
  const color = arrayTexture(a, w, h, ids.length, true),
    normal = arrayTexture(b, w, h, ids.length)
  for (const t of [color, normal]) t.wrapS = t.wrapT = T.ClampToEdgeWrapping
  return { color, normal, info: ids.map((id) => manifest.trees[id]) }
}

export const skyInfo = (id) => manifest.skies[id]
export async function skyTexture(id) {
  const t = new T.Texture(await image(skies[id]))
  t.colorSpace = T.NoColorSpace
  t.wrapS = T.RepeatWrapping
  t.minFilter = t.magFilter = T.LinearFilter
  t.generateMipmaps = false
  t.needsUpdate = true
  return t
}

/** Ordinary repeating textures for train interiors and hardware. */
export const surface = (id, size = 512) =>
  once('surface/' + id, () => {
    const make = (color) => {
      const [c] = scratch(size, size)
      const t = new T.CanvasTexture(c)
      t.wrapS = t.wrapT = T.RepeatWrapping
      t.anisotropy = 8
      if (color) t.colorSpace = T.SRGBColorSpace
      return t
    }
    const out = { map: make(true), normalMap: make() }
    image(ground[id]).then((img) => {
      const half = img.height / 2
      out.map.image.getContext('2d').drawImage(img, 0, 0, img.width, half, 0, 0, size, size)
      const x = out.normalMap.image.getContext('2d')
      x.drawImage(img, 0, half, img.width, half, 0, 0, size, size)
      // Normal maps ship as xy + roughness. Rebuild z for the stock shader.
      const im = x.getImageData(0, 0, size, size),
        d = im.data
      for (let i = 0; i < d.length; i += 4) {
        const a = d[i] / 127.5 - 1,
          b = d[i + 1] / 127.5 - 1
        d[i + 2] = 127.5 + 127.5 * Math.sqrt(Math.max(0, 1 - a * a - b * b))
      }
      x.putImageData(im, 0, 0)
      out.map.needsUpdate = out.normalMap.needsUpdate = true
    })
    return out
  })

/** Draws once into a canvas and caches the texture. */
export function painted(key, w, h, draw, options = {}) {
  return once('painted/' + key, () => {
    const [c, x] = scratch(w, h)
    draw(x, w, h)
    const t = new T.CanvasTexture(c)
    if (options.color !== false) t.colorSpace = T.SRGBColorSpace
    if (options.repeat) t.wrapS = t.wrapT = T.RepeatWrapping
    t.anisotropy = 8
    return t
  })
}
/** Fine orange-peel and grain used by paint, plastic and vinyl. */
export const grain = () =>
  painted('grain', 256, 256, (x, w, h) => {
    const im = x.createImageData(w, h)
    const base = Float32Array.from({ length: w * h }, Math.random)
    const at = (i, j) => base[((j + h) % h) * w + ((i + w) % w)]
    const soft = (i, j) => (at(i, j) * 2 + at(i + 1, j) + at(i - 1, j) + at(i, j + 1) + at(i, j - 1)) / 6
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const k = (j * w + i) * 4
        im.data[k] = 128 + (soft(i + 1, j) - soft(i - 1, j)) * 150
        im.data[k + 1] = 128 + (soft(i, j + 1) - soft(i, j - 1)) * 150
        im.data[k + 2] = 240
        im.data[k + 3] = 255
      }
    x.putImageData(im, 0, 0)
  }, { color: false, repeat: true })

/** Close-up surface detail: normal.xy and relative roughness. */
export const finishMap = (name, repeat = 1) =>
  once('finish/' + name + repeat, () => {
    const t = new T.Texture()
    t.wrapS = t.wrapT = T.RepeatWrapping
    t.repeat.setScalar(repeat)
    t.anisotropy = 8
    once('finish-image/' + name, () => image(finishes[name])).then((i) => ((t.image = i), (t.needsUpdate = true)))
    return t
  })
export { image as picture }
