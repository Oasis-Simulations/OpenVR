import * as T from 'three'
import { groundArrays } from './art.js'
import { atmosphere } from './air.js'
import { CHUNK } from './routes.js'
import { clamp, fbm, lerp, smooth } from './util.js'

// Layers: main ground, second ground, woodland floor, rock, path, ballast.
const g = (id, tint, tile) => ({ id, tint, tile })
export const GROUND = {
  coast: [g('leafy_grass', [0.16, 0.27, 0.13], 5), g('withered_grass', [0.19, 0.23, 0.15], 6), g('sparse_grass', [0.77, 1.02, 0.7], 5), g('gravel_floor_02', [0.34, 0.32, 0.28], 4), g('coast_sand_01', [1.01, 0.92, 0.8], 5), g('gravel_stones', [1.5, 1.44, 1.35], 1.5)],
  highland: [g('leafy_grass', [0.14, 0.22, 0.09], 5), g('withered_grass', [0.18, 0.17, 0.1], 7), g('sparse_grass', [0.7, 0.85, 0.7], 5), g('rock_face_03', [0.46, 0.51, 0.61], 13), g('dry_ground_rocks', [0.3, 0.33, 0.36], 4), g('gravel_stones', [1.1, 1.06, 1.04], 1.5)],
  desert: [g('red_laterite_soil_stones', [1.5, 1.55, 1.38], 7), g('dry_ground_rocks', [0.58, 0.5, 0.43], 6), g('withered_grass', [0.23, 0.23, 0.15], 6), g('cliff_side', [0.81, 0.75, 0.75], 19), g('red_sand', [0.86, 0.86, 0.81], 5), g('gravel_stones', [1.44, 1.24, 1.12], 1.5)],
  japan: [g('leafy_grass', [0.12, 0.25, 0.11], 5), g('forrest_ground_01', [0.17, 0.27, 0.15], 6), g('sparse_grass', [0.64, 0.92, 0.7], 5), g('rock_face_03', [0.45, 0.5, 0.54], 13), g('gravel_floor_02', [0.29, 0.28, 0.26], 4), g('gravel_stones', [1.21, 1.15, 1.12], 1.5)],
  alpine: [g('leafy_grass', [0.12, 0.27, 0.08], 5), g('forrest_ground_01', [0.19, 0.3, 0.15], 6), g('sparse_grass', [0.61, 0.82, 0.64], 5), g('rock_face_03', [0.62, 0.72, 0.86], 15), g('dry_ground_rocks', [0.38, 0.41, 0.43], 4), g('gravel_stones', [1.33, 1.3, 1.26], 1.5)],
}
export const meanGround = (biome) => {
  const pick = { coast: [0.16, 0.17, 0.08], highland: [0.12, 0.13, 0.06], desert: [0.34, 0.2, 0.13], japan: [0.11, 0.15, 0.07], alpine: [0.1, 0.15, 0.06] }
  // Trains mostly reflect the ballast beside them.
  return pick[biome].map((v, i) => v * 0.35 + [0.15, 0.14, 0.128][i] * 0.65)
}
const SNOWLINE = { coast: 9999, highland: 330, desert: 9999, japan: 330, alpine: 520 }

export async function terrainMaterial(biome, size) {
  const layers = GROUND[biome]
  const ids = [...layers.map((l) => l.id), 'snow_02']
  const arrays = await groundArrays(ids, size)
  const flat = (key) => layers.map((l) => l[key])
  const m = atmosphere(
    new T.MeshStandardMaterial({ roughness: 1, metalness: 0 }),
    {
      uniforms: {
        soilColor: { value: arrays.color }, soilNormal: { value: arrays.normal },
        soilTint: { value: flat('tint').map((v) => new T.Vector3(...v)) }, soilTile: { value: flat('tile').map((v) => 1 / v) },
        snowline: { value: SNOWLINE[biome] }, woods: { value: biome === 'desert' ? 0 : 0.95 }, woodColor: { value: new T.Vector3(...(biome === 'coast' ? [0.04, 0.055, 0.02] : [0.026, 0.045, 0.02])) },
      },
      vertexHead: 'attribute vec4 aMix; attribute vec2 aSoil; attribute vec2 aBed; varying vec4 vMix; varying vec2 vSoil; varying float vBed, vAcross; varying vec3 vWorldN;',
      vertexEnd: 'vMix = aMix; vSoil = aSoil; vBed = aBed.x; vAcross = aBed.y; vWorldN = objectNormal;',
      head: `precision highp sampler2DArray; uniform sampler2DArray soilColor, soilNormal; uniform vec3 soilTint[6]; uniform float soilTile[6]; uniform float snowline, woods; uniform vec3 woodColor;
        varying vec4 vMix; varying vec2 vSoil; varying float vBed, vAcross; varying vec3 vWorldN; vec3 soilN; float soilR;
        float sh(vec2 p) { uvec2 q = uvec2(ivec2(p)) * uvec2(1597334673u, 3812015801u); uint n = (q.x ^ q.y) * 1597334673u; return float(n >> 8) / 16777215.0; }
        float sn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(sh(i), sh(i + vec2(1, 0)), f.x), mix(sh(i + vec2(0, 1)), sh(i + vec2(1, 1)), f.x), f.y); }
        void soil(int i, float w, vec2 dx, vec2 dy, float far, inout vec4 c, inout vec4 n) {
          if (w < 0.012) return; float t = soilTile[i];
          vec4 a = textureGrad(soilColor, vec3(vSoil * t, float(i)), dx * t, dy * t);
          // A second, larger scale hides the repeat at a distance.
          vec4 b = textureGrad(soilColor, vec3(vSoil.yx * t * 0.173, float(i)), dx * t * 0.173, dy * t * 0.173);
          vec3 k = mix(a.rgb, b.rgb, 0.3 + 0.4 * far) * soilTint[i];
          float lift = w * (0.35 + dot(a.rgb, vec3(1.4)));
          vec4 q = textureGrad(soilNormal, vec3(vSoil * t, float(i)), dx * t, dy * t);
          if (i == 3) { vec4 m = textureGrad(soilNormal, vec3(vSoil * t * 0.11, 3.0), dx * t * 0.11, dy * t * 0.11); q.rg = mix(q.rg, m.rg, 0.25 + 0.5 * far); k *= 0.7 + 0.6 * m.g; }
          c += vec4(k, 1.0) * lift; n += vec4(q.rgb, 1.0) * lift;
        }`,
      color: `
        float far = smoothstep(20.0, 420.0, length(vAir - cameraPosition));
        vec2 dx = dFdx(vSoil), dy = dFdy(vSoil);
        float rag = sn(vSoil * 0.55) * 0.6 + sn(vSoil * 2.3) * 0.4;
        vec4 w = clamp(vMix, 0.0, 1.0); w = clamp((w - (1.0 - w) * (rag - 0.3) * 0.9) * 1.25, 0.0, 1.0) * step(0.004, vMix);
        // Stones creep down the shoulder and soil creeps up, so the edge wanders.
        float rim = min(vAcross + 4.0, 8.3 - vAcross), creep = rag * 0.7 + sn(vSoil * 7.0) * 0.3;
        float bed = mix(smoothstep(0.0, 0.3, vBed), clamp((vBed - (1.0 - vBed) * rag * 1.2) * 1.6, 0.0, 1.0), step(0.0, rim));
        bed *= smoothstep(-0.3, 0.45, rim + (creep - 0.5) * 1.7);
        float rest = max(0.0, 1.0 - w.x - w.y - w.z - w.w);
        vec4 sc = vec4(0.0), nn = vec4(0.0);
        float open = 1.0 - bed;
        soil(0, rest * open, dx, dy, far, sc, nn); soil(1, w.x * open, dx, dy, far, sc, nn); soil(2, w.y * open, dx, dy, far, sc, nn);
        soil(3, w.z * open, dx, dy, far, sc, nn); soil(4, w.w * open, dx, dy, far, sc, nn); soil(5, bed, dx, dy, 0.0, sc, nn);
        vec3 k = sc.rgb / max(sc.a, 0.001); soilN = nn.rgb / max(nn.a, 0.001);
        // Brake dust and rust gather by the rails, oil and dirt between them.
        float lane = min(abs(vAcross), abs(vAcross - 4.3)), dusty = smoothstep(0.75, 0.0, abs(lane - 0.76)) * 0.75 + smoothstep(1.7, 0.3, lane) * 0.35;
        dusty *= bed * (0.55 + 0.6 * sn(vSoil * vec2(0.23, 0.31)) + 0.3 * (rag - 0.5)); k *= mix(vec3(1.0), vec3(0.66, 0.5, 0.39), clamp(dusty, 0.0, 1.0));
        k *= 1.0 - bed * 0.35 * smoothstep(0.42, 0.0, lane) * smoothstep(0.45, 0.75, sn(vSoil * 0.09 + 5.0));
        k *= mix(1.0, 0.82 + 0.36 * sn(vSoil * 0.7) * sn(vSoil * 0.19 + 3.0) * 2.0, bed);
        // Broad patches of lusher and drier ground.
        float broad = sn(vSoil * 0.011) * 0.5 + sn(vSoil * 0.037) * 0.3 + sn(vSoil * 0.13) * 0.2;
        k *= mix(vec3(0.74, 0.78, 0.72), vec3(1.22, 1.16, 1.05), mix(broad, 0.5, bed));
        // Distant hillsides carry woodland too fine to model tree by tree.
        float wood = woods * smoothstep(0.42, 0.62, sn(vSoil * 0.0085) * 0.62 + sn(vSoil * 0.045) * 0.38) * smoothstep(260.0, 620.0, length(vAir - cameraPosition)) * smoothstep(0.55, 0.75, vWorldN.y) * (1.0 - bed);
        float crown = sn(vSoil * 0.21) * 0.6 + sn(vSoil * 0.5) * 0.4; k = mix(k, woodColor * (0.45 + 1.1 * crown), wood); soilN.rg += (vec2(sn(vSoil * 0.21 + 3.0), crown) - 0.5) * wood * 0.9;
        float level = vAir.y + airShift.y;
        float cap = smoothstep(snowline - 60.0, snowline + 120.0, level + (rag - 0.5) * 160.0) * smoothstep(0.48, 0.8, vWorldN.y);
        float cover = max(cap, airSnow * smoothstep(0.35, 0.75, vWorldN.y) * smoothstep(0.02, 0.42, 1.0 - bed * 0.62 - rag * 0.12));
        if (cover > 0.01) { vec3 s = texture(soilColor, vec3(vSoil * 0.21, 6.0)).rgb; k = mix(k, s * vec3(1.62, 1.68, 1.8), cover); soilN = mix(soilN, texture(soilNormal, vec3(vSoil * 0.21, 6.0)).rgb, cover); }
        float puddle = airWet * smoothstep(0.52, 0.72, sn(vSoil * 0.4)) * smoothstep(0.93, 0.99, vWorldN.y) * (1.0 - bed * 0.8);
        k *= mix(1.0, 0.55, airWet); soilR = mix(soilN.b, 0.32, airWet * 0.5); soilR = mix(soilR, 0.04, puddle); soilN.rg = mix(soilN.rg, vec2(0.5), puddle);
        diffuseColor.rgb = k;`,
      rough: 'roughnessFactor = clamp(soilR, 0.04, 1.0);',
      normal: `{ vec2 q = (soilN.rg * 2.0 - 1.0) * mix(1.25 + bed * 0.6, 0.6, far); vec3 wn = normalize(vWorldN); vec3 tx = normalize(vec3(wn.y, -wn.x, 0.0)), tz = cross(tx, wn);
        wn = normalize(wn * sqrt(max(0.15, 1.0 - dot(q, q))) + tx * q.x + tz * q.y); normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz); }`,
      light: 'reflectedLight.indirectSpecular *= mix(0.35, 1.0, puddle);',
    },
    'terrain',
  )
  return m
}

const REACH = [0, 0.7, 1.6, 3, 5, 7.5, 11, 15.5, 21, 28, 37, 49, 65, 88, 118, 156, 205, 262]
const TILE = 600 // texture coordinates repeat on a common multiple
/**
 * Terrain strip that follows the track for one chunk. Columns line up with
 * the edges of the ballast so the formation stays crisp.
 */
export function corridor(route, index, origin) {
  const def = route.def,
    from = index * CHUNK
  const lo = Math.min(0, def.side * 4.3) - 4,
    hi = Math.max(0, def.side * 4.3) + 4
  // Ballast cross-section: shoulder, crest, level top.
  const crest = -0.195
  const mid = [
    [lo, -0.92], [lo + 0.95, crest - 0.02], [lo + 2.6, crest], [(lo + hi) / 2 - 0.6, crest], [(lo + hi) / 2, crest - 0.06], [(lo + hi) / 2 + 0.6, crest], [hi - 2.6, crest], [hi - 0.95, crest - 0.02], [hi, -0.92],
  ]
  const cols = [...REACH.slice(1).reverse().map((e) => [lo - e, null]), ...mid, ...REACH.slice(1).map((e) => [hi + e, null])]
  const step = 8,
    rows = CHUNK / step + 3,
    n = cols.length
  const pos = new Float32Array(rows * n * 3),
    mix = new Float32Array(rows * n * 4),
    soil = new Float32Array(rows * n * 2),
    bed = new Float32Array(rows * n * 2)
  const p = {},
    q = {}
  const ox = Math.floor(origin.x / TILE) * TILE,
    oz = Math.floor(origin.z / TILE) * TILE
  const biome = def.biome
  for (let r = 0; r < rows; r++) {
    const s = clamp(from + (r - 1) * step, 0, route.length)
    route.pose(s, 0, p)
    const kind = route.kindAt(s)
    for (let c = 0; c < n; c++) {
      const [d, top] = cols[c],
        k = r * n + c
      route.pose(s, d, q)
      const e = d < lo ? lo - d : d > hi ? d - hi : 0
      const regional = e > 140 ? route.nearest(q.x, q.z).y : undefined
      let y = route.ground(s, d, q.x, q.z, regional)
      const bedded = top != null && kind !== 2
      if (bedded && kind === 1) y = Math.min(y, p.y - 1.1)
      if (bedded && kind !== 1) y = p.y + top + (top > -0.5 ? route.cant(d, p.roll) : 0)
      pos[k * 3] = q.x - origin.x
      pos[k * 3 + 1] = y - origin.y
      pos[k * 3 + 2] = q.z - origin.z
      soil[k * 2] = q.x - ox
      soil[k * 2 + 1] = q.z - oz
      bed[k * 2] = bedded && !kind ? 1 : 0
      bed[k * 2 + 1] = d * def.side
      const patch = fbm(q.x / 60, q.z / 60, 3)
      const m = k * 4
      mix[m] = smooth(0.02, 0.4, patch) * 0.9
      mix[m + 1] = smooth(12, 40, e) * smooth(-0.1, 0.35, fbm(q.x / 130 + 9, q.z / 130, 3)) * 0.8
      mix[m + 3] = e > 0 && e < 6 && !kind ? 1 - smooth(1.5, 5.5, e) * 1 : 0
      if (biome === 'coast' && route.sample(d < 0 ? route.hillL : route.hillR, s) < 0.5 && e > 10) mix[m + 3] = Math.max(mix[m + 3], smooth(route.biome.sea + 2.1, route.biome.sea + 1.1, y))
    }
  }
  return strip(rows, n, pos, mix, soil, bed, (r, c) => {
    // Leave the mouth of a tunnel open.
    const a = route.kindAt(from + (r - 1) * step),
      b = route.kindAt(from + r * step)
    const [d] = cols[c],
      [d2] = cols[c + 1]
    return (a === 2) !== (b === 2) && d >= lo - 0.8 && d2 <= hi + 0.8
  })
}

const P = {}
/** Large, simple tiles for the landscape beyond the corridor. */
export function farTile(route, cx, cz, size, cells, drop) {
  const n = cells + 3,
    pos = new Float32Array(n * n * 3),
    mix = new Float32Array(n * n * 4),
    soil = new Float32Array(n * n * 2),
    bed = new Float32Array(n * n * 2)
  const step = size / cells
  const ox = Math.floor(cx / TILE) * TILE,
    oz = Math.floor(cz / TILE) * TILE
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const x = cx + (c - 1) * step,
        z = cz + (r - 1) * step,
        k = r * n + c
      const m = route.nearest(x, z)
      // Beyond the end of the line, ease back to open country.
      let y = route.ground(m.s, m.d, x, z, m.y)
      const inner = Math.abs(m.d) < 285 && m.past < 30
      if (inner) {
        // Big triangles must not bridge a cutting, so they stay under the rails.
        const near = smooth(285, 120, Math.abs(m.d))
        y += Math.min(0, route.pose(clamp(m.s, 0, route.length), 0, P).y - y) * near - 5 - step * 0.12 * near
      }
      pos[k * 3] = x - cx
      pos[k * 3 + 1] = y - drop
      pos[k * 3 + 2] = z - cz
      soil[k * 2] = x - ox
      soil[k * 2 + 1] = z - oz
      mix[k * 4] = smooth(0.02, 0.4, fbm(x / 60, z / 60, 3)) * 0.9
      mix[k * 4 + 1] = smooth(-0.1, 0.35, fbm(x / 130 + 9, z / 130, 3)) * 0.85
    }
  return strip(n, n, pos, mix, soil, bed)
}

function strip(rows, n, pos, mix, soil, bed, skip) {
  // Smooth normals from neighboring samples. The outer ring exists only so
  // adjoining pieces agree along their seam.
  const nor = new Float32Array(rows * n * 3)
  for (let r = 1; r < rows - 1; r++)
    for (let c = 0; c < n; c++) {
      const k = (r * n + c) * 3,
        a = (r * n + Math.max(0, c - 1)) * 3,
        b = (r * n + Math.min(n - 1, c + 1)) * 3,
        u = k - n * 3,
        v = k + n * 3
      const ax = pos[b] - pos[a], ay = pos[b + 1] - pos[a + 1], az = pos[b + 2] - pos[a + 2]
      const bx = pos[v] - pos[u], by = pos[v + 1] - pos[u + 1], bz = pos[v + 2] - pos[u + 2]
      let x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx
      const l = (y < 0 ? -1 : 1) / Math.hypot(x, y, z)
      x *= l; y *= l; z *= l
      nor[k] = x
      nor[k + 1] = y
      nor[k + 2] = z
      const m = (k / 3) * 4,
        steep = smooth(0.8, 0.58, y)
      mix[m + 2] = Math.max(mix[m + 2], steep)
      const left = 1 - mix[m + 2]
      mix[m] *= left
      mix[m + 1] *= left * (1 - mix[m])
      mix[m + 3] *= lerp(left, 1, 0.3)
      if (mix[m + 3] > 0.02) (mix[m] *= 1 - mix[m + 3]), (mix[m + 1] *= 1 - mix[m + 3])
    }
  const index = []
  for (let r = 1; r < rows - 2; r++)
    for (let c = 0; c < n - 1; c++) {
      if (skip?.(r, c)) continue
      const a = r * n + c,
        b = a + 1,
        d = a + n,
        e = d + 1
      // Wind faces upward whichever way the grid runs.
      const up = (pos[b * 3] - pos[a * 3]) * (pos[d * 3 + 2] - pos[a * 3 + 2]) - (pos[b * 3 + 2] - pos[a * 3 + 2]) * (pos[d * 3] - pos[a * 3])
      if (up < 0) index.push(a, b, d, b, e, d)
      else index.push(a, d, b, b, d, e)
    }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.BufferAttribute(pos, 3))
  g.setAttribute('normal', new T.BufferAttribute(nor, 3))
  g.setAttribute('uv', new T.BufferAttribute(soil, 2))
  g.setAttribute('aSoil', g.attributes.uv)
  g.setAttribute('aMix', new T.BufferAttribute(mix, 4))
  g.setAttribute('aBed', new T.BufferAttribute(bed, 2))
  g.setIndex(index)
  return g
}

/** Ballast on a bridge deck, as a separate narrow strip. */
export function deckBed(route, index, origin) {
  const lo = Math.min(0, route.def.side * 4.3) - 2.35,
    hi = Math.max(0, route.def.side * 4.3) + 2.35
  const cols = [[lo, -0.6], [lo + 0.75, -0.215], [(lo + hi) / 2, -0.23], [hi - 0.75, -0.215], [hi, -0.6]]
  const rows = CHUNK / 8 + 3,
    n = cols.length,
    q = {}
  const pos = new Float32Array(rows * n * 3), mix = new Float32Array(rows * n * 4), soil = new Float32Array(rows * n * 2), bed = new Float32Array(rows * n * 2).fill(1)
  const on = []
  for (let r = 0; r < rows; r++) {
    const s = clamp(index * CHUNK + (r - 1) * 8, 0, route.length)
    on.push(route.kindAt(s) !== 0)
    for (let c = 0; c < n; c++) {
      const k = r * n + c
      route.pose(s, cols[c][0], q)
      pos.set([q.x - origin.x, q.y - origin.y + cols[c][1] + route.cant(cols[c][0], q.roll), q.z - origin.z], k * 3)
      soil.set([q.x % TILE, q.z % TILE], k * 2)
      bed[k * 2 + 1] = cols[c][0] * route.def.side
    }
  }
  return strip(rows, n, pos, mix, soil, bed, (r) => !on[r] && !on[r + 1])
}
