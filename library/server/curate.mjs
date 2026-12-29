// Offline operator tool, and the fallback for the admin page. Never bundled as
// an HTTP function.
import { openStore } from './releases.mjs'
import { ProjectError } from './projects.mjs'
import { curate, dismissReport, freeName, holdName, overview, takeOffline } from './moderation.mjs'

try {
  const store = await openStore()
  if (!store) throw new ProjectError(503, 'Set BLOB_READ_WRITE_TOKEN in the operator environment.')
  const data = await new Response(process.stdin).json()
  // JSON escapes control characters, so stored text cannot drive the terminal.
  if (data.action === 'list') console.log(JSON.stringify(await overview(store), null, 2))
  else {
    if (data.action === 'dismiss') await dismissReport(store, data.report)
    else if (data.action === 'offline') await takeOffline(store, data.id)
    else if (data.action === 'hold-link') await holdName(store, data.name)
    else if (data.action === 'free-link') await freeName(store, data.name)
    else await curate(store, data)
    console.log('Done:', data.action || 'feature', data.report || data.name || data.id)
  }
} catch (error) {
  console.error(error instanceof ProjectError ? [error.message, error.fix].filter(Boolean).join(' ') : 'Catalog update failed. Check the private store and input JSON.')
  process.exitCode = 1
}
