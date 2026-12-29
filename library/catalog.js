import { localMode } from './services.js'

// Never import a publisher’s code into the account origin. The static build
// can use a developer’s own catalog.json without contacting OpenVR.
export const games = []
export const art = game => game.cover || game.banner || '/assets/icon.svg?cube'
export const mode = game => game.webxr === false ? 'Browser' : 'WebXR'

function address(value) {
  if (typeof value !== 'string' || !value) return
  const url = new URL(value, location.origin)
  if (url.username || url.password) return
  if (url.protocol === 'https:' || (localMode && url.origin === location.origin)) return url.href
}

function listing(item) {
  if (!item || typeof item.title !== 'string' || !item.title.trim() ||
      typeof item.id !== 'string' || !/^[a-z0-9_-]{1,80}$/i.test(item.id)) return
  const url = address(item.url)
  if (!url) return
  const preview = address(item.preview)
  const webxr = item.webxr !== false
  return {
    id: item.id, title: item.title, by: item.publisher || '', genre: item.genre || 'Game',
    summary: item.description || '', how: item.how || item.controls || (webxr
      ? 'Play in your browser or open this page on your headset.' : 'Play this game in your browser.'),
    url, webxr, cover: address(item.cover), banner: address(item.banner),
    preview: preview && new URL(preview).origin !== location.origin ? preview : null,
  }
}

export async function loadCatalog() {
  const entries = new Map(), cursors = new Set()
  let path = localMode ? '/catalog.json' : '/api/catalog'
  while (path) {
    const res = await fetch(path, { credentials: 'omit', cache: 'no-store' })
    if (!res.ok) throw new Error('Catalog unavailable')
    const data = await res.json()
    if (!Array.isArray(data.games)) throw new Error('Invalid catalog')
    for (const item of data.games) {
      try {
        const game = listing(item)
        if (game && !entries.has(game.id)) entries.set(game.id, game)
      } catch { /* Skip malformed records without losing the whole catalog. */ }
    }
    if (localMode || !data.cursor || typeof data.cursor !== 'string' || cursors.has(data.cursor)) break
    cursors.add(data.cursor)
    path = '/api/catalog?cursor=' + encodeURIComponent(data.cursor)
  }
  // A failed fetch can be retried without duplicating part of the first page.
  games.splice(0, games.length, ...entries.values())
}
