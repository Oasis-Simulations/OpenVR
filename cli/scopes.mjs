// What a terminal may do. The server enforces this list. The CLI and the
// approval page use the same one, so they cannot promise something else.
const upload = ['create', 'begin', 'part', 'advance', 'upload', 'submit', 'discard']
// Publishing already picks any reviewed release and who can play, so the other
// ways to change those are included.
const publish = [...upload, 'publish', 'rollback', 'listing', 'unpublish', 'restore', 'rename', 'details', 'notes',
  'media', 'related', 'achievements']

export const scopes = {
  deploy: {
    label: 'Upload only', actions: upload,
    can: 'Upload private builds to your games.',
    cannot: 'Publish, edit or delete games, or manage your account.',
  },
  publish: {
    label: 'Upload and publish', actions: publish,
    can: 'Upload and publish your games, change who can play them, and edit their details, notes and images.',
    cannot: 'Delete games or releases, change who can edit a game, download your private files, or manage terminals and tokens.',
  },
  full: {
    label: 'Full access',
    can: 'Upload, publish and delete games, change who can edit them, download their files, and manage terminals and tokens.',
  },
}
export const scopeNames = Object.keys(scopes)
/** Anything unknown is refused. */
export const allows = (scope, action) => scope === 'full' ||
  (scopeNames.includes(scope) && scopes[scope].actions.includes(action))
