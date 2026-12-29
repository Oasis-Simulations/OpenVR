import * as THREE from 'three'

// Project the static triangles onto the ground along the sun direction. Keeping
// the highest caster in each texel lets walls receive shadows too. This runs
// once at scene creation, with no render targets or per-eye shadow passes.
const span = 40
const size = 1024
const sun = new THREE.Vector3(9, 10, 5)
export const finish = { plaster: 0, steel: 1, timber: 2, paint: 3, glass: 4, sea: 5, stone: 6, stencil: 7 }

// One seamless, mipmapped tile shared by the whole scene. Four frequency
// bands let the lighting mix aggregate, pitting and stains without evaluating
// procedural noise at every pixel of each eye.
function weatherTexture() {
  const n = 512
  const data = new Uint8Array(n * n * 4)
  let seed = 175
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed >>> 24
  }
  for (let i = 0; i < data.length; i += 4) data[i] = random()
  const blend = t => t * t * (3 - 2 * t)
  for (const [side, channel, weight] of [[64, 1, .6], [128, 1, .4], [16, 2, .68], [32, 2, .32], [4, 3, .55], [8, 3, .45]]) {
    const field = Uint8Array.from({ length: side * side }, random)
    for (let y = 0; y < n; y++) {
      const v = y * side / n, f = blend(v % 1)
      const a = Math.floor(v) * side, b = (a + side) % field.length
      for (let x = 0; x < n; x++) {
        const u = x * side / n, g = blend(u % 1)
        const i = Math.floor(u), j = (i + 1) % side
        const low = field[a+i] * (1-g) + field[a+j] * g
        const high = field[b+i] * (1-g) + field[b+j] * g
        data[4 * (y*n + x) + channel] += weight * (low * (1-f) + high * f)
      }
    }
  }
  const texture = new THREE.DataTexture(data, n, n)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

// Existing geometry also carries the stencilled port signs. Keep a single
// sheet of lettering for all docks, so signs do not need additional draws.
function signs() {
  if (typeof document === 'undefined') return null
  const image = document.createElement('canvas')
  image.width = 512
  image.height = 1024
  const c = image.getContext('2d')
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  for (const [i, title] of ['PORT    03', 'A - 17', 'HX 238', '07', 'C A R G O', 'CAUTION', '02', 'DOCK  5'].entries()) {
    c.fillStyle = i === 5 ? '#251e16' : '#f2e8cf'
    c.font = 'bold 108px Arial, sans-serif'
    c.fillText(title, 256, 128 * i + 70, 456)
  }
  const texture = new THREE.CanvasTexture(image)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

// Ground occlusion from wall and cargo footprints. It also darkens the bases
// of props without smearing a projected shadow up their entire front face.
function bakeContact(boxes) {
  const n = 512, scale = n / 32
  const pixels = new Uint8Array(n * n)
  for (const { minX, maxX, minZ, maxZ } of boxes) {
    for (let j = Math.max(0, Math.floor((minZ + 15) * scale)); j < Math.min(n, (maxZ + 17) * scale); j++) {
      const z = (j + 0.5) / scale - 16
      for (let i = Math.max(0, Math.floor((minX + 15) * scale)); i < Math.min(n, (maxX + 17) * scale); i++) {
        const x = (i + 0.5) / scale - 16
        const dx = Math.max(minX - x, x - maxX, 0), dz = Math.max(minZ - z, z - maxZ, 0)
        const falloff = Math.max(0, 1 - Math.sqrt(dx * dx + dz * dz))
        pixels[j * n + i] = Math.max(pixels[j * n + i], 210 * falloff ** 4)
      }
    }
  }
  const texture = new THREE.DataTexture(pixels, n, n, THREE.RedFormat)
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

function bakeSun(positions, indices) {
  const pixels = new Uint8Array(size * size)
  const projected = new Float32Array(positions.length)
  for (let i = 0; i < positions.length; i += 3) {
    const height = positions[i + 1]
    projected[i] = (positions[i] - height * sun.x / sun.y + 20) * (size / span) - 0.5
    projected[i + 1] = height * 15
    projected[i + 2] = (positions[i + 2] - height * sun.z / sun.y + 22) * (size / span) - 0.5
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = 3 * indices[i], b = 3 * indices[i + 1], c = 3 * indices[i + 2]
    const x = projected[a], z = projected[a + 2], y = projected[a + 1]
    const bx = projected[b], bz = projected[b + 2], by = projected[b + 1]
    const cx = projected[c], cz = projected[c + 2], cy = projected[c + 1]
    if (Math.max(y, by, cy) < 1) continue
    const dyB = by - y, dyC = cy - y
    const area = (bx - x) * (cz - z) - (bz - z) * (cx - x)
    if (Math.abs(area) < 1e-5) continue
    const minX = Math.max(0, Math.ceil(Math.min(x, bx, cx)))
    const maxX = Math.min(size - 1, Math.floor(Math.max(x, bx, cx)))
    const minZ = Math.max(0, Math.ceil(Math.min(z, bz, cz)))
    const maxZ = Math.min(size - 1, Math.floor(Math.max(z, bz, cz)))
    const du = (cz - z) / area, dv = (z - bz) / area
    for (let row = minZ; row <= maxZ; row++) {
      let u = (minX - x) * du + (row - z) * (x - cx) / area
      let v = (minX - x) * dv + (row - z) * (bx - x) / area
      for (let col = minX; col <= maxX; col++, u += du, v += dv) {
        if (u < 0 || v < 0 || u + v > 1) continue
        const offset = row * size + col
        const depth = y + dyB * u + dyC * v
        if (depth > pixels[offset]) pixels[offset] = Math.min(depth, 255)
      }
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RedFormat)
  texture.needsUpdate = true
  return texture
}

// A single vertex-colour batch for the architecture, props and landscape.
export function scenery(scene) {
  const positions = [], normals = [], colors = [], indices = []
  const types = [], faces = [], weather = weatherTexture()
  const point = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0)
  const normal = new THREE.Vector3(), tint = new THREE.Color()
  const transform = new THREE.Matrix4(), normalMatrix = new THREE.Matrix3()
  const cube = new THREE.BoxGeometry()
  const tube = new THREE.CylinderGeometry(1, 1, 1, 8, 1).toNonIndexed()
  tube.computeVertexNormals()
  const scale = new THREE.Vector3(), rotation = new THREE.Quaternion()

  function append(geometry, colour, centre, dimensions, orientation, kind = 0) {
    const start = positions.length / 3
    transform.compose(centre, orientation, dimensions)
    normalMatrix.getNormalMatrix(transform)
    tint.set(colour)
    const attributes = geometry.attributes
    for (let i = 0; i < attributes.position.count; i++) {
      point.fromBufferAttribute(attributes.position, i).applyMatrix4(transform)
      normal.fromBufferAttribute(attributes.normal, i).applyNormalMatrix(normalMatrix)
      positions.push(point.x, point.y, point.z)
      normals.push(normal.x, normal.y, normal.z)
      colors.push(tint.r, tint.g, tint.b)
      types.push(kind)
      if (geometry === cube) {
        const w = Math.abs(attributes.normal.getX(i)) > .5 ? dimensions.z : dimensions.x
        const h = Math.abs(attributes.normal.getY(i)) > .5 ? dimensions.z : dimensions.y
        faces.push(attributes.uv.getX(i), attributes.uv.getY(i), w, h)
      } else faces.push(.5, .5, 1, 1)
    }
    if (geometry.index) {
      for (const i of geometry.index.array) indices.push(start + i)
    } else {
      for (let i = 0; i < attributes.position.count; i++) indices.push(start + i)
    }
  }

  function box(x, y, z, width, height, depth, colour, yaw = 0, pitch = 0, roll = 0, kind = 0) {
    rotation.setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ'))
    append(cube, colour, point.set(x, y, z), scale.set(width, height, depth), rotation, kind)
  }

  function rod(a, b, radius, colour) {
    const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b)
    const length = from.distanceTo(to)
    const centre = from.clone().lerp(to, 0.5)
    rotation.setFromUnitVectors(up, to.sub(from).normalize())
    append(tube, colour, centre, scale.set(radius, length, radius), rotation, 1)
  }

  function finish(boxes) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geometry.setAttribute('kind', new THREE.Float32BufferAttribute(types, 1))
    geometry.setAttribute('face', new THREE.Float32BufferAttribute(faces, 4))
    geometry.setIndex(indices)
    const material = new THREE.ShaderMaterial({
      uniforms: {
        sunDepth: { value: bakeSun(positions, indices) },
        contactMap: { value: bakeContact(boxes) },
        weather: { value: weather },
        signs: { value: signs() },
        sunlight: { value: sun },
        texel: { value: 1 / size },
        span: { value: span },
      },
      vertexColors: true,
      vertexShader: `
        uniform vec3 sunlight;
        attribute float kind;
        attribute vec4 face;
        varying vec3 positionWS, albedo, surface;
        varying vec4 panel;
        varying float finish;
        void main() {
          positionWS = position;
          panel = face;
          finish = kind;
          surface = normal;
          albedo = color;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        uniform sampler2D sunDepth, contactMap, weather, signs;
        uniform vec3 sunlight;
        uniform float texel, span;
        varying vec3 positionWS, albedo, surface;
        varying vec4 panel;
        varying float finish;
        float sunVisibility() {
          vec2 uv = (positionWS.xz - positionWS.y * sunlight.xz / sunlight.y + vec2(20.,22.)) / span;
          if (any(lessThan(uv, vec2(0.))) || any(greaterThan(uv, vec2(1.)))) return 1.;
          vec2 p = uv / texel - .5;
          vec2 f = fract(p);
          vec2 base = (floor(p) + .5) * texel;
          vec4 samples = vec4(
            texture2D(sunDepth, base).r,
            texture2D(sunDepth, base + vec2(texel,0.)).r,
            texture2D(sunDepth, base + vec2(0.,texel)).r,
            texture2D(sunDepth, base + texel).r);
          vec4 lit = step(samples, vec4((positionWS.y + .098) / 17.));
          return mix(mix(lit.x, lit.y, f.x), mix(lit.z, lit.w, f.x), f.y);
        }
        void main() {
          vec3 n = normalize(surface);
          vec3 eye = normalize(cameraPosition - positionWS);
          vec3 absN = abs(n);
          vec2 plane = absN.y > .6 ? positionWS.xz :
            (absN.x > absN.z ? positionWS.zy : positionWS.xy);
          vec4 grain = texture2D(weather, plane * .52);
          vec4 stain = texture2D(weather, plane * .139 + .67);
          vec2 dist = min(panel.xy, 1.-panel.xy) * panel.zw;
          float edge = min(dist.x, dist.y);
          float rim = 1.-smoothstep(0.,.014 + fwidth(edge), edge);
          float pit = dot(grain.rgb - .5, vec3(.27,.32,.24));
          float dirt = smoothstep(.49,.82, dot(stain.gba, vec3(.31,.33,.36)) + pit * .42);
          vec3 color = albedo * (1. + pit + .19 * (grain.a - .5) + .24 * (stain.a - .5));
          color *= mix(vec3(1.), vec3(.56,.49,.45), dirt);
          float glint = 0.;
          if (finish < .5) {
            // Water tracks on plaster beneath the parapets.
            float drips = texture2D(weather, plane * vec2(.63,.041)).g;
            color *= 1.-.18 * smoothstep(.53,.95, drips) * stain.a;
            color *= 1. + .12 * rim;
          } else if (finish < 1.5 || finish >= 6.5) {
            // Pitted paint, exposed steel and orange oxidation along seams.
            float worn = smoothstep(.61, .89, rim * .55 + dirt * .45 + grain.r * .31 + pit);
            color = mix(color, mix(vec3(.18,.06,.02),vec3(.46,.45,.39),grain.b), worn);
            color *= .91 + .24 * grain.b;
            if (finish >= 6.5) {
              vec4 ink = texture2D(signs, vec2(panel.x, (14.-finish + panel.y) / 8.));
              color = mix(color, ink.rgb, ink.a * (1. - .64 * worn));
            }
            glint = .075 + .16 * rim;
          } else if (finish < 2.5) {
            vec4 fibres = texture2D(weather, plane * vec2(.13, 2.65));
            color *= .53 + fibres.g * .61 + fibres.b * .32 + rim * .13;
          } else if (finish < 3.5) {
            float worn = smoothstep(.52,.71,grain.g * .31 + grain.r * .25 + stain.b * .44 + rim * .2);
            color = mix(color,vec3(.34,.33,.31),worn);
          } else if (finish < 4.5) {
            glint = .24;
            color += vec3(.08,.14,.19) * smoothstep(-.03,.17,reflect(-eye,n).y);
          } else if (finish < 5.5) {
            float wave = texture2D(weather, plane * vec2(.13,.98)).g;
            color += vec3(.67,.81,.85) * smoothstep(.66,.91,wave + grain.a * .12);
            glint = .36;
          } else {
            color *= 1. - .33 * (1. - smoothstep(0.,.075,edge));
            color *= 1. + pit * .7;
            // Tyre wear in the main lane.
            float ruts = 1.-smoothstep(.035,.19,abs(abs(positionWS.x)-1.09-.28*stain.b));
            color *= 1. - .4 * ruts * grain.b;
          }
          vec3 sun = normalize(sunlight);
          float light = max(0.,dot(n,sun)) * sunVisibility();
          vec3 ambient = vec3(.34,.405,.506) * (.92 + n.y * .23);
          vec3 c = color * (ambient + vec3(1.14,.976,.77) * light);
          float sheen = pow(max(0.,dot(normalize(eye+sun),n)),24.);
          c += glint * (light * sheen + .19 * pow(max(0.,1. - abs(dot(eye,n))),3.));
          float contact = texture2D(contactMap, positionWS.xz / 32. + .5).r;
          c *= 1. - contact * (1. - smoothstep(-.13,.69,positionWS.y));
          c *= .86 + .14 * smoothstep(-.1,3.5,positionWS.y);
          float distanceToEye = distance(cameraPosition, positionWS);
          c = mix(c, vec3(.56,.68,.79), .79 * smoothstep(11., 57., distanceToEye));
          gl_FragColor = vec4(c, 1.);
          #include <colorspace_fragment>
        }`,
    })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = 'Dockyard · harbor'
    scene.add(mesh)
    scene.add(new THREE.HemisphereLight(0xe1f4ff, 0xffd4bf, 2.05))
    const light = new THREE.DirectionalLight(0xffefd0, 2.1)
    light.position.copy(sun)
    scene.add(light)
  }
  return { append, box, rod, finish, weather }
}
