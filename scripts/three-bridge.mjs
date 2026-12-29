// Runs in the game document (including child frames) before its engine loads.
// No library imports or game-specific globals. Use the game's own Three classes.
export function installThreeBridge() {
  const events = window.__THREE_DEVTOOLS__ ??= new EventTarget()
  const output = document.createElement('canvas')
  output.setAttribute('data-openvr-eyes', '')
  output.style.cssText = 'position:fixed!important;inset:0!important;width:160px!important;height:10px!important;z-index:2147483647!important;pointer-events:none!important'
  output.width = 160
  output.height = 10
  const style = document.createElement('style')
  style.textContent = `
    html body, html body * { visibility: hidden !important }
    canvas[data-openvr-world], canvas[data-openvr-eyes] { visibility: visible !important }
    canvas[data-openvr-world] { position: fixed !important; inset: 0 !important;
      width: 100vw !important; height: 100vh !important; margin: 0 !important }
  `
  const ctx = output.getContext('2d', { alpha: false })
  let pose, lastPose = 0, lastScene = -Infinity, active, problem = '', rendered = 0
  const eyes = new WeakMap()
  const seen = new WeakSet()
  let lockVersion = 0
  document.addEventListener('pointerlockchange', () => { lockVersion++ })

  function restore() {
    output.remove()
    style.remove()
    active?.removeAttribute('data-openvr-world')
    active = null
  }

  window.__openVR = {
    status: () => ({
      available: performance.now() - lastScene < 1500, locked: !!document.pointerLockElement,
      lockVersion, stereo: output.isConnected, rendered, problem,
    }),
    track(value) {
      pose = value
      lastPose = performance.now()
      if (!value) restore()
    },
  }

  // A stopped stream must never strand the page in its split view.
  setInterval(() => {
    if (pose && performance.now() - lastPose > 1000) window.__openVR.track(null)
    if (performance.now() - lastScene > 1500) restore()
  }, 500)

  function eligible(renderer, scene, camera, target) {
    if (!scene?.isScene || !camera?.isPerspectiveCamera || camera.isArrayCamera ||
        camera.parent?.isCubeCamera || camera.fov <= 0 || camera.far / camera.near < 25 ||
        renderer.xr?.isPresenting || target?.isWebGLCubeRenderTarget) return false
    const canvas = renderer.domElement
    if (!canvas.isConnected || canvas.clientWidth < innerWidth * 0.48 || canvas.clientHeight < innerHeight * 0.42) return false
    // Leave square environment maps, thumbnails and low-resolution auxiliary passes alone.
    if (target && (target.width < 240 || target.height < 160 ||
        Math.abs(target.width / target.height / (canvas.width / canvas.height) - 1) > 0.15)) return false
    return true
  }

  function cameras(camera, views) {
    let pair = eyes.get(camera)
    if (!pair) {
      pair = [camera.clone(false), camera.clone(false)]
      eyes.set(camera, pair)
    }
    camera.updateWorldMatrix(true, false)
    for (let i = 0; i < 2; i++) {
      const eye = pair[i], view = views[i]
      // Game camera (including any parent rig) × tracked offset from the initial head.
      // The original camera keeps owning locomotion, aiming and third-person follow.
      eye.matrix.fromArray(view.matrix).premultiply(camera.matrixWorld)
      eye.matrix.decompose(eye.position, eye.quaternion, eye.scale)
      eye.matrixAutoUpdate = false
      eye.updateMatrixWorld(true)
      eye.layers.mask = camera.layers.mask
      eye.near = camera.near
      eye.far = camera.far
      eye.coordinateSystem = camera.coordinateSystem
      eye._reversedDepth = camera.reversedDepth
      // Only the optical terms come from XR. Preserve the engine's depth convention,
      // near and far planes (WebGPU and WebGL have different clip-space Z).
      const m = eye.projectionMatrix.copy(camera.projectionMatrix).elements
      ;[m[0], m[5], m[8], m[9]] = view.lens
      eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert()
    }
    return pair
  }

  function drawPair(renderer, render, scene, camera, target, views) {
    const pair = cameras(camera, views)
    const { autoClear, autoClearColor, autoClearDepth, autoClearStencil } = renderer
    // A target uses backing pixels. The default framebuffer uses logical pixels.
    // getViewport/getScissor only need a Vector4-compatible copy destination.
    const rect = () => ({ copy({ x, y, z, w }) { Object.assign(this, { x, y, z, w }); return this } })
    const viewport = target ? target.viewport.clone() : renderer.getViewport(rect())
    const scissor = target ? target.scissor.clone() : renderer.getScissor(rect())
    const test = renderer.getScissorTest()
    const priorTest = target?.scissorTest
    function set(x, y, w, h, sx = x, sy = y, sw = w, sh = h) {
      if (target) {
        target.viewport.set(x, y, w, h)
        target.scissor.set(sx, sy, sw, sh)
        // WebGL caches the viewport at bind time. WebGPU reads it at render time.
        if (renderer.isWebGLRenderer) renderer.setRenderTarget(target)
      } else {
        renderer.setViewport(x, y, w, h)
        renderer.setScissor(sx, sy, sw, sh)
      }
    }
    try {
      renderer.setScissorTest(true)
      if (target) target.scissorTest = true
      for (let i = 0; i < 2; i++) {
        const width = viewport.z / 2
        set(viewport.x + i * width, viewport.y, width, viewport.w)
        // WebGPU clears an entire attachment, regardless of scissor.
        if (i && !renderer.isWebGLRenderer) {
          renderer.autoClear = renderer.autoClearColor = renderer.autoClearDepth = renderer.autoClearStencil = false
        }
        render.call(renderer, scene, pair[i])
      }
    } finally {
      Object.assign(renderer, { autoClear, autoClearColor, autoClearDepth, autoClearStencil })
      renderer.setScissorTest(test)
      if (target) target.scissorTest = priorTest
      set(viewport.x, viewport.y, viewport.z, viewport.w, scissor.x, scissor.y, scissor.z ?? scissor.width, scissor.w ?? scissor.height)
    }
  }

  function present(canvas, id) {
    if (!pose || !canvas.isConnected) return
    // Keep the game's own swapchain. Copying a presented WebGPU texture
    // to a second canvas can return a blank frame and adds a full GPU copy.
    if (active !== canvas) {
      restore()
      active = canvas
      canvas.setAttribute('data-openvr-world', '')
      document.documentElement.append(style)
    }
    // A small sync word in the overscan identifies the actual pose of this frame
    // after video encoding, drops and network jitter. Menu frames carry no word.
    const bits = 0xb600 | id
    for (let i = 0; i < 16; i++) {
      ctx.fillStyle = bits & (1 << i) ? 'white' : 'black'
      ctx.fillRect(i * 10, 0, 10, 10)
    }
    const parent = document.fullscreenElement ?? document.documentElement
    if (output.parentElement !== parent) parent.append(output)
    rendered++
  }

  events.addEventListener('observe', ({ detail: renderer }) => {
    if (!(renderer?.isWebGLRenderer || renderer?.isWebGPURenderer) || seen.has(renderer)) return
    seen.add(renderer)
    const render = renderer.render
    let busy = false, scheduled = false
    renderer.render = function (scene, camera, ...rest) {
      const target = renderer.getRenderTarget()
      if (busy || problem || !eligible(renderer, scene, camera, target)) {
        return render.call(this, scene, camera, ...rest)
      }
      lastScene = performance.now()
      if (!pose) return render.call(this, scene, camera, ...rest)
      // Children of a fullscreen canvas are fallback content and never appear
      // in the captured tab. Leave native canvas fullscreen before adding the marker.
      if (document.fullscreenElement instanceof HTMLCanvasElement) {
        void document.exitFullscreen().catch(() => { problem = 'Could not leave canvas fullscreen.' })
        return render.call(this, scene, camera, ...rest)
      }
      busy = true
      try {
        drawPair(renderer, render, scene, camera, target, pose.eyes)
        if (!scheduled) {
          scheduled = true
          const id = pose.id
          // Postprocessing passes finish within this animation callback.
          queueMicrotask(() => {
            scheduled = false
            present(renderer.domElement, id)
          })
        }
      } catch (error) {
        problem = String(error.message).slice(0, 160)
        restore()
        return render.call(this, scene, camera, ...rest)
      } finally { busy = false }
    }
  })
}
