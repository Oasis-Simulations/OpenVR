// Distances are in metres. The horizon and floor stay still when the player
// changes games. Only the posters and their controls move around the ring.
import * as T from 'three'

const radius = 2.96
const white = '#f7fbff'
const ink = '#09192d'
const font = (weight, size) => weight + ' ' + size + 'px Inter, sans-serif'

function surface(w, h, paint, image, signal) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  const texture = new T.CanvasTexture(canvas)
  function draw() {
    ctx.clearRect(0, 0, w, h)
    ctx.save()
    paint(ctx, w, h)
    ctx.restore()
    texture.needsUpdate = true
  }
  draw()
  // The first frame can show the title even while its artwork is loading.
  if (image && !image.complete) image.addEventListener('load', draw, { once: true, signal })
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

function panel(width, height, map) {
  return new T.Mesh(new T.PlaneGeometry(width, height),
    new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, side: T.FrontSide }))
}

function coverImage(game, image, signal) {
  return surface(1152, 648, (ctx, w, h) => {
    ctx.beginPath()
    ctx.roundRect(3, 3, w - 6, h - 6, 42)
    ctx.clip()
    ctx.fillStyle = '#182f57'
    ctx.fillRect(0, 0, w, h)
    if (image.complete && image.naturalWidth) ctx.drawImage(image, 0, 0, w, h)
    const shade = ctx.createLinearGradient(0, 210, -40, h)
    shade.addColorStop(0, '#04112400')
    shade.addColorStop(1, '#02091aef')
    ctx.fillStyle = shade
    ctx.fillRect(0, 0, w, h)
    ctx.lineWidth = 9
    ctx.strokeStyle = '#e6f6ffbc'
    ctx.stroke()
    ctx.fillStyle = white
    ctx.font = font(550, 33)
    ctx.fillText(game.genre, 58, h - 167)
    ctx.font = font(700, 81)
    ctx.fillText(game.title, 54, h - 66, w - 108)
  }, image, signal)
}

function controlImage(text, primary, width) {
  const h = 128
  return surface(Math.round(width * 480), h, (ctx, w) => {
    ctx.beginPath()
    ctx.roundRect(3, 3, w - 6, h - 6, 64)
    ctx.fillStyle = primary ? white : '#0b1b39e6'
    ctx.fill()
    ctx.lineWidth = 3
    ctx.strokeStyle = '#e7f7ff99'
    ctx.stroke()
    const color = primary ? ink : white
    if (text === 'next' || text === 'previous') {
      const dir = text === 'next' ? 1 : -1
      ctx.beginPath()
      ctx.moveTo(w / 2 - 8 * dir, 43)
      ctx.lineTo(w / 2 + 13 * dir, 64)
      ctx.lineTo(w / 2 - 8 * dir, 85)
      ctx.strokeStyle = color
      ctx.lineCap = ctx.lineJoin = 'round'
      ctx.lineWidth = 8
      ctx.stroke()
    } else {
      ctx.fillStyle = color
      ctx.font = font(630, 43)
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(text, w / 2, h / 2 + 2, w - 60)
    }
  })
}

function environment(scene, image, signal) {
  // Four mirrored sectors meet at mountain ridges. Fade the poles to solid
  // sky and deep water, so even looking straight up leaves no visible seam.
  const map = surface(2048, 1792, (ctx, w, h) => {
    ctx.fillStyle = '#05132c'
    ctx.fillRect(0, 0, w, h)
    if (image.naturalWidth) ctx.drawImage(image, 0, 300, w, 1152)
    const fade = ctx.createLinearGradient(0, 300, 0, 1452)
    fade.addColorStop(0, '#05132c')
    fade.addColorStop(.12, '#06162a00')
    fade.addColorStop(.7, '#08133622')
    fade.addColorStop(1, '#05132c')
    ctx.fillStyle = fade
    ctx.fillRect(0, 300, w, 1152)
  }, image, signal)
  map.wrapS = T.MirroredRepeatWrapping
  map.repeat.x = 4
  map.offset.x = .5
  const sky = new T.Mesh(new T.SphereGeometry(48, 96, 48).scale(-1, 1, 1), new T.MeshBasicMaterial({ map, depthWrite: false }))
  sky.renderOrder = -2
  scene.add(sky)

  const base = new T.Group()
  const pool = new T.Mesh(new T.CircleGeometry(1.84, 128),
    new T.MeshBasicMaterial({ color: 0x091632, transparent: true, opacity: .68 }))
  pool.rotation.x = -Math.PI / 2
  base.add(pool)
  for (const [r, thickness, opacity] of [[1.84, .008, .8], [1.77, .003, .4], [.52, .003, .42]]) {
    const edge = new T.Mesh(new T.RingGeometry(r - thickness, r, 128),
      new T.MeshBasicMaterial({ color: 0x94eeff, transparent: true, opacity, depthWrite: false }))
    edge.rotation.x = -Math.PI / 2
    edge.position.y = .002
    base.add(edge)
  }
  scene.add(base)
  return { sky, base }
}

export function createGallery(games, selected, localMode) {
  const skyImage = new Image()
  skyImage.src = '/assets/twilight.webp'
  const images = [...document.querySelectorAll('#rail img')]
  const imagesPending = new AbortController()

  const scene = new T.Scene(), camera = new T.PerspectiveCamera(70, 1, .03, 65)
  const ring = new T.Group(), toolbar = new T.Group()
  const { sky, base } = environment(scene, skyImage, imagesPending.signal)
  scene.add(ring)
  ring.add(toolbar)
  const step = Math.PI * 2 / games.length
  const targets = []
  const posters = games.map((game, index) => {
    const holder = new T.Group()
    holder.rotation.y = -index * step
    const mesh = panel(2.19, 2.19 * 9 / 16,
      coverImage(game, images[index], imagesPending.signal))
    mesh.position.set(0, .09, -radius)
    mesh.userData.action = index
    holder.add(mesh)
    ring.add(holder)
    targets.push(mesh)
    return mesh
  })

  const actions = {}
  function control(action, text, x, y, width, primary = false) {
    const mesh = panel(width, 128 / 480, controlImage(text, primary, width))
    mesh.position.set(x, y, -radius + .06)
    mesh.userData.action = action
    toolbar.add(mesh)
    actions[action] = mesh
    targets.push(mesh)
  }
  control('previous', 'previous', -1.095, -.745, .267)
  control('next', 'next', 1.095, -.745, .267)
  control('play', 'Play in VR', -.45, -.745, .8, true)
  control('pair', 'Pair computer', -.47, -.745, .85)
  control('browser', 'Play in browser', .44, -.745, .9)
  control('exit', 'Exit VR', 0, -1.12, .61)
  const tip = panel(2.54, .207, null)
  tip.position.set(0, .92, -radius)
  toolbar.add(tip)
  function message(text) {
    tip.material.map?.dispose()
    tip.material.map = surface(1280, 104, (ctx, w, h) => {
      ctx.fillStyle = '#071830cf'
      ctx.beginPath()
      ctx.roundRect(0, 0, w, h, 52)
      ctx.fill()
      ctx.font = font(530, 39)
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = white
      ctx.fillText(text, w / 2, h / 2 + 2, w - 64)
    })
    tip.material.needsUpdate = true
  }

  function choose(index, rotate = 0) {
    selected = index
    ring.rotation.y += rotate * step
    toolbar.rotation.y = -selected * step
    const game = games[index], native = game.id === 'tactical'
    actions.play.visible = native
    actions.pair.visible = !!game.port && !localMode
    actions.browser.position.x = native || actions.pair.visible ? .46 : 0
    message(native ? 'Point and pull the trigger or pinch. Use the stick to browse.' :
      actions.pair.visible ? 'Pair a computer for VR or play the original in your browser.' :
        game.port ? 'This game opens in your browser.' : 'Opens in your browser. Choose VR on the game’s site.')
    for (const [i, poster] of posters.entries()) {
      poster.userData.size = selected === i ? 1 : .78
      poster.material.color.setScalar(selected === i ? 1 : .72)
    }
  }
  choose(selected)
  function center(pose) {
    const { position: p, orientation: q } = pose.transform
    const facing = new T.Vector3(0, 0, -1).applyQuaternion(q)
    ring.rotation.y = Math.atan2(-facing.x, -facing.z) + selected * step
    ring.position.set(p.x, Math.max(1.35, p.y), p.z)
    base.position.set(p.x, .015, p.z)
  }

  const ray = new T.Raycaster(), direction = new T.Vector3()
  const cursors = Array.from({ length: 2 }, () => {
    const beam = new T.Mesh(new T.CylinderGeometry(.0015, .0025, 1, 6).rotateX(Math.PI / 2),
      new T.MeshBasicMaterial({ color: 0xbffaff, transparent: true, opacity: .63, depthWrite: false }))
    const dot = new T.Mesh(new T.SphereGeometry(.016, 16, 8), new T.MeshBasicMaterial({ color: 0x5beeff }))
    beam.renderOrder = 4
    dot.renderOrder = 5
    dot.material.transparent = true
    scene.add(beam, dot)
    return { beam, dot }
  })
  function aim(pose, cursor) {
    const { position: origin, orientation: rotation } = pose.transform
    direction.set(0, 0, -1).applyQuaternion(rotation)
    ray.set(origin, direction)
    const hit = ray.intersectObjects(targets, false).find(item => item.object.visible)
    if (cursor) {
      const { beam, dot } = cursor
      beam.visible = true
      dot.visible = !!hit
      const length = hit ? hit.distance - .024 : 1.3
      beam.scale.z = length
      beam.position.copy(origin).addScaledVector(direction, length / 2)
      beam.quaternion.copy(rotation)
      dot.position.copy(origin).addScaledVector(direction, length)
    }
    return hit?.object
  }
  function update(poses, viewer) {
    sky.position.copy(viewer.transform.position)
    scene.updateMatrixWorld()
    const hover = new Set()
    for (const [i, cursor] of cursors.entries()) {
      cursor.beam.visible = cursor.dot.visible = false
      if (poses[i]) hover.add(aim(poses[i], cursor))
    }
    for (const mesh of targets) {
      const size = mesh.userData.size ?? 1
      mesh.scale.setScalar(hover.has(mesh) ? size * (size === 1 ? 1.035 : 1.09) : size)
    }
  }
  function dispose() {
    imagesPending.abort()
    scene.traverse(obj => {
      obj.geometry?.dispose()
      obj.material?.map?.dispose()
      obj.material?.dispose()
    })
  }
  return { scene, camera, center, choose, aim, update, message, dispose }
}
