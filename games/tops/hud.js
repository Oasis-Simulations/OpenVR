import logo from './assets/tops.svg'
import versus from './assets/versus.svg'
import crestUrl from './assets/crests.webp'
import { icon } from './icons.js'
import { modes, difficulties, ripGrade } from './game.js'
import {
  attributes,
  catalog,
  colors,
  metals,
  maxRank,
  upgradeBonus,
  partLabels,
  pieces,
  nameOf,
  clamp,
} from './parts.js'
import { STRIKE_COST, STRIKE_TIME } from './battle.js'

const number = (n) => Math.round(n).toLocaleString('en-US')
const btn = (action, label, content, cls = '', extra = '') =>
  '<button type="button" class="' +
  cls +
  '" data-do="' +
  action +
  '" aria-label="' +
  label +
  '" ' +
  extra +
  '>' +
  content +
  '</button>'
const round = (action, label, glyph) => btn(action, label, icon(glyph), 'round', 'title="' + label + '"')
const primary = (action, text, glyph = 'forward') => btn(action, text, text + icon(glyph), 'primary')
const coin = (n) =>
  '<span class="coins">' + icon('coin') + (typeof n === 'number' ? number(n) : n) + '</span>'
const crest = (i) =>
  '<span class="crest" aria-hidden="true" style="background-position:' +
  ((i % 4) * 100) / 3 +
  '% ' +
  Math.floor(i / 4) * 100 +
  '%"></span>'
const tab = (action, text, active, data = text) =>
  btn(action, text, data, 'option', 'aria-pressed="' + active + '"')

function tag(g, id) {
  return '<span class="tag team' + id + '">' + g.label(id) + '</span>'
}

function score(g, id) {
  if (g.mode === 'solo') return ''
  return (
    '<span class="pips" aria-label="' +
    g.score[id] +
    ' wins">' +
    Array.from({ length: g.target }, (_, i) => '<i class="' + (i < g.score[id] ? 'won' : '') + '"></i>').join(
      '',
    ) +
    '</span>'
  )
}

function sound(g) {
  return round('sound', g.muted ? 'Turn sound on' : 'Mute sound', g.muted ? 'mute' : 'sound')
}

function header(g, vr) {
  const enter = vr ? btn('vr', 'Enter VR', icon('vr') + '<span>Enter VR</span>', 'sub vr') : ''
  const full = document.fullscreenEnabled
    ? round(
        'fullscreen',
        document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen',
        document.fullscreenElement ? 'shrink' : 'fullscreen',
      )
    : ''
  return (
    '<header><div class="logo">' +
    logo +
    '</div>' +
    btn('options', 'Battle options', icon(g.mode) + modes[g.mode] + icon('down'), 'mode') +
    '<nav>' +
    enter +
    round('help', 'How to play', 'help') +
    sound(g) +
    full +
    '</nav></header>'
  )
}

function ready(g, vr) {
  const solo = g.mode === 'solo'
  const label = (id) => {
    const name = nameOf(g.garage.build(id))
    const who = g.label(id)
    return (
      '<div class="pick team' +
      id +
      '">' +
      '<div class="nameplate">' +
      tag(g, id) +
      '<div class="titleRow">' +
      btn('cycle:' + id + ':-1', 'Previous top for ' + who, icon('left'), 'arrow') +
      '<h1>' +
      name +
      '</h1>' +
      btn('cycle:' + id + ':1', 'Next top for ' + who, icon('right'), 'arrow') +
      '</div></div>' +
      btn('warehouse:' + id, 'Customize ' + who, icon('wrench') + 'Customize', 'customize') +
      '</div>'
    )
  }
  const record = g.garage.records
  const rule =
    g.score[0] || g.score[1]
      ? 'Round ' + g.round + ' &nbsp; / &nbsp; ' + g.score.join(' – ')
      : (g.mode === 'cpu' ? difficulties[g.level] + ' &nbsp; · &nbsp; ' : '') + 'First to ' + g.target
  return (
    '<div class="ready' +
    (solo ? ' solo' : '') +
    '">' +
    header(g, vr) +
    label(0) +
    (solo ? '' : '<div class="versus">' + versus + '</div>' + label(1)) +
    '<div class="ready-action">' +
    primary('start', solo ? 'Practice' : 'Battle') +
    '<div class="rules">' +
    (solo
      ? 'Best &nbsp; ' +
        number(record.bestRPM) +
        ' RPM &nbsp; · &nbsp; ' +
        (record.bestTime / 1000).toFixed(1) +
        ' s'
      : rule) +
    '</div></div></div>'
  )
}

function options(g) {
  const choose = (key, items, current) =>
    '<div class="options">' +
    Object.entries(items)
      .map(([i, text]) => tab(key + ':' + i, text, String(current) === i))
      .join('') +
    '</div>'
  const desc = {
    cpu: 'Strike once per round. Hit during the rival’s wind-up to interrupt their attack.',
    local: 'Pass the controller after your pull. Both tops launch together after Player 2 pulls. No strikes.',
    solo: 'Time a solo spin and try to beat your own launch speed.',
  }
  return (
    '<h2>Battle options</h2>' +
    choose('mode', modes, g.mode) +
    '<p>' +
    desc[g.mode] +
    '</p>' +
    (g.mode === 'cpu' ? '<h3>CPU difficulty</h3>' + choose('level', difficulties, g.level) : '') +
    (g.mode !== 'solo'
      ? '<h3>Match length</h3>' + choose('target', { 1: '1 win', 2: '2 wins', 3: '3 wins' }, g.target)
      : '') +
    primary('back', 'Done', 'check')
  )
}

function help() {
  return (
    '<h2>How to play</h2><div class="help">' +
    '<h3>1 &nbsp; Load your top</h3><p>Pick a top with the arrows. Choose <b>Customize</b> to swap parts or spend battle credits in the warehouse.</p>' +
    '<h3>2 &nbsp; Wait for “Rip!”</h3><p><b>Mouse or touch</b> &nbsp; Drag the yellow T-handle back and release. A longer, faster tug adds RPM. Pull at an angle to change your path.</p>' +
    '<p><b>VR</b> &nbsp; Hold a trigger, pull that hand back, then release. The other grip can move the launcher. A short, quick pull is enough.</p>' +
    '<p><b>Gamepad</b> &nbsp; Flick the right stick down or squeeze RT, then release. Use the right stick to aim. Hold A for a timed charge.</p>' +
    '<p><b>Keyboard</b> &nbsp; Hold <kbd>Space</kbd> to charge, use the left or right arrow to aim and release Space to launch.</p>' +
    '<h3>3 &nbsp; Win the round</h3><p>Outspin your rival or knock them through a yellow exit. In VS CPU, time one <b>Strike</b> with a tap, trigger, A or Space. It costs ' +
    STRIKE_COST +
    ' RPM. Connect during the incoming strike warning to cancel their attack.</p>' +
    '<p><b>Esc</b> pauses or goes back. <b>M</b> toggles sound. Parts and credits save in this browser.</p></div>' +
    primary('back', 'Got it', 'check')
  )
}

function dialog(g) {
  const body =
    g.menu === 'options'
      ? options(g)
      : g.menu === 'help'
        ? help()
        : '<h2>Paused</h2><div class="pauseList">' +
          primary('back', 'Resume', 'play') +
          btn('retry', 'Restart round', icon('rotate') + 'Restart round', 'sub') +
          btn('help', 'How to play', icon('help') + 'How to play', 'sub') +
          btn('quit', 'Leave match', icon('back') + 'Leave match', 'sub') +
          '</div>'
  return (
    '<div class="shade"><section role="dialog" aria-label="' +
    g.menu +
    '" aria-modal="true" class="dialog">' +
    round('back', 'Close', 'x') +
    body +
    '</section></div>'
  )
}

function stats(build, base) {
  const original = attributes(base)
  const values = attributes(build)
  return (
    '<div class="stats">' +
    ['attack', 'defense', 'stamina']
      .map((key, i) => {
        const value = values[key]
        const change = value - original[key]
        const diff = change
          ? '<em class="' + (change > 0 ? 'gain' : 'loss') + '">' + (change > 0 ? '+' : '') + change + '</em>'
          : ''
        return (
          '<div><label>' +
          ['Attack', 'Defense', 'Stamina'][i] +
          ' <b>' +
          value +
          diff +
          '</b></label>' +
          '<span><i style="width:' +
          clamp(value / 120) * 100 +
          '%"></i></span></div>'
        )
      })
      .join('') +
    '</div>'
  )
}

function swatches(kit, key, list) {
  return (
    '<h3>' +
    partLabels[key] +
    ' <span>' +
    list[kit[key]].name +
    '</span></h3><div class="swatches">' +
    list
      .map((item, i) =>
        btn(
          'paint:' + key + ':' + i,
          item.name,
          '<span style="--ink:' + item.color + '">' + (kit[key] === i ? icon('check') : '') + '</span>',
          'swatch',
          'aria-pressed="' + (kit[key] === i) + '" title="' + item.name + '"',
        ),
      )
      .join('') +
    '</div>'
  )
}

function warehouse(g) {
  const garage = g.garage
  const { side, part, ranks, kit, cost, spread } = garage.draft
  const build = garage.build(side)
  const paint = part === 'paint'
  let choices = '',
    upgrade = ''
  if (paint) {
    choices =
      '<section class="paint">' +
      swatches(kit, 'color', colors) +
      swatches(kit, 'metal', metals) +
      '<p>Finishes are free and keep your stats unchanged.</p></section>'
  } else {
    const idx = kit[part]
    const list = catalog[part]
    const selected = list[idx]
    const rank = ranks[part][idx]
    const steal = part === 'wheel' && attributes(build).steal
    const costLeft = garage.credits - cost
    const price = garage.price
    const rankUp = rank < maxRank
    const detail = steal
      ? 'Steal ' + (100 * steal).toFixed(1) + '% of rival RPM per clash at the cost of armor.'
      : selected.note
    const increase = upgradeBonus[part]
      .map((n, i) => (n ? '+' + n + ' ' + ['ATK', 'DEF', 'STA'][i] : ''))
      .filter(Boolean)
      .join('  ')
    const bonus = rankUp
      ? '<small>' + (price > costLeft ? 'Need ' + (price - costLeft) + ' more' : increase) + '</small>'
      : ''
    choices =
      '<div class="choices">' +
      list
        .map((item, i) => {
          const mark =
            part === 'core'
              ? crest(i)
              : '<span class="thumbnail" aria-hidden="true" style="background-position:' +
                (100 * i) / 7 +
                '% ' +
                (pieces.indexOf(part) - 1) * 50 +
                '%"></span>'
          return tab(
            'select:' + i,
            item.name,
            idx === i,
            mark + '<strong>' + item.name + '</strong><small>Lv ' + ranks[part][i] + '</small>',
          )
        })
        .join('') +
      '</div><p class="detail">' +
      detail +
      '</p>'
    upgrade = btn(
      'upgrade',
      'Upgrade ' + selected.name,
      icon('up') +
        (rankUp ? 'Upgrade ' + partLabels[part] : 'Max level') +
        bonus +
        (rankUp ? coin(price) : '<span>Lv ' + rank + '</span>'),
      'upgrade',
      rankUp && price <= costLeft ? '' : 'disabled',
    )
  }
  const tabs = [...pieces, 'paint']
    .map((key) => tab('part:' + key, partLabels[key] ?? 'Paint', key === part))
    .join('')
  const name = nameOf(build)
  return (
    '<div class="warehouse team' +
    side +
    '"><header><div class="where">' +
    round('back', 'Cancel changes', 'back') +
    '<h2>Warehouse</h2></div><nav>' +
    coin(garage.credits - cost) +
    sound(g) +
    '</nav></header>' +
    '<div class="displayTitle">' +
    tag(g, side) +
    '<h1>' +
    name +
    '</h1></div>' +
    '<div class="displayBase"><div class="inspect">' +
    round('turn-left', 'Rotate left', 'left') +
    btn(
      'spread',
      spread ? 'Assemble' : 'Explode',
      icon('expand') + (spread ? 'Assemble' : 'Explode'),
      'sub',
    ) +
    round('turn-right', 'Rotate right', 'right') +
    '</div>' +
    stats(build, garage.savedBuild(side)) +
    '</div>' +
    '<section class="bench"><div class="tabs">' +
    tabs +
    '</div>' +
    '<div class="inventory">' +
    choices +
    '</div>' +
    upgrade +
    '<div class="apply">' +
    btn('stock', 'Reset build', icon('rotate') + 'Reset', 'sub') +
    primary('equip', cost ? 'Equip · ' + cost : 'Equip', 'check') +
    '</div></section></div>'
  )
}

function result(g) {
  const { winner, reason } = g.battle.result
  const solo = g.mode === 'solo'
  const match = g.finished
  const side = winner ?? 0
  const title = solo
    ? 'Spin complete'
    : winner === null
      ? 'Draw'
      : g.mode === 'local'
        ? g.label(side) + ' wins'
        : winner === 0
          ? match
            ? 'Victory!'
            : 'Round won'
          : match
            ? 'Defeat'
            : 'Round lost'
  const launch = g.battle.tops[0]
  const scoreline = solo
    ? g.personalBest
      ? 'New best time!'
      : 'Solo spin'
    : reason + ' &nbsp; • &nbsp; ' + g.score.join(' – ')
  const net = launch.stolen - (g.battle.tops[1]?.stolen ?? 0)
  const thief =
    g.mode === 'local' ? (net > 0 ? 'P1 stole' : 'P2 stole') : net > 0 ? 'RPM stolen' : 'CPU stole'
  const datum = (v, label) => '<div><strong>' + v + '</strong><small>' + label + '</small></div>'
  return (
    '<section class="result team' +
    side +
    '"><div class="summary"><span class="result-tag">' +
    scoreline +
    '</span>' +
    '<h1>' +
    title +
    '</h1><div class="prize">' +
    coin('+' + g.award) +
    ' credits</div></div>' +
    '<div class="resultFooter"><div class="metrics">' +
    datum(number(launch.startRPM), g.mode === 'local' ? 'P1 RPM' : 'Launch RPM') +
    (solo ? '' : datum(number(g.battle.tops[1].startRPM), g.mode === 'local' ? 'P2 RPM' : 'CPU RPM')) +
    datum(g.battle.time.toFixed(1) + 's', 'Spin time') +
    (!solo ? datum(g.battle.hits, 'Clashes') : '') +
    (net ? datum('+' + number(Math.abs(net)), thief) : '') +
    '</div>' +
    '<div class="after">' +
    btn('setup', 'Choose tops', icon('back') + '<span>Choose tops</span>', 'sub') +
    primary('start', solo ? 'Spin again' : match ? 'Rematch' : 'Next round') +
    btn('warehouse:0', 'Warehouse', icon('workshop') + '<span>Warehouse</span>', 'sub') +
    '</div></div></section>'
  )
}

function match(g, input) {
  if (g.phase === 'handoff')
    return (
      '<div class="shade"><section class="dialog handoff team1">' +
      tag(g, 1) +
      '<h2>Pass the launcher</h2><p>Player 1’s pull is locked in. Get ready for the countdown. Both tops will drop on your pull.</p>' +
      primary('start', 'Ready') +
      btn('back', 'Back to setup', 'Start over', 'sub') +
      '</section></div>'
    )
  if (g.phase === 'result') return result(g)
  const pulling = !!g.pull
  const placing = ['countdown', 'armed'].includes(g.phase)
  const board = (id) => {
    const top = g.garage.build(id)
    return (
      '<div class="board team' +
      id +
      '">' +
      crest(top.core) +
      '<div><div class="who">' +
      '<strong>' +
      nameOf(top) +
      '</strong>' +
      score(g, id) +
      '</div>' +
      '<div class="meter"><i id="bar' +
      id +
      '"></i></div><div class="digits">' +
      g.label(id) +
      ' &nbsp; <span id="rpm' +
      id +
      '">—</span> RPM</div></div>' +
      (id === 1 && g.warning
        ? '<div class="threat" role="status">' + icon('power') + 'Incoming strike</div>'
        : '') +
      '</div>'
    )
  }
  const hint =
    input === 'gamepad'
      ? 'Flick the right stick down or squeeze RT, then release'
      : input === 'touch'
        ? 'Pull back fast and release'
        : 'Drag the handle back or hold <kbd>Space</kbd>'
  const cue =
    g.phase === 'countdown' && g.count
      ? '<div class="call" role="status">' + g.count + '</div>'
      : g.phase === 'armed' && !pulling
        ? '<div class="call rip" role="status">Rip!</div>' +
          btn('pull', 'Pull the ripcord', '<i></i><i></i>', 'target')
        : ''
  const tip = placing
    ? '<div class="launch-prompt team' +
      g.turn +
      '">' +
      (g.mode === 'local' ? tag(g, g.turn) : '') +
      (pulling
        ? '<div class="charge"><b id="power">0</b> RPM<div class="meter"><i id="fill"></i></div></div>Release to launch'
        : g.phase === 'armed'
          ? hint
          : 'Wait for “Rip!”') +
      '</div>'
    : ''
  const fight = g.phase === 'battle'
  const counter = fight && g.battle.time - g.battle.counterAt < 0.15
  const grade =
    fight && (g.battle.time < 0.09 || counter)
      ? '<div class="grade team' +
        g.turn +
        '" role="status">' +
        (counter ? 'Counter!' : ripGrade(g.launches[g.turn].power)) +
        '</div>'
      : ''
  const action = g.warning && g.battle.canStrike(0) ? 'Counter' : 'Strike'
  const strike =
    fight && g.mode === 'cpu'
      ? '<div class="battle-action">' +
        btn('strike', action, icon('power') + '<span>' + action + '</span><small></small>', 'strike') +
        '</div>'
      : ''
  return (
    '<div class="match">' +
    board(0) +
    (g.mode === 'solo' ? '' : board(1)) +
    '<div class="hud-controls">' +
    (g.phase !== 'settle' ? round('back', 'Pause', 'pause') : '') +
    '<span id="elapsed"></span></div>' +
    cue +
    tip +
    strike +
    grade +
    '</div>'
  )
}

export function createHUD(g, dispatch) {
  const hud = document.getElementById('hud'),
    toast = document.getElementById('notice')
  hud.style.setProperty('--crests', 'url(' + crestUrl + ')')
  let lastPart,
    vr = false,
    input = 'pointer',
    revision = -1,
    timeout,
    focused
  const el = (id) => document.getElementById(id)
  function notice(message, ms = 2100) {
    clearTimeout(timeout)
    toast.textContent = message
    toast.hidden = false
    timeout = setTimeout(() => (toast.hidden = true), ms)
  }
  hud.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-do]')
    if (btn && btn.dataset.do !== 'pull') dispatch(btn.dataset.do)
    if (e.target.classList.contains('shade') && g.menu) dispatch('back')
  })
  function refresh() {
    revision = -1
  }
  const buttons = () => [...hud.querySelectorAll('button:not(:disabled)')].filter((b) => !!b.offsetWidth)
  function focus(button) {
    focused?.classList.remove('focused')
    focused = button
    if (button) {
      button.classList.add('focused')
      button.focus({ preventScroll: true })
      button.scrollIntoView({ block: 'nearest' })
    }
  }
  // Spatial navigation follows the visible button arrangement on either
  // side of the matchup and in the reflowed mobile workbench.
  function navigate(dx, dy) {
    const list = buttons()
    if (!list.length) return
    if (!list.includes(focused)) {
      focus(list.find((b) => b.classList.contains('primary')) ?? list[0])
      return
    }
    const rect = focused.getBoundingClientRect()
    let best = Infinity,
      next
    for (const button of list) {
      const box = button.getBoundingClientRect()
      const x = box.x + box.width / 2 - rect.x - rect.width / 2
      const y = box.y + box.height / 2 - rect.y - rect.height / 2
      const forward = x * dx + y * dy,
        across = Math.abs(x * dy - y * dx)
      const d = Math.hypot(x, y) + across * 0.9 + (across * across) / Math.max(forward, 1)
      if (forward > 2 && d < best) {
        best = d
        next = button
      }
    }
    if (next) focus(next)
  }
  function tab(reverse) {
    const list = buttons()
    if (!list.length) return
    const index = list.indexOf(focused)
    focus(
      list[
        index === -1
          ? reverse
            ? list.length - 1
            : 0
          : (index + (reverse ? -1 : 1) + list.length) % list.length
      ],
    )
  }
  function placeHandle(point) {
    const handle = hud.querySelector('.target')
    if (handle) {
      handle.style.left = point.x + 'px'
      handle.style.top = point.y + 'px'
    }
  }
  function update(immersive) {
    if (hud.hidden !== immersive) {
      hud.hidden = immersive
      refresh()
    }
    if (revision !== g.revision) {
      document.body.dataset.phase = g.phase
      document.body.dataset.menu = g.menu ?? ''
      document.body.dataset.turn = g.turn
      document.body.dataset.input = immersive ? 'vr' : input
      const previous = focused?.dataset.do
      revision = g.revision
      const html =
        g.menu === 'warehouse'
          ? warehouse(g)
          : g.menu
            ? dialog(g)
            : g.phase === 'ready'
              ? ready(g, vr)
              : match(g, input)
      const scroll = hud.querySelector('.inventory')?.scrollTop
      hud.innerHTML = html
      if (scroll && lastPart && g.garage.draft?.part === lastPart)
        hud.querySelector('.inventory').scrollTop = scroll
      lastPart = g.garage.draft?.part
      const next = buttons().find((b) => b.dataset.do === previous)
      if (!immersive && (input === 'gamepad' || previous || g.menu)) {
        const target = next ?? hud.querySelector('.primary') ?? buttons()[0]
        if (input === 'gamepad' || previous) focus(target)
        else target?.focus({ preventScroll: true })
      }
    }
    if (g.menu || immersive || ['ready', 'result', 'handoff'].includes(g.phase)) return
    if (g.pull) {
      el('power').textContent = number(g.rpm)
      el('fill').classList.toggle('max', g.power > 0.94)
      el('fill').style.width = g.power * 100 + '%'
    }
    if (!g.battle) return
    const b = g.battle
    for (const p of b.tops) {
      el('rpm' + p.id).textContent = number(p.rpm)
      el('bar' + p.id).style.width = (100 * p.rpm) / p.stats.maxRPM + '%'
    }
    el('elapsed').textContent = b.time.toFixed(1) + ' s'
    const strike = hud.querySelector('.strike')
    if (strike) {
      const charged = b.canStrike(0)
      if (strike.disabled === charged) strike.disabled = !charged
      strike.classList.toggle('lit', charged)
      strike.querySelector('small').textContent = b.tops[0].used
        ? 'Used'
        : b.time < STRIKE_TIME
          ? (STRIKE_TIME - b.time).toFixed(1) + 's'
          : !b.canStrike(0)
            ? 'Low spin'
            : '−' + STRIKE_COST + ' RPM'
    }
  }
  document.addEventListener('fullscreenchange', refresh)
  return {
    update,
    notice,
    navigate,
    tab,
    placeHandle,
    setVR(available) {
      vr = available
      refresh()
    },
    setInput(mode) {
      if (mode !== input) {
        input = mode
        if (mode !== 'gamepad' && mode !== 'keyboard') focus(null)
        document.body.dataset.input = mode
        if (mode === 'gamepad' || (g.phase === 'armed' && !g.pull)) refresh()
      }
    },
    activate() {
      if (focused?.isConnected && !focused.disabled) dispatch(focused.dataset.do)
      else if (!g.menu && ['ready', 'handoff', 'result'].includes(g.phase)) dispatch('start')
      else if (g.menu) dispatch(g.menu === 'warehouse' ? 'equip' : 'back')
    },
  }
}
