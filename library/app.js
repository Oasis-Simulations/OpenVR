import { localMode } from './services.js'
import { games, art, mode } from './catalog.js'
import { createPicker } from './picker.js'
import { droppedFile } from './port-files.js'

const $ = selector => document.querySelector(selector)
const detail = $('#detail'), porter = $('#porter'), catalog = $('#all')
const sample = games.find(g => g.port)
const picker = createPicker({ showGame, showComputer })
const preview = picker.updatePreview

const portHelp = $('#port-help').textContent
function findGame(link) {
  const key = url => (url.origin + url.pathname).replace(/\/$/, '')
  return games.find(game => key(new URL(game.url, location.origin)) === key(link))
}
function chooseRoute() {
  // Known WebXR titles can skip the computer. Navigate only to catalog URLs.
  let native
  try {
    native = findGame(new URL($('#url').value))
    if (native?.port) native = undefined
  } catch { /* The user may still be entering the URL. */ }
  $('#direct').hidden = !native
  $('#pairing').hidden = $('#pair-code').disabled = !!native
  $('#port-help').textContent = native ? native.title + ' runs directly on your headset. Open it in Quest Browser to play.' : portHelp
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
      find: findGame, computer: showComputer,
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
  if (porter.open && !$('#player').hidden) return
  let drop
  try { drop = droppedFile(event.dataTransfer) } catch (problem) { drop = problem }
  detail.close()
  leaveComputer('drop', drop)
})
function showGame(index) {
  const game = games[index]
  catalog.close()
  picker.select(index)
  $('#cover').src = art(game)
  $('#game-name').textContent = game.title
  $('#credit').textContent = [game.by, game.genre, mode(game)].join(' · ')
  $('#about').textContent = game.summary
  $('#how').textContent = game.how
  $('#detail-play').onclick = () => { detail.close(); picker.browser() }
  $('#detail-enter').onclick = () => { detail.close(); void picker.enter() }
  $('#detail-pair').hidden = localMode || !game.port
  $('#detail-pair').onclick = () => showComputer(game.url)
  detail.showModal()
  preview()
}
$('#port').onclick = () => showImporter()
$('#sample').onclick = () => { $('#url').value = sample.url; chooseRoute(); $('#pair-code').focus() }
for (const modal of [catalog, detail, porter, $('#vr-help')]) {
  modal.querySelector('.dismiss').onclick = () => modal.close()
  modal.addEventListener('close', preview)
  modal.addEventListener('click', e => {
    if (e.target !== modal) return
    const { top, left, right, bottom } = modal.getBoundingClientRect()
    if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) modal.close()
  })
}

const query = $('#query')
let genre = 'All'
function filter() {
  const value = query.value.trim().toLowerCase()
  $('#clear').hidden = !query.value
  $('kbd').hidden = !!query.value
  let count = 0
  games.forEach((game, index) => {
    const match = (genre === 'All' || genre === game.genre) &&
      [game.title, game.genre, game.by, mode(game)].join(' ').toLowerCase().includes(value)
    $('#games').children[index].hidden = !match
    if (match) count++
  })
  $('#empty').hidden = count > 0
  for (const button of $('#categories').children) button.setAttribute('aria-pressed', String(button.textContent === genre))
}
for (const name of new Set(['All', ...games.map(g => g.genre)])) {
  const button = document.createElement('button')
  button.textContent = name
  button.onclick = () => { genre = name; filter() }
  $('#categories').append(button)
}
games.forEach((game, i) => {
  const button = document.createElement('button')
  button.innerHTML = '<img alt="" src="' + art(game) + '"><strong>' + game.title + '</strong><small>' + game.genre + ' · ' + mode(game) + '</small>'
  button.setAttribute('aria-label', game.title)
  button.onclick = () => showGame(i)
  $('#games').append(button)
})
function browse() {
  query.value = ''
  genre = 'All'
  filter()
  catalog.showModal()
  catalog.scrollTop = 0
  preview()
}
$('#browse').onclick = browse
query.oninput = () => { genre = 'All'; filter() }
$('#clear').onclick = () => { query.value = ''; query.focus(); query.oninput() }
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (e.key === '/' && (!$('dialog[open]') || catalog.open && e.target !== query)) {
    e.preventDefault()
    if (!catalog.open) browse()
    query.focus()
  } else if (e.target === query && e.key === 'Enter') {
    $('#games button:not([hidden])')?.click()
  }
})
route()
