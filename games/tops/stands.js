import * as THREE from 'three'
import { makeKit } from '../red-light-green-light/kit.js'
import { Parts } from './props.js'

const TAU = Math.PI * 2

function supporters(faces, time, roar) {
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide })
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { time, roar, faces: { value: faces } })
    shader.vertexShader =
      /* glsl */ `
      attribute vec4 joint;
      varying vec4 supporter;
      uniform float time,roar;
      mat2 rot(float a) {return mat2(cos(a),sin(a),-sin(a),cos(a));}
    ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        /* glsl */ `
      vec3 transformed = position;
      float seed = instanceMatrix[3].x*1.8 + instanceMatrix[3].z;
      float bounce = sin(time*5.4+seed*3.);
      float cheer = step(.34, sin(seed*14.))*.5 + .35*roar;
      float side = sign(position.x);
      if ((joint.w < 1.5 && joint.w > .5) || joint.w == 7.) {
        // Bend the elbows, then lift each arm from its shoulder. People
        // cheer in waves with a much larger motion on impact.
        vec2 p = vec2(abs(position.x),position.y)-vec2(.192,1.44);
        if(p.x>.273){
          p -= vec2(.273,0.);
          p = rot(.98+.29*sin(seed*2.+side+time*4.1))*p;
          p += vec2(.273,0.);
        }
        p = rot(-1.18+cheer*2.6+.45*sin(seed*4.+side)+.19*bounce)*p;
        transformed.xy = vec2((p.x+.192)*side,p.y+1.44);
        transformed.z += .14*smoothstep(.2,.8,abs(position.x));
      }
      transformed.x += sin(seed+time*2.5)*.04;
      transformed.y += (.024+cheer*.083)*bounce;
      supporter = vec4(uv,joint.w,seed);
    `,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        /* glsl */ `
      varying vec4 supporter;
      uniform sampler2D faces;
      void main() {
    `,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
      diffuseColor.rgb = vColor.rgb;
      if (supporter.z>3.5) {
        vec4 face = texture2D(faces, supporter.xy);
        if (supporter.z==6. && face.a<.35) discard;
        diffuseColor.rgb = face.rgb * (supporter.z==6. ? .46 : .89);
      } else if (supporter.z==1. && supporter.x < .2) diffuseColor.rgb = vec3(.75);
      diffuseColor.rgb = diffuseColor.rgb * vec3(.27,.29,.41) + vec3(.01,.016,.047);
    `,
      )
  }
  return mat
}

function railMap() {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#080f28'
  ctx.fillRect(0, 0, 1024, 128)
  for (let side = 0; side < 2; side++) {
    ctx.fillStyle = side ? '#ee324b' : '#007bff'
    ctx.fillRect(512 * side, 5, 512, 6)
    ctx.fillRect(512 * side, 111, 512, 9)
    for (let j = 0; j < 8; j++) {
      ctx.save()
      ctx.translate(side * 512 + 45 + (j > 3 ? 225 : 0) + 32 * j, 66)
      ctx.transform(1, 0, -0.4, 1, 0, 0)
      ctx.fillRect(-5, -32, 17, 64)
      ctx.restore()
    }
    ctx.fillStyle = '#eefaff'
    ctx.textAlign = 'center'
    ctx.font = 'italic 900 90px Exo'
    ctx.fillText('TOPS', side * 512 + 256, 94)
  }
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = THREE.RepeatWrapping
  map.repeat.x = 9
  return map
}

function concourse() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1024
  const ctx = canvas.getContext('2d')
  ctx.translate(512, 512)
  const fade = ctx.createRadialGradient(0, 0, 74, 0, 0, 510)
  fade.addColorStop(0, '#0b1736')
  fade.addColorStop(0.52, '#253e77')
  fade.addColorStop(0.86, '#192e5d')
  fade.addColorStop(1, '#06142b')
  ctx.fillStyle = fade
  ctx.fillRect(-512, -512, 1024, 1024)
  function arc(r, w, c, a, b) {
    ctx.strokeStyle = c
    ctx.lineWidth = w
    ctx.beginPath()
    ctx.arc(0, 0, r, a, b)
    ctx.stroke()
  }
  for (let i = 0; i < 24; i++) {
    const a = (TAU * i) / 24,
      b = a + TAU / 24
    arc(264, 382, '#060d2657', a + 0.001, b - 0.004)
    arc(270, 357, '#2a43717a', a + 0.004, b - 0.006)
    arc(98, 4, '#9eaccf', a + 0.01, b - 0.01)
    arc(146, 2.5, '#0a1d35', a, b)
    arc(334, 43, '#0e2247', a, b)
    arc(310, 2.6, '#95aeca', a, b)
    arc(360, 3.2, '#95aeca', a, b)
    arc(445, 36, '#0c1f41', a + 0.001, b - 0.002)
    for (let j = 0; j < 6; j++) arc(326, 6, '#6d8db9', a + j * 0.043, a + j * 0.043 + 0.019)
    const team = Math.cos(a + 0.001) > 0 ? '#eb344c' : '#1387ff'
    arc(371, 5.5, team, a + 0.007, b - 0.007)
    arc(373, 1.2, '#edfaff', a + 0.007, b - 0.007)
    arc(209, 2, team, a + 0.01, b - 0.01)
    arc(216, 3, '#8bb8fa38', a + 0.014, b - 0.014)
    ctx.save()
    ctx.rotate(a + 0.114)
    ctx.fillStyle = '#c9e5ff7a'
    for (let j = 0; j < 3; j++) ctx.fillRect(425, 5 * j, 21, 2.5)
    ctx.restore()
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  const mesh = new THREE.Mesh(
    new THREE.CircleGeometry(36.6, 96).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }),
  )
  mesh.position.y = -9.82
  return mesh
}

export function makeStands(faces) {
  const group = new THREE.Group()
  const time = { value: 0 },
    roar = { value: 0 }
  const material = supporters(faces, time, roar)
  const deck = new Parts()
  const byLook = Array.from({ length: 4 }, () => [])
  let seed = 45932
  const random = () => (seed = Math.imul(seed, 48271) >>> 0) / 4294967296
  const tint = [0x1e76ed, 0x06d9fe, 0xdcdcf4, 0x5342b9, 0xf92142, 0xef6029, 0xffcb6b, 0x8d2543]
  const dummy = new THREE.Object3D()
  for (let row = 0; row < 6; row++) {
    const radius = 48 + 5.6 * row
    const count = Math.floor((TAU * radius) / 6.1)
    const high = -10.92 + 2.68 * row
    deck.add(
      new THREE.RingGeometry(radius - 3.2, radius + 3.4, 96).rotateX(-Math.PI / 2),
      0x131e38,
      'rubber',
      0,
      high,
      0,
    )
    for (let i = 0; i < count; i++) {
      const a = (TAU * (i + 0.47 * (row % 2))) / count
      const shade = Math.floor(random() * 4) + (Math.sin(a + random() - 0.5) > 0 ? 4 : 0)
      const size = 7.7 + 1.25 * random()
      dummy.position.set(radius * Math.sin(a), high, radius * Math.cos(a))
      dummy.rotation.y = a + Math.PI + 0.37 * (random() - 0.5)
      dummy.scale.set(size, size * (0.92 + 0.15 * random()), size)
      dummy.updateMatrix()
      byLook[Math.floor(random() * 4)].push({
        matrix: dummy.matrix.clone(),
        color: new THREE.Color(tint[shade]),
        row,
        a,
      })
    }
  }
  const fans = byLook.map((list, i) => {
    const geo = makeKit([0, 1, 3, 5][i], 2)
    const joint = geo.attributes.joint
    const ids = Array.from(geo.index.array).filter((k) => joint.getW(k) !== 2 && joint.getW(k) !== 8)
    geo.setIndex(ids)
    const mesh = new THREE.InstancedMesh(geo, material, list.length)
    mesh.frustumCulled = false
    group.add(mesh)
    // Cull entire people on the CPU, in coarse viewing sectors. A large
    // guard band keeps the crowd present even during a rapid head turn.
    return { mesh, list }
  })
  const board = new THREE.Mesh(
    new THREE.CylinderGeometry(36, 36, 3.6, 120, 1, true),
    new THREE.MeshBasicMaterial({ map: railMap(), color: 0x9baac9, side: THREE.BackSide, toneMapped: false }),
  )
  board.position.y = -2.15
  board.scale.x = -1
  group.add(board)
  const barrier = new THREE.Mesh(
    new THREE.CylinderGeometry(36.1, 36.1, 11, 112, 1, true),
    new THREE.MeshStandardMaterial({ side: THREE.BackSide, color: 0x141e3f, roughness: 0.34 }),
  )
  barrier.position.y = -5.89
  const shadow = new THREE.Mesh(
    new THREE.CylinderGeometry(83, 83, 32, 112, 1, true),
    new THREE.MeshBasicMaterial({ side: THREE.BackSide, color: 0x070d26 }),
  )
  shadow.position.y = -18
  group.add(barrier, shadow)
  for (const [y, r, h, c, type] of [
    [-0.35, 36, 0.18, 0x9dcfff, 'light'],
    [-4.07, 36, 0.36, 0x5b80cc, 'metal'],
    [-4.49, 36, 0.14, 0x3b6aff, 'light'],
  ]) {
    const shape = new THREE.TorusGeometry(r, h, 6, 100).rotateX(Math.PI / 2)
    deck.add(shape, c, type, 0, y, 0)
  }
  for (let i = 0; i < 24; i++) {
    const a = (i * TAU) / 24
    deck.box(0x1b2841, 'body', 35.6 * Math.sin(a), -7.22, 35.6 * Math.cos(a), 0.42, 5.2, 0.41)
  }
  group.add(concourse())
  deck.disc(0x192a50, 'body', 0, -5.19, 0, 4.55, 9.4, 48)
  deck.disc(0x2280ff, 'light', 0, -1.7, 0, 4.61, 0.21, 48)
  deck.disc(0x6b90c0, 'metal', 0, -0.65, 0, 5.15, 0.94, 48)
  deck.disc(0x263451, 'metal', 0, -9.4, 0, 6.85, 0.96, 48)
  for (let i = 0; i < 72; i++) {
    const a = (i * TAU) / 72
    const x = Math.sin(a),
      z = Math.cos(a)
    const color = x >= 0 ? 0xe5254e : 0x157bff
    const rot = [0, a, 0]
    deck.box(0x0f1c38, 'rubber', 35.88 * x, -7.03, 35.88 * z, 2.62, 4.12, 0.071, 0, rot)
    deck.box(0x27375a, 'body', 35.77 * x, -6.72, 35.77 * z, 2.37, 3.67, 0.083, 0, rot)
    deck.box(color, 'light', 35.68 * x, -5.36, 35.68 * z, 1.97, 0.15, 0.11, 0, rot)
    for (let j = 0; j < 4; j++) {
      deck.box(0x08162d, 'rubber', 35.65 * x, -6.1 - j * 0.4, 35.65 * z, 1.54, 0.16, 0.097, 0, rot)
    }
  }
  group.add(deck.group())
  let previousSector
  return {
    group,
    update(t, energy, compact, yaw = 0) {
      time.value = t
      roar.value = energy
      board.material.map.offset.x = -t * 0.019
      const sector = Math.round((yaw * 8) / Math.PI)
      const key = sector * 2 + Number(compact)
      if (key === previousSector) return
      previousSector = key
      for (const { mesh, list } of fans) {
        let count = 0
        for (const item of list) {
          if (item.row >= (compact ? 4 : 6) || Math.cos(item.a - (sector * Math.PI) / 8) > 0.31) continue
          mesh.setMatrixAt(count, item.matrix)
          mesh.setColorAt(count++, item.color)
        }
        mesh.count = count
        mesh.instanceMatrix.needsUpdate = true
        mesh.instanceColor.needsUpdate = true
      }
    },
  }
}
