import { WebGLRenderer } from 'three'
import { createGallery } from './gallery.js'

// Long enough to read one line before the headset shows the browser again.
const notice = 2600

export async function openPicker({ session, games, cover, selected, select }) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
  const events = new AbortController(), pressed = new Map()
  let closed = false, leaving = false, recenter = true, armed = true
  let gallery, destination
  const ended = new Promise(resolve => session.addEventListener('end', () => {
    closed = true
    resolve()
  }, { once: true }))
  const listen = (type, fn) => session.addEventListener(type, fn, { signal: events.signal })
  function choose(index, rotate = 0) {
    selected = (index + games.length) % games.length
    gallery.choose(selected, rotate)
    select(selected)
    pressed.clear()
  }
  async function act(action) {
    if (leaving || closed) return
    if (typeof action === 'number') return choose(action)
    if (action === 'next') return choose(selected + 1, 1)
    if (action === 'previous') return choose(selected - 1, -1)
    pressed.clear()
    if (action === 'exit' || action === 'play') {
      leaving = true
      destination = action
      if (action === 'play') {
        const { title, webxr } = games[selected]
        gallery.message(webxr === false ? 'Opening ' + title + ' in your browser.' : 'Opening ' + title + '. Choose Enter VR on its page to play.')
        await Promise.race([new Promise(done => setTimeout(done, notice)), ended])
        if (closed) return
      }
      try { await session.end() }
      catch {
        destination = null
        leaving = false
        if (!closed) gallery.message('Use the headset menu to leave VR.')
      }
    }
  }
  function target(event) {
    if (closed || leaving || recenter || session.visibilityState !== 'visible') return
    const pose = event.frame.getPose(event.inputSource.targetRaySpace, renderer.xr.getReferenceSpace())
    return pose && gallery.aim(pose)?.userData.action
  }
  function frame(time, frame) {
    if (closed || !frame) return
    const space = renderer.xr.getReferenceSpace()
    const viewer = frame.getViewerPose(space)
    if (!viewer) return
    if (recenter) { gallery.center(viewer); recenter = false }
    const poses = []
    let axis = 0
    for (const source of session.inputSources) {
      const pose = frame.getPose(source.targetRaySpace, space)
      if (pose) poses.push(pose)
      const stick = source.gamepad?.axes[2] ?? 0
      if (Math.abs(stick) > Math.abs(axis)) axis = stick
    }
    if (Math.abs(axis) < .3) armed = true
    if (games.length > 1 && armed && !leaving && Math.abs(axis) > .7 && session.visibilityState === 'visible') {
      armed = false
      void act(axis > 0 ? 'next' : 'previous')
    }
    gallery.update(poses, viewer)
    renderer.render(gallery.scene, gallery.camera)
  }
  try {
    renderer.xr.enabled = true
    renderer.xr.setReferenceSpaceType('local-floor')
    await renderer.xr.setSession(session)
    if (closed) return
    gallery = createGallery(games, cover, selected)
    listen('selectstart', e => {
      pressed.delete(e.inputSource)
      const action = target(e)
      if (action != null) pressed.set(e.inputSource, action)
    })
    // Require the press to start and finish over the same target.
    listen('select', e => {
      const from = pressed.get(e.inputSource)
      pressed.delete(e.inputSource)
      if (from != null && target(e) === from) void act(from)
    })
    listen('inputsourceschange', () => pressed.clear())
    listen('visibilitychange', () => pressed.clear())
    renderer.xr.getReferenceSpace().addEventListener('reset', () => { recenter = true }, { signal: events.signal })
    renderer.setAnimationLoop(frame)
    await ended
    return destination
  } finally {
    events.abort()
    renderer.setAnimationLoop(null)
    gallery?.dispose()
    renderer.dispose()
  }
}
