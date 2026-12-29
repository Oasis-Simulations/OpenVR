export type GameInput =
  | { type: 'key', code: string, down: boolean }
  | { type: 'button', button: 0 | 2, down: boolean }
  | { type: 'look', dx: number, dy: number }

type Control = string | 0 | 2

/** Poll once per visible XR frame. Reset on interruption or session end. */
export function createGameInput(send: (event: GameInput) => void) {
  let held = new Set<Control>()
  let remainderX = 0, remainderY = 0

  function change(control: Control, down: boolean) {
    if (typeof control === 'string') send({ type: 'key', code: control, down })
    else send({ type: 'button', button: control, down })
  }

  function update(sources: Iterable<XRInputSource>, dtSeconds: number) {
    const next = new Set<Control>()
    let lookX = 0, lookY = 0
    function direction(code: string, amount: number) {
      // A lower release threshold keeps small stick movements from chattering.
      if (amount > (held.has(code) ? 0.3 : 0.45)) next.add(code)
    }

    for (const { gamepad, handedness, hand } of sources) {
      if (!gamepad || hand || handedness === 'none') continue
      const left = handedness === 'left'
      const { axes, buttons } = gamepad
      // Quest Touch Plus uses xr-standard slots 2/3 for the stick, 4/5 for X/Y or A/B.
      const x = axes[2] ?? 0, y = axes[3] ?? 0
      if (left) {
        direction('KeyW', -y)
        direction('KeyS', y)
        direction('KeyA', -x)
        direction('KeyD', x)
      } else {
        lookX = x
        lookY = y
      }
      if (buttons[0]?.pressed) next.add(left ? 2 : 0)
      if (buttons[1]?.pressed) next.add(left ? 'ShiftLeft' : 'KeyE')
      if (buttons[4]?.pressed) next.add(left ? 'KeyR' : 'Space')
      if (buttons[5]?.pressed) next.add(left ? 'Escape' : 'KeyC')
    }

    // Release before reversing direction. Missing controllers release their inputs too.
    for (const control of held) if (!next.has(control)) change(control, false)
    for (const control of next) if (!held.has(control)) change(control, true)
    held = next

    const radius = Math.hypot(lookX, lookY)
    const deadzone = 0.16
    if (!(radius > deadzone) || !Number.isFinite(radius)) {
      remainderX = remainderY = 0
      return
    }
    if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) return
    // Radial response allows fine aim and caps diagonal speed. Never catch up a long pause.
    const strength = (Math.min(radius, 1) - deadzone) / (1 - deadzone)
    const step = 1200 * strength ** 2 * Math.min(dtSeconds, 0.05) / radius
    remainderX += lookX * step
    remainderY += lookY * step
    const dx = Math.round(remainderX), dy = Math.round(remainderY)
    remainderX -= dx
    remainderY -= dy
    if (dx || dy) send({ type: 'look', dx, dy })
  }

  return { update, reset: () => update([], 0) }
}
