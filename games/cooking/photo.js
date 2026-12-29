import { WebGLRenderTarget, PerspectiveCamera, HalfFloatType, RawShaderMaterial } from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { OutputShader } from 'three/addons/shaders/OutputShader.js'

// Keep the same camera and buffers while inspecting a serving. The actual
// plate turns in the scene so highlights, occlusion and shadows follow it.
function plateCamera(view, rig) {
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
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = n
  const ctx = canvas.getContext('2d')
  const data = ctx.createImageData(n, n)
  const stride = n * 4
  async function capture(angle) {
    const previous = renderer.getRenderTarget(),
      xr = renderer.xr.enabled,
      visible = rig.visible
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
    for (let i = 0; i < n; i++)
      data.data.set(bytes.subarray(i * stride, (i + 1) * stride), (n - i - 1) * stride)
    ctx.putImageData(data, 0, 0)
    canvas.dataset.angle = Math.round((angle * 180) / Math.PI)
  }
  function dispose() {
    linear.dispose()
    image.dispose()
    material.dispose()
    pass.dispose()
  }
  return { canvas, capture, dispose }
}

function rotateControls(canvas, g) {
  const fingers = new Map()
  const angle = () => {
    const [a, b] = fingers.values()
    return Math.atan2(b.y - a.y, b.x - a.x)
  }
  const point = (e) => ({ x: e.clientX, y: e.clientY })
  const turn = (amount) => g.turn('plate', amount)
  canvas.addEventListener('pointerdown', (e) => {
    if (g.menu !== 'inspect' || e.button !== 0 || fingers.size >= 2) return
    try {
      canvas.setPointerCapture(e.pointerId)
    } catch {
      return
    }
    fingers.set(e.pointerId, point(e))
  })
  canvas.addEventListener('pointermove', (e) => {
    const from = fingers.get(e.pointerId)
    if (!from || g.menu !== 'inspect') return
    const previous = fingers.size === 2 ? angle() : 0
    fingers.set(e.pointerId, point(e))
    turn(
      fingers.size === 2 ? previous - angle() : ((e.clientX - from.x) * Math.PI * 1.65) / canvas.clientWidth,
    )
  })
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
    canvas.addEventListener(name, (e) => fingers.delete(e.pointerId))
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (g.menu !== 'inspect') return
      e.preventDefault()
      turn(-e.deltaY * 0.004)
    },
    { passive: false },
  )
  canvas.addEventListener('keydown', (e) => {
    if (g.menu !== 'inspect' || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return
    e.preventDefault()
    turn(((e.key === 'ArrowLeft' ? -1 : 1) * Math.PI) / 12)
  })
}

// Coalesce fast moves while the GPU is returning pixels. The result card
// and download reuse the same canvas as the full inspection view.
export function plateReview(view, g, app) {
  let serving,
    shot,
    angle,
    busy = false
  return () => {
    if (busy) return
    if (serving !== g.completed) {
      shot?.dispose()
      serving = g.completed
      shot = angle = null
      app.photo = null
      if (!serving || serving.failed) return
      try {
        shot = plateCamera(view, app.vr.rig)
        rotateControls(shot.canvas, g)
      } catch {
        // The illustrated recipe remains available without a GPU capture.
        return
      }
    }
    if (!shot || angle === g.items.plate.yaw) return
    angle = g.items.plate.yaw
    busy = true
    shot
      .capture(angle)
      .then(() => {
        if (g.completed === serving) app.photo = shot.canvas
      })
      .catch(() => {
        shot.dispose()
        shot = null
      })
      .finally(() => {
        busy = false
      })
  }
}
