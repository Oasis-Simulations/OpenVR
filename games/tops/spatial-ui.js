import * as THREE from 'three'
import { modes, difficulties, ripGrade } from './game.js'
import { attributes, catalog, pieces, partLabels, nameOf, maxRank, colors, metals, clamp } from './parts.js'
import { STRIKE_COST, STRIKE_TIME } from './battle.js'

const ink = '#071732',
  edge = '#4776bd',
  white = '#f5faff',
  gold = '#ffce31',
  light = '#b7d6ff'
const names = ['#4cdcff', '#ff826d']
const num = (n) => Math.round(n).toLocaleString('en-US')
const label = (key) => partLabels[key] ?? 'Paint'

// A physical sign above the table, with actual ray/plane intersections.
// Draw at a fixed resolution only on changes, independent of headset DPR.
function sign(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.minFilter = THREE.LinearFilter
  map.generateMipmaps = false
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, fog: false }),
  )
  mesh.renderOrder = 12
  let actions = [],
    hovered = ''
  function set(x, y, z, w, hover, tilt = 0) {
    mesh.visible = true
    mesh.position.set(x, y, z)
    mesh.rotation.x = tilt
    mesh.scale.set(w, (w * height) / width, 1)
    ctx.clearRect(0, 0, width, height)
    actions = []
    hovered = hover
    map.needsUpdate = true
  }
  function box(x, y, w, h, r, fill, border, lineWidth = 2) {
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, r)
    if (fill) {
      ctx.fillStyle = fill
      ctx.fill()
    }
    if (border) {
      ctx.lineWidth = lineWidth
      ctx.strokeStyle = border
      ctx.stroke()
    }
  }
  function text(s, x, y, size, color = white, weight = true, limit = width - 44, align = 'center') {
    ctx.textAlign = align
    ctx.textBaseline = 'middle'
    ctx.font = (weight ? 'italic 900 ' : '600 ') + size + 'px ' + (weight ? 'Exo' : 'Barlow')
    ctx.fillStyle = color
    ctx.fillText(weight ? String(s).toUpperCase() : String(s), x, y, limit)
  }
  function button(code, s, x, y, w, h, type = '', size = 30) {
    const on = type === 'yes',
      go = type === 'go',
      off = type === 'off',
      hot = !off && hovered === code
    box(
      x,
      y,
      w,
      h,
      14,
      go ? (hot ? '#fff078' : gold) : hot ? '#1957af' : on ? '#1056c7' : '#122d56',
      hot ? '#fff7a6' : go ? '#ffebb9' : on ? '#62e1ff' : edge,
      hot ? 6 : 2,
    )
    text(s, x + w / 2, y + h / 2 - 1, size, go ? ink : off ? '#718caf' : white, true, w - 22)
    if (!off) actions.push({ code, x, y, w, h })
  }
  function hit(uv) {
    const x = uv.x * width,
      y = (1 - uv.y) * height
    const found = actions.find((a) => x >= a.x && x <= a.x + a.w && y >= a.y && y <= a.y + a.h)
    return found?.code
  }
  return { mesh, box, text, button, set, hit }
}

function cockpit(ui, g, hover) {
  const { set, box, text, button } = ui
  set(0, 7.87, -2.15, 11.98, hover, 0.07)
  box(6, 8, 1388, 559, 36, '#061631f2', edge, 3)
  const solo = g.mode === 'solo'
  button('options', modes[g.mode] + '   ▼', 40, 32, 242, 74)
  button('help', 'How to play', 303, 32, 281, 74)
  button('recenter', 'Center', 604, 32, 216, 74)
  button('sound', g.muted ? 'Sound off' : 'Sound on', 840, 32, 249, 74)
  button('exit', 'Exit VR', 1109, 32, 249, 74)
  for (let i = 0; i < (solo ? 1 : 2); i++) {
    const x = solo ? 700 : 363 + 674 * i
    text(g.label(i), x, 157, 32, names[i])
    text(nameOf(g.garage.build(i)), x, 222, 48, white, true, 403)
    button('cycle:' + i + ':-1', '‹', x - 306, 172, 87, 96, '', 64)
    button('cycle:' + i + ':1', '›', x + 219, 172, 87, 96, '', 64)
    button('warehouse:' + i, 'Customize', x - 154, 284, 308, 72, i ? '' : 'yes', 32)
  }
  if (!solo) text('vs', 700, 222, 34, gold)
  const line =
    (g.mode === 'cpu' ? difficulties[g.level] + '     ·     ' : '') +
    (solo
      ? 'Best  ' + num(g.garage.records.bestRPM) + ' RPM'
      : 'First to ' + g.target + '    ·    ' + g.score.join(' – '))
  button('start', solo ? 'Practice' : 'Battle', 477, 383, 446, 100, 'go', 53)
  text(line, 700, 524, 33, light, false)
}

function garage(ui, g, hover) {
  const { set, box, text, button } = ui
  const { side, part, kit, ranks, cost, spread } = g.garage.draft
  const build = g.garage.build(side),
    stats = attributes(build)
  const balance = g.garage.credits - cost
  set(3.73, 5.88, -1.37, 8.03, hover, -0.09)
  box(5, 6, 990, 1079, 32, '#071633f7', edge, 4)
  button('back', '‹ Back', 26, 28, 177, 74)
  text(nameOf(build), 503, 63, 47, white, true, 521)
  text(num(balance) + ' cr', 876, 62, 32, gold, true, 197)
  text(
    g.label(side) +
      '     ·     ATK ' +
      stats.attack +
      '      DEF ' +
      stats.defense +
      '      STA ' +
      stats.stamina,
    500,
    148,
    34,
    names[side],
  )
  for (const [i, key] of [...pieces, 'paint'].entries()) {
    button('part:' + key, label(key), 27 + 190 * i, 204, 181, 83, key === part ? 'yes' : '', 34)
  }
  if (part === 'paint') {
    for (const [key, list, y] of [
      ['color', colors, 337],
      ['metal', metals, 654],
    ]) {
      text(label(key) + '  /  ' + list[kit[key]].name, 500, y, 39)
      for (const [i, swatch] of list.entries()) {
        const x = 30 + (i % 5) * 190,
          row = y + 39 + Math.floor(i / 5) * 105
        button('paint:' + key + ':' + i, '', x, row, 174, 92, i === kit[key] ? 'yes' : '')
        box(x + 11, row + 11, 152, 70, 8, swatch.color, i === kit[key] ? gold : null, 7)
      }
    }
  } else {
    const index = kit[part],
      list = catalog[part],
      price = g.garage.price
    for (const [i, item] of list.entries()) {
      const x = 29 + (i % 2) * 475,
        y = 310 + 94 * Math.floor(i / 2)
      button(
        'select:' + i,
        item.name + '    Lv ' + ranks[part][i],
        x,
        y,
        464,
        82,
        index === i ? 'yes' : '',
        34,
      )
    }
    text(list[index].note, 500, 713, 31, light, false, 928)
    const max = ranks[part][index] >= maxRank
    button(
      'upgrade',
      max ? 'Max level' : 'Upgrade ' + label(part) + '    ·    ' + price + ' cr',
      139,
      760,
      722,
      77,
      max || price > balance ? 'off' : 'yes',
      33,
    )
  }
  button('turn-left', '‹', 31, 862, 102, 88, '', 56)
  button('spread', spread ? 'Assemble' : 'Explode', 146, 862, 391, 88)
  button('turn-right', '›', 550, 862, 102, 88, '', 56)
  button('stock', 'Reset', 665, 862, 297, 88)
  button('equip', cost ? 'Equip    ·    ' + cost + ' cr' : 'Equip', 242, 973, 516, 89, 'go', 44)
}

function options(ui, g, hover) {
  const { set, box, text, button } = ui
  set(0, 6.12, -1.83, 9.21, hover)
  box(6, 6, 988, 1078, 32, '#061530f7', edge, 4)
  if (g.menu === 'help') {
    text('How to play', 500, 96, 66)
    const lines = [
      'Select parts with your ray and trigger.',
      'Hold either trigger on “Rip!” and tug back.',
      'Release or pull through the end of the cord.',
      'A quicker tug spins faster. A short tug is enough.',
      'To aim, use the other grip to move the launcher.',
      'Outspin your rival or hit a yellow exit.',
      'VS CPU: Trigger once to strike for ' + STRIKE_COST + ' RPM.',
      'Hit during a warning to counter the attack.',
      'A confirms. B pauses or takes you back.',
    ]
    lines.forEach((s, i) => text(s, 500, 202 + 79 * i, 42, i === 1 ? gold : white, false, 924))
  } else if (g.menu === 'pause') {
    text('Paused', 500, 129, 78)
    for (const [i, [code, title]] of [
      ['back', 'Resume'],
      ['retry', 'Restart round'],
      ['help', 'How to play'],
      ['recenter', 'Center view'],
      ['quit', 'Choose tops'],
      ['exit', 'Exit VR'],
    ].entries())
      button(code, title, 143, 239 + i * 135, 714, 111, i ? '' : 'go', 41)
    return
  } else if (g.phase === 'handoff') {
    text('Player 2', 500, 204, 59, names[1])
    text('Pass the launcher', 500, 344, 73)
    text('Both tops will drop after Player 2 pulls.', 500, 473, 47, white, false)
    button('start', 'Ready', 151, 645, 696, 155, 'go', 60)
    button('back', 'Start over', 242, 858, 516, 108)
    return
  } else {
    text('Battle options', 500, 92, 67)
    const row = (name, title, labels, current, y) => {
      text(title, 500, y, 39, light)
      labels.forEach(([id, s], i) =>
        button(name + ':' + id, s, 41 + 310 * i, y + 56, 296, 103, id === String(current) ? 'yes' : '', 38),
      )
    }
    row('mode', 'Play mode', Object.entries(modes), g.mode, 215)
    if (g.mode === 'cpu') row('level', 'Difficulty', Object.entries(difficulties), g.level, 458)
    if (g.mode !== 'solo')
      row('target', 'First to', Object.entries({ 1: '1 win', 2: '2 wins', 3: '3 wins' }), g.target, 696)
  }
  button('back', 'Done', 209, 916, 582, 124, 'go', 51)
}

function summary(ui, g, hover) {
  const { set, box, text, button } = ui
  const { winner, reason } = g.battle.result
  const solo = g.mode === 'solo'
  const title = solo
    ? 'Solo spin'
    : winner === null
      ? 'Draw'
      : g.mode === 'local'
        ? g.label(winner) + ' wins'
        : winner
          ? 'Defeat'
          : 'Victory!'
  set(0, 7.82, -2.1, 11.54, hover)
  box(6, 8, 1388, 559, 36, '#061631f2', edge, 3)
  text(title, 700, 104, 87)
  text(
    (solo ? (g.personalBest ? 'New best time!' : 'Practice') : reason + '     ·     ' + g.score.join(' – ')) +
      '     ·     +' +
      g.award +
      ' credits',
    700,
    212,
    45,
    gold,
  )
  const results = g.battle.tops.map((p) => g.label(p.id) + '   ' + num(p.startRPM) + ' RPM')
  text(
    results.join('      /      ') +
      '      ·      ' +
      g.battle.time.toFixed(1) +
      's      ·      ' +
      g.battle.hits +
      ' clashes',
    700,
    313,
    41,
    light,
    false,
  )
  button('setup', 'Choose tops', 37, 386, 359, 128, '', 39)
  button('start', solo ? 'Spin again' : g.finished ? 'Rematch' : 'Next round', 430, 386, 540, 128, 'go', 55)
  button('warehouse:0', 'Warehouse', 1004, 386, 359, 128, '', 39)
}

function match(ui, prompt, g, hover) {
  const { set, box, text, button } = ui
  set(0, 8.67, -2.7, 12.3, hover, 0.12)
  box(5, 5, 1388, 228, 28, '#061530ea', edge, 3)
  for (let i = 0; i < (g.mode === 'solo' ? 1 : 2); i++) {
    const x = i === 0 ? 329 : 1071
    text(nameOf(g.garage.build(i)), x, 54, 47, white, true, 532)
    const p = g.battle?.tops[i]
    const str =
      g.label(i) +
      (g.mode !== 'solo' ? '    ' + g.score[i] + ' / ' + g.target : '') +
      '    ·    ' +
      (p ? num(p.rpm) + ' RPM' : 'Ready')
    text(i && g.warning ? 'INCOMING STRIKE' : str, x, 123, 37, i && g.warning ? gold : names[i])
    box(x - 263, 172, 526, 22, 7, '#2c4364')
    const fraction = p ? clamp(p.rpm / p.stats.maxRPM) : 1
    if (fraction > 0) box(x - 263, 172, 526 * fraction, 22, 7, names[i])
  }
  if (g.phase !== 'settle') button('back', 'II', 650, 63, 100, 112, '', 53)
  if (g.phase === 'countdown' || g.phase === 'armed') {
    const call = g.phase === 'armed' ? 'Rip!' : g.count || 'Ready'
    const pulling = !!g.pull
    prompt.set(3.47, 5.43, 0.45, 4.29, hover, -0.13)
    prompt.box(6, 7, 982, 389, 43, '#071631ee', edge, 4)
    prompt.text(pulling ? num(g.rpm) + ' RPM' : call, 495, 113, 119, gold)
    if (pulling) {
      prompt.box(91, 204, 818, 36, 12, '#243e64')
      if (g.power > 0) prompt.box(91, 204, 818 * g.power, 36, 12, gold)
      prompt.text('Release to launch', 495, 308, 62, white, false)
    } else {
      prompt.text('Hold trigger and pull back', 495, 233, 65, white, false, 919)
      prompt.text('Other grip moves the launcher', 495, 322, 51, light, false, 924)
    }
  } else if (g.phase === 'battle' && (g.battle.time < 0.94 || g.battle.time - g.battle.counterAt < 1.12)) {
    prompt.set(3.91, 5.15, 0.24, 3.7, hover, -0.15)
    prompt.box(16, 70, 959, 253, 47, '#051938e0', gold, 5)
    prompt.text(g.battle.time < 0.94 ? ripGrade(g.launches[g.turn].power) : 'Counter!', 495, 200, 106, gold)
  } else if (g.phase === 'battle' && g.mode === 'cpu') {
    const ready = g.battle.canStrike(0)
    prompt.set(4.27, 4.88, -1.88, 3.63, hover, -0.23)
    const label = g.battle.tops[0].used
      ? 'Strike used'
      : ready
        ? g.warning
          ? 'Counter!'
          : 'Strike!'
        : g.battle.time < STRIKE_TIME
          ? (STRIKE_TIME - g.battle.time).toFixed(1) + 's'
          : 'Low spin'
    prompt.button('strike', label, 20, 77, 956, 242, ready ? 'go' : 'off', 109)
  }
}

export function spatialUI(root, g) {
  const wide = sign(1400, 576),
    tall = sign(1000, 1090),
    score = sign(1400, 240),
    info = sign(992, 402)
  const surfaces = [wide, tall, score, info]
  const group = new THREE.Group()
  group.visible = false
  root.add(group)
  group.add(...surfaces.map((s) => s.mesh))
  let revision = -1,
    previousHover,
    lastTime = 0
  function draw(ms, hover = '') {
    group.visible = true
    if (g.revision === revision && hover === previousHover && (!g.active || g.menu || ms - lastTime < 74))
      return
    revision = g.revision
    previousHover = hover
    lastTime = ms
    for (const s of surfaces) s.mesh.visible = false
    if (g.menu === 'warehouse') garage(tall, g, hover)
    else if (g.menu || g.phase === 'handoff') options(tall, g, hover)
    else if (g.phase === 'ready') cockpit(wide, g, hover)
    else if (g.phase === 'result') summary(wide, g, hover)
    else match(score, info, g, hover)
    group.updateWorldMatrix(true, true)
  }
  function target(ray) {
    for (const sign of surfaces) {
      if (!sign.mesh.visible) continue
      const hit = ray.intersectObject(sign.mesh, false)[0]
      if (hit) return { distance: hit.distance, code: sign.hit(hit.uv) }
    }
  }
  return {
    draw,
    target,
    freeAim: () => g.menu || !g.active,
    hide() {
      group.visible = false
      revision = -1
    },
  }
}
