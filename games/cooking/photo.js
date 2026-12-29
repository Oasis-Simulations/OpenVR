import { WebGLRenderTarget, PerspectiveCamera, HalfFloatType, RawShaderMaterial } from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { OutputShader } from 'three/addons/shaders/OutputShader.js'

// A single photograph of the served 3D dish. Render independently of the
// player's view so XR controllers, hints and menus don't cover the plate.
export async function photograph(view, rig) {
  const { renderer, scene, items } = view
  const { x, y, z } = items.plate.position
  const camera = new PerspectiveCamera(35, 1, 0.025, 5)
  camera.position.set(x - 0.31, y + 0.572, z - 0.068)
  camera.lookAt(x, y + 0.021, z)
  const n = 640
  const linear = new WebGLRenderTarget(n, n, {
    type: HalfFloatType,
    samples: renderer.xr.isPresenting ? 0 : 4,
  })
  const image = new WebGLRenderTarget(n, n, { depthBuffer: false })
  const { vertexShader, fragmentShader } = OutputShader
  const material = new RawShaderMaterial({
    vertexShader,
    fragmentShader,
    defines: { ACES_FILMIC_TONE_MAPPING: 1, SRGB_TRANSFER: 1 },
    uniforms: {
      tDiffuse: { value: linear.texture },
      toneMappingExposure: { value: renderer.toneMappingExposure },
    },
  })
  const pass = new FullScreenQuad(material)
  const bytes = new Uint8Array(n * n * 4)
  const previous = renderer.getRenderTarget(),
    xr = renderer.xr.enabled,
    visible = rig.visible
  try {
    let pixels
    try {
      renderer.xr.enabled = false
      rig.visible = false
      renderer.setRenderTarget(linear)
      renderer.render(scene, camera)
      renderer.setRenderTarget(image)
      pass.render(renderer)
      pixels = renderer.readRenderTargetPixelsAsync(image, 0, 0, n, n, bytes)
    } finally {
      renderer.setRenderTarget(previous)
      renderer.xr.enabled = xr
      rig.visible = visible
    }
    await pixels
  } finally {
    linear.dispose()
    image.dispose()
    material.dispose()
    pass.dispose()
  }
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = n
  const ctx = canvas.getContext('2d')
  const data = ctx.createImageData(n, n)
  const stride = n * 4
  for (let i = 0; i < n; i++)
    data.data.set(bytes.subarray(i * stride, (i + 1) * stride), (n - i - 1) * stride)
  ctx.putImageData(data, 0, 0)
  return canvas
}
