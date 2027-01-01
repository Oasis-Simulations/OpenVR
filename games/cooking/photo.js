import { WebGLRenderTarget, PerspectiveCamera, HalfFloatType, RawShaderMaterial } from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { OutputShader } from 'three/addons/shaders/OutputShader.js'
import { turnDelta } from './motion.js'

// The shader, camera and readback buffers survive a new lesson. Release
// the larger multisampled targets when leaving review. A fresh canvas per
// serving keeps delayed browser events local to the dish they came from.
function photoPipeline() {
  const n = 640
  const camera = new PerspectiveCamera(35, 1, 0.025, 5)
  const { vertexShader, fragmentShader } = OutputShader
  const material = new RawShaderMaterial({
    vertexShader,
    fragmentShader,
    defines: { ACES_FILMIC_TONE_MAPPING: 1, SRGB_TRANSFER: 1 },
    uniforms: {
      tDiffuse: { value: null },
      toneMappingExposure: { value: 1 },
    },
  })
  const pass = new FullScreenQuad(material)
  const bytes = new Uint8Array(n * n * 4)
  let data
  function plateCamera(view, rig) {
    const { renderer, scene, items } = view
    const { x, y, z } = items.plate.position
    camera.position.set(x - 0.31, y + 0.572, z - 0.068)
    camera.lookAt(x, y + 0.021, z)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = n
    const ctx = canvas.getContext('2d')
    data ??= ctx.createImageData(n, n)
    const linear = new WebGLRenderTarget(n, n, {
      type: HalfFloatType,
      samples: renderer.xr.isPresenting ? 0 : 4,
    })
    const image = new WebGLRenderTarget(n, n, { depthBuffer: false })
    material.uniforms.tDiffuse.value = linear.texture
    material.uniforms.toneMappingExposure.value = renderer.toneMappingExposure
    const stride = n * 4
    function capture() {
      const previous = renderer.getRenderTarget(),
        xr = renderer.xr.enabled,
        visible = rig.visible
      try {
        renderer.xr.enabled = false
        rig.visible = false
        renderer.setRenderTarget(linear)
        renderer.render(scene, camera)
        renderer.setRenderTarget(image)
        pass.render(renderer)
        return renderer.readRenderTargetPixelsAsync(image, 0, 0, n, n, bytes)
      } finally {
        renderer.setRenderTarget(previous)
        renderer.xr.enabled = xr
        rig.visible = visible
      }
    }
    function draw(angle) {
      for (let i = 0; i < n; i++)
        data.data.set(bytes.subarray(i * stride, (i + 1) * stride), (n - i - 1) * stride)
      ctx.putImageData(data, 0, 0)
      canvas.dataset.angle = Math.round((angle * 180) / Math.PI)
    }
    function dispose() {
      linear.dispose()
      image.dispose()
      material.uniforms.tDiffuse.value = null
    }
    return { canvas, capture, draw, dispose }
  }
  return plateCamera
}

function rotateControls(canvas, g) {
  const fingers = new Map()
  const serving = g.completed
  const active = () => g.menu === 'inspect' && g.completed === serving
  const valid = (e) =>
    Number.isInteger(e.pointerId) && Number.isFinite(e.clientX) && Number.isFinite(e.clientY)
  const angle = () => {
    const [a, b] = fingers.values()
    const x = b.clientX - a.clientX,
      y = b.clientY - a.clientY
    return Math.hypot(x, y) > 10 ? Math.atan2(y, x) : null
  }
  const turn = (amount) => g.turn('plate', amount)
  canvas.addEventListener('pointerdown', (e) => {
    if (!active() || e.button !== 0 || !valid(e) || fingers.has(e.pointerId)) return
    const [first, second] = fingers.values()
    if (second || (first && (first.pointerType !== 'touch' || e.pointerType !== 'touch'))) return
    try {
      canvas.setPointerCapture(e.pointerId)
    } catch {
      return
    }
    fingers.set(e.pointerId, e)
  })
  function sample(e) {
    const from = fingers.get(e.pointerId)
    if (!from || !active() || !valid(e)) return
    if (e.type === 'pointermove' && e.buttons === 0) return fingers.clear()
    // Capture keeps delivering events beyond the picture's CSS bounds.
    const { left, right, top, bottom, width } = canvas.getBoundingClientRect()
    if (e.clientX < left || e.clientX >= right || e.clientY < top || e.clientY >= bottom)
      return fingers.clear()
    const previous = fingers.size === 2 ? angle() : null
    fingers.set(e.pointerId, e)
    if (fingers.size === 1) {
      const dx = e.clientX - from.clientX
      if (dx && width) turn((dx * Math.PI * 1.65) / width)
    } else if (previous !== null) {
      const next = angle()
      if (next !== null && next !== previous) turn(-turnDelta(previous, next))
    }
  }
  canvas.addEventListener('pointermove', sample)
  canvas.addEventListener('pointerup', (e) => {
    // A quick swipe can deliver its last position only on release.
    sample(e)
    fingers.delete(e.pointerId)
  })
  for (const name of ['pointercancel', 'lostpointercapture', 'pointerleave'])
    canvas.addEventListener(name, (e) => {
      if (fingers.has(e.pointerId)) fingers.clear()
    })
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!active()) return
      e.preventDefault()
      turn(-e.deltaY * 0.004)
    },
    { passive: false },
  )
  canvas.addEventListener('keydown', (e) => {
    if (!active() || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return
    e.preventDefault()
    turn(((e.key === 'ArrowLeft' ? -1 : 1) * Math.PI) / 12)
  })
  return fingers
}

// Coalesce fast moves while the GPU is returning pixels. The result card
// and download reuse the same canvas as the full inspection view.
export function plateReview(view, g, app) {
  let serving,
    plateCamera,
    shot,
    fingers,
    angle,
    busy = false
  async function capture(yaw) {
    busy = true
    try {
      await shot.capture()
      if (g.completed !== serving) return
      // Let a slow GPU show progress mid-drag. After lift, only paint
      // the final pose, and never overwrite a reversal to the cached pose.
      const current = g.items.plate.yaw
      if (current === angle || (current !== yaw && !fingers.size)) return
      shot.draw(yaw)
      angle = yaw
      app.photo = shot.canvas
    } catch {
      shot.dispose()
      shot = app.photo = null
    } finally {
      busy = false
    }
  }
  return () => {
    if (g.menu !== 'inspect' && fingers?.size) fingers.clear()
    if (serving !== g.completed) {
      app.photo = null
      if (busy) return
      shot?.dispose()
      serving = g.completed
      shot = fingers = angle = null
      if (!serving || serving.failed) return
      try {
        plateCamera ??= photoPipeline()
        shot = plateCamera(view, app.vr.rig)
        fingers = rotateControls(shot.canvas, g)
      } catch {
        // The illustrated recipe remains available without a GPU capture.
        return
      }
    }
    if (!busy && shot && angle !== g.items.plate.yaw) capture(g.items.plate.yaw)
  }
}
