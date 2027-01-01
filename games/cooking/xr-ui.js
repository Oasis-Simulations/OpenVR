import { pourProgress } from './measures.js'
import * as T from 'three'
import { vec, canvasTexture } from './geometry.js'
import { stationOrder, stations, clamp } from './layout.js'
import { RECIPES, clockText, safetyPages } from './recipes.js'
import { actionName, targetTitle, handTitle, stateText, toggleOptions } from './controls.js'
import { art, ingredientRow } from './menus.js'

const green = '#153d32',
  paper = '#fff9e9',
  dark = '#122a23',
  orange = '#e65627',
  slate = '#52645c'
const offset = vec(),
  q = new T.Quaternion(),
  normal = vec(0, 0, 1)
function panel(parent, w, h, width, order) {
  const tex = canvasTexture(w, h, () => {})
  const ctx = tex.image.getContext('2d')
  tex.generateMipmaps = false
  tex.minFilter = T.LinearFilter
  const mat = new T.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
  })
  const mesh = new T.Mesh(new T.PlaneGeometry(width, (width * h) / w), mat)
  parent.add(mesh)
  mesh.renderOrder = order
  const targets = []
  const background = (x, y, w, h, fill, r = 18) => {
    ctx.fillStyle = fill
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, r)
    ctx.fill()
  }
  function text(
    str,
    x,
    y,
    font = 24,
    color = green,
    bold = 700,
    align = 'left',
    family = 'Manrope',
    max = w,
  ) {
    ctx.textAlign = align
    ctx.textBaseline = 'middle'
    ctx.font = bold + ' ' + font + 'px ' + family
    ctx.fillStyle = color
    ctx.fillText(str, x, y, max)
  }
  function lines(str, x, y, max, fontsize, lineheight, color = slate, weight = 650) {
    ctx.font = weight + ' ' + fontsize + 'px Manrope'
    let line = ''
    for (const word of str.split(' ')) {
      if (ctx.measureText(line + word).width > max && line) {
        text(line, x, y, fontsize, color, weight)
        line = ''
        y += lineheight
      }
      line += word + ' '
    }
    if (line) text(line, x, y, fontsize, color, weight)
    return y
  }
  function button(id, label, x, y, b, d, primary = false) {
    targets.push({ id, x, y, w: b, h: d })
    background(x, y, b, d, primary ? green : '#e7eadc', Math.min(15, d * 0.4))
    text(
      label,
      x + b / 2,
      y + d / 2,
      Math.min(27, Math.round(d * 0.46)),
      primary ? paper : green,
      810,
      'center',
      'Manrope',
      b - 20,
    )
  }
  function image(img, x, y, d) {
    const width = img?.naturalWidth ?? img?.width,
      height = img?.naturalHeight ?? img?.height
    if (!width) return
    const factor = d / Math.max(width, height)
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(x, y, width * factor, height * factor, 23)
    ctx.clip()
    ctx.drawImage(img, x, y, width * factor, height * factor)
    ctx.restore()
  }
  function clear(color, r = 28) {
    ctx.clearRect(0, 0, w, h)
    targets.length = 0
    if (color) background(0, 0, w, h, color, r)
  }
  function hit(ray) {
    if (!mesh.visible) return
    offset.copy(ray.origin).sub(mesh.position)
    q.copy(mesh.quaternion).invert()
    offset.applyQuaternion(q)
    normal.copy(ray.direction).applyQuaternion(q)
    if (normal.z > -0.03) return
    const distance = -offset.z / normal.z
    if (distance < 0 || distance > 2.4) return
    offset.addScaledVector(normal, distance)
    const x = w * (0.5 + offset.x / width),
      y = h * 0.5 - (offset.y * w) / width
    if (x < 0 || y < 0 || x > w || y > h) return
    const action = targets.find((a) => x >= a.x && x <= a.x + a.w && y >= a.y && y <= a.y + a.h)
    if (!action && order === 210) return
    return { ui: true, action: action?.id, distance }
  }
  return {
    mesh,
    text,
    lines,
    button,
    background,
    clear,
    image,
    hit,
    draw: () => {
      tex.needsUpdate = true
    },
  }
}
function menuPanel(panel, g, app, images) {
  const { text, background, button, clear, lines, image } = panel
  const title = {
    pause: 'Kitchen paused',
    timer: 'Kitchen timer',
    help: 'VR controls',
    settings: 'Settings',
    stations: 'Kitchen stations',
    book: 'Recipe book',
    result: g.completed?.failed ? 'Batch discarded' : 'Lesson complete',
    confirm: 'Restart this lesson?',
  }[g.menu]
  clear(paper, 36)
  text('C U C I N A', 53, 49, 20, orange, 830)
  text(
    g.menu === 'inspect' ? g.recipe.title : title || 'Kitchen',
    51,
    101,
    51,
    green,
    710,
    'left',
    'Fraunces',
  )
  if (!g.completed || g.menu !== 'result') button('back', 'Back', 816, 40, 131, 65)
  else button('exitVR', 'Leave VR', 744, 40, 203, 65)
  background(53, 150, 894, 2, '#dedecb', 0)
  const two = (a, b, title, id, sel = false) => button(id, title, a ? 508 : 52, 185 + b * 108, 437, 86, sel)
  switch (g.menu) {
    case 'pause':
      two(0, 0, 'Resume cooking', 'resume', true)
      two(1, 0, 'Recipe book', 'book')
      two(0, 1, 'Kitchen stations', 'stations')
      two(1, 1, 'Kitchen timer', 'timer')
      two(0, 2, 'VR controls', 'help')
      two(1, 2, 'Settings', 'settings')
      two(0, 3, 'Restart lesson', 'confirm')
      two(1, 3, 'Recenter', 'recenter')
      button('exitVR', 'Leave VR', 51, 638, 894, 76)
      break
    case 'stations':
      stationOrder.forEach((id, j) =>
        two(j % 2, Math.floor(j / 2), stations[id].name, 'go:' + id, id === g.guide().station),
      )
      button('hint', 'Find the next object', 51, 551, 894, 89, true)
      break
    case 'help':
      ;[
        ['Move', 'Left stick to walk. Right stick to snap-turn.'],
        ['Travel', 'Press A to go to the next step. During waits, A speeds up time.'],
        ['Pick up', 'Hold Grip. Release on green to set down. X puts it back.'],
        [
          'Use',
          g.handsOn
            ? 'Grip to move tools. Use the trigger for switches.'
            : 'Aim and pull the trigger once with either hand.',
        ],
        ['Cook', 'Slice down, stir in circles, dip a ladle or tip the bottle.'],
        ['Heat', 'Turn a knob with Grip or tap with the trigger.'],
        ['Comfort', 'Clear your play area. Use Settings for seated height.'],
      ].forEach(([label, info], j) => {
        text(label, 55, 204 + j * 72, 27)
        text(info, 213, 204 + j * 72, 25, slate, 630, 'left', 'Manrope', 729)
      })
      break
    case 'confirm':
      text(g.recipe.title, 53, 224, 38)
      lines('Fresh ingredients will replace this dish. Your best scores are saved.', 53, 309, 836, 31, 48)
      two(0, 3, 'Cancel', 'back')
      two(1, 3, 'Restart', 'retry', true)
      break
    case 'settings':
      toggleOptions.forEach(([id, label, hint], j) => {
        const y = 161 + j * 67
        text(label, 53, y + 15, 28)
        text(hint, 53, y + 45, 22, slate, 610, 'left', 'Manrope', 634)
        button('toggle:' + id, g[id] ? 'On' : 'Off', 716, y, 223, 62, g[id])
      })
      text(g.guidedClock ? 'Clock · 12×, 4× for quick actions' : 'Kitchen clock', 53, 661, 30)
      button('pace', g.paceLabel, 716, 635, 223, 70)
      break
    case 'book': {
      RECIPES.forEach(({ id, title }, j) => {
        image(images[id], 47, 183 + 101 * j, 89)
        button('select:' + j, title, 148, 184 + 101 * j, 319, 82, j === app.selected)
      })
      const r = RECIPES[app.selected]
      text(r.time + '   /   ' + r.level, 507, 202, 29)
      if (app.section === 0) {
        text('Ingredients', 506, 258, 28, orange)
        r.ingredients.forEach(([id, str], i) => {
          const { station, used, location } = ingredientRow(g, r, id)
          const y = 296 + i * 40
          text(str, 507, y, 23, slate, 640, 'left', 'Manrope', 320)
          if (station) button('locate:' + id, location, 837, y - 18, 111, 36)
          else text(location, 891, y, 19, used ? green : slate, 770, 'center', 'Manrope', 111)
        })
        button('page:1', 'Method', 502, 566, 202, 63)
        button('page:-1', 'Food safety', 721, 566, 226, 63)
      } else if (app.section < 0) {
        const n = -app.section - 1
        const [title, info] = safetyPages[n]
        text(title, 506, 256, 27, orange, 790, 'left', 'Manrope', 437)
        lines(info, 507, 305, 430, 24, 33)
        button('page:0', 'Ingredients', 502, 566, 206, 63)
        button('page:' + (-1 - ((n + 1) % safetyPages.length)), 'Next tip', 725, 566, 220, 63)
      } else {
        const [chapter, instruction] = r.chapters[app.section - 1]
        text(
          app.section + ' / ' + r.chapters.length + '    ' + chapter,
          506,
          256,
          27,
          orange,
          790,
          'left',
          'Manrope',
          437,
        )
        lines(instruction, 507, 314, 428, 26, 37)
        button('page:' + (app.section - 1), 'Previous', 502, 566, 206, 63)
        const finished = app.section === r.chapters.length
        button(
          'page:' + (finished ? 0 : app.section + 1),
          finished ? 'Ingredients' : 'Next step',
          725,
          566,
          220,
          63,
        )
      }
      const same = app.selected === g.index && !g.completed
      button(same ? 'resume' : 'start', same ? 'Resume cooking' : 'Start lesson', 502, 646, 445, 73, true)
      break
    }
    case 'timer':
      text(g.guidedClock ? 'Clock · 12×, 4× for quick actions' : 'Kitchen clock', 52, 211, 28, slate)
      button('pace', g.paceLabel, 693, 174, 253, 73)
      text(clockText(g.timerEdit), 500, 326, 98, green, 820, 'center')
      ;[
        [-60, '−1 minute'],
        [-1, '−1 second'],
        [1, '+1 second'],
        [60, '+1 minute'],
      ].forEach(([n, label], j) => button('time:' + n, label, 52 + j * 228, 416, 211, 76))
      button(
        'preset:' + g.timerPreset(),
        'For this recipe  ·  ' + clockText(g.timerPreset()),
        52,
        511,
        437,
        78,
      )
      button('toggleTime', g.timer.running ? 'Pause timer' : 'Resume timer', 510, 511, 436, 78)
      button('clear', 'Clear', 52, 617, 259, 83)
      button('run', 'Start timer', 331, 617, 615, 83, true)
      break
    case 'inspect':
      image(app.photo, 213, 162, 574)
      break
    case 'result': {
      const { stars, score, suggestions } = g.completed
      image(g.completed.failed ? images.lucia : app.photo || images[g.id], 55, 174, 325)
      if (app.photo) button('inspect', 'View your plate', 55, 517, 325, 65)
      text(g.recipe.title, 425, 227, 45, green, 760, 'left', 'Fraunces', 511)
      text(score + ' / 100    ·    ' + stars + (stars === 1 ? ' star' : ' stars'), 428, 299, 33, orange)
      text('Chef Lucia', 428, 363, 28, green)
      lines(
        suggestions.length
          ? suggestions
              .slice(0, 2)
              .map((s) => s.text)
              .join(' ')
          : 'Beautiful work, chef. Your dish is ready for the table.',
        427,
        416,
        493,
        26,
        36,
      )
      if (g.completed.failed) {
        button('book', 'Recipe book', 53, 614, 376, 85)
        button('retry', 'Try again', 454, 614, 489, 85, true)
      } else {
        button('retry', 'Retry', 53, 614, 208, 85)
        button('book', 'Recipe book', 280, 614, 315, 85)
        button('next', 'Next lesson', 612, 614, 331, 85, true)
      }
    }
  }
  panel.draw()
}
const up = vec(0, 1, 0)
export function spatialUI(root, app, g, volumes, visuals) {
  const sheet = panel(root, 1000, 760, 1.16, 220),
    ticket = panel(root, 700, 480, 0.58, 210)
  const voice = panel(root, 780, 166, 0.64, 208)
  const tag = panel(root, 600, 108, 0.275, 206)
  const marker = new T.Mesh(
    new T.SphereGeometry(0.012, 12, 10),
    new T.MeshBasicMaterial({ color: 0xff7d33, toneMapped: false }),
  )
  root.add(marker)
  const q = new T.Quaternion()
  const anchor = vec(),
    home = vec(),
    toward = vec()
  let currentYaw = 0,
    pinned = false,
    menu = '',
    last = '',
    lastTip = '',
    menuKey = '',
    lastLine = '',
    ready = 0
  const images = {}
  for (const [id, url] of Object.entries(art)) {
    const img = new Image()
    img.onload = () => ready++
    img.src = url
    images[id] = img
  }
  function place(head, yaw, force = false) {
    const turn = Math.atan2(Math.sin(yaw - currentYaw), Math.cos(yaw - currentYaw))
    if (!pinned || force || menu !== g.menu || Math.abs(turn) > 1.02 || home.distanceTo(head) > 0.51) {
      home.copy(head)
      currentYaw = yaw
      pinned = true
      menu = g.menu
    }
    q.setFromAxisAngle(up, currentYaw)
    // Keep menus stationary while pointing, with room for natural head motion.
    sheet.mesh.visible = !!g.menu
    ticket.mesh.visible = !g.menu
    sheet.mesh.position.set(0, -0.075, -1.23).applyQuaternion(q).add(home)
    sheet.mesh.quaternion.copy(q)
    ticket.mesh.position.set(-0.531, 0.066, -1.04).applyQuaternion(q).add(home)
    ticket.mesh.quaternion.copy(q)
    ticket.mesh.rotateY(0.453)
    voice.mesh.position.set(0.23, 0.321, -1.139).applyQuaternion(q).add(home)
    voice.mesh.quaternion.copy(q)
    voice.mesh.rotateY(-0.2)
    voice.mesh.rotateX(0.272)
  }
  function render(head, active, h, placements) {
    marker.visible = tag.mesh.visible = voice.mesh.visible = false
    const next = g.guide()
    if (g.menu) {
      const key = [
        g.menu,
        app.selected,
        app.section,
        g.timerEdit,
        g.paceLabel,
        g.sound,
        g.voice,
        g.assist,
        g.handsOn,
        g.haptics,
        g.motion,
        g.seated,
        !!app.photo,
        ready,
      ].join('/')
      if (key !== menuKey) {
        menuPanel(sheet, g, app, images)
        menuKey = key
      }
      return
    }
    menuKey = ''
    const cracking = g.assist && next.gesture === 'crack' && next.target === 'mix'
    const advice = cracking
      ? 'Tap down anywhere on the gold rim. Lift for the next egg.'
      : g.noteTime > 0
        ? g.notice
        : g.assist
          ? next.text
          : g.recipe.chapters[next.step][1]
    const caption = g.caption && g.caption.until > performance.now() ? g.caption.text : ''
    if (caption) {
      voice.mesh.visible = true
      if (lastLine !== caption + ready) {
        voice.clear(dark)
        voice.image(images.lucia, 7, 10, 156)
        voice.text('Chef Lucia', 158, 33, 22, '#ffc18c', 830)
        voice.lines(caption, 158, 70, 598, 24, 32, paper)
        voice.draw()
        lastLine = caption + ready
      }
    }
    const heat = stateText(g)
    const pour = pourProgress(g, next, visuals)
    const meter = next.meter ? Math.round(clamp(next.meter[0] / next.meter[1], 0, 1) * 100) : 0
    const time = clockText(g.timer.remaining)
    const pace = g.hurry ? 48 : g.pace
    const hands = [handTitle(g, 1), handTitle(g, 0)].filter(Boolean).join('   /   ')
    const placing = placements.some(Boolean)
    const key = [
      g.id,
      next.step,
      next.station,
      next.wait,
      advice,
      meter,
      heat,
      pour?.percent,
      pour?.dose,
      time,
      pace,
      hands,
      placing,
      g.hurry,
      g.assist,
      g.timer.done,
      ready,
    ].join('/')
    if (key !== last) {
      last = key
      const { clear, image, button, text, lines, background, draw } = ticket
      clear(paper)
      image(images[g.id], 24, 20, 95)
      text('LESSON ' + (g.index + 1) + ' / 5     ·     ' + pace + '×', 144, 41, 21, orange, 840)
      text(g.recipe.title, 143, 83, 40, green, 720, 'left', 'Fraunces', 403)
      button('timer', time, 549, 26, 132, 72, g.timer.running)
      background(26, 125, 648, 7, '#e2ddcf', 3)
      const p = (next.step + (next.meter ? meter / 100 : 0.2)) / g.recipe.chapters.length
      background(26, 125, Math.max(9, p * 648), 7, orange, 3)
      text(next.step + 1 + '. ' + next.title, 28, 169, 30)
      if (pour) {
        text(pour.dose, 674, 169, 24, orange, 820, 'right')
        background(448, 164, 105, 9, '#e2ddcf', 4)
        if (pour.percent) background(448, 164, 1.05 * pour.percent, 9, orange, 4)
      }
      if (cracking) text(g.cook.cracked + '/3 eggs cracked', 674, 169, 24, orange, 820, 'right')
      const long = advice.length > 93
      lines(
        advice,
        28,
        long ? 202 : 217,
        645,
        long ? 20 : 26,
        long ? 22 : 34,
        g.noteKind === 'warn' && g.noteTime > 0 ? '#b4451c' : dark,
      )
      text(
        heat || hands || 'Grip to hold. Aim and pull the trigger to interact.',
        28,
        292,
        22,
        g.cook.danger > 1 ? '#b63813' : g.cook.danger ? orange : slate,
        690,
        'left',
        'Manrope',
        638,
      )
      if (g.cook.burn > 0) background(28, 310, Math.max(5, g.cook.burn * 6.38), 7, '#b63813', 3)
      button('pause', 'Menu · B', 24, 335, 170, 65)
      button('book', 'Recipes', 208, 335, 153, 65)
      button(
        next.wait ? 'hurry' : 'hint',
        next.wait
          ? g.hurry
            ? 'A · Normal speed'
            : 'A · Speed up'
          : g.assist
            ? 'A · Go to ' + stations[next.station].name
            : 'A · Next station',
        375,
        335,
        302,
        65,
        true,
      )
      background(24, 420, 652, 2, '#e3dfd1', 1)
      text('Left stick · Walk', 28, 449, 22, slate, 770)
      text('Right stick · Turn', 250, 449, 22, slate, 770)
      text(
        placing ? 'Release on green' : hands ? 'X · Put back' : 'Grip · Pick up',
        672,
        449,
        22,
        green,
        810,
        'right',
      )
      draw()
    }
    const target = active || (g.assist && volumes.get(next.target))
    if (!target || !target.center || target.id === 'surface') return
    if ((cracking && target.id === 'mix') || placements.some((p) => p?.target === target.id)) return
    const hit = !!active,
      o = target
    anchor.copy(o.center)
    if (hit && o.point) anchor.copy(o.point)
    const dy = o.id === 'chef' ? -0.198 : Math.min(0.207, 0.066 + o.h * 0.65)
    const range = anchor.distanceTo(head)
    if (range > 3.3 || range < 0.18) return
    marker.visible = tag.mesh.visible = true
    const obj = tag.mesh
    const scale = clamp(range * 0.93, 0.61, 1.5)
    obj.scale.setScalar(scale)
    marker.position.copy(anchor)
    marker.scale.setScalar(scale)
    obj.position.copy(anchor)
    obj.position.y += dy
    toward.subVectors(head, obj.position).normalize()
    obj.position.addScaledVector(toward, 0.035)
    obj.lookAt(head)
    const text = targetTitle(g, o.id) + '  ·  ' + (range > 1.9 ? 'Go closer' : actionName(g, o.id, h, next))
    if (lastTip !== text) {
      lastTip = text
      tag.clear(dark, 30)
      tag.text(text, 300, 54, 45, paper, 790, 'center', 'Manrope', 540)
      tag.draw()
    }
  }
  function hit(ray) {
    return g.menu ? sheet.hit(ray) : ticket.hit(ray)
  }
  return { place, render, hit }
}
