/** Radians. Yaw is positive to the left, pitch is positive upwards. */
export type Heading = { yaw: number, pitch: number }

export const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))
const clamp = (n: number, limit: number) => Math.max(-limit, Math.min(limit, n))

const PROBE = 16      // pixels
const SILENT = 0.0008 // radians: less than this for a whole probe means nobody listened
const JUMP = 0.9      // radians in one frame that no look command explains
const STEP = 0.5      // most radians to command in one frame

/**
 * Steers a game camera to a heading through mouse movement alone. The game owns its
 * yaw and pitch, so its sensitivity, inversion and smoothing are unknown. Measure them
 * with one small movement, then close the loop on the camera the game really shows.
 */
export function createLookServo() {
  let phase: 'waiting' | 'probing' | 'ready' = 'waiting'
  let wait = 0, frames = 0, still = 0, first = 0, largest = 0, silent = 0
  let base: Heading, last: Heading | undefined
  let gainYaw = 0, gainPitch = 0, lagged = false
  // For smoothed cameras: the share of the remaining turn shown per frame, and the predicted view.
  let rate = 1, late = false, model: Heading = { yaw: 0, pitch: 0 }
  let target: Heading = { yaw: 0, pitch: 0 }
  let sentX = 0, sentY = 0, unanswered = 0

  function reset() {
    phase = 'waiting'
    wait = frames = still = sentX = sentY = unanswered = silent = 0
    last = undefined
  }

  /** Call once per frame, before the game reads input. */
  function step(now: Heading, goal: Heading) {
    let dx = 0, dy = 0, jump = 0
    const movedYaw = last ? wrap(now.yaw - last.yaw) : 0
    const movedPitch = last ? now.pitch - last.pitch : 0
    const moved = Math.abs(movedYaw) + Math.abs(movedPitch)

    if (last) {
      const surprise = wrap(movedYaw - sentX * gainYaw)
      // A respawn, teleport or cutscene. Follow it instead of steering back.
      if (Math.abs(surprise) > JUMP) {
        jump = surprise
        target = { ...now }
        model = { ...now }
        if (phase === 'probing') phase = 'waiting'
      }
    }

    if (phase === 'probing') {
      frames++
      if (frames === 1) first = largest = movedYaw
      if (Math.abs(movedYaw) > Math.abs(largest)) largest = movedYaw
      still = moved < 1e-5 ? still + 1 : 0
      // Some games apply input one frame late, so allow three quiet frames.
      if (still >= 3 || frames >= 45) {
        const yaw = wrap(now.yaw - base.yaw), pitch = now.pitch - base.pitch
        if (Math.abs(yaw) < SILENT) {
          phase = 'waiting'
          wait = 20
          silent++
        } else {
          phase = 'ready'
          silent = 0
          gainYaw = yaw / PROBE
          // A camera already resting against its pitch limit shows no response.
          gainPitch = Math.abs(pitch) < SILENT ? gainYaw : pitch / PROBE
          lagged = Math.abs(first) < 0.9 * Math.abs(yaw)
          rate = Math.max(0.05, Math.min(1, largest / yaw))
          late = Math.abs(first) < 0.05 * Math.abs(yaw)
          target = { ...now }
          model = { ...now }
          unanswered = 0
        }
      }
    } else if (phase === 'waiting' && --wait <= 0) {
      phase = 'probing'
      base = { ...now }
      frames = still = 0
      dx = dy = PROBE
    }

    if (phase === 'ready') {
      if (!lagged) {
        // Zooming or a settings change alters the sensitivity mid-game.
        if (Math.abs(sentX) >= 8) {
          const ratio = movedYaw / (sentX * gainYaw)
          if (ratio > 0.1 && ratio < 10) gainYaw *= 1 + (ratio - 1) * 0.35
        }
        if (Math.abs(sentY) >= 8) {
          const ratio = movedPitch / (sentY * gainPitch)
          if (ratio > 0.1 && ratio < 10) gainPitch *= 1 + (ratio - 1) * 0.35
        }
        target = { ...now }
      } else {
        // A smoothed camera is still travelling. Predict its path, and treat only
        // the difference from that prediction as error in where it will settle.
        const before = { ...model }
        model.yaw += wrap(target.yaw - model.yaw) * rate
        model.pitch += (target.pitch - model.pitch) * rate
        const expected = late ? before : model
        const yaw = wrap(now.yaw - expected.yaw) * 0.1, pitch = (now.pitch - expected.pitch) * 0.1
        model.yaw += yaw
        target.yaw += yaw
        model.pitch += pitch
        target.pitch += pitch
      }
      const errorYaw = clamp(wrap(goal.yaw - target.yaw), STEP)
      const errorPitch = clamp(goal.pitch - target.pitch, STEP)
      dx = Math.round(errorYaw / gainYaw)
      dy = Math.round(errorPitch / gainPitch)
      target.yaw += dx * gainYaw
      target.pitch += dy * gainPitch
      // Paused, or the game stopped listening. Measure again instead of piling up input.
      // Yaw only: pitch can rest against the game's own limit.
      unanswered = Math.abs(movedYaw) < 1e-5 && dx ? unanswered + 1 : 0
      if (unanswered > 40) {
        phase = 'waiting'
        wait = 20
        silent = 1
        dx = dy = 0
      }
    }

    last = { ...now }
    sentX = phase === 'ready' ? dx : 0
    sentY = phase === 'ready' ? dy : 0
    return { dx, dy, jump }
  }

  return {
    step, reset,
    /** Consecutive measurements without any camera response. */
    get silent() { return silent },
    get ready() { return phase === 'ready' },
    get gain() { return gainYaw },
  }
}
