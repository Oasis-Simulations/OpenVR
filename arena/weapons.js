import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Parts are dimensioned in millimetres. Side profiles use [forward, up], with
// forward along the controller's -Z axis. Negative colours indicate lit inlays.
const black = 0x111923, rubber = 0x202935, iron = 0x384552, steel = 0x63717d
const bone = 0x908879, ash = 0x626261, orange = 0xb75728, brass = 0xffaf49
const mint = -0x70dbc2, amber = -0xe6a33d, ice = -0xb4f7ff
const point = ([x, y, f]) => new THREE.Vector3(x, y, -f)

// Each moving assembly costs a single shaded draw plus one for any lights.
function assembly(parent) {
  const pieces = [[], []]
  function add(geometry, tint, x = 0, y = 0, forward = 0) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry
    g.deleteAttribute('uv')
    g.translate(x, y, -forward)
    const color = new THREE.Color(Math.abs(tint))
    const colors = new Float32Array(g.attributes.position.count * 3)
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i)
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    pieces[Number(tint < 0)].push(g)
  }

  function plate(tint, width, outline, bevel = 0, x = 0) {
    const shape = new THREE.Shape(outline.map(([f, y]) => new THREE.Vector2(f, y)))
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: width, bevelEnabled: bevel > 0, bevelThickness: bevel,
      bevelSize: bevel, bevelSegments: 1,
    })
    g.translate(0, 0, -width / 2).rotateY(Math.PI / 2)
    add(g, tint, x)
  }

  function box(tint, x, y, f, width, height, length, bevel = 0) {
    add(bevel ? new RoundedBoxGeometry(width, height, length, 1, bevel)
      : new THREE.BoxGeometry(width, height, length), tint, x, y, f)
  }

  function tube(tint, from, to, startRadius, endRadius = startRadius, sides = 12) {
    const a = point(from), b = point(to)
    const axis = b.clone().sub(a)
    const g = new THREE.CylinderGeometry(endRadius, startRadius, axis.length(), sides)
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize()))
    g.translate(...a.lerp(b, .5).toArray())
    add(g, tint)
  }

  function barrel(tint, from, to, radius, y = 55) {
    tube(tint, [0, y, from], [0, y, to], radius, radius, 16)
  }

  function bolt(x, y, f, radius = 4) {
    const s = Math.sign(x)
    tube(steel, [x - s, y, f], [x + s, y, f], radius, radius, 8)
    tube(black, [x + s, y, f], [x + 1.4 * s, y, f], radius * .54, radius * .54, 6)
  }

  function finish() {
    pieces.forEach((parts, i) => {
      if (!parts.length) return
      const g = mergeGeometries(parts)
      g.scale(.001, .001, .001)
      const material = i
        ? new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })
        : new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x383f4a, shininess: 26 })
      parent.add(new THREE.Mesh(g, material))
    })
  }
  return { plate, box, tube, barrel, bolt, finish }
}

function grip({ plate, box, bolt }, pistol) {
  const top = pistol ? 22 : 26
  plate(black, 29, [[-50, top], [1, top], [-27, -93], [-72, -93], [-49, -16]], 3)
  plate(rubber, 32, [[-46, 1], [-11, 1], [-33, -86], [-66, -86]], 2)
  plate(iron, 35, [[-73, -93], [-26, -93], [-25, -101], [-77, -101]], 2)
  for (const s of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const f = -50 + i * 2.2, y = -74 + i * 10
      plate(black, 1, [[f - 9, y], [f + 14, y + 4], [f + 15, y + 7], [f - 8, y + 3]], 0, s * 18)
    }
    bolt(18 * s, -82, -49, 3)
  }
  // Open guard and curved trigger.
  plate(iron, 19, [[-8, -16], [24, -16], [35, -6], [35, 16], [29, 16], [29, -4], [22, -10], [-8, -10]], 1)
  plate(steel, 8, [[-3, 18], [7, 18], [2, 3], [6, -5], [-2, -1]], 1)
  box(iron, 0, 20, -9, 39, 14, 95, 3)
}

function magazine({ plate }, heavy) {
  plate(black, 29, heavy
    ? [[43, 10], [101, 10], [112, -70], [150, -137], [94, -160], [61, -89]]
    : [[46, 10], [103, 10], [106, -55], [120, -121], [60, -127], [51, -63]], 3)
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const f = 54 + 16 * i
      plate(iron, 2, heavy
        ? [[f, -24], [f + 8, -24], [f + 18, -78], [f + 44, -129], [f + 37, -133], [f + 10, -81]]
        : [[f, -17], [f + 8, -17], [f + 10, -57], [f + 20, -107], [f + 12, -108], [f + 2, -58]], 0, 18 * s)
    }
  }
  plate(heavy ? orange : steel, 36, heavy
    ? [[89, -152], [148, -130], [153, -139], [94, -161]]
    : [[58, -117], [120, -110], [122, -122], [60, -129]], 1)
}

function wraith(a) {
  const { plate, box, barrel, bolt } = a
  // Skeleton stock, cheek rest and heel pad.
  plate(iron, 29, [[-247, 66], [-56, 66], [-56, 34], [-190, 34], [-228, -40], [-248, -40]], 4)
  plate(black, 36, [[-259, 65], [-243, 65], [-237, -43], [-255, -45]], 3)
  plate(bone, 39, [[-238, 66], [-134, 66], [-105, 42], [-206, 42], [-235, 3]], 3)
  plate(rubber, 45, [[-237, 72], [-142, 72], [-132, 61], [-226, 61], [-237, 54]], 2)
  box(black, 0, 50, -89, 43, 46, 23, 4)
  box(mint, 0, 50, -83, 44, 47, 4, 1)
  box(iron, 0, 48, -92, 46, 26, 10, 2)
  box(black, 0, 70, -116, 23, 4, 27, 1)
  for (let i = 0; i < 3; i++) box(steel, 0, 73, -107 - 8 * i, 15, 2, 4)

  // Lower receiver, modular ceramic shell and shrouded barrel.
  plate(rubber, 42, [[-77, 66], [153, 66], [138, 10], [113, 6], [103, -10], [41, -10], [33, 13], [-49, 13], [-77, 29]], 3)
  plate(iron, 47, [[-68, 69], [322, 69], [331, 47], [316, 26], [141, 26], [129, 18], [-46, 18], [-68, 36]], 3)
  box(black, 0, 21, 231, 44, 17, 178, 5)
  for (let i = 0; i < 9; i++) box(iron, 0, 16, 166 + 16 * i, 47, 8, 8, 1)
  plate(bone, 52, [[-70, 65], [-59, 79], [89, 79], [107, 66], [103, 54], [18, 54], [5, 33], [-47, 33], [-70, 47]], 3)
  plate(bone, 52, [[99, 79], [314, 79], [329, 61], [312, 30], [260, 30], [242, 47], [125, 47]], 3)
  plate(ash, 51, [[40, 15], [60, 37], [123, 37], [134, 25], [111, 15], [105, 0], [44, 0]], 2)
  box(iron, 0, 53, 331, 54, 52, 14, 6)
  barrel(black, 332, 391, 15)
  barrel(steel, 347, 371, 17)
  barrel(black, 378, 535, 23)
  barrel(iron, 391, 513, 24)
  barrel(mint, 387, 391, 24)
  barrel(steel, 514, 518, 24)
  barrel(iron, 532, 536, 20)
  barrel(black, 535, 537, 11)
  for (let i = 0; i < 6; i++) barrel(rubber, 400 + 6 * i, 403 + 6 * i, 25)

  // Inset charging channel, segmented cooling vents, registration marks.
  for (const s of [-1, 1]) {
    const x = s * 29
    plate(black, 2, [[-46, 62], [-38, 70], [77, 70], [86, 61], [4, 61], [-5, 47], [-46, 47]], 1, x)
    box(steel, x, 65, 48, 6, 6, 50)
    box(mint, x, 53, -25, 6, 4, 32)
    for (let i = 0; i < 3; i++) {
      const f = 139 + i * 44
      plate(rubber, 3, [[f, 70], [f + 30, 70], [f + 39, 56], [f + 9, 56]], 0, x)
    }
    for (let i = 0; i < 3; i++) {
      const f = 43 + 8 * i
      plate(mint, 2, [[f, 23], [f + 6, 33], [f + 10, 33], [f + 4, 23]], 0, 28 * s)
    }
    plate(black, 1, [[263, 70], [303, 70], [287, 42]], 0, x)
    plate(mint, 2, [[273, 66], [295, 66], [287, 53]], 0, x)
    bolt(x, 57, -58)
    bolt(x, 48, -3, 3)
    bolt(x, 66, 120)
    bolt(x, 57, 311)
    bolt(28 * s, 24, 99)
    bolt(23 * s, 12, -226)
    plate(iron, 2, [[-229, 54], [-152, 54], [-140, 48], [-219, 48]], 0, 23 * s)
    box(black, 31 * s, 29, -16, 16, 8, 23, 2)
    box(steel, 37 * s, 29, -16, 6, 9, 18, 1)
  }
  // Recessed top rail, protected rear notch and illuminated front blade.
  box(black, 0, 82, 124, 32, 8, 350, 2)
  for (let i = 0; i < 22; i++) box(iron, 0, 87, -38 + 15 * i, 30, 5, 9, 1)
  box(iron, 0, 91, -23, 48, 16, 67, 4)
  box(black, 0, 93, -57, 34, 10, 4, 1)
  box(mint, 0, 93, -60, 20, 3, 2.5)
  for (const s of [-1, 1]) {
    plate(rubber, 11, [[-54, 92], [-43, 117], [-27, 117], [-8, 91]], 2, 16 * s)
    box(mint, 16 * s, 106, -49, 7, 4, 6, 1)
    box(bone, 15 * s, 95, 301, 6, 24, 17, 2)
  }
  box(black, 0, 94, 301, 8, 23, 9, 2)
  box(mint, 0, 106, 301, 6, 7, 6)
}

function riot(a) {
  const { plate, box, barrel, tube, bolt } = a
  barrel(black, -255, -40, 19, 46)
  barrel(steel, -182, -66, 20, 46)
  plate(rubber, 39, [[-259, 65], [-149, 65], [-149, 34], [-228, -46], [-259, -46]], 3)
  plate(iron, 44, [[-252, 60], [-162, 60], [-162, 37], [-238, -29], [-252, -29]], 2)
  plate(black, 42, [[-272, 68], [-260, 68], [-258, -50], [-274, -50]], 2)
  box(orange, 0, 65, -202, 49, 14, 105, 3)
  box(rubber, 0, 54, -65, 49, 46, 33, 4)
  barrel(black, -108, -78, 24, 46)
  barrel(orange, -98, -89, 25, 46)
  for (let i = 0; i < 3; i++) barrel(iron, -143 + 11 * i, -137 + 11 * i, 21, 46)
  plate(iron, 47, [[-61, 66], [-33, 79], [129, 79], [155, 61], [133, 17], [107, 16], [103, -15], [39, -15], [35, 17], [-50, 17]], 3)
  plate(black, 51, [[-62, 55], [-35, 81], [124, 81], [152, 61], [143, 49], [-62, 49]], 3)
  plate(orange, 57, [[-59, 55], [-34, 82], [-22, 82], [-39, 49], [-59, 49]], 2)
  plate(orange, 55, [[112, 82], [127, 82], [153, 67], [153, 28], [137, 18], [115, 18], [129, 53]], 3)
  plate(rubber, 48, [[147, 70], [323, 70], [332, 36], [291, 11], [154, 11]], 3)
  plate(iron, 56, [[166, 42], [315, 42], [299, 18], [161, 18]], 2)
  barrel(iron, 312, 468, 14)
  barrel(black, 323, 407, 10, 78)
  barrel(steel, 341, 398, 11, 78)
  barrel(rubber, 450, 517, 22)
  barrel(black, 512, 520, 18)
  barrel(steel, 445, 455, 19)
  barrel(orange, 459, 465, 23)
  barrel(black, 519, 521, 10)
  plate(black, 31, [[390, 41], [419, 41], [414, 91], [396, 98]], 2)
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) box(black, 21 * s, 55, 474 + 10 * i, 3, 18, 6)
    for (let i = 0; i < 7; i++) {
      const f = 162 + 22 * i
      plate(black, 4, [[f, 65], [f + 15, 65], [f + 19, 50], [f + 4, 50]], 0, s * 28)
      box(rubber, s * 30, 30, f + 4, 4, 17, 6)
    }
    plate(orange, 4, [[40, 3], [113, 3], [110, -13], [42, -13]], 1, 26 * s)
    plate(rubber, 3, [[-30, 61], [-20, 74], [77, 74], [80, 58], [-30, 58]], 1, s * 29)
    box(steel, s * 31, 66, 54, 4, 10, 40, 1)
    box(black, s * 41, 62, 23, 23, 11, 16, 3)
    box(orange, s * 51, 62, 23, 7, 13, 19, 2)
    box(black, s * 27, 30, 16, 4, 12, 60, 2)
    box(amber, s * 30, 30, 23, 2, 4, 33)
    for (let i = 0; i < 3; i++) {
      const f = 67 + i * 12
      plate(brass, 2, [[f, 21], [f + 5, 21], [f + 12, 42], [f + 7, 42]], 0, s * 27)
    }
    bolt(27 * s, 31, -35, 6)
    bolt(29 * s, 65, 97)
    bolt(28 * s, 58, 315)
    bolt(23 * s, 42, -218)
  }
  box(iron, 0, 81, 133, 30, 13, 334, 3)
  for (let i = 0; i < 19; i++) box(rubber, 0, 89, -18 + 17 * i, 34, 6, 11, 1)
  box(rubber, 0, 96, 6, 48, 17, 73, 4)
  box(orange, 0, 96, -29, 34, 9, 6, 2)
  for (const s of [-1, 1]) {
    box(iron, 17 * s, 113, -8, 15, 28, 29, 3)
    box(amber, 16 * s, 117, -23, 7, 5, 3)
    tube(rubber, [s * 13, 93, 405], [s * 19, 120, 405], 4)
  }
  box(iron, 0, 105, 405, 6, 26, 9)
  box(amber, 0, 119, 405, 6, 6, 6)
}

function jackal({ plate, box, barrel, bolt }) {
  plate(black, 38, [[-76, 46], [158, 46], [147, 8], [27, 8], [18, 15], [-50, 15], [-78, 25]], 3)
  plate(steel, 43, [[-79, 39], [165, 39], [173, 52], [160, 67], [-52, 67], [-79, 54]], 2)
  plate(0xdce7ee, 46, [[-77, 33], [161, 33], [166, 54], [151, 64], [53, 64], [42, 54], [-7, 54], [-18, 64], [-63, 64], [-77, 51]], 3)
  plate(iron, 39, [[-85, 33], [-73, 33], [-73, 50], [-62, 60], [-75, 60], [-85, 53]], 2)
  barrel(rubber, 168, 184, 16, 45)
  barrel(brass, 174, 179, 17, 45)
  barrel(black, 183, 185, 10, 45)
  box(iron, 0, 10, 115, 37, 10, 81, 2)
  for (let i = 0; i < 5; i++) box(rubber, 0, 6, 84 + i * 15, 39, 9, 8)
  box(black, 0, 70, -43, 46, 11, 36, 3)
  box(black, 0, 43, -88, 31, 19, 5, 2)
  box(steel, 0, 43, -91, 24, 14, 3, 1)
  box(black, 0, 43, -93, 16, 6, 2)
  box(amber, 0, 43, -94, 11, 3, 1)
  box(black, 0, 72, 141, 10, 17, 20, 1)
  box(ice, 0, 78, 131, 6, 6, 4)
  box(brass, 0, 66, 16, 32, 7, 49, 2)
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const f = -68 + 10 * i
      plate(iron, 2, [[f, 38], [f + 5, 38], [f + 16, 60], [f + 11, 60]], 0, 26 * s)
    }
    plate(rubber, 2, [[69, 58], [139, 58], [146, 44], [77, 44]], 0, 26 * s)
    for (let i = 0; i < 3; i++) {
      const f = 79 + i * 20
      plate(brass, 2, [[f, 55], [f + 11, 55], [f + 16, 47], [f + 5, 47]], 0, 27 * s)
    }
    box(iron, 15 * s, 76, -47, 12, 15, 24, 2)
    box(ice, 15 * s, 78, -60, 6, 4, 3)
    box(steel, 22 * s, 23, -6, 9, 9, 44, 2)
    box(brass, 25 * s, 25, -26, 10, 13, 24, 3)
    bolt(26 * s, 44, 10)
    bolt(23 * s, 21, 52)
  }
}

function sleeve({ tube }, wrist, elbow) {
  const at = t => wrist.map((value, i) => value + (elbow[i] - value) * t)
  tube(black, wrist, elbow, 32, 53)
  tube(iron, at(.24), at(.87), 40, 55, 9)
  tube(rubber, at(.27), at(.82), 42, 54, 9)
  tube(0x4b6171, at(.32), at(.42), 45, 48, 9)
  tube(black, at(.05), at(.28), 38, 43)
  tube(0xc66b30, at(.09), at(.14), 40, 41)
  tube(brass, at(.11), at(.135), 41, 42)
  tube(steel, at(.21), at(.235), 42, 43)
}

function triggerHand(a) {
  const { box, tube } = a
  sleeve(a, [24, -68, -89], [148, -190, -280])
  box(rubber, 22, -52, -48, 51, 78, 85, 22)
  box(iron, 45, -52, -54, 14, 56, 47, 7)
  box(black, 51, -52, -54, 8, 43, 34, 4)
  tube(rubber, [12, -46, -68], [-20, -22, -57], 24, 19)
  box(rubber, -16, -22, -61, 43, 45, 47, 20)
  tube(rubber, [-20, -23, -58], [-26, -8, -24], 18, 12)
  box(iron, -37, -15, -40, 9, 19, 27, 4)
  box(rubber, -26, -8, -24, 25, 26, 31, 11)
  // Index finger curls into the guard. Remaining fingers wrap the grip.
  tube(rubber, [35, -27, -26], [30, -3, 12], 12, 10)
  box(black, 17, 1, 13, 42, 17, 20, 8)
  for (let i = 0; i < 3; i++) {
    const y = -29 - i * 22, f = -7 - i * 5
    box(black, 7, y, f, 64, 23, 25, 11)
    box(iron, 31, y, f - 5, 25, 18, 26, 8)
    box(rubber, -16, y, f - 3, 24, 20, 31, 9)
  }
}

function supportHand(a, pistol) {
  const { box, tube } = a
  if (pistol) {
    sleeve(a, [-48, -95, -49], [-234, -198, -249])
    box(black, -38, -67, -36, 49, 78, 85, 19)
    box(iron, -61, -64, -36, 14, 55, 47, 6)
    box(orange, -69, -53, -35, 4, 6, 35, 2)
    tube(rubber, [-52, -53, -23], [-32, -12, 19], 17, 12)
    box(rubber, -32, -13, 18, 26, 26, 32, 11)
    box(iron, -47, -20, 6, 12, 18, 22, 6)
    for (let i = 0; i < 4; i++) {
      box(rubber, -4, -36 - i * 19, 10 - i * 4, 81, 21, 27, 10)
      box(iron, -41, -36 - i * 19, 7 - i * 4, 22, 18, 23, 8)
    }
    return
  }
  sleeve(a, [-56, -42, 190], [-220, -192, -54])
  box(rubber, -25, -12, 221, 71, 56, 99, 23)
  box(black, -47, -4, 225, 38, 57, 87, 18)
  box(iron, -64, -2, 220, 15, 40, 59, 7)
  box(0x516478, -69, 2, 220, 9, 28, 42, 4)
  box(brass, -74, 5, 220, 3, 6, 27, 1)
  for (let i = 0; i < 4; i++) {
    const f = 197 + 22 * i
    box(black, 7, -4, f, 74, 26, 24, 12)
    box(iron, 34, 14, f, 24, 57, 21, 10)
    box(rubber, 35, 34, f, 26, 27, 22, 9)
    box(steel, -44, 18, f, 26, 21, 19, 7)
  }
  tube(rubber, [-41, 12, 189], [-45, 44, 210], 21, 16)
  box(rubber, -45, 43, 210, 33, 33, 37, 15)
  tube(black, [-45, 44, 210], [-39, 53, 256], 16, 13)
  box(iron, -51, 51, 235, 15, 23, 35, 7)
}

// The controller ray goes down -Z. The pistol and carbine sights are above
// that axis. Hide hands for armoury previews, or just support for one-hand VR.
export function createWeapon(index) {
  const group = new THREE.Group(), gun = new THREE.Group()
  const hands = new THREE.Group(), support = new THREE.Group()
  const muzzle = new THREE.Object3D()
  const pistol = index === 2
  group.add(gun, hands)
  hands.add(support)
  gun.add(muzzle)
  muzzle.position.set(0, pistol ? .045 : .055, -[.537, .521, .185][index])
  const body = assembly(gun)
  const build = [wraith, riot, jackal][index]
  grip(body, pistol)
  const mag = new THREE.Group(), slide = new THREE.Group()
  gun.add(mag, slide)
  const clip = assembly(mag)
  if (pistol) {
    clip.plate(iron, 25, [[-49, -11], [-18, -11], [-39, -105], [-68, -105]], 2)
    clip.box(black, 0, -105, -54, 35, 11, 51, 2)
  } else magazine(clip, index === 1)
  clip.finish()
  const bolt = assembly(slide)
  if (pistol) {
    // Keep the lower frame and barrel in the grip when the slide cycles.
    const lower = { ...body }
    const split = (part, decide) => (...args) => (decide(...args) ? bolt : lower)[part](...args)
    build({ ...body, plate: split('plate', (_, w, points) => points.every(p => p[1] >= 30)),
      box: split('box', (_, x, y) => y >= 40) })
  } else {
    bolt.box(iron, 0, 62, -72, 49, 16, 12, 3)
    bolt.box(steel, 31, 62, 4, 5, 9, 39, 2)
    build(body)
  }
  bolt.finish()
  body.finish()
  const firing = assembly(hands), steady = assembly(support)
  triggerHand(firing)
  supportHand(steady, pistol)
  firing.finish()
  steady.finish()
  // Magazine extraction and insertion are distinct from the final bolt cycle.
  function cycle(progress, shot, empty) {
    const r = THREE.MathUtils.smoothstep
    const out = r(progress, .12, .36) - r(progress, .49, .7)
    const rack = r(progress, .74, .82) - r(progress, .82, .89)
    const rear = Math.max(shot, rack, empty && progress < .82 ? 1 : 0)
    slide.position.z = (pistol ? .031 : .024) * rear
    mag.position.set(-.085 * out, -.244 * out, (pistol ? .05 : -.027) * out)
    mag.rotation.z = -.28 * out
    mag.visible = progress <= .36 || progress >= .49
    const reach = r(progress, .01, .14) - r(progress, .69, .9)
    support.position.set(-.015 * reach, -.084 * reach - .2 * out, (pistol ? 0 : .137) * reach)
    support.rotation.x = -.21 * reach
  }
  return { group, muzzle, gun, hands, support, cycle }
}
