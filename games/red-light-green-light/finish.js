import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { COURSE, WIDTH, elevation } from './race.js'
import { canvasMap, construction, lightGlow } from './scenery.js'

export function timeString(seconds) {
  const t = Math.max(0, Math.ceil(seconds - 1e-6))
  return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0')
}

const segments = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afegdc', 'abc', 'abcdefg', 'abcdfg']
function display(c, label, value) {
  c.fillStyle = '#0c1012'
  c.fillRect(0, 0, 1024, 512)
  c.save()
  c.font = '700 84px "Barlow Condensed"'
  c.fillStyle = '#ffecc3'
  c.textAlign = 'center'
  c.letterSpacing = '14px'
  c.fillText(label, 519, 104)
  c.restore()

  // Draw the same seven-segment lamps for every digit, including the unlit ones.
  const size = value.length > 3 ? 1 : 1.07
  const width = [...value].reduce((total, ch) => total + (ch === ':' ? 84 : 189), 0)
  c.save()
  c.translate(512 - (size * width) / 2, 147)
  c.scale(size, 1)
  const light = (x, y, angle, on) => {
    c.save()
    c.translate(x, y)
    c.rotate(angle)
    c.beginPath()
    c.moveTo(-66, 0)
    c.lineTo(-51, -15)
    c.lineTo(51, -15)
    c.lineTo(66, 0)
    c.lineTo(51, 15)
    c.lineTo(-51, 15)
    c.closePath()
    c.shadowColor = '#ff882a'
    c.shadowBlur = on ? 22 : 0
    c.fillStyle = on ? '#ffbf59' : '#291f1c'
    c.fill()
    c.restore()
  }
  for (const ch of value) {
    if (ch === ':') {
      c.fillStyle = '#ffbf59'
      c.fillRect(25, 76, 34, 34)
      c.fillRect(25, 202, 34, 34)
      c.translate(84, 0)
      continue
    }
    const pattern = segments[Number(ch)]
    const pi = Math.PI / 2
    for (const [name, x, y, rot] of [
      ['a', 94, 16, 0],
      ['b', 164, 86, pi],
      ['c', 164, 226, pi],
      ['d', 94, 296, 0],
      ['e', 24, 226, pi],
      ['f', 24, 86, pi],
      ['g', 94, 156, 0],
    ])
      light(x, y, rot, pattern.includes(name))
    c.translate(189, 0)
  }
  c.restore()
  c.fillStyle = '#01040745'
  for (let y = 0; y < 512; y += 6) c.fillRect(0, y, 1024, 1)
}

function board(scene, side) {
  const group = new THREE.Group()
  group.position.set(side * 15.8, elevation(COURSE), -COURSE - 12)
  group.rotation.y = -side * 0.16
  scene.add(group)
  const { box, beam, pole, finish } = construction(group)
  const steel = 0x485153,
    shadow = 0x243338
  for (const sign of [-1, 1]) {
    const x = 5.6 * sign
    box(0xafa792, x, 0.47, 0, 2.6, 0.94, 2.65)
    box(shadow, x, 5.7, 0, 0.65, 10, 0.65)
    box(steel, x, 5.7, 0.37, 0.95, 10, 0.14)
    beam(steel, [x, 1, 0], [-x, 6, 0], 0.28)
    box(0x343e42, sign * 8.86, 10.36, 0, 0.21, 9.46, 1.1)
    box(0x242b2d, 0, 10.36 + sign * 4.52, 0, 17.8, 0.24, 1.1)
    for (let j = 0; j < 7; j++) pole(0xcec5aa, sign * 8.76, 6.3 + j * 1.32, 0.655, 0.065, 0.095, Math.PI / 2)
  }
  box(0x141a1d, 0, 10.36, 0, 17.54, 9, 0.99)
  box(steel, 0, 15.06, 0.1, 18.18, 0.27, 1.38)
  box(0x303c41, 0, 5.66, 0, 18.13, 0.29, 1.38)
  for (let i = -4; i <= 4; i++) {
    box(0x333735, i * 2, 15.53, 0, 1.5, 0.59, 0.58)
    box(0xffe3a9, i * 2, 15.53, 0.301, 1.3, 0.43, 0.05)
  }
  finish()
  const map = canvasMap(1024, 512, () => {})
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(17.27, 8.64),
    new THREE.MeshBasicMaterial({ map, fog: false }),
  )
  screen.position.set(0, 10.36, 0.505)
  group.add(screen)
  let previous
  return (race) => {
    const value = side < 0 ? timeString(race.clock) : String(race.alive).padStart(3, '0')
    if (value === previous) return
    display(map.image.getContext('2d'), side < 0 ? 'TIME LEFT' : 'ALIVE', value)
    map.needsUpdate = true
    previous = value
  }
}

function signal(scene, glow) {
  const group = new THREE.Group()
  group.position.set(0, elevation(COURSE), -COURSE - 4)
  scene.add(group)
  const { box, beam, pole, part, finish } = construction(group)
  const charcoal = 0x20262a,
    dark = 0x101519,
    yellow = 0xf5a721,
    zinc = 0x677277
  const pi = Math.PI
  pole(0xad9e86, 0, 0.45, 0, 2.5, 0.9, 0, 0, 0, 0.86, 24)
  pole(charcoal, 0, 3.6, 0, 0.9, 5.6)
  for (let i = 0; i < 4; i++) pole(yellow, 0, 1.4 + i * 1.33, 0, 0.915, 0.62)
  for (const side of [-1, 1]) {
    box(zinc, side * 1.79, 5.9, 0, 0.42, 2.55, 0.58)
    beam(zinc, [side * 0.6, 3.7, 0], [side * 2, 5.79, 0], 0.45)
    // Paired public address horns flanking the light.
    box(charcoal, side * 3.59, 8.38, 0, 1.92, 0.44, 0.44)
    pole(0xe3dfca, side * 4.6, 8.97, 0.39, 1.23, 2.36, -pi / 2, side * 0.63, 0, 0.24, 32)
    pole(0x312f2a, side * 5.31, 8.97, 1.34, 1.125, 0.083, -pi / 2, side * 0.63, 0, 1, 32)
    pole(0x8c9086, side * 5.46, 8.97, 1.5, 0.28, 0.47, -pi / 2, side * 0.63, 0, 0.68, 16)
  }
  const casing = (color, y, z, w, h, d, r) => {
    part('case' + r, () => new RoundedBoxGeometry(w, h, d, 3, r), color, 0, y, z, 1, 1, 1)
  }
  casing(charcoal, 11.34, 0, 6.76, 12.94, 2.7, 0.82)
  casing(yellow, 11.34, 1.35, 6.65, 12.83, 0.56, 0.55)
  casing(dark, 11.34, 1.64, 6.04, 12.19, 0.36, 0.38)

  const lamps = []
  for (const i of [0, 1]) {
    const y = 14.31 - i * 5.94
    pole(charcoal, 0, y, 1.94, 2.78, 0.34, pi / 2, 0, 0, 1, 48)
    pole(0x50514c, 0, y, 2.07, 2.49, 0.25, pi / 2, 0, 0, 1, 48)
    pole(dark, 0, y, 2.26, 2.38, 0.2, pi / 2, 0, 0, 1, 48)
    const hood = new THREE.Mesh(
      new THREE.CylinderGeometry(2.82, 2.58, 1.77, 44, 1, true, pi / 2, pi),
      new THREE.MeshPhongMaterial({ side: THREE.DoubleSide, color: charcoal }),
    )
    hood.rotation.x = pi / 2
    hood.position.set(0, y, 2.77)
    hood.castShadow = true
    group.add(hood)
    const texture = canvasMap(256, 256, (c) => {
      c.fillStyle = '#696969'
      c.fillRect(0, 0, 256, 256)
      for (let iy = 0; iy <= 36; iy++)
        for (let ix = 0; ix <= 36; ix++) {
          c.beginPath()
          c.arc(ix * 7 + (iy % 2) * 3, iy * 7, 2.84, 0, 2 * pi)
          c.fillStyle = '#fafafa'
          c.fill()
        }
    })
    const bulb = new THREE.Mesh(
      new THREE.CircleGeometry(2.215, 64),
      new THREE.MeshBasicMaterial({ map: texture, fog: false }),
    )
    bulb.position.set(0, y, 2.47)
    group.add(bulb)
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glow,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    )
    sprite.position.set(0, y, 3.75)
    sprite.scale.setScalar(12)
    group.add(sprite)
    lamps.push({ bulb, sprite })
  }
  finish()
  return (race, time) => {
    const warn = race.phase === 'warning'
    const stop = ['red', 'shot', 'timeout'].includes(race.phase)
    const active = stop ? 0 : 1
    for (const [i, { bulb, sprite }] of lamps.entries()) {
      sprite.visible = active === i
      const tone = warn ? 0xffad16 : i === 0 ? 0xff1611 : 0x22ff62
      sprite.material.color.setHex(tone)
      sprite.material.opacity = warn ? 0.6 + 0.37 * Math.cos(time * 24) : 0.89
      bulb.material.color.setHex(active === i ? tone : i === 0 ? 0x541b16 : 0x083d25)
      if (active === i) bulb.material.color.multiplyScalar(1.65)
    }
  }
}

export function finishLine(scene) {
  const glow = lightGlow()
  const updateBoard = [-1, 1].map((side) => board(scene, side))
  const updateSignal = signal(scene, glow)
  const paint = canvasMap(256, 128, (c) => {
    c.fillStyle = '#fff9e3'
    c.fillRect(0, 0, 256, 128)
    for (let i = 0; i < 8; i++) {
      c.fillStyle = '#272527'
      c.fillRect(i * 32, (i % 2) * 32, 32, 32)
    }
    c.fillStyle = '#cd3030'
    c.fillRect(0, 70, 256, 50)
  })
  paint.wrapS = THREE.RepeatWrapping
  paint.repeat.x = 24
  const line = new THREE.Mesh(
    new THREE.PlaneGeometry(WIDTH * 2, 0.8),
    new THREE.MeshLambertMaterial({ map: paint }),
  )
  line.rotation.x = -Math.PI / 2
  line.position.set(0, elevation(COURSE) + 0.012, -COURSE)
  line.receiveShadow = true
  scene.add(line)
  return (race, time) => {
    for (const draw of updateBoard) draw(race)
    updateSignal(race, time)
  }
}
