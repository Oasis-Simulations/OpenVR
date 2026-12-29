import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { v } from './props.js'

const TAU = 2 * Math.PI
// A dipped roof above the two entrances preserves a view of the sky. The
// trusses, light bars, seat rows and aisle rails all follow this profile.
const arch = (a) => Math.min(36, 98 * Math.sin(a) ** 2)
function point(a, r, h, lift = 1) {
  return v(Math.sin(a) * r, h + arch(a) * lift, -Math.cos(a) * r)
}

// Produce curved, rising tiers. The color pass is unlit so the LED strips
// and the crowd behind them can retain distinct intensities at a distance.
function tier(r, y, h, lift, count = 256, start = 0, end = TAU) {
  const position = [],
    uv = [],
    idx = []
  for (let i = 0; i <= count; i++) {
    const a = start + ((end - start) * i) / count
    for (let j = 0; j < 2; j++) {
      const p = point(a, r + (j ? 0 : -h * 0.045), y + h * j, lift)
      position.push(p.x, p.y, p.z)
      uv.push(i / count, j)
    }
    const k = 2 * i
    if (i < count) idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3)
  }
  const geo = new THREE.BufferGeometry()
  geo.setIndex(idx)
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.computeVertexNormals()
  return geo
}

function atlas() {
  const canvas = document.createElement('canvas')
  canvas.width = 2048
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  let seed = 391
  const rand = () => (seed = Math.imul(48271, seed) >>> 0) / 4294967296
  ctx.fillStyle = '#04091e'
  ctx.fillRect(0, 0, 2048, 256)
  const shirts = ['#163c90', '#773669', '#de4e55', '#386ee9', '#cd8c48', '#323a71', '#78bcca', '#646691']
  for (let row = 0; row < 9; row++) {
    const y = row * 29 + 8
    ctx.fillStyle = '#0c1638'
    ctx.fillRect(0, y + 15, 2048, 2)
    for (let x = 0; x < 2048; x += 14) {
      if (x % 256 < 29 || rand() < 0.045) continue
      ctx.save()
      ctx.translate(x + rand() * 5, y + rand() * 11)
      ctx.fillStyle = shirts[Math.floor(rand() * shirts.length)]
      ctx.globalAlpha = 0.38 + 0.57 * rand()
      ctx.beginPath()
      ctx.ellipse(0, 9, 6, 10, 0, 0, TAU)
      ctx.fill()
      ctx.fillStyle = rand() < 0.5 ? '#875959' : '#c08b72'
      ctx.fillRect(-3, -6, 6, 7)
      ctx.fillStyle = '#101528'
      ctx.fillRect(-4, -9, 8, 6)
      if (rand() < 0.45) {
        ctx.rotate(rand() * 0.4)
        ctx.fillStyle = rand() > 0.4 ? '#b0dbff' : '#daf3ff'
        ctx.fillRect(6, -13, 3, 14)
      }
      ctx.restore()
    }
  }
  for (let i = 0; i < 8; i++) {
    const x = i * 256
    ctx.fillStyle = '#142149'
    ctx.fillRect(x, 0, 25, 256)
    ctx.fillStyle = '#9cacd3'
    for (let j = 0; j < 20; j++) ctx.fillRect(x + 1, j * 13, 3, 2)
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(14, 2)
  tex.anisotropy = 4
  return tex
}

function floodBand(r, y, scale, shade) {
  const mesh = new THREE.Mesh(
    tier(r, y - 2.94, 6, scale),
    new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { t: { value: 0 }, shade: { value: shade } },
      vertexShader: /*glsl*/ `
      varying vec2 tex;
      void main(){tex=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: /*glsl*/ `
      varying vec2 tex;
      uniform float t,shade;
      void main(){
        float d=abs(tex.y-.5)*2.;
        float pulse=pow(.5+.5*cos(tex.x*69.1+t*5.),14.);
        float a=(1.-smoothstep(.0,1.,d))*(.42+pulse*.26)+.15*exp(-d*18.);
        vec3 c=mix(vec3(1.,.065,.14),vec3(.02,.37,1.),step(.5,tex.x));
        gl_FragColor=vec4(c+vec3(.33,.33,.51)*exp(-d*13.),a*shade);
      }`,
    }),
  )
  return mesh
}

function searchlights(map) {
  const group = new THREE.Group()
  const shaft = new THREE.CylinderGeometry(2.42, 0.34, 34, 14, 1, true).translate(0, 17, 0)
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: /*glsl*/ `
      varying vec2 tex;
      void main() {
        tex=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: /*glsl*/ `
      varying vec2 tex;
      void main(){
        float a=pow(1.-tex.y,1.86);
        gl_FragColor=vec4(.43,.71,1.,a*.066);
      }`,
  })
  const shafts = []
  for (let i = 0; i < 36; i++) {
    const a = ((i + 0.5) * TAU) / 36
    const axis = new THREE.Group()
    axis.position.copy(point(a, 84.6, 23.24))
    const beam = new THREE.Mesh(shaft, material)
    axis.rotation.y = -a
    axis.add(beam)
    const flare = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map,
        color: 0x9ccfff,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        fog: false,
      }),
    )
    flare.scale.set(22, 18, 1)
    const streak = flare.clone()
    streak.scale.set(29, 3.14, 1)
    const dy = (arch(a + 0.01) - arch(a - 0.01)) / 0.02
    streak.material = flare.material.clone()
    streak.material.color.set(0x6881ff)
    streak.material.rotation = Math.atan2(dy, 85)
    axis.add(flare, streak)
    group.add(axis)
    shafts.push({ beam, flare, phase: i * 0.91 })
  }
  function animate(t) {
    for (const { phase, beam, flare } of shafts) {
      const swing = Math.sin(t * 0.72 + phase)
      beam.rotation.z = swing * 0.56
      beam.rotation.x = 0.38 + 0.23 * Math.cos(t * 0.61 + phase)
      flare.material.opacity = 1.22 + 0.41 * swing
    }
  }
  return { group, animate }
}

function flashes() {
  const pos = [],
    phase = []
  let seed = 5883
  const rand = () => (seed = Math.imul(48271, seed) >>> 0) / 4294967296
  for (let i = 0; i < 5500; i++) {
    const a = TAU * rand(),
      top = rand() > 0.48
    const p = point(a, top ? 86 : 80, (top ? 12 : 1.8) + rand() * 7, top ? 1 : 0.91)
    pos.push(p.x, p.y, p.z)
    phase.push(rand(), rand())
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('seed', new THREE.Float32BufferAttribute(phase, 2))
  const clock = { value: 0 }
  const mesh = new THREE.Points(
    geo,
    new THREE.ShaderMaterial({
      uniforms: { clock },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /*glsl*/ `
      uniform float clock;
      attribute vec2 seed;
      varying float flash;
      void main(){
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        flash=pow(.5+.5*sin(clock*(1.+seed.x*3.)+seed.y*281.),48.);
        gl_PointSize=1.5+flash*(3.+seed.x*17.);
      }`,
      fragmentShader: /*glsl*/ `
      varying float flash;
      void main() {
        vec2 uv=abs(gl_PointCoord-.5);
        float star=1.-smoothstep(.0,.042,min(uv.x,uv.y));
        float f=1.-smoothstep(.0,.48,length(uv));
        gl_FragColor=vec4(.72,.88,1.,f*(f+star*2.)*flash);
      }`,
    }),
  )
  return { mesh, clock }
}

export function makeStadium(map) {
  const group = new THREE.Group()
  const batches = new Map()
  const solid = (c) =>
    new THREE.MeshBasicMaterial({ color: c, toneMapped: false, side: THREE.DoubleSide, fog: false })
  const navy = solid(0x091739),
    iron = solid(0x203763),
    silver = solid(0x557aa9),
    lit = solid(0xe8fdff)
  const seats = solid(0x9db2e4)
  seats.map = atlas()
  const rails = [solid(0x0566fb), solid(0xf12b53)]
  const edge = [solid(0x85ecff), solid(0xffaba3)]
  const blur = [solid(0x0d3387), solid(0x7b1640)]
  function add(mat, geo) {
    if (!batches.has(mat)) batches.set(mat, [])
    batches.get(mat).push(geo)
  }
  function beam(mat, a, b, w, d = w) {
    const size = a.distanceTo(b)
    const m = new THREE.Matrix4().lookAt(a, b, v(0, 1, 0)).setPosition(a.lerp(b, 0.5))
    add(mat, new THREE.BoxGeometry(w, d, size).applyMatrix4(m))
  }
  function ribbon(mat, r, y, h, scale = 1) {
    add(mat, tier(r, y, h, scale))
  }
  function led(r, h, mult) {
    ribbon(navy, r + 0.1, h - 1.3, 2.7, mult)
    for (let i = 0; i < 2; i++) {
      const a = (i - 1) * Math.PI
      for (const [m, z, w] of [
        [blur[i], -0.58, 1.26],
        [rails[i], -0.34, 0.81],
        [edge[i], -0.097, 0.168],
      ]) {
        add(m, tier(r - z * 0.21 - 0.24, h + z, w, mult, 160, a, a + Math.PI))
      }
    }
  }
  ribbon(navy, 92, -63, 86.5)
  ribbon(seats, 88.7, 11.6, 9.8)
  ribbon(seats, 82.7, 0.1, 10, 0.91)
  for (let row = 1; row <= 3; row++) {
    const y = -row * 11.5
    const d = 82 - 1.4 * row
    ribbon(seats, d, y, 9.82, 0.91)
    led(d - 0.91, y - 0.11, 0.91)
    ribbon(iron, d - 0.18, y + 9.67, 0.41, 0.91)
  }
  ribbon(iron, 81, -0.76, 1, 0.91)
  led(85.6, 11, 1)
  led(80, 0.18, 0.91)
  ribbon(iron, 86.5, 20.1, 2.4)
  ribbon(silver, 85.96, 20.6, 0.12)
  ribbon(navy, 86.9, 19.19, 1.2)
  ribbon(iron, 86.8, 19.19, 0.12)
  for (let k = 0; k < 144; k++) {
    const a = (TAU * k) / 144
    const b = a + 0.023
    add(lit, tier(86.77, 19.2, 0.28, 1, 2, a, b))
    add(iron, tier(85.2, 20.36, 1.43, 1, 2, a, a + 0.003))
    add(lit, tier(85, 12.33, 0.17, 1, 2, a, b))
    add(silver, tier(80.3, 1.34, 0.18, 0.91, 2, a, b))
    add(lit, tier(80.6, -1.84, 0.14, 0.91, 2, a, a + 0.01))
  }
  ribbon(silver, 85.6, 21.86, 0.48)
  ribbon(navy, 85.4, 22.14, 3.26)
  ribbon(iron, 85.16, 25.25, 0.32)
  ribbon(silver, 83.6, 27.9, 0.16)
  ribbon(iron, 83.4, 28.3, 0.2)
  ribbon(iron, 83.1, 25.48, 0.28)
  ribbon(silver, 84.86, 21.8, 0.22)
  const n = 180
  for (let i = 0; i < n; i++) {
    const a = (TAU * i) / n,
      b = (TAU * (i + 1)) / n
    const p = (a, h, r = 83.4) => point(a, r, h)
    beam(iron, p(a, 25.43), p(a, 28.35), 0.145)
    beam(silver, p(a, 25.57), p(b, 28.23), 0.086)
    beam(iron, p(a, 25.57), p(a, 22.17, 85.36), 0.14)
    beam(iron, p(a, 28.13), p(a, 25.5, 87.28), 0.15)
    if (i % 5 === 2 || i % 5 === 1) {
      for (let k = 0; k < 4; k++) {
        const u = a + ((b - a) * (k + 0.12)) / 4,
          end = a + ((b - a) * (k + 0.85)) / 4
        for (let j = 0; j < 3; j++)
          beam(lit, p(u, 22.77 + j * 0.79, 84.86), p(end, 22.77 + j * 0.79, 84.86), 0.12, 0.58)
      }
    }
    if (i % 5 === 0) {
      beam(silver, point(a, 82.34, 12.23), point(a, 83, 23.32), 0.31)
      beam(iron, point(a, 81.51, -0.23, 0.91), point(a, 82.34, 12.23), 0.4)
    }
  }
  for (const [material, geos] of batches) {
    group.add(new THREE.Mesh(mergeGeometries(geos), material))
  }
  const beams = searchlights(map),
    blink = flashes()
  const neon = [floodBand(85, 11, 1, 1.42), floodBand(79, 0.18, 0.91, 1.71)]
  group.add(beams.group, blink.mesh, ...neon)
  function update(t, elevation, energy) {
    for (const strip of neon) strip.material.uniforms.t.value = t
    beams.animate(t)
    blink.clock.value = t
    group.position.y = -38 * elevation
    for (let i = 0; i < 2; i++) {
      const pulse = 0.86 + 0.12 * Math.sin(t * 3.1 + i * 0.97) + energy * 0.51
      rails[i].color.set(i ? 0xf12b53 : 0x0566fb).multiplyScalar(pulse)
    }
  }
  return { group, update }
}
