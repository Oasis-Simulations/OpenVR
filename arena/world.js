import * as THREE from 'three'
import { scenery, finish } from './world-mesh.js'

const cream = 0xe4d5b9, salt = 0xece5d2, brick = 0xbf6348, sand = 0xd5a877
const lagoon = 0x416b71, deep = 0x304854, dark = 0x2c3439, steel = 0x737d7d
const gold = 0xe5ad42, chalk = 0xf8edcc, halfPi = Math.PI / 2

export function buildWorld(scene) {
  const boxes = []
  const world = scenery(scene)
  const { box, rod } = world
  // All collision and cover geometry shares a floor plane at y=0.
  function solid(minX, maxX, minZ, maxZ, height, colour) {
    boxes.push({ minX, maxX, minZ, maxZ, height })
    box((minX + maxX) / 2, height / 2, (minZ + maxZ) / 2, maxX - minX, height, maxZ - minZ, colour)
  }

  // Facades in local coordinates: +x runs along the wall, +z faces the street.
  function facade(x, z, yaw = 0) {
    const c = Math.cos(yaw), s = Math.sin(yaw)
    return (u, y, v, w, h, d, colour, roll = 0, pitch = 0, kind = finish.steel) =>
      box(x + c * u + s * v, y, z - s * u + c * v, w, h, d, colour, yaw, pitch, roll, kind)
  }

  function house(x1, x2, z1, z2, height, colour) {
    solid(x1, x2, z1, z2, height, colour)
    const x = (x1 + x2) / 2, z = (z1 + z2) / 2, w = x2 - x1, d = z2 - z1
    box(x, 0.28, z, w + 0.08, 0.56, d + 0.08, 0x937f74)
    box(x, 0.6, z, w + 0.12, 0.08, d + 0.12, cream)
    box(x, height - 0.3, z, w + 0.14, 0.09, d + 0.14, 0xaa8066)
    box(x, height - 0.12, z, w + 0.34, 0.24, d + 0.34, salt)
    box(x, height + .04, z, w + .4, .055, d + .4, 0x976349)
    const pipeX = x2 - .35
    rod([pipeX, .16, z2 + .116], [pipeX, height - .33, z2 + .116], .071, 0x727571)
    for (let h = .36; h < height - .25; h += 1.3) {
      box(pipeX, h, z2 + .1, .17, .055, .197, dark)
    }
    box(pipeX, .17, z2 + .1, .21, .26, .22, 0x6c635c)
  }

  function window(f, u, y, shutters = true) {
    f(u, y, 0.045, 1.17, 1.57, 0.1, cream)
    f(u, y, 0.1, 1.01, 1.4, 0.045, dark)
    f(u, y + 0.02, 0.135, 0.84, 1.21, 0.03, 0x1e3745, 0, 0, finish.glass)
    f(u, y, 0.16, 0.055, 1.35, 0.065, lagoon)
    f(u, y + 0.22, 0.16, 0.92, 0.07, 0.07, lagoon)
    f(u, y - 0.84, 0.075, 1.45, 0.13, 0.39, salt)
    if (!shutters) return
    for (const side of [-1, 1]) {
      const x = u + side * 0.81
      f(x, y, 0.115, 0.485, 1.42, 0.14, deep, 0, 0, finish.timber)
      for (let i = 0; i < 12; i++) f(x, y - 0.61 + i * 0.11, 0.19, 0.38, 0.094, 0.044, lagoon, 0, -.38, finish.timber)
      for (const side of [-1,1]) f(x + side * .217, y, .19, .048, 1.42, .066, lagoon)
    }
  }

  function awning(f, u, y, w, accent) {
    const stripes = 11
    for (let i = 0; i < stripes; i++) {
      const x = u + (i + 0.5 - stripes / 2) * w / stripes
      const colour = i % 2 ? salt : accent
      f(x, y, 0.52, w / stripes, 0.05, 1.22, colour, 0, 0.36)
      f(x, y - 0.31, 1.08, w / stripes, 0.21, 0.05, colour)
    }
    for (const side of [-1, 1]) f(u + side * w * 0.45, y - 0.47, 0.5, 0.06, 0.06, 1.08, dark, 0, -0.37)
  }

  function garage(f, width, height) {
    f(0, height / 2, 0.07, width + 0.3, height, 0.18, dark)
    f(0, height / 2, 0.17, width, height - 0.14, 0.06, deep)
    for (let y = .12; y < height; y += .145) f(0, y, .21, width, .026, .04, 0x587079)
    for (const side of [-1, 1]) {
      f(side * (width / 2 + 0.15), height / 2, 0.12, 0.25, height, 0.34, cream)
      f(side * (width / 2 + 0.15), 0.57, 0.17, 0.27, 1.14, 0.3, gold)
      for (let j = 0; j < 4; j++) f(side * (width / 2 + .15), .17 + j * .25, .326, .282, .084, .01, dark, .41)
    }
    f(0, height, 0.19, width + 0.78, 0.22, 0.51, steel)
    f(0, height + 0.12, 0.19, width + 0.78, 0.04, 0.54, cream)
    f(0, height - 0.16, 0.35, width / 2, 0.07, 0.08, salt)
    f(0, height * .63, .254, width * .48, .43, .022, 0x273842, 0, 0, finish.stencil)
    for (const side of [-1, 1]) {
      f(side * width * .37, .32, .242, .23, .14, .04, dark)
      f(side * width * .37, .32, .286, .17, .055, .05, steel)
    }
    f(0, .08, .21, width, .13, .078, dark)
  }

  function shop(f) {
    f(0, 1.34, 0.05, 4.25, 2.68, 0.13, deep)
    f(0, 1.63, 0.131, 4.05, 1.81, 0.04, 0x253b48, 0, 0, finish.glass)
    for (const x of [-1.2, 0, 1.2]) {
      f(x, 1.63, 0.174, 0.071, 1.86, 0.085, lagoon)
      f(x - 0.48, 2.27, 0.153, 0.7, 0.13, 0.042, 0x406578)
    }
    for (let i = 0; i < 5; i++) f(0, .127 + i * .145, .14, 4.16, .138, .077, 0x9e6844, 0, 0, finish.timber)
    f(0, 0.82, 0.2, 4.35, 0.112, 0.37, sand, 0, 0, finish.timber)
    f(0, 2.63, 0.14, 4.48, 0.17, 0.22, cream)
    for (const x of [-1.5, 0.29, 0.83, 1.64]) {
      f(x, 1.021, .211, .31, .284, .209, 0x985339)
      f(x, 1.151, .217, .36, .077, .237, brick)
      for (let i = -3; i <= 3; i++) {
        f(x + i * .044, 1.28 + .07 * Math.cos(i * 6 + x * 3), .25, .064, .38, .049,
          i % 2 ? 0x608246 : 0x466a40, -i * .32, .33 * Math.sin(i * 5))
      }
    }
  }

  let cargoIndex = 0
  function cargo(x1, x2, z1, z2, height, colour) {
    solid(x1, x2, z1, z2, height, deep)
    const x = (x1 + x2) / 2, z = (z1 + z2) / 2
    const w = x2 - x1, d = z2 - z1
    const id = cargoIndex++
    for (const side of [-1, 1]) {
      const f = facade(x, z + side * d / 2, side > 0 ? 0 : Math.PI)
      const g = facade(x + side * w / 2, z, side * halfPi)
      for (const [panel, width] of [[f, w], [g, d]]) {
        const doors = panel === f && side > 0 && id % 2 === 0
        const wood = height < 1.5
        const tint = wood ? 0xa4815c : colour
        panel(0, height / 2, .006, width - .16, height - .17, .022, wood ? 0x68503c : tint)
        const count = Math.max(3, Math.round((width - .18) / .195))
        const stride = (width - .18) / count
        for (let i = 0; i < count; i++) {
          const u = stride * (i + .5 - count / 2)
          const plank = wood ? stride - .011 : stride * .55
          panel(u, height / 2, .026, plank, height - .19, .038, tint, 0, 0, wood ? finish.timber : finish.steel)
        }
        for (const sign of [-1, 1]) {
          const u = sign * (width / 2 - .052), y = height / 2 + sign * (height / 2 - .051)
          panel(0, y, .037, width + .053, .102, .117, deep)
          panel(u, height * .5, .04, .104, height - .14, .093, deep)
          for (const s of [-1, 1]) {
            const v = s * (width * .5 - .061)
            panel(v, y, .055, .173, .098, .099, steel)
            panel(v, y, .106, .085, .041, .007, dark)
          }
          if (doors) {
            const lock = sign * width * .114
            panel(lock, height / 2, .081, .042, height - .12, .042, 0xadb3b0)
            panel(lock, height * .41, .113, .125, .069, .04, steel)
            panel(lock + sign * .087, height * .412, .136, .211, .03, .031, dark, sign * .12)
            for (const y of [.28, height / 2, height - .28]) {
              panel(lock, y, .105, .084, .089, .045, steel)
              panel(u - sign * .147, y, .093, .27, .104, .04, deep)
              panel(u - sign * .083, y, .114, .046, .146, .041, steel)
            }
          } else if (wood) {
            panel(sign * width * .318, height / 2, .06, .088, height - .16, .067, 0xc49c73, 0, 0, finish.timber)
          }
        }
        if (doors) panel(0, height / 2, .059, .048, height - .18, .04, dark)
        const tag = width * (doors ? .272 : wood ? .142 : .21)
        panel(-tag, height - .36, .054, Math.min(width * .24, .73), .212, .014, deep, 0, 0,
          finish.stencil + 1 + id % 3)
        panel(tag, height - .29, .056, Math.min(width * .21,.44), .146, .018, gold, 0, 0, finish.stencil + 5)
        if (width > 2) for (let i = 0; i < 4; i++) {
          panel(tag - .14 + i * .088, height - .439, .053, .046, .072, .014, salt, -.42)
        }
      }
      box(x + side * (w / 2 - 0.07), height, z, 0.154, 0.04, d, steel)
    }
  }

  function cable(from, to, sag, pennants = false) {
    let last = from
    for (let i = 1; i <= 22; i++) {
      const t = i / 22
      const p = from.map((v, j) => v + (to[j] - v) * t)
      p[1] -= sag * 4 * t * (1 - t)
      rod(last, p, 0.022, dark)
      if (pennants && i % 2 === 0 && i < 22) {
        const colour = [brick, gold, cream, lagoon][(i / 2) % 4]
        box(p[0], p[1] - 0.23, p[2], 0.32, 0.5, 0.028, colour, (i % 3 - 1) * 0.24, 0.23, -0.12)
      }
      last = p
    }
  }

  // The sea side has a low parapet with a continuous guard rail.
  solid(-13, -12, -16, 13, 3.6, sand)
  solid(12, 12.45, -16, 13, 1.12, cream)
  solid(-12, 12, -16, -15, 4.25, sand)
  solid(-12, 12, 12, 13, 3.8, sand)
  box(12.2, 1.08, -1.5, 0.58, 0.13, 29, lagoon)
  for (let z = -4; z <= 12; z += 2) box(12.19, 1.28, z, 0.085, 0.36, 0.085, deep)
  box(12.19, 1.46, 4, 0.085, 0.075, 16, deep)
  box(-12.46, 3.55, -1.5, 1.17, 0.16, 29, salt)
  box(0, 4.21, -15.46, 24, 0.16, 1.12, salt)
  box(0, 3.76, 12.47, 24, 0.16, 1.12, cream)

  house(-12, -4, -15, -7.8, 5.7, brick)
  // The painted berth marker is geometry so it stays crisp from any angle.
  const wallA = facade(-6.32, -7.8)
  for (const s of [-1, 1]) wallA(s * 0.48, 3.99, 0.019, 0.43, 2.36, 0.028, chalk, s * 0.381)
  wallA(0, 5.032, 0.017, 0.307, 0.117, 0.026, chalk)
  wallA(0, 3.66, 0.019, 1.14, 0.36, 0.025, chalk)
  wallA(0, 2.6, 0.014, 2.31, 0.088, 0.026, chalk)
  for (let i = 0; i < 3; i++) wallA(1.1 + i * 0.156, 4.88, 0.013, 0.079, 0.33, 0.022, chalk, -0.45)
  garage(facade(-10.28, -7.8), 2.42, 3.68)
  house(-11.54, -6.3, -14.5, -9.77, 8.71, cream)
  const balcony = facade(-8.85, -9.77)
  for (const u of [-1.22, 1.22]) window(balcony, u, 7.08)
  window(facade(-4, -11.58, halfPi), 0, 3.1)
  garage(facade(0.16, -15), 4.6, 3.18)
  for (const x of [-3.17, 3.52, 4.46, 5.4]) box(x, 2.06, -14.9, 0.28, 4.12, 0.26, cream)
  // Service court on the right, overlooking the harbour.
  house(6, 12, -15, -4.5, 4.42, cream)
  house(7.44, 12, -14.99, -6.55, 7.51, 0xd0a881)
  const port = facade(9, -4.5)
  shop(port)
  awning(port, 0, 3.45, 4.65, brick)
  const upper = facade(9.71, -6.55)
  for (const u of [-1.06, 1.06]) window(upper, u, 5.89)
  for (const z of [-7.41, -11.81]) window(facade(6, z, -halfPi), 0, 2.76)
  box(9.7, 4.49, -5.98, 4.49, 0.09, 0.057, lagoon)
  box(9.7, 5.15, -5.98, 4.49, 0.09, 0.057, lagoon)
  for (let i = -6; i <= 6; i++) box(9.7 + i * 0.36, 4.83, -5.98, 0.048, 0.64, 0.05, deep)
  // Roof equipment visible above the courtyard from the loading lane.
  for (const [x, y, z] of [[-10.28,8.74,-10.8], [8.69,7.56,-7.31], [-10,6.18,3.4]]) {
    box(x, y + .26, z, 1.42, .54, .91, 0x949691)
    for (let i = 0; i < 6; i++) box(x, y + .12 + i * .061, z + .479, 1.25, .042, .073, deep)
    box(x,y+.57,z,1.54,.065,1.04,steel)
    rod([x + .99,y,z], [x + .99,y + 2.3,z], .028, dark)
    for (let i = 0; i < 3; i++) {
      const h = y + 1.65 + .223 * i
      rod([x + .55,h,z],[x + 1.43,h,z],.022,steel)
    }
  }
  for (const x of [-3.1, 3.41]) {
    rod([x, 4.19, -15.4], [x, 5.29, -15.4], .047, steel)
    box(x, 5.23, -15.35, .71, .34, .235, dark)
    box(x, 5.23, -15.208, .603, .244, .068, salt)
    for (let i = -2; i <= 2; i++) box(x + i * .117, 5.23, -15.17, .013, .29, .033, steel)
  }
  // Spawn-side storefront and back gate.
  house(-12, -7, 2, 8.3, 6.15, 0xd6a675)
  const storefront = facade(-7, 5.15, halfPi)
  shop(storefront)
  awning(storefront, 0, 3.25, 5.22, lagoon)
  for (const u of [-1.42, 1.42]) window(storefront, u, 4.67)
  window(facade(-9.38, 8.3), 0, 4.65)
  garage(facade(0, 12, Math.PI), 5.3, 3.29)
  for (const x of [-9, -5, 5, 9]) window(facade(x, 12, Math.PI), 0, 2.28)
  for (const z of [-5.94, -2.82, 0.23]) window(facade(-12, z, halfPi), 0, 2.24)
  cable([-6.35, 6.91, -10], [7.56, 7.15, -7.08], 1.35, true)
  cable([-6.35, 7.09, -10], [7.56, 6.98, -7.08], 0.78)
  cable([-7.26, 6.03, 2.17], [-8.46, 5.69, -7.96], 1.02)
  cable([-7.26, 5.74, 2.17], [-8.46, 5.69, -7.96], 1.23)
  cable([-10, 6.14, 7.95], [9.88, 3.79, 12.55], 0.97, true)

  cargo(-6, -3, -2.6, -0.3, 2.18, 0x477e7b)
  cargo(2.4, 5.3, -4, -1.6, 2.43, 0x507e81)
  cargo(4.5, 7.8, 3.2, 5.7, 2.15, 0x476d72)
  cargo(-6.8, -4, 5.8, 8, 1.38, 0x638085)
  cargo(-1.9, 0.25, -11, -8.8, 1.21, 0xc88b46)
  // Keep an open flanking path behind both outer positions.
  cargo(9.24, 10.58, -0.26, 1.8, 1.39, 0xbc8455)
  cargo(-10.42, -8.77, -6.01, -4.28, 1.28, 0xb37949)

  paving(world)
  horizon(world, scene)
  world.finish(boxes)

  const spawns = [
    [-1.45, -4.7], [4.1, 1.2], [-5.4, 2.1], [1.05, -10.9],
    [-7.9, -1.6], [7.3, -2.23], [9.5, 4.7], [-2.78, -8.28],
    [4.3, -8.4], [-9.64, 0.35], [2.74, -5.29], [-0.63, -12.95],
  ].map(([x, z]) => new THREE.Vector3(x, 0, z))
  return { boxes, spawns }
}

function paving({ box }) {
  box(0, -0.45, -1.5, 24.1, 0.88, 27.1, 0x788085)
  const stone = [0xc7bcb0, 0xcabfb2, 0xcabfb4, 0xc5bbad, 0xc8bfb6]
  for (let j = 0; j < 12; j++) {
    for (let i = 0; i < 10; i++) {
      box(i * 2.4 - 10.8, -0.04, j * 2.25 - 13.875, 2.384, 0.08, 2.237, stone[(i * 43 + j * 13 + i * j) % 5], 0, 0, 0, finish.stone)
    }
  }
  function paint(x, z, w, d, colour, angle = 0) {
    box(x, 0.004, z, w, 0.005, d, colour, angle, 0, 0, finish.paint)
  }
  // Loading bay boundaries and a pair of drainage channels.
  for (const side of [-1, 1]) {
    const x = side * 2.03
    paint(x, -1.42, 0.095, 18.12, chalk)
    paint(side * 5.24, 7.69, 6.32, 0.095, chalk)
    for (let i = 0; i < 13; i++) paint(x + side * 0.2, -9.96 + i * 1.38, 0.074, 0.62, gold)
    paint(side * 8.36, -0.25, 0.35, 18.84, steel)
    for (let i = 0; i < 84; i++) box(side * 8.36, 0.008, -9.45 + i * 0.22, 0.24, 0.006, 0.117, dark)
    for (let i = 0; i < 3; i++) paint(side * 0.3, 4.04 + i * 0.53, 0.729, 0.126, chalk, -side * 0.51)
    paint(side * 6.33, 2.67, 2.97, 0.11, gold)
    paint(side * 4.91, 2.4, 0.116, 0.47, gold)
    paint(side * 7.76, 2.4, 0.116, 0.47, gold)
  }
  for (let i = 0; i < 24; i++) paint(11.44, -3.89 + i * 0.64, 0.63, 0.29, i % 2 ? dark : gold, 0.62)
}

function horizon({ append, box, rod, weather }, scene) {
  scene.background = new THREE.Color(0xa5e2ff)
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { weather: { value: weather } },
    vertexShader: `
      varying vec3 dir;
      void main() {
        dir = position;
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * dir, 1.);
        gl_Position = p.xyww;
      }`,
    fragmentShader: `
      uniform sampler2D weather;
      varying vec3 dir;
      void main() {
        vec3 ray = normalize(dir);
        float t = smoothstep(-.07,.66,ray.y);
        vec3 sky = mix(vec3(.72,.817,.87),vec3(.037,.238,.545),pow(t,.54));
        // A projected bank of clouds, fading into sea haze near the horizon.
        vec2 uv = ray.xz * vec2(.132,.215) / max(.088,ray.y+.084);
        vec4 n = texture2D(weather,uv+vec2(.53,.29));
        vec4 n2 = texture2D(weather,uv*3.8-n.ba*.024);
        float bank = dot(n.gba,vec3(.09,.29,.4)) + dot(n2.gba,vec3(.03,.065,.125));
        float clouds = smoothstep(.49,.642,bank) * smoothstep(.02,.2,ray.y);
        vec3 vapor = mix(vec3(.8,.865,.91),vec3(1.,.98,.95),smoothstep(.5,.72,bank+n2.g*.087));
        sky = mix(sky,vapor,clouds*.9);
        float sun = max(dot(ray, normalize(vec3(9.,10.,5.))), 0.);
        gl_FragColor = vec4(sky + vec3(.91,.8,.62) * (.25 * pow(sun,13.) + .87 * pow(sun,500.)),1.);
        #include <colorspace_fragment>
      }`,
  }))
  sky.name = 'Dockyard · sky'
  sky.frustumCulled = false
  sky.renderOrder = 900
  scene.add(sky)

  const vector = (...v) => new THREE.Vector3(...v)
  function shape(geometry, colour, x, y, z, w, h, d, rotation = new THREE.Quaternion()) {
    append(geometry, colour, vector(x, y, z), vector(w, h, d), rotation)
  }
  function cylinder(x, y, z, top, bottom, height, colour) {
    shape(new THREE.CylinderGeometry(top, bottom, height, 12), colour, x, y, z, 1, 1, 1)
  }
  const rock = new THREE.DodecahedronGeometry(1, 1)
  const vertices = rock.attributes.position
  for (let i = 0; i < vertices.count; i++) {
    const p = vector().fromBufferAttribute(vertices, i)
    p.multiplyScalar(1 + .12 * Math.sin(p.x * 37 + p.y * 43 + p.z * 29))
    vertices.setXYZ(i, p.x, p.y, p.z)
  }
  rock.computeVertexNormals()
  for (let i = 0; i < 10; i++) {
    const a = i * (Math.PI * 2 / 10) + 0.13
    const x = Math.sin(a), z = -Math.cos(a)
    const px = x * 38, pz = z * 38
    const h = 6.5 + Math.sin(i * 31) * 4.39
    shape(rock, 0x788491, px, -1.6, pz, 9.3, h, 8.5)
    shape(rock, 0x799685, px, h * 0.79 - 1.6, pz, 5.75, h * 0.34, 5.4)
  }
  box(0, -1.34, 0, 118, .08, 118, 0x276674, 0, 0, 0, finish.sea)
  for (let i = -3; i <= 2; i++) {
    const x = i * 6.25, h = 5.5 + Math.cos(i + 1) * 2.14
    shape(rock, 0xb79581, x, 0.22, -23, 6.4, h, 5.1)
    shape(rock, 0x687953, x + 0.23, h - 0.76, -22, 3.96, 1.37, 3.93)
  }

  // Radio telescope, with a broad segmented reflector and a triangular feed.
  const x = 2.75, z = -21
  cylinder(x, 5.4, z, 1.27, 2.14, 5.2, cream)
  cylinder(x, 8.05, z, 1.55, 1.55, 0.35, steel)
  cylinder(x, 8.72, z, 0.8, 0.94, 1.1, brick)
  cylinder(x, 10.37, z, 0.65, 0.65, 2.35, dark)
  const axis = vector(-0.56, 0.74, 0.38).normalize()
  const tilt = new THREE.Quaternion().setFromUnitVectors(vector(0, 1, 0), axis)
  const vertex = vector(x, 11.57, z)
  const profile = [[0.01, -0.14], [1.39, 0.11], [2.65, 0.68], [2.65, 0.83], [1.39, 0.26], [0.01, 0]]
  const dish = new THREE.LatheGeometry(profile.map(p => new THREE.Vector2(...p)), 24)
  shape(dish, salt, ...vertex, 1, 1, 1, tilt)
  const focus = vertex.clone().addScaledVector(axis, 2.39)
  for (let i = 0; i < 12; i++) {
    const a = Math.PI * i / 6
    const rim = vector(Math.cos(a) * 2.64, 0.76, Math.sin(a) * 2.64).applyQuaternion(tilt).add(vertex)
    if (i % 4 === 0) rod(rim, focus, 0.041, dark)
    rod(rim, vertex.clone().addScaledVector(axis, -0.5), 0.049, steel)
  }
  rod(focus, focus.clone().addScaledVector(axis, 0.4), 0.175, brick)

  // Harbour beacon and building rooflines around the south side.
  const lx = 23, lz = 4
  shape(rock, 0x847f7b, lx, -0.5, lz, 4.78, 2.8, 5.2)
  for (let i = 0; i < 5; i++) cylinder(lx, i * 1.85 + 1.94, lz, 1.5 - i * 0.134, 1.634 - i * 0.134, 1.85, i % 2 ? brick : salt)
  cylinder(lx, 10.4, lz, 1.48, 1.24, 0.3, deep)
  cylinder(lx, 11.04, lz, 0.88, 0.88, 1.02, gold)
  cylinder(lx, 11.94, lz, 0.08, 1.41, 0.98, brick)
  for (let i = -3; i <= 3; i++) {
    const h = 6.48 + Math.cos(i * 38.6) * 1.63
    box(i * 4.7, h / 2, 18.7, 4.65, h, 4.9, [sand, cream, brick][(i + 3) % 3])
    box(i * 4.7, h + 0.11, 18.7, 4.81, 0.24, 5.06, salt)
    for (const s of [-1, 1]) box(i * 4.7 + s * 1.14, h - 1.35, 16.22, 1.04, 1.46, 0.14, deep)
  }
  for (const [x, z, height] of [[-13.32, -2.62, 7.75], [-5.21, -11, 8.23], [13.45, -6.6, 7.8], [12.75, 7.72, 6.2], [-7.4, 13.67, 7.65]]) {
    const top = vector(x + 0.66, height, z + 0.43)
    rod([x, 0, z], top, 0.21, 0x97644a)
    for (let i = 0; i < 13; i++) {
      const theta = i * 2.4
      const heightOffset = 0.93 + 0.71 * Math.cos(i * 13)
      const reach = 2.4 + 0.6 * Math.sin(i * 11.9)
      const colour = [0x4f733f, 0x7c8c45, 0x406448, 0x778646][i % 4]
      // Each pair of tapered leaflets folds down from the spine.
      const points = [], faces = []
      const curve = t => Math.sin(t * Math.PI) * heightOffset - t * .93
      for (let j = 0; j < 15; j++) {
        const t = j / 15, end = (j + 1) / 15
        const w = .045 + Math.sin(Math.PI * t) * (.31 + .042 * Math.sin(i + j * 17))
        for (const side of [-1, 1]) {
          const offset = points.length / 3
          const tip = t + .12 * (1 - t)
          points.push(t * reach, curve(t), 0, end * reach, curve(end), 0,
            tip * reach, curve(tip) - w * .85, side * w,
            (tip + .051) * reach, curve(tip + .051) - w * .88, side * w * .84)
          for (const p of [0, 1, 2, 2, 1, 3, 2, 1, 0, 3, 1, 2]) faces.push(offset + p)
        }
      }
      const frond = new THREE.BufferGeometry()
      frond.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
      frond.setIndex(faces)
      const leaf = frond.toNonIndexed()
      leaf.computeVertexNormals()
      shape(leaf, colour, ...top, 1, 1, 1, new THREE.Quaternion().setFromAxisAngle(vector(0, 1, 0), theta))
    }
  }
}
