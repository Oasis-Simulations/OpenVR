// Download game files or a draft as data. Never execute imported code in the launcher.
export const MB = 1024 * 1024
export const maxImport = 100 * MB // Matches the converter's own limit.
export const maxPage = 4 * MB

export function formatSize(bytes) {
  if (bytes < MB / 10) return Math.max(1, Math.round(bytes / 1024)) + ' KB'
  return Number((bytes / MB).toFixed(bytes < 10 * MB ? 1 : 0)) + ' MB'
}

// A page cannot resolve DNS, so accept only ordinary public host names here.
// Fetches also omit credentials, refuse redirects and need the host's CORS consent.
export function publicLink(value) {
  let url
  try { url = new URL(value.trim()) } catch { throw Error('Paste a full link that starts with https://.') }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) {
    throw Error('Use a public HTTPS link without a sign-in or custom port.')
  }
  const host = url.hostname.replace(/\.$/, '')
  if (!host.includes('.') || /^[\d.]+$/.test(host) || host.startsWith('[') ||
      /\.(localhost|local|internal|intranet|lan|home|corp|private|test|invalid|home\.arpa)$/.test(host)) {
    throw Error('Use a public website link. Local and private addresses aren’t supported.')
  }
  url.hash = ''
  return url
}
export const isArchive = url => /\.zip$/i.test(url.pathname)
export const isHTML = url => /\.html?$/i.test(url.pathname)

function checkZip(bytes) {
  if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 3 || bytes[3] !== 4) {
    throw Error('That file isn’t a ZIP or an HTML page. Export the game’s web build as a ZIP and try again.')
  }
  return bytes
}
const tooLarge = () => Error('That ZIP is over ' + formatSize(maxImport) + '. Choose a smaller web build.')

/** Take the file from a drop. Call it during the event, because the browser clears the drop afterwards. */
export function droppedFile({ files, items }) {
  if (files.length > 1) throw Error('Drop one file at a time. If your game has several files, ZIP the whole folder first.')
  if (items[0]?.webkitGetAsEntry?.()?.isDirectory) throw Error('That’s a folder. Compress it into a ZIP, then drop the ZIP here.')
  if (!files.length) throw Error('Nothing was dropped. Save the file to your device and try again.')
  return files[0]
}

const pageTooLarge = () => Error('That HTML page is over ' + formatSize(maxPage) + '. Put its images, models and sounds in separate files and ZIP the folder.')
function checkPage(html) {
  if (new Blob([html]).size > maxPage) throw pageTooLarge()
  if (!html.trim() || html.includes('\0')) throw Error('That HTML page is empty or damaged. Save it again and try once more.')
  return html
}

/** Returns { zip } for a web build or { html } for a single page. */
export async function readFile(file) {
  const page = /\.html?$/i.test(file.name)
  if (page && file.size > maxPage) throw pageTooLarge()
  if (file.size > maxImport) throw tooLarge()
  let data
  try { data = await file.arrayBuffer() } catch { throw Error('Could not read that file. Choose it again.') }
  return page ? { html: checkPage(new TextDecoder().decode(data)) } : { zip: checkZip(new Uint8Array(data)) }
}

/** Collect a game that someone's agent prepared. Treat everything in it as untrusted. */
export async function fetchDraft(token, signal) {
  const retry = message => Object.assign(Error(message), { retry: true })
  const expired = 'This draft link is incomplete or has expired. Drafts last 30 minutes. Ask your agent for a new link.'
  if (!/^[\w-]{43}$/.test(token)) throw Error(expired)
  let response, draft
  try {
    response = await fetch('/api/draft', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
      signal, credentials: 'omit', redirect: 'error', cache: 'no-store',
    })
    if (response.ok) draft = await response.json()
  } catch (error) {
    if (signal.aborted) throw error
    throw retry('Could not load the draft. Check your connection and try again.')
  }
  if ([400, 404, 410].includes(response.status)) throw Error(expired)
  if (!response.ok) throw retry('Drafts are unavailable right now. Try again in a moment.')
  if (typeof draft?.html !== 'string') throw Error('This draft is damaged. Ask your agent for a new link.')
  const units = draft.unitsPerMeter
  return {
    html: checkPage(draft.html), mode: draft.mode === 'third-person' ? 'third-person' : 'first-person',
    units: typeof units === 'number' && units >= 0.001 && units <= 10_000 ? Number(units.toFixed(6)) : 1,
  }
}

// Extension selects the limit before any bytes arrive. HTML takes the same
// packing path as a local file. Never follow a link to discover missing assets.
export async function download(link, { signal, progress }) {
  const url = publicLink(link)
  const page = isHTML(url)
  if (!page && !isArchive(url)) throw Error('Choose a direct ZIP or HTML file link.')
  const kind = page ? 'HTML game' : 'ZIP'
  const limit = page ? maxPage : maxImport
  const over = page ? pageTooLarge : tooLarge
  const blocked = 'Could not download that ' + kind + '. Its website may block direct downloads. Download it yourself, then choose the file.'
  let response
  try {
    response = await fetch(url.href, {
      signal, mode: 'cors', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store',
    })
  } catch (error) {
    if (signal.aborted) throw error
    throw Error(blocked)
  }
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    throw Error(response.status === 404 ? 'There’s no ' + kind + ' at that link. Check the address.' : blocked)
  }
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body.cancel()
    throw over()
  }
  // The declared length may be missing or wrong. Count what actually arrives.
  const reader = response.body.getReader(), parts = []
  let size = 0
  while (true) {
    let part
    try { part = await reader.read() } catch (error) {
      if (signal.aborted) throw error
      throw Error('The download stopped early. Try again.')
    }
    if (part.done) break
    size += part.value.length
    if (size > limit) {
      await reader.cancel()
      throw over()
    }
    parts.push(part.value)
    progress(size)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const part of parts) { bytes.set(part, offset); offset += part.length }
  return page ? checkPage(new TextDecoder().decode(bytes)) : checkZip(bytes)
}
