const gameKey = /^(?:Key[A-Z]|Digit[0-9]|Arrow(?:Up|Down|Left|Right)|Enter|Tab|Backspace|ShiftLeft|Space|Escape)$/
const delta = n => Number.isFinite(n) && Math.abs(n) <= 2048
const fraction = n => Number.isFinite(n) && n >= 0 && n <= 1
const pixel = (n, size) => Math.max(0, Math.min(size - 1, Math.floor(n)))

// Pointer lock belongs to the game document, which may be inside a cross-origin frame.
// Chromium drops moves outside that frame. Keep the actual mouse at its lock point
// and apply stick deltas to the next browser-generated movement events instead.
async function pointerLock(page, action) {
  const states = await Promise.all(page.frames().map(frame => frame.evaluate(move => {
    if (!document.pointerLockElement) return false
    if (move === 'exit') document.exitPointerLock()
    else if (move) {
      const relative = event => {
        if (!document.pointerLockElement) return
        Object.defineProperties(event, {
          movementX: { value: move.dx },
          movementY: { value: move.dy },
        })
      }
      // A game may cancel the mouse event that normally follows pointermove.
      const options = { once: true, capture: true, signal: AbortSignal.timeout(100) }
      window.addEventListener('pointermove', relative, options)
      window.addEventListener('mousemove', relative, options)
    }
    return true
  }, action).catch(() => false))) // A frame can navigate or detach between samples.
  return states.includes(true)
}

/** Translate untrusted controller messages into input on one isolated game page. */
export function createGameControls(page, { width, height }) {
  if (![width, height].every(n => Number.isSafeInteger(n) && n > 0)) throw RangeError('Invalid game viewport')
  const held = new Set()
  let x = Math.floor(width / 2), y = Math.floor(height / 2), positioned = false
  let disposed = false, tail = Promise.resolve()

  async function press(control, down) {
    if (typeof down !== 'boolean' || held.has(control) === down) return
    const method = down ? 'down' : 'up'
    if (typeof control === 'string') {
      await page.keyboard[method](control)
    } else {
      if (!positioned) await move(x, y)
      await page.mouse[method]({ button: control === 0 ? 'left' : 'right' })
    }
    if (down) held.add(control)
    else held.delete(control)
    if (control === 'Escape' && down) await pointerLock(page, 'exit')
  }

  async function move(nextX, nextY) {
    await page.mouse.move(nextX, nextY)
    x = nextX
    y = nextY
    positioned = true
  }

  async function dispatch(event) {
    if (page.isClosed() || !event || typeof event !== 'object') return
    switch (event.type) {
      case 'point':
        if (!fraction(event.x) || !fraction(event.y) || await pointerLock(page)) return
        return move(pixel(event.x * width, width), pixel(event.y * height, height))
      case 'look': {
        const { dx, dy } = event
        if (!delta(dx) || !delta(dy) || (!dx && !dy)) return
        if (await pointerLock(page, { dx, dy })) return move(x, y)
        return move(pixel(x + dx, width), pixel(y + dy, height))
      }
      case 'key':
        if (typeof event.code === 'string' && gameKey.test(event.code)) return press(event.code, event.down)
        return
      case 'button':
        if (event.button === 0 || event.button === 2) return press(event.button, event.down)
        return
      case 'scroll':
        if (delta(event.dy)) return page.mouse.wheel(0, event.dy)
        return
      case 'reset':
        for (const control of held) await press(control, false)
    }
  }

  function send(event) {
    if (disposed) return tail
    const result = tail.then(() => dispatch(event))
    tail = result.catch(() => {}) // One failed event must not strand a later release.
    return result
  }
  const reset = () => send({ type: 'reset' })
  function dispose() {
    const done = reset()
    disposed = true
    return done
  }
  return { send, reset, dispose }
}
