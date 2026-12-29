import * as THREE from 'three'
import motions from './assets/motion.bin'
import { makeKit } from './kit.js'
import { PEOPLE, SPEED, clamp, elevation } from './race.js'

const JOINTS = 22
const STRIDE = JOINTS * 12
const frames = Float32Array.from(
  new Int16Array(motions.buffer, motions.byteOffset, motions.length / 2),
  (n) => n / 8192,
)

// A single texture holds the 3x4 joint transforms of the entire field. Blend
// the sampled clips once per athlete, never once per vertex or per eye.
function pose(p, array, dest) {
  const idle = 60 * (p.idle % 1)
  const stride = 32 * (p.stride % 1)
  const run = p.pace > 4.88 ? 60 : 92
  const falling = p.fallen !== null
  const fall = falling ? Math.min(54.99, p.fallen * (32 + (p.bib % 12))) : 0
  const a = falling ? 124 + Math.floor(fall) : Math.floor(idle)
  const b = falling ? a + 1 : (a + 1) % 60
  const c = run + Math.floor(stride)
  const d = run + ((Math.floor(stride) + 1) % 32)
  const x = falling ? fall % 1 : idle % 1
  const y = stride % 1
  const lean = falling ? p.lean * Math.max(0, 1 - p.fallen * 11) : p.lean
  for (let i = 0; i < STRIDE; i++) {
    const rest = frames[a * STRIDE + i] * (1 - x) + frames[b * STRIDE + i] * x
    const run = frames[c * STRIDE + i] * (1 - y) + frames[d * STRIDE + i] * y
    array[dest + i] = rest + lean * (run - rest)
  }
  // Turn heads independently about the neck while waiting.
  const look = falling ? 0 : Math.sin(p.bib * 13.3 + p.idle * 1.42) * 0.36 * (1 - lean)
  const s = Math.sin(look),
    t = Math.cos(look)
  for (let row = dest + 5 * 12; row < dest + 6 * 12; row += 4) {
    const x = array[row],
      z = array[row + 2]
    array[row] = x * t - z * s
    array[row + 2] = x * s + z * t
  }
}

function numerals() {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 160
  const c = canvas.getContext('2d')
  c.fillStyle = '#fff'
  c.textAlign = 'center'
  c.font = '700 181px "Barlow Condensed"'
  for (let digit = 0; digit < 10; digit++) c.fillText(String(digit), (digit + 0.5) * 102.4, 142, 92)
  const map = new THREE.CanvasTexture(canvas)
  map.flipY = false
  map.anisotropy = 4
  return map
}

const attributes = /* glsl */ `
  attribute vec4 joint;
  attribute vec3 athlete;
  uniform highp sampler2D poses;
  varying vec3 vKit;
  varying vec4 vCloth;
  mat4x3 bone(int id) {
    ivec2 address = ivec2(id*3, int(athlete.x));
    return transpose(mat3x4(
      texelFetch(poses, address, 0),
      texelFetch(poses, address + ivec2(1,0), 0),
      texelFetch(poses, address + ivec2(2,0), 0)
    ));
  }
`
const skin = /* glsl */ `
  mat4x3 animated = bone(int(joint.x)) * (1.0-joint.z) + bone(int(joint.y)) * joint.z;
  vKit = vec3(uv, joint.w);
  vCloth = vec4(position.x, position.z, athlete.yz);
`
const fabric = /* glsl */ `
  uniform sampler2D faces;
  uniform sampler2D digits;
  varying vec3 vKit;
  varying vec4 vCloth;

  float ink(vec2 st, float bib) {
    vec2 p = vec2(st.x*3.0, st.y);
    float place = floor(p.x);
    float d = place < 1. ? floor(bib / 100.) : (place < 2. ? mod(floor(bib / 10.), 10.) : mod(bib,10.));
    vec2 uv = vec2((d+fract(p.x)) * 0.1, p.y);
    return textureLod(digits, uv, max(0., log2(vViewPosition.z * 1.1))).a;
  }
  vec3 uniformColor() {
    int part = int(vKit.z+0.5);
    if (part >= 4) {
      vec4 sampleColor = texture2D(faces, vKit.xy);
      if (sampleColor.a < .32 && (part==6 || part==5)) discard;
      if (part==6) return sampleColor.rgb * vec3(.48,.46,.45) + vec3(.006,.004,.003);
      if (part==8) return sampleColor.rgb*1.28;
      return sampleColor.rgb * vec3(1.04,.91,.83);
    }
    float a = abs(vKit.x);
    float h = vKit.y;
    float x = vCloth.x;
    float z = vCloth.y;
    float bib = floor(vCloth.z+.5);
    vec3 blue = mix(vec3(.011,.071,.33),vec3(.013,.158,.62),vCloth.w);
    vec3 white = vec3(.91,.94,.94);
    vec3 color = blue;
    float shade = 1.;
    if (part == 0) {
      // Contrast shoulder yoke, welt, zipper and elastic waist.
      float seam = h + .19*abs(x);
      if (seam > 1.445) color *= 0.72;
      color = mix(color, white, .47*(1.-smoothstep(.002,.003+.0006*vViewPosition.z,abs(seam-1.445))));
      if (h < .947) color *= .56;
      if (z>0. && a < .006) color = vec3(.025,.052,.086);
      if (z>0. && a < .0015) color = vec3(.59,.61,.64);
      if (z<-.06) {
        vec2 p = vec2(.5 - x/.262,(1.384-h)/.156);
        if (p.x>-.042 && p.x<1.042 && p.y>-.065 && p.y<1.065) {
          color *= .52;
          if (p.x>0. && p.x<1. && p.y>0. && p.y<1.) color = mix(color, white, ink(p,bib));
        }
      } else if (z>.06) {
        vec2 p = vec2(.5 + (x-.091)/.093,(1.363-h)/.06);
        if (p.x>0. && p.x<1. && p.y>0. && p.y<1.) color = mix(color, white, ink(p,bib));
      }
      shade *= .72 + .28*smoothstep(.918,1.25,h);
      shade *= 1. - .52*smoothstep(.1,.20,a)*(1.-smoothstep(1.32,1.45,h));
      shade *= .87 + .13*smoothstep(.0,.028,abs(h-.957));
      float folds = sin(90.*h + x*53.+sin(x*41.)) + .6*sin(168.*h-33.*x+sin(x*62.));
      shade *= 1. + .09*folds*(1.-smoothstep(1.11,1.28,h));
    } else if (part==1 || part==2) {
      bool arm = part==1;
      float edge = arm ? .192 : .17;
      if (arm && h>.704 || !arm && h<.17) color *= .6;
      else if (a<1.) {
        float aa = clamp(fwidth(a)*.64,.012,.24);
        float mark = min(a-edge, abs(a-edge-.133)-.034);
        color = mix(white,color,smoothstep(-aa,aa,mark));
      }
      if (!arm) shade *= .68 + .18*smoothstep(.1,.55,h);
    } else {
      color *= .5;
      if (h > 1.518 && h<1.527) color = white;
    }
    // Woven nylon has a subtle, distance-faded variation in reflectance.
    float weave = fract(52.982 * fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))));
    return color * shade * (1. + (weave-.5)*.105);
  }
`

function kitMaterials(poses, faces) {
  const digits = numerals()
  const material = new THREE.MeshPhongMaterial({
    color: 0xffffff,
    specular: 0x232733,
    shininess: 18,
    side: THREE.DoubleSide,
  })
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })
  for (const mat of [material, depth]) {
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        poses: { value: poses },
        digits: { value: digits },
        faces: { value: faces },
      })
      shader.vertexShader =
        attributes +
        shader.vertexShader
          .replace('#include <uv_vertex>', skin)
          .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = mat3(animated) * normal;')
          .replace('#include <begin_vertex>', 'vec3 transformed = animated * vec4(position,1.);')
      if (mat === material) {
        shader.fragmentShader = shader.fragmentShader
          .replace('void main() {', fabric + '\nvoid main() {')
          .replace('#include <map_fragment>', 'diffuseColor.rgb = uniformColor();')
      }
    }
    mat.customProgramCacheKey = () => (mat === material ? 'kit' : 'kit-depth')
  }
  return { material, depth }
}

export function makeCrowd(scene, faces, compact) {
  // Each texture row holds the pose of one runner, including the player.
  const rows = PEOPLE
  const transforms = new Float32Array(rows * STRIDE)
  const poses = new THREE.DataTexture(transforms, JOINTS * 3, rows, THREE.RGBAFormat, THREE.FloatType)
  const { material, depth } = kitMaterials(poses, faces)
  const batches = []
  for (let lod = 0; lod < 3; lod++) {
    for (let look = 0; look < 8; look++) {
      const geometry = makeKit(look, lod)
      const athlete = new THREE.InstancedBufferAttribute(new Float32Array(PEOPLE * 3), 3)
      geometry.setAttribute('athlete', athlete)
      const mesh = new THREE.InstancedMesh(geometry, material, PEOPLE)
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      mesh.frustumCulled = false
      mesh.receiveShadow = true
      mesh.castShadow = lod < 2
      mesh.customDepthMaterial = depth
      scene.add(mesh)
      batches.push({ mesh, athlete })
    }
  }

  const model = new THREE.Object3D()
  const geo = makeKit(0, 0, true)
  const playerIndex = PEOPLE - 1
  geo.setAttribute('athlete', new THREE.InstancedBufferAttribute(new Float32Array([playerIndex, 1, 0.8]), 3))
  const self = new THREE.InstancedMesh(geo, material, 1)
  self.frustumCulled = false
  self.receiveShadow = true
  self.castShadow = true
  self.customDepthMaterial = depth
  scene.add(self)
  const local = { pace: SPEED, fallen: null, bib: 1, idle: 0, stride: 0, lean: 0 }
  const playerBones = transforms.subarray(playerIndex * STRIDE)

  function update(race, low, eye, yaw, halfFov, dt) {
    // Keep the feet on the floor at different physical eye heights. The
    // game follows the head pose and never drives the headset from a clip.
    const { player } = race
    const floor = elevation(-eye.z)
    const height = eye.y - floor
    self.visible = race.phase !== 'shot' && height > 0.75
    if (self.visible) {
      local.stride = player.steps
      local.lean = race.phase === 'ready' ? 0 : THREE.MathUtils.damp(local.lean, player.speed / SPEED, 19, dt)
      pose(local, playerBones, 0)
      const scale = clamp(height / 1.64, 0.45, 1.3)
      const back = (0.145 + 0.24 * local.lean) * scale
      self.position.set(eye.x + Math.sin(yaw) * back, floor, eye.z + Math.cos(yaw) * back)
      self.rotation.y = yaw + Math.PI
      self.scale.set(scale, scale, scale)
    }
    const sn = Math.sin(yaw),
      cs = Math.cos(yaw)
    const edgeX = Math.cos(halfFov),
      edgeZ = Math.sin(halfFov)
    for (const { mesh } of batches) mesh.count = 0
    race.people.forEach((p, i) => {
      // InstancedMesh has only a single bounding volume per batch. Cull
      // individual athletes with a margin for moving limbs and cast shadows.
      const ds = p.s + eye.z,
        dx = p.x - eye.x
      const forward = ds * cs - dx * sn,
        side = dx * cs + ds * sn
      if (halfFov < Math.PI / 2 && Math.abs(side) * edgeX - forward * edgeZ > (low ? 1.65 : 3.5)) return
      const distance = Math.hypot(ds, dx)
      const lod = compact
        ? distance < 4
          ? 1
          : 2
        : distance < (low ? 2.95 : 4.7)
          ? 0
          : distance < (low ? 9.5 : 15)
            ? 1
            : 2
      const { mesh, athlete } = batches[lod * 8 + p.look]
      model.position.set(p.x, elevation(p.s) + 0.015, -p.s)
      const slope = elevation(p.s + 0.5) - elevation(p.s - 0.5)
      model.rotation.set(-slope, Math.PI - p.heading, 0, 'YXZ')
      model.scale.set(p.size * p.build, p.size, p.size)
      model.updateMatrix()
      mesh.setMatrixAt(mesh.count, model.matrix)
      athlete.setXYZ(mesh.count++, i, p.bib, (p.bib % 17) / 20 + 0.17)
      pose(p, transforms, i * STRIDE)
    })
    for (const { mesh, athlete } of batches) {
      mesh.visible = mesh.count > 0
      if (mesh.visible) {
        mesh.instanceMatrix.needsUpdate = true
        athlete.needsUpdate = true
      }
    }
    poses.needsUpdate = true
  }

  return { update, body: { mesh: self, bones: playerBones, local } }
}
