// Links published before hosting needed an account. The delete key never
// leaves this browser except to delete.
import { playHost } from './hosts.js'

const key = 'openvr.releases'
const address = id => 'https://' + id + '.' + playHost + '/'
const valid = item => item && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(item.id) && item.url === address(item.id) &&
  typeof item.deleteToken === 'string' && item.deleteToken && typeof item.title === 'string'

export function releases() {
  try {
    const items = JSON.parse(localStorage.getItem(key))
    return Array.isArray(items) ? items.filter(valid) : []
  } catch { return [] }
}

export async function remove({ id, deleteToken }) {
  let response
  try {
    response = await fetch('/api/release', { method: 'DELETE', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, deleteToken }), credentials: 'omit' })
  } catch { throw Error('Could not reach OpenVR. Check your connection and try again.') }
  // Already gone. Forget the local copy too.
  if (!response.ok && response.status !== 404 && response.status !== 410) {
    const result = await response.json().catch(() => null)
    throw Error(typeof result?.error === 'string' ? result.error : 'Could not delete the game. Try again.')
  }
  try { localStorage.setItem(key, JSON.stringify(releases().filter(item => item.id !== id))) } catch { /* Storage is blocked. */ }
}
