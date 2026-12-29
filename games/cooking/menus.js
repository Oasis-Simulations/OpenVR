import caprese from './assets/caprese.webp'
import eggs from './assets/eggs.webp'
import soup from './assets/soup.webp'
import steak from './assets/steak.webp'
import salmon from './assets/salmon.webp'
import lucia from './assets/lucia.webp'
import { icon as i } from './icons.js'
import { RECIPES, clockText, clockLabel, safetyPages } from './recipes.js'
import { stationOrder, stations, homeOf } from './layout.js'
import { toggleOptions } from './controls.js'

export const art = { caprese, eggs, soup, steak, salmon, lucia }
export const number = (n) => ('0' + n).slice(-2)
export const button = (action, content, title = '', cls = '') =>
  `<button type="button" data-do="${action}" class="${cls}" ${title ? 'title="' + title + '" aria-label="' + title + '"' : ''}>${content}</button>`
export const headShot = `<span class="portrait"><img src="${lucia}" alt=""></span>`
export const picture = (id, cls = 'photo') => `<img class="${cls}" src="${art[id]}" alt="">`
export const stars = (n) =>
  `<span class="stars" aria-label="${n} of 3 stars">${[1, 2, 3].map((m) => `<span class="${n >= m ? 'won' : ''}">${i('star', 23)}</span>`).join('')}</span>`
const close = () => button('back', i('close', 18), 'Close', 'close')
const line = (url, icon, title) => button(url, i(icon) + title + i('right', 16), '', 'menuLine')
export function ingredientRow(g, recipe, id) {
  const status = recipe === g.recipe && !g.completed ? g.ingredient(id) : {}
  const location = status.label || stations[status.station || homeOf(id)].name
  return { ...status, location }
}
function ingredients(g, recipe) {
  return (
    '<ul class="ingredients">' +
    recipe.ingredients
      .map(([id, quantity]) => {
        const { station, used, location } = ingredientRow(g, recipe, id)
        const tag = station
          ? button('locate:' + id, i('pin', 13) + location, 'Find ' + quantity + ' at ' + location, 'where')
          : '<small>' + location + '</small>'
        return '<li class="' + (used ? 'added' : '') + '"><span>' + quantity + '</span>' + tag + '</li>'
      })
      .join('') +
    '</ul>'
  )
}
function book(g, app) {
  const r = RECIPES[app.selected],
    same = g.index === app.selected && !g.completed
  const menu = RECIPES.map((v, k) => {
    const n = g.records[v.id]
    return button(
      'select:' + k,
      picture(v.id) +
        `<span><small>${number(k + 1)} / ${v.level}</small><strong>${v.title}</strong><span class="shortTitle">${['Salad', 'Eggs', 'Soup', 'Steak', 'Salmon'][k]}</span></span>` +
        (n ? i('check', 17) : ''),
      v.title,
      'recipeOption ' + (app.selected === k ? 'chosen' : ''),
    )
  }).join('')
  const content =
    app.section === 0
      ? ingredients(g, r)
      : app.section === 1
        ? '<ol class="method">' +
          r.chapters
            .map(
              ([title, lesson], idx) =>
                `<li class="${same && g.guide().step === idx ? 'current' : ''}"><b>${title}</b><p>${lesson}</p></li>`,
            )
            .join('') +
          '</ol>'
        : '<section class="safety">' +
          safetyPages.map(([name, body]) => '<b>' + name + '</b><p>' + body + '</p>').join('') +
          '</section>'
  return `<div class="shelf"><h2>${i('book', 26)} Recipe book</h2><div class="options">${menu}</div></div>
    <div class="bookDetail">
      <div class="bookTitle"><div><small class="eyebrow">Lesson ${number(app.selected + 1)} &nbsp; / &nbsp; ${r.level}</small><h2>${r.title}</h2><p>${r.skill}</p><span class="bookStats">${i('clock', 16)} ${r.time}${g.records[r.id] ? ' &nbsp; · &nbsp; Best ' + g.records[r.id] + '/100' : ''}</span></div>${picture(r.id)}</div>
      <div class="bookTabs">${['Ingredients', 'Method', 'Food safety'].map((v, k) => button('page:' + k, v, '', app.section === k ? 'chosen' : '')).join('')}</div>
      <div class="pageScroll" tabindex="0">${content}</div>
      <footer>${same ? button('confirm', i('reset', 17) + ' Restart', '', 'ghost') : ''}
      ${button(same ? 'resume' : 'start', (same ? 'Resume cooking' : 'Start lesson') + i('link'), '', 'primary')}</footer></div>${close()}`
}
function timer(g) {
  const running = g.timer.running,
    active = g.timer.remaining > 0
  const pair = (n, caption, d) =>
    `<div class="digits">${button('time:' + d, i('up'), 'Add ' + caption)}<b>${n}</b>${button('time:-' + d, i('down'), 'Remove ' + caption)}<small>${caption}</small></div>`
  const [m, s] = clockText(g.timerEdit).split(':')
  const preset = g.timerPreset()
  const choices = Array.from(new Set([60, 180, 300, preset, 720])).sort((a, b) => a - b)
  return `${close()}<h2>${i('timer', 25)} Kitchen timer</h2><div class="clockSpeed"><span>Kitchen clock</span>${button('pace', clockLabel(g.clockRate) + i('reset', 15), 'Cycle kitchen clock speed')}</div><p>Menus pause the timer and cooking.</p>
    <div class="timeControls">${pair(m, 'Minutes', 60)}<b>:</b>${pair(s, 'Seconds', 1)}</div>
    <div class="presets">${choices.map((n) => button('preset:' + n, clockText(n), '', g.timerEdit === n ? 'chosen' : '')).join('')}</div>
    <footer>${active || g.timer.done ? button('clear', 'Clear', '', 'ghost') : ''}${active ? button('toggleTime', running ? 'Pause' : 'Resume', '', 'ghost') : ''}${button('run', i('play', 16) + (active ? 'Set timer' : 'Start timer'), '', 'primary')}</footer>`
}
const descriptions = {
  prep: 'Produce, cutting board, seasonings and plates',
  sink: 'Running water and hand soap',
  fridge: 'Dairy, eggs, herbs, meat and fish',
  stove: 'Skillet, stockpot and utensils',
  oven: 'Baking tray, mitt and oven controls',
  pass: 'Serving counter and Chef Lucia',
}
function map(g, app) {
  const active = app.currentStation(),
    goal = g.guide().station
  return `${close()}<h2>${i('pin', 24)} Kitchen stations</h2><p>Move between work areas. You’ll keep what you’re holding.</p><div class="areas">${stationOrder
    .map((name, k) =>
      button(
        'go:' + name,
        `<kbd>${k + 1}</kbd><span><b>${stations[name].name}</b>${active === name ? '<em>Here</em>' : ''}<small>${descriptions[name]}</small></span>` +
          (name === goal && g.assist ? i('target') : i('right', 16)),
        '',
        name === goal && g.assist ? 'chosen' : '',
      ),
    )
    .join('')}</div>`
}
const hints = [
  [
    'Move & look',
    'Walk with WASD or the touch stick. Drag to look around. The mouse wheel zooms. Use the arrow keys for fine adjustments.',
  ],
  [
    'Travel',
    'Use 1–6 or tap the station name to move. Space finds your next station. During a wait, Space speeds up the kitchen clock.',
  ],
  [
    'Pick up & place',
    'Click or tap an item, then its destination. You can also drag between them. E uses the highlighted object. Q or a right click puts it back.',
  ],
  [
    'Knife & utensils',
    'Swipe down through the food. Stir in circles, sweep butter from the rim to the center, swipe up to flip or hold to pour. Hands-on cooking is on by default. To use a tap or E for each action, turn it off in Pause.',
  ],
  [
    'Turn & carry',
    'Twist two fingers on a dish or drag its rim. You can also use Z and X or Shift + wheel. Pick up a plate or mixing bowl first, then grab a tool to work with your free hand.',
  ],
  [
    'Heat & time',
    'Drag or twist a dial for finer control. Tap to cycle, or tap once when told to turn off. T opens the timer and clock speed. An alarm reminds you to check the food. The heat stays on.',
  ],
  [
    'Recipe & settings',
    'Tab opens the recipe book. H shows controls. Esc pauses or goes back. M mutes all sound. F toggles fullscreen.',
  ],
]
const headsetHints = [
  [
    'Get comfortable',
    'Clear your play space. Use only your controllers. No real blades, heat or food are needed. Enable seated height in Settings if you’re sitting.',
  ],
  [
    'Move & turn',
    'Walk with the left stick. Flick the right stick to snap-turn. Press A to travel to the next object, or point at a distant object and pull the trigger.',
  ],
  [
    'Reach & grip',
    'Hold Grip near an item to carry it. Release over a work surface to put it down. Return it with X. Either hand can use tools.',
  ],
  [
    'Use a tool',
    'Lift and lower the blade, move the whisk in circles, tilt a bottle over the food or twist your wrist to turn the steak. Press the garlic flat for steak. Keep the ladle level until you reach the bowl. With Hands-on cooking off, the trigger can do a single action.',
  ],
  [
    'Menus',
    'Point and pull the trigger to select. B opens or closes the menu. The menu includes recipes, timer, station travel and settings.',
  ],
]
function help(app, vr = false) {
  const status = !isSecureContext
    ? 'Open the game over HTTPS or localhost in a WebXR browser.'
    : app.vr.error ||
      'Use a WebXR browser with an immersive VR headset and tracked controllers. You can keep cooking on this screen.'
  return `${close()}<h2>${i(vr ? 'vr' : 'help', 25)} ${vr ? 'Play in VR' : 'Kitchen controls'}</h2>
  <div class="pageScroll" tabindex="0">${vr ? '<p class="status">' + status + '</p>' : ''}${(vr ? headsetHints : hints).map(([title, text]) => `<article><b>${title}</b><p>${text}</p></article>`).join('')}</div>
  <footer>${button(vr ? 'help' : 'vrHelp', i(vr ? 'mouse' : 'vr') + (vr ? 'Desktop & touch' : 'VR controls'), '', 'ghost')}${button('back', 'Got it' + i('check', 17), '', 'primary')}</footer>`
}
function settings(g) {
  return `${close()}<h2>${i('settings', 24)} Settings</h2><div class="clockSpeed"><span>Kitchen clock</span>${button('pace', clockLabel(g.clockRate) + i('reset', 15), 'Cycle kitchen clock speed')}</div><div class="settingsList">${toggleOptions.map(([id, title, text]) => button('toggle:' + id, `<span><b>${title}</b><small>${text}</small></span><span role="switch" aria-checked="${g[id]}" class="switch ${g[id] ? 'on' : ''}"></span>`)).join('')}</div><footer>${document.fullscreenEnabled ? button('full', i('fullscreen', 17) + (document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen'), '', 'ghost') : ''}${button('back', 'Done', '', 'primary')}</footer>`
}
function pause(g) {
  const home =
    document.documentElement.dataset.home === '/'
      ? `<a class="menuLine" href="/">${i('return')}Back to simulations${i('right', 16)}</a>`
      : ''
  return `${close()}<div class="pauseHero">${picture(g.id)}<small class="eyebrow">${g.recipe.title}</small><h2>Kitchen paused</h2></div>
    ${button('resume', i('play', 16) + ' Resume cooking', '', 'primary')}
    ${line('toggle:handsOn', 'hand', 'Hands-on cooking · ' + (g.handsOn ? 'On' : 'Off'))}
    ${line('book', 'book', 'Recipe book')}${line('help', 'help', 'Controls')}${line('settings', 'settings', 'Settings')}${line('vr', 'vr', 'Enter VR')}${line('confirm', 'reset', 'Restart lesson')}${home}`
}
function result(g, app) {
  const r = g.completed
  if (r.failed)
    return (
      '<small class="eyebrow">Lesson ' +
      number(g.index + 1) +
      ' · ' +
      g.recipe.title +
      '</small><h2>Batch discarded</h2><div class="rating">' +
      stars(0) +
      '<strong>0<span> / 100</span></strong></div><div class="review">' +
      headShot +
      '<div><b>Chef Lucia</b><p>' +
      r.suggestions[0].text +
      '</p></div></div><footer>' +
      button('book', i('book', 17) + ' Recipes', '', 'ghost') +
      button('retry', i('reset', 17) + ' Try again', '', 'primary') +
      '</footer>'
    )
  const comments = r.suggestions.length
    ? r.suggestions.map((s) => s.text).join(' ')
    : [
        'The alternating slices give every bite a little cheese and tomato. Salting at the end keeps the plate fresh.',
        'Gentle folds and low heat made the curds tender. There’s no runny egg left.',
        'You softened the aromatics, simmered the tomatoes and saved the basil for the end.',
        'You built a crust, checked the center and allowed the steak to rest before serving.',
        'You kept the raw fish separate, checked the center and served it with the asparagus.',
      ][g.index]
  const photo = app.photo
    ? button(
        'inspect',
        '<span class="platePhoto"></span>' + i('fullscreen', 17),
        'View your plate',
        'plateButton',
      )
    : picture(g.id)
  return `${photo}<small class="eyebrow">Lesson ${number(g.index + 1)} complete</small><h2>${g.recipe.title}</h2>
   <div class="rating">${stars(r.stars)}<strong>${r.score}<span> / 100</span></strong></div>
   <div class="review">${headShot}<div><b>Chef Lucia</b><p>${comments}</p></div></div>
   <footer>${button('retry', i('reset', 17) + ' Retry', '', 'ghost')}${button('book', i('book', 17) + ' Recipes', '', 'ghost')}${g.index === RECIPES.length - 1 ? button('next', 'First lesson' + i('link'), '', 'primary') : button('next', 'Next lesson' + i('link'), '', 'primary')}</footer>`
}
export function menu(g, app) {
  switch (g.menu) {
    case 'book':
      return book(g, app)
    case 'timer':
      return timer(g)
    case 'stations':
      return map(g, app)
    case 'help':
      return help(app)
    case 'vrHelp':
      return help(app, true)
    case 'settings':
      return settings(g)
    case 'pause':
      return pause(g)
    case 'result':
      return result(g, app)
    case 'inspect':
      return `${close()}<small class="eyebrow">Your plate · Drag to turn</small><h2>${g.recipe.title}</h2><div class="platePhoto"></div><footer>${button('savePhoto', 'Save photo', '', 'ghost')}${button('back', 'Back to review', '', 'primary')}</footer>`
    case 'confirm':
      return `${close()}<h2>Restart this lesson?</h2><p>You’ll start ${g.recipe.title} with fresh ingredients. Your best scores are saved.</p><footer>${button('back', 'Cancel', '', 'ghost')}${button('retry', i('reset', 18) + ' Restart', '', 'primary')}</footer>`
    default:
      return ''
  }
}
