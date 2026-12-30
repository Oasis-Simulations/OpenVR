import * as T from 'three'
import { groundArrays, scratch } from './art.js'
import { atmosphere } from './air.js'
import { random } from './util.js'

// One texture array covers everything man-made along the line, so a whole
// 200 m stretch of buildings, platforms and masts is a single draw call.
const SCANS = ['concrete_wall_008', 'concrete_pavement', 'asphalt_02', 'brick_wall_006', 'corrugated_iron_02', 'rusty_metal_02', 'weathered_brown_planks', 'roof_07', 'cliff_side']
export const L = {
  concrete: 0, paving: 1, asphalt: 2, brick: 3, corrugated: 4, rust: 5, planks: 6, tiles: 7, stone: 8,
  plain: 9, steel: 10, houses: 11, terrace: 12, flats: 13, office: 14, shops: 15, shed: 16, tower: 17, lamp: 18, glass: 19,
}
const SIZE = 512

// Each facade paints color, height and lit windows into a 512 px tile.
const wall = (x, c, noise = 7) => {
  x.fillStyle = c
  x.fillRect(0, 0, SIZE, SIZE)
  for (let i = 0; i < 1500; i++) {
    x.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${Math.random() * 0.01 * noise})`
    x.fillRect(Math.random() * SIZE, Math.random() * SIZE, 2 + Math.random() * 30, 1 + Math.random() * 6)
  }
}
const FACADES = {
  plain(c) { wall(c.x, '#ffffff', 3) },
  steel(c) { wall(c.x, '#ffffff', 4) },
  houses(c, r) {
    // Two storeys of painted clapboard, 8 m wide and 6 m high.
    wall(c.x, '#f3f0e8', 4)
    for (let y = 0; y < SIZE; y += 13) c.line(0, y, SIZE, 2, -0.3)
    for (const y of [54, 300]) for (const x of [62, 312]) c.window(x, y, 128, 150, r, { frame: '#ffffff', bars: 2, sill: true })
  },
  terrace(c, r) {
    c.scan(3)
    for (const y of [50, 296]) for (const x of [50, 210, 370]) c.window(x, y, 92, 160, r, { frame: '#f1ede2', bars: 2, sill: true, lintel: '#c9bfa8' })
  },
  flats(c, r) {
    wall(c.x, '#efece6', 5)
    for (let y = 0; y < 4; y++) {
      c.x.fillStyle = '#c9c5bd'
      c.x.fillRect(0, y * 128 + 108, SIZE, 14)
      c.height(0, y * 128 + 108, SIZE, 14, 0.8)
      for (let i = 0; i < 4; i++) c.window(i * 128 + 14, y * 128 + 16, 98, 88, r, { frame: '#5d6266', bars: 2 })
    }
  },
  office(c, r) {
    c.x.fillStyle = '#6e777d'
    c.x.fillRect(0, 0, SIZE, SIZE)
    for (let y = 0; y < 4; y++) for (let i = 0; i < 5; i++) c.window(i * 102.4 + 4, y * 128 + 5, 94, 92, r, { frame: '#3b4145', bars: 1, tint: '#24384a' })
  },
  shops(c, r) {
    wall(c.x, '#e6dfd2', 4)
    const signs = ['#8a2b24', '#1f4c6b', '#2d5a3d', '#c08a2a']
    for (let i = 0; i < 2; i++) {
      c.window(i * 256 + 16, 230, 224, 250, r, { frame: '#2b2e30', bars: 3, lit: 0.95 })
      c.x.fillStyle = signs[Math.floor(r() * 4)]
      c.x.fillRect(i * 256 + 8, 178, 240, 46)
      c.height(i * 256 + 8, 178, 240, 46, 1)
      c.x.fillStyle = '#f5efe0'
      for (let k = 0, x = i * 256 + 40; k < 9; k++) (c.x.fillRect(x, 192, 10 + r() * 8, 18), (x += 20))
      c.window(i * 256 + 40, 34, 74, 110, r, { frame: '#f3f0e8', bars: 1, sill: true })
      c.window(i * 256 + 146, 34, 74, 110, r, { frame: '#f3f0e8', bars: 1, sill: true })
    }
  },
  shed(c, r) {
    c.scan(4)
    c.x.globalCompositeOperation = 'screen'
    c.x.fillStyle = '#8f979c'
    c.x.fillRect(0, 0, SIZE, SIZE)
    c.x.globalCompositeOperation = 'source-over'
    for (let i = 0; i < 6; i++) c.window(i * 85 + 8, 36, 70, 56, r, { frame: '#4a5054', bars: 1, lit: 0.5 })
  },
  tower(c, r) {
    c.x.fillStyle = '#2a3a47'
    c.x.fillRect(0, 0, SIZE, SIZE)
    for (let y = 0; y < 8; y++) for (let i = 0; i < 8; i++) c.window(i * 64 + 2, y * 64 + 3, 60, 50, r, { frame: '#54626c', bars: 0, tint: '#2c4456', lit: 0.4 })
  },
  lamp(c) {
    c.x.fillStyle = '#fff6df'
    c.x.fillRect(0, 0, SIZE, SIZE)
    c.g.fillStyle = '#fff'
    c.g.fillRect(0, 0, SIZE, SIZE)
  },
  glass(c) {
    c.x.fillStyle = '#5b7078'
    c.x.fillRect(0, 0, SIZE, SIZE)
    c.gloss(0, 0, SIZE, SIZE, 14)
  },
}

function paintFacade(draw, scans, seed) {
  const [cc, x] = scratch(SIZE, SIZE),
    [hc, h] = scratch(SIZE, SIZE),
    [gc, g] = scratch(SIZE, SIZE),
    [rc, q] = scratch(SIZE, SIZE)
  h.fillStyle = '#808080'
  h.fillRect(0, 0, SIZE, SIZE)
  g.fillStyle = '#000'
  g.fillRect(0, 0, SIZE, SIZE)
  q.fillStyle = 'rgb(205,205,205)'
  q.fillRect(0, 0, SIZE, SIZE)
  const c = {
    x, g,
    height(a, b, w, t, v) {
      const k = Math.round(128 + v * 90)
      h.fillStyle = `rgb(${k},${k},${k})`
      h.fillRect(a, b, w, t)
    },
    gloss(a, b, w, t, v) {
      q.fillStyle = `rgb(${v},${v},${v})`
      q.fillRect(a, b, w, t)
    },
    line(a, b, w, t, v) {
      x.fillStyle = 'rgba(40,38,34,.32)'
      x.fillRect(a, b, w, t)
      c.height(a, b, w, t, v)
    },
    scan(layer) {
      const im = x.createImageData(SIZE, SIZE)
      im.data.set(scans.color.image.data.subarray(layer * SIZE * SIZE * 4, (layer + 1) * SIZE * SIZE * 4))
      x.putImageData(im, 0, 0)
    },
    window(a, b, w, t, r, { frame = '#fff', bars = 1, sill, lintel, tint = '#1c2830', lit = 0.42 } = {}) {
      if (lintel) {
        x.fillStyle = lintel
        x.fillRect(a - 8, b - 16, w + 16, 16)
      }
      x.fillStyle = frame
      x.fillRect(a - 5, b - 5, w + 10, t + 10)
      c.height(a - 5, b - 5, w + 10, t + 10, 0.55)
      const grad = x.createLinearGradient(a, b, a + w * 0.4, b + t)
      grad.addColorStop(0, tint)
      grad.addColorStop(0.5, '#3a4b55')
      grad.addColorStop(1, '#141c21')
      x.fillStyle = grad
      x.fillRect(a, b, w, t)
      c.height(a, b, w, t, -1)
      c.gloss(a, b, w, t, 20)
      if (r() < 0.55) {
        x.fillStyle = `rgba(226,218,200,${0.35 + r() * 0.4})`
        const s = w * (0.14 + r() * 0.16)
        x.fillRect(a, b, s, t)
        x.fillRect(a + w - s, b, s, t)
      }
      if (r() < lit) {
        const warm = ['#ffc47a', '#ffd9a0', '#ffe9c9', '#cfe0ff'][Math.floor(r() * 4)]
        g.fillStyle = warm
        g.globalAlpha = 0.45 + r() * 0.5
        g.fillRect(a, b, w, t)
        g.globalAlpha = 1
      }
      x.fillStyle = frame
      for (let i = 1; i <= bars; i++) {
        const u = a + (w * i) / (bars + 1) - 2
        x.fillRect(u, b, 4, t)
        c.height(u, b, 4, t, 0.3)
      }
      if (bars) x.fillRect(a, b + t * 0.45, w, 4)
      if (sill) {
        x.fillStyle = frame
        x.fillRect(a - 10, b + t + 3, w + 20, 9)
        x.fillStyle = 'rgba(0,0,0,.3)'
        x.fillRect(a - 10, b + t + 12, w + 20, 5)
        c.height(a - 10, b + t + 3, w + 20, 9, 1)
      }
    },
  }
  draw(c, random(seed))
  const color = x.getImageData(0, 0, SIZE, SIZE).data,
    height = h.getImageData(0, 0, SIZE, SIZE).data,
    glow = g.getImageData(0, 0, SIZE, SIZE).data,
    rough = q.getImageData(0, 0, SIZE, SIZE).data
  const a = new Uint8Array(SIZE * SIZE * 4),
    b = new Uint8Array(SIZE * SIZE * 4)
  for (let j = 0; j < SIZE; j++)
    for (let i = 0; i < SIZE; i++) {
      // Flip vertically so facades stand upright with v up.
      const o = ((SIZE - 1 - j) * SIZE + i) * 4,
        s = (j * SIZE + i) * 4
      const lum = Math.max(glow[s], glow[s + 1], glow[s + 2])
      a[o] = color[s]
      a[o + 1] = color[s + 1]
      a[o + 2] = color[s + 2]
      a[o + 3] = 255 - lum
      const hx = height[(j * SIZE + ((i + 1) % SIZE)) * 4] - height[(j * SIZE + ((i + SIZE - 1) % SIZE)) * 4],
        hy = height[(((j + SIZE - 1) % SIZE) * SIZE + i) * 4] - height[(((j + 1) % SIZE) * SIZE + i) * 4]
      b[o] = Math.max(0, Math.min(255, 128 - hx * 0.7))
      b[o + 1] = Math.max(0, Math.min(255, 128 - hy * 0.7))
      b[o + 2] = rough[s]
      b[o + 3] = 255
    }
  return [a, b]
}

export async function buildFacades() {
  const scans = await groundArrays(SCANS, SIZE)
  const names = Object.keys(L).slice(SCANS.length)
  const n = Object.keys(L).length,
    layer = SIZE * SIZE * 4
  const color = new Uint8Array(layer * n),
    normal = new Uint8Array(layer * n)
  color.set(scans.color.image.data)
  normal.set(scans.normal.image.data)
  names.forEach((name, i) => {
    const [a, b] = paintFacade(FACADES[name], scans, 91 + i * 77)
    color.set(a, (SCANS.length + i) * layer)
    normal.set(b, (SCANS.length + i) * layer)
  })
  const wrap = (data, srgb) => {
    const t = new T.DataArrayTexture(data, SIZE, SIZE, n)
    if (srgb) t.colorSpace = T.SRGBColorSpace
    t.wrapS = t.wrapT = T.RepeatWrapping
    t.minFilter = T.LinearMipmapLinearFilter
    t.magFilter = T.LinearFilter
    t.generateMipmaps = true
    t.anisotropy = 8
    t.needsUpdate = true
    return t
  }
  const uniforms = { facadeColor: { value: wrap(color, true) }, facadeNormal: { value: wrap(normal) } }
  const make = (extra = {}) =>
    atmosphere(
      new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, ...extra }),
      {
        uniforms,
        vertexHead: 'attribute float aLayer; varying vec3 vFace; varying vec3 vUpN;',
        vertexEnd: 'vFace = vec3(uv, aLayer); vUpN = normalize(mat3(modelMatrix) * objectNormal);',
        head: 'precision highp sampler2DArray; uniform sampler2DArray facadeColor, facadeNormal; varying vec3 vFace; varying vec3 vUpN; float faceLit;',
        color: `int fl = int(vFace.z + 0.5); vec4 fc = texture(facadeColor, vec3(vFace.xy, float(fl))); vec4 fn = texture(facadeNormal, vec3(vFace.xy, float(fl)));
          faceLit = 1.0 - fc.a; diffuseColor.rgb *= fc.rgb; vec3 facePure = fc.rgb;
          float lying = smoothstep(0.55, 0.85, vUpN.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.83, 0.88), airSnow * lying * 0.9 * (1.0 - step(9.5, vFace.z) * step(vFace.z, 10.5)));
          diffuseColor.rgb *= mix(1.0, 0.62, airWet * (0.4 + 0.6 * lying));`,
        rough: `roughnessFactor = fl == 10 ? 0.24 : clamp(fn.b * 1.05, 0.05, 1.0); roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.3, airWet * lying);`,
        metal: `metalnessFactor = fl == 10 ? 0.95 : (fl == 5 ? 0.25 : 0.0);`,
        normal: `{ vec2 nq = fn.rg * 2.0 - 1.0; vec3 dp1 = dFdx(-vViewPosition), dp2 = dFdy(-vViewPosition); vec2 du1 = dFdx(vFace.xy), du2 = dFdy(vFace.xy);
          vec3 c2 = cross(dp2, normal), c1 = cross(normal, dp1); vec3 tt = c2 * du1.x + c1 * du2.x, bb = c2 * du1.y + c1 * du2.y;
          float im = inversesqrt(max(max(dot(tt, tt), dot(bb, bb)), 1e-12)); normal = normalize(tt * im * nq.x + bb * im * nq.y + normal * sqrt(max(0.1, 1.0 - dot(nq, nq)))); }`,
        emissive: `totalEmissiveRadiance += faceLit * (fl == 18 ? vec3(1.0, 0.86, 0.62) * (0.35 + airNight * 2.6) : pow(facePure, vec3(0.3)) * vec3(1.0, 0.72, 0.42) * airNight * 0.55);`,
      },
      'facade',
    )
  return { material: make(), glassy: make({ side: T.DoubleSide }) }
}
