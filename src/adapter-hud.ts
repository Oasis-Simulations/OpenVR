import type { BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial, Quaternion, Scene, Texture, Vector3, WebGLRenderer } from 'three'
import { classWith, type Rig } from './adapter-rig.js'

export type HudItem = { label: string, detail?: string, accent?: boolean, run: () => void }
type Ray = { origin: Vector3, quaternion: Quaternion, pressed: boolean }
type Layer = { mesh: Mesh, position: Vector3, quaternion: Quaternion, scale: [number, number, number], world?: boolean }
type Classes = { Mesh: new () => Mesh, Texture: new (image: unknown) => Texture }

/**
 * Mesh and Texture come from the game's own Three.js, so materials always match its
 * renderer. Pass the namespace when it is available. Otherwise take them from the scene.
 */
function findClasses(scene: Scene, target: { texture?: Texture } | null, three?: Partial<Classes>): Classes | undefined {
  const library = three ?? (window as { THREE?: Partial<Classes> }).THREE
  if (library?.Mesh && library.Texture) return library as Classes
  let sample: Mesh | undefined
  scene.traverse(object => { if (!sample && (object as Mesh).isMesh) sample = object as Mesh })
  const Texture = target?.texture && classWith<Texture>(target.texture, 'transformUv')
  if (!sample || !Texture) return
  // The last class before Object3D. Skinned, instanced and game-specific meshes extend it.
  let found: Function | undefined
  for (let proto = Object.getPrototypeOf(sample); proto && !Object.hasOwn(proto, 'traverse'); proto = Object.getPrototypeOf(proto)) {
    found = proto.constructor
  }
  return found && { Mesh: found as Classes['Mesh'], Texture }
}

const WIDTH = 1024, HEIGHT = 720, COLUMNS = 4
const panelSize = [1.28, 0.9] as const // metres
const distance = 1.35
const font = (size: number, weight = 600) => `${weight} ${size}px system-ui, sans-serif`

function surface(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return { canvas, ctx: canvas.getContext('2d')! }
}

/** Shorten to one line. Page text can be any length. */
function fit(ctx: CanvasRenderingContext2D, text: string, width: number) {
  if (ctx.measureText(text).width <= width) return text
  while (text && ctx.measureText(text + '…').width > width) text = text.slice(0, -1)
  return text + '…'
}

/** Menu, reticle and status text, drawn as part of the game's own stereo render. */
export function createHud(rig: Rig, renderer: WebGLRenderer, unitsPerMeter: number, three?: Partial<Classes>) {
  const { Vector, Quat, Matrix } = rig
  const menu = surface(WIDTH, HEIGHT), strip = surface(1024, 160)
  let parts: { panel: Layer, strip: Layer, reticle: Layer, cursor: Layer, laser: Layer } | undefined
  let textures: Texture[] = []
  let items: HudItem[] = [], legend: string[] = [], title = ''
  let open = false, hover = -1, pressedBefore = true, status = '', aiming = false
  const at = new Vector(), size = new Vector(), hit = new Vector(), direction = new Vector()
  const q = new Quat(), matrix = new Matrix()
  let ray: Ray | undefined, reach = 1, attempts = 0

  function build(scene: Scene, target: { texture?: Texture } | null) {
    if (parts) return true
    // A level can still be loading. Look again now and then rather than every frame.
    if (attempts++ % 45) return false
    const classes = findClasses(scene, target, three)
    if (!classes) return false
    function layer(points: [number, number, number][], index: number[], image?: HTMLCanvasElement, color?: number): Layer {
      const mesh = new classes!.Mesh()
      const geometry = mesh.geometry as BufferGeometry
      const material = mesh.material as MeshBasicMaterial
      geometry.setFromPoints(points.map(p => new Vector(...p)))
      geometry.setIndex(index)
      if (image) {
        const Attribute = geometry.attributes.position.constructor as new (data: number[] | Float32Array, size: number) => BufferAttribute
        geometry.setAttribute('uv', new Attribute(new Float32Array(points.flatMap(([x, y]) => [x + 0.5, y + 0.5])), 2))
        const map = new classes!.Texture(image)
        // Decode the canvas only when the renderer encodes its output again.
        // colorSpace replaced encoding in r152.
        if ('colorSpace' in map) map.colorSpace = renderer.outputColorSpace
        else (map as { encoding?: number }).encoding = (renderer as { outputEncoding?: number }).outputEncoding
        map.generateMipmaps = false
        map.minFilter = map.magFilter
        map.needsUpdate = true
        textures.push(map)
        material.map = map
      }
      if (color !== undefined) material.color.set(color)
      Object.assign(material, { transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false, side: 2 })
      mesh.frustumCulled = false
      mesh.matrixAutoUpdate = false
      mesh.renderOrder = 1e6
      mesh.layers.enableAll()
      // Never a hit for the game's own raycasts.
      mesh.raycast = () => {}
      return { mesh, position: new Vector(), quaternion: new Quat(), scale: [1, 1, 1] }
    }
    const quad: [number, number, number][] = [[-0.5, -0.5, 0], [0.5, -0.5, 0], [-0.5, 0.5, 0], [0.5, 0.5, 0]]
    const quadIndex = [0, 1, 2, 2, 1, 3]
    const ring: [number, number, number][] = [], ringIndex: number[] = []
    const n = 28
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2
      ring.push([Math.cos(a), Math.sin(a), 0], [Math.cos(a) * 0.66, Math.sin(a) * 0.66, 0])
      const j = (i + 1) % n
      ringIndex.push(i * 2, j * 2, i * 2 + 1, i * 2 + 1, j * 2, j * 2 + 1)
    }
    // Two crossed ribbons read as a thin beam from any side.
    const beam: [number, number, number][] = [[-1, 0, 0], [1, 0, 0], [-1, 0, -1], [1, 0, -1], [0, -1, 0], [0, 1, 0], [0, -1, -1], [0, 1, -1]]
    parts = {
      panel: layer(quad, quadIndex, menu.canvas),
      strip: layer(quad, quadIndex, strip.canvas),
      reticle: layer(ring, ringIndex, undefined, 0x9fffe6),
      laser: layer(beam, [0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7], undefined, 0x7da5ff),
      cursor: layer(ring, ringIndex, undefined, 0xffffff),
    }
    parts.panel.scale = [...panelSize, 1]
    parts.strip.scale = [0.9, 0.9 * 160 / 1024, 1]
    parts.cursor.scale = [0.012, 0.012, 1]
    Object.values(parts).forEach((part, i) => { part.mesh.renderOrder += i })
    paintMenu()
    paintStrip()
    return true
  }

  const cell = (i: number) => {
    const w = (WIDTH - 96 - (COLUMNS - 1) * 16) / COLUMNS
    return { x: 48 + (i % COLUMNS) * (w + 16), y: 118 + Math.floor(i / COLUMNS) * 92, w, h: 76 }
  }
  function paintMenu() {
    const { ctx } = menu
    ctx.clearRect(0, 0, WIDTH, HEIGHT)
    ctx.fillStyle = '#101a27f5'
    ctx.beginPath()
    ctx.roundRect(0, 0, WIDTH, HEIGHT, 32)
    ctx.fill()
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'
    ctx.fillStyle = 'white'
    ctx.font = font(34)
    ctx.fillText(fit(ctx, title, WIDTH - 96), 48, 66)
    items.forEach((item, i) => {
      const { x, y, w, h } = cell(i)
      ctx.fillStyle = i === hover ? '#4a7bf0' : item.accent ? '#295de3' : '#22344b'
      ctx.beginPath()
      ctx.roundRect(x, y, w, h, 14)
      ctx.fill()
      ctx.fillStyle = 'white'
      ctx.textAlign = 'center'
      ctx.font = font(24)
      ctx.fillText(fit(ctx, item.label, w - 20), x + w / 2, y + (item.detail ? h * 0.36 : h / 2))
      if (item.detail) {
        ctx.fillStyle = '#c2d0e2'
        ctx.font = font(18, 400)
        ctx.fillText(fit(ctx, item.detail, w - 20), x + w / 2, y + h * 0.74)
      }
    })
    ctx.textAlign = 'left'
    ctx.fillStyle = '#c2d0e2'
    ctx.font = font(20, 400)
    const top = cell(items.length + COLUMNS - 1).y + 26
    legend.forEach((line, i) => {
      const rows = Math.ceil(legend.length / 2)
      const y = top + (i % rows) * 30
      if (y < HEIGHT - 20) ctx.fillText(fit(ctx, line, WIDTH / 2 - 64), i < rows ? 48 : WIDTH / 2 + 16, y)
    })
    if (textures[0]) textures[0].needsUpdate = true
  }
  function paintStrip() {
    const { ctx, canvas } = strip
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    const lines = status.split('\n').slice(0, 3)
    ctx.font = font(34)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    lines.forEach((line, i) => {
      const text = fit(ctx, line, canvas.width - 80)
      const y = canvas.height / 2 + (i - (lines.length - 1) / 2) * 46
      const w = ctx.measureText(text).width + 40
      ctx.fillStyle = '#101a27c8'
      ctx.beginPath()
      ctx.roundRect((canvas.width - w) / 2, y - 23, w, 46, 12)
      ctx.fill()
      ctx.fillStyle = 'white'
      ctx.fillText(text, canvas.width / 2, y)
    })
    if (textures[1]) textures[1].needsUpdate = true
  }

  /** Distance along a tracking-space ray to the menu, and the panel position it meets. */
  function intersect(from: Ray) {
    const panel = parts!.panel
    q.copy(panel.quaternion).invert()
    at.copy(from.origin).sub(panel.position).applyQuaternion(q)
    direction.set(0, 0, -1).applyQuaternion(from.quaternion).applyQuaternion(q)
    const t = -at.z / direction.z
    if (!(t > 0) || !Number.isFinite(t)) return
    const u = (at.x + direction.x * t) / panelSize[0] + 0.5, w = 0.5 - (at.y + direction.y * t) / panelSize[1]
    return u >= 0 && u <= 1 && w >= 0 && w <= 1 ? { t, x: u * WIDTH, y: w * HEIGHT } : undefined
  }

  return {
    build,
    get ready() { return !!parts },
    get open() { return open },
    get status() { return status },
    /** Labels and centres in tracking space, for tests and accessibility tooling. */
    describe() {
      if (!parts || !open) return []
      return items.map((item, i) => {
        const { x, y, w, h } = cell(i)
        const p = hit.set(((x + w / 2) / WIDTH - 0.5) * panelSize[0], (0.5 - (y + h / 2) / HEIGHT) * panelSize[1], 0)
          .applyQuaternion(parts!.panel.quaternion).add(parts!.panel.position)
        return { label: item.label, position: [p.x, p.y, p.z] }
      })
    },
    show(name: string, choices: HudItem[], help: string[]) {
      title = name
      items = choices.slice(0, COLUMNS * 5)
      legend = help
      hover = -1
      if (!open && parts) {
        // Upright and straight ahead of the player, fixed in their play space.
        const { panel } = parts
        panel.quaternion.setFromAxisAngle(new Vector(0, 1, 0), rig.headYaw())
        panel.position.set(0, -0.08, -distance).applyQuaternion(panel.quaternion).add(rig.head.position)
        pressedBefore = true
      }
      open = true
      paintMenu()
    },
    hide() { open = false; hover = -1 },
    setStatus(text: string) {
      if (text === status) return
      status = text
      paintStrip()
    },
    showAim(visible: boolean) { aiming = visible },
    /** Point and click with whichever controller hits the menu. */
    point(rays: Ray[]) {
      if (!open || !parts) return
      let found: ReturnType<typeof intersect>
      ray = undefined
      for (const candidate of rays) {
        const result = intersect(candidate)
        if (!result && ray) continue
        if (result && found && !candidate.pressed) continue
        ray = candidate
        found = result
      }
      reach = found?.t ?? 1.6
      const next = found ? items.findIndex((_, i) => {
        const { x, y, w, h } = cell(i)
        return found!.x >= x && found!.x <= x + w && found!.y >= y && found!.y <= y + h
      }) : -1
      if (next !== hover) {
        hover = next
        paintMenu()
      }
      const pressed = rays.some(r => r.pressed)
      const choice = pressed && !pressedBefore ? items[hover] : undefined
      pressedBefore = pressed
      choice?.run()
    },
    /** Add the visible layers for one render and return a function that removes them. */
    attach(scene: Scene) {
      if (!parts) return () => {}
      const visible: Layer[] = []
      const { panel, cursor, laser, reticle, strip: label } = parts
      if (open) {
        visible.push(panel)
        if (ray) {
          laser.position.copy(ray.origin)
          laser.quaternion.copy(ray.quaternion)
          laser.scale = [0.0016, 0.0016, reach]
          visible.push(laser)
          cursor.position.set(0, 0, -reach).applyQuaternion(ray.quaternion).add(ray.origin)
          cursor.quaternion.copy(panel.quaternion)
          if (reach !== 1.6) visible.push(cursor)
        }
      } else {
        if (aiming) {
          // Where the game really aims, not where the player hopes it does.
          const far = 10
          reticle.world = true
          reticle.quaternion.copy(rig.camera.quaternion)
          reticle.position.set(0, 0, -far * unitsPerMeter).applyQuaternion(rig.camera.quaternion).add(rig.camera.position)
          reticle.scale = [far * 0.008, far * 0.008, 1]
          visible.push(reticle)
        }
        if (status) {
          label.quaternion.copy(rig.head.quaternion)
          label.position.set(0, -0.42, -1.3).applyQuaternion(label.quaternion).add(rig.head.position)
          visible.push(label)
        }
      }
      for (const { mesh, position, quaternion, scale, world } of visible) {
        size.set(...scale).multiplyScalar(unitsPerMeter)
        if (world) mesh.matrix.compose(position, quaternion, size)
        else {
          matrix.compose(at.copy(position).multiplyScalar(unitsPerMeter), quaternion, size)
          mesh.matrix.multiplyMatrices(rig.node.matrixWorld, matrix)
        }
        mesh.matrixWorld.copy(mesh.matrix)
        scene.children.push(mesh)
      }
      return () => {
        for (const { mesh } of visible) {
          const i = scene.children.lastIndexOf(mesh)
          if (i >= 0) scene.children.splice(i, 1)
        }
      }
    },
    dispose() {
      for (const texture of textures) texture.dispose()
      for (const { mesh } of Object.values(parts ?? {})) {
        mesh.geometry.dispose()
        ;(mesh.material as MeshBasicMaterial).dispose()
      }
      parts = undefined
      textures = []
      open = false
    },
  }
}

export type Hud = ReturnType<typeof createHud>
