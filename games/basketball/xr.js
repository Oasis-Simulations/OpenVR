import * as THREE from 'three'
import { enterXR, supports } from '../../src/xr.ts'
import { describe } from './hands.js'
import { SPOTS } from './game.js'

// A controller's grip pose, turned into the wrist of the hand around it.
// The palm faces across the body and the fingers point along the handle.
const GRIP = [
  new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -1, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1)).setPosition(0.035, -0.01, 0.075),
  new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1)).setPosition(-0.035, -0.01, 0.075),
]

export function createXR(view, game, hold, hands, panel) {
  const { renderer, player } = view
  const xr = { active: false, supported: false, tracked: false, session: null, onchange: null, error: '' }
  supports('immersive-vr').then((ok) => {
    xr.supported = ok
    xr.onchange?.()
  })
  const raw = new Float32Array(25 * 16)
  const m = new THREE.Matrix4(),
    wrist = new THREE.Matrix4()
  const flick = [false, false],
    call = [false, false],
    grabbed = [false, false]

  xr.enter = async () => {
    if (xr.session) return
    xr.error = ''
    try {
      const session = await enterXR(renderer)
      xr.session = session
      xr.active = true
      session.addEventListener('end', () => {
        xr.session = null
        xr.active = false
        xr.tracked = false
        for (let i = 0; i < 2; i++) {
          hold.hands[i].tracked = false
          hands.hands[i].hide()
        }
        hold.drop()
        xr.onchange?.()
      })
      xr.onchange?.()
    } catch (error) {
      xr.error = error.message || String(error)
      xr.onchange?.()
    }
  }

  function joints(frame, source, space, out) {
    const hand = source.hand
    if (frame.fillPoses) {
      if (!frame.fillPoses(hand.values(), space, raw) && Number.isNaN(raw[12])) return false
    } else {
      let i = 0
      for (const joint of hand.values()) {
        const pose = frame.getJointPose(joint, space)
        if (!pose) return false
        raw.set(pose.transform.matrix, i++ * 16)
      }
    }
    for (let i = 0; i < 25; i++) {
      // A joint the tracker lost keeps its last place.
      if (Number.isNaN(raw[i * 16 + 12])) continue
      m.fromArray(raw, i * 16).premultiply(player.matrixWorld).toArray(out, i * 16)
    }
    return true
  }

  // Once a frame, before the grip logic runs.
  xr.frame = (frame, seconds) => {
    const session = xr.session,
      space = renderer.xr.getReferenceSpace()
    if (!session || !frame || !space) return
    player.updateMatrixWorld(true)
    const seen = [false, false]
    let bare = false
    for (const source of session.inputSources) {
      const i = source.handedness === 'right' ? 0 : source.handedness === 'left' ? 1 : -1
      if (i < 0) continue
      const state = hold.hands[i],
        mesh = hands.hands[i]
      if (source.hand) {
        if (!joints(frame, source, space, mesh.joints)) continue
        describe(state, mesh.joints, i === 0)
        state.button = null
        mesh.apply()
        seen[i] = bare = true
      } else if (source.gripSpace) {
        const pose = frame.getPose(source.gripSpace, space)
        if (!pose) continue
        const pad = source.gamepad
        const squeeze = !!pad && (pad.buttons[1]?.pressed || pad.buttons[0]?.pressed)
        wrist.fromArray(pose.transform.matrix).premultiply(player.matrixWorld).multiply(GRIP[i])
        mesh.pose(wrist, squeeze ? 0.42 : 0.16, 0.35)
        describe(state, mesh.joints, i === 0)
        state.button = squeeze
        seen[i] = true
        if (pad) {
          // A flick of either stick walks the rack round the arc.
          const x = pad.axes[2] ?? pad.axes[0] ?? 0
          if (Math.abs(x) > 0.7 && !flick[i]) {
            flick[i] = true
            game.go((game.player.spot + (x > 0 ? 1 : SPOTS.length - 1)) % SPOTS.length)
          } else if (Math.abs(x) < 0.3) flick[i] = false
          const a = !!pad.buttons[4]?.pressed
          if (a && !call[i]) game.callRack()
          call[i] = a
          const holding = hold.attached[i]
          if (holding && !grabbed[i]) pad.hapticActuators?.[0]?.pulse?.(0.5, 35)
          grabbed[i] = holding
        }
      }
      if (seen[i] && !hold.attached[i] && state.tips[1]) panel.touch(i, state.tips[1], seconds)
    }
    xr.tracked = bare
    for (let i = 0; i < 2; i++) {
      hold.hands[i].tracked = seen[i]
      if (!seen[i] && hold.hands[i].lost > 0.12) hands.hands[i].hide()
    }
  }
  return xr
}
