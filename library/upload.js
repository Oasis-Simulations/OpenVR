import { limits, uploadGame } from '../cli/upload.mjs'

const prompts = {
  deploy: 'Deploy the game in this project folder to OpenVR. Install or update the OpenVR CLI if needed, then run setup. Read our agent guide and the CLI package’s AGENTS.md. Sign in only with my approval. Ask before every deploy or publish. Review does not publish an update automatically.',
  prepare: 'Prepare this game for browser upload, but do not deploy it. Export static files with index.html at the top and relative paths. Stay within the OpenVR upload limits and ask before removing anything to fit. Write openvr.json beside index.html without a build section, leaving unspecified metadata on Auto. Test it from a local server, then provide the folder path and a ZIP of its contents.',
  build: 'Build a browser game with me and prepare it for OpenVR. Before building, ask for my game idea. If I do not have one, suggest three concepts, each with a genre, core loop, hook, and visual direction, and wait for my choice. Prioritize stable performance on average laptops. Follow OpenVR limits and agent documentation. Install or update the OpenVR CLI if needed and run setup. Ask before authorization, deployment, or publication.',
}
const install = 'npm i -g https://openvr.dev/cli.tgz'
const stages = {
  validating: 'Validating files', packaging: 'Packaging game', uploading: 'Uploading privately', checking: 'Server checks',
  preview: 'Private preview ready', reviewing: 'Automatic review', ready: 'Ready to publish', failed: 'Review needs attention',
  published: 'Published',
}

function element(tag, text, className) {
  const node = document.createElement(tag)
  if (text) node.textContent = text
  if (className) node.className = className
  return node
}
function block(className, ...children) {
  const box = element('div', '', className)
  box.append(...children)
  return box
}
function button(label, handler, className) {
  const b = element('button', label, className)
  b.type = 'button'
  b.addEventListener('click', handler)
  return b
}
function link(label, href) {
  const a = element('a', label)
  a.href = href
  return a
}
function field(label, input) {
  const wrapper = element('label', label)
  wrapper.append(input)
  return wrapper
}
const muted = text => element('p', text, 'muted')
const size = bytes => {
  const unit = bytes >= 2 ** 30 ? 3 : bytes >= 2 ** 20 ? 2 : bytes >= 1024 ? 1 : 0
  return (bytes / 1024 ** unit).toLocaleString('en-US', { maximumFractionDigits: 1 }) + ' ' + ['B','KB','MB','GB'][unit]
}

function copyable(text, description) {
  const command = Boolean(description)
  const content = element(command ? 'code' : 'p', text)
  const label = command ? 'Copy' : 'Copy prompt'
  const copy = button(label, async () => {
    let result = 'Copied'
    try { await navigator.clipboard.writeText(text) }
    catch {
      const selection = window.getSelection(), range = document.createRange()
      range.selectNodeContents(content)
      selection.removeAllRanges()
      selection.addRange(range)
      result = 'Selected for copy'
    }
    copy.textContent = result
    setTimeout(() => { copy.textContent = label }, 1800)
  }, command ? 'up-copy' : 'primary')
  if (command) {
    copy.setAttribute('aria-label', 'Copy ' + text)
    return block('up-command', block('up-code', content, muted(description)), copy)
  }
  return block('up-prompt', content, copy)
}

// Chromium folder drags expose entries in batches. Drain every batch before
// advancing, preserving paths and rejecting dropped roots we cannot inspect.
async function droppedSource(transfer, signal) {
  const items = Array.from(transfer.items || []).filter(item => item.kind === 'file')
  if (items.length > 1 || transfer.files.length > 1) throw Error('Drop one game folder or one ZIP at a time.')
  const entry = items[0]?.webkitGetAsEntry?.()
  if (!entry?.isDirectory) return fromZip(transfer.files[0])
  const files = [], stack = [{ node: entry, prefix: '' }]
  let count = 0
  while (stack.length) {
    signal.throwIfAborted()
    const { node, prefix } = stack.pop()
    if (++count > limits.entries * 2 || prefix.length > 512) throw Error('This folder has too many entries or nested folders.')
    if (node.isFile) {
      const file = await new Promise((resolve,reject) => node.file(resolve, reject))
      files.push({ path: prefix + node.name, file })
      if (files.length > limits.entries + 1) throw Error('This game has more than 25,000 files.')
    } else {
      const reader = node.createReader()
      for (;;) {
        const batch = await new Promise((resolve,reject) => reader.readEntries(resolve, reject))
        if (!batch.length) break
        if (batch.length + stack.length > limits.entries * 2) throw Error('This folder has too many entries.')
        for (const child of batch) stack.push({ node: child, prefix: node === entry ? '' : prefix + node.name + '/' })
      }
    }
  }
  return fromFolder(files, entry.name)
}
function fromZip(file) {
  if (!file || !/\.zip$/i.test(file.name)) throw Error('Choose a built game ZIP or use Choose folder.')
  if (file.size > limits.zip) throw Error('The ZIP exceeds 4 GB. Reduce the export or choose the built folder.')
  return { zip:file, name:file.name, bytes:file.size }
}
function fromFolder(files, name) {
  if (!files.length) throw Error('The selected folder is empty.')
  return { files, name:name || 'Game folder', bytes:files.reduce((n,item) => n + (item.file || item).size, 0) }
}

export function uploadScreen({ root, request, account, data, project, file, navigate, signal }) {
  const main = block('up-screen')
  const tabs = block('up-tabs'), choices = block('up-choices'), body = block('up-body')
  const mode = block('up-mode', tabs, choices)
  const info = element('div', '', 'up-summary')
  const quota = data.limits || limits
  const intro = project ? 'Updating ' + project.title : 'New game'
  info.append(element('strong', intro), muted('@' + account.handle + ' · ' + (quota.usedProjects || 0) + ' of ' + quota.projects +
    ' games · ' + size(quota.usedBytes || 0) + ' stored'))
  main.append(mode, info, body)
  root.replaceChildren(main)

  const previous = new Set(data.projects.flatMap(p => p.deployments?.map(d => d.id) || []))
  let source, selection = 0, job, watching = false, timer, activeId, activity
  let page = file || project?.deployments?.some(d => d.review === 'pending') ? 'drop' : 'cli'
  const message = element('p', '', 'error')
  message.setAttribute('role','alert')
  message.hidden = true
  const status = element('p')
  status.setAttribute('role','status')
  const progress = document.createElement('progress')
  progress.max = 1
  progress.setAttribute('aria-label','Upload progress')
  const waiting = block('up-wait', element('h3', 'Your first upload starts here'))
  const waitingStatus = element('p', 'Waiting for your agent', 'up-listening')
  waitingStatus.setAttribute('role', 'status')
  const waitingCopy = muted('Keep this page open. Your deployment will appear here as soon as the upload begins.')
  const currentLink = link('Track deployment', '#')
  currentLink.hidden = true
  waiting.append(waitingStatus, waitingCopy, currentLink)

  function listen() {
    clearTimeout(timer)
    if (watching || signal.aborted || page === 'drop') return
    timer = setTimeout(refresh, 3500)
  }
  async function refresh() {
    if (watching || signal.aborted || page === 'drop') return
    if (document.hidden) { listen(); return }
    watching = true
    try {
      const updated = await request()
      if (signal.aborted) return
      const rows = updated.projects.filter(p => !project || p.id === project.id).flatMap(p =>
        (p.deployments || []).filter(d => !previous.has(d.id) && (!d.uploader || d.uploader === account.id)).map(d => ({ d, p })))
      const row = rows.sort((a,b) => b.d.createdAt.localeCompare(a.d.createdAt))[0]
      if (row) {
        const { d, p } = row
        waitingStatus.textContent = stages[d.stage] || d.stage
        waitingCopy.textContent = p.title + (d.stage === 'uploading' ? ' · ' + size(d.loaded) + ' of ' + size(d.total) : '')
        currentLink.href = '#deployment/' + d.id
        currentLink.hidden = false
      } else {
        waitingStatus.textContent = 'Waiting for your agent'
        waitingCopy.textContent = 'Keep this page open. Your deployment will appear here as soon as the upload begins.'
        currentLink.hidden = true
      }
    } catch (error) {
      waitingStatus.textContent = 'Reconnecting'
      waitingCopy.textContent = error.message + ' We’ll check again automatically.'
    } finally { watching = false; listen() }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh() }, { signal })
  signal.addEventListener('abort', () => { clearTimeout(timer); job?.abort() }, { once:true })

  function switchPage(next) {
    if (job) return
    page = next
    choices.hidden = page === 'build'
    for (const [b, active] of [[upload, page !== 'build'],[build, page === 'build'],[cli, page === 'cli'],[drop, page === 'drop']]) {
      b.setAttribute('aria-pressed', String(active))
    }
    const column = block('up-column')
    if (page === 'drop') {
      body.replaceChildren(dropPane)
      body.classList.add('up-one')
    } else {
      body.classList.remove('up-one')
      const note = project ? ' Before deployment, confirm the target game and run openvr link ' + project.id + '.' :
        ' For an existing game, link its ID before deploying.'
      const prompt = (page === 'build' ? prompts.build : prompts.deploy) +
        ' Read https://openvr.dev/agents.md. Install with ' + install + '. Confirm the account @' + account.handle + '.' +
        note
      column.append(element('h3', page === 'build' ? 'Build with your agent' : 'Hand it to your agent'), copyable(prompt))
      const guide = muted('Use Claude Code, Codex, Cursor or OpenCode. ')
      guide.append(link('Read the agent guide', '/agents.md'))
      column.append(guide)
      if (page === 'cli') {
        const steps = [
          [install, 'Install or update the OpenVR CLI.'],
          ['openvr setup', 'Configure supported agent skills or skip them with --no-skills.'],
          ['openvr login', 'Authorize this terminal from your browser.'],
          ['openvr init .', 'Create openvr.json and detect build settings.'],
          ...(project ? [['openvr link ' + project.id, 'Link this folder to ' + project.title + '.']] : []),
          ['openvr check . --build', 'Build and validate the export locally.'],
          ['openvr deploy .', 'Build, package and upload a private release.'],
          ['openvr status --watch', 'Follow server checks and automatic review.'],
        ]
        column.append(element('h3','Run it yourself','up-manual'), muted('Builds may run project scripts or install dependencies. Use --no-install to skip CLI dependency installation.'))
        if (!project) column.append(muted('On a fresh checkout, run openvr link GAME_ID before deploying an existing game.'))
        column.append(block('up-commands', ...steps.map(([text,description]) => copyable(text, description))))
      }
      const side = block('up-side', waiting, muted('Uploads stay private until you publish. A live release keeps running while you test an update.'))
      body.replaceChildren(column, side)
    }
    listen()
  }
  const upload = button('Upload', () => switchPage(source ? 'drop' : 'cli'))
  const build = button('Build', () => switchPage('build'))
  const cli = button('CLI', () => switchPage('cli'))
  cli.append(element('span','Recommended'))
  const drop = button('Drop', () => switchPage('drop'))
  tabs.append(upload, build)
  choices.append(cli, drop)
  const controls = [upload,build,cli,drop]

  function errorText(error) {
    message.hidden = !error
    message.textContent = error ? [error.message, error.fix].filter(Boolean).join(' ') : ''
  }
  async function choose(read) {
    if (job) return
    const id = ++selection
    switchPage('drop')
    errorText(null)
    // Never leave the previously approved build armed while inspecting
    // another directory, even if that directory turns out to be unreadable.
    consent.checked = false
    submit.disabled = true
    details.hidden = true
    source = undefined
    zoneTitle.textContent = 'Reading files…'
    try {
      const candidate = await read()
      if (id !== selection || signal.aborted) return
      source = candidate
      retention.hidden = !source.zip
      retention.textContent = source.zip ?
        'OpenVR stores this original ZIP (' + size(source.bytes) + ') privately until the release is removed. Both the ZIP and the playable files count toward your storage limit. To upload only playable files, choose a folder.' : ''
      submit.textContent = 'Upload privately'
      details.hidden = false
      activity.hidden = true
    } catch (error) { if (id === selection) errorText(error) }
    finally {
      if (selection === id) {
        zoneTitle.textContent = source?.name || 'Drop your game folder here'
        zoneCopy.textContent = source ? (source.files ? source.files.length + ' files' : 'ZIP') + ' · ' + size(source.bytes) :
          'Choose the built web export with index.html at the top and relative asset paths.'
      }
    }
  }
  function picker(label, directory) {
    const input = document.createElement('input')
    input.type = 'file'
    input.hidden = true
    if (directory) input.webkitdirectory = true
    else input.accept = '.zip,application/zip'
    input.setAttribute('aria-label', label)
    input.onchange = () => {
      const list = Array.from(input.files)
      input.value = ''
      if (list.length) choose(() => directory ? fromFolder(list, list[0].webkitRelativePath?.split('/')[0]) : fromZip(list[0]))
    }
    const open = button(label, () => input.click(), directory ? 'primary' : '')
    controls.push(open)
    return [input,open]
  }
  const zoneTitle = element('h3','Drop your game folder here')
  const zoneCopy = muted('Choose the built web export with index.html at the top and relative asset paths.')
  const zone = block('up-zone', zoneTitle, zoneCopy, block('actions', ...picker('Choose folder', true), ...picker('Choose a .zip', false)))
  const bounds = muted('Up to 4 GB zipped, 5 GB unpacked, 25,000 files and 1 GB per file. Each game can store 12 releases and 12 GB.')
  const consent = document.createElement('input')
  consent.type = 'checkbox'
  const rights = field('', consent)
  rights.className = 'up-consent'
  rights.append('I have the rights to upload this game and its assets.')
  const submit = button('Upload privately', start, 'primary')
  submit.disabled = true
  consent.onchange = () => { submit.disabled = !consent.checked }
  const retention = element('p')
  const details = block('up-details', retention, rights, block('actions', submit))
  details.hidden = true
  const update = {}
  if (project?.versions.length) {
    update.type = document.createElement('select')
    for (const type of ['patch','minor','major']) update.type.add(new Option(type[0].toUpperCase() + type.slice(1), type))
    update.title = document.createElement('input')
    update.title.maxLength = 100
    update.notes = document.createElement('textarea')
    update.notes.rows = 3
    update.notes.maxLength = 4000
    details.prepend(block('up-fields', field('Update type',update.type), field('Update title (optional)',update.title)),
      field('Release notes (optional)',update.notes))
  }
  const pause = button('Cancel', () => job?.abort())
  const track = link('Track deployment','#')
  // Navigating this tab aborts its active packer and network requests.
  track.target = '_blank'
  track.rel = 'noopener noreferrer'
  activity = block('up-activity', status, progress, block('actions', track, pause))
  activity.hidden = true
  const helper = document.createElement('details')
  helper.className = 'up-helper'
  helper.append(element('summary', 'Ask an agent to prepare your files'), copyable(prompts.prepare + ' See https://openvr.dev/agents.md for the manifest and limits.'))
  const dropPane = block('up-column', zone, message, bounds,
    muted('Upload a finished web build. Keep source files, credentials and private data out. Your current release stays live until you publish an update.'),
    details, activity, helper)
  if (project) {
    const used = project.versions.reduce((sum, v) => sum + v.bytes, 0)
    bounds.textContent += ' This game has ' + project.versions.length + ' releases using ' + size(used) + '.'
  }
  if (project?.deployments.some(d => d.review === 'pending')) {
    dropPane.prepend(muted('Select the same export to resume. OpenVR skips parts already verified by the server.'))
  }

  function showProgress({ stage, loaded, total, deploymentId }) {
    if (signal.aborted) return
    status.textContent = (stages[stage] || stage) + (total && ['packaging','uploading'].includes(stage) ? ' · ' + size(loaded) + ' of ' + size(total) : '')
    if (total && ['packaging','uploading'].includes(stage)) progress.value = loaded / total
    else progress.removeAttribute('value')
    if (deploymentId) {
      activeId = deploymentId
      track.href = '#deployment/' + activeId
      track.hidden = false
    }
  }
  async function start() {
    if (!source || job || !consent.checked) return
    job = new AbortController()
    errorText(null)
    for (const b of controls) b.disabled = true
    details.hidden = true
    activity.hidden = false
    pause.hidden = false
    progress.hidden = false
    track.hidden = !activeId
    try {
      const result = await uploadGame({
        ...source, project, account:account.id, signal:job.signal, onProgress:showProgress,
        update:Object.fromEntries(Object.entries(update).map(([k,v]) => [k,v.value])),
        // A malformed folder never consumes a project slot.
        async resolveProject({ details }) {
          const title = (details.title || source.name.replace(/\.zip$/i,'').trim() || 'New game').slice(0,80)
          const created = await request({ action:'create', ...details, title, account:account.id })
          project = created.projects.find(p => p.id === created.project)
          if (!project) throw Error('Could not locate the new game. Check Your games before trying again.')
          return project
        },
      })
      if (!signal.aborted) navigate('deployment/' + result.deployment.id)
    } catch (error) {
      if (signal.aborted) return
      if (job.signal.aborted) status.textContent = 'Upload cancelled. Select this same build to resume.'
      else { status.textContent = activeId ? 'Upload paused' : 'Could not start the upload'; errorText(error) }
      progress.hidden = true
      pause.hidden = true
      submit.textContent = 'Try again'
      details.hidden = false
    } finally {
      job = null
      for (const b of controls) b.disabled = false
    }
  }

  const draggingFiles = e => e.dataTransfer?.types?.includes('Files')
  root.addEventListener('dragover', event => {
    if (!draggingFiles(event)) return
    event.preventDefault()
    if (!job && !main.classList.contains('up-over')) main.classList.add('up-over')
  }, { signal })
  root.addEventListener('dragleave', event => {
    if (!root.contains(event.relatedTarget)) main.classList.remove('up-over')
  }, { signal })
  root.addEventListener('drop', event => {
    main.classList.remove('up-over')
    if (!draggingFiles(event)) return
    event.preventDefault()
    choose(() => droppedSource(event.dataTransfer, signal))
  }, { signal })
  if (file) choose(() => fromZip(file))
  else switchPage(page)
}
