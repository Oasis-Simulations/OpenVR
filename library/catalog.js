import { localMode } from './services.js'

// A catalog lists launch destinations only. Never import a publisher's code into
// the account origin. The static SDK build can use a developer's own catalog.json.
export const games = []
export const art = game => game.cover || '/assets/icon.svg'
export const mode = () => 'WebXR'

function address(value) {
  if (typeof value !== 'string' || !value) return
  const url = new URL(value, location.origin)
  if (url.username || url.password) return
  if (url.protocol === 'https:' || (localMode && url.origin === location.origin)) return url.href
}

export async function loadCatalog() {
  const res = await fetch(localMode ? '/catalog.json' : '/api/catalog', { credentials: 'omit', cache: 'no-store' })
  if (!res.ok) throw new Error('Catalog unavailable')
  const data = await res.json()
  if (!Array.isArray(data.games)) throw new Error('Invalid catalog')
  const ids = new Set()
  for (const item of data.games) {
    if (!item || typeof item.title !== 'string' || !item.title.trim() ||
        !/^[a-z0-9_-]{1,80}$/i.test(item.id) || ids.has(item.id)) continue
    try {
      const url = address(item.url)
      if (!url) continue
      const preview = address(item.preview)
      games.push({
        id: item.id, title: item.title, by: item.publisher || '', genre: item.genre || 'VR',
        summary: item.description || '', how: item.how || 'Play here in your browser or open this page on your headset.',
        url, cover: address(item.cover),
        preview: preview && new URL(preview).origin !== location.origin ? preview : null,
      })
      ids.add(item.id)
    } catch { /* Skip malformed records without losing the whole catalog. */ }
  }
}
