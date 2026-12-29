import { games, art } from './catalog.js'
import { credit } from './credit.js'

const $ = selector => document.querySelector(selector)
const wrap = n => (n + games.length) % games.length
const icon = name => '<svg aria-hidden="true"><use href="#' + name + '"/></svg>'

// The page and the headset gallery share a selection. Only catalog entries can
// become destinations.
export function createPicker({ showGame, onSelect }) {
  const enterButton = $('#enter-picker')
  const landscape = $('#landscape'), motion = $('#motion'), bar = $('#previewbar')
  const single = games.length === 1
  const preference = matchMedia('(prefers-reduced-motion: reduce)')
  const pause = $('#pause-live'), details = $('#details'), back = $('#return')
  let frame, paused = preference.matches, offscreen = false
  const help = $('#vr-help'), copy = $('#copy')
  const nextStep = $('#next-step')
  let headset = false
  let selected = -1, backdrop = -1, playing = false, immersive = false

  function select(index) {
    index = wrap(index)
    if (index === selected) return
    playing = false
    selected = index
    const game = games[index]
    onSelect(game)
    $('#selection').textContent = game.title
    details.setAttribute('aria-label', game.title + ' details')
    for (const id of ['start', 'fallback']) $('#' + id + ' span').textContent = 'Play ' + game.title
    $('#start').title = 'Play ' + game.title
    $('#byline').replaceChildren(...[credit(game)].filter(Boolean))
    nextStep.hidden = !headset || !game.webxr
    updatePreview()
    // Back from a different game origin should keep your place. Never put draft tokens in a share link.
    const url = new URL(location.href)
    if (url.searchParams.has('game')) url.searchParams.set('game', game.id)
    history.replaceState({ ...history.state, game: game.id }, '', url)
  }

  function loadBackdrop() {
    backdrop = selected
    const game = games[selected]
    frame = undefined
    landscape.replaceChildren()
    if (game.banner || game.cover) {
      const poster = new Image()
      poster.alt = ''
      poster.referrerPolicy = 'no-referrer'
      poster.onerror = () => poster.remove()
      poster.src = game.banner || game.cover
      landscape.append(poster)
    }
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
  }

  // A real game scene runs on a separate publisher origin. Keep the cover until
  // its first frame and suspend rendering under dialogs, XR or a hidden tab.
  addEventListener('message', event => {
    if (frame && event.source === frame.contentWindow && event.origin === new URL(frame.src).origin &&
        event.data?.type === 'openvr-preview-ready') {
      frame.classList.add('ready')
      updatePreview()
    }
  })
  function updatePreview() {
    // Never spin up new game renderers while moving through the XR gallery.
    if (!immersive && selected !== backdrop) loadBackdrop()
    const stop = paused || document.hidden || offscreen || immersive || !!document.querySelector('dialog[open]')
    if (frame?.classList.contains('ready')) frame.contentWindow?.postMessage({ type: 'openvr-preview', paused: stop }, new URL(frame.src).origin)
    document.body.classList.toggle('previewing', playing)
    bar.hidden = false
    back.hidden = !playing
    details.hidden = playing
    const ready = frame?.classList.contains('ready')
    motion.hidden = playing || !ready
    pause.hidden = !ready || preference.matches
    $('#deck').inert = $('#byline').inert = $('header').inert = $('.tools').inert = playing
    pause.innerHTML = icon(paused ? 'triangle' : 'pause')
    pause.setAttribute('aria-label', paused ? 'Resume scene' : 'Pause scene')
  }
  preference.addEventListener('change', () => { paused = preference.matches; updatePreview() })
  new IntersectionObserver(([entry]) => {
    offscreen = !entry.isIntersecting
    updatePreview()
  }).observe(landscape)
  // Every way to play ends here. A game runs on its own origin, which must
  // request its own XR session, so its page has the Enter VR button.
  function play() { location.assign(games[selected].url) }
  function explain(title, message) {
    $('#vr-title').textContent = title
    $('#vr-message').textContent = message
    copy.textContent = 'Copy game link'
    help.showModal()
    updatePreview()
  }

  // The gallery draws covers on a canvas and asks for one only when it comes
  // into view, so a game can be in several rows or none.
  const covers = new Map()
  function cover(index) {
    if (!covers.has(index)) {
      const image = new Image()
      image.crossOrigin = 'anonymous'
      image.referrerPolicy = 'no-referrer'
      image.onerror = () => { image.onerror = null; image.src = '/assets/icon.svg' }
      image.src = art(games[index])
      covers.set(index, image)
    }
    return covers.get(index)
  }

  // An optional look around the shelf in VR. It is never on the way to a game.
  async function browse() {
    if (immersive) return
    if (!navigator.xr?.requestSession || !window.isSecureContext) {
      explain('Open on your headset', 'Open this link in Quest Browser over HTTPS. Choose a game and play it, or choose Browse games in VR to look around first.')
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
      const result = await module.openPicker({ session, games, cover, selected, select })
      if (result === 'play') play()
    } catch (error) {
      await session?.end().catch(() => {})
      if (error.name === 'NotSupportedError') {
        explain('Open on your headset', 'This browser can’t start immersive VR. Open the link in Quest Browser, or play the game here.')
      } else if (error.name === 'SecurityError' || error.name === 'NotAllowedError') {
        explain('Headset access needed', 'Allow immersive VR for this site in your browser settings, then try Browse games in VR again.')
      } else if (error.name !== 'AbortError') {
        explain('Couldn’t enter VR', 'Check that your headset is connected and close any other VR session, then try again.')
      }
    } finally {
      immersive = false
      enterButton.disabled = false
      enterButton.querySelector('span').textContent = 'Browse games in VR'
      updatePreview()
    }
  }

  copy.onclick = async () => {
    const link = new URL('/', location.origin)
    link.searchParams.set('game', games[selected].id)
    try { await navigator.clipboard.writeText(link.href); copy.textContent = 'Link copied' }
    catch { copy.textContent = link.href; getSelection()?.selectAllChildren(copy) }
  }
  $('#fallback').onclick = () => { help.close(); play() }
  $('#start').onclick = play
  enterButton.onclick = browse
  motion.onclick = () => { playing = true; updatePreview(); back.focus() }
  back.onclick = () => { playing = false; updatePreview(); motion.focus() }
  pause.onclick = () => { paused = !paused; updatePreview() }
  document.addEventListener('visibilitychange', updatePreview)
  details.onclick = () => showGame(selected)
  $('#previous').onclick = () => select(selected - 1)
  $('#next').onclick = () => select(selected + 1)

  if (single) $('#previous').hidden = $('#next').hidden = true
  const initial = history.state?.game || new URLSearchParams(location.search).get('game')
  select(Math.max(0, games.findIndex(g => g.id === initial)))
  addEventListener('pageshow', () => {
    const index = games.findIndex(g => g.id === history.state?.game)
    if (index !== -1) select(index)
  })
  // Rows handle arrow keys on their own cards. Anywhere else they change the
  // selected game, independently of headset controls.
  document.addEventListener('keydown', e => {
    if (immersive || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || $('dialog[open]')) return
    if (playing) {
      if (e.key === 'Escape') back.click()
      return
    }
    if (!single && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault()
      select(selected + (e.key === 'ArrowRight' ? 1 : -1))
    }
  })
  navigator.xr?.isSessionSupported?.('immersive-vr').then(yes => {
    headset = yes
    nextStep.hidden = !yes || !games[selected].webxr
  }).catch(() => {})
  return { select, play, updatePreview }
}
