// Unlisted published games. The delete key never leaves this browser except to delete.
import { playHost } from './hosts.js'

const key = 'openvr.releases'
export const maxPublish = 4 * 1024 * 1024
let memory = [] // Keeps delete working until the page closes if storage is blocked.

const address = id => 'https://' + id + '.' + playHost + '/'
const valid = item => item && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(item.id) && item.url === address(item.id) &&
  typeof item.deleteToken === 'string' && item.deleteToken && typeof item.title === 'string'

function stored() {
  try {
    const items = JSON.parse(localStorage.getItem(key))
    return Array.isArray(items) ? items.filter(valid) : []
  } catch { return [] }
}
function write(items) {
  try { localStorage.setItem(key, JSON.stringify(items)); return true } catch { return false }
}
export function releases() {
  const items = stored()
  return [...memory.filter(item => !items.some(({ id }) => id === item.id)), ...items]
}
export const isSaved = id => stored().some(item => item.id === id)

async function request(method, headers, body, fallback) {
  let response
  try { response = await fetch('/api/release', { method, headers, body, credentials: 'omit' }) } catch {
    throw Error('Could not reach OpenVR. Check your connection and try again.')
  }
  const result = await response.json().catch(() => null)
  if (response.ok) return result
  throw Object.assign(Error(typeof result?.error === 'string' ? result.error : fallback), { status: response.status })
}

export async function publish(bytes, { title, mode, units, bindings }) {
  const headers = {
    'Content-Type': 'application/zip', 'X-OpenVR-Rights': 'confirmed',
    'X-OpenVR-Mode': mode, 'X-OpenVR-Units': String(units),
  }
  if (bindings) headers['X-OpenVR-Bindings'] = encodeURIComponent(JSON.stringify(bindings))
  const result = await request('POST', headers, bytes, 'Publishing didn’t work. Try again or download the ZIP.')
  const item = { id: result?.id, url: result?.url, deleteToken: result?.deleteToken, title }
  if (!valid(item)) throw Error('Publishing returned an unexpected response. Download the ZIP instead.')
  memory.unshift(item)
  write([item, ...stored()])
  return item
}

export async function remove({ id, deleteToken }) {
  try {
    await request('DELETE', { 'Content-Type': 'application/json' }, JSON.stringify({ id, deleteToken }),
      'Could not delete the game. Try again.')
  } catch (error) {
    // Already gone. Forget the local copy too.
    if (error.status !== 404 && error.status !== 410) throw error
  }
  memory = memory.filter(item => item.id !== id)
  write(stored().filter(item => item.id !== id))
}
