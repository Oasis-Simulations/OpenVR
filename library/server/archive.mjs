// Exact creator-provided ZIPs live separately from playable bytes. No file
// entry or request path ever resolves to an archive key.
import { limits } from '../../cli/review.mjs'

const archiveKey = (id, part) => `releases/${id}/archive/${part}`

export function validHashes(hashes, bytes) {
  return Array.isArray(hashes) && hashes.length === Math.ceil(bytes / limits.chunk) &&
    hashes.every(h => typeof h === 'string' && /^[a-f0-9]{64}$/.test(h))
}

export async function saveArchivePart(store, id, part, bytes) {
  const key = archiveKey(id, part)
  try { await store.put(key, bytes, 'application/octet-stream') }
  catch (error) {
    // A failed response may follow a successful immutable write.
    const saved = await store.read(key)
    if (!saved || !Buffer.from(saved).equals(bytes)) throw error
  }
}

export function removeArchivePart(store, id, part) {
  return store.remove(archiveKey(id, part))
}

export async function removeArchive(store, id, size, chunk) {
  if (!size) return
  if (!Number.isSafeInteger(size) || size <= 0 || size > limits.zip || !(chunk > 0)) throw Error('Invalid archive metadata')
  const count = Math.ceil(size / chunk)
  for (let first = 0; first < count; first += 100) {
    const keys = Array.from({ length: Math.min(count - first, 100) }, (_, i) => archiveKey(id, first + i))
    if (store.removeMany) await store.removeMany(keys)
    else await Promise.all(keys.map(key => store.remove(key)))
  }
}
