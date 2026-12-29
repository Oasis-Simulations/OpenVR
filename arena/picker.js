// The launcher already has an immersive session. Only mount the game scene
// and use its frame callback until the player chooses Games.
import { SRGBColorSpace, WebGLRenderTarget } from 'three'
import { createTactical } from './main.js'

let fonts
function loadFonts() {
  return fonts ??= Promise.all([['Condensed', '700'], ['Barlow', '600']].map(async ([name, weight]) => {
    const face = new FontFace(name, 'url(/tactical/fonts/' + name.toLowerCase() + '.woff2)', { weight })
    return face.load()
  })).then(loaded => {
    for (const font of loaded) document.fonts.add(font)
  }).catch(error => { fonts = undefined; throw error })
}

// Capture shop icons offscreen. The XR framebuffer belongs to the headset
// and the library can still be presenting while the assets load.
function shopCamera(renderer) {
  const width = 700, height = 213
  const target = new WebGLRenderTarget(width, height, { colorSpace: SRGBColorSpace, samples: 2 })
  const pixels = new Uint8Array(width * height * 4)
  const previous = renderer.getRenderTarget(), alpha = renderer.getClearAlpha()
  const xr = renderer.xr.enabled
  return {
    capture(scene, camera) {
      renderer.xr.enabled = false
      renderer.setRenderTarget(target)
      renderer.setClearAlpha(0)
      renderer.clear()
      renderer.render(scene, camera)
      renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels)
      const image = document.createElement('canvas')
      image.width = width; image.height = height
      const context = image.getContext('2d'), data = context.createImageData(width, height)
      const row = width * 4
      for (let y = 0; y < height; y++) {
        data.data.set(pixels.subarray(y * row, (y + 1) * row), (height - y - 1) * row)
      }
      context.putImageData(data, 0, 0)
      return image
    },
    restore() {
      renderer.xr.enabled = xr
      renderer.setClearAlpha(alpha)
      renderer.setRenderTarget(previous)
      target.dispose()
    },
  }
}

export async function mountTactical({ renderer, onReturn, signal }) {
  const session = renderer.xr.getSession()
  if (!session || typeof onReturn !== 'function') throw Error('Start Tactical from the VR picker.')
  await loadFonts()
  signal?.throwIfAborted()
  if (renderer.xr.getSession() !== session) throw Error('The VR session ended while loading Tactical.')
  const overlay = document.createElement('canvas')
  const shop = shopCamera(renderer)
  try {
    return createTactical({ renderer, overlay, capture: shop.capture, onReturn })
  } finally {
    shop.restore()
  }
}
