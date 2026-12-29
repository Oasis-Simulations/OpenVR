import * as THREE from './three.module.js'
import { DEPTH, WIDTH } from './chambers.js'

export const CELL = 2.2
export const place = (column, row, height = 0) => new THREE.Vector3((column - (WIDTH - 1) / 2) * CELL, height, (row - (DEPTH - 1) / 2) * CELL)
export const HALF = { x: WIDTH * CELL / 2, z: DEPTH * CELL / 2 }

function stoneTexture(carved) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 512
  const g = canvas.getContext('2d')
  g.fillStyle = '#d8b98a'
  g.fillRect(0, 0, 512, 512)
  // Courses of stone, then two bands of carved signs.
  for (let row = 0; row < 8; row++) for (let i = -1; i < 4; i++) {
    g.fillStyle = `hsl(${34 + (i * 7 + row * 5) % 6} 42% ${64 + (i * 13 + row * 17) % 9}%)`
    g.fillRect(i * 160 + row % 2 * 80 + 2, row * 64 + 2, 156, 60)
  }
  g.strokeStyle = '#8d6a45'
  g.lineWidth = 5
  g.lineCap = 'round'
  const glyphs = [
    () => { g.arc(0, 0, 15, 0, 7); g.moveTo(5, 0); g.arc(0, 0, 5, 0, 7) },
    () => { for (let i = -1; i < 2; i++) { g.moveTo(-20, i * 12); g.bezierCurveTo(-8, i * 12 - 11, 8, i * 12 + 11, 20, i * 12) } },
    () => { g.moveTo(-18, 16); g.lineTo(0, -18); g.lineTo(18, 16); g.closePath() },
    () => { g.moveTo(-20, 0); g.quadraticCurveTo(0, -20, 14, 0); g.quadraticCurveTo(0, 20, -20, 0); g.moveTo(14, 0); g.lineTo(24, -10); g.moveTo(14, 0); g.lineTo(24, 10) },
    () => { g.moveTo(0, 20); g.lineTo(0, -8); g.moveTo(-14, -18); g.lineTo(0, -6); g.lineTo(14, -18) },
  ]
  for (const y of carved ? [160, 352] : []) for (let i = 0; i < 8; i++) {
    g.save()
    g.translate(32 + i * 64, y)
    g.beginPath()
    glyphs[(i * 3 + y) % 5]()
    g.stroke()
    g.restore()
  }
  g.fillStyle = '#2f8f92'
  if (carved) for (const y of [116, 200, 308, 392]) g.fillRect(0, y, 512, 7)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.anisotropy = 4
  return texture
}

export function buildTemple(scene) {
  scene.background = new THREE.Color(0x0c3b46)
  scene.fog = new THREE.Fog(0x1a6a72, 10, 42)
  scene.add(new THREE.HemisphereLight(0xb8fff2, 0xb98a5a, 1.7))
  const sun = new THREE.DirectionalLight(0xe8fff4, 1.3)
  sun.position.set(5, 14, 4)
  scene.add(sun)

  const relief = stoneTexture(true)
  const wall = (width, x, z, turn) => {
    const map = relief.clone()
    map.repeat.set(width / 6, 1)
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, 6), new THREE.MeshLambertMaterial({ map }))
    mesh.position.set(x, 3, z)
    mesh.rotation.y = turn
    scene.add(mesh)
  }
  wall(HALF.x * 2, 0, -HALF.z, 0)
  wall(HALF.x * 2, 0, HALF.z, Math.PI)
  wall(HALF.z * 2, -HALF.x, 0, Math.PI / 2)
  wall(HALF.z * 2, HALF.x, 0, -Math.PI / 2)

  const slabs = stoneTexture(false)
  slabs.repeat.set(3, 2.4)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(HALF.x * 2, HALF.z * 2), new THREE.MeshLambertMaterial({ color: 0x8fb8a8, map: slabs }))
  floor.rotation.x = -Math.PI / 2
  scene.add(floor)

  const stone = new THREE.MeshLambertMaterial({ color: 0xc9a877 }), trim = new THREE.MeshLambertMaterial({ color: 0x2f8f92 })
  const columns = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.42, 0.5, 6, 10), stone, 12)
  const caps = new THREE.InstancedMesh(new THREE.BoxGeometry(1.25, 0.45, 1.25), trim, 24)
  const pose = new THREE.Object3D()
  for (let i = 0; i < 12; i++) {
    const side = i < 6 ? -1 : 1, x = -HALF.x + 0.7 + (i % 6) * (HALF.x * 2 - 1.4) / 5
    pose.position.set(x, 3, side * (HALF.z - 0.55))
    pose.updateMatrix()
    columns.setMatrixAt(i, pose.matrix)
    for (let k = 0; k < 2; k++) {
      pose.position.y = k ? 5.7 : 0.22
      pose.updateMatrix()
      caps.setMatrixAt(i * 2 + k, pose.matrix)
    }
  }
  scene.add(columns, caps)
  // A heavy cornice frames the open roof.
  for (const [w, d, x, z] of [[HALF.x * 2, 2.4, 0, -HALF.z + 1.2], [HALF.x * 2, 2.4, 0, HALF.z - 1.2], [2.4, HALF.z * 2, -HALF.x + 1.2, 0], [2.4, HALF.z * 2, HALF.x - 1.2, 0]]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(w, 0.7, d), stone)
    beam.position.set(x, 6.35, z)
    scene.add(beam)
  }

  // The same rippling light plays on the sea overhead and, faintly, across the floor.
  const time = { value: 0 }
  const ripple = (strength, base) => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: base ? THREE.NormalBlending : THREE.AdditiveBlending,
    uniforms: { time },
    vertexShader: 'varying vec2 p; void main() { vec4 w = modelMatrix * vec4(position, 1.); p = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `
      uniform float time; varying vec2 p;
      void main() {
        vec2 q = p * .8 + vec2(31., 47.), i = q;
        float c = 0.;
        for (int n = 1; n < 4; n++) {
          float t = time * .5 * (1. - 1.7 / float(n + 1));
          i = q + vec2(cos(t - i.x) + sin(t + i.y), sin(t - i.y) + cos(t + i.x));
          c += 1. / length(vec2(q.x / (sin(i.x + t) + .001), q.y / (cos(i.y + t) + .001)) + .001) ;
        }
        float light = pow(clamp(1.17 - 1. / (1. + c * .55), 0., 1.), 3.);
        vec3 color = mix(vec3(.02, .35, .42), vec3(.6, 1., .9), light);
        gl_FragColor = ${base ? 'vec4(color, 1.)' : `vec4(vec3(.55, 1., .85) * light * ${strength.toFixed(2)}, 1.)`};
        #include <colorspace_fragment>
      }`,
  })
  const surface = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), ripple(1, true))
  surface.rotation.x = Math.PI / 2
  surface.position.y = 13
  const caustics = new THREE.Mesh(new THREE.PlaneGeometry(HALF.x * 2, HALF.z * 2), ripple(0.16, false))
  caustics.rotation.x = -Math.PI / 2
  caustics.position.y = 0.02
  scene.add(surface, caustics)
  const shaftMaterial = new THREE.MeshBasicMaterial({ color: 0xbafff0, transparent: true, opacity: 0.045, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })
  for (let i = 0; i < 4; i++) {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.7, 9, 12, 1, true), shaftMaterial)
    shaft.position.set(-5.4 + i * 3.6, 4, i % 2 ? 2 : -2.4)
    shaft.rotation.z = 0.2
    scene.add(shaft)
  }

  const fishShape = new THREE.BufferGeometry()
  fishShape.setAttribute('position', new THREE.Float32BufferAttribute([0.5, 0, 0, 0, 0.18, 0.06, -0.35, 0, 0, 0.5, 0, 0, -0.35, 0, 0, 0, -0.18, 0.06, 0.5, 0, 0, -0.35, 0, 0, 0, 0.18, -0.06, 0.5, 0, 0, 0, -0.18, -0.06, -0.35, 0, 0, -0.3, 0, 0, -0.65, 0.2, 0, -0.65, -0.2, 0], 3))
  fishShape.computeVertexNormals()
  const fish = new THREE.InstancedMesh(fishShape, new THREE.MeshLambertMaterial({ color: 0xffb36b, emissive: 0x7a3a18, side: THREE.DoubleSide }), 16)
  fish.frustumCulled = false
  scene.add(fish)

  return now => {
    time.value = now
    for (let i = 0; i < 16; i++) {
      const a = now * (0.12 + i % 4 * 0.02) + i * 0.8, r = 7 + i % 5
      pose.position.set(Math.cos(a) * r, 9.5 + i % 4 * 0.6 + Math.sin(now + i) * 0.2, Math.sin(a) * r * 0.7)
      pose.rotation.set(0, -a - Math.PI / 2 + Math.sin(now * 6 + i) * 0.15, 0)
      pose.scale.setScalar(0.45 + i % 3 * 0.2)
      pose.updateMatrix()
      fish.setMatrixAt(i, pose.matrix)
    }
    fish.instanceMatrix.needsUpdate = true
  }
}
