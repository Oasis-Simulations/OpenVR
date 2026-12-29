import { createViewer, type ViewerOptions } from './viewer.js'
import { supports, type Mode } from './xr.js'
export { createPanel, type Panel, type PanelOptions } from './panel.js'
export { enterXR, supports, type Mode } from './xr.js'
export type { ViewerOptions } from './viewer.js'
export { attachOpenVR, type AdapterAction, type AdapterHandle, type AdapterInput, type AdapterOptions,
  type Binding, type MenuItem } from './adapter.js'

const styles = `
  :host{all:initial;display:block;font:14px/1.4 system-ui,sans-serif;color:#fff}
  .launch,.bar,.tools{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
  .float,.error,.stage{position:fixed;z-index:2147483647}
  .float{bottom:18px;right:18px;justify-content:end}
  .error{bottom:78px;right:18px;max-width:min(380px,80vw);padding:16px;border-radius:12px;background:#672b27}
  .stage{inset:0;background:#101a27;overscroll-behavior:contain}
  .stage canvas{width:100%;height:100%;display:block;touch-action:none;cursor:pointer}
  .bar,.tools{position:absolute;left:0;right:0;padding:14px 20px;pointer-events:none}
  .bar{top:0;justify-content:space-between}
  .tools{bottom:0;justify-content:center;font-size:13px}
  button{appearance:none;pointer-events:auto;cursor:pointer;border:1px solid #ffffff35;padding:11px 17px;
    background:#162334;color:white;font:600 14px/1.25 system-ui,sans-serif;border-radius:9px}
  button:hover{background:#30445e}
  button:focus-visible{outline:3px solid #5199ff;outline-offset:2px}
  button.primary{background:#295de3;color:#fff;border-color:transparent}
  button.primary:hover{background:#1648c8}
  button:disabled{opacity:.6;cursor:progress}
  [hidden]{display:none}
  @media(max-width:600px){.tools span{display:none}.bar,.tools{padding:10px}}
`

/** Install a launcher. No WebGL context or DOM capture until the user opens a view. */
export function mount(target: string | HTMLElement, options: ViewerOptions = {}) {
  const host = document.createElement('div')
  host.dataset.openvrUi = ''
  const ui = host.attachShadow({ mode: 'open' })
  ui.innerHTML = `<style>${styles}</style>
    <div class="launch">
      <button class="primary" hidden data-mode="immersive-vr">Enter VR</button>
      <button hidden data-mode="immersive-ar">In my room</button>
      <button class="primary" data-mode="preview">Preview in 3D</button>
    </div>
    <div class="stage" hidden role="dialog" aria-label="OpenVR desktop preview">
      <div class="bar"><strong>OpenVR &nbsp; / &nbsp; Preview</strong><button id="close">Close &nbsp; ×</button></div>
      <div class="tools"><span>Click to interact · Drag to rotate · Scroll to zoom</span><button id="reset">Reset view</button></div>
    </div>
    <div class="error" role="alert" hidden></div>`
  const launch = ui.querySelector<HTMLElement>('.launch')!
  if (!options.controls) launch.classList.add('float')
  const stage = ui.querySelector<HTMLElement>('.stage')!
  const error = ui.querySelector<HTMLElement>('.error')!
  const closeButton = ui.querySelector<HTMLButtonElement>('#close')!
  const buttons = launch.querySelectorAll('button')
  const preview = buttons[2]
  let viewer: ReturnType<typeof createViewer> | undefined
  let session: XRSession | undefined
  let disposed = false, pending = false, closing = false
  const check = async () => {
    const [vr, ar] = await Promise.all([supports('immersive-vr'), supports('immersive-ar')])
    buttons[0].hidden = !vr
    buttons[1].hidden = !ar
    preview.classList.toggle('primary', !vr)
  }
  void check()
  navigator.xr?.addEventListener('devicechange', check)
  // Page-level handlers should receive the activation on the source only.
  for (const event of ['click', 'pointerdown', 'pointerup', 'pointermove', 'mousedown', 'mouseup', 'touchstart', 'touchend']) {
    ui.addEventListener(event, e => e.stopPropagation())
  }
  const container = options.controls ?? document.body
  container.append(host)

  function key(event: KeyboardEvent) {
    if (event.key === 'Escape') void close()
  }
  function cleanup() {
    window.removeEventListener('keydown', key)
    session = undefined
    closing = false
    viewer?.dispose()
    viewer = undefined
    launch.hidden = false
    if (!stage.hidden) {
      stage.hidden = true
      preview.focus({ preventScroll: true })
    }
  }
  async function close() {
    if (pending) { closing = true; return }
    if (session) {
      if (closing) return
      closing = true
      try { await session.end() }
      catch (e) { closing = false; throw e }
    } else cleanup()
  }
  function report(reason: Error) {
    error.textContent = reason.message
    error.hidden = false
    void close().catch(console.error)
    options.onError?.(reason)
  }
  async function open(mode: Mode | 'preview') {
    if (disposed || viewer || pending) return
    error.hidden = true
    const source = typeof target === 'string' ? document.querySelector(target) : target
    if (!(source instanceof HTMLElement) || !source.isConnected) {
      throw Error('OpenVR could not find the target ' + target + '. Check the selector and try again.')
    }
    if (source instanceof HTMLIFrameElement) throw Error('Install OpenVR inside the frame on a page you control.')
    viewer = createViewer(source, { ...options, onError: report }, mode)
    if (mode === 'preview') {
      launch.hidden = true
      stage.hidden = false
      viewer.preview(stage)
      closeButton.focus({ preventScroll: true })
      window.addEventListener('keydown', key)
      return
    }
    pending = true
    buttons.forEach(b => { b.disabled = true })
    try {
      session = await viewer.enter()
      session.addEventListener('end', cleanup, { once: true })
      if (closing || disposed) await session.end()
    } catch (e) {
      cleanup()
      throw e
    } finally {
      pending = false
      buttons.forEach(b => { b.disabled = false })
    }
  }
  buttons.forEach(b => b.onclick = () => void open(b.dataset.mode as Mode | 'preview').catch(report))
  closeButton.onclick = () => void close()
  ui.querySelector<HTMLButtonElement>('#reset')!.onclick = () => viewer?.reset()
  return {
    get panel() { return viewer?.panel },
    get session() { return session },
    preview: () => open('preview'),
    enter: (mode: Mode = 'immersive-vr') => open(mode),
    close,
    dispose() {
      disposed = true
      navigator.xr?.removeEventListener('devicechange', check)
      host.remove()
      return close()
    },
  }
}
