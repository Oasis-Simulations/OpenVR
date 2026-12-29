// Small original games that own their loop, camera and controls the way real ones do.
// Bundled with a Three.js copy of their own. The adapter never sees this import.
import * as T from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { CopyShader } from 'three/examples/jsm/shaders/CopyShader.js'
import { PointerLockControls } from 'three/examples/jsm/controls/PointerLockControls.js'

window.startGame = function (kind, unit = 1, antialias = false) {
  const renderer = new T.WebGLRenderer({ antialias })
  renderer.setPixelRatio(1)
  renderer.setSize(innerWidth, innerHeight)
  document.body.append(renderer.domElement)
  const canvas = renderer.domElement
  const scene = new T.Scene()
  scene.background = new T.Color(0x000022)
  const camera = new T.PerspectiveCamera(70, innerWidth / innerHeight, 0.1 * unit, 200 * unit)
  camera.position.set(0, 1.7 * unit, 0)
  const marker = new T.Mesh(new T.BoxGeometry(0.4 * unit, 0.4 * unit, 0.4 * unit), new T.MeshBasicMaterial({ color: 0xff00ff }))
  marker.position.set(0, 1.7 * unit, -3 * unit)
  scene.add(marker)

  const game = { T, kind, renderer, scene, camera, marker, keys: new Set(), events: [], shots: [], locks: [], updates: 0, renders: 0, paused: false }
  window.game = game
  for (const type of ['keydown', 'keyup']) {
    window.addEventListener(type, e => {
      game.events.push([type, e.code, e.key, e.keyCode])
      if (type === 'keydown') game.keys.add(e.code)
      else game.keys.delete(e.code)
    })
  }
  document.addEventListener('pointerlockchange', () => game.locks.push(document.pointerLockElement === canvas))
  document.addEventListener('mouseup', e => game.events.push(['mouseup', e.button]))
  document.addEventListener('wheel', e => game.events.push(['wheel', Math.sign(e.deltaY)]))
  document.addEventListener('mousedown', e => {
    game.events.push(['mousedown', e.button])
    if (e.button === 0) game.shots.push(camera.getWorldDirection(new T.Vector3()).toArray())
  })

  let yaw = 0, pitch = 0, shownYaw = 0, shownPitch = 0
  game.sensitivity = 0.0023
  game.face = (y, p = 0) => { yaw = shownYaw = y; pitch = shownPitch = p }
  const locked = () => document.pointerLockElement === canvas
  const walk = angle => {
    const x = Number(game.keys.has('KeyD')) - Number(game.keys.has('KeyA'))
    const z = Number(game.keys.has('KeyS')) - Number(game.keys.has('KeyW'))
    return new T.Vector3(x, 0, z).multiplyScalar(0.03 * unit).applyAxisAngle(new T.Vector3(0, 1, 0), angle)
  }
  let update, render = () => renderer.render(scene, camera)

  if (kind === 'angles' || kind === 'smooth' || kind === 'composer' || kind === 'layers') {
    // The game owns yaw and pitch and rewrites the camera on every update.
    document.addEventListener('mousemove', e => {
      if (!locked() || game.paused) return
      yaw -= e.movementX * game.sensitivity
      pitch = T.MathUtils.clamp(pitch - e.movementY * game.sensitivity, -1.4, 1.4)
    })
    const player = new T.Vector3()
    update = () => {
      if (game.paused) return
      const rate = kind === 'smooth' ? 0.2 : 1
      shownYaw += (yaw - shownYaw) * rate
      shownPitch += (pitch - shownPitch) * rate
      player.add(walk(shownYaw))
      camera.position.set(player.x, 1.7 * unit, player.z)
      camera.rotation.set(shownPitch, shownYaw, 0, 'YXZ')
    }
    if (kind === 'composer') {
      const composer = new EffectComposer(renderer)
      composer.addPass(new RenderPass(scene, camera))
      composer.addPass(new ShaderPass(CopyShader))
      render = () => composer.render()
    }
    if (kind === 'layers') {
      // A minimap texture, a reflection-style target and a weapon scene over the world.
      const map = new T.WebGLRenderTarget(64, 64), top = new T.OrthographicCamera(-5, 5, 5, -5, 0.1, 50)
      top.position.y = 20
      top.rotation.x = -Math.PI / 2
      const arms = new T.Scene(), armsCamera = new T.PerspectiveCamera(50, 1, 0.01, 10)
      const gun = new T.Mesh(new T.BoxGeometry(0.1, 0.1, 0.3), new T.MeshBasicMaterial({ color: 0x00ff00 }))
      gun.position.set(0.25, -0.2, -0.8)
      arms.add(gun)
      game.map = map
      render = () => {
        renderer.setRenderTarget(map)
        renderer.render(scene, top)
        renderer.setRenderTarget(null)
        renderer.autoClear = false
        renderer.clear()
        renderer.render(scene, camera)
        renderer.clearDepth()
        renderer.render(arms, armsCamera)
      }
    }
  } else if (kind === 'controls') {
    const controls = game.controls = new PointerLockControls(camera, canvas)
    canvas.addEventListener('click', () => controls.lock())
    update = () => {
      if (!controls.isLocked) return
      if (game.keys.has('KeyW')) controls.moveForward(0.03 * unit)
      if (game.keys.has('KeyD')) controls.moveRight(0.03 * unit)
    }
  } else if (kind === 'keyboard') {
    // No mouse look at all. The camera itself is the only record of where it points.
    update = () => {
      if (game.keys.has('KeyW')) camera.translateZ(-0.03 * unit)
    }
  } else if (kind === 'chase' || kind === 'fixed') {
    const hero = game.hero = new T.Mesh(new T.BoxGeometry(0.5 * unit, 1.8 * unit, 0.5 * unit), new T.MeshBasicMaterial({ color: 0x00ffff }))
    hero.position.y = 0.9 * unit
    scene.add(hero)
    if (kind === 'chase') document.addEventListener('mousemove', e => {
      yaw -= e.movementX * game.sensitivity
      pitch = T.MathUtils.clamp(pitch - e.movementY * game.sensitivity, -0.6, 0.6)
    })
    update = () => {
      hero.position.add(walk(yaw))
      const back = new T.Vector3(0, 1.6 * unit, 4 * unit).applyAxisAngle(new T.Vector3(1, 0, 0), pitch).applyAxisAngle(new T.Vector3(0, 1, 0), yaw)
      camera.position.copy(hero.position).add(back)
      camera.lookAt(hero.position)
    }
  }

  function tick() {
    game.updates++
    update()
    game.renders++
    if (!game.skipRender) render()
  }
  game.loop = tick
  if (kind === 'controls') {
    // Arrow function each frame, so no callback identity to follow.
    const again = () => requestAnimationFrame(() => { again(); tick() })
    again()
  } else renderer.setAnimationLoop(tick)
  return game
}
