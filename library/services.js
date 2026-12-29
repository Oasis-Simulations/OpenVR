import { fetchDraft } from './port-files.js'
import { releases, remove } from './port-releases.js'
import { reportForm } from './report.js'

const profile = handle => fetch('/api/accounts?profile=' + encodeURIComponent(handle), { credentials: 'omit' })

// The static build omits the service clients and their endpoints entirely.
// Only the build can select these services, never a URL or browser setting.
export const hosted = typeof __OPENVR_LOCAL__ !== 'undefined' && __OPENVR_LOCAL__
  ? null
  : { fetchDraft, releases, remove, reportForm, profile }
export const localMode = hosted === null
