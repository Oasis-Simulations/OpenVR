import * as T from 'three'
import { atmosphere } from './air.js'
import { TRACKS } from './routes.js'
import { random } from './util.js'

// Loose stones near the viewer. Each length of track shares one scatter of
// broken rock that shrinks away with distance, where the photo takes over.
const SPAN = 6.2, COUNT = 7
const ROCK = { coast: [0.36, 0.345, 0.32], highland: [0.25, 0.25, 0.25], desert: [0.36, 0.31, 0.27], japan: [0.29, 0.28, 0.26], alpine: [0.31, 0.31, 0.305] }

function stone(rnd) {
  // A cube cut at random reads as crushed granite.
  const g = new T.IcosahedronGeometry(0.5, 0), p = g.attributes.position, v = new T.Vector3(), cuts = []
  for (let i = 0; i < 7; i++) cuts.push([new T.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), 0.24 + rnd() * 0.14])
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    for (const [n, d] of cuts) { const k = v.dot(n); if (k > d) v.addScaledVector(n, d - k) }
    p.setXYZ(i, v.x, v.y, v.z)
  }
  g.computeVertexNormals()
  g.deleteAttribute('uv')
  return g
}

export class Ballast {
  constructor(def, thick) {
    const rnd = random(5), side = def.side * TRACKS, lo = Math.min(0, side) - 3.1, hi = Math.max(0, side) + 3.1
    const wood = def.sign === 'us' && def.biome === 'desert', gap = wood ? 0.52 : 0.62, each = wood ? 12 : 10
    this.span = gap * each
    this.group = new T.Group()
    this.group.name = 'ballast'
    const base = new T.Color(...ROCK[def.biome])
    this.material = atmosphere(new T.MeshStandardMaterial({ roughness: 0.95, metalness: 0 }), {
      vertexHead: 'attribute vec4 aAt, aSpin; attribute vec3 aTone; varying vec3 vStone;',
      objectNormal: `{ vec3 q = aSpin.xyz; float w = aSpin.w; objectNormal += 2.0 * cross(q, cross(q, objectNormal) + w * objectNormal); }`,
      position: `{ vec3 q = aSpin.xyz; float w = aSpin.w; vec3 r = transformed * vec3(1.0, 0.72, 0.86); r += 2.0 * cross(q, cross(q, r) + w * r);
        vec3 c = (modelMatrix * vec4(aAt.xyz, 1.0)).xyz; float d = distance(c, airEye); transformed = aAt.xyz + r * aAt.w * smoothstep(21.0, 12.0, d); vStone = aTone; }`,
      head: 'varying vec3 vStone;',
      color: 'diffuseColor.rgb = vStone * mix(1.0, 0.55, airWet); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.8, 0.84), airSnow * 0.8);',
      rough: 'roughnessFactor = mix(0.95, 0.35, airWet);',
      light: 'reflectedLight.indirectDiffuse *= 0.85; reflectedLight.indirectSpecular *= 0.4;',
    }, 'ballast')
    const n = Math.round((hi - lo) * this.span * thick), at = [[], [], []], spin = [[], [], []], tone = [[], [], []], E = new T.Euler(), Q = new T.Quaternion()
    for (let i = 0; i < n; i++) {
      const x = lo + rnd() * (hi - lo), z = (rnd() - 0.5) * this.span, lane = Math.min(Math.abs(x), Math.abs(x - side)), size = 0.034 + rnd() ** 2 * 0.042
      if (Math.abs(lane - 0.7525) < 0.1) continue
      // Sleepers stay mostly clear, with the odd stone kicked on top.
      const f = (((z / gap) % 1) + 1.5) % 1, on = lane < 1.3 && Math.abs(f - 0.5) * gap < 0.15
      if (on && (rnd() > 0.05 || lane > 0.5)) continue
      const y = on ? -0.165 : -0.2 + rnd() * 0.022 - Math.max(0, lane - 2.75) * 0.5, k = i % 3
      at[k].push(x, y, z, size)
      Q.setFromEuler(E.set(rnd() * 6.3, rnd() * 6.3, rnd() * 6.3))
      spin[k].push(Q.x, Q.y, Q.z, Q.w)
      const t = 0.5 + rnd() * 0.85, rust = Math.max(0, 1 - Math.abs(lane - 0.76) / 0.8) * (0.3 + rnd() * 0.6), warm = (rnd() - 0.5) * 0.12
      tone[k].push(base.r * t * (1 + warm) * (1 - rust * 0.3), base.g * t * (1 - rust * 0.46), base.b * t * (1 - warm) * (1 - rust * 0.58))
    }
    this.shapes = at.map((list, k) => {
      const s = stone(rnd), g = new T.InstancedBufferGeometry()
      g.setAttribute('position', s.attributes.position)
      g.setAttribute('normal', s.attributes.normal)
      g.setAttribute('aAt', new T.InstancedBufferAttribute(new Float32Array(list), 4))
      g.setAttribute('aSpin', new T.InstancedBufferAttribute(new Float32Array(spin[k]), 4))
      g.setAttribute('aTone', new T.InstancedBufferAttribute(new Float32Array(tone[k]), 3))
      g.boundingSphere = new T.Sphere(new T.Vector3(side / 2, 0, 0), 7)
      return g
    })
    this.beds = Array.from({ length: COUNT }, () => {
      const m = this.shapes.map((g) => {
        const q = new T.Mesh(g, this.material)
        q.receiveShadow = true
        q.matrixAutoUpdate = false
        this.group.add(q)
        return q
      })
      return { m, at: null }
    })
    this.e = new T.Euler(0, 0, 0, 'YXZ')
    this.q = {}
  }
  update(route, s, shift) {
    const { span, q, e } = this, first = Math.floor(s / span) - Math.floor(COUNT / 2), key = shift.x + '/' + shift.z
    for (let i = 0; i < COUNT; i++) {
      const cell = first + i, bed = this.beds[((cell % COUNT) + COUNT) % COUNT]
      if (bed.at === cell && bed.key === key) continue
      bed.at = cell
      bed.key = key
      const c = (cell + 0.5) * span, ok = c > 0 && c < route.length && route.kindAt(c) === 0 && route.kindAt(c - span) === 0 && route.kindAt(c + span) === 0 && !route.def.crossings.some((x) => Math.abs(x - c) < 8)
      if (ok) {
        route.pose(c, 0, q)
        e.set(q.pitch, -q.h, 0)
      }
      for (const m of bed.m) {
        m.visible = ok
        if (!ok) continue
        m.matrix.makeRotationFromEuler(e).setPosition(q.x - shift.x, q.y - shift.y, q.z - shift.z)
        m.updateMatrixWorld(true)
      }
    }
  }
}
