import type { PerspectiveCamera, Scene, WebGLRenderer, WebGLRenderTarget } from 'three'
import { createHud, type HudItem } from './adapter-hud.js'
import { createInputSender, moveActions, readControllers, resolveKeys, type AdapterAction, type Binding } from './adapter-input.js'
import { createFramePump } from './adapter-loop.js'
import { createLookServo, wrap, type Heading } from './adapter-look.js'
import { createRig, isFree, writeHeading, type Rig } from './adapter-rig.js'

export type { AdapterAction, Binding } from './adapter-input.js'

export type AdapterInput =
  | { type: 'action', action: AdapterAction, pressed: boolean }
  /** Raw left stick: x to the right, y towards the player. */
  | { type: 'move', x: number, y: number }
  /** Right stick in third person: x to the right, y towards the player. */
  | { type: 'look', x: number, y: number, dt: number }
  /** First person: the ray the player points with, in game world units. */
  | { type: 'aim', origin: [number, number, number], direction: [number, number, number] }

export type MenuItem = { label: string, key: Binding } | { label: string, click: string }

export type AdapterOptions = {
  renderer: WebGLRenderer
  scene: Scene
  camera: PerspectiveCamera
  mode?: 'first-person' | 'third-person'
  /** Game units in one real metre. */
  unitsPerMeter?: number
  /** Key or mouse button the game expects for each action. */
  keys?: Partial<Record<AdapterAction, Binding>>
  /** First person: aim with the right controller or by looking. */
  aim?: 'controller' | 'head'
  snapTurnDegrees?: number
  /** Level the view. Defaults to true in first person. Third person retains the game's camera pitch. */
  levelHorizon?: boolean
  /** Extra buttons in the VR menu. */
  menu?: MenuItem[]
  /** Elements whose text stays readable in the headset, such as score and health. */
  hud?: string | HTMLElement
  /** Where the Enter VR button goes. false installs no button. */
  button?: HTMLElement | false
  /** Return true to handle an input yourself and skip its keyboard or mouse event. */
  onInput?: (input: AdapterInput) => boolean | void
  onError?: (error: Error) => void
  /** The game's THREE namespace. Only needed when its scene has no Mesh to learn from. */
  THREE?: unknown
}

export type AdapterHandle = {
  /** Call from a click or tap. */
  enter(): Promise<XRSession>
  exit(): Promise<void>
  dispose(): Promise<void>
  recenter(): void
  readonly session: XRSession | null
  status(): {
    available: boolean, presenting: boolean, message: string, frames: number, menuOpen: boolean,
    spatialMenu: boolean, aim: 'mouse' | 'camera' | 'searching' | 'off', bypassedPostprocessing: boolean,
    menuItems: { label: string, position: number[] }[],
  }
}

type AnyRenderer = WebGLRenderer & { isWebGPURenderer?: boolean }
type AnyTarget = (WebGLRenderTarget & { isXRRenderTarget?: boolean }) | null

const registry = Symbol.for('openvr.adapter')
const nativeXR = 'This game already has its own VR mode. OpenVR leaves it unchanged.'

async function availability(): Promise<string> {
  if (!window.isSecureContext) return 'VR needs HTTPS or localhost. This page was opened without it. You can keep playing on this screen.'
  if (!navigator.xr) return 'This browser cannot open VR. Keep playing on this screen, or open this page in the browser on your headset.'
  try {
    if (await navigator.xr.isSessionSupported('immersive-vr')) return ''
  } catch (error) {
    if ((error as Error).name === 'SecurityError') return 'The page that embeds this game blocks VR. It needs allow="xr-spatial-tracking" on the frame.'
  }
  return 'No VR headset is available to this browser. Keep playing on this screen, or open this page in the browser on your headset.'
}

function check(options: AdapterOptions) {
  const renderer = options?.renderer as AnyRenderer, { scene, camera } = options ?? {}
  if (renderer?.isWebGPURenderer) throw Error('OpenVR adapter: WebGPURenderer is not supported. Use THREE.WebGLRenderer.')
  if (typeof renderer?.render !== 'function' || typeof renderer.xr?.setSession !== 'function' || !renderer.domElement) {
    throw Error('OpenVR adapter: renderer must be a THREE.WebGLRenderer.')
  }
  if (!scene?.isScene) throw Error('OpenVR adapter: scene must be a THREE.Scene.')
  if (!camera?.isPerspectiveCamera) throw Error('OpenVR adapter: camera must be a THREE.PerspectiveCamera.')
  const { unitsPerMeter = 1, mode = 'first-person', snapTurnDegrees = 30 } = options
  if (!(unitsPerMeter > 0) || !Number.isFinite(unitsPerMeter)) throw Error('OpenVR adapter: unitsPerMeter must be a positive number.')
  if (mode !== 'first-person' && mode !== 'third-person') throw Error('OpenVR adapter: mode must be first-person or third-person.')
  if (!Number.isFinite(snapTurnDegrees)) throw Error('OpenVR adapter: snapTurnDegrees must be a number.')
}

/**
 * Put an existing Three.js WebGL game in a headset. The game keeps its renderer, scene,
 * camera, loop and controls. Nothing changes until the player enters VR.
 */
export function attachOpenVR(options: AdapterOptions): AdapterHandle {
  check(options)
  const renderer = options.renderer as AnyRenderer & { [registry]?: AdapterHandle }
  if (renderer[registry]) return renderer[registry]

  const { mode = 'first-person', unitsPerMeter = 1, aim = 'controller', snapTurnDegrees = 30, levelHorizon = mode === 'first-person', onInput } = options
  const firstPerson = mode === 'first-person'
  const keys = resolveKeys(options.keys)
  const canvas = renderer.domElement
  const pump = createFramePump()
  const sender = createInputSender(canvas)

  let session: XRSession | null = null
  let entering: Promise<XRSession> | undefined
  let disposed = false, available = false, message = ''
  let teardown: (() => void) | undefined
  let run: ReturnType<typeof present> | undefined

  const foreign = () => !session && !entering && (renderer.xr.enabled || renderer.xr.isPresenting)

  /** Everything that exists only while a session is running. */
  function present(active: XRSession) {
    let view = { scene: options.scene, camera: options.camera }
    let rig: Rig = createRig(view.camera, unitsPerMeter, levelHorizon)
    let hud = createHud(rig, renderer, unitsPerMeter, options.THREE as undefined)
    const servo = createLookServo()
    const { render, setRenderTarget } = renderer
    const { cameraAutoUpdate } = renderer.xr as { cameraAutoUpdate?: boolean }
    const aspect = canvas.width / canvas.height

    let live = true, started = false, inFrame = false, busy = false
    let drawn = false, bypassed = false, layered = false, everBypassed = false, scaled = true, sinceView = 0, frames = 0
    let xrTarget: AnyTarget = null
    let calibrated = false, lastTime = 0, lastStatus = -Infinity, hinted = 0, resized = false
    let steer: 'mouse' | 'camera' = 'mouse', misses = 0, pendingJump = 0, wrote: Heading | undefined
    let handled = false, waitForRelease = false
    let yawOffset = 0, snapReady = true, flickReady = true, menuButton = false, stickButton = false
    let orbit: { yaw: number, time: number } | undefined, orbitDead = false
    const held = new Set<AdapterAction>(), claimed = new Set<AdapterAction>()
    const { Vector, Quat } = rig
    const origin = new Vector(), direction = new Vector(), q = new Quat()

    // ---- Rendering -------------------------------------------------------

    /** Draw one of the game's scenes into the headset, once per eye, through the tracked rig. */
    function draw(scene: Scene, camera: PerspectiveCamera, primary: boolean) {
      if (!rig.head.tracked) return
      if (primary) {
        rig.readCamera(camera)
        if (!firstPerson) rig.yaw = wrap(rig.camera.heading.yaw + yawOffset)
        else observe()
        rig.place()
      }
      const eye = primary ? rig.prepareEye(camera) : rig.prepareOverlay(camera)
      // Scale tracked positions instead of the rig. A scaled view matrix would also
      // rescale fog and light falloff, which Three.js evaluates in view space.
      if (!scaled && unitsPerMeter !== 1) {
        const xr = renderer.xr.getCamera()
        for (const { matrix: { elements: e } } of [xr, ...xr.cameras]) {
          e[12] *= unitsPerMeter
          e[13] *= unitsPerMeter
          e[14] *= unitsPerMeter
        }
      }
      scaled = true
      const target = renderer.getRenderTarget()
      const { autoClear, autoClearColor, autoClearDepth } = renderer
      if (primary) hud.build(scene, xrTarget)
      const detach = primary ? hud.attach(scene) : () => {}
      const gl = renderer.getContext() as WebGL2RenderingContext
      if (!primary) layered = true
      busy = true
      try {
        // On Quest, Three.js discards multisampled colour after each render. A weapon
        // scene drawn next would erase the world, so keep it for games that layer scenes.
        if (layered) gl.invalidateFramebuffer = () => {}
        // Also resets a scissor that a split-screen or minimap pass left behind.
        if (xrTarget && (!drawn || target !== xrTarget)) setRenderTarget.call(renderer, xrTarget)
        // The game may have cleared its own canvas instead of the headset's buffer.
        if (!drawn || bypassed) renderer.autoClear = renderer.autoClearColor = renderer.autoClearDepth = true
        render.call(renderer, scene, eye)
        drawn = true
      } finally {
        busy = false
        detach()
        if (layered) delete (gl as Partial<WebGL2RenderingContext>).invalidateFramebuffer
        Object.assign(renderer, { autoClear, autoClearColor, autoClearDepth })
        if (target !== xrTarget) setRenderTarget.call(renderer, target)
      }
    }

    /** Reflections, minimaps and shadow helpers keep their own camera and target. */
    function drawFlat(args: Parameters<typeof render>) {
      const { enabled } = renderer.xr
      renderer.xr.enabled = false
      busy = true
      try { render.apply(renderer, args) }
      finally {
        busy = false
        renderer.xr.enabled = enabled
      }
    }

    function likelyPostprocessing(scene: Scene, target: WebGLRenderTarget) {
      if (scene.overrideMaterial || (target as { isWebGLCubeRenderTarget?: boolean }).isWebGLCubeRenderTarget) return false
      const { width, height } = target
      return width >= 256 && [aspect, canvas.width / canvas.height].some(a => Math.abs(width / height / a - 1) < 0.1)
    }

    const hookedRender = function (this: unknown, ...args: Parameters<typeof render>) {
      if (!live || busy) return render.apply(renderer, args)
      const [scene, camera] = args as unknown as [Scene, PerspectiveCamera]
      const target = renderer.getRenderTarget() as AnyTarget
      const onscreen = !target || !!target.isXRRenderTarget
      if (!onscreen) {
        // A composer renders the world to a texture and then draws a flat image. Send
        // the world straight to the headset. The last pass of a frame wins.
        if (inFrame && scene === view.scene && camera === view.camera && likelyPostprocessing(scene, target)) {
          sinceView = 0
          if (!drawn || bypassed) {
            bypassed = everBypassed = true
            return draw(scene, camera, true)
          }
        }
        // The rest of that chain has nothing to work on.
        if (bypassed && !scene.isScene) return
        return drawFlat(args)
      }
      // Only an XR frame has a valid headset framebuffer.
      if (!inFrame || !scene.isScene || !camera.isPerspectiveCamera) return
      const primary = scene === view.scene && camera === view.camera
      if (primary) {
        sinceView = 0
        return draw(scene, camera, true)
      }
      if (sinceView > 5) {
        // The game moved to another level or camera.
        const moved = camera !== view.camera
        view = { scene, camera }
        sinceView = 0
        if (moved) calibrated = false
        rig.readCamera(camera)
        settle()
        return draw(scene, camera, true)
      }
      if (scene === view.scene || renderer.getScissorTest()) return
      draw(scene, camera, false)
    } as typeof render

    const hookedTarget = function (this: unknown, target: AnyTarget, ...rest: number[]) {
      if (live && target?.isXRRenderTarget) xrTarget = target
      // "The screen" is the headset during a frame, except for flat postprocessing output.
      if (live && inFrame && !busy && !target && !bypassed && xrTarget) target = xrTarget
      return (setRenderTarget as Function).call(renderer, target, ...rest)
    } as typeof setRenderTarget

    // ---- Aim -------------------------------------------------------------

    function settle() {
      if (calibrated || !rig.head.tracked) return
      calibrated = true
      rig.recenter()
      yawOffset = -rig.headYaw()
      rig.yaw = wrap(rig.camera.heading.yaw + yawOffset)
      servo.reset()
      steer = 'mouse'
      misses = pendingJump = 0
      wrote = undefined
    }

    /** After the game's update: did the camera keep the heading written before it? */
    function observe() {
      if (steer !== 'camera' || !wrote) return
      const now = rig.camera.heading
      const jump = wrap(now.yaw - wrote.yaw)
      if (Math.abs(jump) < 0.01 && Math.abs(now.pitch - wrote.pitch) < 0.01) {
        misses = 0
        if (pendingJump) {
          rig.turn(pendingJump)
          pendingJump = 0
        }
      } else {
        // One large change is a respawn or cutscene. Steady disagreement means the
        // game owns its angles, and only its own mouse handler can turn it.
        if (Math.abs(jump) > 0.9 && !misses) pendingJump = jump
        if (++misses >= 3) {
          steer = 'mouse'
          misses = pendingJump = 0
          servo.reset()
        }
      }
      wrote = undefined
    }

    function pose(frame: XRFrame, source?: XRInputSource) {
      const space = renderer.xr.getReferenceSpace()
      return source && space ? frame.getPose(source.targetRaySpace, space)?.transform : undefined
    }

    function steerAim(ray: XRRigidTransform | undefined) {
      if (ray) {
        rig.toWorld(origin.copy(ray.position as DOMPointReadOnly), origin)
        q.copy(ray.orientation as unknown as InstanceType<typeof Quat>)
      } else {
        rig.toWorld(rig.head.position, origin)
        q.copy(rig.head.quaternion)
      }
      direction.set(0, 0, -1).applyQuaternion(q.premultiply(rig.quaternion))
      if (onInput?.({ type: 'aim', origin: origin.toArray(), direction: direction.toArray() }) === true) {
        hud.showAim(false)
        return
      }
      hud.showAim(true)
      // The game fires from its camera, the player points from a hand. Meet at 10 m.
      origin.addScaledVector(direction, 10 * unitsPerMeter).sub(rig.camera.position).normalize()
      q.setFromUnitVectors(direction.set(0, 0, -1), origin)
      const goal = rig.heading(q)
      goal.pitch = Math.max(-1.48, Math.min(1.48, goal.pitch))
      if (steer === 'camera') {
        writeHeading(rig, view.camera, goal)
        wrote = goal
        return
      }
      const { dx, dy, jump } = servo.step(rig.camera.heading, goal)
      if (jump) rig.turn(jump)
      sender.look(dx, dy)
      if (servo.silent >= 2 && isFree(view.camera)) steer = 'camera'
    }

    // ---- Input -----------------------------------------------------------

    function setAction(action: AdapterAction, pressed: boolean) {
      if (pressed === held.has(action)) return
      if (pressed) held.add(action)
      else held.delete(action)
      const taken = onInput?.({ type: 'action', action, pressed }) === true
      if (pressed) {
        if (taken) claimed.add(action)
        else sender.set(keys[action], true)
      } else if (!claimed.delete(action)) sender.set(keys[action], false)
    }
    function releaseAll() {
      for (const action of [...held]) setAction(action, false)
      if (handled) onInput?.({ type: 'move', x: 0, y: 0 })
      handled = false
      sender.releaseAll()
      orbit = undefined
    }
    function flick(action: AdapterAction) {
      if (onInput?.({ type: 'action', action, pressed: true }) === true) onInput({ type: 'action', action, pressed: false })
      else sender.tap(keys[action])
    }

    function snap(sign: number) {
      const angle = -sign * snapTurnDegrees * Math.PI / 180
      rig.turn(angle)
      yawOffset += angle
    }

    function play(frame: XRFrame, time: number, dt: number) {
      const { left, right } = readControllers(active.inputSources)
      const next = new Set<AdapterAction>()

      // Walk where the player looks, although the game walks where it aims.
      let forward = -left.y, sideways = -left.x
      if (forward || sideways || handled) {
        handled = onInput?.({ type: 'move', x: left.x, y: left.y }) === true && !!(forward || sideways)
      }
      if (!handled) {
        if (firstPerson) {
          const angle = rig.yaw + rig.headYaw() - rig.camera.heading.yaw
          ;[forward, sideways] = [forward * Math.cos(angle) - sideways * Math.sin(angle),
            forward * Math.sin(angle) + sideways * Math.cos(angle)]
        }
        for (const action of moveActions(forward, sideways, held)) next.add(action)
      }
      if (right.trigger) next.add('fire')
      if (left.trigger) next.add('aim')
      if (right.squeeze) next.add('interact')
      if (left.squeeze) next.add('sprint')
      if (right.lower) next.add('jump')
      if (right.upper) next.add('crouch')
      if (left.lower) next.add('reload')
      for (const action of [...held]) if (!next.has(action)) setAction(action, false)
      for (const action of next) setAction(action, true)

      if (right.stick && !stickButton) recenter()
      stickButton = right.stick

      const { x, y } = right
      if (firstPerson) {
        if (Math.abs(x) < 0.35) snapReady = true
        else if (snapReady && Math.abs(x) > 0.65) {
          snapReady = false
          snap(Math.sign(x))
        }
        if (Math.abs(y) < 0.35) flickReady = true
        else if (flickReady && Math.abs(y) > 0.75 && Math.abs(y) > Math.abs(x)) {
          flickReady = false
          flick(y > 0 ? 'nextItem' : 'previousItem')
        }
        steerAim(aim === 'controller' ? pose(frame, right.source) : undefined)
        return
      }

      // Third person: the stick drives the game's own orbit. Without one, turn the player.
      const radius = Math.min(1, Math.hypot(x, y))
      if (radius < 0.18) {
        orbit = undefined
        snapReady = true
        return
      }
      if (onInput?.({ type: 'look', x, y, dt }) === true) return
      if (orbitDead) {
        if (snapReady && Math.abs(x) > 0.65) {
          snapReady = false
          snap(Math.sign(x))
        }
        return
      }
      const speed = 900 * ((radius - 0.18) / 0.82) ** 2 * dt / radius
      sender.look(Math.round(x * speed), Math.round(y * speed))
      if (Math.abs(x) > 0.65) {
        orbit ??= { yaw: rig.camera.heading.yaw, time }
        if (Math.abs(wrap(rig.camera.heading.yaw - orbit.yaw)) > 0.01) orbit = { yaw: rig.camera.heading.yaw, time }
        else if (time - orbit.time > 300) orbitDead = true
      }
    }

    // ---- Menu ------------------------------------------------------------

    function pageButtons(): HudItem[] {
      const found: HudItem[] = []
      for (const node of document.querySelectorAll<HTMLElement>('button, [role="button"], input[type="button"], input[type="submit"]')) {
        if (found.length >= 4) break
        const label = (node.innerText || (node as HTMLInputElement).value || node.ariaLabel || '').trim().replace(/\s+/g, ' ')
        const { width, height } = node.getBoundingClientRect()
        const style = getComputedStyle(node)
        if (!label || label.length > 32 || !width || !height || style.visibility !== 'visible' ||
            node.closest('[data-openvr-ui], :disabled, [aria-disabled="true"], [inert]')) continue
        found.push({ label, detail: 'On the page', run: () => {
          pausedByKey = false
          node.click()
          setTimeout(() => { if (live && hud.open) openMenu() }, 150)
        } })
      }
      return found
    }

    let pausedByKey = false
    function pauseGame() {
      // On a desktop, Escape only releases a locked pointer, and the game pauses on that.
      if (sender.usesLock) {
        if (sender.locked) sender.unlock()
        else sender.lock()
      } else {
        pausedByKey = !pausedByKey
        flick('pause')
      }
    }

    const names: [AdapterAction, string][] = [
      ['fire', 'Right trigger'], ['aim', 'Left trigger'], ['jump', 'A'], ['crouch', 'B'],
      ['reload', 'X'], ['interact', 'Right grip'], ['sprint', 'Left grip'],
    ]
    function openMenu() {
      releaseAll()
      const press = (label: string, key: Binding, detail?: string): HudItem => ({ label, detail, run: () => sender.tap(key) })
      const items: HudItem[] = [
        { label: 'Resume', accent: true, run: closeMenu },
        { label: 'Pause game', run: () => {
          pauseGame()
          setTimeout(() => { if (live && hud.open) openMenu() }, 150)
        } },
        { label: 'Recenter', run: () => { recenter(); closeMenu() } },
        { label: 'Exit VR', run: () => void exit() },
        ...(options.menu ?? []).map((item): HudItem => 'key' in item ? press(item.label, item.key) : {
          label: item.label, run: () => {
            const node = document.querySelector<HTMLElement>(item.click)
            node?.click()
          },
        }),
        ...pageButtons(),
        press('Confirm', 'Enter', 'Enter'), press('Inventory', 'Tab', 'Tab'),
        ...[1, 2, 3, 4].map(n => press(String(n), 'Digit' + n, 'Slot ' + n)),
      ]
      const spoken = (action: string) => action.replace(/[A-Z]/g, c => ' ' + c.toLowerCase())
      hud.show('OpenVR', items, [
        ...names.filter(([action]) => keys[action] !== null).map(([action, control]) => `${control}: ${spoken(action)}`),
        'Left stick: move', firstPerson ? 'Right stick: turn, change item' : 'Right stick: camera', 'Right stick press: recenter',
      ])
      hud.setStatus('')
    }
    function closeMenu() {
      hud.hide()
      if (pausedByKey) pauseGame()
      sender.lock()
      orbitDead = false
      lastStatus = -Infinity
    }

    function recenter() {
      if (!rig.head.tracked) return
      rig.recenter()
      if (!firstPerson) yawOffset = -rig.headYaw()
    }

    function updateStatus(time: number) {
      if (hud.open || time - lastStatus < 250) return
      lastStatus = time
      if (!hinted) hinted = time
      const { hud: source } = options
      const nodes = typeof source === 'string' ? [...document.querySelectorAll<HTMLElement>(source)] : source ? [source] : []
      const lines = nodes.map(node => node.innerText.trim().replace(/\s*\n\s*/g, '   ').replace(/[^\S\n]+/g, ' ')).filter(Boolean)
      // Say how to reach the menu before anything else, then get out of the way.
      hud.setStatus((time - hinted < 7000 ? ['Press Y for the menu', ...lines] : lines).join('\n'))
    }

    // ---- Frames ----------------------------------------------------------

    /** Registered before Three.js starts, so it always runs ahead of the game's own loop. */
    function before(time: number, frame: XRFrame) {
      if (!live) return
      active.requestAnimationFrame(before)
      if (!started) return
      inFrame = true
      drawn = bypassed = false
      frames++
      sinceView++
      const dt = Math.min(0.05, Math.max(0, (time - lastTime) / 1000))
      lastTime = time
      const space = renderer.xr.getReferenceSpace()
      const viewer = space && frame.getViewerPose(space)
      // Without a pose Three.js keeps last frame's matrices, which are already scaled.
      scaled = !viewer
      if (viewer) {
        rig.head.position.copy(viewer.transform.position as DOMPointReadOnly)
        rig.head.quaternion.copy(viewer.transform.orientation as unknown as InstanceType<typeof Quat>)
        rig.head.tracked = true
      }
      if (!rig.head.tracked) return
      rig.readCamera(view.camera)
      settle()
      if (!firstPerson) rig.yaw = wrap(rig.camera.heading.yaw + yawOffset)
      rig.place()
      if (active.visibilityState !== 'visible' || !viewer) return releaseAll()

      pump.asGame(() => {
        sender.tick()
        const controllers = readControllers(active.inputSources)
        if (controllers.left.upper && !menuButton) {
          // Without a Mesh class to draw a menu, the button still pauses the game.
          if (!hud.ready) pauseGame()
          else if (hud.open) closeMenu()
          else openMenu()
        }
        menuButton = controllers.left.upper
        if (hud.open) {
          hud.point([controllers.right, controllers.left].flatMap(({ source, trigger }) => {
            const ray = pose(frame, source)
            return ray ? [{ origin: new Vector().copy(ray.position as DOMPointReadOnly),
              quaternion: new Quat().copy(ray.orientation as unknown as InstanceType<typeof Quat>), pressed: trigger }] : []
          }))
          // The trigger that chose Resume must not also fire.
          if (!hud.open) waitForRelease = true
        } else if (waitForRelease) {
          waitForRelease = controllers.right.trigger || controllers.left.trigger
        } else play(frame, time, dt)
        updateStatus(time)
      })
    }
    /** Registered after Three.js starts, so the headset framebuffer is bound and the game has run. */
    function after(time: number) {
      if (!live) return
      active.requestAnimationFrame(after)
      pump.flush(time)
      // Paused and render-on-demand games stop drawing. The player's head does not stop moving.
      if (!drawn) draw(view.scene, view.camera, true)
      inFrame = false
    }

    const recalibrate = () => { calibrated = false }
    const onVisibility = () => { if (active.visibilityState !== 'visible') releaseAll() }
    const onResize = () => { resized = true }
    let space: XRReferenceSpace | null = null

    active.requestAnimationFrame(before)
    active.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('resize', onResize)

    return {
      start() {
        renderer.render = hookedRender
        renderer.setRenderTarget = hookedTarget
        if (cameraAutoUpdate !== undefined) (renderer.xr as { cameraAutoUpdate?: boolean }).cameraAutoUpdate = true
        space = renderer.xr.getReferenceSpace()
        space?.addEventListener('reset', recalibrate)
        started = true
        active.requestAnimationFrame(after)
        pump.present()
        pump.asGame(() => sender.start())
      },
      stop() {
        live = inFrame = false
        if (started) releaseAll()
        active.removeEventListener('visibilitychange', onVisibility)
        window.removeEventListener('resize', onResize)
        space?.removeEventListener('reset', recalibrate)
        // Leave a later wrapper in place. The hooks only pass calls through now.
        if (renderer.render === hookedRender) renderer.render = render
        if (renderer.setRenderTarget === hookedTarget) renderer.setRenderTarget = setRenderTarget
        if (cameraAutoUpdate !== undefined) (renderer.xr as { cameraAutoUpdate?: boolean }).cameraAutoUpdate = cameraAutoUpdate
        hud.dispose()
        pump.release()
        sender.stop()
        // Three.js ignores size changes while presenting. Let the game catch up afterwards.
        if (resized) setTimeout(() => window.dispatchEvent(new Event('resize')))
      },
      recenter,
      status: () => ({
        frames, menuOpen: hud.open, spatialMenu: hud.ready, bypassedPostprocessing: everBypassed, menuItems: hud.describe(),
        aim: !firstPerson ? 'off' as const : steer === 'camera' ? 'camera' as const : servo.ready ? 'mouse' as const : 'searching' as const,
      }),
    }
  }

  // ---- Session -----------------------------------------------------------

  async function open() {
    if (disposed) throw Error('This OpenVR adapter was disposed.')
    if (foreign()) throw Error(nativeXR)
    if (!navigator.xr) throw Error(await availability())
    const { enabled } = renderer.xr
    const size = { x: 0, y: 0, set(x: number, y: number) { this.x = x; this.y = y; return this } }
    renderer.getSize(size as never)
    const ratio = renderer.getPixelRatio()
    pump.prepare()
    let next: XRSession
    // Request first, with nothing awaited before it, or the browser rejects the click.
    try { next = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor'] }) }
    catch (error) {
      pump.release()
      if ((error as Error).name === 'NotSupportedError') throw Error(await availability() || (error as Error).message, { cause: error })
      throw error
    }
    session = next
    const current = run = present(next)
    teardown = () => {
      teardown = undefined
      session = null
      run = undefined
      current.stop()
      renderer.xr.enabled = enabled
      refresh()
    }
    // Before Three.js adds its own listener, so its renderer state is restored through original methods.
    next.addEventListener('end', () => teardown?.(), { once: true })
    try {
      renderer.xr.enabled = true
      await renderer.xr.setSession(next)
      if (session !== next) throw Error('The VR session ended before it started.')
      current.start()
      if (disposed) await next.end()
    } catch (error) {
      await next.end().catch(() => {})
      teardown?.()
      // Three.js restores a size it may not have recorded yet.
      renderer.setPixelRatio(ratio)
      renderer.setSize(size.x, size.y, false)
      throw error
    }
    refresh()
    return next
  }

  function enter() {
    if (session && !entering) return Promise.resolve(session)
    return entering ??= open().finally(() => { entering = undefined; refresh() })
  }
  async function exit() {
    await entering?.catch(() => {})
    await session?.end()
  }

  // ---- Page button -------------------------------------------------------

  const host = document.createElement('div')
  host.dataset.openvrUi = ''
  const ui = host.attachShadow({ mode: 'open' })
  ui.innerHTML = `<style>
    :host{all:initial;font:14px/1.4 system-ui,sans-serif;color:#fff}
    :host(.float){position:fixed;right:18px;bottom:18px;z-index:2147483647}
    .wrap{display:flex;flex-direction:column;align-items:flex-end;gap:10px}
    button{appearance:none;cursor:pointer;border:1px solid transparent;padding:11px 17px;border-radius:9px;
      background:#295de3;color:#fff;font:600 14px/1.25 system-ui,sans-serif}
    button:hover{background:#1648c8}
    button[data-unavailable]{background:#162334;border-color:#ffffff35}
    button[data-unavailable]:hover{background:#30445e}
    button:focus-visible{outline:3px solid #5199ff;outline-offset:2px}
    button:disabled{opacity:.6;cursor:progress}
    p{margin:0;max-width:min(320px,80vw);padding:14px 16px;border-radius:12px;background:#162334;box-shadow:0 6px 24px #0006}
    [hidden]{display:none}
  </style><div class="wrap"><p role="status" hidden></p><button type="button">Enter VR</button></div>`
  const button = ui.querySelector('button')!, note = ui.querySelector('p')!

  function refresh() {
    host.hidden = foreign()
    host.style.display = host.hidden ? 'none' : ''
    button.disabled = !!entering && !session
    button.textContent = session ? 'Exit VR' : 'Enter VR'
    button.toggleAttribute('data-unavailable', !available)
    button.title = message
    if (session || available) note.hidden = true
  }
  async function detect() {
    message = await availability()
    available = !message
    if (!disposed) refresh()
  }
  function tell(text: string) {
    note.textContent = text
    note.hidden = false
  }
  button.onclick = () => {
    if (session) return void exit()
    if (!available) {
      if (!note.hidden) note.hidden = true
      else tell(message || 'Checking for a headset. Try again in a moment.')
      void detect()
      return
    }
    enter().catch((error: Error) => {
      tell(error.name === 'NotAllowedError' ? 'VR access was declined. Choose Enter VR to try again.' : error.message)
      options.onError?.(error)
    })
  }
  // Clicks here are not game input.
  for (const type of ['click', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'keydown', 'keyup']) {
    host.addEventListener(type, event => event.stopPropagation())
  }
  if (options.button !== false) {
    if (!options.button) host.classList.add('float')
    const parent = options.button || document.body || document.documentElement
    parent.append(host)
  }

  // The game may switch on its own VR support after this call. Step aside when it does.
  const recheck = () => refresh()
  const timers = [0, 500, 3000].map(delay => setTimeout(recheck, delay))
  const xrEvents = renderer.xr as unknown as { addEventListener?: Function, removeEventListener?: Function }
  xrEvents.addEventListener?.('sessionstart', recheck)
  xrEvents.addEventListener?.('sessionend', recheck)
  navigator.xr?.addEventListener('devicechange', detect)
  void detect()

  const handle: AdapterHandle = {
    enter, exit,
    recenter: () => run?.recenter(),
    get session() { return session },
    status: () => ({
      available: available && !foreign(), presenting: !!session, message: foreign() ? nativeXR : message,
      ...(run?.status() ?? { frames: 0, menuOpen: false, spatialMenu: false, aim: 'off', bypassedPostprocessing: false, menuItems: [] }),
    }),
    async dispose() {
      if (disposed) return
      disposed = true
      timers.forEach(clearTimeout)
      navigator.xr?.removeEventListener('devicechange', detect)
      xrEvents.removeEventListener?.('sessionstart', recheck)
      xrEvents.removeEventListener?.('sessionend', recheck)
      host.remove()
      delete renderer[registry]
      try { await exit() }
      finally {
        sender.dispose()
        pump.dispose()
      }
    },
  }
  Object.defineProperty(renderer, registry, { value: handle, configurable: true })
  return handle
}
