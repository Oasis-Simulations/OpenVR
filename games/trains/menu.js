import { CARS, COLORS, HORNS, HOURS, PATTERNS, ROUTES, TRAINS, WEATHERS } from './options.js'
import { h } from './hud.js'
import { KEYS } from './input.js'
import { liveryFor } from './catalog.js'
import { art } from './thumbs.js'
import { clock, time } from './util.js'

const TABS = [['train', 'Train'], ['paint', 'Paint'], ['journey', 'Journey'], ['settings', 'Settings']]
const PARTS = [['body', 'Body'], ['roof', 'Roof'], ['band', 'Band'], ['line', 'Stripe']]
const num = (v) => Math.round(v).toLocaleString('en-US')

/** Garage, pause and results. All plain DOM over the live scene. */
export function createMenu(app, enterVR) {
  const root = document.getElementById('menu'), { profile } = app
  let tab = 'train', part = 'body', done = null, vr = { ok: false, note: '' }
  const change = (fn, how = 'dress') => {
    fn()
    app.save()
    app.sound.ready && app.sound.click('switch')
    if (how === 'dress') app.dress()
    else if (how === 'air') app.setAir()
    else if (how === 'route') app.emit('reload')
    render()
  }
  const build = (patch) => change(() => (profile.builds[app.train.id] = { ...profile.builds[app.train.id], ...patch }))
  const pressed = (on) => ({ 'aria-pressed': String(!!on) })
  const chips = (label, list, value, pick) => h('fieldset', { class: 'chips' }, h('legend', {}, label), h('div', {}, list.map(([id, name]) => h('button', { type: 'button', 'data-pick': label + ':' + id, ...pressed(id === value), onclick: () => pick(id) }, name))))
  const toggle = (label, note, key, after) => h('label', { class: 'switch' }, h('span', {}, h('b', {}, label), note && h('small', {}, note)), h('input', { type: 'checkbox', checked: profile.settings[key], 'data-setting': key, onchange: (e) => ((profile.settings[key] = e.target.checked), app.save(), after?.()) }))

  function trainTab() {
    const t = app.train, b = app.build
    const mixed = t.mixed ? [['mixed', 'Mixed freight']] : [], most = t.freight ? 24 : t.unitTrain ? 11 : 12
    return [
      h('h1', {}, t.name),
      h('p', { class: 'kind' }, `${t.type}, ${t.region}, ${t.year}. Built around the ${t.based}.`),
      h('p', {}, t.blurb),
      h('dl', { class: 'facts' }, [
        ['Top speed', Math.round(t.units === 'mph' ? t.vmax / 1.609 : t.vmax) + ' ' + t.units],
        ['Power', num(t.power * (t.both && !t.unitTrain ? 2 : 1)) + ' kW'],
        ['Pull', num(t.force) + ' kN'],
        ['Weight', num(t.mass) + ' t'],
      ].map(([a, c]) => h('div', {}, h('dt', {}, a), h('dd', {}, c)))),
      t.cars.length + mixed.length > 1 && chips('Cars', [...mixed, ...t.cars.map((id) => [id, CARS[id].name])], b.car, (car) => build({ car })),
      h('div', { class: 'count' }, h('span', {}, 'Length'), h('button', { type: 'button', 'aria-label': 'Remove a car', disabled: b.count <= (t.unitTrain ? 1 : 0), onclick: () => build({ count: b.count - 1 }) }, '−'), h('output', {}, b.count + (b.count === 1 ? ' car' : ' cars')), h('button', { type: 'button', 'aria-label': 'Add a car', disabled: b.count >= most, onclick: () => build({ count: b.count + 1 }) }, '+')),
    ]
  }
  function paintTab() {
    const t = app.train, b = app.build, now = liveryFor(t, b)
    return [
      h('h2', {}, 'Paint and details'),
      h('fieldset', { class: 'liveries' }, h('legend', {}, 'Livery'), h('div', {}, t.liveries.map((l, i) => h('button', { type: 'button', 'data-pick': 'livery:' + i, ...pressed(b.livery === i && !b.body && !b.band && !b.roof && !b.line && !b.pattern), onclick: () => build({ livery: i, body: null, roof: null, band: null, line: null, pattern: null }) }, h('i', { style: `background:linear-gradient(${l.roof} 0 24%,${l.body} 24% 62%,${l.band} 62% 80%,${l.line} 80% 87%,${l.under} 87%)` }), l.name)))),
      chips('Color', PARTS, part, (id) => ((part = id), render())),
      h('div', { class: 'swatches', role: 'group', 'aria-label': 'Color for ' + part }, COLORS.map((c) => h('button', { type: 'button', 'data-color': c, 'aria-label': c, ...pressed(now[part] === c), style: 'background:' + c, onclick: () => build({ [part]: c }) }))),
      t.traction !== 'steam' && chips('Pattern', PATTERNS, now.pattern, (pattern) => build({ pattern })),
      h('div', { class: 'pair' },
        h('label', {}, h('span', {}, 'Number'), h('input', { type: 'text', inputMode: 'numeric', maxLength: 5, value: String(now.number), 'data-field': 'number', onchange: (e) => build({ number: Number(e.target.value.replace(/\D/g, '')) || 0 }) })),
        h('label', {}, h('span', {}, 'Name'), h('input', { type: 'text', maxLength: 18, value: b.name, placeholder: 'MAINLINE', 'data-field': 'name', onchange: (e) => build({ name: e.target.value.trim().toUpperCase() }) }))),
      h('label', { class: 'range' }, h('span', {}, 'Weathering'), h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: b.wear, 'data-field': 'wear', onchange: (e) => build({ wear: Number(e.target.value) }) })),
      chips(t.traction === 'steam' ? 'Whistle' : 'Horn', HORNS, b.horn, (horn) => {
        build({ horn })
        app.sound.start()
        app.sound.train(app.train, horn)
        app.sound.hush(false)
        app.sound.horn(true)
        setTimeout(() => app.sound.horn(false), 900)
      }),
      h('button', { type: 'button', class: 'plain', onclick: () => change(() => delete profile.builds[t.id]) }, 'Restore factory finish'),
    ]
  }
  function journeyTab() {
    const route = ROUTES.find((r) => r.id === profile.route), units = app.train.units
    return [
      h('h2', {}, 'Where to?'),
      h('div', { class: 'routes', role: 'group', 'aria-label': 'Line' }, ROUTES.map((r) => {
        const best = profile.records[r.id + '/' + app.train.id]
        return h('button', { type: 'button', 'data-route': r.id, ...pressed(r.id === profile.route), onclick: () => r.id !== profile.route && change(() => ((profile.route = r.id), (profile.leg = 0)), 'route') },
          art['route-' + r.id] ? h('img', { src: art['route-' + r.id], alt: '' }) : null,
          h('b', {}, r.name), h('span', {}, `${r.region}, ${units === 'mph' ? Math.round(r.length / 1609) + ' miles' : Math.round(r.length / 1000) + ' km'}`), best && h('em', { class: best.medal.toLowerCase() }, best.medal + ' ' + best.total))
      })),
      h('p', {}, route.blurb),
      chips('Start from', route.stations.slice(0, -1).map((s, i) => [i, s.name]), profile.leg, (leg) => change(() => (profile.leg = leg), 'route')),
      chips('Time of day', HOURS.map((x) => [x.id, x.name]), profile.hour, (hour) => change(() => (profile.hour = hour), 'air')),
      chips('Weather', WEATHERS.map((x) => [x.id, x.name]), profile.weather, (weather) => change(() => (profile.weather = weather), 'air')),
      chips('Driving', [['service', 'Timetable'], ['free', 'Free drive']], profile.mode, (mode) => change(() => (profile.mode = mode))),
    ]
  }
  function settingsTab() {
    const s = profile.settings
    return [
      h('h2', {}, 'Settings'),
      h('label', { class: 'range' }, h('span', {}, 'Volume'), h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: s.volume, 'data-field': 'volume', oninput: (e) => ((s.volume = Number(e.target.value)), app.sound.setVolume(s.volume), app.save()) })),
      chips('Graphics', [['auto', 'Automatic'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], s.quality, (q) => (app.setTier(q) ? app.emit('reload') : 0, render())),
      toggle('Easy start', 'Releases the brakes and sets the reverser when you apply power.', 'assist'),
      toggle('Hints', 'Shows the next useful control.', 'hints'),
      toggle('Automatic fireman', 'Keeps the fire and water going on steam engines.', 'fireman'),
      toggle('Train protection', 'Brakes for overspeed and a missed alerter.', 'safety'),
      toggle('Oncoming trains', '', 'traffic'),
      toggle('Driving display', '', 'hud'),
      toggle('Cab sway', '', 'shake'),
      h('details', {}, h('summary', {}, 'Keyboard controls'), h('dl', { class: 'keys' }, KEYS.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))))),
      h('details', {}, h('summary', {}, 'VR controls'), h('dl', { class: 'keys' }, [['Grip', 'Hold a lever, wheel or cord and move it'], ['Trigger or touch', 'Press buttons and switches'], ['Right stick', 'Up for power, down for brake. Left or right to turn'], ['Left stick', 'Walk inside'], ['A', 'Horn'], ['B', 'Doors'], ['X', 'Menu tablet'], ['Y', 'Change view']].map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))))),
    ]
  }
  const pages = { train: trainTab, paint: paintTab, journey: journeyTab, settings: settingsTab }
  const home = () => document.documentElement.dataset.home === '/' && h('a', { class: 'home', href: '/' }, 'Back to simulations')
  const vrButton = () => h('button', { type: 'button', class: 'vr', 'data-do': 'vr', disabled: !vr.ok, title: vr.note, onclick: () => (app.sound.start(), enterVR()) }, 'Enter VR')

  function garage() {
    const strip = h('div', { class: 'fleet', role: 'group', 'aria-label': 'Trains' }, TRAINS.map((t) => h('button', { type: 'button', 'data-train': t.id, ...pressed(t.id === profile.train), onclick: () => change(() => (profile.train = t.id)) }, art[t.id] ? h('img', { src: art[t.id], alt: '' }) : null, h('span', {}, t.name))))
    return [
      h('header', {}, h('div', { class: 'brand' }, h('strong', {}, 'Mainline'), h('span', {}, 'Train simulator')), h('div', {}, home(), vr.note && h('small', {}, vr.note), vrButton())),
      h('aside', { class: 'sheet' }, h('nav', { role: 'group', 'aria-label': 'Garage' }, TABS.map(([id, name]) => h('button', { type: 'button', 'data-tab': id, ...pressed(id === tab), onclick: () => ((tab = id), render(true)) }, name))), h('div', { class: 'page', 'data-page': tab }, pages[tab]())),
      h('footer', {}, strip, h('button', { type: 'button', class: 'go', 'data-do': 'drive', onclick: () => app.drive() }, h('b', {}, 'Drive'), h('span', {}, ROUTES.find((r) => r.id === profile.route).name))),
    ]
  }
  function pause() {
    return h('section', { class: 'card', role: 'dialog', 'aria-label': 'Paused' }, h('h2', {}, 'Paused'), h('p', {}, app.service.task().title),
      h('div', { class: 'stack' },
        h('button', { type: 'button', class: 'main', 'data-do': 'resume', onclick: () => app.pause(false) }, 'Resume'),
        vr.ok && vrButton(),
        h('button', { type: 'button', 'data-do': 'restart', onclick: () => app.drive() }, 'Restart this run'),
        h('button', { type: 'button', 'data-do': 'yard', onclick: () => app.yard() }, 'Back to the yard'),
        home()),
      ...settingsTab().slice(1))
  }
  function results() {
    const d = done, late = (s) => (Math.abs(s) < 15 ? 'On time' : time(Math.abs(s)) + (s > 0 ? ' late' : ' early'))
    const text = { arrived: 'Journey complete', spad: 'Signal passed at danger', line: 'End of the line', missed: 'Station overrun' }[d.reason]
    return h('section', { class: 'card result', role: 'dialog', 'aria-label': text }, h('h2', {}, text),
      h('div', { class: 'score ' + (d.medal ?? '').toLowerCase() }, h('b', {}, d.total), h('span', {}, d.medal ? d.medal + ' medal' : 'No medal this time')),
      d.stops.length ? h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Station'), h('th', {}, 'Stop'), h('th', {}, 'Time'))), h('tbody', {}, d.stops.map((s) => h('tr', {}, h('td', {}, s.name), h('td', {}, s.missed ? 'Missed' : s.pass ? 'Passed' : Math.abs(s.error).toFixed(1) + ' m'), h('td', {}, s.missed ? '' : late(s.late)))))) : null,
      h('p', { class: 'cost' }, [['speeding', d.speeding], ['rough handling', d.comfort], ['safety', d.penalties]].filter((q) => q[1]).map(([a, n]) => `−${n} for ${a}`).join(', ') || 'No penalties.'),
      h('div', { class: 'stack row' }, h('button', { type: 'button', class: 'main', 'data-do': 'again', onclick: () => app.drive() }, 'Drive again'), h('button', { type: 'button', 'data-do': 'yard', onclick: () => app.yard() }, 'Back to the yard')))
  }
  function render(top) {
    const old = root.querySelector('.page, .card'), scroll = top ? 0 : old?.scrollTop ?? 0, side = root.querySelector('.fleet')?.scrollLeft
    const focus = document.activeElement && root.contains(document.activeElement) ? [...document.activeElement.attributes].filter((a) => a.name.startsWith('data-')).map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join('') : ''
    root.className = app.mode
    root.hidden = app.mode === 'drive' || app.mode === 'load' || app.xr
    if (root.hidden) return root.replaceChildren()
    const next = app.mode === 'menu' ? garage() : app.mode === 'pause' ? pause() : results()
    root.replaceChildren(...[next].flat())
    const now = root.querySelector('.page, .card')
    if (now) now.scrollTop = scroll
    const strip = root.querySelector('.fleet')
    if (strip) side != null ? (strip.scrollLeft = side) : strip.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' })
    if (focus) root.querySelector(focus)?.focus({ preventScroll: true })
  }
  app.on('mode', (m, d) => {
    if (d) done = d
    render(true)
    if (m === 'pause' || m === 'result') root.querySelector('.main')?.focus()
    if (m === 'drive') app.canvas.focus()
  })
  return { render, setVR: (next) => ((vr = next), render()) }
}
export { clock }
