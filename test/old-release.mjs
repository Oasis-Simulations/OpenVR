// OpenVR once hosted games without an account. New ones can no longer be made,
// but their links and deletion tokens must keep working. Write one exactly as
// the retired endpoint did.
import { createHash, randomBytes } from 'node:crypto'
import { newId, packFiles } from '../library/server/releases.mjs'

export async function oldRelease(store, files, ledger) {
  const id = newId(), deleteToken = randomBytes(32).toString('base64url')
  const hash = text => createHash('sha256').update(text).digest('hex')
  const { entries, size, pack } = packFiles(files)
  const manifest = Buffer.from(JSON.stringify({ version: 1, deleteHash: hash(deleteToken), size, files: entries }))
  ledger?.set(hash(id), pack.length + manifest.length)
  await store.put(`releases/${id}/pack`, pack, 'application/octet-stream')
  await store.put(`releases/${id}/manifest.json`, manifest, 'application/json')
  return { id, deleteToken, url: `https://${id}.play.openvr.dev/` }
}
