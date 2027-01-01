import { pourProgress } from './measures.js'
import { stations, clamp, nameOf } from './layout.js'
import { actionName, handTitle, stateText, targetTitle } from './controls.js'
import { clockText } from './recipes.js'
import { gestureFor } from './technique.js'
import { icon as i } from './icons.js'
import { menu, number, button, headShot, picture } from './menus.js'

const gestures = {
  baste: 'Sweep to center',
  probe: 'Slide down',
  cut: 'Swipe down',
  stir: 'Stir in circles',
  pour: 'Hold to pour',
  flip: 'Swipe up',
  crack: 'Tap the rim',
  dip: 'Dip down',
}
function movement(g, gesture) {
  if (gesture === 'stir' && g.hands[0] === 'spatula') return 'Sweep across'
  return gestures[gesture]
}
export function hud(app, view, g, visuals) {
  const el = document.getElementById('hud')
  el.innerHTML = `<div id="blink"></div><div id="gameHud">
    <div class="edgeLight"></div>
    <section id="ticket">
      <button id="lesson" data-do="book" aria-label="Open recipe book"></button>
      <div id="track"></div>
      <button id="task" data-do="hint" title="Focus on the next object (Space)">
        <span class="stepHeading"><span id="step"></span><strong id="chapter"></strong></span>
        <span id="goal" aria-live="polite"></span>
        <span id="meter" hidden><span><span id="filled"></span></span><b></b></span>
        <span id="travel">${i('pin', 15)}<strong id="destination"></strong><kbd>Space</kbd>${i('link', 17)}</span>
      </button>
    </section>
    <section id="actions">
      ${button('timer', i('timer', 21) + '<span id="clock">00:00</span>' + i('add', 15), 'Kitchen timer (T)', 'glass time')}
      ${button('vr', i('vr', 23) + '<span>Enter VR</span>', 'Enter VR', 'glass vr')}
      ${button('toggle:sound', i('sound', 21), 'Mute (M)', 'glass audio')}
      ${button('pause', i('pause', 19), 'Pause (Esc)', 'glass pause')}
    </section>
    <div id="heat" class="glass" hidden></div>
    <div id="cursor" hidden></div>
    <div id="target" hidden>
      <div class="pinDot"></div><i></i>
      <button type="button" data-do="interact" id="tag"></button>
    </div>
    <div id="message" hidden role="status"></div>
    <div id="caption" hidden role="status">${headShot}<span><strong>Chef Lucia</strong><span></span></span></div>
    <div id="shortcut" hidden></div>
    <div id="hand" hidden></div>
    <div id="support" hidden></div>
    <section id="nav">
      ${button('book', i('book', 20) + '<span>Recipe book</span><kbd>Tab</kbd>', 'Recipe book (Tab)', 'glass recipes')}
      ${button('stations', i('pin', 19) + '<span id="here">Prep</span>' + i('up', 14), 'Kitchen stations (G)', 'glass stations')}
    </section>
    <div id="bindings"><span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>Move</span><span>${i('mouse', 18)}Drag to look</span><span><kbd>E</kbd>Interact</span><span><kbd>Q</kbd>Put back</span></div>
    ${button('help', i('help', 20) + '<span>Controls</span>', 'Controls (H)', 'glass help')}
    <div id="stick" aria-label="Drag the stick to walk. Drag the view to look around."><b></b><span>Walk</span></div>
    </div>
    <div id="overlay" hidden><section id="dialog" role="dialog" aria-modal="true" aria-label="Kitchen menu"></section></div>`

  const ui = Object.fromEntries([...el.querySelectorAll('[id]')].map((n) => [n.id, n]))
  const audio = el.querySelector('.audio')
  const values = {}
  let previous = '',
    previousMenu = '',
    caption = null
  const put = (id, s) => {
    if (values[id] !== s) {
      ui[id].innerHTML = s
      values[id] = s
    }
  }
  const write = (id, s) => {
    if (values[id] !== s) {
      ui[id].textContent = s
      values[id] = s
    }
  }
  const set = (id, key, val) => {
    const name = id + '-' + key
    if (values[name] !== val) {
      ui[id].style.setProperty(key, val)
      values[name] = val
    }
  }
  const hide = (id, hidden) => {
    if (ui[id].hidden !== hidden) ui[id].hidden = hidden
  }
  const clicked = (e) => {
    const btn = e.target.closest('button[data-do]')
    if (btn) {
      const action = btn.dataset.do
      if (g.menu && !btn.closest('#dialog')) return
      app.command(action)
      if (!g.menu) view.renderer.domElement.focus({ preventScroll: true })
    } else if (e.target === ui.overlay) app.command('back')
  }
  // On touch screens a drag may suppress the next compatibility click.
  // Handle taps on buttons at pointer-up, including after dragging to turn
  // a dish in the review. A scroll cancels the pointer. Native clicks
  // remain available for keyboard and switch access.
  let touchPress, handled
  el.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest('button[data-do]')
    if (e.pointerType !== 'touch' || !btn || btn.disabled || touchPress) return
    touchPress = {
      btn,
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      menu: g.menu,
      object: btn.dataset.object,
      verb: btn === ui.tag ? btn.lastElementChild?.textContent : undefined,
    }
  })
  el.addEventListener('pointercancel', (e) => {
    if (touchPress?.id === e.pointerId) touchPress = null
  })
  el.addEventListener('pointerup', (e) => {
    if (touchPress?.id !== e.pointerId) return
    const { btn, x, y, menu, object, verb } = touchPress
    touchPress = null
    // The simulation can advance while a finger is down. Consume the
    // compatibility click even if this tap no longer has a valid target.
    handled = { id: e.pointerId, t: e.timeStamp, x: e.clientX, y: e.clientY }
    if (g.menu !== menu || btn.disabled || !btn.isConnected || btn.closest('[hidden]')) return
    if (Math.hypot(x - e.clientX, y - e.clientY) > 15) return
    if (btn === ui.tag && (object !== btn.dataset.object || verb !== btn.lastElementChild?.textContent)) return
    clicked({ target: btn })
  })
  el.addEventListener('click', (e) => {
    if (
      handled &&
      e.pointerType === 'touch' &&
      e.timeStamp - handled.t < 350 &&
      e.detail > 0 &&
      (e.pointerId === handled.id || Math.hypot(e.clientX - handled.x, e.clientY - handled.y) < 8)
    ) {
      handled = null
      return
    }
    clicked(e)
  })
  el.addEventListener('keydown', (e) => {
    if (!g.menu || e.key !== 'Tab') return
    const options = Array.from(ui.dialog.querySelectorAll('button,a[href],[tabindex="0"]'))
    const at = options.indexOf(document.activeElement)
    if (at < 0 || (!e.shiftKey && at === options.length - 1) || (e.shiftKey && at === 0)) {
      e.preventDefault()
      options[e.shiftKey ? options.length - 1 : 0]?.focus()
    }
  })
  function drawMenu() {
    hide('overlay', !g.menu)
    if (!g.menu) {
      if (previousMenu) {
        ui.dialog.replaceChildren()
        ui.gameHud.inert = false
        view.renderer.domElement.focus({ preventScroll: true })
      }
      previousMenu = previous = ''
      return
    }
    ui.gameHud.inert = true
    const key = [
      g.menu,
      g.id,
      app.selected,
      app.section,
      g.timerEdit,
      g.paceLabel,
      g.sound,
      g.voice,
      g.motion,
      g.assist,
      g.handsOn,
      g.haptics,
      g.seated,
      !!document.fullscreenElement,
      !!app.photo,
    ].join('/')
    if (previous === key) return
    previous = key
    const lastAction = previousMenu === g.menu && document.activeElement?.dataset?.do
    previousMenu = g.menu
    const x = ui.dialog.querySelector('.options')?.scrollLeft
    ui.dialog.className = g.menu
    ui.dialog.innerHTML = menu(g, app)
    if (app.photo) {
      const inspecting = g.menu === 'inspect'
      app.photo.setAttribute('role', 'img')
      app.photo.tabIndex = inspecting ? 0 : -1
      app.photo.setAttribute(
        'aria-label',
        'Your finished ' + g.recipe.title + (inspecting ? '. Drag or use arrow keys to turn the plate.' : ''),
      )
      ui.dialog.querySelector('.platePhoto')?.appendChild(app.photo)
    }
    ui.dialog.setAttribute('aria-label', ui.dialog.querySelector('h2')?.textContent || 'Kitchen menu')
    if (x && g.menu === 'book') ui.dialog.querySelector('.options').scrollLeft = x
    const focus =
      (lastAction &&
        Array.from(ui.dialog.querySelectorAll('button')).find((b) => b.dataset.do === lastAction)) ||
      ui.dialog.querySelector('.primary') ||
      ui.dialog.querySelector('button')
    focus?.focus({ preventScroll: true })
    if (!lastAction) ui.dialog.scrollTop = 0
    if (g.menu === 'book') {
      const selected = ui.dialog.querySelector('.recipeOption.chosen')
      selected?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }
  function ticket(guide) {
    if (values.recipe !== g.id) {
      values.recipe = g.id
      put(
        'lesson',
        picture(g.id) +
          `<span><small class="eyebrow">Lesson ${number(g.index + 1)} / 05</small><strong class="${g.recipe.title.length > 15 ? 'long' : ''}">${g.recipe.title}</strong></span>` +
          i('down', 17),
      )
    }
    const count = g.recipe.chapters.length
    put(
      'track',
      g.recipe.chapters
        .map(
          (_, k) => '<span class="' + (k < guide.step ? 'done' : k === guide.step ? 'now' : '') + '"></span>',
        )
        .join(''),
    )
    write('step', 'Step ' + (guide.step + 1) + '/' + count)
    write('chapter', guide.title)
    const cracking = g.assist && guide.gesture === 'crack' && guide.target === 'mix'
    write(
      'goal',
      cracking
        ? 'Tap the gold rim or swipe down onto it.'
        : g.assist || g.cook.danger === 3
          ? guide.text
          : g.recipe.chapters[guide.step][1],
    )
    const pour = pourProgress(g, guide, visuals)
    const meter = pour ? [pour.percent, 100] : guide.meter
    hide('meter', !meter || !g.assist)
    if (meter) {
      const [n, total] = meter
      set('filled', 'width', Math.round(clamp(n / total, 0, 1) * 100) + '%')
      const amount =
        pour?.dose ||
        (cracking
          ? n + '/3 eggs cracked'
          : total <= 9 && !guide.wait
            ? Math.floor(n) + ' / ' + total
            : Math.floor(clamp(n / total, 0, 1) * 100) + '%')
      if (values.amount !== amount) {
        ui.meter.lastChild.textContent = amount
        values.amount = amount
      }
    }
  }
  function clue(guide, active) {
    const p = app.input
    const focus = p.needsFocus(guide)
    const waiting = guide.wait
    const jump = g.assist && focus && !waiting
    // Keep one travel button in the same place through the whole lesson.
    const destination = !g.assist
      ? 'Find next step'
      : focus || app.currentStation() !== guide.station
        ? 'Go to ' + stations[guide.station].name
        : 'Focus on ' + nameOf(guide.target).toLowerCase()
    write('destination', destination)
    if (ui.travel.dataset.away !== String(jump)) ui.travel.dataset.away = String(jump)
    if (ui.task.title !== destination) ui.task.title = destination
    hide('travel', !!waiting)
    const gesture =
      !focus && guide.with && g.hands[0] === guide.with && (gestureFor(g, guide.target) || guide.gesture)
    const held = g.hands[0]
    const label = waiting
      ? g.hurry
        ? 'Normal speed'
        : 'Speed up'
      : gesture && !(g.handsOn && gesture === 'crack')
        ? g.handsOn
          ? movement(g, gesture)
          : guide.verb
        : ''
    const action = waiting ? 'hurry' : 'interact'
    if (label) {
      put(
        'shortcut',
        button(
          action,
          i(waiting ? 'fast' : guide.gesture === 'cut' ? 'knife' : 'hand', 18) +
            '<span>' +
            label +
            '</span>' +
            (waiting ? '<kbd>Space</kbd>' : g.handsOn ? '' : '<kbd>E</kbd>'),
          '',
          'glass',
        ),
      )
    }
    hide('shortcut', !label)
    if (held)
      put(
        'hand',
        button(
          'return',
          i('hand', 18) + '<span>' + handTitle(g) + '</span><kbd>Q</kbd>' + i('return', 15),
          'Put back ' + handTitle(g),
          'glass',
        ),
      )
    hide('hand', !held)
    if (g.hands[1])
      put(
        'support',
        button(
          'return:1',
          i('hand', 16) + '<span>' + handTitle(g, 1) + '</span>' + i('return', 15),
          'Set down ' + handTitle(g, 1),
          'glass',
        ),
      )
    hide('support', !g.hands[1])
    const info = stateText(g)
    if (info) put('heat', i('heat', 16) + '<span>' + info + '</span>')
    hide('heat', !info)
    if (ui.heat.dataset.danger !== String(g.cook.danger)) ui.heat.dataset.danger = g.cook.danger
    set('heat', '--damage', Math.round(g.cook.burn) + '%')
    const aim = active && p.project(active)
    hide('cursor', !!active || g.assist)
    if (p.busy || !aim?.visible || active.id === 'surface' || (waiting && active.id === guide.target)) {
      hide('target', true)
      return
    }
    const w = innerWidth
    const { id } = active
    if (id !== ui.tag.dataset.object) ui.tag.dataset.object = id
    const far = aim.distance > 2.17
    const motion = g.handsOn && gestureFor(g, id)
    set('target', '--radius', Math.round(aim.radius) + 'px')
    if (ui.target.dataset.technique !== (motion || '')) ui.target.dataset.technique = motion || ''
    const verb = far ? 'Go closer' : movement(g, motion) || actionName(g, id)
    const cutting = g.hands[0] === 'knife' && g.loc(id) === 'board'
    const burner = id === 'left' || id === 'right'
    const yOff = burner
      ? Math.min(72, Math.max(33, aim.radius + 10))
      : Math.min(127, Math.max(cutting ? 82 : w <= 600 ? 42 : 53, aim.radius * 0.69 + 25))
    // In hands-on mode the interaction key explains a stroke. Only
    // advertise it as a shortcut when it actually performs the action.
    const key = motion && !far ? '' : '<kbd>E</kbd>'
    put('tag', `<b>${targetTitle(g, id)}</b><span>${key}${verb}</span>`)
    ui.target.classList.toggle('suggested', id === guide.target && g.assist)
    ui.target.classList.toggle('landing', aim.landing)
    const wide = ui.tag.offsetWidth
    // A tag above a burner knob can cover the food just as it begins
    // browning. Place it on the oven front whenever there is room.
    const below =
      (burner && aim.y + yOff + 95 < innerHeight) ||
      id === 'chef' ||
      aim.y < yOff + 60 ||
      (aim.y < yOff + 204 && aim.x < 346 && w >= 620)
    set('target', 'transform', 'translate(' + Math.round(aim.x) + 'px,' + Math.round(aim.y) + 'px)')
    set('target', '--line', Math.round(yOff) + 'px')
    set('target', '--tx', Math.round(clamp(aim.x - wide / 2, 8, w - wide - 8) - aim.x) + 'px')
    ui.target.classList.toggle('below', below)
    hide('target', false)
  }
  function frame(guide, active) {
    if (el.hidden) return
    drawMenu()
    if (g.menu) return
    ticket(guide)
    write('clock', clockText(g.timer.remaining))
    const pace = (g.hurry ? 48 : g.pace) + '×'
    if (ui.clock.parentElement.dataset.pace !== pace) ui.clock.parentElement.dataset.pace = pace
    ui.clock.parentElement.classList.toggle('ringing', g.timer.done)
    ui.clock.parentElement.classList.toggle('running', g.timer.running)
    if (g.sound !== values.sound) {
      values.sound = g.sound
      audio.innerHTML = i(g.sound ? 'sound' : 'mute', 21)
      audio.title = (g.sound ? 'Mute' : 'Unmute') + ' (M)'
      audio.setAttribute('aria-label', audio.title)
    }
    write('here', stations[app.currentStation()].name)
    clue(guide, active)
    const show = g.noteTime > 0 && g.notice && (!app.input.busy || g.noteKind === 'warn')
    hide('message', !show)
    if (show) {
      ui.message.className = g.noteKind
      put(
        'message',
        i(g.noteKind === 'warn' ? 'warning' : g.noteKind === 'good' ? 'check' : 'chef', 17) + g.notice,
      )
    }
    const speaking = g.caption && g.caption.until > performance.now()
    hide('caption', !speaking || !!show)
    if (speaking && caption !== g.caption) {
      caption = g.caption
      ui.caption.lastElementChild.lastElementChild.textContent = caption.text
    }
  }
  return { frame }
}
