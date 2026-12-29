import { games, art, mode } from './catalog.js'

const $ = selector => document.querySelector(selector)
const wrap = n => (n + games.length) % games.length
const icon = name => '<svg aria-hidden="true"><use href="#' + name + '"/></svg>'

// The two views share a selection. Only catalog entries can become destinations.
export function createPicker({ showGame }) {
  const rail = $('#rail'), dots = $('#dots'), enterButton = $('#enter-picker')
  const landscape = $('#landscape'), motion = $('#motion'), bar = $('#previewbar')
  const single = games.length === 1
  let frame, paused = matchMedia('(prefers-reduced-motion: reduce)').matches
  const help = $('#vr-help'), copy = $('#copy')
  let selected = -1, playing = false, immersive = false

  function select(index) {
    index = wrap(index)
    if (index === selected) return
    playing = false
    selected = index
    const game = games[index]
    for (let i = 0; i < games.length; i++) {
      const tile = rail.children[i]
      const distance = wrap(i - index + games.length / 2) - games.length / 2
      tile.dataset.slot = Math.max(-2, Math.min(2, distance))
      tile.setAttribute('aria-pressed', String(i === index))
      tile.tabIndex = i === index ? 0 : -1
      dots.children[i].setAttribute('aria-pressed', String(i === index))
    }
    $('#selection').textContent = game.title
    motion.hidden = !game.preview
    frame?.remove()
    frame = undefined
    if (game.preview) {
      frame = document.createElement('iframe')
      frame.title = game.title + ' preview'
      frame.tabIndex = -1
      frame.sandbox = 'allow-scripts allow-same-origin'
      frame.referrerPolicy = 'no-referrer'
      frame.allow = "autoplay 'none'; camera 'none'; microphone 'none'"
      frame.onload = updatePreview
      frame.src = game.preview
      landscape.append(frame)
    }
    updatePreview()
    // Back from a different game origin should keep your place. Never put draft tokens in a share link.
    const url = new URL(location.href)
    if (url.searchParams.has('game')) url.searchParams.set('game', game.id)
    history.replaceState({ ...history.state, game: game.id }, '', url)
  }

  function updatePreview() {
    const stop = paused || document.hidden || immersive || !!document.querySelector('dialog[open]')
    if (frame) frame.contentWindow?.postMessage({ type: 'openvr-preview', paused: stop }, new URL(frame.src).origin)
    document.body.classList.toggle('previewing', playing)
    bar.hidden = !playing
    $('#deck').inert = $('header').inert = $('.tools').inert = playing
    $('#pause-live').innerHTML = icon(paused ? 'triangle' : 'pause')
    $('#pause-live').setAttribute('aria-label', paused ? 'Resume scene' : 'Pause scene')
  }
  // A separate publisher origin requests its own XR session after navigation.
  function browser() { location.assign(games[selected].url) }
  function explain(title, message) {
    $('#vr-title').textContent = title
    $('#vr-message').textContent = message
    copy.textContent = 'Copy game link'
    help.showModal()
    updatePreview()
  }

  async function enter() {
    if (immersive) return
    if (!navigator.xr?.requestSession || !window.isSecureContext) {
      explain('Open on your headset', 'Open this link in Quest Browser over HTTPS. Choose Enter VR to look around the games, then point and pull the trigger or pinch to select one.')
      return
    }
    immersive = true
    enterButton.disabled = true
    enterButton.querySelector('span').textContent = 'Entering…'
    updatePreview()
    let session
    try {
      // Request directly from the click. Loading Three.js first can consume user activation.
      session = await navigator.xr.requestSession('immersive-vr', {
        requiredFeatures: ['local-floor'], optionalFeatures: ['hand-tracking'],
      })
      const ended = new Promise(resolve => session.addEventListener('end', resolve, { once: true }))
      const entry = '/picker-xr.js'
      const module = await Promise.race([import(entry), ended.then(() => null)])
      if (!module) return
      const result = await module.openPicker({ session, games, selected, select })
      if (result === 'play' || result === 'browser') browser()
    } catch (error) {
      await session?.end().catch(() => {})
      if (error.name === 'NotSupportedError') {
        explain('Open on your headset', 'This browser can’t start immersive VR. Open the link in Quest Browser, or play the selected game here.')
      } else if (error.name === 'SecurityError' || error.name === 'NotAllowedError') {
        explain('Headset access needed', 'Allow immersive VR for this site in your browser settings, then try Enter VR again.')
      } else if (error.name !== 'AbortError') {
        explain('Couldn’t enter VR', 'Check that your headset is connected and close any other VR session, then try again.')
      }
    } finally {
      immersive = false
      enterButton.disabled = false
      enterButton.querySelector('span').textContent = 'Enter VR'
      updatePreview()
    }
  }

  copy.onclick = async () => {
    const link = new URL('/', location.origin)
    link.searchParams.set('game', games[selected].id)
    try { await navigator.clipboard.writeText(link.href); copy.textContent = 'Link copied' }
    catch { copy.textContent = link.href; getSelection()?.selectAllChildren(copy) }
  }
  $('#fallback').onclick = () => { help.close(); browser() }
  $('#start').onclick = browser
  enterButton.onclick = enter
  motion.dataset.caption = 'Preview'
  motion.onclick = () => { playing = true; paused = false; updatePreview(); $('#return').focus() }
  $('#return').onclick = () => { playing = false; updatePreview(); motion.focus() }
  $('#pause-live').onclick = () => { paused = !paused; updatePreview() }
  document.addEventListener('visibilitychange', updatePreview)
  $('#details').onclick = () => showGame(selected)
  $('#previous').onclick = () => select(selected - 1)
  $('#next').onclick = () => select(selected + 1)
  $('#home').onclick = e => { e.preventDefault(); select(0) }

  games.forEach((game, i) => {
    const tile = document.createElement('button'), dot = document.createElement('button')
    tile.setAttribute('aria-label', game.title)
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.alt = ''
    img.draggable = false
    img.fetchPriority = i === 0 ? 'high' : 'auto'
    img.onerror = () => { img.onerror = null; img.src = '/assets/icon.svg' }
    img.src = art(game)
    const caption = document.createElement('span'), meta = document.createElement('small'), title = document.createElement('strong')
    caption.className = 'caption'
    for (const value of [game.by, game.genre, mode(game)].filter(Boolean)) {
      if (meta.childNodes.length) meta.append(document.createElement('i'))
      meta.append(String(value))
    }
    title.textContent = game.title
    tile.style.setProperty('--title-size', Math.min(.132, 1.96 / game.title.length))
    caption.append(meta, title)
    tile.append(img, caption)
    tile.onclick = () => i === selected ? showGame(i) : select(i)
    dot.setAttribute('aria-label', 'Select ' + game.title)
    dot.onclick = () => select(i)
    rail.append(tile)
    dots.append(dot)
  })
  if (single) {
    $('#previous').hidden = $('#next').hidden = $('#hint').hidden = true
    dots.firstElementChild.disabled = true
    rail.classList.add('single')
    for (const slot of [-1, 1]) {
      const soon = document.createElement('button')
      soon.disabled = true
      soon.dataset.slot = slot
      soon.className = 'soon'
      soon.textContent = 'Coming soon'
      rail.append(soon)
    }
  }
  const initial = history.state?.game || new URLSearchParams(location.search).get('game')
  select(Math.max(0, games.findIndex(g => g.id === initial)))
  addEventListener('pageshow', () => {
    const index = games.findIndex(g => g.id === history.state?.game)
    if (index !== -1) select(index)
  })
  requestAnimationFrame(() => requestAnimationFrame(() => rail.classList.add('ready')))

  // A short swipe pulls a cover into place. Suppress the synthetic click after a drag.
  let drag, blockClick = false
  rail.onpointerdown = e => {
    if (single || !e.isPrimary || e.button !== 0) return
    blockClick = false
    drag = { id: e.pointerId, x: e.clientX, width: rail.clientWidth, time: e.timeStamp }
    e.target.closest('button')?.setPointerCapture(e.pointerId)
  }
  rail.onpointermove = e => {
    if (drag?.id !== e.pointerId) return
    const dx = e.clientX - drag.x
    if (!blockClick && Math.abs(dx) < 6) return
    blockClick = true
    rail.classList.add('dragging')
    const pull = Math.max(-.55, Math.min(.55, dx / drag.width))
    rail.style.setProperty('--pull', pull * 100 + '%')
    landscape.style.setProperty('--drift', pull * 3 + '%')
  }
  const release = e => {
    if (drag?.id !== e.pointerId) return
    const dx = e.clientX - drag.x
    const threshold = Math.min(drag.width * .16, e.timeStamp - drag.time < 300 ? 22 : 76)
    drag = null
    rail.classList.remove('dragging')
    rail.style.removeProperty('--pull')
    landscape.style.removeProperty('--drift')
    if (e.type === 'pointerup' && Math.abs(dx) > threshold) {
      blockClick = true
      select(selected - Math.sign(dx))
    }
  }
  rail.onpointerup = rail.onpointercancel = rail.onlostpointercapture = release
  rail.addEventListener('click', e => {
    if (blockClick && e.detail) { e.stopImmediatePropagation(); blockClick = false }
  }, true)
  document.addEventListener('keydown', e => {
    if (immersive || e.metaKey || e.ctrlKey || e.altKey || $('dialog[open]')) return
    if (playing) {
      if (e.key === 'Escape') $('#return').click()
      return
    }
    if (single) return
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      select(selected + (e.key === 'ArrowRight' ? 1 : -1))
      const group = [rail, dots].find(el => el.contains(e.target))
      group?.children[selected].focus({ preventScroll: true })
    }
  })
  const full = $('#fullscreen')
  if (document.fullscreenEnabled) {
    full.hidden = false
    full.onclick = async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen()
        else await document.documentElement.requestFullscreen()
      } catch { full.hidden = true }
    }
    document.addEventListener('fullscreenchange', () => {
      const active = document.fullscreenElement
      full.innerHTML = icon(active ? 'shrink' : 'expand') + '<span>' + (active ? 'Exit fullscreen' : 'Fullscreen') + '</span>'
    })
  }
  return { select, browser, enter, updatePreview }
}
