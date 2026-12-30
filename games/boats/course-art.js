import * as T from 'three'
import { canvasMap, panelPath, mesh, box, cylinder, rod, batchSteps } from './mesh.js'
import { apron, gradient, rampLength, rampRise, rampToe, rampWidth } from './ramps.js'
import { cloth, markers } from './markers.js'
import { surface } from './waves.js'

const gold = '#eeff1e',
  ink = '#0b1724'
const board = (map, options = {}) => new T.MeshBasicMaterial({ map, side: T.DoubleSide, ...options })

function words(ctx, str, x, y, h, color, scale = 1) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(scale, 1)
  ctx.font = 'italic 900 ' + h + 'px Exo,sans-serif'
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.fillText(str, 0, 0)
  ctx.restore()
}
function checks(ctx, x, y, w, h, n) {
  ctx.fillStyle = '#fff'
  const a = h / n
  for (let i = 0; i < n; i++)
    for (let j = i % 2; j * a < w; j += 2) ctx.fillRect(x + j * a, y + i * a, a + 0.3, a + 0.3)
}
function banner() {
  return board(
    canvasMap(2048, 192, (c) => {
      c.fillStyle = ink
      c.fillRect(0, 0, 2048, 192)
      checks(c, 0, 0, 465, 192, 6)
      checks(c, 1580, 0, 468, 192, 6)
      panelPath(c, gold, 420, 192, 491, 0, 608, 0, 536, 192)
      panelPath(c, gold, 1445, 192, 1516, 0, 1630, 0, 1562, 192)
      words(c, 'WAKE', 820, 143, 129, 'white', 1.08)
      words(c, 'RUSH', 1235, 143, 129, gold, 1.08)
    }),
  )
}
function sponsor(tint, theme) {
  return board(
    canvasMap(1024, 128, (c) => {
      c.fillStyle = tint ? gold : ink
      c.fillRect(0, 0, 1024, 128)
      const col = tint ? ink : 'white'
      for (let i = 0; i < 2; i++) {
        const x = 85 + i * 513
        for (let j = 0; j < 3; j++)
          panelPath(c, col, x + j * 21, 38, x + 15 + j * 21, 38, x - 7 + j * 21, 89, x - 22 + j * 21, 89)
        words(c, tint ? 'WAKERUSH' : theme ? 'VOLT MARINE' : 'APEX MARINE', 301 + i * 513, 89, 59, col, 1.01)
      }
    }),
  )
}
function sign(direction) {
  return board(
    canvasMap(512, 192, (c) => {
      c.fillStyle = ink
      c.fillRect(0, 0, 512, 192)
      if (direction < 0) {
        c.translate(512, 0)
        c.scale(-1, 1)
      }
      for (const x of [18, 181, 344])
        panelPath(c, gold, x, 8, x + 80, 8, x + 154, 96, x + 80, 184, x, 184, x + 72, 96)
      c.fillStyle = gold
      c.fillRect(0, 0, 512, 4)
      c.fillRect(0, 188, 512, 4)
    }),
  )
}
function rampTop(ocean) {
  const mat = board(
    canvasMap(512, 1024, (c) => {
      c.fillStyle = '#203141'
      c.fillRect(0, 0, 512, 1024)
      for (const x of [120, 256, 392])
        for (const y of [120, 420, 720]) {
          c.fillStyle = '#3a4a55'
          c.fillRect(x - 60, y - 10, 120, 275)
        }
      for (const x of [6, 446]) {
        c.fillStyle = '#f7dd29'
        c.fillRect(x, 0, 60, 1024)
        for (let y = 0; y < 1150; y += 112) panelPath(c, ink, x, y, x + 60, y + 49, x + 60, y + 106, x, y + 57)
        c.fillStyle = '#e4eef3'
        c.fillRect(x + 25, 0, 5, 1024)
      }
      for (const y of [60, 327, 594])
        panelPath(c, gold, 84, y + 136, 256, y, 428, y + 136, 428, y + 249, 256, y + 113, 84, y + 249)
      c.fillStyle = '#10182665'
      for (let i = 0; i < 1024; i += 13) c.fillRect(0, i, 512, 2)
      c.fillStyle = '#ecfbff'
      for (const x of [74, 430]) c.fillRect(x, 0, 8, 1024)
      c.fillRect(0, 12, 512, 15)
    }),
  )
  // All decks share one draw. Reuse the nearby hulls already sent to the
  // ocean shader so contact and lift-off shadows meet at the waterline.
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      hulls: ocean.boats,
      clearance: ocean.clearance,
      hullCount: ocean.count,
      sun: ocean.sun,
      dusk: ocean.dusk,
      grain: ocean.capillary,
    })
    const point = 'varying vec3 deckPoint;\n'
    shader.vertexShader =
      point +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n deckPoint = (modelMatrix * vec4(transformed,1.)).xyz;',
      )
    shader.fragmentShader =
      point +
      /*glsl*/ `
      uniform vec4 hulls[12];
      uniform float clearance[12], dusk;
      uniform int hullCount;
      uniform vec3 sun;
      uniform sampler2D grain;
    ` +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        /*glsl*/ `
      #include <map_fragment>
      vec2 pos = deckPoint.xz;
      float shade = 0.;
      for (int i=0; i<12; i++) {
        if (i>=hullCount) break;
        vec4 h = hulls[i];
        float lift = max(0., clearance[i]-deckPoint.y);
        vec2 d = pos-h.xy+sun.xz*(lift*.53+.36);
        if (dot(d,d)>90.) continue;
        vec2 q = vec2(dot(d,h.zw),dot(d,vec2(h.w,-h.z)));
        float beam = max(1.15,2.14-.18*max(0.,q.y-1.3));
        float radius = length(q/vec2(beam,5.05));
        float penumbra = .23+.065*lift;
        float s = 1.-smoothstep(.93-penumbra,1.05+penumbra,radius);
        shade = max(shade,s*(1.-smoothstep(1.2,10.,lift)));
      }
      vec2 streaks = vMapUv*vec2(2.,.28);
      float wet = texture2D(grain,streaks).g;
      float sheen = pow(1.-min(1.,abs(normalize(cameraPosition-deckPoint).y)),4.);
      diffuseColor.rgb *= mix(vec3(.93,.97,1.),vec3(.77,.71,.86),dusk);
      diffuseColor.rgb += mix(vec3(.45,.76,1.),vec3(.77,.36,.2),dusk)*sheen*wet*wet*.29;
      diffuseColor.rgb *= 1.-shade*.81;
    `,
      )
  }
  return mat
}
function ramp(root, p, mat) {
  const slope = Math.atan(gradient),
    d = Math.hypot(rampRise, rampLength)
  const group = new T.Group()
  const top = mesh(group, new T.PlaneGeometry(rampWidth, d), mat.ramp, 0, rampRise / 2 + rampToe, rampLength / 2)
  top.rotation.x = -Math.PI / 2 + slope
  // Continue the same plane below the lowest trough. The keel can
  // engage before the painted deck without a step at the waterline.
  box(
    group,
    mat.dark,
    0,
    rampToe - 0.12 - (apron * gradient) / 2,
    rampLength + apron / 2,
    rampWidth,
    0.24,
    apron / Math.cos(slope),
  ).rotation.x = slope
  box(group, mat.dark, 0, rampRise / 2 - 0.02, rampLength / 2, rampWidth, 0.35, d + 0.4).rotation.x = slope
  for (let i = 0; i < 6; i++) {
    const h = rampRise * (1 - i / 6)
    box(
      group,
      i % 2 ? mat.dark : mat.rubber,
      0,
      h / 2 - 0.25,
      (rampLength * (i + 0.5)) / 6,
      rampWidth - 0.3,
      h,
      rampLength / 6,
    )
  }
  for (const side of [-1, 1]) {
    box(group, mat.silver, side * rampWidth * 0.5, rampRise / 2 + 0.26, rampLength / 2, 0.26, 0.35, d).rotation.x =
      slope
    cylinder(group, mat.dark, side * (rampWidth * 0.5 + 0.2), 2.24, 0.34, 0.21, 5, 8)
    cylinder(group, mat.amber, side * (rampWidth * 0.5 + 0.2), 4.72, 0.34, 0.24, 0.58, 8)
  }
  bake(root, group, p)
}

function bake(root, group, p) {
  group.position.set(p.x, 0, p.z)
  group.rotation.y = -p.heading
  group.updateMatrix()
  for (const o of [...group.children]) {
    o.applyMatrix4(group.matrix)
    root.add(o)
  }
}

function finish(root, course, mat) {
  const g = new T.Group(),
    p = course.at(0),
    w = p.width
  const height = 13.8
  for (const side of [-1, 1]) {
    box(g, mat.rubber, side * w, 0.36, 0, 4.9, 2.95, 7)
    box(g, mat.amber, side * w, 1.1, 0, 5.03, 0.37, 7.13)
    box(g, mat.dark, side * w, 7.8, 0, 3.25, 14, 3.91)
    for (const z of [-2.05, 2.05]) {
      for (let i = 0; i < 4; i++)
        box(g, i % 2 ? mat.rubber : mat.amber, side * w, 3 + i * 1.02, z, 3.45, 0.91, 0.12)
      box(g, mat.white, side * w, 9.79, z, 2.2, 5.7, 0.18)
      const a = mesh(g, new T.PlaneGeometry(7.1, 1.1), mat.sponsor, side * w, 9.45, z * 1.14)
      a.rotation.z = Math.PI / 2
      rod(g, mat.silver, [w * side, 8, z], [side * (w - 7), 13, z], 0.24)
      for (const d of [-1, 1])
        rod(g, mat.silver, [side * w + d * 1.59, 1, z], [side * w + d * 1.59, 17.05, z], 0.16)
    }
    for (let j = 0; j < 3; j++) box(g, mat.lights[j], side * (w - 1.7), 14.52 + j * 0.77, 2.2, 0.51, 0.55, 0.53)
  }
  const span = w * 2 + 4
  box(g, mat.dark, 0, height, 0, span, 4.59, 4)
  mesh(g, new T.PlaneGeometry(span, 5.3), mat.finish, 0, height, 2.21)
  for (const z of [-2.12, 2.12]) {
    for (const y of [height - 2.7, height + 2.68, height + 4.2]) box(g, mat.silver, 0, y, z, span, 0.24, 0.18)
    for (let i = 0; i < 32; i++) {
      const x = -span / 2 + (i * span) / 32
      rod(
        g,
        mat.dark,
        [x, height + 2.7 + (i % 2) * 1.5, z],
        [x + span / 32, height + 2.7 + (1 - (i % 2)) * 1.5, z],
        0.091,
        6,
      )
    }
  }
  for (let i = -1; i <= 1; i++) {
    cylinder(g, mat.dark, i * 2.8, height - 2.78, 1, 1.09, 2.19, 16).rotation.x = Math.PI / 2
    cylinder(g, mat.lights[i + 1], i * 2.8, height - 2.78, 2.1, 0.79, 0.19, 16).rotation.x = Math.PI / 2
  }
  bake(root, g, p)
}

function pennantMap(bright) {
  return board(
    canvasMap(160, 768, (c) => {
      c.fillStyle = bright ? gold : ink
      c.fillRect(0, 0, 160, 768)
      c.translate(80, 385)
      c.rotate(-Math.PI / 2)
      words(c, 'WAKERUSH', 0, 33, 95, bright ? ink : 'white', 1.17)
    }),
  )
}
function flag(root, p, mat, large, which) {
  const size = large ? 1.26 : 0.84
  const g = new T.Group()
  cylinder(g, mat.silver, 0, 5.7 * size, 0, 0.081 * size, 11.5 * size, 5)
  cylinder(g, mat.dark, 0, 0.22, 0, 0.61 * size, 1.7, 8)
  cylinder(g, mat.amber, 0, 0.49, 0, 0.63 * size, 0.19, 8)
  const geo = new T.PlaneGeometry(1.94 * size, 9 * size, 5, 12)
  const pos = geo.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) / size + 0.97,
      y = pos.getY(i) / size
    pos.setXYZ(
      i,
      (x - 0.97) * size,
      pos.getY(i) - x * size * (0.29 + 0.5 * Math.max(0, y - 3.5)),
      x * Math.sin(y * 1.82 + 0.65 * x) * 0.102 * size,
    )
  }
  mesh(g, geo, which ? mat.flag1 : mat.flag2, 1 * size, 7 * size, 0)
  bake(root, g, { ...p, heading: p.heading - 0.58 })
}

export function* trackEquipment(course, ocean) {
  const group = new T.Group(),
    night = course.def.theme
  const flat = (color) => new T.MeshBasicMaterial({ color }),
    lit = (color) => new T.MeshLambertMaterial({ color })
  const time = { value: 0 },
    locations = []
  const mat = {
    finish: banner(),
    sponsor: sponsor(false, night),
    brand: sponsor(true, night),
    flag1: cloth(pennantMap(true), time),
    flag2: cloth(pennantMap(false), time),
    ramp: rampTop(ocean),
    dark: lit(0x192534),
    silver: lit(0x8b989e),
    rubber: lit(0x0a1720),
    white: lit(0xedf5f7),
    lights: Array.from({ length: 3 }, () => flat(0x99ff6c)),
    amber: flat(0xffc129),
    right: sign(1),
    left: sign(-1),
  }
  const g = new T.Group()
  yield
  finish(g, course, mat)
  for (const p of course.ramps) ramp(g, p, mat)
  const count = Math.round(course.length / 17.2)
  for (let i = 1; i < count; i++) {
    if (i % 33 === 0) yield
    const d = (i / count) * course.length
    const p = course.at(d),
      bend = course.at(d + 6).curve
    for (const side of [-1, 1]) {
      const edge = course.at(d, p.width * side)
      locations.push({ x: edge.x, z: edge.z, side })
      if (bend * side < -0.0059 && i % 2 === 0) {
        const sign = course.at(d, (p.width + 1.12) * side)
        const rotation = -(sign.heading + side * 0.52)
        for (const s of [-1, 1])
          cylinder(
            g,
            mat.dark,
            sign.x + s * 3.6 * Math.cos(rotation),
            2.38,
            sign.z - s * 3.6 * Math.sin(rotation),
            0.135,
            6.4,
            6,
          )
        box(g, mat.silver, sign.x, 4.94, sign.z, 11.1, 4.35, 0.47).rotation.y = rotation
        mesh(
          g,
          new T.PlaneGeometry(10.85, 4.08),
          side < 0 ? mat.right : mat.left,
          sign.x + 0.26 * Math.sin(rotation),
          4.94,
          sign.z + 0.26 * Math.cos(rotation),
        ).rotation.y = rotation
      } else if (i % 8 === 1 || i < 6 || i > count - 6)
        flag(g, course.at(d, (p.width + 1.7) * side), mat, i < 6 || i > count - 6, i % 2 === 1)
      if (i % 12 < 4 && i > 4 && i < count - 4 && Math.abs(bend) < 0.005) {
        const loc = course.at(d + 8.6, (p.width + 1.35) * side)
        const rotation = -loc.heading - (side * Math.PI) / 2
        box(g, mat.rubber, loc.x, 0.53, loc.z, 17.57, 2.8, 0.72).rotation.y = rotation
        mesh(
          g,
          new T.PlaneGeometry(17.3, 2.18),
          i % 2 ? mat.sponsor : mat.brand,
          loc.x + 0.39 * Math.sin(rotation),
          0.91,
          loc.z + 0.39 * Math.cos(rotation),
        ).rotation.y = rotation
      }
    }
  }
  group.add(yield* batchSteps(g))
  const move = markers(group, locations, course.def.chop, night, course.cascades)
  return {
    group,
    update(t, player) {
      time.value = t
      move(t, player)
      mat.lights.forEach((lamp, i) => lamp.color.set(t >= 0 ? 0x39ff81 : t >= i - 3 ? 0xff1f07 : 0x331519))
    },
  }
}

export function fuelBuoys(course) {
  const art = canvasMap(256, 256, (c) => {
    c.shadowBlur = 15
    c.shadowColor = '#11faff'
    c.fillStyle = '#0befff'
    for (let i = 0; i < 2; i++) panelPath(c, '#1cfaff', 128, 9, 245, 126, 128, 244, 11, 126)
    panelPath(c, '#00789e', 128, 21, 233, 126, 128, 233, 23, 126)
    panelPath(c, '#0b3357', 128, 31, 223, 126, 128, 223, 33, 126)
    c.strokeStyle = '#baffff'
    c.lineWidth = 11
    c.lineJoin = 'round'
    c.strokeRect(90, 82, 50, 89)
    c.fillStyle = 'white'
    c.fillRect(90, 119, 50, 53)
    c.fillRect(77, 169, 76, 9)
    c.beginPath()
    c.moveTo(140, 126)
    c.bezierCurveTo(173, 116, 146, 158, 169, 158)
    c.bezierCurveTo(187, 158, 178, 128, 178, 111)
    c.lineTo(158, 91)
    c.stroke()
    c.fillRect(165, 107, 13, 17)
  })
  const group = new T.Group(),
    mat = new T.SpriteMaterial({ map: art, transparent: true, alphaTest: 0.025, depthWrite: false, fog: false })
  const rim = new T.MeshBasicMaterial({ color: 0x44ffff })
  const base = new T.MeshBasicMaterial({ color: 0x04436a })
  const halo = new T.SpriteMaterial({
    map: canvasMap(128, 128, (c) => {
      const g = c.createRadialGradient(64, 64, 0, 64, 64, 64)
      g.addColorStop(0, '#00eaff')
      g.addColorStop(1, '#00aeff00')
      c.fillStyle = g
      c.fillRect(0, 0, 128, 128)
    }),
    blending: T.AdditiveBlending,
    depthWrite: false,
    transparent: true,
    opacity: 0.71,
  })
  const buoys = course.fuel.map((f) => {
    const el = new T.Group()
    el.position.set(f.x, 0, f.z)
    const s = new T.Sprite(mat)
    s.scale.setScalar(6.38)
    s.position.y = 4.28
    el.add(s)
    const h = new T.Sprite(halo)
    h.scale.setScalar(12.25)
    h.position.y = 3.65
    el.add(h)
    cylinder(el, base, 0, 0.04, 0, 1.34, 1.42, 16, 1.6)
    const ring = mesh(el, new T.TorusGeometry(1.43, 0.143, 6, 28), rim, 0, 0.69, 0)
    ring.rotation.x = Math.PI / 2
    group.add(el)
    return el
  })
  return {
    group,
    update(t, player) {
      buoys.forEach((b, i) => {
        const f = course.fuel[i]
        b.visible =
          player.taken[i] !== Math.round((player.d - f.d) / course.length) &&
          (player.x - f.x) ** 2 + (player.z - f.z) ** 2 < 425 ** 2
        if (!b.visible) return
        b.position.y = surface(f.x, f.z, t, course.def.chop, course.cascades)
        b.children[0].position.y = 4.21 + 0.22 * Math.sin(t * 3.4 + i)
      })
    },
  }
}
