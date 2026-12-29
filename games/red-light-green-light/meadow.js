import * as THREE from 'three'
import { COURSE, WIDTH, elevation, randomSource } from './race.js'
import { groundHeight } from './landscape.js'

// A small, world-aligned contact map shades both the lawn and blade tips.
// On mobile and in stereo it also approximates the long sun shadows, avoiding
// a second draw of every nearby athlete into a depth map.
function contactShadows() {
  const size = 256,
    density = 7
  const pixels = new Uint8Array(size * size)
  const map = new THREE.DataTexture(pixels, size, size, THREE.RedFormat)
  map.minFilter = map.magFilter = THREE.LinearFilter
  const offset = new THREE.Vector3(0, 0, density / size)
  const uniforms = { contacts: { value: map }, contactOffset: { value: offset } }
  function shadow(x, y, rx, ry, dark, slope = 0) {
    const halfY = ry + Math.abs(slope * rx)
    const lowX = Math.max(1, Math.floor(x - rx)),
      highX = Math.min(size - 2, Math.ceil(x + rx))
    const lowY = Math.max(1, Math.floor(y - halfY)),
      highY = Math.min(size - 2, Math.ceil(y + halfY))
    for (let i = lowX; i <= highX; i++) {
      const value = 1 - ((i - x) / rx) ** 2,
        center = y + (i - x) * slope
      for (let j = lowY; j <= highY; j++) {
        const f = value - ((j - center) / ry) ** 2
        if (f <= 0) continue
        const index = j * size + i
        pixels[index] = Math.max(pixels[index], dark * f * f)
      }
    }
  }
  function update(race, low) {
    const ox = size / 2 - Math.round(race.player.x * density)
    const oy = size / 2 - Math.round(race.player.s * density)
    offset.set((ox + 0.5) / size, (oy + 0.5) / size, density / size)
    pixels.fill(0)
    function draw(p) {
      const x = ox + p.x * density,
        y = oy + p.s * density
      if (x < -18 || y < -15 || x > size + 12 || y > size + 15) return
      const down = Math.min(1, (p.fallen || 0) * 1.5)
      shadow(x, y - 3 * down, 5.6, 5.4 + 5.8 * down, 195)
      if (low && down < 1) {
        shadow(x + 6, y + 2, 10, 3.6, 157 * (1 - down), 0.36)
        shadow(x + 11, y + 4, 6, 4.2, 151 * (1 - down), 0.36)
      }
    }
    for (const p of race.people) draw(p)
    draw(race.player)
    map.needsUpdate = true
  }
  return { uniforms, update }
}
const contactShader = /* glsl */ `
  uniform sampler2D contacts;
  uniform vec3 contactOffset;
  float occlusion(vec2 p){
    return texture2D(contacts,contactOffset.xy+p*contactOffset.z).r;
  }
`

// Two nested patches wrap at their edges, far enough away that the blades
// are already below the turf. Their roots never slide as the player moves.
function bladePatch(scene, seed, radius, count, near, shadows, compact) {
  const random = randomSource(seed)
  const geometry = new THREE.InstancedBufferGeometry()
  const points = near
    ? [-1, 0, 0, 1, 0, 0, -0.7, 0.56, 0, 0.7, 0.56, 0, 0, 1, 0]
    : [-1, 0, 0, 1, 0, 0, 0, 1, 0]
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  geometry.setIndex(near ? [0, 1, 2, 1, 3, 2, 2, 3, 4] : [0, 1, 2])
  geometry.computeVertexNormals()
  const offsets = new Float32Array(count * 4)
  for (let i = 0; i < offsets.length; i++) offsets[i] = random()
  geometry.setAttribute('grass', new THREE.InstancedBufferAttribute(offsets, 4))
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide })
  const center = new THREE.Vector2()
  const wind = { value: 0 }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shadows.uniforms, {
      center: { value: center },
      wind,
      radius: { value: radius },
      bladeWidth: { value: compact ? 0.049 : near ? 0.01 : 0.023 },
    })
    shader.vertexShader =
      contactShader +
      /* glsl */ `
      uniform float wind;
      uniform vec2 center;
      uniform float radius;
      uniform float bladeWidth;
      attribute vec4 grass;
      varying vec3 bladeColor;
      float terrain(float s){
        float u = clamp((s - 4.) / 96., 0., 1.);
        return 13.5 * u * u * (3.-2.*u) + .38*sin(12.56637*u)*sin(3.14159*u);
      }
    ` +
      shader.vertexShader
        .replace(
          '#include <beginnormal_vertex>',
          /* glsl */ `
        float t = position.y;
        vec2 rel = mod(grass.xy*2.*radius - center + radius, 2.*radius) - radius;
        vec2 root = center + rel;
        float distanceToEye = length(rel);
        float seed = grass.z;
        vec2 axis = vec2(cos(seed*6.283),sin(seed*6.283));
        vec3 objectNormal = normalize(vec3(axis.x*.46,1.,axis.y*.46));
        float tuft = sin(2.76*root.y+cos(4.*root.x))+sin(3.14*root.x+.52*root.y);
        float h = (.13 + grass.w*.18 + tuft*.037);
        float shadow = occlusion(root);
        h *= 1. - .38*shadow;
        h *= 1. - smoothstep(radius*.64,radius,distanceToEye);
        if (abs(root.x)>18.18 || root.y>108. || root.y< -8.) h = 0.;
        if (abs(root.y-100.) < .42) h = .0;
        float gust = .18*sin(wind*1.8+root.x*1.5+root.y) + .12*sin(wind*2.4+root.y*3.6);
        float width = bladeWidth * (.64 + seed*.8);
        vec2 centerline = root + t*h*(.45*axis + t*vec2(.26+gust,.06));
        centerline += position.x * vec2(-axis.y,axis.x) * width;
        vec3 base = mix(vec3(.014,.068,.010), vec3(.035,.125,.017),seed);
        vec3 tip = mix(vec3(.056,.32,.042),vec3(.235,.57,.052),grass.w);
        bladeColor = mix(base,tip,t) * (.79 + .27*seed + .096*tuft) * (1.-.92*shadow);
      `,
        )
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `
        vec3 transformed = vec3(centerline.x, terrain(root.y) + h*t-.013, -centerline.y);
      `,
        )
    shader.fragmentShader =
      'varying vec3 bladeColor;\n' +
      shader.fragmentShader
        .replace('#include <map_fragment>', 'diffuseColor.rgb = bladeColor;')
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);')
  }
  const patch = new THREE.Mesh(geometry, material)
  patch.frustumCulled = false
  patch.receiveShadow = true
  scene.add(patch)
  return (player, time, low) => {
    wind.value = time
    center.set(player.x, player.s)
    geometry.instanceCount = compact ? Math.floor(count * 0.055) : low ? Math.floor(count * 0.48) : count
  }
}

function flowers(scene) {
  const random = randomSource(654321)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const c = canvas.getContext('2d')
  c.translate(64, 64)
  for (let i = 0; i < 13; i++) {
    c.rotate((Math.PI * 2) / 13)
    c.fillStyle = i % 2 ? '#fffce2' : '#fff'
    c.beginPath()
    c.ellipse(33, 0, 25, 8, 0, 0, Math.PI * 2)
    c.fill()
  }
  c.fillStyle = '#ffba14'
  c.beginPath()
  c.arc(0, 0, 18, 0, Math.PI * 2)
  c.fill()
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  const bloom = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide, alphaTest: 0.44 }),
    2600,
  )
  const stem = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ color: 0x617929, side: THREE.DoubleSide }),
    2600,
  )
  const m = new THREE.Object3D()
  let count = 0
  for (let i = 0; i < 280; i++) {
    const cx = (random() * 2 - 1) * WIDTH
    const cs = random() * (COURSE + 9) - 8
    const n = 1 + random() * 10
    for (let k = 0; k < n; k++) {
      const x = cx + (random() - 0.5) * 1.15,
        s = cs + (random() - 0.5) * 0.83
      const h = 0.16 + 0.19 * random(),
        w = 0.034 + random() * 0.044
      m.position.set(x, elevation(s) + h * 0.5, -s)
      m.scale.set(0.006, h, 1)
      m.rotation.set(0, random() * Math.PI, 0)
      m.updateMatrix()
      stem.setMatrixAt(count, m.matrix)
      m.position.y += h * 0.5
      m.rotation.set(-Math.PI * 0.5 + (random() - 0.5) * 2, (random() - 0.5) * 1.7, random())
      m.scale.setScalar(w)
      m.updateMatrix()
      bloom.setMatrixAt(count, m.matrix)
      if (random() < 0.18) bloom.setColorAt(count, new THREE.Color(0xffd752))
      count++
    }
  }
  stem.count = bloom.count = count
  bloom.receiveShadow = true
  scene.add(bloom, stem)
}

export function meadow(scene, turf, compact) {
  const shadows = contactShadows()
  const geo = new THREE.PlaneGeometry(216, 266, 72, 166)
  geo.rotateX(-Math.PI / 2)
  const p = geo.attributes.position
  const colors = []
  for (let i = 0; i < p.count; i++) {
    // Use metre spacing on the course and a coarser grid in the woods.
    const x = p.getX(i),
      row = Math.floor(i / 73)
    const s = row < 33 ? COURSE + (33 - row) * 2.75 : row > 133 ? (133 - row) * 2.75 : 133 - row
    p.setXYZ(i, x, groundHeight(x, s), -s)
    geo.attributes.uv.setXY(i, x / 4.7, s / 4.7)
    const edge = Math.max(Math.abs(x) - WIDTH, s - 115, -s - 12, 0)
    const shade = 1 - 0.67 * THREE.MathUtils.smoothstep(edge, 9, 41)
    const variation = (1 + 0.13 * Math.sin(x * 1.63 + s * 0.42) * Math.sin(s * 0.82)) * shade
    colors.push(0.39 * variation, 1.04 * variation, 0.22 * variation)
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  turf.wrapS = turf.wrapT = THREE.RepeatWrapping
  turf.colorSpace = THREE.SRGBColorSpace
  turf.anisotropy = 8
  const grass = new THREE.MeshLambertMaterial({ map: turf, vertexColors: true })
  grass.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shadows.uniforms)
    shader.vertexShader =
      'varying vec2 ground;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      ground = vec2(position.x,-position.z);
    `,
      )
    shader.fragmentShader =
      contactShader +
      'varying vec2 ground;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      diffuseColor.rgb *= 1.-.96*occlusion(ground);
      diffuseColor.rgb *= mix(vec3(.43,.53,.56),vec3(.94,1.13,1.1),smoothstep(3.,22.,vViewPosition.z));
    `,
      )
  }
  const floor = new THREE.Mesh(geo, grass)
  floor.receiveShadow = true
  scene.add(floor)
  const close = bladePatch(scene, 762, 6.7, 69000, true, shadows, compact)
  const middle = bladePatch(scene, 142, 17, 118000, false, shadows, compact)
  flowers(scene)
  return (race, time, low) => {
    shadows.update(race, low)
    close(race.player, time, low)
    middle(race.player, time, low)
  }
}
