export type AdapterAction = 'moveForward' | 'moveBack' | 'moveLeft' | 'moveRight' | 'fire' | 'aim' |
  'jump' | 'crouch' | 'sprint' | 'interact' | 'reload' | 'nextItem' | 'previousItem' | 'pause'

/** A KeyboardEvent.code, Mouse0/1/2 or WheelUp/WheelDown. A list sends them all. null sends nothing. */
export type Binding = string | string[] | null

export const defaultKeys: Record<AdapterAction, Binding> = {
  moveForward: 'KeyW', moveBack: 'KeyS', moveLeft: 'KeyA', moveRight: 'KeyD',
  fire: 'Mouse0', aim: 'Mouse2', jump: 'Space', crouch: 'KeyC', sprint: 'ShiftLeft',
  interact: 'KeyE', reload: 'KeyR', nextItem: 'WheelDown', previousItem: 'WheelUp', pause: 'Escape',
}

export function resolveKeys(overrides: Partial<Record<AdapterAction, Binding>> = {}) {
  const keys = { ...defaultKeys }
  for (const [action, binding] of Object.entries(overrides)) {
    if (!(action in defaultKeys)) throw Error(`OpenVR adapter: unknown action "${action}". Use one of ${Object.keys(defaultKeys).join(', ')}.`)
    if (binding === undefined) continue
    for (const code of binding === null ? [] : [binding].flat()) {
      if (typeof code !== 'string' || !/^([A-Z][A-Za-z]*\d*)$/.test(code)) {
        throw Error(`OpenVR adapter: "${code}" is not a KeyboardEvent.code. Use names such as KeyF, Digit1, Space or Mouse0.`)
      }
    }
    keys[action as AdapterAction] = binding
  }
  return keys
}

const named: Record<string, [key: string, keyCode: number]> = {
  Space: [' ', 32], Enter: ['Enter', 13], NumpadEnter: ['Enter', 13], Escape: ['Escape', 27], Tab: ['Tab', 9],
  Backspace: ['Backspace', 8], ShiftLeft: ['Shift', 16], ShiftRight: ['Shift', 16],
  ControlLeft: ['Control', 17], ControlRight: ['Control', 17], AltLeft: ['Alt', 18], AltRight: ['Alt', 18],
  ArrowLeft: ['ArrowLeft', 37], ArrowUp: ['ArrowUp', 38], ArrowRight: ['ArrowRight', 39], ArrowDown: ['ArrowDown', 40],
  Minus: ['-', 189], Equal: ['=', 187], Comma: [',', 188], Period: ['.', 190], Slash: ['/', 191],
  BracketLeft: ['[', 219], BracketRight: [']', 221], Backquote: ['`', 192], Semicolon: [';', 186], Quote: ["'", 222],
}

/** event.key and the legacy keyCode that a US keyboard reports for a physical code. */
export function keyInfo(code: string): [key: string, keyCode: number] {
  if (named[code]) return named[code]
  let match = /^Key([A-Z])$/.exec(code)
  if (match) return [match[1].toLowerCase(), match[1].charCodeAt(0)]
  match = /^(Digit|Numpad)(\d)$/.exec(code)
  if (match) return [match[2], (match[1] === 'Digit' ? 48 : 96) + Number(match[2])]
  match = /^F(\d+)$/.exec(code)
  if (match) return [code, 111 + Number(match[1])]
  return [code, 0]
}

/** Sends keyboard and mouse events the way a desktop browser would, with refcounted holds. */
export function createInputSender(canvas: HTMLElement) {
  const held = new Map<string, number>()
  const taps: { code: string, frames: number }[] = []
  let locked: Element | null = null
  let lastLocked: Element | null = document.pointerLockElement
  let active = false, usesLock = !!lastLocked
  let restore: (() => void) | undefined

  const isDown = (...codes: string[]) => codes.some(code => held.has(code))
  const modifiers = () => ({
    shiftKey: isDown('ShiftLeft', 'ShiftRight'), ctrlKey: isDown('ControlLeft', 'ControlRight'),
    altKey: isDown('AltLeft', 'AltRight'),
  })
  const base = { bubbles: true, cancelable: true, composed: true }
  const keyTarget = () => canvas.isConnected ? canvas : document.body
  const pointerTarget = () => locked?.isConnected ? locked : keyTarget()

  function mouse(types: string[], extra: MouseEventInit = {}) {
    const rect = canvas.getBoundingClientRect()
    const clientX = rect.left + rect.width / 2, clientY = rect.top + rect.height / 2
    const buttons = (isDown('Mouse0') ? 1 : 0) | (isDown('Mouse2') ? 2 : 0) | (isDown('Mouse1') ? 4 : 0)
    const init = { ...base, ...modifiers(), view: window, clientX, clientY, screenX: clientX, screenY: clientY, buttons, ...extra }
    const target = pointerTarget()
    for (const type of types) {
      target.dispatchEvent(type.startsWith('pointer')
        ? new PointerEvent(type, { ...init, pointerId: 1, pointerType: 'mouse', isPrimary: true })
        : new MouseEvent(type, init))
    }
  }

  function emit(code: string, down: boolean) {
    if (/^Mouse\d$/.test(code)) {
      const button = Number(code[5])
      mouse(down ? ['pointerdown', 'mousedown'] : ['pointerup', 'mouseup'], { button, detail: 1 })
      if (!down && button === 0) mouse(['click'], { button, detail: 1 })
      return
    }
    const [key, keyCode] = keyInfo(code)
    const event = new KeyboardEvent(down ? 'keydown' : 'keyup', { ...base, ...modifiers(), view: window, code, key, location: /Right$/.test(code) ? 2 : /^(Shift|Control|Alt)Left$/.test(code) ? 1 : 0 })
    // Constructed events always report 0 here, and many older games still read it.
    for (const name of ['keyCode', 'which']) Object.defineProperty(event, name, { value: keyCode })
    keyTarget().dispatchEvent(event)
  }

  function set(code: string, down: boolean) {
    if (code === 'WheelUp' || code === 'WheelDown') {
      if (down) {
        const rect = canvas.getBoundingClientRect()
        pointerTarget().dispatchEvent(new WheelEvent('wheel', {
          ...base, ...modifiers(), view: window, deltaY: code === 'WheelUp' ? -100 : 100,
          clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2,
        }))
      }
      return
    }
    const count = held.get(code) ?? 0
    if (down) {
      held.set(code, count + 1)
      if (!count) emit(code, true)
    } else if (count > 1) held.set(code, count - 1)
    else if (count) {
      held.delete(code)
      emit(code, false)
    }
  }

  const each = (binding: Binding, down: boolean) => {
    for (const code of binding === null ? [] : [binding].flat()) set(code, down)
  }

  function lock(element: Element | null) {
    if (!active || element === locked) return
    locked = element
    if (element) lastLocked = element
    document.dispatchEvent(new Event('pointerlockchange', { bubbles: true }))
  }
  function trackLock() {
    if (active || !document.pointerLockElement) return
    lastLocked = document.pointerLockElement
    usesLock = true
  }
  document.addEventListener('pointerlockchange', trackLock)

  return {
    set: each,
    /** Hold for several frames so games that poll key state see the press. */
    tap(binding: Binding) {
      for (const code of binding === null ? [] : [binding].flat()) {
        set(code, true)
        taps.push({ code, frames: 4 })
      }
    },
    /** Once per XR frame, before new input. */
    tick() {
      for (let i = taps.length - 1; i >= 0; i--) {
        if (--taps[i].frames > 0) continue
        const [{ code }] = taps.splice(i, 1)
        set(code, false)
      }
    },
    look(dx: number, dy: number) {
      if (dx || dy) mouse(['pointermove', 'mousemove'], { movementX: dx, movementY: dy, button: 0 })
    },
    releaseAll() {
      taps.length = 0
      for (const code of [...held.keys()]) {
        held.delete(code)
        emit(code, false)
      }
    },
    get locked() { return !!locked },
    /** Whether the game itself has ever asked for pointer lock. */
    get usesLock() { return usesLock },
    lock: () => lock(lastLocked?.isConnected ? lastLocked : canvas),
    unlock: () => lock(null),
    /**
     * An immersive session has no real pointer lock. Games check it before they
     * accept mouse look, so answer those checks until the session ends.
     */
    start() {
      if (active) return
      const proto = Element.prototype
      const { requestPointerLock } = proto
      const own = Object.getOwnPropertyDescriptor(document, 'pointerLockElement')
      const ownExit = Object.getOwnPropertyDescriptor(document, 'exitPointerLock')
      if (document.pointerLockElement) document.exitPointerLock()
      active = true
      Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => locked })
      Object.defineProperty(document, 'exitPointerLock', { configurable: true, writable: true, value: () => queueMicrotask(() => lock(null)) })
      const request = function (this: Element) {
        usesLock = true
        queueMicrotask(() => lock(this))
        return Promise.resolve()
      }
      proto.requestPointerLock = request
      // Orbit-style controls capture the pointer. A synthetic pointer has nothing to capture.
      const ownCapture = Object.getOwnPropertyDescriptor(canvas, 'setPointerCapture')
      const ownRelease = Object.getOwnPropertyDescriptor(canvas, 'releasePointerCapture')
      canvas.setPointerCapture = canvas.releasePointerCapture = () => {}
      const undo = (target: object, name: string, prior?: PropertyDescriptor) => {
        delete (target as Record<string, unknown>)[name]
        if (prior) Object.defineProperty(target, name, prior)
      }
      restore = () => {
        undo(document, 'pointerLockElement', own)
        undo(document, 'exitPointerLock', ownExit)
        undo(canvas, 'setPointerCapture', ownCapture)
        undo(canvas, 'releasePointerCapture', ownRelease)
        if (proto.requestPointerLock === request) proto.requestPointerLock = requestPointerLock
      }
      this.lock()
    },
    stop() {
      if (!active) return
      this.releaseAll()
      restore?.()
      active = false
      if (locked) {
        locked = null
        // The page really is unlocked now. Tell the game so it can pause or show its menu.
        document.dispatchEvent(new Event('pointerlockchange', { bubbles: true }))
      }
    },
    dispose() {
      this.stop()
      document.removeEventListener('pointerlockchange', trackLock)
    },
  }
}

type Side = { x: number, y: number, trigger: boolean, squeeze: boolean, stick: boolean, lower: boolean, upper: boolean, source?: XRInputSource }
const idle = (): Side => ({ x: 0, y: 0, trigger: false, squeeze: false, stick: false, lower: false, upper: false })

/** xr-standard controllers: 0 trigger, 1 squeeze, 3 stick, 4 X/A, 5 Y/B, with the stick on axes 2/3. */
export function readControllers(sources: Iterable<XRInputSource>) {
  const result = { left: idle(), right: idle() }
  for (const source of sources) {
    const { handedness, gamepad, hand } = source
    if (hand || !gamepad || handedness === 'none') continue
    const { axes, buttons } = gamepad
    const value = (n: number) => Number.isFinite(axes[n]) ? axes[n] : 0
    const pressed = (n: number) => !!buttons[n]?.pressed
    result[handedness] = {
      x: value(2), y: value(3), trigger: pressed(0), squeeze: pressed(1),
      stick: pressed(3), lower: pressed(4), upper: pressed(5), source,
    }
  }
  return result
}

/** Turns an analog direction into held WASD, with a lower release threshold so it does not chatter. */
export function moveActions(forward: number, left: number, held: ReadonlySet<AdapterAction>) {
  const next: AdapterAction[] = []
  const test = (action: AdapterAction, amount: number) => {
    if (amount > (held.has(action) ? 0.28 : 0.42)) next.push(action)
  }
  test('moveForward', forward)
  test('moveBack', -forward)
  test('moveLeft', left)
  test('moveRight', -left)
  return next
}
