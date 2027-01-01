import * as T from 'three'
import { mounts, clamp } from './layout.js'
import { brothSurface, brothInPot, coolOil, eggStage, SET } from './cooking.js'

const turn = Math.PI * 2
const rise = (value, low, high) => clamp((value - low) / (high - low), 0, 1)

// The cooker never has more than one dish on the heat. Share the surface
// and vapor pools between lessons, with fixed bounds for moving instances.
function instances(root, name, geometry, material, count, radius) {
  const mesh = new T.InstancedMesh(geometry, material, count)
  mesh.name = name
  mesh.visible = false
  mesh.boundingSphere = new T.Sphere(new T.Vector3(), radius)
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  root.add(mesh)
  return mesh
}

function burner(root, id) {
  // A bright inner cone blending into a much fainter blue outer flame.
  // Each profile starts at the gas ring. Leave gaps for the six grate arms.
  const jet = new T.CylinderGeometry(1, 1, 1, 6, 4, true)
  const pos = jet.attributes.position
  const color = new T.BufferAttribute(new Float32Array(4 * pos.count), 4)
  const profile = [
    [0.005, 0x163dff, 0.56],
    [0.007, 0x65d9ff, 0.95],
    [0.005, 0x237aff, 0.71],
    [0.003, 0x183dff, 0.44],
    [0.0003, 0x4765ff, 0],
  ]
  const rgb = new T.Color()
  for (let i = 0; i < pos.count; i++) {
    const h = pos.getY(i) + 0.5
    const [r, tint, alpha] = profile[h * 4]
    rgb.set(tint)
    pos.setXYZ(i, pos.getX(i) * r, h, pos.getZ(i) * r + 0.003 * Math.sin(h * Math.PI))
    color.setXYZW(i, rgb.r, rgb.g, rgb.b, alpha)
  }
  jet.setAttribute('color', color)
  const material = new T.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    blending: T.AdditiveBlending,
    toneMapped: false,
    depthWrite: false,
  })
  const flames = instances(root, id + ' flame', jet, material, 30, 0.18)
  // Both front rings share a centerline. The stockpot sits a little aft.
  flames.position.set(mounts[id].x, 0.952, mounts.pan.z)
  const matrix = new T.Matrix4()
  return (level, t) => {
    flames.visible = level > 0
    if (!flames.visible) return
    material.opacity = 0.57 + level * 0.12
    for (let i = 0; i < flames.count; i++) {
      const a = ((i + Math.floor(i / 5) + 1) * turn) / 36
      const x = Math.sin(a),
        z = Math.cos(a)
      const flicker = 1 + 0.062 * Math.sin(t * 23 + i * 9) + 0.036 * Math.sin(t * 37 + a * 3)
      const reach = (0.017 + 0.008 * level) * flicker
      const height = (0.009 + 0.009 * level) * flicker
      // Shear just the tips outwards as the gas pressure increases.
      matrix.set(z, x * reach, x, x * 0.122, 0, height, 0, 0, -x, z * reach, z, z * 0.122, 0, 0, 0, 1)
      flames.setMatrixAt(i, matrix)
    }
    flames.instanceMatrix.needsUpdate = true
  }
}

// Two soft, curling strands. Bake their density once so even the largest
// wisp only needs a single filtered texture sample in each eye.
function mistMap() {
  const n = 64
  const pixels = new Uint8Array(n * n * 4).fill(255)
  for (let j = 0; j < n; j++) {
    const y = (2 * j) / (n - 1) - 1
    const bend = 0.19 * Math.sin(5 * y) + 0.07 * Math.cos(9 * y)
    for (let i = 0; i < n; i++) {
      const x = (2 * i) / (n - 1) - 1
      const edge = Math.max(0, 1 - x * x - y * y)
      const core = Math.exp(-13 * (x - bend) ** 2)
      const curl = Math.exp(-21 * (x + 0.3 + bend) ** 2)
      pixels[(j * n + i) * 4 + 3] = 255 * edge ** 1.6 * (0.22 + 0.52 * core + 0.25 * curl)
    }
  }
  const map = new T.DataTexture(pixels, n, n)
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  return map
}

function vapor(root, frame) {
  const geo = new T.PlaneGeometry()
  const tint = new T.InstancedBufferAttribute(new Float32Array(14 * 4), 4).setUsage(T.DynamicDrawUsage)
  geo.setAttribute('color', tint)
  const material = new T.MeshBasicMaterial({
    map: mistMap(),
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    vertexColors: true,
  })
  const mist = instances(root, 'Steam and smoke', geo, material, tint.count, 0.84)
  mist.boundingSphere.center.y = 0.18
  const facing = new T.Quaternion()
  const puff = new T.Object3D()
  const steam = new T.Color(0xfffdf4),
    soot = new T.Color(0x463c35),
    rgb = new T.Color()
  let opened = null,
    trapped = false
  return (vessel, y, water, smoke, baking, open, t, camera, reduced) => {
    mist.visible = vessel.visible && (water > 0.015 || smoke > 0.015)
    if (!mist.visible || !baking || !open) opened = null
    else if (trapped) opened = t
    trapped = mist.visible && baking && !open
    if (!mist.visible) return
    mist.position.copy(vessel.position)
    facing.setFromRotationMatrix(camera.matrixWorld)
    mist.count = reduced ? 8 : tint.count
    for (let i = 0; i < mist.count; i++) {
      const speed = 0.54 + 0.12 * Math.sin(i * 13)
      const p = (t * speed + i * 0.382) % 1
      // Advect just the wisps already in the cavity when the door opened.
      const vent = opened === null ? 0 : rise(t - opened, 0, 0.52) * rise(p / speed - (t - opened), 0, 0.35)
      const a = i * 2.4
      const r = 0.045 + 0.045 * Math.sin(i * 17) ** 2
      puff.position
        .set(Math.sin(a) * r, y, Math.cos(a) * r)
        .applyMatrix4(frame)
        .applyQuaternion(vessel.quaternion)
      // The source tilts with a lifted vessel, buoyancy always points up.
      puff.position.x += p * (0.046 * Math.sin(t * 2.1 + i * 7) + 0.031 * p)
      puff.position.z += p * (0.031 * Math.sin(t * 1.2 + i) + 0.46 * vent)
      puff.position.y += p * (baking ? 0.235 : 0.24 + water * 0.129 + smoke * 0.134)
      const size = 0.049 + p * (0.118 + 0.049 * smoke + 0.054 * vent)
      puff.scale.set(size, size * (baking ? 1.27 : 1.69), 1)
      puff.quaternion.copy(facing)
      puff.rotateZ(0.37 * Math.sin(t * 0.84 + i))
      puff.updateMatrix()
      mist.setMatrixAt(i, puff.matrix)
      const char = smoke * (0.75 + 0.25 * Math.sin(5 * i))
      rgb.copy(steam).lerp(soot, rise(char, 0, 0.24))
      const opacity = Math.min(0.45, 0.21 * water * (1 + vent) + 0.42 * char)
      tint.setXYZW(i, rgb.r, rgb.g, rgb.b, opacity * Math.sin(Math.PI * p))
    }
    tint.needsUpdate = true
    mist.instanceMatrix.needsUpdate = true
  }
}

// Droplets, foam and condensation use the same small, reflective mesh.
// Their coordinates are local to the cookware, even when it's in a hand.
function surface(root, frame) {
  const beads = instances(
    root,
    'Cooking surface',
    new T.SphereGeometry(1, 7, 5),
    new T.MeshStandardMaterial({ roughness: 0.14, opacity: 0.56, transparent: true, depthWrite: false }),
    64,
    0.23,
  )
  beads.instanceColor = new T.InstancedBufferAttribute(new Float32Array(beads.count * 3), 3).setUsage(
    T.DynamicDrawUsage,
  )
  const dummy = new T.Object3D(),
    tint = new T.Color()
  const water = new T.Color(0xfffafa),
    brown = new T.Color(0x8f400d)
  const up = new T.Vector3(),
    inverse = new T.Quaternion()
  function bead(x, y, z, w, h, d, color, lift = 0, wall = false) {
    dummy.position.set(x, y, z)
    dummy.scale.set(w, h, d)
    dummy.updateMatrix()
    if (!wall) dummy.matrix.premultiply(frame)
    if (lift) {
      dummy.position.setFromMatrixPosition(dummy.matrix).addScaledVector(up, lift)
      dummy.matrix.setPosition(dummy.position)
    }
    beads.setColorAt(beads.count, color)
    beads.setMatrixAt(beads.count++, dummy.matrix)
  }
  return (vessel, y, { bubbles, broth, rolling, oil, splutter, toasted, radius }, t, reduced) => {
    beads.count = 0
    beads.visible = vessel.visible && (bubbles > 0.01 || oil > 0.01)
    if (!beads.visible) return
    beads.position.copy(vessel.position)
    beads.quaternion.copy(vessel.quaternion)
    tint.set(broth ? 0xffc089 : 0xffebae).lerp(brown, toasted)

    // Oil shimmers before the meat or onions go in. No boiling water yet.
    if (oil > 0) {
      for (let i = 0; i < 7; i++) {
        const a = i * 2.4,
          r = 0.025 + 0.007 * i
        const shift = Math.sin(t * 3.7 + i * 7)
        dummy.rotation.y = a + 0.26 * shift
        bead(Math.sin(a) * r, y, Math.cos(a) * r, (0.014 + 0.007 * shift) * oil, 0.00047, 0.0016, tint)
      }
      dummy.rotation.y = 0
    }

    // A simmer nucleates around the wall. At a rolling boil, larger
    // bubbles break across the whole surface and collapse quickly.
    const count = Math.round(bubbles * (broth ? 14 + 28 * rolling : 22) * (reduced ? 0.58 : 1))
    for (let i = 0; i < count; i++) {
      const age = (t * (1.82 + 0.72 * Math.sin(i * 17)) + i * 0.618) % 1
      const a = i * 2.4 + age * 0.084
      const depth = Math.sin(i * 5 + t * 0.018) ** 2
      const r = broth ? 0.113 - depth * (0.032 + 0.076 * rolling) : radius * (0.94 - 0.34 * depth)
      const size = (broth ? 0.0054 + 0.004 * rolling : 0.0041) * (0.68 + 0.32 * Math.cos(i * 7) ** 2)
      const s = size * Math.min(age * 3, 0.7 + 0.36 * age, (1 - age) * 11)
      if (s > 0.0002) bead(Math.sin(a) * r, y, Math.cos(a) * r, s, s * 0.82, s, tint)
    }
    // Sparse arcs in real seconds, regardless of the kitchen clock speed.
    if (t > 0 && splutter > 0) {
      up.set(0, 1, 0).applyQuaternion(inverse.copy(vessel.quaternion).invert())
      for (let i = 0; i < Math.floor((reduced ? 5 : 9) * splutter); i++) {
        const age = (t + i * 0.417) % (0.73 + 0.054 * i)
        const flight = (0.115 + (i % 4) * 0.027) * (0.67 + 0.33 * splutter)
        if (age >= flight) continue
        const a = i * 2.4,
          r = radius * (0.72 + 1.37 * age)
        const h = 4.905 * age * (flight - age)
        bead(Math.sin(a) * r, y, Math.cos(a) * r, 0.00175, 0.0025, 0.00175, tint, h)
      }
    }
    if (broth) {
      // Just inside the exposed steel, above the current waterline.
      for (let i = 0; i < (reduced ? 7 : 13); i++) {
        const h = 0.101 + 0.062 * ((i * 0.618) % 1)
        if (h < y + 0.005) continue
        const a = i * 2.4,
          r = 0.124 + 0.011 * ((h - 0.025) / 0.14)
        const s = (0.0013 + 0.0005 * (i % 3)) * bubbles
        bead(Math.sin(a) * r, h, Math.cos(a) * r, s, s * 1.48, s, water, 0, true)
      }
    }
    beads.visible = beads.count > 0
    if (beads.visible) {
      beads.instanceMatrix.needsUpdate = true
      beads.instanceColor.needsUpdate = true
    }
  }
}

export function heatEffects(root, g, content) {
  const left = burner(root, 'pan'),
    right = burner(root, 'pot')
  const frame = new T.Matrix4(),
    tilt = new T.Matrix4()
  const mist = vapor(root, frame),
    liquid = surface(root, frame)
  return (seconds, items, camera) => {
    const c = g.cook,
      d = c.degrees
    const t = g.motion ? seconds : 0
    const reduced = !g.motion || camera.isArrayCamera
    left(c.heat.left, t)
    right(c.heat.right, t)
    const pot = g.id === 'soup',
      steak = g.id === 'steak',
      fish = g.id === 'salmon'
    const inPan =
      !c.plate.main &&
      ((steak && g.loc('steak') === 'pan' && !g.load.tongs) ||
        (g.id === 'eggs' && g.loc('butter') === 'pan' && !g.load.spatula))
    const inPot = pot && g.loc('onion') === 'pot'
    const broth = inPot && c.stock && brothInPot(c) > 0.06
    const panPower = inPan ? clamp((d.pan - 58) / 118, 0, 0.99) : 0
    const potPower = inPot
      ? clamp((d.pot - (broth ? 82 : 66)) / (broth ? 20 : 98), 0, broth ? 0.99 : 0.54)
      : 0
    const vessel = pot ? items.pot : fish ? items.sheet : items.pan
    const baking = fish && g.loc('sheet') === 'oven'
    const eggs = g.id === 'eggs' && g.loc('eggs') === 'pan'
    const tomato = pot && g.loc('tomato') === 'pot'
    let water = 0,
      smoke = c.smoke,
      y = pot ? 0.0195 : 0.0203,
      radius = 0.106
    let bubbles = 0,
      rolling = 0,
      splutter = 0,
      oil = 0
    if (fish) {
      y = 0.068
      if (g.loc('salmon') === 'sheet' && !c.plate.main && g.load.spatula !== 'salmon') {
        water = 0.6 * rise(d.sheet, 64, 174) * (1 - 0.76 * rise(c.dry, 0, 200))
      } else smoke = 0
    } else if (inPot && c.stock) {
      y = brothSurface(c, c.plate.soup + (g.load.ladle ? 1 : 0))
      const wet = y > 0.027 ? rise(brothInPot(c), 0.06, 0.24) : 0
      water = rise(d.pot, 74, 100) * wet
      bubbles = rise(d.pot, 85, 96) * wet
      rolling = rise(d.pot, 98, 99.4)
      splutter = rolling * wet * 0.52
    } else if (inPot) {
      if (tomato) {
        const stage = Math.min(4, Math.floor(c.tomato / 45))
        y = c.drying >= 315 ? 0.0295 : 0.0245 + 0.004 * stage
        radius = 0.052 + 0.015 * stage
      }
      const wet = 1 - 0.72 * (tomato ? rise(c.drying, 140, 385) : rise(c.onion, 160, 421))
      water = potPower * (tomato ? 1.23 : 0.68) * wet
      bubbles = rise(d.pot, 88, tomato ? 101 : 150) * (tomato ? 0.8 : 0.51) * wet
      splutter = bubbles * 0.69
    } else if (inPan) {
      const foam = rise(c.foam, 0.66, 1) * (1 - 0.78 * rise(c.hotButter, 205, 340))
      if (steak) {
        // A fresh face flashes off moisture on contact. Returning to a
        // browned side cannot restore the water already driven off.
        const wet = (1 - 0.69 * rise(c.sear[c.face], 5, 95)) * (1 - rise(c.dry, 0, 110))
        const fresh = rise(c.surfaceWater[c.face], 0, 1.5)
        const baste = rise(c.basting, 0, 40)
        water = panPower * Math.min(1, 0.52 * wet + 0.38 * fresh + 0.34 * foam + 0.25 * baste)
        bubbles = rise(d.pan, 70, 116) * Math.max(0.74 * wet, foam)
        splutter = rise(d.pan, 98, 184) * Math.min(1, 0.8 * wet + 0.3 * fresh + 0.2 * foam)
      } else {
        if (eggs) {
          const stage = eggStage(c) / 9
          y = 0.029 - 0.009 * stage
          radius = 0.117 - 0.052 * stage * stage
        } else {
          y = 0.0205
          radius = 0.026 + 0.071 * c.foam
        }
        const wet = eggs ? 1 - rise(c.eggPeak, 42, SET) : foam
        const contact = eggs ? c.eggFloor : c.butterTemp
        water = rise(contact, 64, 108) * (0.17 + 0.28 * wet) * (1 - rise(c.dry, 0, 110))
        bubbles = rise(contact, 58, 97) * wet
        splutter = rise(d.pan, 98, 184) * wet
      }
    } else if (c.oil && ((steak && g.loc('steak') !== 'pan') || (pot && g.loc('onion') !== 'pot'))) {
      oil = pot ? rise(d.pot, 88, 152) : rise(d.pan, 120, 181)
      if (steak && coolOil(c)) smoke = Math.max(smoke, 0.25)
    }
    const toasted = rise(c.burn, 2, 57)
    bubbles *= 1 - 0.82 * smoke
    // stirredContents rotates the food inside its parent and tilts the
    // current dish around the free surface. Follow both, leaving drops
    // on the steel in the original vessel coordinates.
    const contents = pot ? content?.pot : content?.pan
    const stage = contents?.children[0]
    if (!fish && stage && (inPot || inPan || oil)) {
      frame.compose(contents.position, contents.quaternion, contents.scale)
      frame.multiply(tilt.compose(stage.position, stage.quaternion, stage.scale))
    } else frame.identity()
    liquid(vessel, y, { bubbles, broth, rolling, splutter, toasted, oil, radius }, t, reduced)
    mist(vessel, y, water, smoke, baking, g.open.oven, t, camera, reduced)
    return {
      panPower: Math.min(1, panPower + (broth ? 0 : potPower) + c.smoke * 0.52),
      potPower: broth ? potPower : 0,
    }
  }
}
