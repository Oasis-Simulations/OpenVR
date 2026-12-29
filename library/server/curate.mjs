// Offline operator tool. Never bundled as an HTTP function.
import { openStore } from './releases.mjs'
import { curate, ProjectError } from './projects.mjs'
try {
  const store = await openStore()
  if (!store) throw new ProjectError(503, 'Set BLOB_READ_WRITE_TOKEN in the operator environment.')
  const data = await new Response(process.stdin).json()
  await curate(store, data)
  console.log('Featured', data.id)
} catch (error) {
  console.error(error instanceof ProjectError ? error.message : 'Catalog update failed. Check the private store and input JSON.')
  process.exitCode = 1
}
