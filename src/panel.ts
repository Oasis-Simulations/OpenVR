import { CanvasTexture, LinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, VideoTexture } from 'three'
import { press, snapshot } from './dom.js'

export interface PanelOptions {
  /** Physical width in metres, before any parent transform. */
  width?: number
  /** Maximum automatic refresh rate for HTML or canvas. Presses bypass this throttle. */
  fps?: number
  /** HTML texture pixels per CSS pixel, capped at 2048 on the long side. */
  scale?: number
  /** Optional self-contained CSS for a fixed component. Skips resolved style copying. */
  css?: string
  onError?: (error: Error) => void
}

export function createPanel(source: HTMLElement, options: PanelOptions = {}) {
  const html = !(source instanceof HTMLVideoElement || source instanceof HTMLCanvasElement)
  const { width = 0.72, scale = 1.5, fps = html ? 8 : 30, css, onError = console.error } = options
  if (![width, scale, fps].every(n => Number.isFinite(n) && n > 0)) {
    throw RangeError('OpenVR width, scale and fps must be positive numbers.')
  }

  const canvas = html ? document.createElement('canvas') : null
  const texture = source instanceof HTMLVideoElement ? new VideoTexture(source)
    : new CanvasTexture(canvas ?? source as HTMLCanvasElement)
  texture.colorSpace = SRGBColorSpace
  if (!html) {
    texture.generateMipmaps = false
    texture.minFilter = LinearFilter
  }
  const mesh = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map: texture, toneMapped: false, fog: false }))
  mesh.name = 'OpenVR panel'
  mesh.visible = false
  let disposed = false, busy = false, dirty = true, next = 0, revision = 0, paints = 0

  let aspect = 0
  function size(w: number, h: number) {
    if (!w || !h || aspect === w / h) return
    aspect = w / h
    mesh.scale.set(width, width / aspect, 1)
    mesh.visible = true
  }
  function mark() { dirty = true }
  function refresh() {
    revision++
    next = 0
    mark()
  }

  const observer = new MutationObserver(mark)
  const resize = new ResizeObserver(mark)
  if (html) {
    observer.observe(source, { subtree: true, childList: true, characterData: true, attributes: true })
    resize.observe(source)
    for (const type of ['change', 'input', 'load']) source.addEventListener(type, mark, true)
    document.fonts?.addEventListener('loadingdone', mark)
  }

  async function paint(id: number) {
    busy = true
    dirty = false
    try {
      const image = await snapshot(source, css, scale)
      if (disposed || id !== revision) return
      const c = canvas!
      if (c.width !== image.width) c.width = image.width
      if (c.height !== image.height) c.height = image.height
      const ctx = c.getContext('2d')!
      ctx.clearRect(0, 0, c.width, c.height)
      ctx.drawImage(image, 0, 0)
      size(c.width, c.height)
      texture.needsUpdate = true
      paints++
    } catch (error) {
      if (!disposed && id === revision) onError(error as Error)
    } finally { busy = false }
  }

  function update(now = performance.now()) {
    if (disposed) return
    if (source instanceof HTMLVideoElement) {
      if (source.readyState >= source.HAVE_CURRENT_DATA) {
        if (!mesh.visible) texture.needsUpdate = true
        size(source.videoWidth, source.videoHeight)
      }
      return
    }
    if (busy || now < next) return
    if (source instanceof HTMLCanvasElement) {
      size(source.width, source.height)
      texture.needsUpdate = true
      paints++
    } else if (dirty) {
      void paint(revision)
    } else return
    next = now + 1000 / fps
  }

  return {
    mesh, update, refresh,
    get paints() { return paints },
    press(u: number, v: number) {
      if (disposed || !mesh.visible || !press(source, u, v)) return false
      refresh()
      return true
    },
    dispose() {
      if (disposed) return
      disposed = true
      observer.disconnect()
      resize.disconnect()
      for (const type of ['change', 'input', 'load']) source.removeEventListener(type, mark, true)
      document.fonts?.removeEventListener('loadingdone', mark)
      mesh.removeFromParent()
      mesh.geometry.dispose()
      mesh.material.dispose()
      texture.dispose()
    },
  }
}

export type Panel = ReturnType<typeof createPanel>
