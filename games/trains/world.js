import * as T from 'three'
import { plantArrays } from './art.js'
import { air, atmosphere } from './air.js'
import { buildFacades, L } from './facades.js'
import { corridor, deckBed, farTile, meanGround, terrainMaterial } from './terrain.js'
import { Plants } from './plants.js'
import { Ballast } from './ballast.js'
import { modelled, Woods } from './woods.js'
import { FLORA, scatter } from './flora.js'
import { Batch, at, keep, shape } from './mesher.js'
import { CHUNK, Route, TRACKS } from './routes.js'
import { beside, bridges, catenary, crossing, details, poles, rails, sleeperGeometry, sleepers, stations, towns, tunnels } from './line.js'
import { clamp, random, smooth } from './util.js'

/** Lens glare: a hot core with a long, soft tail. Stored in floats so it never bands at night. */
const glowMap = () =>
  keep('glow', () => {
    const n = 128, d = new Uint16Array(n * n * 4), f = T.DataUtils.toHalfFloat, one = f(1)
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const r = Math.min(1, Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / (n / 2)), v = f((Math.exp(-r * r * 260) + 0.3 * Math.exp(-r * 13) + 0.035 * Math.exp(-r * 4)) * (1 - r * r) ** 2)
      d.set([v, v, v, one], (y * n + x) * 4)
    }
    const t = new T.DataTexture(d, n, n, T.RGBAFormat, T.HalfFloatType)
    t.minFilter = t.magFilter = T.LinearFilter
    t.needsUpdate = true
    return t
  })
export function glow(color, size, strength = 1) {
  const s = new T.Sprite(new T.SpriteMaterial({ map: glowMap(), color: new T.Color(color).multiplyScalar(strength), blending: T.AdditiveBlending, depthWrite: false, transparent: true, fog: false }))
  s.scale.setScalar(size)
  return s
}

const TIERS = {
  low: { ahead: 1400, behind: 300, detail: 160, density: 0.35, near: [1200, 20, 1700, 0], cells: 16, ground: 512, far: 6200, plants: 768, wood: 512, woods: [9, 34] },
  medium: { ahead: 2200, behind: 500, detail: 240, density: 0.75, cells: 22, ground: 1024, far: 8000, plants: 1024, wood: 1024, woods: [20, 62] },
  high: { ahead: 3000, behind: 700, detail: 340, density: 1.1, cells: 28, ground: 1024, far: 10500, plants: 2048, wood: 1024, woods: [38, 105] },
}

export class World {
  constructor(scene, renderer) {
    this.scene = scene
    this.renderer = renderer
    this.root = new T.Group()
    scene.add(this.root)
    this.chunks = new Map()
    this.far = new Map()
    this.queue = []
    this.shift = new T.Vector3()
    this.signs = new Map()
    this.lampOff = atmosphere(new T.MeshStandardMaterial({ color: 0x1a0505, roughness: 0.25 }), {}, 'plain')
    this.lampRed = new T.MeshBasicMaterial({ color: new T.Color(6, 0.25, 0.12) })
    this.lineMaterial = atmosphere(new T.LineBasicMaterial({ color: 0x17191b, transparent: true, opacity: 0.85 }), {}, 'line')
    this.colors = {
      0: new T.MeshBasicMaterial({ color: new T.Color(9, 0.35, 0.18) }),
      1: new T.MeshBasicMaterial({ color: new T.Color(8, 4.2, 0.35) }),
      2: new T.MeshBasicMaterial({ color: new T.Color(0.3, 6, 1.9) }),
      off: atmosphere(new T.MeshStandardMaterial({ color: 0x0b0d0e, roughness: 0.15, metalness: 0.2 }), {}, 'plain'),
    }
    this.waterMaterial = this.makeWater()
    this.signals = []
    this.time = 0
  }
  async prepare() {
    this.facades ??= await buildFacades()
  }
  sign = (map) => {
    if (!this.signs.has(map)) this.signs.set(map, atmosphere(new T.MeshStandardMaterial({ map, roughness: 0.42, metalness: 0.05, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.02 }), {}, 'plain'))
    return this.signs.get(map)
  }
  async load(def, tier = 'high') {
    this.clear()
    this.tier = TIERS[tier]
    this.route = new Route(def)
    const f = FLORA[def.biome]
    this.species = Object.keys(f.sprites)
    const key = def.biome + tier
    if (this.loaded !== key) {
      const [soil, plants, woods] = await Promise.all([terrainMaterial(def.biome, this.tier.ground), plantArrays(this.species, this.tier.plants, this.tier.plants / 2), Woods.make(this.species, this.species.map((k) => new T.Vector3(...f.sprites[k])), this.tier)])
      this.dropArt?.()
      this.soil = soil
      const gains = this.species.map((k) => new T.Vector4(...f.sprites[k], f.tufts.some((t) => t[0] === k) ? 1 : 0))
      this.woods = woods
      this.plants = new Plants(plants, gains, modelled(this.species), this.tier.woods[1])
      this.layers = this.species.map((k) => woods.ids.indexOf(k))
      this.dropArt = () => {
        plants.color.dispose()
        plants.normal.dispose()
        soil.dispose()
        woods.dispose()
      }
      this.loaded = key
    }
    this.root.add(this.woods.group)
    this.ballast?.group.removeFromParent()
    this.ballast = this.tier.density > 0.5 ? new Ballast(def, this.tier.density > 1 ? 34 : 20) : null
    if (this.ballast) this.root.add(this.ballast.group)
    this.stirred = true
    this.mean = meanGround(def.biome)
    if (def.biome === 'coast') {
      this.sea = new T.Mesh(new T.PlaneGeometry(26000, 26000).rotateX(-Math.PI / 2), this.waterMaterial)
      this.sea.receiveShadow = true
      this.root.add(this.sea)
    }
    this.crossings = []
  }
  clear() {
    for (const c of this.chunks.values()) this.drop(c)
    for (const m of this.far.values()) m.geometry.dispose(), m.removeFromParent()
    for (const q of this.signals) q.group.removeFromParent()
    this.signals = []
    this.chunks.clear()
    this.far.clear()
    this.queue = []
    this.job = null
    this.sea?.removeFromParent()
    this.sea = null
    this.crossings = []
  }
  drop(c) {
    c.group.traverse((o) => {
      if (o.isInstancedMesh) return o.dispose()
      if (o.isMesh || o.isLine) if (!o.userData.shared && ![shape.plane(), shape.tube(16)].includes(o.geometry)) o.geometry.dispose()
    })
    c.group.removeFromParent()
    this.crossings = this.crossings.filter((k) => k.chunk !== c)
  }
  makeWater() {
    return atmosphere(
      new T.MeshStandardMaterial({ color: 0x0a2a30, roughness: 0.07, metalness: 0, envMapIntensity: 1 }),
      {
        head: `float wh(vec2 p){ uvec2 q = uvec2(ivec2(p)) * uvec2(1597334673u, 3812015801u); uint n = (q.x ^ q.y) * 1597334673u; return float(n >> 8) / 16777215.0; }
          float wn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(wh(i), wh(i + vec2(1, 0)), f.x), mix(wh(i + vec2(0, 1)), wh(i + vec2(1, 1)), f.x), f.y); }
          float wave(vec2 p){ float t = airTime; return wn(p * 0.09 + t * 0.22) * 2.2 + wn(p * 0.31 - vec2(t * 0.5, t * 0.2)) * 0.8 + wn(p * 1.1 + vec2(t * 0.9, -t * 0.7)) * 0.24 + wn(p * 3.1 - t * 1.4) * 0.07; }`,
        color: 'vec2 wp = vAir.xz + airShift.xz; float wd = length(vAir - cameraPosition);',
        normal: `{ float e = 0.12 + wd * 0.003; float k = (0.16 + airWet * 0.05) / (1.0 + wd * 0.0035);
          vec2 g = vec2(wave(wp + vec2(e, 0)) - wave(wp - vec2(e, 0)), wave(wp + vec2(0, e)) - wave(wp - vec2(0, e))) / (2.0 * e);
          normal = normalize((viewMatrix * vec4(normalize(vec3(-g.x * k, 1.0, -g.y * k)), 0.0)).xyz); }`,
        light: `float crest = smoothstep(2.45, 2.9, wave(wp)) * smoothstep(900.0, 60.0, wd) * 0.35; reflectedLight.directDiffuse += crest * directionalLights[0].color * 0.3;
          reflectedLight.indirectDiffuse *= 1.6;`,
      },
      'water',
    )
  }
  /** Builds a chunk in short steps so streaming never stalls a frame. */
  *build(index) {
    const { route } = this, from = index * CHUNK
    const origin = route.pose(from + CHUNK / 2, 0, {})
    const group = new T.Group()
    const x = { route, index, from, origin, group, batch: new Batch(), rnd: random(route.def.seed * 131 + index * 977), avoid: [], lines: [], sign: this.sign, material: this.facades.material, lampOff: this.lampOff }
    const chunk = { index, group, origin, from }
    const ground = new T.Mesh(corridor(route, index, origin), this.soil)
    ground.receiveShadow = true
    ground.castShadow = this.tier.density > 0.5
    ground.name = 'ground'
    group.add(ground)
    yield
    let kinds = 0
    for (let s = from - 8; s <= from + CHUNK + 8; s += 8) kinds |= 1 << route.kindAt(s)
    if (kinds & 6) {
      const bed = new T.Mesh(deckBed(route, index, origin), this.soil)
      bed.receiveShadow = true
      group.add(bed)
      if (kinds & 2) bridges(x)
      yield
    }
    if (kinds & 4) tunnels(x)
    rails(x)
    yield
    stations(x)
    yield
    if (route.def.wires) catenary(x)
    poles(x)
    details(x)
    yield
    towns(x)
    for (const s of route.def.crossings) if (s >= from && s < from + CHUNK) this.crossings.push(Object.assign(crossing(x, s), { chunk, state: 0 }))
    yield
    const solid = new T.Mesh(x.batch.geometry(), this.facades.material)
    solid.castShadow = solid.receiveShadow = true
    solid.name = 'solid'
    group.add(solid)
    if (x.lines.length) {
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.Float32BufferAttribute(x.lines, 3))
      group.add(new T.LineSegments(g, this.lineMaterial))
    }
    chunk.ties = sleepers(x, this.facades.material)
    chunk.ties.userData.shared = true
    chunk.ties.name = 'ties'
    group.add(chunk.ties)
    yield
    const flora = scatter(x, this.species, this.tier.density)
    chunk.trees = flora.trees
    this.stirred = true
    if (flora.trees.length) group.add(this.plants.mesh(flora.trees))
    if (flora.tufts.length) group.add((chunk.grass = this.plants.mesh(flora.tufts, false)))
    if (chunk.grass) chunk.grass.name = 'grass'
    yield
    const w = route.water.slice(Math.max(0, from / 4), (from + CHUNK) / 4 + 2).find((v) => !Number.isNaN(v))
    if (w != null) group.add(this.lake(route, from, w, origin))
    group.position.set(origin.x - this.shift.x, origin.y - this.shift.y, origin.z - this.shift.z)
    this.root.add(group)
    group.updateMatrixWorld(true)
    this.chunks.set(index, chunk)
  }
  lake(route, from, level, origin) {
    const q = {}, pos = [], idx = [], nor = []
    const land = route.structures.find((l) => l.water != null && from + CHUNK > l.from - 1 && from < l.to + 1)
    const a = land?.kind ? -900 : route.sample(route.hillL, from + 100) < route.sample(route.hillR, from + 100) ? -1500 : 4,
      b = land?.kind ? 900 : a < 0 ? -4 : 1500
    for (let i = 0; i <= 5; i++) for (const d of [a, b]) {
      route.pose(from - 4 + i * ((CHUNK + 8) / 5), d, q)
      pos.push(q.x - origin.x, level - origin.y, q.z - origin.z)
      nor.push(0, 1, 0)
    }
    for (let i = 0; i < 5; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
    g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2))
    g.setIndex(idx)
    const m = new T.Mesh(g, this.waterMaterial)
    m.receiveShadow = true
    return m
  }
  /** Keep coordinates near zero so the GPU's 32-bit math stays precise. */
  recenter(x, y, z) {
    const s = this.shift
    if (Math.hypot(x - s.x, z - s.z) < 900) return false
    s.set(Math.round(x / 100) * 100, 0, Math.round(z / 100) * 100)
    air.shift.value.copy(s)
    this.stirred = true
    for (const c of this.chunks.values()) c.group.position.set(c.origin.x - s.x, c.origin.y - s.y, c.origin.z - s.z), c.group.updateMatrixWorld(true)
    for (const m of this.far.values()) m.position.set(m.userData.x - s.x, -s.y, m.userData.z - s.z), m.updateMatrixWorld(true)
    for (const q of this.signals) this.placeSignal(q)
    return true
  }
  placeSignal(q) {
    const p = q.pose
    q.group.position.set(p.x - this.shift.x, p.y - this.shift.y, p.z - this.shift.z)
    q.group.updateMatrixWorld(true)
  }
  setSignals(list) {
    for (const q of this.signals) q.group.removeFromParent()
    this.signals = list.map((data) => this.makeSignal(data))
  }
  makeSignal(data) {
    const { route } = this, def = route.def, out = -def.side
    const group = new T.Group(), b = new Batch()
    const metal = { layer: L.plain, color: [0.4, 0.43, 0.45], tile: 0.4 }, black = { layer: L.plain, color: [0.018, 0.02, 0.022], tile: 0.5 }
    const d = out * (data.exit ? 3.0 : def.wires ? 2.9 : 3.3), high = def.sign === 'us' ? 4.6 : 3.9
    b.tube(0.08, high + 1.6, 0, (high - 0.4) / 2 - 0.3, 0, metal, 0, 0, 0, 12)
    b.box(0.6, 1.1, 0.55, 0, 0.1, -0.35, metal)
    for (const k of [-0.2, 0.2]) b.box(0.03, high + 0.4, 0.03, k, high / 2 - 0.2, -0.32, metal)
    for (let y = 0.6; y < high; y += 0.32) b.box(0.4, 0.025, 0.025, 0, y, -0.32, metal)
    const head = high + 0.15
    const plateShape = keep('signal-plate', () => {
      const s = new T.Shape(), w = 0.33, h = 0.38
      s.absarc(0, h, w, 0, Math.PI, false)
      s.absarc(0, -h, w, Math.PI, Math.PI * 2, false)
      return new T.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: false, curveSegments: 14 })
    })
    b.add(plateShape, at(0, head, 0.1), black)
    b.box(0.34, 1.02, 0.24, 0, head, 0, black)
    const lamps = []
    for (let i = 0; i < 3; i++) {
      const y = head + (1 - i) * 0.32
      const hood = keep('hood', () => new T.CylinderGeometry(0.125, 0.125, 0.28, 16, 1, true, Math.PI * 0.62, Math.PI * 1.76).rotateX(Math.PI / 2))
      b.add(hood, at(0, y, 0.26), black)
      const lamp = new T.Mesh(keep('lens', () => new T.CircleGeometry(0.1, 20)), this.colors.off)
      lamp.position.set(0, y, 0.145)
      group.add(lamp)
      lamps.push(lamp)
    }
    const body = new T.Mesh(b.geometry(), this.facades.glassy)
    body.castShadow = true
    group.add(body)
    const halo = glow('#ffffff', 1.2)
    group.add(halo)
    const pose = route.pose(data.at, d, {})
    group.rotation.y = -pose.h
    const q = { data, group, lamps, halo, pose, shown: null, head }
    this.placeSignal(q)
    return q
  }
  updateSignals(s) {
    for (const q of this.signals) {
      const gap = q.data.at - s, near = gap > -400 && gap < 2600
      if (near !== !!q.group.parent) near ? this.root.add(q.group) : q.group.removeFromParent()
      if (q.shown === q.data.aspect) continue
      q.shown = q.data.aspect
      // Green on top, then amber, then red closest to the driver's eye line.
      const row = { 2: 0, 1: 1, 0: 2 }[q.shown]
      q.lamps.forEach((l, i) => (l.material = i === row ? this.colors[q.shown] : this.colors.off))
      q.halo.position.set(0, q.head + (1 - row) * 0.32, 0.3)
      q.halo.material.color.setRGB(...{ 0: [1.6, 0.12, 0.05], 1: [1.5, 0.8, 0.08], 2: [0.1, 1.4, 0.5] }[q.shown])
    }
  }
  /** Loads around the train. `limit` caps the work done in this call, in ms. */
  update(s, dt, limit = 5, heading = 1) {
    const { route, tier } = this
    if (!route) return
    this.time += dt
    air.time.value = this.time
    const p = route.pose(s)
    this.recenter(p.x, p.y, p.z)
    const first = Math.max(0, Math.floor((s - (heading > 0 ? tier.behind : tier.ahead)) / CHUNK)),
      last = Math.min(Math.ceil(route.length / CHUNK) - 1, Math.floor((s + (heading > 0 ? tier.ahead : tier.behind)) / CHUNK))
    for (const [i, c] of this.chunks) {
      if (i < first - 1 || i > last + 1) {
        this.drop(c)
        this.chunks.delete(i)
        continue
      }
      const gap = Math.max(0, c.from - s, s - c.from - CHUNK)
      if (c.grass) c.grass.visible = gap < tier.detail
      c.ties.visible = gap < tier.detail * 3
      c.ties.geometry = sleeperGeometry(c.ties.userData.style, gap < 1 ? (tier.density > 0.5 ? 2 : 1) : gap < 40 ? 1 : 0)
    }
    const until = performance.now() + limit
    const here = Math.floor(s / CHUNK)
    do {
      if (!this.job) {
        let best = null
        for (let i = first; i <= last; i++) {
          if (this.chunks.has(i)) continue
          const cost = Math.abs(i - here) + ((i < here) === heading > 0 ? 3 : 0)
          if (!best || cost < best.cost) best = { i, cost }
        }
        if (best) this.job = this.build(best.i)
        else if (!this.farStep(p)) break
        else continue
      }
      if (this.job.next().done) this.job = null
    } while (performance.now() < until)
    if (this.sea) this.sea.position.set(p.x - this.shift.x, route.biome.sea - this.shift.y, p.z - this.shift.z)
    this.updateSignals(s)
    this.animate(s, dt)
  }
  /** Brings nearby trees up to full models. */
  look(eye, s) {
    this.ballast?.update(this.route, s, this.shift)
    air.eye.value.copy(eye)
    this.woods?.update(eye, this.chunks.values(), this.layers, this.shift, this.stirred)
    this.stirred = false
  }
  get ready() {
    return !this.job && this.settled
  }
  farStep(p) {
    const { tier, route } = this
    // Two rings of tiles. The coarse ring tucks under the fine one.
    this.wanted = []
    for (const [size, cells, reach, drop] of [tier.near ?? [800, 20, 2600, 0], [2000, tier.cells, tier.far, 16]]) {
      const cx = Math.round(p.x / size), cz = Math.round(p.z / size), n = Math.ceil(reach / size)
      for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) this.wanted.push([size + '/' + (cx + i) + '/' + (cz + j), (cx + i - 0.5) * size, (cz + j - 0.5) * size, size, cells, drop, Math.hypot(i, j) * size])
    }
    const keys = new Set(this.wanted.map((w) => w[0]))
    for (const [k, m] of this.far) if (!keys.has(k) && !(m.userData.size > 2000 && Math.hypot(m.userData.x - p.x, m.userData.z - p.z) < tier.far)) m.geometry.dispose(), m.removeFromParent(), this.far.delete(k)
    const next = this.wanted.filter((w) => !this.far.has(w[0])).sort((a, b) => a[6] - b[6])[0]
    this.settled = !next
    if (!next) return false
    const [key, x, z, size, cells, drop] = next
    const m = new T.Mesh(farTile(route, x, z, size, cells, drop), this.soil)
    m.userData = { x, z, size }
    m.position.set(x - this.shift.x, -this.shift.y, z - this.shift.z)
    m.receiveShadow = true
    this.root.add(m)
    m.updateMatrixWorld(true)
    this.far.set(key, m)
    return true
  }
  animate(s, dt) {
    this.ringing = null
    for (const c of this.crossings) {
      const gap = c.s - s
      const others = this.trains?.some((t) => Math.abs(t.s - c.s) < 480 + (t.length ?? 0)) ?? false
      const active = (gap < 850 && gap > -260) || others
      c.state = clamp(c.state + (active ? dt / 7 : -dt / 6))
      c.arms.forEach((arm, i) => (arm.rotation.z = (i ? 1 : 1) * -smooth(0.25, 1, 1 - c.state) * 1.45 * 1))
      const on = active && Math.floor(this.time * 1.8) % 2
      c.lamps[0].forEach((l) => (l.material = active && on ? this.lampRed : this.lampOff))
      c.lamps[1].forEach((l) => (l.material = active && !on ? this.lampRed : this.lampOff))
      if (active && (!this.ringing || Math.abs(gap) < Math.abs(this.ringing.gap))) this.ringing = { gap, s: c.s }
    }
  }
  local(s, d, out = {}) {
    const q = this.route.pose(s, d, out)
    q.x -= this.shift.x
    q.y -= this.shift.y
    q.z -= this.shift.z
    return q
  }
}
export { beside, TRACKS }
