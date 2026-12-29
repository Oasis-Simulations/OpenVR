import * as THREE from 'three'
import { COURSE, WIDTH, elevation, randomSource } from './race.js'
import { canvasMap, construction, lightGlow } from './scenery.js'

const { cos, sin, PI } = Math
const towerPositions = [-5, 38, 71, 112]
const towerX = WIDTH + 9.5

function fences(scene, rand) {
  const { box, part, finish } = construction(scene)
  function picket() {
    const shape = new THREE.Shape()
    shape.moveTo(-0.5, 0)
    shape.lineTo(0.5, 0)
    shape.lineTo(0.5, 0.91)
    shape.lineTo(0, 1)
    shape.lineTo(-0.5, 0.91)
    return new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false })
  }
  function panel(x, s, angle, span) {
    const dx = cos(angle),
      ds = sin(angle)
    const num = Math.round(span / 0.19)
    for (let j = 0; j < num; j++) {
      const d = (j * span) / num
      const height = 1.38 + 0.055 * rand()
      const col = new THREE.Color(0xfffaea).multiplyScalar(0.81 + rand() * 0.19)
      part(
        'picket',
        picket,
        col,
        x + dx * d,
        elevation(s + ds * d) - 0.06,
        -(s + ds * d),
        0.138,
        height,
        0.047,
        0,
        angle,
      )
    }
    for (let j = 0; j < span; j += 2.5) {
      const w = Math.min(span - j, 2.5)
      const a = elevation(s + j * ds),
        b = elevation(s + (j + w) * ds)
      const q = j + w / 2
      for (const h of [0.38, 1.01]) {
        box(
          0xdad6c3,
          x + dx * q - ds * 0.055,
          (a + b) * 0.5 + h,
          -(s + ds * q) - dx * 0.055,
          Math.hypot(w, b - a),
          0.105,
          0.093,
          0,
          angle,
          Math.atan2(b - a, w),
        )
      }
      box(0xece8d7, x + dx * j - ds * 0.04, a + 0.69, -s - j * ds - dx * 0.04, 0.16, 1.53, 0.16, 0, angle)
      box(0xfff9ec, x + dx * j - ds * 0.04, a + 1.48, -s - j * ds - dx * 0.04, 0.2, 0.065, 0.2, 0, angle)
    }
  }
  panel(-WIDTH, -8, PI / 2, 116)
  panel(WIDTH, 108, -PI / 2, 116)
  panel(-WIDTH, 108, 0, WIDTH * 2)
  panel(WIDTH, -8, PI, WIDTH * 2)
  finish()
}

function towers(scene, masonry) {
  const { box, pole, part, beam, finish } = construction(scene)
  const dark = 0x273336,
    shell = 0xd8c8a1,
    edge = 0xfff0cb
  const red = 0xb33e24,
    steel = 0x5a6560
  for (const side of [-1, 1]) {
    for (const s of towerPositions) {
      const x = side * towerX,
        z = -s,
        y = elevation(s)
      const width = 4.4
      box(shell, x, y + 4, z, width, 10, width)
      box(0xa3997d, x, y + 1.5, z, width + 0.37, 3.2, width + 0.37)
      box(red, x, y + 3.22, z, width + 0.1, 0.38, width + 0.1)
      box(0x9b8c72, x, y + 8.1, z, 5.4, 1.2, 5.4)
      box(dark, x, y + 8.68, z, 7.22, 0.46, 7.22)
      box(edge, x, y + 8.95, z, 7.32, 0.16, 7.32)
      box(red, x, y + 9.59, z, 5.4, 1.18, 5.4)
      box(0x152932, x, y + 11, z, 5.22, 1.96, 5.22)
      box(0x5e271b, x, y + 12.06, z, 6.65, 0.22, 6.65)
      box(0xe66e43, x, y + 12.28, z, 7.08, 0.22, 7.08)
      part('tiles', () => new THREE.ConeGeometry(1, 1, 4), red, x, y + 13.34, z, 5.05, 2.08, 5.05, 0, PI / 4)
      pole(steel, x, y + 15, z, 0.06, 3.6)
      pole(0xe8dfc5, x, y + 16.45, z, 0.127, 1.3)
      pole(0xed2727, x, y + 17.16, z, 0.16, 0.26)
      for (const sign of [-1, 1]) {
        for (const w of [-2.64, -1.32, 0, 1.32, 2.64]) {
          box(edge, x + w, y + 11.08, z + sign * 2.65, 0.087, 1.89, 0.11)
          box(edge, x + sign * 2.65, y + 11.08, z + w, 0.11, 1.89, 0.087)
        }
        for (let j = -3; j <= 3; j++) {
          box(steel, x + j * 1.16, y + 9.58, z + sign * 3.45, 0.066, 1.16, 0.066)
          box(steel, x + sign * 3.45, y + 9.58, z + j * 1.16, 0.066, 1.16, 0.066)
        }
        for (const h of [9.54, 10.14]) {
          box(steel, x, y + h, z + sign * 3.45, 7.05, 0.085, 0.085)
          box(steel, x + sign * 3.45, y + h, z, 0.085, 0.085, 7.05)
        }
        for (const c of [-1, 1]) {
          beam(dark, [x + sign * 1.9, y + 6.66, z + c * 1.9], [x + sign * 3.35, y + 8.65, z + c * 3.35], 0.19)
          beam(0xdd693c, [x + sign * 3.54, y + 12.42, z + c * 3.54], [x, y + 14.43, z], 0.13)
        }
        box(0x172729, x + sign * 1.16, y + 6.62, z + 2.22, 0.5, 1.5, 0.12)
        box(0x172729, x - side * 2.22, y + 6.62, z + sign * 1.16, 0.12, 1.5, 0.5)
      }
      // Manned observation slit and the dark barrel projecting over the rail.
      pole(charcoal, x - side * 2.83, y + 10.45, z, 0.26, 0.86)
      pole(charcoal, x - side * 2.83, y + 10.97, z, 0.19, 0.34)
      box(0x0e1919, x - side * 3.35, y + 10.58, z, 1.24, 0.15, 0.15)
      pole(dark, x - side * 4.22, y + 10.54, z, 0.058, 0.85, 0, 0, PI / 2)
      const id = String(towerPositions.indexOf(s) + 1).padStart(2, '0')
      const map = canvasMap(256, 256, (c) => {
        c.fillStyle = '#8f3524'
        c.textAlign = 'center'
        c.font = '700 188px "Barlow Condensed"'
        c.fillText(id, 128, 199)
      })
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(2.6, 2.6),
        new THREE.MeshLambertMaterial({ map, transparent: true }),
      )
      sign.position.set(x - side * 2.24, y + 4.62, z)
      sign.rotation.y = (-side * PI) / 2
      scene.add(sign)
    }
  }
  const material = new THREE.MeshPhongMaterial({ specular: 0x171513, shininess: 25 })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.concrete = { value: masonry }
    shader.vertexShader =
      'varying vec4 panel;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      vec3 local=mat3(instanceMatrix)*position;
      float width=length(instanceMatrix[0].xyz);
      float height=length(instanceMatrix[1].xyz);
      panel=vec4((local.x+local.z)*.37,local.y*.37,position.y,width>4.0?height:0.);
    `,
      )
    shader.fragmentShader =
      'uniform sampler2D concrete; varying vec4 panel;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      if(panel.w>2.1) {
        float mortar=texture2D(concrete,panel.xy).g;
        float weather=texture2D(concrete,panel.xy*1.72+vec2(.05,.18)).r;
        float shade=1.-.45*smoothstep(.13,.32,panel.z);
        if(panel.w<4.) shade=.76+.24*smoothstep(-.5,-.05,panel.z);
        diffuseColor.rgb *= max(.36,3.8*mortar+1.54*weather-1.49)*shade;
      } else if(abs(panel.w-1.96)<.01) {
        diffuseColor.rgb += vec3(.04,.085,.105)*smoothstep(-.38,.44,panel.z);
      }
    `,
      )
  }
  finish(true, material)
}
const charcoal = 0x20282a

function edgeSignals(scene) {
  const { box, pole, finish } = construction(scene)
  const metal = 0x333b3c
  const glow = lightGlow()
  const lamp = new THREE.MeshBasicMaterial({ color: 0x34ff8f, fog: false })
  const flare = new THREE.SpriteMaterial({
    map: glow,
    color: 0x51ffa1,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  })
  for (const side of [-1, 1]) {
    for (let s = 0; s <= COURSE; s += 25) {
      const x = side * (WIDTH + 1.28),
        y = elevation(s)
      pole(metal, x, y + 1.94, -s, 0.082, 3.98)
      box(metal, x, y + 3.98, -s, 0.99, 0.92, 0.91)
      for (const j of [-1, 1]) {
        const bulb = new THREE.Mesh(new THREE.CircleGeometry(0.324, 24), lamp)
        bulb.position.set(x, y + 4, -s + 0.467 * j)
        if (j === -1) bulb.rotation.y = PI
        scene.add(bulb)
        const halo = new THREE.Sprite(flare)
        halo.position.set(x, y + 4, -s + 0.57 * j)
        halo.scale.setScalar(2.7)
        scene.add(halo)
      }
      const plate = canvasMap(384, 192, (c) => {
        c.fillStyle = '#26363d'
        c.fillRect(0, 0, 384, 192)
        c.strokeStyle = '#f8f1da'
        c.lineWidth = 6
        c.strokeRect(9, 9, 366, 174)
        c.fillStyle = '#fff'
        c.font = '700 128px "Barlow Condensed"'
        c.textAlign = 'center'
        c.fillText(s === 0 ? 'START' : s === 100 ? 'FINISH' : s + ' M', 192, 137, 331)
      })
      const label = new THREE.Mesh(
        new THREE.PlaneGeometry(2.3, 1.15),
        new THREE.MeshLambertMaterial({ map: plate }),
      )
      label.position.set(x, y + 2.42, -s + 0.19)
      label.rotation.y = -0.69 * side
      scene.add(label)
    }
  }
  finish()
  return (race) => {
    const color =
      race.phase === 'red' || race.phase === 'shot' || race.phase === 'timeout'
        ? 0xff2b16
        : race.phase === 'warning'
          ? 0xffbd2d
          : 0x20ff65
    lamp.color.setHex(color)
    flare.color.copy(lamp.color)
  }
}

// Bunting runs along the boundary, leaving the signal clear from every lane.
function pennants(scene, random) {
  const palette = [0xff6a3f, 0xefc851, 0xf5e8bf, 0x42afaa, 0xd73835]
  const wire = [],
    vertices = [],
    colors = []
  for (const side of [-1, 1]) {
    for (let k = 0; k < towerPositions.length - 1; k++) {
      const a = towerPositions[k] + 2,
        b = towerPositions[k + 1] - 2
      const point = (u) => [
        side * (towerX - 2.89),
        11.85 + elevation(a) * (1 - u) + elevation(b) * u - 18 * u * (1 - u),
        -a - (b - a) * u,
      ]
      const count = Math.round((b - a) / 1.7)
      for (let i = 0; i < count; i++) {
        wire.push(...point(i / count), ...point((i + 1) / count))
        const p = point((i + 0.1) / count),
          q = point((i + 0.86) / count)
        const tip = point((i + 0.49) / count)
        tip[1] -= 1.55
        tip[0] += 0.12 + 0.76 * random()
        vertices.push(...p, ...q, ...tip)
        const col = new THREE.Color(palette[(i + k * 3 + (side > 0 ? 1 : 0)) % palette.length])
        for (let a = 0; a < 3; a++) colors.push(...col.toArray())
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3))
  scene.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x504634 })))
  const cloth = new THREE.BufferGeometry()
  cloth.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  cloth.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  cloth.computeVertexNormals()
  const material = new THREE.MeshLambertMaterial({
    side: THREE.DoubleSide,
    vertexColors: true,
    emissive: 0x382311,
  })
  const wind = { value: 0 }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.wind = wind
    shader.vertexShader =
      'uniform float wind;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      if (gl_VertexID%3==2) {
        transformed.x += .4*sin(wind*3.+position.z*.71)+.12*sin(wind*5.1+position.z);
        transformed.y += .1*cos(wind*2.5+position.z*.71);
      }
    `,
      )
  }
  const flags = new THREE.Mesh(cloth, material)
  scene.add(flags)
  return (time) => {
    wind.value = time
  }
}

export function perimeter(scene, masonry) {
  const rand = randomSource(21)
  fences(scene, rand)
  towers(scene, masonry)
  const lamps = edgeSignals(scene)
  const flutter = pennants(scene, rand)
  return (race, time) => {
    lamps(race)
    flutter(time)
  }
}
