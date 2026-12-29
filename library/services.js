import { fetchDraft } from './port-files.js'
import { isSaved, maxPublish, publish, releases, remove } from './port-releases.js'

// The static build omits the service clients and their endpoints entirely.
// Only the build can select these services, never a URL or browser setting.
export const hosted = typeof __OPENVR_LOCAL__ !== 'undefined' && __OPENVR_LOCAL__
  ? null
  : { fetchDraft, isSaved, maxPublish, publish, releases, remove }
export const localMode = hosted === null
