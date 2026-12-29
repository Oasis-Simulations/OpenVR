import { hosted, localMode } from './services.js'
import { games, art, mode, loadCatalog, popular } from './catalog.js'
import { createPicker } from './picker.js'
import { closeCredit, credit } from './credit.js'
import { kinds, sections } from './sections.js'
import { createShelves, tile } from './shelves.js'
import { droppedFile } from './port-files.js'

const $ = selector => document.querySelector(selector)
const detail = $('#detail'), porter = $('#porter'), catalog = $('#all')
let picker
const preview = () => picker?.updatePreview()
const dashboard = $('#creator')
const creatorRoute = /^#(?:creator|upload|settings|return-upload|signin-error|device|game|deployment|preview|publish|admin)(?:\/|$)/
const profileRoute = () => !location.hash && /^\/@[a-zA-Z0-9_-]+\/?$/.test(location.pathname)
const signIn = $('#signin'), adminLink = $('#admin')
if (signIn) {
  signIn.hidden = localMode
  try { if (!localMode && localStorage.getItem('openvr.account')) signIn.textContent = 'Your games' } catch {}
  // Only a shortcut. The server decides who can open the page.
  try { adminLink.hidden = localMode || !localStorage.getItem('openvr.admin') } catch {}
}
/** publish continues from the upload to the public details. */
async function openDashboard(file, publish) {
  if (localMode) return
  if (file) history.pushState(null, '', '/#upload')
  for (const modal of [porter, detail, catalog, $('#vr-help')]) modal.close()
  if (!dashboard.open) dashboard.showModal()
  preview()
  try {
    const { show } = typeof __OPENVR_LOCAL__ !== 'undefined' && __OPENVR_LOCAL__ ? {} : await import('./creator.js')
    if (dashboard.open) await show($('#workspace'), file, publish)
  } catch {
    $('#workspace').textContent = 'The dashboard is unavailable. Close this window and try again.'
  }
}
dashboard.addEventListener('close', () => { if (creatorRoute.test(location.hash) || profileRoute()) history.replaceState(null, '', '/') })

const portHelp = $('#port-help').textContent
function findGame(link) {
  const key = url => (url.origin + url.pathname).replace(/\/$/, '')
  return games.find(game => {
    const route = new URL(game.url, location.origin)
    // Some sites serve several games at '/' and select one with a query flag.
    return key(route) === key(link) && (!route.search || route.search === link.search)
  })
}
function chooseRoute() {
  // Known WebXR titles can skip the computer. Navigate only to catalog URLs.
  let native
  try {
    native = findGame(new URL($('#url').value))
  } catch { /* The user may still be entering the URL. */ }
  $('#direct').hidden = !native
  $('#pairing').hidden = $('#pair-code').disabled = !!native
  $('#port-help').textContent = native?.webxr === false ? native.title + ' opens in your browser.' : native ? native.title + ' runs directly on your headset. Open it in Quest Browser to play.' : portHelp
  if (native) $('#direct').href = native.url
  $('#status').textContent = ''
}
$('#url').oninput = chooseRoute

let importer
function openPorter(computer) {
  for (const modal of [detail, catalog, $('#vr-help')]) modal.close()
  $('#importer').hidden = computer
  $('#computer').hidden = !computer
  porter.setAttribute('aria-labelledby', computer ? 'computer-title' : 'port-title')
  porter.scrollTop = 0
  if (!porter.open) porter.showModal()
  preview()
}
async function showImporter(next = 'focus', value) {
  openPorter(false)
  try {
    importer ??= import('./port.js').then(({ createPorter }) => createPorter($('#importer'), {
      find: findGame, computer: showComputer, dashboard: openDashboard,
    }))
    const api = await importer
    api.refresh()
    if (porter.open && $('#computer').hidden) api[next](value)
  } catch {
    importer = undefined
    $('#importer').textContent = 'Could not load the importer. Close this and try again.'
  }
}
// The computer helper needs Three.js and WebRTC. Keep both off the initial
// load, and block form submission until the helper has registered its listener.
let player
$('#launch').addEventListener('submit', e => e.preventDefault())
function showComputer(url) {
  if (!player && (typeof __OPENVR_LOCAL__ === 'undefined' || !__OPENVR_LOCAL__)) {
    $('#play').disabled = true
    player = import('../play/player.js').then(() => { $('#play').disabled = false }).catch(() => {
      player = undefined
      $('#status').textContent = 'Could not load computer pairing. Reload this page to try again.'
    })
  }
  if (url) $('#url').value = url
  chooseRoute()
  openPorter(true)
  $(url ? '#pair-code' : '#url').focus()
}
function leaveComputer(next, value) {
  $('#stop').click() // Ends any pairing in progress.
  $('#pair-code').value = ''
  void showImporter(next, value)
}
$('#to-importer').onclick = () => leaveComputer()

// Shared links open a screen. A draft link is a key to someone's game, so take it out
// of the address bar and history before doing anything else.
const clearHash = () => history.replaceState(history.state, '', location.pathname + location.search)
function route() {
  const { hash } = location, draft = hash.startsWith('#draft=')
  if (!localMode && (creatorRoute.test(hash) || profileRoute())) return void openDashboard()
  dashboard.close()
  if (draft) clearHash()
  else if (hash !== '#port' && hash !== '#agent') {
    if (!hash && porter.open) porter.close() // Back from a shared link.
    return
  }
  detail.close()
  if (draft) leaveComputer('draft', hash.slice(7))
  else leaveComputer(hash === '#agent' ? 'agent' : 'start')
}
porter.addEventListener('close', () => { if (/^#(port|agent)$/.test(location.hash)) clearHash() })
addEventListener('hashchange', route)

// Drop a game anywhere, including over an open dialog. A missed drop never leaves the page.
const overlay = $('#drop')
let leaving
function hideDrop() {
  clearTimeout(leaving)
  if (overlay.matches(':popover-open')) overlay.hidePopover()
}
addEventListener('dragover', event => {
  const field = event.target.closest?.('input,textarea')
  if (!event.dataTransfer.types.includes('Files')) {
    if (!field) { event.preventDefault(); event.dataTransfer.dropEffect = 'none' }
    return
  }
  event.preventDefault()
  if (dashboard.open) return
  clearTimeout(leaving)
  // Never interrupt a game that is playing from the computer.
  const busy = porter.open && !$('#player').hidden
  event.dataTransfer.dropEffect = busy ? 'none' : 'copy'
  if (!busy && !overlay.matches(':popover-open')) overlay.showPopover()
})
addEventListener('dragleave', event => {
  // Some browsers also report no target between elements. The next dragover cancels this.
  if (event.relatedTarget) return
  clearTimeout(leaving)
  leaving = setTimeout(hideDrop, 120)
})
addEventListener('drop', event => {
  hideDrop()
  if (!event.dataTransfer.types.includes('Files')) return
  event.preventDefault()
  if (dashboard.open || (porter.open && !$('#player').hidden)) return
  let drop
  try { drop = droppedFile(event.dataTransfer) } catch (problem) { drop = problem }
  detail.close()
  dashboard.close()
  leaveComputer('drop', drop)
})
function showGame(index) {
  const game = games[index]
  catalog.close()
  picker.select(index)
  $('#cover').src = art(game)
  $('#game-name').textContent = game.title
  $('#credit').replaceChildren(...[credit(game), game.category, mode(game)].filter(Boolean).flatMap((part, i) => i ? [' · ', part] : [part]))
  $('#about').textContent = game.summary
  $('#how').textContent = game.how
  $('#detail-play span').textContent = 'Play ' + game.title
  $('#detail-play').onclick = () => { detail.close(); picker.play() }
  const report = $('#detail-report')
  report.hidden = localMode
  $('#report').replaceChildren()
  report.onclick = () => {
    report.hidden = true
    $('#report').append(hosted.reportForm(game))
    $('#report select').focus()
  }
  detail.showModal()
  preview()
}
$('#port').onclick = () => showImporter()
for (const modal of [dashboard, catalog, detail, porter, $('#vr-help')]) {
  modal.querySelector('.dismiss').onclick = () => modal.close()
  modal.addEventListener('close', () => { closeCredit(); preview() })
  modal.addEventListener('click', e => {
    if (e.target !== modal) return
    const { top, left, right, bottom } = modal.getBoundingClientRect()
    if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) modal.close()
  })
}

// The full list. It opens on everything, one homepage row or one category, and
// adds a page of games only when asked.
const query = $('#query'), more = $('#more'), page = 24
const everything = { title: 'All games' }
let view = everything, category = 'All', shown = page
function found() {
  const value = query.value.trim().toLowerCase()
  return (view.games ?? games).filter(game => (category === 'All' || category === game.category) &&
    [game.title, game.genre, game.category, game.credit, mode(game)].join(' ').toLowerCase().includes(value))
}
function filter() {
  const list = found(), visible = list.slice(0, shown)
  $('#clear').hidden = !query.value
  $('kbd').hidden = !!query.value
  $('#all-title').textContent = view.title
  $('#games').replaceChildren(...visible.map(game => tile(game, showGame)))
  $('#empty').hidden = list.length > 0
  more.hidden = visible.length === list.length
  $('#count').textContent = list.length > page ? 'Showing ' + visible.length + ' of ' + list.length + ' games' : ''
  for (const button of $('#categories').children) button.setAttribute('aria-pressed', String(button.textContent === category))
}
function show(next, only = 'All') {
  view = next
  category = only
  shown = page
  $('#categories').replaceChildren(...['All', ...kinds(view.games ?? games).map(kind => kind.name)].map(name => {
    const button = document.createElement('button')
    button.textContent = name
    button.onclick = () => { category = name; shown = page; filter() }
    return button
  }))
  filter()
}
function browse({ category: only, ...row } = {}) {
  if (!picker) return
  query.value = ''
  show(row.games ? row : everything, only)
  catalog.showModal()
  catalog.scrollTop = 0
  preview()
}
$('#browse').onclick = () => browse()
more.onclick = () => {
  const next = $('#games').children.length
  shown += page
  filter()
  $('#games').children[next]?.firstChild.focus()
}
// Typing searches every game, wherever the list was opened from.
query.oninput = () => show(everything)
$('#clear').onclick = () => { query.value = ''; query.focus(); query.oninput() }
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (picker && e.key === '/' && (!$('dialog[open]') || catalog.open && e.target !== query)) {
    e.preventDefault()
    if (!catalog.open) browse()
    query.focus()
  } else if (e.target === query && e.key === 'Enter') {
    $('#games .tile button')?.click()
  }
})
route()
// Draft links and file drops work even when the catalog cannot be reached.
async function initialize() {
  const status = $('#status-card')
  try { await loadCatalog() } catch {
    status.textContent = 'Couldn’t load the games. '
    const retry = document.createElement('button')
    retry.textContent = 'Try again'
    retry.onclick = () => { retry.disabled = true; void initialize() }
    status.append(retry)
    return
  }
  if (!games.length) {
    status.textContent = localMode ? 'Port a game on this device' : 'Coming soon'
    const link = document.createElement('button')
    link.className = 'pill solid'
    link.textContent = 'Choose HTML or ZIP'
    link.onclick = () => showImporter()
    status.append(link)
    return
  }
  status.hidden = true
  $('#deck').hidden = $('.tools').hidden = false
  const layout = sections(games, popular)
  // One or two games share their line with the ways to make one.
  if (games.length < 3) $('.tools').dataset.games = games.length
  const shelves = createShelves($('#shelves'), layout, { open: showGame, focus: index => picker.select(index), seeAll: browse })
  picker = createPicker({ showGame, onSelect: shelves.select })
}
void initialize()
