import * as T from 'three'
import { picture, scratch, arrayTexture } from './art.js'
import { air, atmosphere } from './air.js'
import { index, sheets, shapes } from './groves.js'

// Trees close enough to pass by are real models: a scanned trunk and a few
// hundred crossed sprays of leaves. Farther ones are the pictures in plants.js.
const HEAD = `
attribute float aAo; attribute vec3 aKind; attribute vec3 iPos; attribute vec4 iForm; attribute vec4 iTint;
varying vec3 vLeafUv, vLeafT, vLeafN; varying vec4 vLeafK; varying vec2 vLeafSeen;`
const PLACE = `
  { float cy = cos(iForm.y), sy = sin(iForm.y); vec3 q = position * iForm.x; q.x *= iForm.z;
    vec3 p = vec3(cy * q.x + sy * q.z, q.y, cy * q.z - sy * q.x);
    vec3 pw = (modelMatrix * vec4(iPos, 1.0)).xyz; float tall = max(q.y, 0.0);
    float sway = (sin(airTime * 1.1 + pw.x * 0.11 + pw.z * 0.17) * 0.004 + 0.006) * airWind * tall * min(tall, 8.0) * 0.35;
    float flutter = aKind.x * airWind * 0.045 * sin(airTime * (3.0 + aKind.y * 2.5) + aKind.y * 40.0 + dot(p, vec3(0.7)));
    p += vec3(sway + flutter, flutter * 0.4, sway * 0.6 - flutter * 0.5);
    transformed = iPos + p;
    vec3 n = normal; n.x *= iForm.z; vLeafN = vec3(cy * n.x + sy * n.z, n.y, cy * n.z - sy * n.x);
    vLeafUv = vec3(uv, iForm.w); vLeafT = iTint.rgb * (0.86 + 0.28 * aKind.y); float d = distance(pw, airEye);
    float near = 1.0 - smoothstep(woodSpan.x - 5.0, woodSpan.x + 5.0, d), far = 1.0 - smoothstep(woodSpan.y - 9.0, woodSpan.y + 9.0, d);
    vLeafK = vec4(aAo, aKind.x, 0.0, d); vLeafSeen = woodLevel < 0.5 ? vec2(0.0, near) : vec2(near, far); }`

let models
async function load() {
  const raw = shapes.buffer.slice(shapes.byteOffset, shapes.byteOffset + shapes.byteLength), out = {}
  for (const [id, m] of Object.entries(index)) {
    let at = m.at
    out[id] = m.lods.map(([nv, ni]) => {
      const p = new Int16Array(nv * 3), n = new Int8Array(nv * 3), u = new Uint16Array(nv * 2), ao = new Uint8Array(nv), kind = new Uint8Array(nv * 3)
      const a = new Int16Array(raw, at, nv * 10), b = new Int8Array(raw, at, nv * 20), c = new Uint8Array(raw, at, nv * 20), d = new Uint16Array(raw, at, nv * 10)
      for (let i = 0; i < nv; i++) {
        for (let k = 0; k < 3; k++) (p[i * 3 + k] = a[i * 10 + k]), (n[i * 3 + k] = b[i * 20 + 8 + k])
        u[i * 2] = d[i * 10 + 6]
        u[i * 2 + 1] = d[i * 10 + 7]
        ao[i] = c[i * 20 + 16]
        kind[i * 3] = c[i * 20 + 17]
        kind[i * 3 + 1] = c[i * 20 + 18]
      }
      at += nv * 20
      const idx = new Uint16Array(raw, at, ni)
      at += ni * 2 + ((4 - ((nv * 20 + ni * 2) % 4)) % 4)
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.BufferAttribute(p, 3, true))
      g.setAttribute('normal', new T.BufferAttribute(n, 3, true))
      g.setAttribute('uv', new T.Float16BufferAttribute(u, 2))
      g.setAttribute('aAo', new T.BufferAttribute(ao, 1, true))
      g.setAttribute('aKind', new T.BufferAttribute(kind, 3, true))
      g.setIndex(new T.BufferAttribute(idx, 1))
      return g
    })
  }
  return out
}

async function pictures(ids, size) {
  const half = size / 2, n = ids.length
  const leaf = new Uint8Array(size * size * 4 * n), form = new Uint8Array(half * half * 4 * n), bark = new Uint8Array(half * half * 4 * n), rough = new Uint8Array(half * half * 4 * n)
  const [, x] = scratch(size, size * 2.5), [, y] = scratch(half, half)
  for (let i = 0; i < n; i++) {
    const [a, b] = await Promise.all(sheets[ids[i]].map(picture))
    x.drawImage(a, 0, 0, size, size * 2.5)
    const c = x.getImageData(0, 0, size, size).data, m = x.getImageData(0, size, size, size).data
    for (let k = 0; k < c.length; k += 4) c[k + 3] = m[k]
    leaf.set(c, i * size * size * 4)
    bark.set(x.getImageData(0, size * 2, half, half).data, i * half * half * 4)
    rough.set(x.getImageData(half, size * 2, half, half).data, i * half * half * 4)
    y.drawImage(b, 0, 0, half, half)
    form.set(y.getImageData(0, 0, half, half).data, i * half * half * 4)
  }
  return { leafColor: arrayTexture(leaf, size, size, n, true), leafForm: arrayTexture(form, half, half, n), barkColor: arrayTexture(bark, half, half, n, true), barkForm: arrayTexture(rough, half, half, n) }
}

export class Woods {
  /** ids: species, gains: color correction per species, span: [detailed until, models until] */
  static async make(ids, gains, tier) {
    models ??= await load()
    const known = ids.filter((id) => index[id])
    return new Woods(known, known.map((id) => gains[ids.indexOf(id)]), await pictures(known, tier.wood), tier)
  }
  constructor(ids, gains, maps, tier) {
    Object.assign(this, { ids, maps, tier })
    this.group = new T.Group()
    this.group.name = 'woods'
    this.last = new T.Vector3(1e9, 0, 0)
    this.sets = [0, 1].map((level) => {
      const u = { woodSpan: { value: new T.Vector2(...tier.woods) }, woodLevel: { value: level }, woodGain: { value: gains.map((g) => new T.Vector3(g.x, g.y, g.z)) } }
      for (const k in maps) u[k] = { value: maps[k] }
      const names = `precision highp sampler2DArray; uniform sampler2DArray leafColor, leafForm, barkColor, barkForm; uniform vec3 woodGain[${ids.length}];
        varying vec3 vLeafUv, vLeafT, vLeafN; varying vec4 vLeafK; varying vec2 vLeafSeen;
        float leafNoise() { return fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))); }\n`
      const vertexHead = 'uniform vec2 woodSpan; uniform float woodLevel;' + HEAD
      const material = atmosphere(
        new T.MeshStandardMaterial({ roughness: 0.6, metalness: 0, side: T.DoubleSide, alphaToCoverage: true }),
        {
          uniforms: u, vertexHead, position: PLACE, head: names,
          color: `float isLeaf = step(0.5, vLeafK.y); vec4 lc; float seen = leafNoise() * 0.98 + 0.01; if (seen < vLeafSeen.x || seen >= vLeafSeen.y) discard;
            if (isLeaf > 0.5) { lc = texture(leafColor, vLeafUv); vec2 px = fwidth(vLeafUv.xy) * ${maps.leafColor.image.width}.0; float lod = max(0.0, log2(max(px.x, px.y)));
              float a = lc.a * (1.0 + lod * 0.22); lc.a = clamp((a - 0.42) / max(fwidth(a), 0.08) + 0.5, 0.0, 1.0); }
            else { lc = vec4(texture(barkColor, vLeafUv).rgb, 1.0); }
            if (lc.a < 0.04) discard;
            vec3 leaf = min(lc.rgb * mix(vec3(1.15), vLeafT * woodGain[int(vLeafUv.z + 0.5)] * 1.3, isLeaf), vec3(0.8));
            diffuseColor = vec4(leaf, lc.a);`,
          rough: 'roughnessFactor = mix(0.92, 0.52, isLeaf);',
          normal: `vec3 leafN = normalize(vLeafN); float leafAo = clamp(vLeafK.x, 0.0, 1.0);
            { vec3 dx = dFdx(vAir), dy = dFdy(vAir); vec2 ux = dFdx(vLeafUv.xy), uy = dFdy(vLeafUv.xy); float det = ux.x * uy.y - uy.x * ux.y; float sg = det < 0.0 ? -1.0 : 1.0;
              vec3 tu = normalize((dx * uy.y - dy * ux.y) * sg + 1e-7), tv = normalize((dy * ux.x - dx * uy.x) * sg + 1e-7), face = normalize(cameraPosition - vAir);
              vec3 f = isLeaf > 0.5 ? texture(leafForm, vLeafUv).rgb : texture(barkForm, vLeafUv).rgb; vec2 q = f.xy * 2.0 - 1.0;
              if (isLeaf > 0.5) { vec3 g = cross(tu, tv); g *= sign(dot(g, face)); vec3 near = tu * q.x - tv * q.y + g * sqrt(max(0.05, 1.0 - dot(q, q))); leafN = normalize(leafN * 0.85 + near * 0.6); leafAo *= mix(0.4, 1.0, f.b); }
              else leafN = normalize(leafN + (tu * q.x - tv * q.y) * 0.9); }
            float leafSnow = airSnow * smoothstep(0.1, 0.7, leafN.y) * smoothstep(0.1, 0.5, leafAo); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.81, 0.86), leafSnow * 0.85);
            normal = normalize((viewMatrix * vec4(leafN, 0.0)).xyz);`,
          light: `reflectedLight.indirectDiffuse *= mix(leafAo, sqrt(leafAo), 0.4) * 1.2; reflectedLight.directDiffuse *= mix(0.45, 1.08, smoothstep(0.0, 0.5, leafAo));
            // Leaves glow yellow-green when the sun is behind them.
            #if NUM_DIR_LIGHTS > 0
            float thru = max(dot(-leafN, airSun), 0.0) * 0.45 + pow(max(dot(normalize(vAir - cameraPosition), airSun), 0.0), 4.0) * 0.55;
            reflectedLight.directDiffuse += isLeaf * diffuseColor.rgb * vec3(1.25, 1.15, 0.5) * directionalLights[0].color * thru * 0.45 * sunSeen * smoothstep(0.05, 0.6, leafAo) * (1.0 - leafSnow);
            #endif
            reflectedLight.directSpecular *= 0.55 * leafAo; reflectedLight.indirectSpecular *= 0.5 * leafAo;`,
        },
        'woods' + ids.length + level + maps.leafColor.image.width,
      )
      const depth = new T.MeshDepthMaterial({ side: T.DoubleSide })
      depth.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, u, { airTime: air.time, airWind: air.wind, airEye: air.eye })
        s.vertexShader = 'uniform float airTime, airWind; uniform vec3 airEye;' + vertexHead + '\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + PLACE)
        s.fragmentShader = names + s.fragmentShader.replace('#include <map_fragment>', 'if (vLeafSeen.y < 0.5 || vLeafSeen.x > 0.5 || (vLeafK.y > 0.5 && texture(leafColor, vLeafUv).a < 0.45)) discard;')
      }
      depth.customProgramCacheKey = () => 'wood-depth'
      return ids.map((id, layer) => {
        const base = models[id][level], g = new T.InstancedBufferGeometry(), most = level ? 700 : 160
        g.index = base.index
        Object.assign(g.attributes, base.attributes)
        const pos = new T.InstancedBufferAttribute(new Float32Array(most * 3), 3), form = new T.InstancedBufferAttribute(new Float32Array(most * 4), 4), tint = new T.InstancedBufferAttribute(new Float32Array(most * 4), 4)
        for (const a of [pos, form, tint]) a.setUsage(T.DynamicDrawUsage)
        g.setAttribute('iPos', pos)
        g.setAttribute('iForm', form)
        g.setAttribute('iTint', tint)
        g.instanceCount = 0
        const m = new T.Mesh(g, material)
        m.customDepthMaterial = depth
        m.castShadow = tier.density > 0.5
        m.receiveShadow = true
        m.frustumCulled = false
        // The widest shadow map only covers ground beyond the models.
        m.onBeforeShadow = (r, o, c, cam) => (cam.userData.far && (g.instanceCount = 0))
        m.onAfterShadow = () => (g.instanceCount = m.userData.n)
        m.visible = false
        this.group.add(m)
        return { m, pos, form, tint, layer, most, size: index[id].size }
      })
    })
  }
  /** Picks the trees around the eye. chunks hold { trees, origin }. */
  update(eye, chunks, species, shift, force) {
    if (!force && this.last.distanceToSquared(eye) < 9) return
    this.last.copy(eye)
    const [near, far] = this.tier.woods, count = this.sets.map((s) => s.map(() => 0))
    for (const c of chunks) {
      if (!c.trees) continue
      const ox = c.origin.x - shift.x, oy = c.origin.y - shift.y, oz = c.origin.z - shift.z
      if (Math.hypot(ox - eye.x, oz - eye.z) > far + 330) continue
      for (const t of c.trees) {
        const k = species[t[3]]
        if (k < 0) continue
        const x = t[0] + ox, y = t[1] + oy, z = t[2] + oz, d = Math.hypot(x - eye.x, y - eye.y, z - eye.z)
        if (d > far + 13) continue
        for (let level = 0; level < 2; level++) {
          if (level ? d < near - 9 : d > near + 9) continue
          const s = this.sets[level][k], i = count[level][k]
          if (i >= s.most) continue
          count[level][k]++
          s.pos.setXYZ(i, x, y, z)
          s.form.setXYZW(i, t[4] * s.size, t[5], t[9], s.layer)
          s.tint.setXYZW(i, t[6], t[7], t[8], 0)
        }
      }
    }
    this.sets.forEach((set, level) => set.forEach((s, k) => {
      const n = count[level][k]
      s.m.visible = n > 0
      s.m.geometry.instanceCount = s.m.userData.n = n
      if (n) for (const a of [s.pos, s.form, s.tint]) (a.clearUpdateRanges(), a.addUpdateRange(0, n * a.itemSize), (a.needsUpdate = true))
    }))
  }
  dispose() {
    this.group.removeFromParent()
    for (const k in this.maps) this.maps[k].dispose()
    for (const s of this.sets.flat()) for (const a of [s.pos, s.form, s.tint]) s.m.geometry.deleteAttribute(a === s.pos ? 'iPos' : a === s.form ? 'iForm' : 'iTint')
  }
}
/** How far out models replace pictures, per species. */
export const modelled = (ids) => ids.map((id) => (index[id] ? 1 : 0))
