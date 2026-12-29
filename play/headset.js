import {
  CanvasTexture, Color, Matrix3, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera,
  PlaneGeometry, Raycaster, Scene, ShaderMaterial, SphereGeometry, Vector4, WebGLRenderer,
} from 'three'
import { createGameInput } from '../src/game-input.ts'
import { createPanel } from '../src/panel.ts'
import { enterXR } from '../src/xr.ts'

// The upper left 160 × 10 logical pixels travel with the frame, even when the
// encoder scales it. Read only the centers of the 16 black/white cells.
function markerReader(video, receiver) {
  const canvas = document.createElement('canvas')
  canvas.width = 16
  canvas.height = 1
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  let callback, presented = 0, stopped = false, samples = 0
  let decoded = 0, polling = false, lastPoll = -Infinity
  let previous, result, decodedAt = -Infinity, confirmedAt, confirmedSample
  function onFrame() {
    if (stopped) return
    presented++
    callback = video.requestVideoFrameCallback(onFrame)
  }
  callback = video.requestVideoFrameCallback?.(onFrame)

  function marker() {
    if (!ctx || !video.videoWidth || !video.videoHeight) return
    ctx.drawImage(video, 0, 0, video.videoWidth / 8, video.videoHeight / 72, 0, 0, 16, 1)
    const pixels = ctx.getImageData(0, 0, 16, 1).data
    let word = 0
    for (let i = 0; i < 16; i++) {
      const brightness = pixels[i * 4]
      if (brightness > 64 && brightness < 192) return
      if (brightness >= 192) word |= 1 << i
    }
    if (word >> 8 === 0xb6) return word & 255
  }

  function read(time, confirmed) {
    // In XR, a video frame callback or the playback counter can stall. If both
    // stall, check the receiver's decoded frames instead of the media clock.
    if (receiver && time - decodedAt > 150 && time - lastPoll > 150 && !polling) {
      polling = true
      lastPoll = time
      receiver.getStats().then(stats => {
        for (const item of stats.values()) {
          if (item.type === 'inbound-rtp' && item.framesDecoded) decoded = item.framesDecoded
        }
      }).catch(() => {}).finally(() => { polling = false })
    }
    const key = [presented, video.getVideoPlaybackQuality?.().totalVideoFrames, decoded].join('/')
    if (key !== previous && video.readyState >= video.HAVE_CURRENT_DATA) {
      previous = key
      decodedAt = time
      samples++
      try { result = marker() } catch { result = undefined }
    }
    if (!confirmed) confirmedAt = undefined
    else if (confirmedAt === undefined) {
      confirmedAt = time
      confirmedSample = samples
    }
    // The control message and video arrive separately. Let menu frames drain,
    // and require multiple new frames after the host confirms both eyes.
    const live = time - decodedAt < 750 && !video.paused && !video.ended
    return {
      word: live ? result : undefined,
      direct: live && confirmed && decodedAt - confirmedAt >= 200 && samples - confirmedSample >= 3,
    }
  }
  return {
    read,
    stop() {
      stopped = true
      if (callback !== undefined) video.cancelVideoFrameCallback(callback)
    },
  }
}

// Map the decoded left and right images to the actual eye viewports. Correct
// for rotation since the game rendered that specific frame, using overscan
// around each eye. Position changes require a fresh render on the computer.
function eyeSurface(index, texture) {
  const uniforms = {
    frame: { value: texture }, side: { value: index },
    delta: { value: new Matrix3() }, current: { value: new Vector4() }, source: { value: new Vector4() },
  }
  const mesh = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    uniforms, depthWrite: false, depthTest: false,
    vertexShader: `
      varying vec2 screen;
      void main() {
        screen = position.xy;
        gl_Position = vec4(screen, 0., 1.);
      }`,
    fragmentShader: `
      uniform sampler2D frame;
      uniform mat3 delta;
      uniform float side;
      uniform vec4 current, source;
      varying vec2 screen;
      void main() {
        vec3 ray = delta * vec3((screen + current.zw) / current.xy, -1.);
        vec2 uv = (source.xy * ray.xy / -ray.z - source.zw) * .5 + .5;
        if (ray.z >= 0. || any(lessThan(uv, vec2(.001))) || any(greaterThan(uv, vec2(.999)))) discard;
        if (side == 0. && uv.x < .26 && uv.y > .983) discard;
        gl_FragColor = texture2D(frame, vec2((side + uv.x) * .5, uv.y));
      }`,
  }))
  mesh.layers.set(1 + index)
  mesh.frustumCulled = false
  mesh.renderOrder = -1
  const rotation = new Matrix4()
  function update(saved, view) {
    mesh.visible = !!saved
    if (!saved) return
    const p = view.projectionMatrix
    uniforms.current.value.set(p[0], p[5], p[8], p[9])
    uniforms.source.value.fromArray(saved.lens)
    rotation.fromArray(saved.matrix).invert().multiply(view.local)
    uniforms.delta.value.setFromMatrix4(rotation)
  }
  return { mesh, update }
}

function messageBoard() {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 72
  const ctx = canvas.getContext('2d')
  const map = new CanvasTexture(canvas)
  const mesh = new Mesh(new PlaneGeometry(1.9, 0.134), new MeshBasicMaterial({ map }))
  let previous
  return { mesh, show(text) {
    if (text === previous) return
    previous = text
    ctx.fillStyle = '#0c1426'
    ctx.fillRect(0, 0, 1024, 72)
    ctx.fillStyle = '#fff'
    ctx.font = '28px system-ui'
    ctx.textAlign = 'center'
    ctx.fillText(text, 512, 46)
    map.needsUpdate = true
  } }
}

export async function headset(video, send, track, state, onEnd, receiver) {
  const renderer = new WebGLRenderer({ antialias: false })
  const scene = new Scene(), camera = new PerspectiveCamera()
  scene.background = new Color(0x070e1d)
  const menu = createPanel(video, { width: 1.9 })
  const { mesh } = menu
  const reader = markerReader(video, receiver)
  const eyes = [0, 1].map(i => eyeSurface(i, mesh.material.map))
  const board = messageBoard()
  const pointer = new Mesh(new SphereGeometry(0.008, 12, 8), new MeshBasicMaterial({ color: 0x71ffdf, depthTest: false }))
  const ray = new Raycaster()
  let canPress = false
  const input = createGameInput(event => {
    // A ray miss mustn't click the last hovered menu item. Always pass releases.
    if (event.type === 'button' && event.down && !canPress) return
    send(event)
  })
  scene.add(mesh, pointer, board.mesh, ...eyes.map(e => e.mesh))
  const origin = new Matrix4(), inverse = new Matrix4(), aim = new Matrix4()
  const history = new Array(256)
  let priorTime, placed = false, clicked = false, lastWorld = false, id = 0, priorPoint
  let session, waitingSince, visibleSince, reported = false

  function reset() {
    input.reset()
    send({ type: 'reset' })
    send({ type: 'menu' })
    priorTime = undefined
    placed = clicked = false
  }
  function cleanup() {
    reset()
    reader.stop()
    renderer.setAnimationLoop(null)
    menu.dispose()
    board.mesh.material.map.dispose()
    for (const item of [board.mesh, pointer, ...eyes.map(e => e.mesh)]) {
      item.geometry.dispose()
      item.material.dispose()
    }
    renderer.dispose()
    renderer.forceContextLoss()
  }
  try {
    session = await enterXR(renderer, 'immersive-vr', 'local')
  } catch (error) {
    cleanup()
    throw error
  }
  const space = renderer.xr.getReferenceSpace()
  session.addEventListener('visibilitychange', () => { if (session.visibilityState !== 'visible') reset() })
  space.addEventListener('reset', reset)
  session.addEventListener('end', () => {
    space.removeEventListener('reset', reset)
    cleanup()
    onEnd()
  }, { once: true })

  function point(source, frame) {
    const target = source && frame.getPose(source.targetRaySpace, space)
    if (!target) return
    aim.fromArray(target.transform.matrix)
    ray.ray.origin.setFromMatrixPosition(aim)
    ray.ray.direction.set(0, 0, -1).transformDirection(aim)
    mesh.updateMatrixWorld()
    const hit = ray.intersectObject(mesh, false)[0]
    if (!hit?.uv) return
    pointer.visible = true
    pointer.position.copy(hit.point)
    pointer.scale.setScalar(1)
    const x = hit.uv.x, y = 1 - hit.uv.y
    if (!priorPoint || Math.hypot(x - priorPoint.x, y - priorPoint.y) > 0.0008) {
      send(priorPoint = { type: 'point', x, y })
    }
  }
  renderer.setAnimationLoop((time, frame) => {
    if (!frame || session.visibilityState !== 'visible') return
    const pose = frame.getViewerPose(space)
    if (!pose || pose.views.length !== 2) {
      if (placed) reset()
      return
    }
    const { world, available, locked, failed, stereo } = state()
    if (!placed || lastWorld !== world) {
      // Each transition centers the menu or the game at the viewer's current pose.
      origin.fromArray(pose.transform.matrix)
      inverse.copy(origin).invert()
      mesh.position.set(0, 0, -1.35).applyMatrix4(origin)
      mesh.quaternion.setFromRotationMatrix(origin)
      board.mesh.position.set(0, -0.63, -1.35).applyMatrix4(origin)
      board.mesh.quaternion.copy(mesh.quaternion)
      placed = true
      lastWorld = world
      priorPoint = null
      history.fill(undefined)
      waitingSince = visibleSince = undefined
      reported = false
    }
    const sources = Array.from(session.inputSources)
    const right = sources.find(s => s.handedness === 'right' && s.gamepad && !s.hand)
    const stick = !!right?.gamepad.buttons[3]?.pressed
    if (stick && !clicked) send({ type: 'toggle' })
    clicked = stick
    menu.update(time)
    pointer.visible = false
    const views = ['left', 'right'].map(side => {
      const view = pose.views.find(v => v.eye === side)
      const local = new Matrix4().fromArray(view.transform.matrix).premultiply(inverse)
      return { local, projectionMatrix: view.projectionMatrix }
    })
    if (world) {
      id = (id + 1) & 255
      const pair = views.map(({ local, projectionMatrix: p }) => ({
        matrix: local.toArray(), lens: [p[0] / 1.14, p[5] / 1.14, p[8] / 1.14, p[9] / 1.14],
      }))
      history[id] = pair
      track({ id, eyes: pair })
    }
    const { word, direct } = reader.read(time, world && stereo)
    // If the marker is lost, show the two host views without guessing a
    // rotation. The current pair gives an identity rotation delta.
    const matched = world && word !== undefined && history[word]
    const saved = matched || (direct && history[id])
    eyes.forEach((eye, i) => eye.update(saved?.[i], views[i]))
    // Never display a mismatched split frame as a flat menu, or vice versa.
    mesh.visible = !world && word === undefined
    if (world && !saved) {
      waitingSince ??= time
      if (time - waitingSince > 5000) {
        send({ type: 'view', status: 'timeout' })
        send({ type: 'menu' })
        waitingSince = undefined
      }
    } else waitingSince = undefined
    board.mesh.visible = !saved
    board.show(world ? 'Connecting to the game camera…  ·  Press the right stick to return' :
      available ? 'Press the right stick to enter the world. Press again for menus.' :
      failed ? 'This renderer could not produce a stereo view.' : 'Start the game. Waiting for a compatible Three.js camera.')
    if (mesh.visible && !locked) point(right, frame)
    canPress = !!saved || (mesh.visible && (locked || pointer.visible))
    if (saved && locked) {
      // Camera aim remains independent from head look.
      pointer.visible = true
      pointer.position.set(0, 0, -12).applyMatrix4(origin)
      pointer.scale.setScalar(4)
    }
    input.update(sources, priorTime == null ? 0 : (time - priorTime) / 1000)
    priorTime = time
    renderer.render(scene, camera)
    // Confirm sustained XR rendering to the paired computer only. A successful
    // host render doesn't mean the headset received a usable stereo picture.
    if (!saved) visibleSince = undefined
    else if (!reported) {
      visibleSince ??= time
      if (time - visibleSince >= 6000) {
        send({ type: 'view', status: matched ? 'tracked' : 'direct' })
        reported = true
      }
    }
  })
  return session
}
