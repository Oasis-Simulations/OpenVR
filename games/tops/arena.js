import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { floorHeight, GATE, RIM } from './battle.js'

const TAU = Math.PI * 2
const rimY = floorHeight(RIM)
const navy = 0x14244a

function texture(size, draw) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  ctx.translate(size / 2, size / 2)
  ctx.scale(size / 2, size / 2)
  draw(ctx)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  return map
}

export function softSpot() {
  return texture(128, (ctx) => {
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
    for (const [at, opacity] of [
      [0, 1],
      [0.11, 0.83],
      [0.28, 0.46],
      [0.56, 0.13],
      [0.78, 0.035],
      [1, 0],
    ]) {
      gradient.addColorStop(at, 'rgba(255,255,255,' + opacity + ')')
    }
    ctx.fillStyle = gradient
    ctx.fillRect(-1, -1, 2, 2)
  })
}

function bowlPaint(ctx) {
  function arc(r, color, width, start = 0, end = TAU) {
    ctx.beginPath()
    ctx.arc(0, 0, r, start, end)
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.stroke()
  }
  function fan(r, count, width, length, color) {
    ctx.fillStyle = color
    ctx.save()
    for (let i = 0; i < count; i++) {
      ctx.fillRect(r, -width / 2, length, width)
      ctx.rotate(TAU / count)
    }
    ctx.restore()
  }
  const bg = ctx.createRadialGradient(0, 0, 0, 0, 0, 1.02)
  bg.addColorStop(0, '#344b70')
  bg.addColorStop(0.49, '#273c62')
  bg.addColorStop(0.85, '#233457')
  bg.addColorStop(1, '#0d1229')
  ctx.fillStyle = bg
  ctx.fillRect(-1, -1, 2, 2)
  for (const side of [-1, 1]) {
    const halo = ctx.createRadialGradient(side, 0, 0, side, 0, 1.14)
    halo.addColorStop(0, side < 0 ? '#008affca' : '#ff342cb0')
    halo.addColorStop(1, '#00000000')
    ctx.fillStyle = halo
    ctx.fillRect(-1, -1, 2, 2)
  }
  // Concentric tooling marks and short skids on the play surface.
  let seed = 8463
  const random = () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296
  for (let i = 0; i < 4500; i++) {
    const a = random() * TAU
    arc(random(), i % 2 ? '#d1e6ff11' : '#02092116', 0.0004 + 0.001 * random(), a, a + random() * 0.45)
  }
  for (let i = 0; i < 340; i++) {
    ctx.save()
    ctx.rotate(random() * TAU)
    ctx.translate(random() * 0.84, random() * 0.18)
    ctx.rotate(random() - 0.5)
    ctx.fillStyle = '#b5d7fc20'
    ctx.fillRect(0, 0, 0.0007, random() * 0.19)
    ctx.restore()
  }
  for (const r of [0.23, 0.31, 0.59, 0.79, 0.86, 0.96]) {
    arc(r, '#b4dfff55', 0.003)
    arc(r - 0.004, '#0f20488c', 0.004)
  }
  arc(0.89, '#09163194', 0.046)
  arc(0.86, '#cdecff80', 0.005)
  fan(0.874, 120, 0.004, 0.027, '#bddaff7f')
  fan(0.865, 24, 0.008, 0.041, '#e1faffbe')
  fan(0.238, 48, 0.004, 0.014, '#ccedff7e')
  for (let i = 0; i < 4; i++) {
    arc(0.802, '#eaf7ff9c', 0.012, -0.24, 0.24)
    arc(0.61, '#acd5ff57', 0.036, -0.36, 0.36)
    arc(0.312, '#cce7ff9c', 0.01, -0.27, 0.27)
    ctx.rotate(Math.PI / 4)
    arc(0.889, '#ffc050', 0.03, -GATE, GATE)
    for (let j = 0; j < 2; j++) {
      const x = 0.8 - 0.065 * j
      ctx.fillStyle = '#ffca5bbf'
      ctx.beginPath()
      ctx.moveTo(x, 0.094)
      ctx.lineTo(x + 0.066, 0)
      ctx.lineTo(x, -0.094)
      ctx.lineTo(x + 0.029, -0.094)
      ctx.lineTo(x + 0.095, 0)
      ctx.lineTo(x + 0.029, 0.094)
      ctx.fill()
    }
    ctx.rotate(Math.PI / 4)
  }
  // Three turbine vanes around the center of the bowl.
  ctx.fillStyle = '#b4dfff6c'
  for (let i = 0; i < 3; i++) {
    ctx.beginPath()
    ctx.moveTo(0.175, -0.068)
    ctx.bezierCurveTo(0.09, -0.14, -0.075, -0.083, -0.055, 0.055)
    ctx.lineTo(-0.14, 0.096)
    ctx.bezierCurveTo(-0.16, -0.087, 0.045, -0.235, 0.175, -0.068)
    ctx.fill()
    ctx.rotate(TAU / 3)
  }
  arc(0.033, '#b4dfff6c', 0.016)
}

function dish() {
  const geometry = new THREE.RingGeometry(0.0001, RIM, 160, 27)
  const { position, uv } = geometry.attributes
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i)
    position.setZ(i, floorHeight(Math.hypot(x, y)))
    uv.setXY(i, (x / RIM + 1) * 0.5, (y / RIM + 1) * 0.5)
  }
  geometry.rotateX(-Math.PI / 2)
  geometry.computeVertexNormals()
  return new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      map: texture(2048, bowlPaint),
      roughness: 0.46,
      metalness: 0.37,
      envMapIntensity: 0.24,
    }),
  )
}

export function makeArena() {
  const arena = new THREE.Group()
  arena.add(dish())
  const batches = new Map()
  function add(material, geo) {
    if (!batches.has(material)) batches.set(material, [])
    batches.get(material).push(geo)
  }
  const metal = (color, roughness = 0.3) =>
    new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness: 0.62,
      side: THREE.DoubleSide,
    })
  const lit = (color) => new THREE.MeshBasicMaterial({ color, toneMapped: false, side: THREE.DoubleSide })
  const black = metal(0x0c1529),
    steel = metal(0x687b98),
    shell = metal(navy),
    silver = metal(0xc3d3f1)
  const blue = lit(0x1674ff),
    red = lit(0xff3142),
    ice = lit(0x92f4ff),
    fire = lit(0xffce9b),
    gold = lit(0xffb72e)
  function band(material, profile, a = 0, span = TAU) {
    add(
      material,
      new THREE.LatheGeometry(
        profile.map(([r, y]) => new THREE.Vector2(r, y + rimY)),
        Math.ceil((160 * span) / TAU),
        a,
        span,
      ),
    )
  }
  band(black, [
    [0.01, -0.8],
    [4.81, -0.8],
    [5.82, -0.61],
    [5.82, -0.16],
    [5.76, -0.08],
    [4.69, -0.01],
    [4.69, -0.62],
  ])
  band(steel, [
    [5.85, -0.6],
    [5.88, -0.37],
    [5.81, -0.31],
    [5.75, -0.27],
  ])
  band(shell, [
    [5.76, -0.18],
    [5.76, -0.04],
    [5.56, 0.19],
    [5.42, 0.19],
    [5.25, -0.01],
    [4.72, -0.01],
  ])
  band(silver, [
    [5.66, 0.094],
    [5.74, 0.006],
    [5.78, -0.06],
  ])
  band(steel, [
    [4.68, -0.006],
    [4.74, 0.016],
    [4.89, 0.012],
  ])
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2
    const start = a - Math.PI / 4 + GATE
    const span = Math.PI / 2 - 2 * GATE
    const rail = [
      [4.7, 0],
      [4.79, 0.28],
      [4.91, 0.38],
      [5.18, 0.38],
      [5.34, 0.21],
      [5.36, -0.01],
    ]
    band(shell, rail, start, span)
    for (const end of [start, start + span]) {
      const shape = new THREE.Shape(rail.map(([r, y]) => new THREE.Vector2(r, y + rimY)))
      add(steel, new THREE.ShapeGeometry(shape).rotateY(end - Math.PI / 2))
      const dir = end === start ? -1 : 1
      const at = end + dir * 0.001
      const socket = new THREE.CircleGeometry(0.103, 8).translate(5.04, 0.184 + rimY, 0)
      const bolt = new THREE.CircleGeometry(0.056, 6).translate(5.04, 0.184 + rimY, 0)
      add(black, socket.rotateY(at - Math.PI / 2))
      add(gold, bolt.rotateY(at + 0.0005 * dir - Math.PI / 2))
    }
    band(
      silver,
      [
        [4.78, 0.264],
        [4.84, 0.326],
        [4.89, 0.34],
      ],
      start,
      span,
    )
    band(
      black,
      [
        [4.746, 0.119],
        [4.788, 0.232],
      ],
      start,
      span,
    )
    band(
      black,
      [
        [4.9, 0.379],
        [4.98, 0.407],
        [5.14, 0.407],
        [5.18, 0.38],
      ],
      start,
      span,
    )
    band(
      gold,
      [
        [4.73, 0.02],
        [4.92, 0.023],
        [5.08, 0.008],
      ],
      a + Math.PI / 4 - GATE,
      GATE * 2,
    )
    for (let j = -1; j <= 1; j++) {
      band(
        steel,
        [
          [5.12, 0.021],
          [5.26, 0.03],
          [5.43, 0.207],
          [5.59, 0.205],
          [5.79, -0.01],
        ],
        a + Math.PI / 4 + j * 0.13 - 0.049,
        0.098,
      )
    }
  }
  for (let i = 0; i < 2; i++) {
    const main = i ? blue : red,
      glow = i ? ice : fire,
      a = i * Math.PI
    band(
      main,
      [
        [5.848, -0.6],
        [5.87, -0.49],
      ],
      a,
      Math.PI,
    )
    band(
      main,
      [
        [5.72, 0.041],
        [5.77, -0.054],
        [5.78, -0.12],
      ],
      a,
      Math.PI,
    )
    band(
      glow,
      [
        [5.747, 0.023],
        [5.779, -0.03],
      ],
      a,
      Math.PI,
    )
    band(
      main,
      [
        [4.66, -0.013],
        [4.713, 0.014],
        [4.738, 0.021],
      ],
      a,
      Math.PI,
    )
    for (let j = 0; j < 3; j++) {
      const half = Math.PI / 4 - GATE
      const start = a + (j * Math.PI) / 2 - (j === 0 ? 0 : half)
      const span = j === 1 ? 2 * half : half
      band(
        main,
        [
          [4.745, 0.117],
          [4.791, 0.226],
        ],
        start,
        span,
      )
      band(
        glow,
        [
          [4.758, 0.138],
          [4.775, 0.176],
        ],
        start,
        span,
      )
      band(
        main,
        [
          [4.989, 0.41],
          [5.09, 0.41],
        ],
        start,
        span,
      )
    }
    for (let j = 0; j < 32; j++) {
      const b = a + ((j + 0.5) * Math.PI) / 32
      if (Math.abs((b % (Math.PI / 2)) - Math.PI / 4) < GATE) continue
      band(
        j % 4 ? steel : silver,
        [
          [5.16, 0.401],
          [5.23, 0.35],
          [5.34, 0.224],
          [5.51, 0.221],
        ],
        b - 0.029,
        0.058,
      )
      band(
        glow,
        [
          [5.34, 0.239],
          [5.45, 0.239],
        ],
        b - 0.014,
        0.028,
      )
    }
  }
  for (const [material, objects] of batches) {
    arena.add(new THREE.Mesh(mergeGeometries(objects), material))
  }
  return arena
}
