import { Color, Fog, GridHelper, PerspectiveCamera, Raycaster, Scene, Vector2, WebGLRenderer } from 'three'
import { createPanel, type PanelOptions } from './panel.js'
import { trackInput } from './input.js'
import { enterXR, type Mode } from './xr.js'

export interface ViewerOptions extends PanelOptions {
  /** Distance from the viewer at launch, in metres. */
  distance?: number
  /** Put buttons inside this element instead of the floating launcher. */
  controls?: HTMLElement
  /** Update a live source on headset frames when window.requestAnimationFrame pauses. */
  onXRFrame?: (time: number, frame: XRFrame) => void
}

export function createViewer(source: HTMLElement, options: ViewerOptions, mode: Mode | 'preview') {
  const distance = options.distance ?? 0.58
  if (!(distance > 0 && Number.isFinite(distance))) throw RangeError('OpenVR distance must be positive.')
  const panel = createPanel(source, options)
  const { mesh } = panel
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('webgl2', { antialias: true, alpha: true })
  if (!context) {
    panel.dispose()
    throw Error('WebGL 2 is unavailable. Check hardware acceleration or try another browser.')
  }
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true })
  const scene = new Scene()
  const camera = new PerspectiveCamera(55, 1, 0.015, 30)
  const grid = new GridHelper(12, 96, 0x537285, 0x243847)
  if (mode !== 'immersive-ar') {
    scene.background = new Color(0x101a27)
    scene.fog = new Fog(scene.background, 1, 4)
    grid.position.y = mode === 'preview' ? -0.43 : -1.5
    scene.add(grid)
  }
  scene.add(mesh)
  mesh.position.z = -distance
  const abort = new AbortController()
  const { signal } = abort
  let input: ReturnType<typeof trackInput> | undefined
  let placed = false, zoom = 1, invalid = true, lastVersion = -1

  function frame(time: number, xrFrame?: XRFrame) {
    if (xrFrame) options.onXRFrame?.(time, xrFrame)
    panel.update(time)
    if (xrFrame) {
      const space = renderer.xr.getReferenceSpace()!
      if (!placed) {
        const viewer = xrFrame.getViewerPose(space)
        if (!viewer) return
        const { position: p, orientation: q } = viewer.transform
        mesh.position.set(p.x, p.y - 0.05, p.z)
        mesh.quaternion.set(0, q.y, 0, q.w).normalize()
        mesh.translateZ(-distance)
        grid.position.y = p.y - 1.5
        placed = true
      }
      // Fit portrait cards in the vertical field at the default distance.
      if (mesh.visible && options.width === undefined && mesh.scale.y > 1.2 * distance) {
        const fit = 1.2 * distance / mesh.scale.y
        mesh.scale.x *= fit
        mesh.scale.y *= fit
      }
      mesh.updateMatrixWorld()
      input?.update(xrFrame)
    } else {
      if (mode !== 'preview') return
      const version = mesh.material.map!.version
      if (!invalid && version === lastVersion && !(source instanceof HTMLVideoElement)) return
      invalid = false
      lastVersion = version
      // Fit the live page after changes to either its layout or the window.
      const extent = Math.max(mesh.scale.y, mesh.scale.x / camera.aspect)
      camera.position.z = extent * 1.28 / zoom - distance
      grid.position.y = -mesh.scale.y / 2 - 0.12
    }
    try { renderer.render(scene, camera) }
    catch (error) {
      // Dispose after the active Three.js animation callback returns.
      queueMicrotask(() => options.onError?.(error as Error))
    }
  }

  function preview(host: HTMLElement) {
    host.prepend(canvas)
    const resize = () => {
      const w = host.clientWidth, h = host.clientHeight
      renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      invalid = true
    }
    resize()
    window.addEventListener('resize', resize, { signal })
    const ray = new Raycaster()
    const start = new Vector2()
    let yaw = 0, dragged = false
    canvas.addEventListener('pointerdown', e => {
      if (e.button !== 0) return
      canvas.setPointerCapture(e.pointerId)
      start.set(e.clientX, e.clientY)
      dragged = false
      yaw = mesh.rotation.y
    })
    canvas.addEventListener('pointermove', e => {
      if (!canvas.hasPointerCapture(e.pointerId)) return
      const dx = e.clientX - start.x
      if (dragged || Math.hypot(dx, e.clientY - start.y) >= 5) {
        dragged = true
        mesh.rotation.y = Math.max(-1.1, Math.min(1.1, yaw + dx * 0.004))
        invalid = true
      }
    })
    canvas.addEventListener('pointerup', e => {
      if (dragged || !canvas.hasPointerCapture(e.pointerId) || Math.hypot(e.clientX - start.x, e.clientY - start.y) >= 5) return
      const rect = canvas.getBoundingClientRect()
      ray.setFromCamera(new Vector2(2 * (e.clientX - rect.left) / rect.width - 1, 1 - 2 * (e.clientY - rect.top) / rect.height), camera)
      const uv = ray.intersectObject(mesh, false)[0]?.uv
      if (uv) panel.press(uv.x, uv.y)
    })
    canvas.addEventListener('wheel', e => {
      e.preventDefault()
      zoom = Math.max(0.55, Math.min(1.4, zoom - e.deltaY * 0.001))
      invalid = true
    }, { passive: false })
    renderer.setAnimationLoop(frame)
  }

  return {
    panel, preview,
    reset() { mesh.rotation.y = 0; zoom = 1; invalid = true },
    async enter() {
      if (mode === 'preview') throw Error('Close the preview before entering XR.')
      renderer.setAnimationLoop(frame)
      const session = await enterXR(renderer, mode, 'local')
      input = trackInput(session, renderer.xr.getReferenceSpace()!, panel, scene)
      return session
    },
    dispose() {
      abort.abort()
      renderer.setAnimationLoop(null)
      input?.dispose()
      panel.dispose()
      grid.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    },
  }
}
