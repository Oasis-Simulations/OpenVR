import { supports } from '../src/xr.ts'
import { localPrompts, portHint, prompts } from './agent-guide.js'
import { libraryHost, playHost } from './hosts.js'
import { hosted, localMode } from './services.js'
import { convertInWorker, packInWorker } from './port-client.js'
import { download, formatSize, isArchive, maxImport, maxPage, publicLink, readFile } from './port-files.js'

// Static markup only. Anything from a game, link or server is set as text.
const markup = `
<div class="port-head">
  <button type="button" class="round glass" data-act="back" aria-label="Back"><svg><use href="#arrow"/></svg></button>
  <h2 id="port-title" tabindex="-1"></h2>
</div>
<section data-view="start">
  <p>Turn a Three.js game into a VR game right in your browser. ${localMode ? 'Local mode keeps your files on this device.' : 'No computer or account needed.'}</p>
  <label class="drop">
    <input type="file" id="port-file" accept=".zip,.html,.htm,application/zip,application/x-zip-compressed,text/html" aria-describedby="port-limit">
    <span class="drop-icon"><svg aria-hidden="true"><use href="#upload"/></svg></span>
    <strong>Choose a ZIP or HTML file</strong>
    <small id="port-limit"></small>
  </label>
  <form id="port-link" novalidate>
    <label for="link">Or paste a link</label>
    <div class="port-field">
      <input id="link" type="url" maxlength="4096" autocomplete="off" placeholder="https://…/game.zip" autocapitalize="off" spellcheck="false">
      <button class="pill solid">Continue</button>
    </div>
  </form>
  <p class="port-error" id="port-error" role="alert"></p>
  <button type="button" class="pill glass wide" data-act="again" id="port-again" hidden>Try again</button>
  <div class="port-note" id="port-note" role="status" hidden>
    <strong></strong><p></p>
    <a class="pill solid" hidden><svg aria-hidden="true"><use href="#triangle"/></svg>Play now</a>
    <button type="button" class="pill glass" data-hosted data-act="computer-link" hidden>Use a computer instead</button>
  </div>
  <div class="port-choices">
    <button type="button" class="pill glass" data-act="agent">Use an AI agent</button>
    <button type="button" class="pill glass" data-act="samples">Try an example</button>
  </div>
  <details class="port-more">
    <summary>What can I import?</summary>
    <p>A ZIP of a finished Three.js web build, with <code>index.html</code> and the files it needs, or a single HTML page. OpenVR adds Three.js to a single page if it needs it. Use a game you made or have permission to change. Links must point to a ZIP that its website lets other sites download.</p>
    <p data-hosted>Files you drop stay in this browser until you choose to publish.</p>
  </details>
  <div class="port-links">
    <button type="button" data-act="resume" id="port-resume" hidden>Return to your game</button>
    <button type="button" data-hosted data-act="computer">Use a computer instead</button>
    <button type="button" data-hosted data-act="releases" id="port-owned" hidden>Your published games</button>
  </div>
</section>
<section data-view="agent" hidden>
  <p>Paste a prompt into Claude, ChatGPT or any agent that writes code. ${localMode ? 'Drop the HTML file or ZIP it gives you here.' : 'Then open the link it gives you, or drop its file here.'}</p>
  <ul class="port-list" id="port-prompts">
    <li><strong>Build a new game</strong><p>Start from an idea.</p>
      <button type="button" class="pill solid" data-prompt="build" aria-label="Copy prompt to build a new game">Copy prompt</button></li>
    <li><strong>Port a game you have</strong><p>Start with your 2D or 3D game’s source.</p>
      <button type="button" class="pill solid" data-prompt="port" aria-label="Copy prompt to port a game you have">Copy prompt</button></li>
  </ul>
  <div id="port-prompt" hidden>
    <label for="port-prompt-text">Copying is blocked here. Select this text and copy it.</label>
    <textarea id="port-prompt-text" rows="7" readonly></textarea>
  </div>
  <p class="sr-only" id="port-agent-status" role="status"></p>
  <button type="button" class="pill glass wide" data-act="choose"><svg aria-hidden="true"><use href="#upload"/></svg>Choose the file</button>
  <details class="port-more" data-hosted>
    <summary>Connect with MCP (optional)</summary>
    <p>Add this address to an agent that supports remote MCP. Preparing a draft sends your HTML to OpenVR. Anyone with the review link can read it for up to 30 minutes.</p>
    <div class="port-field"><input id="port-mcp" readonly aria-label="MCP server address">
      <button type="button" class="pill glass" data-act="mcp" aria-label="Copy MCP server address">Copy</button></div>
  </details>
  <div class="port-links">
    <a class="download" href="/starter/"><svg aria-hidden="true"><use href="#triangle"/></svg>Play starter</a>
    <a class="download" href="/openvr-starter.html" download><svg aria-hidden="true"><use href="#download"/></svg>Download starter game</a>
  </div>
</section>
<section data-view="samples" hidden>
  <p>Choose Convert to try the original ZIP or Play in VR to jump in. On Quest, select Enter VR and press <strong>A</strong> to start. <strong>Y</strong> opens the controls.</p>
  <ul class="port-list" id="port-samples"></ul>
  <p class="port-hint" id="port-samples-status" role="status"></p>
  <button type="button" class="pill glass" data-act="samples" id="port-samples-retry" hidden>Try again</button>
</section>
<section data-view="ready" hidden>
  <form id="port-setup">
    <div class="port-source"><div><strong id="port-name"></strong><small id="port-size"></small></div>
      <button type="button" class="link" data-act="reset">Change</button></div>
    <p class="port-warning" data-draft hidden>An AI agent made this draft. OpenVR hasn’t reviewed it, so continue only if you trust whoever sent you the link. Nothing has been published.</p>
    <fieldset>
      <legend>How does the game look?</legend>
      <div class="segments">
        <label><input type="radio" name="mode" value="first-person" checked><span>First person</span></label>
        <label><input type="radio" name="mode" value="third-person"><span>Third person</span></label>
      </div>
      <p class="port-hint" id="port-mode-hint"></p>
    </fieldset>
    <details class="port-more" id="port-advanced">
      <summary>Advanced</summary>
      <label for="port-units">Game units per metre</label>
      <input id="port-units" type="number" inputmode="decimal" min="0.001" max="10000" step="0.000001" value="1" required aria-describedby="port-units-hint">
      <p class="port-hint" id="port-units-hint">Raise this if the world feels too small in VR. Lower it if the world feels huge.</p>
    </details>
    <button class="pill solid wide">Convert to VR</button>
  </form>
</section>
<section data-view="working" hidden>
  <div class="port-bar" aria-hidden="true"><i></i></div>
  <p id="port-progress" role="status"></p>
  <button type="button" class="pill glass" data-act="cancel">Cancel</button>
</section>
<section data-view="failed" hidden>
  <p id="port-failure" role="alert"></p>
  <div class="port-note" id="port-adapt" hidden>
    <strong>Adapt the source with your agent</strong>
    <p id="port-hint"></p>
    <p>Paste the prompt into your coding agent with your game’s source. Only the instructions are copied.</p>
    <button type="button" class="pill solid" data-act="copy-port">Copy port prompt</button>
    <span class="sr-only" id="port-copy-status" role="status"></span>
    <div id="port-manual" hidden>
      <label for="port-manual-text">Select and copy these instructions.</label>
      <textarea id="port-manual-text" rows="5" readonly></textarea>
    </div>
  </div>
  <div class="row" id="port-retry"><button type="button" class="pill solid" data-act="retry">Try again</button>
    <button type="button" class="pill glass" data-act="settings">Change settings</button></div>
  <div class="port-note" id="port-ai" data-hosted hidden>
    <strong>Let AI look for the camera</strong>
    <p>Send file paths, variable names and code structure to Claude Opus through Vercel AI Gateway to identify the renderer, scene and camera. Your source files, images, models and sounds stay here. Anthropic may retain the description for 30 days.</p>
    <button type="button" class="pill glass" data-act="ai">Send and try again</button>
  </div>
  <div class="port-links"><button type="button" data-act="reset">Choose another game</button>
    <button type="button" data-hosted data-act="computer">Use a computer instead</button></div>
</section>
<section data-view="done" hidden>
  <p id="port-summary"></p>
  <details class="port-more" id="port-warnings" hidden><summary></summary><ul></ul></details>
  <form id="port-publish" data-hosted>
    <p class="port-warning" data-draft hidden>An AI agent made this game and OpenVR hasn’t reviewed it. Publish it only if you trust where it came from.</p>
    <p class="port-hint">Publishing uploads the game and gives you an unlisted link. Anyone with the link can play it and access its files. You can delete it from this browser.</p>
    <label class="check"><input type="checkbox" id="port-rights" required><span>I made this game or have permission to publish it.</span></label>
    <button class="pill solid wide" id="port-publish-button"><svg aria-hidden="true"><use href="#triangle"/></svg><span>Publish and play</span></button>
  </form>
  <p class="port-hint" id="port-cap" hidden></p>
  <p class="port-error" id="port-publish-error" role="alert"></p>
  <button type="button" class="pill solid wide" data-hosted data-act="releases" id="port-view" hidden>View published link</button>
  <button type="button" class="pill ${localMode ? 'solid' : 'glass'} wide" data-act="download"><svg aria-hidden="true"><use href="#download"/></svg>Download ZIP</button>
  <div class="port-links"><button type="button" data-act="settings">Change settings</button>
    <button type="button" data-act="reset">Port another game</button></div>
</section>
<section data-view="releases" data-hosted hidden>
  <p id="port-releases-help"></p>
  <ul class="port-list" id="port-releases"></ul>
  <p class="port-error" id="port-releases-error" role="alert"></p>
  <p class="sr-only" id="port-releases-status" role="status"></p>
</section>`

const titles = {
  start: 'Port a game', agent: 'Use an AI agent', samples: 'Try an example', ready: 'Set up VR', working: 'Converting',
  failed: 'Couldn’t convert it', done: 'Ready for VR', releases: 'Your published games',
}
const modeHints = {
  'first-person': 'You see through the player’s eyes.',
  'third-person': 'You look into the world from the game’s camera.',
}

function make(tag, props = {}, ...children) {
  const el = Object.assign(document.createElement(tag), props)
  el.append(...children)
  return el
}

const assets = new Map()
function loadAsset(path, name) {
  if (!assets.has(path)) assets.set(path, fetch(path).then(async response => {
    if (!response.ok) throw Error()
    return new Uint8Array(await response.arrayBuffer())
  }).catch(() => {
    assets.delete(path)
    throw Object.assign(Error('Could not load ' + name + '. Check your connection and try again.'), { retry: true })
  }))
  return assets.get(path)
}

/** Copy text, or run fallback so the person can copy it by hand. */
async function copyText(button, text, status, message, fallback) {
  try { await navigator.clipboard.writeText(text) } catch { return fallback() }
  button.dataset.label ??= button.textContent
  button.textContent = 'Copied'
  status.textContent = message
  clearTimeout(button.timer)
  button.timer = setTimeout(() => { button.textContent = button.dataset.label; status.textContent = '' }, 1800)
}

/** root is an empty element in a dialog. find(url) looks up a library game. computer(url) opens pairing. */
export function createPorter(root, { find, computer }) {
  root.innerHTML = markup
  if (localMode) for (const control of root.querySelectorAll('[data-hosted]')) control.remove()
  const $ = selector => root.querySelector(selector)
  const title = $('#port-title'), error = $('#port-error'), note = $('#port-note'), link = $('#link')
  let view, source, settings, bindings, result, release, task, again, published = false
  let adaptation
  $('#port-limit').textContent = 'or drop it anywhere. ZIP up to ' + formatSize(maxImport) + ', HTML up to ' + formatSize(maxPage)

  function refresh() {
    if (!localMode) $('#port-owned').hidden = !hosted.releases().length
  }
  function show(next, focus = true) {
    view = next
    for (const section of root.querySelectorAll('[data-view]')) section.hidden = section.dataset.view !== next
    $('[data-act=back]').hidden = next === 'start' || next === 'working'
    title.textContent = next === 'releases' && published ? 'Your game is live' : titles[next]
    refresh()
    $('#port-resume').hidden = !source
    root.parentElement.scrollTop = 0
    if (focus) title.focus({ preventScroll: true })
  }
  function clearMessages() {
    error.textContent = ''
    $('#port-again').hidden = note.hidden = true
    again = undefined
  }
  function reset() {
    task?.abort()
    source = settings = bindings = result = release = undefined
    published = false
    $('#port-file').value = link.value = ''
    $('#port-setup').reset()
    $('#port-publish')?.reset()
    clearMessages()
    show('start')
  }
  function begin(text, heading) {
    task?.abort()
    task = new AbortController()
    show('working')
    title.textContent = heading
    $('#port-progress').textContent = text
    return task.signal
  }
  function cancel() {
    task?.abort()
    show(source ? 'ready' : 'start')
  }

  function setMode(mode) {
    $(`[name=mode][value=${mode}]`).checked = true
    $('#port-mode-hint').textContent = modeHints[mode]
  }
  function setSource(next) {
    source = next
    bindings = result = release = undefined
    clearMessages()
    $('#port-setup').reset()
    $('#port-publish')?.reset()
    setMode(source.mode ?? 'first-person')
    if (source.units) $('#port-units').value = source.units
    // Show a scale that someone else chose.
    $('#port-advanced').open = !!source.units && source.units !== 1
    for (const warning of root.querySelectorAll('[data-draft]')) warning.hidden = !source.draft
    $('#port-name').textContent = source.name
    $('#port-size').textContent = formatSize(source.bytes.length)
  }
  // load returns the game's name and bytes, plus any settings that came with it.
  async function importGame(text, load) {
    clearMessages()
    const signal = begin(text, 'Opening your game')
    try {
      const next = await load(signal)
      if (signal.aborted) return
      setSource(next)
      show('ready')
    } catch (failure) {
      if (signal.aborted) return
      show('start')
      error.textContent = failure.message
      if (!failure.retry) return
      again = () => importGame(text, load)
      $('#port-again').hidden = false
    }
  }
  async function pack(html, signal) {
    const three = await loadAsset('/openvr-three.zip', 'Three.js')
    signal.throwIfAborted()
    $('#port-progress').textContent = 'Packing the page…'
    return packInWorker(html, three, { signal })
  }
  function choose(file) {
    if (!file) return
    void importGame('Reading the file…', async signal => {
      const { zip, html } = await readFile(file)
      signal.throwIfAborted()
      return { name: file.name, bytes: zip ?? await pack(html, signal) }
    })
    $('#port-file').value = '' // Choosing the same file again should work.
  }
  function openDraft(token) {
    if (localMode) {
      task?.abort()
      clearMessages()
      show('start')
      error.textContent = 'Draft links are unavailable in local mode. Ask your agent for an HTML file or ZIP and drop it here.'
      return
    }
    let draft // Trying again after a packing problem needs no second request.
    void importGame('Loading the draft…', async signal => {
      draft ??= await hosted.fetchDraft(token, signal)
      return { name: 'Agent draft', draft: true, mode: draft.mode, units: draft.units, bytes: await pack(draft.html, signal) }
    })
  }
  async function fetchGame(url, name, returnTo) {
    const signal = begin('Starting the download…', 'Downloading')
    try {
      const bytes = await download(url, {
        signal, progress: size => { if (!signal.aborted) $('#port-progress').textContent = formatSize(size) + ' downloaded' },
      })
      if (signal.aborted) return
      setSource({ name, bytes })
      return true
    } catch (failure) {
      if (signal.aborted) return
      show(returnTo)
      const target = returnTo === 'start' ? error : $('#port-samples-status')
      target.textContent = failure.message
    }
  }

  function explain(heading, text, play, page) {
    note.querySelector('strong').textContent = heading
    note.querySelector('p').textContent = text
    const anchor = note.querySelector('a'), pair = note.querySelector('button')
    anchor.hidden = !play
    if (play) anchor.href = play
    if (pair) pair.hidden = !page
    note.hidden = false
  }
  async function openLink() {
    clearMessages()
    let url
    try { url = publicLink(link.value) } catch (failure) {
      error.textContent = failure.message
      link.focus()
      return
    }
    const known = find(url)
    if (known && !known.port) return explain(known.title + ' already works in VR', 'Open it in Quest Browser to play.', known.url)
    if (url.hostname.endsWith('.' + playHost) || (url.origin === location.origin && /^\/ports\/[\w-]+\/$/.test(url.pathname))) {
      return explain('This game is already ported', 'Open it in Quest Browser to play.', url.href)
    }
    if (!isArchive(url)) {
      return explain((known ? known.title : 'This link') + ' is a web page, not a game file',
        'A play page can’t be converted from its link. If you made the game or have permission, export its web build as a ZIP and choose it above.' +
        (localMode ? '' : ' You can also try the original page through a computer.'), '', true)
    }
    let name = url.pathname.split('/').pop()
    try { name = decodeURIComponent(name) } catch { /* Keep the encoded name. */ }
    if (await fetchGame(url.href, name, 'start')) show('ready')
  }

  async function openSamples() {
    const list = $('#port-samples'), status = $('#port-samples-status'), retry = $('#port-samples-retry')
    show('samples')
    status.textContent = ''
    retry.hidden = true
    if (list.children.length) return
    status.textContent = 'Loading examples…'
    let games
    try {
      const response = await fetch('/ports/catalog.json')
      if (!response.ok) throw Error()
      games = (await response.json()).filter(game => /^[\w-]+$/.test(game.id) && modeHints[game.mode] && typeof game.title === 'string')
      if (!games.length) throw Error()
    } catch {
      status.textContent = 'Could not load the examples. Check your connection and try again.'
      retry.hidden = false
      return
    }
    status.textContent = ''
    list.replaceChildren(...games.map(game => {
      const convert = make('button', { type: 'button', className: 'pill solid', textContent: 'Convert' })
      convert.setAttribute('aria-label', 'Convert ' + game.title)
      convert.onclick = async () => {
        if (!await fetchGame('/ports/' + game.id + '.zip', game.title, 'samples')) return
        setMode(game.mode)
        void convertSource()
      }
      const play = make('a', { className: 'pill glass', href: '/ports/' + game.id + '/', textContent: 'Play in VR' })
      play.setAttribute('aria-label', 'Play ' + game.title + ' in VR')
      return make('li', {}, make('strong', { textContent: game.title }),
        make('p', { textContent: game.description || '' }),
        make('small', { textContent: game.controls ? 'Original controls: ' + game.controls : '' }),
        make('div', { className: 'row' }, convert, play))
    }))
  }

  async function convertSource(useAI = false) {
    const units = $('#port-units')
    if (!units.checkValidity()) { $('#port-advanced').open = true; show('ready', false); units.reportValidity(); return }
    const current = source
    settings = { mode: $('[name=mode]:checked').value, units: Number(units.value) }
    result = release = undefined
    const signal = begin(useAI ? 'Claude Opus is reading the code structure…' : 'Adding VR to ' + current.name + '…', 'Converting')
    try {
      const code = await loadAsset('/openvr-adapter.js', 'the VR controls')
      if (signal.aborted) return
      const converted = await convertInWorker(current.bytes, {
        adapter: code, mode: settings.mode, unitsPerMeter: settings.units, ...(!useAI && bindings && { bindings }),
      }, {
        signal, useAI,
        onBindings(found) {
          bindings = found
          $('#port-progress').textContent = 'Adding VR to ' + current.name + '…'
        },
      })
      if (signal.aborted) return
      result = converted
      finish()
    } catch (failure) {
      if (signal.aborted) return
      bindings = undefined // Try the next conversion without a suggestion that didn't work.
      $('#port-failure').textContent = failure?.message || 'Something went wrong. Try again.'
      adaptation = failure?.assistable && !localMode ? undefined : portHint(failure ?? {})
      $('#port-hint').textContent = adaptation ?? ''
      $('#port-adapt').hidden = !adaptation
      $('#port-retry').hidden = !!adaptation
      $('#port-manual').hidden = true
      if (!localMode) $('#port-ai').hidden = !failure?.assistable
      show('failed')
    }
  }

  function gameTitle() { return result.report.title || source.name.replace(/\.(zip|html?)$/i, '') }
  function finish() {
    const { warnings = [] } = result.report
    $('#port-summary').textContent = gameTitle() + ' is converted for ' +
      (settings.mode === 'first-person' ? 'first-person' : 'third-person') + ' VR. Play it on your Quest to check how it feels.'
    const box = $('#port-warnings')
    box.hidden = !warnings.length
    box.querySelector('summary').textContent = warnings.length === 1 ? '1 thing to check' : warnings.length + ' things to check'
    box.querySelector('ul').replaceChildren(...warnings.map(text => make('li', { textContent: text.message ?? text })))
    if (localMode) {
      $('#port-cap').hidden = false
      $('#port-cap').textContent = 'Download the ZIP and serve its extracted files on a separate HTTPS site. Open that site in Quest Browser and choose Enter VR.'
      show('done')
      return
    }
    const large = source.bytes.length > hosted.maxPublish
    $('#port-publish').hidden = large
    $('#port-cap').hidden = !large
    $('#port-cap').textContent = 'Publishing works for ZIPs up to ' + formatSize(hosted.maxPublish) + '. This one is ' +
      formatSize(source.bytes.length) + ', so download it and upload it to any HTTPS web host.'
    $('#port-view').hidden = true
    $('#port-publish-error').textContent = ''
    show('done')
  }

  let uploading = false
  const keepOpen = event => event.preventDefault() // Leaving mid-upload would lose the delete key.
  async function publishGame() {
    if (uploading) return
    const button = $('#port-publish-button'), label = button.querySelector('span'), current = result
    uploading = button.disabled = true
    label.textContent = 'Publishing…'
    $('#port-publish-error').textContent = ''
    addEventListener('beforeunload', keepOpen)
    let item, failure
    try { item = await hosted.publish(source.bytes, { title: gameTitle(), ...settings, bindings }) } catch (reason) { failure = reason }
    removeEventListener('beforeunload', keepOpen)
    uploading = button.disabled = false
    label.textContent = 'Publish and play'
    refresh()
    if (result !== current) return // Another game is open. The link is under Your published games.
    if (failure) { $('#port-publish-error').textContent = failure.message; return }
    release = item
    $('#port-publish').hidden = true
    $('#port-view').hidden = false
    if (view !== 'done' || !root.parentElement.open) return
    published = true
    openReleases()
    if (hosted.isSaved(item.id) && await supports('immersive-vr') && view === 'releases' && root.parentElement.open) location.assign(item.url)
  }

  function openReleases() {
    $('#port-releases-error').textContent = $('#port-releases-status').textContent = ''
    renderReleases()
    show('releases')
  }
  function renderReleases() {
    const items = hosted.releases()
    $('#port-releases-help').textContent = !items.length ? 'You have no published games in this browser.' :
      items.every(item => hosted.isSaved(item.id)) ? 'Open a link in Quest Browser to play. Delete keys are saved only in this browser, so clearing its data means you can’t delete these games.' :
      'This browser is blocking storage. Copy your link and delete any game you don’t want before closing this page.'
    $('#port-releases').replaceChildren(...items.map(item => {
      const input = make('input', { readOnly: true, value: item.url, onfocus: () => input.select() })
      input.setAttribute('aria-label', 'Link to ' + item.title)
      const copy = make('button', { type: 'button', className: 'pill glass', textContent: 'Copy' })
      copy.setAttribute('aria-label', 'Copy link to ' + item.title)
      copy.onclick = () => copyText(copy, item.url, $('#port-releases-status'), 'Link copied.', () => input.focus())
      const play = make('a', { className: 'pill solid', href: item.url, target: '_blank', rel: 'noopener noreferrer', textContent: 'Play now' })
      play.setAttribute('aria-label', 'Play ' + item.title)
      const erase = make('button', { type: 'button', className: 'pill glass', textContent: 'Delete' })
      erase.setAttribute('aria-label', 'Delete ' + item.title)
      let armed = false
      erase.onblur = () => { if (!erase.disabled) { armed = false; erase.textContent = 'Delete'; erase.classList.remove('danger') } }
      erase.onclick = async () => {
        if (!armed) {
          armed = true
          erase.textContent = 'Delete for everyone?'
          erase.classList.add('danger')
          $('#port-releases-status').textContent = 'Press again to delete ' + item.title + ' for everyone.'
          return
        }
        erase.disabled = true
        erase.textContent = 'Deleting…'
        $('#port-releases-error').textContent = ''
        try {
          await hosted.remove(item)
          if (release?.id === item.id) {
            release = undefined
            $('#port-publish').hidden = false
            $('#port-view').hidden = true
          }
          published = false
          renderReleases()
          if (view === 'releases') {
            show('releases')
            $('#port-releases-status').textContent = item.title + ' was deleted.'
          }
        } catch (failure) {
          erase.disabled = armed = false
          erase.textContent = 'Delete'
          erase.classList.remove('danger')
          $('#port-releases-error').textContent = failure.message
        }
      }
      return make('li', {}, make('strong', { textContent: item.title }),
        make('div', { className: 'port-field' }, input, copy), make('div', { className: 'row' }, play, erase))
    }))
  }

  function save() {
    const name = gameTitle().normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'game'
    const url = URL.createObjectURL(new Blob([result.bytes], { type: 'application/zip' }))
    make('a', { href: url, download: name + '-vr.zip' }).click()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  function openAgent() {
    if (view === 'working') task.abort()
    $('#port-prompt').hidden = true
    show('agent')
  }
  const instructions = localMode ? localPrompts : prompts
  function copyPrompt(button, text, target, status) {
    const box = $(target + '-text')
    $(target).hidden = true
    void copyText(button, text, $(status), 'Prompt copied. Paste it into your agent.', () => {
      box.value = text
      $(target).hidden = false
      box.focus()
      box.select()
      box.scrollTop = 0
    })
  }
  for (const button of root.querySelectorAll('[data-prompt]')) button.onclick = () => {
    copyPrompt(button, instructions[button.dataset.prompt], '#port-prompt', '#port-agent-status')
  }

  const actions = {
    agent: openAgent,
    'copy-port': () => copyPrompt($('[data-act=copy-port]'), instructions.port + '\n\n' + adaptation, '#port-manual', '#port-copy-status'),
    again: () => again?.(),
    resume: () => show(result ? 'done' : 'ready'),
    choose: () => $('#port-file').click(),
    reset, cancel, download: save, samples: openSamples,
    settings: () => show('ready'),
    retry: () => convertSource(),
    back() {
      if (view === 'failed' || view === 'done') show('ready')
      else if (view === 'releases' && result) show('done')
      else show('start')
    },
  }
  if (!localMode) {
    $('#port-mcp').value = 'https://' + libraryHost + '/mcp'
    actions.mcp = () => {
      const address = $('#port-mcp')
      void copyText($('[data-act=mcp]'), address.value, $('#port-agent-status'), 'Address copied.', () => { address.focus(); address.select() })
    }
    actions.releases = () => { published = false; openReleases() }
    actions.ai = () => convertSource(true)
    actions.computer = () => computer()
    actions['computer-link'] = () => computer(link.value.trim())
    $('#port-publish').onsubmit = event => { event.preventDefault(); void publishGame() }
  }
  root.addEventListener('click', event => actions[event.target.closest('[data-act]')?.dataset.act]?.())
  $('#port-file').onchange = event => choose(event.target.files[0])
  $('#port-link').onsubmit = event => { event.preventDefault(); void openLink() }
  $('#port-setup').onsubmit = event => { event.preventDefault(); void convertSource() }
  link.oninput = clearMessages
  for (const input of root.querySelectorAll('[name=mode]')) input.onchange = () => setMode(input.value)
  setMode('first-person')

  root.parentElement.addEventListener('close', () => { if (view === 'working') cancel() })
  show('start', false)
  return {
    focus: () => title.focus({ preventScroll: true }),
    refresh,
    agent: openAgent,
    start: () => { if (view === 'agent') show('start'); else title.focus({ preventScroll: true }) },
    draft: openDraft,
    /** drop is a file, or an Error that explains why there isn't one. */
    drop(drop) {
      if (!(drop instanceof Error)) return choose(drop)
      task?.abort()
      clearMessages()
      show('start')
      error.textContent = drop.message
    },
  }
}
