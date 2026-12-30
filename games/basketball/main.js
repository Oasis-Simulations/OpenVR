import * as THREE from 'three'
import { createScene } from './scene.js'
import { createGround } from './ground.js'
import { createHoop } from './hoop.js'
import { createPark } from './park.js'
import { ballMesh, ballMaterial } from './ball-mesh.js'
import { createGame, SPOTS } from './game.js'
import { createHold } from './hold.js'
import { createHands } from './hands.js'
import { createRack, createTrail, createSpots } from './props.js'
import { createBoard, createPanel, createHud } from './ui.js'
import { createSound, hear } from './sound.js'
import { createXR } from './xr.js'
import { createDesktop } from './desktop.js'

const canvas = document.getElementById('court')
const load = document.getElementById('load')
const root = document.getElementById('hud')

async function start() {
  const query = new URLSearchParams(location.search)
  const view = await createScene(canvas)
  const game = createGame()
  const { world } = game
  const hold = createHold(world, game.settings)
  game.tracking = hold.tracking
  await Promise.all([document.fonts.load("700 40px 'Barlow Condensed'"), document.fonts.load('600 20px Barlow')]).catch(() => {})
  await createGround(view)
  const hoop = createHoop(view, world.net)
  const park = await createPark(view)
  const hands = await createHands(view.scene, game.settings.tone)
  const rack = createRack()
  const trail = createTrail()
  const spots = createSpots(SPOTS)
  view.scene.add(rack, trail.mesh, spots.mesh)
  const board = createBoard(view, game)
  const panel = createPanel(view, game)
  const sound = createSound(game.settings)
  const meshes = game.balls.map((b) => {
    const mesh = ballMesh(b)
    view.scene.add(mesh)
    return mesh
  })

  const xr = createXR(view, game, hold, hands, panel)
  const hud = createHud(root, game, {
    play() {
      game.menu = ''
      sound.unlock()
      if (!matchMedia('(pointer: coarse)').matches) canvas.requestPointerLock?.()?.catch?.(() => {})
      canvas.focus()
    },
    menu: () => toggleMenu(),
    vr() {
      sound.unlock()
      xr.enter()
    },
    charge: (on) => desktop.charge01(on, seconds),
  })
  const desktop = createDesktop(view, game, hands, hud, canvas)
  function toggleMenu() {
    if (xr.active) return
    game.menu = game.menu ? '' : 'menu'
    if (game.menu) document.exitPointerLock?.()
  }
  desktop.onmenu = toggleMenu
  desktop.onlock = (locked) => {
    if (!locked && !game.menu && !xr.active) game.menu = 'menu'
  }
  game.menu = 'start'

  function station() {
    rack.position.set(game.rack.x, 0, game.rack.z)
    rack.rotation.y = game.rack.yaw
    panel.place(game.player.x, game.player.z, game.player.yaw)
    spots.mark(game.player.spot)
  }
  station()
  xr.onchange = () => {
    hud.setVR(xr.supported)
    root.hidden = xr.active
    if (xr.active) {
      game.menu = ''
      desktop.leave()
      document.exitPointerLock?.()
      game.go(game.player.spot, true)
      station()
      player()
    } else {
      view.camera.rotation.set(0, 0, 0)
      desktop.face()
      view.resize()
      if (!game.menu) game.menu = 'menu'
    }
    if (xr.error) hud.say(xr.error)
  }
  function player() {
    view.player.position.set(game.player.x, 0, game.player.z)
    view.player.rotation.set(0, game.player.yaw, 0)
    view.player.updateMatrixWorld(true)
  }

  const head = new THREE.Vector3(),
    look = new THREE.Vector3(),
    above = new THREE.Vector3()
  let last = null,
    seconds = 0,
    frames = 0,
    stamp = 0,
    slow = 1 / 72,
    thrifty = false

  function react(e) {
    hear(sound, e, game)
    switch (e.type) {
      case 'rim':
        hoop.strike(e.speed, e.x, e.z)
        break
      case 'move':
        if (xr.active) {
          hold.jump(stamp)
          player()
        } else desktop.face()
        station()
        break
      case 'rack':
        station()
        break
      case 'make':
        if (!xr.active) hud.say(e.shot.label + (e.shot.three ? ' · 3' : ' · 2'))
        break
      case 'finish':
        if (!xr.active) hud.say(e.record ? 'New best' : 'Drill complete')
        break
      case 'mode':
        if (xr.active) player()
        else desktop.face()
        station()
        break
      case 'setting':
        if (e.key === 'ball') {
          game.balls.forEach((b, i) => {
            meshes[i].material = ballMaterial(b.kind)
            meshes[i].scale.setScalar(b.r)
          })
        } else if (e.key === 'tone') hands.setTone(e.value)
        else if (e.key === 'sound') sound.mute(!e.value)
        break
    }
  }

  view.renderer.setAnimationLoop((time, frame) => {
    const dt = last === null ? 0 : Math.max(0, Math.min(0.05, (time - last) / 1000))
    last = time
    seconds += dt
    if (xr.active) {
      xr.frame(frame, seconds)
      // Hand speed is measured against the real clock, and where the
      // headset says so, against the moment these poses are for. The
      // game clock is held back after a long frame, which would read as
      // a throw.
      const due = frame?.predictedDisplayTime
      stamp = (Number.isFinite(due) && due > 0 ? due : time) / 1000
      hold.update(stamp, dt)
      for (const e of hold.events) {
        if (e.type === 'grab') {
          game.grabbed(e.ball)
          hear(sound, e, game)
        } else {
          view.camera.getWorldPosition(head)
          e.feet = { x: head.x, z: head.z }
          game.shoot(e)
        }
      }
      hold.events.length = 0
    } else desktop.update(dt, seconds)
    game.tick(dt)
    for (const e of game.events) react(e)
    game.events.length = 0

    game.balls.forEach((b, i) => {
      const mesh = meshes[i]
      mesh.position.copy(b.p)
      mesh.quaternion.copy(b.q)
      // A returned ball grows back onto the rack.
      const grown = Math.min(1, (game.time - b.born) / 0.22)
      mesh.scale.setScalar(b.r * (b.born ? 0.3 + 0.7 * grown * (2 - grown) : 1))
    })
    const live = game.trail.ball ? game.live.has(game.trail.ball) : false
    trail.update(game.settings.trail === 'off' ? [] : game.trail, live ? 0 : game.trailAge - (game.last?.flight ?? 0), !!game.last?.made, live)
    hoop.update(dt, world.doubleRim)
    park.update(seconds)
    board.update()
    panel.update(seconds)
    if (!xr.active) hud.update()

    // A headset that falls behind redraws shadows on alternate frames.
    if (xr.active) {
      slow += (dt - slow) * 0.02
      if (slow > 1 / 55) thrifty = true
      if (thrifty) {
        view.sun.shadow.autoUpdate = false
        view.sun.shadow.needsUpdate = frames % 2 === 0
      }
    } else if (thrifty) {
      thrifty = false
      view.sun.shadow.autoUpdate = true
    }
    view.camera.getWorldPosition(head)
    view.camera.getWorldDirection(look)
    above.set(0, 1, 0).applyQuaternion(view.camera.getWorldQuaternion(new THREE.Quaternion()))
    sound.listen(head, look, above)
    view.renderer.render(view.scene, view.camera)

    const s = game.session
    Object.assign(canvas.dataset, {
      mode: xr.active ? 'vr' : 'flat',
      input: xr.active ? (xr.tracked ? 'hands' : 'controllers') : 'desktop',
      menu: game.menu,
      drill: game.mode,
      spot: SPOTS[game.player.spot].id,
      shots: s.shots.length + game.live.size,
      settled: s.shots.length,
      made: s.made,
      points: s.points,
      last: game.last?.result ?? '',
      speed: game.last ? game.last.speed.toFixed(2) : '',
      angle: game.last ? game.last.angle.toFixed(1) : '',
      spin: game.last ? game.last.spin.toFixed(2) : '',
      measured: game.last ? String(game.last.measured) : '',
      holding: xr.active ? (hold.ball ? 'true' : 'false') : desktop.ball ? 'true' : 'false',
    })
    if (++frames >= 2 && !canvas.dataset.ready) {
      canvas.dataset.ready = 'true'
      load.hidden = true
    }
  })
  if (query.has('debug')) window.parkside = { game, hold, view, xr, desktop, hands, panel }
}
start().catch((error) => {
  console.error(error)
  load.querySelector('span').textContent = 'The court could not be set up: ' + (error.message || error)
})
