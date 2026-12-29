import { canvasMap, panelPath } from './mesh.js'
import { hulls, colors, pad } from './catalog.js'

const ink = '#0b121c',
  pearl = '#f1f6ff'
function text(c, s, x, y, size, color, stretch = 1, align = 'center') {
  c.save()
  c.translate(x, y)
  c.transform(stretch, 0, -0.12, 1, 0, 0)
  c.font = 'italic 900 ' + size + 'px Exo, sans-serif'
  c.fillStyle = color
  c.textAlign = align
  c.fillText(s, 0, 0)
  c.restore()
}
function slashes(c, x, y, w, h, color, count = 3) {
  for (let i = 0; i < count; i++) {
    const l = x + i * w * 1.3
    panelPath(c, color, l, y + h, l + w * 0.68, y, l + w * 1.68, y, l + w, y + h)
  }
}
function roundel(c, x, y, size, build, reverse = false) {
  const black = reverse ? pearl : ink,
    white = reverse ? ink : pearl
  c.save()
  c.translate(x, y)
  c.scale(size / 200, size / 200)
  panelPath(c, black, -116, -86, 144, -86, 96, 88, -146, 88)
  panelPath(c, white, -109, -78, 134, -78, 90, 80, -135, 80)
  text(c, pad(build.number), 0, 54, 154, black, 1.12)
  c.restore()
}
function hatch(c, x, y, w, h) {
  c.strokeStyle = 'rgba(4,13,24,.85)'
  c.lineWidth = 3
  c.beginPath()
  c.roundRect(x, y, w, h, 16)
  c.stroke()
  for (const a of [x + 13, x + w - 13])
    for (const b of [y + 15, y + h - 15]) {
      c.fillStyle = '#182330'
      c.beginPath()
      c.arc(a, b, 5, 0, 7)
      c.fill()
      c.fillStyle = 'silver'
      c.fillRect(a - 2, b - 3, 4, 4)
    }
}

// One UV sheet per hull side. The graphics follow its taper and chines.
// The smaller sheets are for boats racing in the distance.
export function livery(build, part, low = false) {
  const paint = colors[build.paint][1],
    primary = build.pattern === 2 ? ink : paint
  const accent = build.pattern === 2 ? paint : ink
  const name = hulls[build.id].name.toUpperCase()
  const side = part === 'side',
    pod = part === 'pod',
    fin = part === 'fin',
    wing = part === 'wing'
  if (part === 'transom')
    return canvasMap(low ? 96 : 384, low ? 64 : 256, (ctx, w, h) => {
      ctx.scale(w / 384, h / 256)
      ctx.fillStyle = ink
      ctx.fillRect(0, 0, 384, 256)
      ctx.fillStyle = pearl
      ctx.fillRect(12, 11, 360, 234)
      text(ctx, pad(build.number), 194, 210, 229, ink, 1.04)
      for (const x of [26, 358])
        for (const y of [26, 230]) {
          ctx.fillStyle = ink
          ctx.beginPath()
          ctx.arc(x, y, 6, 0, 7)
          ctx.fill()
        }
    })
  const w = fin ? 512 : 2048,
    h = fin ? 384 : side ? 256 : pod || wing ? 384 : 768
  const scale = low ? 0.25 : 1
  return canvasMap(w * scale, h * scale, (c) => {
    c.scale(scale, scale)
    c.fillStyle = primary
    c.fillRect(0, 0, w, h)
    if (wing) {
      c.fillStyle = ink
      c.fillRect(0, 0, w, h)
      for (const x of [0, 1740]) {
        panelPath(c, paint, x, 0, x + 340, 0, x + 226, h, x - 114, h)
        slashes(c, x + 80, 96, 53, 196, ink)
      }
      text(c, 'W A K E R U S H', 1024, 280, 226, pearl, 1.16)
      c.fillStyle = paint
      c.fillRect(0, 348, w, 20)
      return
    }
    if (fin) {
      panelPath(c, accent, 0, 210, 512, 40, 512, 86, 0, 360)
      panelPath(c, pearl, 0, 320, 512, 83, 512, 106, 0, 389)
      text(c, pad(build.number), 260, 282, 229, ink, 1.12)
      text(c, pad(build.number), 253, 274, 229, pearl, 1.12)
      return
    }
    if (side) {
      panelPath(c, accent, 0, 0, 470, 0, 832, 230, 1940, 230, 2048, 256, 0, 256)
      panelPath(c, pearl, 374, 0, 585, 0, 890, 211, 1021, 244, 784, 245)
      panelPath(c, accent, 610, 0, 643, 0, 930, 204, 894, 200)
      panelPath(c, accent, 1640, 0, 1710, 0, 2048, 200, 2048, 240)
      if (build.pattern === 1) slashes(c, 450, -60, 99, 380, accent, 9)
      text(c, 'APEX', 266, 135, 99, primary, 1.12)
      text(c, 'M  A  R  I  N  E', 243, 175, 30, pearl)
      roundel(c, 610, 115, 192, build)
      text(c, name, 1210, 153, 126, build.pattern === 1 ? pearl : accent, 1.29)
      text(c, 'R A C I N G   •   O F F S H O R E', 1302, 194, 24, build.pattern === 1 ? pearl : accent, 1.1)
      c.fillStyle = accent
      c.fillRect(0, 238, 2048, 18)
      return
    }
    if (pod) {
      panelPath(c, accent, 0, 0, 485, 0, 1000, 271, 1690, 312, 2048, 275, 2048, 384, 0, 384)
      panelPath(c, pearl, 0, 4, 110, 0, 695, 210, 1810, 356, 1480, 384, 307, 290, 0, 204)
      panelPath(c, accent, 0, 18, 188, 30, 1010, 300, 600, 322, 0, 170)
      panelPath(c, accent, 331, 0, 440, 0, 1000, 168, 721, 138)
      panelPath(c, accent, 760, 0, 810, 0, 1040, 138, 1001, 135)
      panelPath(c, accent, 865, 0, 928, 0, 1134, 138, 1105, 136)
      if (build.pattern === 1) slashes(c, 502, -120, 86, 562, accent, 10)
      if (build.pattern === 1) roundel(c, 1380, 140, 202, build)
      else {
        slashes(c, 1130, 55, 48, 149, accent)
        text(c, 'RUSH', 1476, 166, 125, accent, 1.13)
        text(c, 'P E R F O R M A N C E', 1476, 209, 25, accent, 1.1)
      }
      hatch(c, 1730, 42, 145, 124)
      c.fillStyle = accent
      c.fillRect(0, 13, 2048, 11)
      return
    }
    // Mirror the pinstripes and carbon flash across the deck.
    for (let i = 0; i < 2; i++) {
      c.save()
      if (i) {
        c.translate(0, h)
        c.scale(1, -1)
      }
      panelPath(c, accent, 0, 0, 2048, 0, 2048, 83, 1400, 110, 710, 309, 0, 376)
      panelPath(c, pearl, 0, 46, 0, 146, 570, 223, 1925, 32, 1228, 61, 660, 94)
      panelPath(c, primary, 0, 0, 190, 0, 1313, 25, 734, 126, 352, 112)
      panelPath(c, accent, 1088, 215, 1910, 99, 1680, 184)
      if (build.pattern === 1) slashes(c, 680, -20, 70, 297, accent, 7)
      c.restore()
    }
    c.fillStyle = accent
    c.fillRect(0, 368, 2048, 32)
    for (const y of [340, 415]) c.fillRect(0, y, 2048, 7)
    c.save()
    c.translate(1640, 384)
    c.rotate(-Math.PI / 2)
    roundel(c, 0, 0, 290, build)
    text(c, 'W A K E R U S H', 0, 188, 44, accent)
    c.restore()
    slashes(c, 1887, 290, 32, 188, accent)
    hatch(c, 1270, 194, 103, 381)
  })
}
