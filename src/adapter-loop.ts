type Entry = { id: number, callback: FrameRequestCallback, game: boolean, since: number, native: number }

/**
 * Keeps window.requestAnimationFrame games running inside an immersive session.
 * Headset browsers suspend window frames while presenting, and drawing outside an
 * XR frame is invalid. Between sessions every request goes straight to the browser.
 * Only callbacks that descend from the game's own loop move to the XR frame, so an
 * emulator or browser extension that schedules window frames keeps its own clock.
 */
export function createFramePump() {
  const { requestAnimationFrame: nativeRequest, cancelAnimationFrame: nativeCancel } = window
  const entries = new Map<number, Entry>()
  // Well above the browser's sequential ids, so ids issued before attach still cancel.
  let nextId = 2 ** 30
  let phase: 'idle' | 'entering' | 'presenting' = 'idle'
  let inGame = false

  function run(entry: Entry, time: number) {
    entries.delete(entry.id)
    const prior = inGame
    inGame = entry.game
    try { entry.callback(time) }
    finally { inGame = prior }
  }
  function schedule(entry: Entry) {
    entry.native = nativeRequest.call(window, time => run(entry, time))
  }
  function request(callback: FrameRequestCallback) {
    const entry: Entry = { id: nextId++, callback, game: phase === 'idle' || inGame, since: performance.now(), native: 0 }
    entries.set(entry.id, entry)
    if (phase !== 'presenting' || !entry.game) schedule(entry)
    return entry.id
  }
  function cancel(id: number) {
    const entry = entries.get(id)
    if (!entry) return nativeCancel.call(window, id)
    entries.delete(id)
    if (entry.native) nativeCancel.call(window, entry.native)
  }
  function adopt(entry: Entry) {
    if (entry.native) nativeCancel.call(window, entry.native)
    entry.native = 0
    entry.game = true
  }
  window.requestAnimationFrame = request
  window.cancelAnimationFrame = cancel

  return {
    /** Before requestSession: from here on, only descendants of game frames count as the game. */
    prepare() { phase = 'entering' },
    present() {
      phase = 'presenting'
      for (const entry of entries.values()) if (entry.game) adopt(entry)
    },
    flush(time: number) {
      const due = []
      for (const entry of entries.values()) {
        // Requests from game event handlers have no lineage. Adopt them once it is
        // clear that the browser has stopped serving window frames.
        if (entry.native && time - entry.since > 120) adopt(entry)
        if (!entry.native) due.push(entry)
      }
      for (const entry of due) {
        if (!entries.has(entry.id)) continue
        try { run(entry, time) }
        catch (error) { reportError(error) }
      }
    },
    release() {
      phase = 'idle'
      for (const entry of entries.values()) if (!entry.native) schedule(entry)
    },
    /** Frames requested by work the adapter starts on the game's behalf belong to the game. */
    asGame(work: () => void) {
      const prior = inGame
      inGame = true
      try { work() }
      finally { inGame = prior }
    },
    dispose() {
      this.release()
      // Another library may have wrapped these since. Ours stays a plain pass-through then.
      if (window.requestAnimationFrame === request) window.requestAnimationFrame = nativeRequest
      if (window.cancelAnimationFrame === cancel) window.cancelAnimationFrame = nativeCancel
    },
  }
}
