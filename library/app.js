import { localMode } from './services.js'
import { droppedFile } from './port-files.js'

// esbuild can drop the whole WebRTC player when the flag is checked directly.
if (typeof __OPENVR_LOCAL__ === 'undefined' || !__OPENVR_LOCAL__) await import('../play/player.js')

const games = [
  {
    title: 'OpenVR Tactical', genre: 'Shooter', by: 'OpenVR', art: 'tactical.webp', url: '/tactical/',
    summary: 'Face an opposing squad in the dockyard or in your own room. First to 15 wins.',
    how: 'Choose In my room for mixed reality or Enter VR for the dockyard. Point with your right hand and pull the trigger to fire. Throw a flash or hold out your palm to blind rivals.',
  },
  {
    title: 'Snowboard Pro XR', genre: 'Sports', by: 'DreamGoal', art: 'snow.svg',
    url: 'https://voxelmafia.github.io/Snowboard-Pro-XR/',
    summary: 'Carve through fresh powder and find your line down the mountain.',
    how: 'Launch the game in Quest Browser. Lean into your turns to steer.',
  },
  {
    title: 'The Escape Artist', genre: 'Puzzle', by: 'Paradowski Creative', art: 'escape.svg',
    url: 'https://esc.art/',
    summary: 'Step into a surreal art studio and piece together a way out.',
    how: 'Open the game on your headset. Look closely at the artwork and use your controllers to investigate the studio.',
  },
  {
    title: 'Last Light', genre: 'Racing', by: 'NXT WebXR', art: 'last-light.svg',
    url: 'https://www.nxtwebxr.com/lastlight/',
    summary: 'Race a longboard down winding mountain roads to reach the fjord before sunset.',
    how: 'Open in Quest Browser. Play seated and lean to steer around the bends.',
  },
  {
    title: 'Cats vs. Dogs', genre: 'Shooter', by: '@bloo', art: 'cats.svg',
    url: 'https://opengame.io/@bloo/cats-vs-dogs', port: true,
    summary: 'Pick a side and take the neighborhood in a battle between cats and dogs.',
    how: localMode ? 'Open the original game on OpenGame to play in your browser. This version does not include VR.' :
      'This game runs on your computer and streams to your Quest. Pair them, then choose Play now, Play as guest and Play locally. Use the right trigger to click through the game menus.',
  },
  {
    title: 'Planets by Earth', genre: 'Exploration', by: 'Kodub', art: 'planets.svg',
    url: 'https://kodub.itch.io/planets-by-earth',
    summary: 'See how the planets would fill our sky if they were as close as the Moon.',
    how: 'Launch the experience on itch.io from Quest Browser and select VR inside the viewer.',
  },
  {
    title: 'Project Flowerbed', genre: 'Exploration', by: 'Meta', art: 'flowerbed.svg',
    url: 'https://meta-quest.github.io/ProjectFlowerbed/',
    summary: 'Plant a quiet garden of your own and watch it grow around you.',
    how: 'Open the garden in Quest Browser and follow the planting tutorial.',
  },
  {
    title: 'VR Drones Racing', genre: 'Racing', by: 'VR Drones Racing', art: 'drones.svg',
    url: 'https://vrdronesracing.com/',
    summary: 'Fly through a series of tight gates and chase a faster lap.',
    how: 'Open the course in Quest Browser and follow the flight controls in the game.',
  },
]
const $ = selector => document.querySelector(selector)
const rail = $('#rail'), query = $('#query'), detail = $('#detail'), porter = $('#porter')
const video = $('#backdrop video'), motion = $('#motion')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const motionIcon = motion.innerHTML
let selected = 0, genre = 'All', previewTimer, paused = reduced.matches, visible = true
const art = game => '/assets/' + game.art
const mode = game => !game.port ? 'WebXR' : localMode ? 'Browser' : 'Computer + Quest'
const action = game => !game.port ? 'Play now' : localMode ? 'Open game' : 'Use computer'
const sample = games.find(g => g.port)
const scrollTo = element => element.scrollIntoView({ behavior: reduced.matches ? 'instant' : 'smooth' })

function button(parent, label, html) {
  const el = document.createElement('button')
  el.setAttribute('aria-label', label)
  el.innerHTML = html
  parent.append(el)
  return el
}

function preview() {
  motion.hidden = selected !== 0
  const play = !paused && visible && !selected && !document.hidden && !document.querySelector('dialog[open]')
  motion.setAttribute('aria-label', paused ? 'Play preview' : 'Pause preview')
  motion.innerHTML = paused ? '<svg><use href="#triangle"/></svg>' : motionIcon
  if (!play) video.pause()
  else video.play().catch(error => {
    if (error.name === 'AbortError') return
    paused = true
    preview()
  })
}
motion.onclick = () => { paused = !paused; preview() }
reduced.onchange = () => { paused = reduced.matches; preview() }
document.addEventListener('visibilitychange', preview)
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting
  preview()
}).observe($('#featured'))

async function changeArt(index) {
  const next = index ? new Image() : video
  if (index) {
    next.alt = ''
    next.src = art(games[index])
    try { await next.decode() } catch { return }
    if (index !== selected) return
  }
  // Keep the last artwork under the incoming image through the entire fade.
  const old = [...document.querySelectorAll('#backdrop img')]
  if (index) $('#backdrop').append(next)
  const layers = index ? [next] : old
  if (!reduced.matches) await Promise.all(layers.map(layer =>
    layer.animate({ opacity: index ? [0, 1] : [1, 0] }, { duration: 320, easing: 'ease-out' }).finished
  ))
  old.forEach(img => img.remove())
}
function select(index, center = false) {
  clearTimeout(previewTimer)
  index = (index + games.length) % games.length
  const game = games[index], tile = rail.children[index]
  if (center) rail.scrollTo({
    left: tile.offsetLeft + (tile.offsetWidth - rail.clientWidth) / 2,
    behavior: reduced.matches ? 'instant' : 'smooth',
  })
  if (index === selected) return
  rail.children[selected].setAttribute('aria-pressed', 'false')
  tile.setAttribute('aria-pressed', 'true')
  selected = index
  $('#mode').textContent = mode(game)
  $('#genre').textContent = game.genre
  $('h1').textContent = game.title
  $('h1').classList.toggle('long', game.title.length > 13)
  $('#summary').textContent = game.summary
  $('#start span').textContent = action(game)
  if (!reduced.matches) $('.intro').animate([
    { opacity: 0.4, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' },
  ], { duration: 240, easing: 'ease-out' })

  void changeArt(index)
  preview()
}
$('#previous').onclick = () => select(selected - 1, true)
$('#next').onclick = () => select(selected + 1, true)
$('#start').onclick = () => launch(games[selected])
$('#details').onclick = () => showGame(games[selected])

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
function showComputer(url) {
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
const clearHash = () => history.replaceState(null, '', location.pathname + location.search)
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
function launch(game) {
  if (game.port && !localMode) showComputer(game.url)
  else location.assign(game.url)
}
function showGame(game) {
  $('#cover').src = art(game)
  $('#game-name').textContent = game.title
  $('#credit').textContent = [game.by, game.genre, mode(game)].join(' · ')
  $('#about').textContent = game.summary
  $('#how').textContent = game.how
  $('#detail-play span').textContent = action(game)
  $('#detail-play').onclick = () => { detail.close(); launch(game) }
  detail.showModal()
  preview()
}
$('#port').onclick = () => showImporter()
$('#sample').onclick = () => { $('#url').value = sample.url; chooseRoute(); $('#pair-code').focus() }
for (const modal of [detail, porter]) {
  modal.querySelector('.dismiss').onclick = () => modal.close()
  modal.addEventListener('close', preview)
  modal.addEventListener('click', e => {
    if (e.target !== modal) return
    const { top, left, right, bottom } = modal.getBoundingClientRect()
    if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) modal.close()
  })
}

games.forEach((game, index) => {
  const image = '<img src="' + art(game) + '" alt="">'
  const tile = button(rail, game.title, image)
  tile.setAttribute('aria-pressed', String(index === selected))
  tile.onclick = () => select(index, true)
  tile.onpointerenter = e => {
    if (e.pointerType === 'mouse') previewTimer = setTimeout(() => select(index), 150)
  }
  tile.onpointerleave = () => clearTimeout(previewTimer)
  const card = button($('#games'), game.title, image + '<strong>' + game.title + '</strong><small>' +
    game.genre + ' · ' + mode(game) + '</small>')
  card.onclick = () => showGame(game)
})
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
  $('#all-title').textContent = value ? 'Search results' : 'All games'
  for (const button of $('#categories').children) button.setAttribute('aria-pressed', String(button.textContent === genre))
}
for (const name of new Set(['All', ...games.map(g => g.genre)])) {
  button($('#categories'), name, name).onclick = () => { genre = name; filter() }
}
filter()
$('#browse').onclick = () => { query.value = ''; genre = 'All'; filter(); scrollTo($('#all')) }
$('#home').onclick = e => { e.preventDefault(); query.value = ''; genre = 'All'; filter(); scrollTo($('#featured')) }
query.oninput = () => { genre = 'All'; filter(); scrollTo($('#all')) }
$('#clear').onclick = () => { query.value = ''; query.focus(); query.oninput() }
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || $('dialog[open]')) return
  if (e.target === query) {
    if (e.key === 'Escape') { query.value = ''; query.blur(); filter(); scrollTo($('#featured')) }
    if (e.key === 'Enter') { query.blur(); scrollTo($('#all')) }
    return
  }
  if (e.key === '/') { e.preventDefault(); query.focus(); return }
  if (!visible || e.target.closest('#all')) return
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault()
    select(selected + (e.key === 'ArrowRight' ? 1 : -1), true)
    if (rail.contains(e.target)) rail.children[selected].focus({ preventScroll: true })
  }
})
const scrolled = () => document.body.classList.toggle('scrolled', window.scrollY > 80)
window.addEventListener('scroll', scrolled, { passive: true })
scrolled()
route()
