// Turns CC0 source scans into the compact art the train simulator ships with.
//   node scripts/trains-bake.mjs <source folder> [trees|skies|ground]
// The source folder holds models/<id>/<id>.gltf, tex/<id>_{diff,nor,rough}.jpg
// and sky/<id>.hdr from Poly Haven. See games/trains/assets/NOTICE.txt.
import { once } from 'node:events'
import { createReadStream } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const [source, only] = process.argv.slice(2)
if (!source) throw Error('Expected the folder with the downloaded sources')
const out = fileURLToPath(new URL('../games/trains/assets/', import.meta.url))
await mkdir(out, { recursive: true })

const page = `
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'

const r = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true, premultipliedAlpha: false })
r.setClearColor(0, 0)
const b64 = async (canvas, q) => {
  const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/webp', q))
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let s = ''
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(s)
}
function read(w, h) {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const x = c.getContext('2d', { willReadFrequently: true })
  x.drawImage(r.domElement, 0, 0, w, h)
  return [c, x]
}
// Push leaf color into transparent texels so mipmaps have no dark fringe.
function bleed(x, w, h) {
  const im = x.getImageData(0, 0, w, h), d = im.data
  let sr = 0, sg = 0, sb = 0, n = 0
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { sr += d[i]; sg += d[i + 1]; sb += d[i + 2]; n++ }
  sr /= n; sg /= n; sb /= n
  const known = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) if (d[i * 4 + 3] > 40) known[i] = 1; else { d[i * 4] = sr; d[i * 4 + 1] = sg; d[i * 4 + 2] = sb }
  for (let pass = 0; pass < 10; pass++) {
    const next = known.slice()
    for (let y = 0; y < h; y++) for (let q = 0; q < w; q++) {
      const i = y * w + q
      if (known[i]) continue
      let a = 0, b = 0, c = 0, m = 0
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const u = q + dx, v = y + dy
        if (u < 0 || v < 0 || u >= w || v >= h || !known[v * w + u]) continue
        const j = (v * w + u) * 4
        a += d[j]; b += d[j + 1]; c += d[j + 2]; m++
      }
      if (m) { d[i * 4] = a / m; d[i * 4 + 1] = b / m; d[i * 4 + 2] = c / m; next[i] = 1 }
    }
    known.set(next)
  }
  return im
}

function palm(seed, tall) {
  // No CC0 palm scan is available. Grow a cabbage palm from curved, pleated fronds.
  let s = seed
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  const root = new T.Group()
  const bark = new T.MeshStandardMaterial({ vertexColors: true })
  const trunk = new T.CylinderGeometry(0.17, 0.22, tall, 18, 90, true)
  trunk.translate(0, tall / 2, 0)
  const lean = (rnd() - 0.5) * 0.9
  const p = trunk.attributes.position, col = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / tall
    const ring = 0.93 + 0.1 * Math.abs(Math.sin(y * tall * 11))
    p.setXYZ(i, p.getX(i) * ring + lean * y * y, p.getY(i), p.getZ(i) * ring)
    const k = 0.18 + 0.14 * ring * rnd() + 0.05 * y
    col.set([k * 1.08, k * 0.95, k * 0.78], i * 3)
  }
  trunk.setAttribute('color', new T.BufferAttribute(col, 3)); trunk.computeVertexNormals()
  root.add(new T.Mesh(trunk, bark))
  const green = new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide })
  const pos = [], color = []
  const v = () => new T.Vector3()
  for (let f = 0; f < 58; f++) {
    const az = f * 2.39996, up = 1.35 - 2.35 * (f / 58), dead = f > 50
    const len = 1.75 + rnd() * 0.5
    const dir = new T.Vector3(Math.cos(az) * Math.cos(up), Math.sin(up), Math.sin(az) * Math.cos(up))
    const base = new T.Vector3(lean, tall - 0.1, 0), stalk = base.clone().addScaledVector(dir, len * 0.75)
    stalk.y -= 0.12 * len
    const side = v().crossVectors(dir, new T.Vector3(0, 1, 0)).normalize(), n = v().crossVectors(side, dir)
    const tint = dead ? [0.36, 0.27, 0.14] : [0.13 + rnd() * 0.07, 0.235 + rnd() * 0.09, 0.065]
    const quad = (a, b, w0, w1, sd, k) => {
      const A = a.clone().addScaledVector(sd, w0), B = a.clone().addScaledVector(sd, -w0)
      const C = b.clone().addScaledVector(sd, w1), D = b.clone().addScaledVector(sd, -w1)
      for (const q of [A, B, C, C, B, D]) { pos.push(q.x, q.y, q.z); color.push(tint[0] * k, tint[1] * k, tint[2] * k) }
    }
    quad(base, stalk, 0.022, 0.014, side, 1.4)
    for (let l = 0; l < 46; l++) {
      const t = (l / 45 - 0.5) * 2
      const ang = t * 1.72, ll = (1.05 - 0.34 * t * t) * (0.92 + rnd() * 0.16)
      const d = dir.clone().multiplyScalar(Math.cos(ang)).addScaledVector(side, Math.sin(ang)).addScaledVector(n, 0.22 * Math.abs(t))
      const mid = stalk.clone().addScaledVector(d, ll * 0.58)
      const tip = mid.clone().addScaledVector(d, ll * 0.42); tip.y -= 0.17 + rnd() * 0.22
      const s2 = v().crossVectors(d, n).normalize(), k = 0.78 + rnd() * 0.5
      quad(stalk, mid, 0.012, 0.03, s2, k); quad(mid, tip, 0.03, 0.003, s2, k * 1.12)
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(color, 3)); g.computeVertexNormals()
  root.add(new T.Mesh(g, green))
  return root
}

window.tree = async (id, { cell = 512, node, kind, model, clump } = {}) => {
  let root
  if (kind === 'palm') root = palm(id.length * 7919 + id.charCodeAt(5), id.endsWith('a') ? 7.6 : id.endsWith('b') ? 5.2 : 9.4)
  else {
    const from = model ?? id
    const { scene } = await new GLTFLoader().loadAsync('/models/' + from + '/' + from + '.gltf')
    root = scene
    if (node != null) {
      const picks = root.children
      const keep = picks[node]
      if (keep) { root = new T.Group(); keep.position.set(0, 0, 0); root.add(keep) }
    }
  }
  if (clump) {
    // Scatter single tufts into a patch that fills a card.
    let s = 77
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
    const parts = root.children.filter((c) => !clump.match || c.name.includes(clump.match))
    root = new T.Group()
    for (let i = 0; i < clump.count; i++) {
      const c = parts[i % parts.length].clone(), a = rnd() * 6.283, d = Math.sqrt(rnd()) * clump.radius
      c.position.set(Math.cos(a) * d, 0, Math.sin(a) * d); c.rotation.y = rnd() * 6.283; c.scale.multiplyScalar(0.75 + rnd() * 0.5)
      root.add(c)
    }
  }
  root.updateMatrixWorld(true)
  const box = new T.Box3().setFromObject(root, true)
  // Center on the foot of the plant, not on a leaning crown.
  let fx = 0, fz = 0, fn = 0
  const tmp = new T.Vector3()
  root.traverse((m) => {
    if (!m.isMesh) return
    const p = m.geometry.attributes.position, step = Math.max(1, Math.floor(p.count / 40000))
    for (let i = 0; i < p.count; i += step) {
      tmp.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld)
      if (tmp.y < box.min.y + (box.max.y - box.min.y) * 0.06) { fx += tmp.x; fz += tmp.z; fn++ }
    }
  })
  fx /= fn; fz /= fn
  const H = box.max.y - Math.max(box.min.y, -0.15)
  const R = Math.max(box.max.x - fx, fx - box.min.x, box.max.z - fz, fz - box.min.z)
  const y0 = Math.max(box.min.y, -0.15)
  const aspect = Math.min(1, Math.max(0.375, (2 * R) / H)), w = Math.round((cell * aspect) / 32) * 32
  const halfW = Math.max(R, (H * w) / cell / 2), h2 = (2 * halfW * cell) / w
  const shared = { center: { value: new T.Vector3(fx, y0 + H * 0.58, fz) }, size: { value: new T.Vector3(R, H * 0.52, R) } }
  const passes = [0, 1].map((pass) => {
    const cache = new Map()
    return (m) => {
      if (cache.has(m)) return cache.get(m)
      if (m.map) m.map.updateMatrix()
      const mat = new T.ShaderMaterial({
        uniforms: { map: { value: m.map }, nm: { value: m.normalMap }, cut: { value: m.alphaTest || (m.transparent ? 0.35 : 0.3) },
          tint: { value: m.color.clone() }, tm: { value: m.map ? m.map.matrix : new T.Matrix3() }, masked: { value: !!m.map && !/bark|trunk/.test(m.name) }, ...shared },
        side: T.DoubleSide,
        vertexColors: kind === "palm",
        vertexShader: \`uniform mat3 tm; varying vec2 u; varying vec3 n, p, c; void main(){ u = (tm * vec3(uv, 1.0)).xy;
          c = vec3(1.0);
          #ifdef USE_COLOR
          c = color;
          #endif
          n = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); p = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }\`,
        fragmentShader: \`uniform sampler2D map; uniform vec3 center, size, tint; uniform float cut; uniform bool masked; varying vec2 u; varying vec3 n, p, c;
          void main(){
            vec4 t = \${m.map ? 'texture2D(map, u)' : 'vec4(1.0)'};
            if (t.a < cut || (masked && max(t.r, max(t.g, t.b)) < 0.0085)) discard;
            vec3 q = (p - center) / size;
            vec3 N = normalize(n); if (!gl_FrontFacing) N = -N;
            N = normalize(mix(N, normalize(q + vec3(0.0, 0.25, 0.0)), 0.55));
            N = normalize(mat3(viewMatrix) * N);
            vec3 v = normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]));
            float ahead = dot(q, v), rim = sqrt(max(0.0, 1.0 - min(1.0, dot(q - v * ahead, q - v * ahead))));
            float ao = clamp(1.0 - 0.62 * max(0.0, rim - ahead), 0.18, 1.0) * mix(0.62, 1.0, smoothstep(-0.9, 0.5, q.y));
            vec3 col = t.rgb * tint * c;
            \${pass ? 'gl_FragColor = vec4(N.xy * 0.5 + 0.5, ao, 1.0);' : 'gl_FragColor = vec4(pow(col, vec3(1.0 / 2.2)), 1.0);'}
          }\`,
      })
      cache.set(m, mat)
      return mat
    }
  })
  const original = new Map()
  root.traverse((m) => m.isMesh && original.set(m, m.material))
  const scene = new T.Scene(); scene.add(root)
  const cam = new T.OrthographicCamera(-halfW, halfW, h2, 0, 0.01, R * 12)
  const ss = 3
  const results = []
  for (const pass of [0, 1]) {
    for (const [m, mat] of original) m.material = Array.isArray(mat) ? mat.map(passes[pass]) : passes[pass](mat)
    const sheet = document.createElement('canvas')
    sheet.width = w * 4; sheet.height = cell
    const sx = sheet.getContext('2d')
    r.setPixelRatio(1); r.setSize(w * ss, cell * ss, false)
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2
      cam.position.set(fx + Math.sin(a) * R * 6, y0, fz + Math.cos(a) * R * 6)
      cam.lookAt(fx, y0, fz)
      r.outputColorSpace = T.LinearSRGBColorSpace
      r.render(scene, cam)
      const [c, x] = read(w, cell)
      x.putImageData(bleed(x, w, cell), 0, 0)
      sx.drawImage(c, k * w, 0)
    }
    if (pass) {
      const x2 = sx.getImageData(0, 0, sheet.width, cell); for (let i = 3; i < x2.data.length; i += 4) x2.data[i] = 255
      sx.putImageData(x2, 0, 0)
    }
    results.push(await b64(sheet, pass ? 0.8 : 0.84))
  }
  root.traverse((m) => m.isMesh && m.geometry.dispose())
  return { images: results, info: { w: +(2 * halfW).toFixed(2), h: +h2.toFixed(2), cell: [w, cell] } }
}

window.sky = async (id, { width = 4096, q = 0.9 } = {}) => {
  const tex = await new HDRLoader().setDataType(T.FloatType).loadAsync('/sky/' + id + '.hdr')
  const { data, width: W, height: H } = tex.image
  // Keep a little below the horizon. The ground hides the rest.
  const rows = Math.floor(H * 0.56)
  let peak = 0, sx = 0, sy = 0, sz = 0, sum = [0, 0, 0], area = 0, hor = [0, 0, 0], hn = 0
  const lum = (i) => data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722
  for (let y = 0; y < H / 2; y++) for (let x = 0; x < W; x++) peak = Math.max(peak, lum((y * W + x) * 4))
  const sunPart = [0, 0, 0]
  for (let y = 0; y < H / 2; y++) {
    const th = ((y + 0.5) / H) * Math.PI, dA = Math.sin(th) * (Math.PI / H) * ((2 * Math.PI) / W)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4, L = lum(i), ph = ((x + 0.5) / W) * 2 * Math.PI
      if (L > peak * 0.5) { const k = L * dA; sx += k * Math.sin(th) * Math.cos(ph); sy += k * Math.cos(th); sz += k * Math.sin(th) * Math.sin(ph) }
      for (let c = 0; c < 3; c++) {
        sum[c] += Math.min(data[i + c], 40) * dA * Math.cos(th)
        if (L > 40) sunPart[c] += data[i + c] * dA
      }
      if (y > H * 0.47) { hn++; for (let c = 0; c < 3; c++) hor[c] += Math.min(data[i + c], 8) }
    }
  }
  const len = Math.hypot(sx, sy, sz)
  const scale = 0.5 / Math.max(1e-6, (hor[0] + hor[1] + hor[2]) / 3 / hn)
  const c = document.createElement('canvas'); c.width = W; c.height = rows
  const x = c.getContext('2d'), im = x.createImageData(W, rows)
  for (let i = 0; i < W * rows; i++) for (let k = 0; k < 4; k++) {
    const v = data[i * 4 + k] * scale
    im.data[i * 4 + k] = k === 3 ? 255 : Math.round(255 * Math.sqrt(v / (1 + v)) + (Math.random() - 0.5) * 0.9)
  }
  x.putImageData(im, 0, 0)
  const d = document.createElement('canvas'); d.width = width; d.height = Math.round((rows * width) / W)
  const dx = d.getContext('2d'); dx.imageSmoothingQuality = 'high'; dx.drawImage(c, 0, 0, d.width, d.height)
  return { image: await b64(d, q), info: { scale: +scale.toPrecision(4), rows: rows / H, sun: [sx / len, sy / len, sz / len].map((v) => +v.toFixed(4)),
    peak: +peak.toFixed(1), sunLight: sunPart.map((v) => +(v * scale).toPrecision(4)), light: sum.map((v) => +(v * scale).toPrecision(4)), horizon: hor.map((v) => +((v / hn) * scale).toPrecision(3)) } }
}

const load = (url) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(Error(url)); i.src = url })
// RGB color plus roughness in one sheet: top half color, bottom half normal.xy + roughness.
window.ground = async (id, size, q = 0.8) => {
  const [a, n, g] = await Promise.all(['diff', 'nor', 'rough'].map((k) => load('/tex/' + id + '_' + k + '.jpg')))
  const c = document.createElement('canvas'); c.width = size; c.height = size * 2
  const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'
  x.drawImage(g, 0, 0, size, size)
  const rough = x.getImageData(0, 0, size, size).data
  x.drawImage(a, 0, 0, size, size); x.drawImage(n, 0, size, size, size)
  const px = x.getImageData(0, size, size, size)
  for (let i = 2; i < px.data.length; i += 4) px.data[i] = rough[i]
  x.putImageData(px, 0, size)
  const avg = x.getImageData(0, 0, size, size).data
  let m = [0, 0, 0]; for (let i = 0; i < avg.length; i += 4) for (let k = 0; k < 3; k++) m[k] += avg[i + k]
  return { image: await b64(c, q), mean: m.map((v) => Math.round((v / avg.length) * 4)) }
}
`
const js = (
  await build({
    stdin: { contents: page, resolveDir: fileURLToPath(new URL('../', import.meta.url)), loader: 'js' },
    bundle: true, write: false, format: 'iife', target: 'es2022',
  })
).outputFiles[0].text

const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(req.url.split('?')[0]))
  if (path === '/') return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><script src="/bake.js"></script>')
  if (path === '/bake.js') return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(js)
  createReadStream(join(source, path)).on('error', () => res.writeHead(404).end()).pipe(res)
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')

const TREES = {
  oak: { model: 'island_tree_01' }, elm: { model: 'island_tree_02' }, ash: { model: 'island_tree_03' }, birch: { model: 'tree_small_02' },
  fir_a: { model: 'fir_tree_01', node: 0 }, fir_b: { model: 'fir_tree_01', node: 1 }, fir_c: { model: 'fir_tree_01', node: 2 },
  sapling: { model: 'fir_sapling_medium', node: 0 },
  pine_a: { model: 'pine_sapling_medium', node: 0 }, pine_b: { model: 'pine_sapling_medium', node: 1 },
  scrub_a: { model: 'searsia_burchellii', node: 0 }, scrub_b: { model: 'searsia_lucida', node: 0 }, quiver: { model: 'quiver_tree_01' },
  palm_a: { kind: 'palm' }, palm_b: { kind: 'palm' }, palm_c: { kind: 'palm' },
  bush_a: { model: 'shrub_01', clump: { count: 9, radius: 0.5 }, cell: 256 }, bush_b: { model: 'shrub_02', node: 0, cell: 256 }, bush_c: { model: 'shrub_04', clump: { count: 4, radius: 0.2 }, cell: 256 },
  bush_d: { model: 'wild_rooibos_bush', node: 0, cell: 256 },
  grass_a: { model: 'grass_medium_01', clump: { match: 'tall', count: 26, radius: 0.55 }, cell: 256 },
  grass_b: { model: 'grass_medium_02', clump: { count: 22, radius: 0.42 }, cell: 256 },
  fern: { model: 'fern_02', clump: { count: 5, radius: 0.35 }, cell: 256 },
  weed: { model: 'weed_plant_02', clump: { count: 7, radius: 0.4 }, cell: 256 },
}
const SKIES = process.env.SKIES?.split(',') ?? [
  'kloofendal_43d_clear_puresky', 'kloofendal_48d_partly_cloudy_puresky', 'kloofendal_overcast_puresky',
  'belfast_sunset_puresky', 'qwantani_dawn_puresky', 'qwantani_night_puresky',
]
const GROUND = {
  gravel_stones: 1024, gravel_floor_02: 1024, leafy_grass: 1024, sparse_grass: 1024, withered_grass: 1024, forrest_ground_01: 1024,
  dry_ground_rocks: 512, coast_sand_01: 512, red_sand: 512, red_laterite_soil_stones: 1024, rock_face_03: 1024, cliff_side: 1024, snow_02: 512,
  concrete_wall_008: 512, concrete_pavement: 512, asphalt_02: 512, brick_wall_006: 512, corrugated_iron_02: 512, rusty_metal_02: 512,
  weathered_brown_planks: 512, brown_leather: 512, roof_07: 512,
}

const manifest = JSON.parse(await readFile(out + 'manifest.json', 'utf8').catch(() => '{"trees":{},"skies":{},"ground":{}}'))
const save = () => writeFile(out + 'manifest.json', JSON.stringify(manifest, null, 1) + '\n')
const put = (name, data) => writeFile(out + name, Buffer.from(data, 'base64'))
const browser = await chromium.launch()
try {
  const p = await browser.newPage()
  p.on('console', (m) => console.log('  ', m.text().slice(0, 300)))
  p.setDefaultTimeout(0)
  await p.goto('http://127.0.0.1:' + server.address().port + '/')
  const wanted = process.env.ONLY?.split(',')
  if (!only || only === 'trees')
    for (const [id, options] of Object.entries(TREES)) {
      if (wanted && !wanted.includes(id)) continue
      try {
        const { images, info } = await p.evaluate(([id, o]) => window.tree(id, o), [id, options])
        await put('tree-' + id + '.webp', images[0])
        await put('tree-' + id + '-n.webp', images[1])
        manifest.trees[id] = info
        console.log(id, JSON.stringify(info), images.map((i) => Math.round((i.length * 0.75) / 1024) + ' KB').join(' '))
        await save()
      } catch (error) {
        console.log(id, 'failed', error.message.slice(0, 200))
        await p.goto('http://127.0.0.1:' + server.address().port + '/')
      }
    }
  if (!only || only === 'skies')
    for (const id of SKIES) {
      const { image, info } = await p.evaluate((id) => window.sky(id), id)
      await put('sky-' + id + '.webp', image)
      manifest.skies[id] = info
      console.log(id, JSON.stringify(info), Math.round((image.length * 0.75) / 1024) + ' KB')
      await save()
    }
  if (!only || only === 'ground')
    for (const [id, size] of Object.entries(GROUND)) {
      const { image, mean } = await p.evaluate(([id, s]) => window.ground(id, s), [id, size])
      await put('ground-' + id + '.webp', image)
      manifest.ground[id] = { size, mean }
      console.log(id, mean, Math.round((image.length * 0.75) / 1024) + ' KB')
      await save()
    }
} finally {
  await browser.close()
  server.close()
}
