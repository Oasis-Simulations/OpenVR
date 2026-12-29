import { clamp, goal, guns, kits, names } from './match.js'
import { portrait } from './portraits.js'

const mint = '#63ffda', red = '#ff5966', ink = '#0b1b29', white = '#f5fbff', pale = '#bcd1dd'
const icons = [
  'M21 0 6 21H16L10 40 34 14H22L28 0ZM6 4 10 12 2 10ZM32 25 40 30 30 32Z',
  'M19 0Q21 10 11 16L11 9Q-6 31 18 40Q8 29 22 19Q19 26 26 29L27 24Q34 31 23 40Q44 33 31 10L29 18Q26 7 19 0Z',
  'M1 32 1 16 9 6 9 28ZM12 33 12 11 21 0 21 28ZM24 30 24 13 32 6 32 25ZM35 26 35 16 40 10 40 23ZM3 36 39 28 30 35 10 40Z',
  'M0 20Q20 -5 40 20Q20 45 0 20ZM6 20Q20 37 34 20Q20 3 6 20ZM20 10 26 20 20 30 14 20ZM5 9 17 1 23 1 35 9 20 5ZM7 32 20 36 33 32 20 40Z',
  'M20 0 30 19 20 32 10 19ZM0 8 9 31 20 40 31 31 40 8 30 25 20 35 10 25Z',
  'M1 31 17 6 28 6 12 31ZM17 31 33 6 40 6 24 31ZM28 31 40 13 37 26 33 31Z',
].map(d => new Path2D(d))

export function createHud(canvas, photos) {
  const c = canvas.getContext('2d')
  let W, H, buttons, state, m, cx, cy, focus
  function text(value, x, y, size, color = white, align = 'center', body = false, spacing = 0) {
    c.font = body ? '600 ' + size + 'px Barlow, sans-serif' : '700 ' + size + 'px Condensed, sans-serif'
    c.textAlign = align
    c.textBaseline = 'middle'
    c.fillStyle = color
    if (spacing) c.letterSpacing = spacing + 'px'
    c.fillText(value, x, y)
    if (spacing) c.letterSpacing = '0px'
  }
  function rect(x, y, w, h, fill) {
    c.fillStyle = fill
    c.fillRect(x, y, w, h)
  }
  function poly(points, fill, stroke, width = 1) {
    c.beginPath()
    for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1])
    c.closePath()
    if (fill) { c.fillStyle = fill; c.fill() }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = width; c.stroke() }
  }
  function circle(x, y, r, fill, stroke, width = 1) {
    c.beginPath()
    c.arc(x, y, r, 0, Math.PI * 2)
    if (fill) { c.fillStyle = fill; c.fill() }
    if (stroke) { c.lineWidth = width; c.strokeStyle = stroke; c.stroke() }
  }
  function gradient(x, y, u, v, a, b) {
    const g = c.createLinearGradient(x, y, u, v)
    g.addColorStop(0, a)
    g.addColorStop(1, b)
    return g
  }
  function icon(i, x, y, size, fill) {
    c.save()
    c.translate(x - size / 2, y - size / 2)
    c.scale(size / 40, size / 40)
    c.fillStyle = fill
    c.fill(icons[i], 'evenodd')
    c.restore()
  }
  function hot(id, label, x, y, w, h) {
    const { a, d, e, f } = c.getTransform()
    buttons.push({ id, label, x: (x * a + e) / canvas.width, y: (y * d + f) / canvas.height,
      w: w * a / canvas.width, h: h * d / canvas.height })
    return focus === id
  }
  function button(id, label, x, y, w, h, primary = false, size = 22) {
    const hover = hot(id, label, x, y, w, h)
    const shape = [x + 8, y, x + w, y, x + w, y + h - 8, x + w - 8, y + h, x, y + h, x, y + 8]
    poly(shape, primary ? hover ? white : mint : hover ? '#225563' : '#0c1f2ee8', primary ? null : '#bceaff8c')
    text(label.toUpperCase(), x + w / 2, y + h / 2, size, primary ? ink : white, 'center', false, 1.1)
  }
  function map() {
    c.save()
    c.translate(122, 119)
    circle(0, 0, 92, '#0b1b29aa', '#f2fdff92', 1.4)
    circle(0, 0, 85, '#0c2031bd', '#9cc2cd78')
    c.clip()
    for (let x = -80; x < 81; x += 20) {
      rect(x, -90, .6, 180, '#c3dee618')
      rect(-90, x, 180, .6, '#c3dee618')
    }
    const s = 4.55
    c.translate(0, 1.5 * s)
    rect(-12 * s, -15 * s, 24 * s, 27 * s, '#738b9f')
    for (const b of m.boxes) {
      const x = s * b.min.x, y = s * b.min.z, w = s * (b.max.x - b.min.x), h = s * (b.max.z - b.min.z)
      rect(x, y, w, h, '#23374a')
      c.strokeStyle = '#b8cbd4'
      c.lineWidth = 1
      c.strokeRect(x, y, w, h)
    }
    c.save()
    c.translate(state.player.x * s, state.player.z * s)
    c.rotate(state.heading)
    poly([0, 0, -36, -48, 36, -48], gradient(0, -48, 0, 0, '#65ffdb00', '#65ffdb99'))
    poly([-6, 5, 0, -8, 6, 5, 0, 3], mint, ink, 1.4)
    c.restore()
    for (const bot of m.bots) {
      if (bot.hp > 0 && !bot.hidden && bot.visible) circle(bot.p.x * s, bot.p.z * s, 4.1, red, '#ffedf5', 1)
    }
    c.restore()
    poly([116, 31, 122, 21, 128, 31], white)
    text('N', 122, 42, 14)
    rect(58, 218, 128, 26, '#0a1e2dbf')
    text('DOCKYARD', 122, 231, 16, white, 'center', false, 1.5)
  }
  function scores() {
    c.save()
    c.translate(cx, 0)
    for (const k of [-1, 1]) {
      c.save()
      c.scale(k, 1)
      const a = k === -1 ? mint : red
      poly([50, 17, 231, 17, 199, 60, 64, 60], gradient(60, 0, 220, 0, k === -1 ? '#087467f5' : '#c93149f7', '#0b192dbc'))
      poly([60, 57, 202, 57, 199, 60, 60, 60], a)
      for (let i = 0; i < goal; i++) rect(66 + i * 8.6, 64, 6.3, 3, i < (k < 0 ? m.kills : m.deaths) ? a : '#0b1b2973')
      c.restore()
      text(k < 0 ? 'YOU' : 'RIVALS', k * 153, 38, 17, white, 'center', true, 1.1)
      text(k < 0 ? m.kills : m.deaths, k * 89, 37, 34)
    }
    poly([-68, 13, 68, 13, 52, 71, 0, 81, -52, 71], '#0a182af2', '#c6ebedbb', 1.3)
    text('FIRST TO', 0, 29, 14, pale, 'center', false, 1.4)
    text(goal, 0, 53, 33)
    c.restore()
  }
  function lower() {
    const kit = m.abilities
    const y = H - 75, x = 38
    c.save()
    c.translate(x, y)
    poly([-2, -39, 78, -39, 78, 26, 64, 40, -2, 40], kit.color)
    c.save()
    poly([0, -37, 76, -37, 76, 25, 63, 38, 0, 38])
    c.clip()
    portrait(c, m.kit, 0, -38, 76)
    c.restore()
    text(kit.name.toUpperCase(), 94, -28, 15, white, 'left', true, 1.7)
    rect(94, 0, 20, 6, white)
    rect(101, -7, 6, 20, white)
    text(Math.ceil(m.hp), 124, 0, 45, white, 'left')
    for (let i = 0; i < 10; i++) {
      rect(94 + 13.3 * i, 28, 11.6, 8, '#c3dce949')
      rect(94 + 13.3 * i, 28, 11.6 * clamp((m.hp - i * 10) / 10), 8, m.hp <= 30 ? red : mint)
    }
    c.restore()
    const keys = state.xr ? ['A', 'B', 'GRIP'] : state.pad ? ['A', 'B', 'RB'] : ['Q', 'E', 'C']
    for (let i = 0; i < 3; i++) {
      const k = m.kit * 3 + i, xx = cx + (i - 1) * 108
      const cooling = m.cool[k], ready = k !== 4 || m.soul
      const hover = !state.xr && hot('ability' + i, kit.abilities[i], xx - 49, y - 55, 98, 107)
      if (hover) rect(xx - 48, y - 56, 96, 103, '#88f6e021')
      const color = cooling || !ready ? '#bfccce70' : white
      c.save()
      c.shadowColor = '#071727'
      c.shadowBlur = 6
      icon(k, xx, y - 30, 37, color)
      c.restore()
      if (cooling) text(Math.ceil(cooling), xx, y - 28, 29)
      rect(xx - 36, y - 3, 72, 3, '#fff5')
      rect(xx - 36, y - 3, (1 - cooling / kit.times[i]) * 72, 3, ready ? mint : '#c1bbcd55')
      text(kit.abilities[i].toUpperCase(), xx, y + 13, 15, white, 'center', false, .8)
      const width = keys[i].length > 1 ? 44 : 23
      rect(xx - width / 2, y + 26, width, 21, '#092033cd')
      c.strokeStyle = '#ffffff80'
      c.lineWidth = 1
      c.strokeRect(xx - width / 2, y + 26, width, 21)
      text(keys[i], xx, y + 36, 14, white, 'center', true)
    }
    const right = W - 42
    const gun = m.gun
    const image = photos[m.selected].white
    c.drawImage(image, right - 155, y - 68, 155, 47)
    text(gun.name.toUpperCase(), right, y - 7, 19, white, 'right', false, 1.5)
    text(m.clips[m.selected], right - 62, y + 24, 48, m.clips[m.selected] < 5 ? red : white, 'right')
    text('/  ' + m.reserve[m.selected], right, y + 29, 24, pale, 'right')
    if (m.reload) {
      text('RELOADING', cx, cy + 58, 18)
      rect(cx - 62, cy + 72, 124, 4, '#0007')
      rect(cx - 62, cy + 72, 124 * (1 - m.reload / gun.reload), 4, mint)
    }
  }
  function armory() {
    const x = cx - 507, y = cy - 298
    const inspect = focus?.startsWith('gun') ? Number(focus.at(-1)) : m.selected
    const g = guns[inspect]
    rect(0, 0, W, H, '#061624db')
    text('BUY MENU', x, y + 21, 49, white, 'left')
    text('CREDITS', x + 676, y + 23, 16, pale, 'right', true, 1.2)
    text('◈  ' + m.cash.toLocaleString('en-US'), x + 791, y + 21, 30, mint, 'right')
    button('back', 'Close   ×', x + 856, y, 158, 46)
    for (const [label, left, width] of [['AGENT', 0, 202], ['WEAPONS', 212, 492], ['DETAILS', 714, 300]]) {
      rect(x + left, y + 65, width, 31, '#132d3e')
      text(label, x + left + width / 2, y + 80, 16, white, 'center', false, 2)
    }
    kits.forEach((kit, i) => {
      const top = y + 101 + i * 168
      const hover = hot('kit' + i, kit.name, x, top, 202, 162)
      c.save()
      rect(x, top, 202, 162, '#213749')
      c.beginPath()
      c.rect(x, top, 202, 162)
      c.clip()
      portrait(c, i, x, top - 16, 202)
      rect(x, top, 202, 162, gradient(0, top + 55, 0, top + 162, '#09182600', '#091826fa'))
      if (i !== m.kit && !hover) rect(x, top, 202, 162, '#0f1c32a8')
      text(kit.name.toUpperCase(), x + 14, top + 138, 28, white, 'left')
      if (m.kit === i) text('ACTIVE', x + 189, top + 138, 15, mint, 'right', true)
      c.restore()
      c.lineWidth = 2
      c.strokeStyle = i === m.kit ? mint : hover ? white : '#69819088'
      c.strokeRect(x + 1, top + 1, 200, 160)
    })
    guns.forEach((gun, i) => {
      const left = x + 212, top = y + 101 + 112 * i, equipped = i === m.selected
      const hover = hot('gun' + i, gun.name, left, top, 492, 106)
      rect(left, top, 492, 106, hover ? '#33655fd9' : equipped ? '#166153de' : '#294050cc')
      if (equipped) rect(left, top, 4, 106, mint)
      if (hover) { c.strokeStyle = mint; c.strokeRect(left + 1, top + 1, 490, 104) }
      text(gun.name.toUpperCase(), left + 17, top + 32, 28, white, 'left')
      text('◈  ' + gun.cost.toLocaleString('en-US'), left + 17, top + 59, 18, pale, 'left', true)
      text(equipped ? 'EQUIPPED' : m.owns(i) ? 'EQUIP' : i === 2 ? 'BUY' : 'TRADE IN', left + 17, top + 86, 15, mint, 'left', false, 1.1)
      c.drawImage(photos[i].color, left + 136, top + 1, 346, 105)
    })
    const dx = x + 714
    rect(dx, y + 101, 300, 330, '#142b3bea')
    text(g.name.toUpperCase(), dx + 20, y + 132, 32, white, 'left')
    text(g.kind, dx + 20, y + 161, 18, pale, 'left', true)
    for (const [j, [name, v]] of [['Head damage', g.head], ['Body damage', g.body], ['Fire rate', g.rate + ' /s'], ['Magazine', g.mag], ['Reload time', g.reload + 's']].entries()) {
      const yy = y + 198 + j * 37
      rect(dx + 19, yy - 17, 262, 1, '#dae6ee3b')
      text(name, dx + 19, yy, 18, pale, 'left', true)
      text(v, dx + 280, yy, 21, white, 'right')
    }
    text('Rifle trades refund full price.', dx + 19, y + 400, 17, mint, 'left', true)
    m.abilities.abilities.forEach((a, i) => {
      const left = x + i * 341
      rect(left, y + 443, 332, 79, '#273d50e0')
      icon(3 * m.kit + i, left + 31, y + 471, 28, m.abilities.color)
      text(a.toUpperCase(), left + 56, y + 470, 22, white, 'left')
      text(m.abilities.times[i] + 's', left + 313, y + 470, 18, pale, 'right', true)
      text(m.abilities.info[i], left + 17, y + 501, 15.5, white, 'left', true)
    })
    text(state.xr ? 'Point and pull the trigger or pinch to select.' : 'Choose an agent or weapon to equip it.', x, y + 574, 18, pale, 'left', true)
    button('start', state.started ? 'Resume' : 'Start match', x + 768, y + 546, 246, 56, true, 26)
  }
  function help() {
    rect(0, 0, W, H, '#061625e3')
    const x = cx - 500, y = cy - 292
    text('CONTROLS', x, y + 28, 46, white, 'left')
    button('back', 'Close   ×', x + 842, y + 7, 156, 44)
    const rows = [
      ['Action', 'Mouse & keys', 'Quest', 'Gamepad'],
      ['Move', 'W A S D', 'Left stick', 'Left stick'],
      ['Aim / turn', 'Mouse', 'Point / right stick', 'Right stick'],
      ['Fire', 'Left click', 'Right trigger', 'RT'],
      ['Zoom / bend flash left', 'Hold right click', 'Left trigger (bend)', 'LT'],
      ['Flash / Evil eye', 'Q', 'A', 'A'],
      ['Firebomb / Siphon', 'E', 'B', 'B'],
      ['Firewall / Phase', 'C', 'Right grip', 'RB'],
      ['Reload', 'R', 'X', 'X'],
      ['Switch weapons', '1 / 2 or wheel', 'Tap left grip', 'LB'],
      ['Buy / change agent', 'B', 'Y', 'Y'],
      ['Pause', 'Esc', 'Click right stick', 'Menu'],
    ]
    rows.forEach((row, j) => {
      const top = y + 75 + j * 35
      if (j % 2 === 0) rect(x, top, 1000, 35, '#41637a49')
      row.forEach((s, i) => text(s, x + [18, 327, 556, 849][i], top + 19, 19, !j ? mint : white, 'left', true))
    })
    text('Flash with either kit. Snap your left middle finger and thumb, then throw. Or flick and release the left trigger.', x, y + 519, 18, mint, 'left', true)
    text('Eye orb. Hold your left palm facing out, or extend the left controller and hold grip.', x, y + 548, 18, pale, 'left', true)
    text('Hands only. Pinch your right index finger to shoot or select. Hold a left index pinch to pause.', x, y + 577, 18, pale, 'left', true)
  }

  function roomControls() {
    const r = state.setup, scan = state.scan
    if (!r || !scan) return
    const label = scan.surfaces ? 'Room scan   /   ' + scan.surfaces + ' surfaces   /   ' + scan.stairs.length + ' stair routes'
      : 'No scan available   /   Mark cover or stairs by hand'
    rect(cx - 374, 98, 748, 128, '#081725ee')
    text(label, cx, 119, 18, pale, 'center', true)
    for (const [i, id] of ['spot', 'cover', 'stairs', 'undo'].entries()) {
      button('mark-' + id, id === 'spot' ? 'Spawn' : id, cx - 358 + i * 122, 140, 115, 40, r.mode === id, 18)
    }
    if (r.mode !== 'spot') {
      button('mark-down', '−', cx + 146, 140, 44, 40)
      button('mark-up', '+', cx + 315, 140, 44, 40)
      text((r.mode === 'stairs' ? r.level : r.height).toFixed(2) + ' m', cx + 253, 160, 19)
    }
    const help = r.mode === 'spot' ? 'Point at the floor and press X or pinch to mark a spawn.'
      : r.mode === 'cover' ? 'Set height. Mark both ends of the front edge at floor level with X or pinch.'
        : 'Set each landing height relative to your floor. Aim and press X or pinch.'
    text(help, cx, 203, 18, mint, 'center', true)
    if (r.first) text('First point saved', cx, 248, 18, mint, 'center', true)
  }

  function sights() {
    if (!state.xr && !m.dead) {
      c.save()
      c.translate(cx, cy)
      const gap = 4 + 200 * m.spread
      for (let i = 0; i < 4; i++) {
        c.rotate(Math.PI / 2)
        rect(-2, gap - 1, 4, 10, '#06181de6')
        rect(-1, gap, 2, 8, mint)
      }
      if (m.hit) {
        c.rotate(Math.PI / 4)
        for (let i = 0; i < 4; i++) {
          c.rotate(Math.PI / 2)
          rect(-1.5, 12, 3, 10, m.headshot ? '#ff4455' : white)
        }
      }
      c.restore()
    }
    if (m.selfFlash > 0) {
      // Keep passthrough visible. Looking away before detonation avoids glare.
      rect(0, 0, W, H, 'rgba(255,207,144,' + Math.min(state.xr ? .22 : .58, m.selfFlash) + ')')
    }
    if (state.xr && state.screen === 'game') {
      const g = state.gesture
      const casting = g?.primed ? 'FLASH   /   THROW' : g?.charge > 0 ? 'EYE   /   HOLD' : ''
      if (casting) {
        rect(cx - 122, cy + 83, 244, 41, '#051725ca')
        text(casting, cx, cy + 104, 21, g.primed ? '#ffbf62' : '#ddafff')
      }
      const ready = n => m.cool[n] > 0 ? Math.ceil(m.cool[n]) + 's' : 'Ready'
      rect(cx - 160, 91, 320, 31, '#051725ba')
      text('Flash  ' + ready(0) + '       Eye  ' + ready(3), cx, 106, 18, white, 'center', true)
    }
    if (m.hurt || m.phase) {
      const g = c.createRadialGradient(cx, cy, H * .26, cx, cy, W * .55)
      g.addColorStop(0, '#00000000')
      g.addColorStop(1, m.phase ? '#9043ff9c' : 'rgba(255,26,47,' + m.hurt * 1.9 + ')')
      rect(0, 0, W, H, g)
    }
    if (m.hurt && m.from) {
      const dx = m.from.x - state.player.x, dz = m.from.z - state.player.z
      c.save()
      c.translate(cx, cy)
      c.rotate(Math.atan2(dx, -dz) - state.heading)
      c.globalAlpha = Math.min(1, m.hurt * 5)
      poly([-38, -94, 0, -110, 38, -94, 0, -99], red, '#681a28')
      c.restore()
    }
    if (!state.xr) {
      for (const { x, y, index, blind, hp } of state.tags) {
        const xx = x * W, yy = y * H
        rect(xx - 34, yy - 2, 68, 5, '#271931aa')
        rect(xx - 33, yy - 1, 66 * hp / 125, 3, blind ? '#e5aeff' : red)
        c.shadowColor = '#121525'
        c.shadowBlur = 4
        text(blind ? 'BLINDED' : names[index].toUpperCase(), xx, yy - 13, 15, white, 'center', false, .9)
        c.shadowBlur = 0
      }
    }
    m.feed.forEach(({ left, right, source, head }, i) => {
      const xx = W - 293, yy = 37 + 37 * i
      const color = left === 'You' ? mint : red
      rect(xx, yy, 263, 32, '#0c1c29d9')
      rect(xx, yy, 3, 32, color)
      text(left, xx + 13, yy + 16, 16, color, 'left', true)
      text(source + (head ? '  ◎' : ''), xx + 131, yy + 15, 17)
      text(right, xx + 249, yy + 16, 16, white, 'right', true)
    })
    const last = m.feed[0]
    const status = m.dead ? 'RESPAWN IN ' + Math.ceil(m.dead) : m.phase ? 'PHASE  ' + m.phase.toFixed(1)
      : last && last.left === 'You' && m.time - last.time < 1.2 ? (last.head ? 'HEADSHOT' : 'ELIMINATED') + '   /   ' + last.right.toUpperCase()
        : !m.clips[m.selected] && !m.reserve[m.selected] ? 'OUT OF AMMO   /   VISIT BUY MENU' : ''
    if (status) {
      rect(cx - 158, cy + 93, 316, 38, '#061624c9')
      text(status, cx, cy + 112, 19, m.dead ? white : mint, 'center', false, 1.3)
    }
  }

  function welcome() {
    const over = m.over
    const y = Math.max(cy + 86, H * .693)
    const title = over ? m.kills >= goal ? 'VICTORY' : 'DEFEAT' : state.started ? 'PAUSED' : 'DEATHMATCH'
    if (over || state.started) rect(0, 0, W, H, '#09192660')
    c.save()
    c.shadowColor = '#071625c4'
    c.shadowBlur = 12
    c.shadowOffsetY = 2
    text(title, cx, y - 44, over ? 58 : 36, white, 'center', false, 3.5)
    c.restore()
    const primary = over ? 'Play again' : state.started ? 'Resume' : 'Start match'
    if (H > W && state.touch) {
      button('start', primary, cx - 369, y - 5, 410, 116, true, 52)
      button('buy', 'Buy menu', cx + 52, y - 5, 317, 116, false, 43)
      text('Turn sideways for a wider view', cx, y + 168, 33, white, 'center', true)
    } else {
      button('start', primary, cx - 190, y - 9, 222, 58, true, 26)
      button('buy', (state.xr || state.pad ? 'Y' : 'B') + '   Buy menu', cx + 40, y - 9, 150, 58, false, 19)
    }
    if (state.xr) {
      rect(cx - 210, y + 56, 420, 34, '#0a182ac7')
      text('Point and pull the trigger or pinch to select', cx, y + 73, 18, white, 'center', true)
      if (m.room) roomControls()
      rect(cx - 350, H - 156, 700, 30, '#071321de')
      if (state.picker) {
        const pause = state.gesture?.leftHand ? 'Hold a left index pinch' : 'Click the right stick'
        text(pause + ' to pause, then choose Games to return to the picker.', cx, H - 141, 17, pale, 'center', true)
        button('exit', 'Games', W - 158, 89, 127, 54, false, 22)
      } else {
        text(state.gesture?.leftHand ? 'Left hand   /   Snap and throw for flash    ·    Palm out for eye    ·    Index pinch to pause' :
          'Left hand   /   Flick and release trigger for flash    ·    Reach and hold grip for eye',
          cx, H - 141, 17, pale, 'center', true)
        button('exit', 'Exit XR', W - 158, 89, 127, 42, false, 18)
      }
    } else {
      let right = W - 31, row = 26
      for (const [id, label, w] of [['sound', state.muted ? 'Sound off' : 'Sound on', 104], ['help', 'Controls', 110],
        ['vr', 'Enter VR', 114], ['ar', 'In my room', 138]]) {
        if ((id === 'ar' || id === 'vr') && !state[id]) continue
        if (right - w < cx + 241) { right = W - 31; row += 49 }
        right -= w
        button(id, label, right, row, w, 42, id === 'ar', 17)
        right -= 8
      }
    }
    if (state.xr) button('help', 'Controls', W - 158, 34, 127, 42, false, 18)
    if (state.pad) text('D-pad to navigate    /    A to select', cx, y + 71, 17, white, 'center', true)
  }

  return function draw(data) {
    state = data
    m = state.match
    focus = state.focus
    buttons = []
    const scale = Math.min(canvas.width / 1160, canvas.height / 760, Math.max(canvas.width / 1450, canvas.height / 940))
    W = canvas.width / scale
    H = canvas.height / scale
    cx = W / 2
    cy = H / 2
    c.setTransform(scale, 0, 0, scale, 0, 0)
    c.clearRect(0, 0, W, H)
    if (state.screen === 'buy') armory()
    else if (state.screen === 'help') help()
    else {
      rect(0, H - 236, W, 236, gradient(0, H - 236, 0, H, '#07132200', '#051523d6'))
      rect(0, 0, W, 130, gradient(0, 0, 0, 130, '#06172970', '#06172900'))
      if (!m.room) map()
      scores()
      lower()
      if (state.screen === 'game') sights()
      else {
        if (!state.started) sights()
        welcome()
      }
      if (state.screen === 'game' && !state.xr) {
        const label = state.pad ? 'Y  BUY' : 'B  BUY'
        if (!state.touch) button('buy', label, W - 145, H - 203, 102, 36, false, 16)
        if (state.touch) {
          button('buy', 'Buy', W - 164, H - 208, 124, 52, false, 24)
          button('fire', 'Fire', W - 185, H - 333, 138, 108, false, 29)
          button('reload', 'Reload', W - 324, H - 299, 119, 74, false, 22)
          button('pause', 'Pause', W - 164, 22, 124, 60, false, 22)
          circle(151, H - 247, 77, '#081b2b66', '#ffffff77')
          circle(151 + state.stick.x * 49, H - 247 + state.stick.y * 49, 29, '#ffffffa6')
        }
      }
    }
    if (state.note) {
      const y = cy - 106
      rect(cx - 254, y - 25, 508, 50, '#081b2bed')
      text(state.note, cx, y, 18, mint, 'center', true)
    }
    if (state.cursor && state.screen !== 'game') {
      circle(state.cursor.x * W, state.cursor.y * H, 8, mint, ink, 2)
    }
    return buttons
  }
}
