import * as T from 'three'
import { scratch } from './art.js'
import { atmosphere } from './air.js'
import { random } from './util.js'

/** Height covered by the side artwork, in meters above the rail. */
export const TALL = 5.2
const WIDE = 3.6

/**
 * Paint is projected onto the finished shape from both sides and the front,
 * so noses, roofs and slab sides all share one crisp drawing in meters.
 */
class Artist {
  constructor(length, width, px) {
    this.L = length
    this.sideW = Math.min(4096, Math.round((length * px) / 128) * 128)
    this.sideH = Math.round((TALL * px) / 64) * 64
    this.front = Math.round((WIDE * px) / 64) * 64
    this.color = scratch(this.sideW, this.sideH * 2)
    this.data = scratch(this.sideW / 2, this.sideH / 2)
    this.fcolor = scratch(this.front, this.sideH)
    this.fdata = scratch(this.front / 2, this.sideH / 2)
    for (const [c, x] of [this.data, this.fdata]) {
      x.fillStyle = 'rgb(128,96,0)' // height, roughness, glass
      x.fillRect(0, 0, c.width, c.height)
    }
    this.view = 'side'
    this.parts = []
  }
  /** Notes a drawn feature, so a real part can be fitted over it. */
  note(kind, spec) {
    if (!this.quiet) this.parts.push({ kind, view: this.view, ...spec })
  }
  hush(run) {
    const was = this.quiet
    this.quiet = true
    run()
    this.quiet = was
  }
  // Coordinates: a = meters from the front (or right of center on the front
  // view), y = meters above the rail.
  each(run) {
    if (this.view === 'front') {
      const [c, x] = this.fcolor
      x.save()
      x.setTransform(c.width / WIDE, 0, 0, -c.height / TALL, c.width / 2, c.height)
      run(x, 0)
      x.restore()
      return
    }
    const [c, x] = this.color, k = c.width / this.L, v = c.height / 2 / TALL
    for (const side of [0, 1]) {
      x.save()
      x.beginPath()
      x.rect(0, (side * c.height) / 2, c.width, c.height / 2)
      x.clip()
      // Right side: the front is on the viewer's right. Left: on the left.
      if (side === 0) x.setTransform(-k, 0, 0, -v, c.width, c.height / 2)
      else x.setTransform(k, 0, 0, -v, 0, c.height)
      run(x, side)
      x.restore()
    }
  }
  relief(run) {
    const [c, x] = this.view === 'front' ? this.fdata : this.data
    x.save()
    if (this.view === 'front') x.setTransform(c.width / WIDE, 0, 0, -c.height / TALL, c.width / 2, c.height)
    else x.setTransform(c.width / this.L, 0, 0, -c.height / TALL, 0, c.height)
    run(x)
    x.restore()
  }
  rect(a, y, w, h, color, r = 0) {
    this.each((x) => {
      x.fillStyle = color
      x.beginPath()
      x.roundRect(a, y, w, h, r)
      x.fill()
    })
  }
  poly(points, color) {
    this.each((x) => {
      x.fillStyle = color
      x.beginPath()
      points.forEach((p, i) => (i ? (p.length > 2 ? x.bezierCurveTo(...p) : x.lineTo(...p)) : x.moveTo(...p)))
      x.closePath()
      x.fill()
    })
  }
  stroke(points, color, w) {
    this.each((x) => {
      x.strokeStyle = color
      x.lineWidth = w
      x.lineJoin = 'round'
      x.beginPath()
      points.forEach((p, i) => (i ? (p.length > 2 ? x.bezierCurveTo(...p) : x.lineTo(...p)) : x.moveTo(...p)))
      x.stroke()
    })
  }
  bump(a, y, w, h, level, rough = 96, r = 0) {
    this.relief((x) => {
      x.fillStyle = `rgb(${Math.round(128 + level * 100)},${rough},0)`
      x.beginPath()
      x.roundRect(a, y, w, h, r)
      x.fill()
    })
  }
  seam(a0, y0, a1, y1, w = 0.018) {
    this.relief((x) => {
      x.strokeStyle = 'rgb(70,120,0)'
      x.lineWidth = w * 1.6
      x.beginPath()
      x.moveTo(a0, y0)
      x.lineTo(a1, y1)
      x.stroke()
    })
    this.stroke([[a0, y0], [a1, y1]], 'rgba(0,0,0,.34)', w)
  }
  outline(a, y, w, h, r = 0.04) {
    this.note('panel', { a, y, w, h, r })
    this.relief((x) => {
      x.strokeStyle = 'rgb(62,120,0)'
      x.lineWidth = 0.03
      x.beginPath()
      x.roundRect(a, y, w, h, r)
      x.stroke()
    })
    this.each((x) => {
      x.strokeStyle = 'rgba(0,0,0,.42)'
      x.lineWidth = 0.016
      x.beginPath()
      x.roundRect(a, y, w, h, r)
      x.stroke()
    })
  }
  grille(a, y, w, h, step = 0.07, vertical = false, dark = 0.55) {
    this.rect(a, y, w, h, `rgba(8,9,10,${dark})`)
    this.note('grille', { a, y, w, h, step, vertical })
    this.hush(() => this.outline(a, y, w, h, 0.02))
    const n = Math.floor((vertical ? w : h) / step)
    this.relief((x) => {
      for (let i = 0; i < n; i++) {
        const g = vertical ? x.createLinearGradient(a + i * step, 0, a + (i + 1) * step, 0) : x.createLinearGradient(0, y + i * step, 0, y + (i + 1) * step)
        g.addColorStop(0, 'rgb(48,150,0)')
        g.addColorStop(0.35, 'rgb(205,120,0)')
        g.addColorStop(1, 'rgb(60,150,0)')
        x.fillStyle = g
        vertical ? x.fillRect(a + i * step, y, step, h) : x.fillRect(a, y + i * step, w, step)
      }
    })
    this.each((x) => {
      x.fillStyle = 'rgba(255,255,255,.11)'
      for (let i = 0; i < n; i++) vertical ? x.fillRect(a + (i + 0.35) * step, y, step * 0.3, h) : x.fillRect(a, y + (i + 0.35) * step, w, step * 0.3)
    })
  }
  rivets(a0, y0, a1, y1, gap = 0.09) {
    const n = Math.floor(Math.hypot(a1 - a0, y1 - y0) / gap)
    this.relief((x) => {
      x.fillStyle = 'rgb(200,90,0)'
      for (let i = 0; i <= n; i++) {
        x.beginPath()
        x.arc(a0 + ((a1 - a0) * i) / n, y0 + ((y1 - y0) * i) / n, 0.013, 0, 7)
        x.fill()
      }
    })
  }
  /** `see` shows the furnished interior through the glass. */
  glass(a, y, w, h, { r = 0.08, trim = '#0c0d0e', frame = 0.05, see = false, tint = '#11171b' } = {}) {
    if (trim) this.note('glass', { a, y, w, h, r, trim })
    if (trim) this.rect(a - frame, y - frame, w + frame * 2, h + frame * 2, trim, r + frame)
    this.rect(a, y, w, h, tint, r)
    this.bump(a - frame, y - frame, w + frame * 2, h + frame * 2, 0.2, 130, r + frame)
    this.relief((x) => {
      x.fillStyle = `rgb(110,10,${see ? 255 : 150})`
      x.beginPath()
      x.roundRect(a, y, w, h, r)
      x.fill()
    })
  }
  glassPoly(points, { trim = '#0c0d0e', frame = 0.07, tint = '#10161a' } = {}) {
    if (trim) this.note('glass', { points, trim })
    if (trim) this.stroke([...points, points[0], points[1]], trim, frame * 2)
    this.poly(points, tint)
    this.relief((x) => {
      x.fillStyle = 'rgb(118,10,150)'
      x.beginPath()
      points.forEach((p, i) => (i ? (p.length > 2 ? x.bezierCurveTo(...p) : x.lineTo(...p)) : x.moveTo(...p)))
      x.fill()
    })
  }
  door(a, y, w, h, { window = true, see = false, color } = {}) {
    if (color) this.rect(a, y, w, h, color, 0.05)
    this.note('door', { a, y, w, h })
    this.hush(() => this.outline(a, y, w, h, 0.05))
    if (window) this.glass(a + w * 0.24, y + h * 0.52, w * 0.52, h * 0.34, { r: 0.07, see })
    this.rect(a + w * 0.8, y + h * 0.4, w * 0.1, 0.14, 'rgba(30,32,34,.8)', 0.02)
    this.bump(a + w * 0.8, y + h * 0.4, w * 0.1, 0.14, 0.9, 60, 0.02)
  }
  text(value, a, y, size, color, { weight = 800, align = 'center', italic = false, spacing = 0, font = 'Overpass' } = {}) {
    this.each((x, side) => {
      x.translate(a, y)
      const flip = this.view !== 'front' && side === 0 ? -1 : 1
      x.scale((flip * size) / 100, -size / 100)
      x.font = `${italic ? 'italic ' : ''}${weight} 100px ${font}`
      if (spacing) x.letterSpacing = spacing + 'px'
      x.fillStyle = color
      x.textAlign = align === 'center' ? 'center' : (align === 'front') === (flip < 0) ? 'right' : 'left'
      x.textBaseline = 'alphabetic'
      x.fillText(value, 0, 0)
    })
  }
}

const maps = (canvas, color) => {
  const t = new T.CanvasTexture(canvas)
  if (color) t.colorSpace = T.SRGBColorSpace
  t.anisotropy = 8
  return t
}
const patternDefaults = { roofFrom: 9 }
/** Turns finished artwork into a material. Call once per vehicle design. */
export function skin(length, width, px, draw, options = {}) {
  const o = { ...patternDefaults, nose: 0, wear: 0.25, seats: 0.95, floor: 1.25, ceiling: 3.35, shine: 0.32, metal: 0, ...options }
  const p = new Artist(length, width, px)
  draw(p)
  const side = maps(p.color[0], true), data = maps(p.data[0]), front = maps(p.fcolor[0], true), fdata = maps(p.fdata[0])
  const uniforms = {
    skinSide: { value: side }, skinData: { value: data }, skinFront: { value: front }, skinFrontData: { value: fdata },
    skinDims: { value: new T.Vector4(length, TALL, WIDE, -length / 2 + (o.nose || -1)) },
    skinRoof: { value: new T.Vector4(...new T.Color(o.roof ?? '#888').toArray(), o.roofFrom) },
    skinWear: { value: o.wear }, skinRoom: { value: new T.Vector4(o.floor, o.ceiling, o.seats, width / 2 - 0.09) },
    skinLit: { value: 1 }, skinCut: { value: new T.Vector4(...(o.cut ?? [0, 0, 0, -9])) }, skinSeat: { value: new T.Color(o.seat ?? '#2d3f63') },
  }
  const mat = atmosphere(
    new T.MeshPhysicalMaterial({ color: 0xffffff, roughness: o.shine, metalness: o.metal, clearcoat: o.metal ? 0.15 : 0.55, clearcoatRoughness: 0.18, side: T.DoubleSide }),
    {
      uniforms,
      vertexHead: 'varying vec3 vSkin, vSkinN;\n',
      vertexEnd: 'vSkin = position; vSkinN = objectNormal;',
      head: `uniform sampler2D skinSide, skinData, skinFront, skinFrontData; uniform vec4 skinDims, skinRoof, skinRoom, skinCut; uniform float skinWear, skinLit; uniform vec3 skinSeat; uniform mat4 modelMatrix;
        varying vec3 vSkin, vSkinN; vec3 skinHeight; vec3 skinInside; float skinGlass;
        float kh(vec2 p){ uvec2 q = uvec2(ivec2(p)) * uvec2(1597334673u, 3812015801u); uint n = (q.x ^ q.y) * 1597334673u; return float(n >> 8) / 16777215.0; }
        float kn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(kh(i), kh(i + vec2(1, 0)), f.x), mix(kh(i + vec2(0, 1)), kh(i + vec2(1, 1)), f.x), f.y); }
        // Trace a ray into a simple furnished saloon behind the glass.
        vec3 saloon(vec3 ro, vec3 rd) {
          float wall = skinRoom.w; vec3 c; float day = 1.0 - airNight;
          float tx = ((rd.x > 0.0 ? wall : -wall) - ro.x) / rd.x, ty = ((rd.y > 0.0 ? skinRoom.y : skinRoom.x) - ro.y) / rd.y;
          float t = min(tx > 0.02 ? tx : 99.0, ty); vec3 h = ro + rd * t;
          // Daylight seen through the far side has crossed two tinted panes.
          vec3 land = airFog * vec3(0.2, 0.21, 0.17), sky = mix(land, airFog * 0.95, smoothstep(-0.03, 0.05, rd.y + (kn(vec2(ro.z * 0.6 + rd.z * 9.0, 3.0)) - 0.5) * 0.07)) * 0.4;
          float lit = 0.05 + 0.13 * day * dot(airFog, vec3(0.333)) + 0.3 * airNight * skinLit; bool pane = false;
          float side = smoothstep(0.0, wall, abs(h.x)), run = min(abs(fract(h.z / 1.9) - 0.58) * 1.9, 1.0);
          if (ty < (tx > 0.02 ? tx : 99.0)) { float strip = smoothstep(0.1, 0.07, abs(abs(h.x) - 0.55)); c = rd.y > 0.0 ? vec3(0.62, 0.61, 0.58) * (0.55 + 0.45 * side) + 2.2 * skinLit * strip : vec3(0.09, 0.095, 0.11) * (0.4 + side); }
          else {
            float up = h.y - skinRoom.x, z = fract(h.z / 1.9), edge = min(min(up - 0.75, 1.62 - up), min(z - 0.16, 1.0 - z) * 1.9);
            pane = edge > 0.0; c = pane ? sky * smoothstep(0.0, 0.03, edge) : vec3(0.5, 0.48, 0.44) * (0.5 + 0.35 * smoothstep(0.0, 1.9, up)) * (0.75 + 0.25 * smoothstep(-0.12, 0.0, -edge));
            if (up > 1.66 && up < 1.8) c = vec3(0.16);
          }
          float pitch = skinRoom.z, dz = sign(rd.z), k = floor(ro.z / pitch) + (dz > 0.0 ? 1.0 : 0.0);
          for (int i = 0; i < 6; i++) {
            float s = (k * pitch - ro.z) / rd.z, id = k; k += dz; if (s < 0.0 || s > t) continue; vec3 q = ro + rd * s; float up = q.y - skinRoom.x, ax = abs(q.x), u = abs(ax - 0.86);
            float half2 = 0.44 - 0.18 * smoothstep(0.86, 1.2, up), top = 1.2 - 0.05 * u * u * 20.0;
            if (up < top && u < half2 + 0.1 * step(up, 0.62) && (up > 0.36 || u < 0.3)) {
              float round = 1.0 - 0.55 * smoothstep(0.55, 1.0, u / half2), split = smoothstep(0.0, 0.035, abs(ax - 0.86));
              c = (up > 0.96 && up < 1.14 && u < 0.2 ? vec3(0.5, 0.49, 0.46) : skinSeat * 0.8) * (0.3 + 0.62 * up) * round * (0.55 + 0.45 * split); pane = false;
              // A few seats are taken.
              float who = kh(vec2(id + 40.0, (q.x > 0.0 ? 9.0 : 4.0) + floor(ro.z / 40.0))); vec2 b = vec2(ax - (who < 0.2 ? 1.08 : 0.64), up);
              if (who < 0.42 && dz < 0.0) { if (length((b - vec2(0.0, 1.2)) * vec2(1.0, 0.8)) < 0.095) c = vec3(0.34, 0.22, 0.16) * (0.5 + 0.5 * step(b.y, 1.25)); else if (abs(b.x) < 0.2 - 0.12 * smoothstep(0.95, 1.08, up) && up < 1.08) c = mix(vec3(0.08, 0.1, 0.16), vec3(0.3, 0.26, 0.22), fract(who * 17.0)) * (0.5 + 0.4 * up); }
              break;
            }
          }
          return pane ? c : c * lit * 1.5;
        }\n`,
      color: `
        // Open the skirt around each bogie.
        { vec2 c = vec2(min(abs(vSkin.z - skinCut.x), abs(vSkin.z - skinCut.y)) - skinCut.z, vSkin.y - skinCut.w); vec2 q = max(c + 0.14, 0.0); if (min(max(c.x, c.y) + 0.14, 0.0) + length(q) < 0.14) discard; }
        vec3 sn = normalize(vSkinN); float ahead = -sn.z;
        bool nose = vSkin.z < skinDims.w && ahead > 0.1 && ahead > abs(sn.x) * 0.72;
        vec2 suv = vec2((vSkin.z + skinDims.x * 0.5) / skinDims.x, vSkin.y / skinDims.y);
        vec2 at = sn.x > 0.0 || (abs(sn.x) < 0.02 && vSkin.x > 0.0) ? vec2(1.0 - suv.x, 0.5 + suv.y * 0.5) : vec2(suv.x, suv.y * 0.5);
        vec2 fat = vec2(vSkin.x / skinDims.z + 0.5, suv.y);
        vec3 paint = nose ? texture2D(skinFront, vec2(1.0 - fat.x, fat.y)).rgb : texture2D(skinSide, at).rgb;
        skinHeight = nose ? texture2D(skinFrontData, vec2(1.0 - fat.x, fat.y)).rgb : texture2D(skinData, suv).rgb;
        float roof = nose ? 0.0 : smoothstep(skinRoof.w - 0.012, skinRoof.w + 0.012, vSkin.y);
        paint = mix(paint, skinRoof.rgb, roof); skinHeight = mix(skinHeight, vec3(0.502, 0.6, 0.0), roof);
        skinGlass = step(0.3, skinHeight.b);
        // Road grime: heavier low down, streaked under seams, blotchy above.
        float grime = kn(vSkin.zy * vec2(1.6, 0.9)) * 0.55 + kn(vSkin.zy * vec2(9.0, 1.3)) * 0.3 + kn(vSkin.zy * 31.0) * 0.15;
        float low = smoothstep(2.6, 0.5, vSkin.y);
        // Real paint is never fully saturated, and rain draws dirt down in lines.
        paint = mix(vec3(dot(paint, vec3(0.2126, 0.7152, 0.0722))), paint, 0.86) * 0.92;
        float runs = smoothstep(0.42, 0.8, kn(vec2(vSkin.z * 19.0 + 11.0, vSkin.y * 0.42)) * 0.62 + kn(vec2(vSkin.z * 57.0, vSkin.y * 0.8 + 5.0)) * 0.38) * abs(sn.x) * smoothstep(0.25, 0.8, kn(vec2(vSkin.z * 2.3 + 3.0, vSkin.y * 0.9)));
        float dirt = clamp(skinWear * (runs * 0.5 + grime * 0.75 + low * 0.95 * (0.35 + grime) + roof * 0.9 * grime), 0.0, 0.92) * (1.0 - skinGlass * 0.85);
        paint = mix(paint, vec3(0.115, 0.092, 0.07), dirt);
        float chip = smoothstep(0.80, 0.86, kn(vSkin.zy * 13.0 + 7.0) * 0.7 + kn(vSkin.zy * 47.0) * 0.3) * smoothstep(0.45, 1.0, skinWear) * (1.0 - skinGlass);
        paint = mix(paint, vec3(0.16, 0.07, 0.035), chip);
        paint = mix(paint, vec3(0.8, 0.83, 0.88), airSnow * smoothstep(0.7, 0.95, sn.y) * 0.85);
        diffuseColor.rgb = paint; skinInside = vec3(0.0);
        if (skinHeight.b > 0.8 && roof < 0.5) {
          vec3 eye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz; skinInside = saloon(vSkin, normalize(vSkin - eye)); diffuseColor.rgb = vec3(0.004);
        }`,
      rough: `roughnessFactor = mix(clamp(roughnessFactor * skinHeight.g / 0.376, 0.03, 1.0), 0.85, dirt); if (skinGlass > 0.5) roughnessFactor = 0.05 + dirt * 0.2; roughnessFactor = mix(roughnessFactor, max(0.06, roughnessFactor * 0.45), airWet);`,
      metal: `metalnessFactor *= (1.0 - skinGlass) * (1.0 - dirt * 0.7);`,
      normal: `{ float hh = skinHeight.r * 0.022; vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition); float dhx = dFdx(hh), dhy = dFdy(hh);
        vec3 r1 = cross(py, normal), r2 = cross(normal, px); float det = dot(px, r1); vec3 gr = sign(det) * (dhx * r1 + dhy * r2);
        float near = smoothstep(90.0, 12.0, length(vViewPosition)); if (skinGlass < 0.5) hh += (kn(vSkin.zy * vec2(1.9, 2.6)) + kn(vSkin.zy * vec2(4.3, 5.1) + 9.0) * 0.35) * 0.0035; dhx = dFdx(hh); dhy = dFdy(hh); vec3 bent = normalize(abs(det) * normal - gr); normal = normalize(mix(normal, bent, near * 0.85)); }`,
      emissive: 'totalEmissiveRadiance += skinInside;',
      light: 'reflectedLight.indirectDiffuse *= airIndoor; reflectedLight.indirectSpecular *= airIndoor;',
    },
    'skin',
  )
  mat.userData = { uniforms, parts: p.parts, free: () => [side, data, front, fdata, mat].forEach((t) => t.dispose()) }
  return mat
}

const mixed = (a, b, t) => '#' + new T.Color(a).lerp(new T.Color(b), t).getHexString()
/** Base coat and pattern for a powered unit or a matching coach. */
export function coat(p, c, spec) {
  const { L } = p, { y0 = 0.4, y1 = 4, mid = 2.1, coach = false, nose = 3 } = spec, h = y1 - y0
  p.view = 'side'
  p.rect(0, 0, L, TALL, c.body)
  const end = L + 1
  if (c.pattern === 'bands') {
    p.rect(-1, mid - h * 0.17, end + 1, h * 0.34, c.band)
    p.rect(-1, mid - h * 0.235, end + 1, 0.075, c.line)
    p.rect(-1, mid + h * 0.215, end + 1, 0.075, c.line)
  } else if (c.pattern === 'swoosh') {
    if (coach) {
      p.rect(-1, 0, end + 1, y0 + h * 0.2, c.band)
      p.rect(-1, y0 + h * 0.225, end + 1, 0.07, c.line)
    } else {
      p.poly([[-1, 0], [-1, y1 + 1], [nose * 0.55, y1 + 1], [nose * 1.5, y0 + h * 0.8, nose * 1.9, y0 + h * 0.24, L * 0.62, y0 + h * 0.2], [end, y0 + h * 0.2], [end, 0]], c.band)
      p.stroke([[nose * 0.55 + 0.2, y1 + 1], [nose * 1.5 + 0.2, y0 + h * 0.8 + 0.06, nose * 1.9 + 0.2, y0 + h * 0.24 + 0.08, L * 0.62, y0 + h * 0.2 + 0.09], [end, y0 + h * 0.2 + 0.09]], c.line, 0.085)
    }
  } else if (c.pattern === 'pinstripe') {
    p.rect(-1, y0 + h * 0.22, end + 1, 0.12, c.band)
    p.rect(-1, y0 + h * 0.22 - 0.09, end + 1, 0.03, c.line)
  } else if (c.pattern === 'split') {
    p.rect(-1, mid + h * 0.05, end + 1, 4, coach ? mixed(c.body, c.roof, 0.85) : c.roof)
    p.rect(-1, mid + h * 0.05 - 0.09, end + 1, 0.09, c.line)
    if (!coach) p.rect(-1, 0, nose * 0.9 + 1, TALL, c.band)
  } else if (c.pattern === 'nose' && !coach) {
    for (let i = 0; i < 5; i++) p.poly([[i * 0.62 - 0.6, 0], [i * 0.62 - 0.3, 0], [i * 0.62 + 1.9, TALL], [i * 0.62 + 1.6, TALL]], i % 2 ? c.line : c.band)
  } else if (c.pattern === 'bonnet') {
    if (!coach) {
      p.poly([[-1, 0], [-1, TALL], [L * 0.3, TALL], [L * 0.37, y0 + h * 0.65, L * 0.24, y0 + h * 0.36, L * 0.62, y0 + h * 0.33], [end, y0 + h * 0.33], [end, y0 + h * 0.23], [L * 0.45, y0 + h * 0.23], [L * 0.2, y0 + h * 0.2, L * 0.16, y0, L * 0.12, 0]], c.band)
      p.stroke([[L * 0.3, TALL], [L * 0.37, y0 + h * 0.65, L * 0.24, y0 + h * 0.36, L * 0.62, y0 + h * 0.33], [end, y0 + h * 0.33]], c.line, 0.09)
      p.stroke([[end, y0 + h * 0.23], [L * 0.45, y0 + h * 0.23], [L * 0.2, y0 + h * 0.2, L * 0.16, y0, L * 0.12, 0]], c.line, 0.09)
    } else p.rect(-1, y1 - 0.5, end + 1, 0.4, c.band)
  }
  p.view = 'front'
  const face = { swoosh: c.band, split: c.band, bonnet: c.band }[c.pattern] ?? c.body
  p.rect(-3, 0, 6, TALL, face)
  if (c.pattern === 'bands') {
    p.rect(-3, mid - h * 0.17, 6, h * 0.34, c.band)
    p.rect(-3, mid - h * 0.235, 6, 0.075, c.line)
    p.rect(-3, mid + h * 0.215, 6, 0.075, c.line)
  } else if (c.pattern === 'nose') {
    for (let i = -8; i < 9; i++) for (const s of [-1, 1]) p.poly([[s * i * 0.44, 0], [s * (i * 0.44 + 0.22), 0], [s * (i * 0.44 + 2.6), TALL], [s * (i * 0.44 + 2.38), TALL]], c.band)
  } else if (c.pattern === 'pinstripe') p.rect(-3, y0 + h * 0.22, 6, 0.12, c.band)
  p.view = 'side'
}
export { mixed, random }
