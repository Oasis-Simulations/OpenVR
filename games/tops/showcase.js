import * as THREE from 'three'
import { Parts } from './props.js'
import { clamp, colors } from './parts.js'

const TAU = 2 * Math.PI
const ease = THREE.MathUtils.damp

// Place a physical model at a point in a flat-screen composition. In a
// headset these same models sit at fixed positions on the exhibition deck.
function place(camera, object, u, v, height, d) {
  const h = 2 * d * Math.tan((camera.fov * Math.PI) / 360)
  object.position
    .set(h * camera.aspect * (u - 0.5), h * (0.5 - v), -d)
    .applyQuaternion(camera.quaternion)
    .add(camera.position)
  object.scale.setScalar((height * h) / 2)
}

function turntable() {
  const p = new Parts()
  p.disc(0x152839, 'body', 0, -3.13, 0, 0.65, 5.47, 32)
  p.disc(0x404c5f, 'metal', 0, -0.55, 0, 0.845, 0.34, 32)
  p.disc(0x3aaaff, 'light', 0, -0.768, 0, 0.69, 0.034, 32)
  p.disc(0x122343, 'rubber', 0, -0.24, 0, 1.35, 0.34, 80)
  p.disc(0x7389a6, 'metal', 0, -0.16, 0, 1.41, 0.12, 80)
  p.disc(0x17335a, 'metal', 0, -0.07, 0, 1.395, 0.12, 80)
  p.disc(0x58d3ff, 'light', 0, -0.078, 0, 1.41, 0.017, 80)
  p.disc(0x101933, 'body', 0, -0.01, 0, 1.31, 0.035, 80)
  for (const r of [0.43, 0.52, 0.95, 1.2, 1.24]) {
    const m = new THREE.TorusGeometry(r, r === 1.2 ? 0.012 : 0.005, 6, 96).rotateX(Math.PI / 2)
    p.add(m, r === 1.2 ? 0x63dbff : 0x5988c8, 'light', 0, 0.01, 0)
  }
  for (let i = 0; i < 64; i++) {
    const a = (i * TAU) / 64
    p.box(
      i % 4 ? 0x30579a : 0x79deff,
      'light',
      1.091 * Math.cos(a),
      0.011,
      1.091 * Math.sin(a),
      i % 4 ? 0.072 : 0.128,
      0.014,
      0.029,
      0,
      [0, -a, 0],
    )
  }
  return p.group()
}

function glow(map) {
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map,
      transparent: true,
      blending: THREE.AdditiveBlending,
      opacity: 0.57,
      depthWrite: false,
      toneMapped: false,
    }),
  )
  sprite.renderOrder = -2
  return sprite
}

function scanner(spot) {
  const group = new THREE.Group()
  const light = glow(spot)
  light.material.color.set(0x38adff)
  light.scale.setScalar(3.66)
  const edge = new THREE.MeshBasicMaterial({
    color: 0x72ddff,
    toneMapped: false,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const arc = new THREE.RingGeometry(0.977, 1, 40, 1, 0, TAU * 0.28).rotateX(-Math.PI / 2)
  for (let i = 0; i < 3; i++) {
    const stripe = new THREE.Mesh(arc, edge)
    stripe.rotation.y = (TAU * i) / 3
    group.add(stripe)
  }
  group.add(light)
  function align(top, part, amount, time) {
    const layer = top?.layers[part]
    group.visible = !!layer && amount > 0.015
    if (!group.visible) return
    top.locate(part, group.position)
    group.quaternion.copy(top.pivot.quaternion)
    group.rotateY(time * 0.82)
    edge.opacity = amount * 0.91
    light.material.opacity = amount * 0.64
    const radius = layer.userData.radius * layer.scale.x + 0.117
    group.scale.setScalar(radius * top.pivot.scale.x * (1.11 - 0.11 * amount))
  }
  return { group, align }
}

export function showcase(root, spot, lowMotion) {
  const stand = turntable(),
    halos = [glow(spot), glow(spot)]
  const selection = scanner(spot)
  const raycaster = new THREE.Raycaster()
  let tilt = 0,
    azimuth = 0,
    heading = 0,
    separation = 0,
    previousPart,
    previousDraft,
    manuallyTilted = false
  let targetTilt = 0,
    lastMenu,
    picking,
    highlight = 0
  let viewWidth = 0,
    viewHeight = 0,
    layout = -1,
    displayX = 0.26
  root.add(stand, selection.group, ...halos)

  function spin(dx, dy) {
    heading += dx
    if (dy) {
      manuallyTilted = true
      targetTilt = clamp(targetTilt + dy, -1.37, 1.38)
    }
  }

  function hitLayer(camera, x, y) {
    if (!picking) return
    raycaster.setFromCamera({ x: (2 * x) / innerWidth - 1, y: 1 - (2 * y) / innerHeight }, camera)
    return raycaster.intersectObject(picking.rotor)[0]?.object.parent.name
  }

  function workshop(g, camera, top, time, dt, xr) {
    const { draft } = g.garage
    const { part, spread, side } = draft
    const aspect = camera.aspect
    const portrait = aspect <= 1
    const target = spread ? 1 : 0
    if (previousDraft !== draft) {
      separation = 0
      tilt = 0.57
      azimuth = heading = 0
      previousPart = null
      previousDraft = draft
    }
    if (part !== previousPart || spread !== lastMenu) {
      targetTilt = spread
        ? part === 'core'
          ? 0.203
          : part === 'tip'
            ? -0.37
            : 0.116
        : part === 'tip'
          ? -0.79
          : 0.62
      highlight = 0
      if (previousPart) heading += 0.38
      manuallyTilted = false
      previousPart = part
      lastMenu = spread
    }
    const step = lowMotion ? 1 : dt
    separation = ease(separation, target, 9, step)
    highlight = ease(highlight, 1, 10, step)
    tilt = ease(tilt, targetTilt, 9, step)
    azimuth = ease(azimuth, heading, 10, step)
    const compact = portrait && innerHeight <= 680
    const height = portrait
      ? Math.min(compact ? 0.248 : 0.281, 0.67 * aspect)
      : Math.min(0.505, aspect * 0.329)
    const size = height * (1 - 0.27 * separation)
    const { pivot, rotor } = top
    // Screen units keep the physical and HTML halves of the bench aligned
    // at every supported aspect ratio, including a scrolled inventory.
    if (xr) {
      pivot.position.set(-2.14, 4.85, 1.32)
      pivot.scale.setScalar(1.53 - 0.22 * separation)
      stand.position.set(-2.14, 2.2, 1.32)
      stand.scale.setScalar(1.48)
    } else {
      if (layout !== g.revision || viewWidth !== innerWidth || viewHeight !== innerHeight) {
        viewWidth = innerWidth
        viewHeight = innerHeight
        layout = g.revision
        const frame = document.querySelector('.displayBase')
        displayX = portrait ? 0.5 : frame ? frame.offsetLeft / innerWidth : 0.26
      }
      const center = portrait ? (compact ? 0.26 : 0.278) : 0.462
      place(camera, pivot, displayX, center, size, 8.6)
      place(camera, stand, displayX, center + height * 0.478, height * 0.794, 8.6)
    }
    stand.rotation.x = xr ? 0 : 0.008
    pivot.position.y += lowMotion ? 0 : 0.021 * Math.sin(time * 1.95)
    pivot.rotation.set(tilt, 0, manuallyTilted ? 0 : -0.045, 'ZXY')
    rotor.rotation.y = azimuth + (lowMotion ? 0 : 0.121 * Math.sin(time * 0.63))
    top.spread(separation)
    picking = top
    if (top.layers[part]) {
      const amount = highlight * separation
      const layer = top.layers[part]
      const enlargement = { core: 0, wheel: 0.063, track: 0.44, tip: 0.94 }[part] * amount
      const centerY = { core: 0, wheel: top.center, track: (top.center + 0.18) * 0.5, tip: 0.178 }[part]
      // Magnify small parts about their own center, keeping the socket
      // alignment exact as the exploded stack closes.
      layer.scale.multiplyScalar(1 + enlargement)
      layer.position.y -= centerY * enlargement
      if (part === 'tip') {
        top.layers.core.position.y += 0.123 * amount
        top.layers.wheel.position.y += 0.162 * amount
        top.layers.track.position.y += 0.158 * amount
        layer.position.y += 0.07 * amount
      }
      if (part === 'track') top.layers.tip.position.y -= amount * 0.07
      if (part === 'core') layer.position.y += 0.078 * amount
      layer.rotation.y = lowMotion ? 0 : Math.exp(-top.age * 16) * 1.22
    }
    const halo = halos[side]
    halo.visible = true
    halo.position.copy(pivot.position)
    halo.position.z -= pivot.scale.x * 1.4
    halo.scale.setScalar(pivot.scale.x * 5)
    halo.material.opacity = 0.46
    halo.material.color.set(colors[draft.kit.color].color)
  }

  function update(g, camera, tops, time, dt, xr) {
    const draft = g.garage.draft
    stand.visible = !!draft
    picking = null
    const result = g.phase === 'result'
    const side = draft?.side ?? (result ? (g.battle.result.winner ?? 0) : 0)
    const single = !!draft || result || g.mode === 'solo'
    halos.forEach((sprite) => (sprite.visible = false))
    for (let i = 0; i < 2; i++) {
      const top = tops[i]
      const { pivot, rotor } = top
      pivot.visible = !single || side === i
      if (!pivot.visible) continue
      if (draft) {
        workshop(g, camera, top, time, dt, xr)
        continue
      }
      const dir = i ? 1 : -1
      const aspect = camera.aspect
      const stacked = aspect <= 1 && !single
      const u = single ? 0.5 : stacked ? 0.5 + 0.241 * dir : 0.5 + 0.228 * dir
      const y = stacked ? 0.46 + 0.16 * dir : result ? 0.487 : 0.455
      const size = stacked
        ? Math.min(0.35, 0.449 * aspect)
        : single
          ? Math.min(result ? 0.505 : 0.53, 0.84 * aspect)
          : Math.min(0.5, aspect * 0.314)
      if (xr) {
        pivot.position.set(single ? 0 : dir * 2.04, 3.62, 1.25)
        pivot.scale.setScalar(single ? 1.74 : 1.45)
      } else place(camera, pivot, u, y, size, 8.6)
      const t = lowMotion ? 0 : time * 1.68 + i * 0.58
      const swing = lowMotion ? 0 : Math.sin(t)
      const slide = lowMotion ? 0 : Math.exp(-top.age * 13)
      if (xr) pivot.position.y -= 0.19 * slide
      else pivot.position.x += slide * dir * 0.43
      pivot.position.y += 0.032 * swing
      pivot.scale.multiplyScalar(1 - slide * 0.09)
      pivot.rotation.set(
        (stacked ? 0.65 : 0.555) + 0.025 * swing,
        0,
        dir * (single ? 0.235 : 0.4) + 0.025 * swing,
        'ZXY',
      )
      rotor.rotation.y = lowMotion ? 0 : 0.076 * Math.sin(t * 0.61) + slide * 1.84 * dir
      top.spread(0)
      const halo = halos[i]
      halo.visible = true
      halo.position.copy(pivot.position)
      halo.position.z -= pivot.scale.x * 1.12
      halo.scale.setScalar(pivot.scale.x * 4.35)
      halo.material.opacity = 0.52 + 0.05 * swing
      halo.material.color.set(i ? 0xfc253f : 0x0366ff)
    }
  }
  function hide() {
    picking = null
    stand.visible = false
    halos.forEach((sprite) => (sprite.visible = false))
  }
  return {
    update,
    hide,
    spin,
    hitLayer,
    get separation() {
      return separation
    },
    align(time) {
      selection.align(picking, previousPart, separation * highlight, lowMotion ? 0 : time)
    },
  }
}
