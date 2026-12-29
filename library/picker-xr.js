// Loaded only after the user requests immersive VR. One renderer and session
// serve both the gallery and Tactical. Other publishers own their XR sessions.
import { WebGLRenderer } from 'three'
import { mountTactical } from '../arena/picker.js'
import { createGallery } from './gallery.js'

export async function openPicker({ session, games, selected, select, localMode }) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
  const events = new AbortController(), pressed = new Map()
  let closed = false, leaving = false, recenter = true, armed = true
  let game, gallery, destination, opening
  const ended = new Promise(resolve => session.addEventListener('end', () => {
    closed = true
    resolve()
  }, { once: true }))
  const listen = (type, fn) => session.addEventListener(type, fn, { signal: events.signal })
  function choose(index, rotate = 0) {
    opening?.abort()
    selected = (index + games.length) % games.length
    gallery.choose(selected, rotate)
    select(selected)
    pressed.clear()
  }
  function back() {
    game?.dispose()
    game = null
    recenter = true
    armed = false
    choose(selected)
  }
  async function act(action) {
    if (game || leaving || closed) return
    if (typeof action === 'number') return choose(action)
    if (action === 'next') return choose(selected + 1, 1)
    if (action === 'previous') return choose(selected - 1, -1)
    pressed.clear()
    if (action === 'play' && games[selected].id === 'tactical') {
      if (opening && !opening.signal.aborted) return
      const attempt = opening = new AbortController()
      gallery.message('Opening Tactical…')
      try {
        const match = await mountTactical({ renderer, onReturn: back, signal: attempt.signal })
        if (closed || attempt.signal.aborted) match.dispose()
        else game = match
      } catch {
        if (!closed && !attempt.signal.aborted) gallery.message('Tactical couldn’t start. Try again or play in your browser.')
      } finally {
        if (opening === attempt) opening = null
      }
    } else if (['exit', 'browser', 'pair'].includes(action)) {
      opening?.abort()
      leaving = true
      destination = action
      try { await session.end() }
      catch {
        destination = null
        leaving = false
        if (!closed) gallery.message('Use the headset menu to leave VR.')
      }
    }
  }
  function target(event) {
    if (closed || game || leaving || recenter || session.visibilityState !== 'visible') return
    const pose = event.frame.getPose(event.inputSource.targetRaySpace, renderer.xr.getReferenceSpace())
    return pose && gallery.aim(pose)?.userData.action
  }
  function frame(time, frame) {
    if (closed || !frame) return
    if (game) return game.frame(time, frame)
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
    if (armed && !leaving && Math.abs(axis) > .7 && session.visibilityState === 'visible') {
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
    gallery = createGallery(games, selected, localMode)
    listen('selectstart', e => {
      pressed.delete(e.inputSource)
      const action = target(e)
      if (action != null) pressed.set(e.inputSource, action)
    })
    // Require the press to start and finish over the same target. In particular,
    // releasing the Games button inside Tactical must not play another game.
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
    opening?.abort()
    events.abort()
    renderer.setAnimationLoop(null)
    game?.dispose()
    gallery?.dispose()
    renderer.dispose()
  }
}
