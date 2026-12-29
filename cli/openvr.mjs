#!/usr/bin/env node
import { auth, fail, flags, runtime } from './core.mjs'
import { manage } from './manage.mjs'
import { collect, folder, init, serve } from './project.mjs'
import { display, tooling } from './tooling.mjs'

async function run(ctx) {
  const { command, o, args, log } = ctx
  if (o['dry-run'] && !['deploy','skills','setup','help'].includes(command)) {
    fail('dry_run_unsupported', 'Only deploy and setup support --dry-run.')
  }
  switch (command) {
    case 'version': case 'help': case 'setup': case 'skills': case 'upgrade':
      return tooling(ctx)
    case 'login': case 'whoami': case 'logout': case 'tokens': case 'token':
      return auth(ctx)
    case 'init':
      return init(await folder(args[0] || o.dir), o)
    case 'check': case 'dev': {
      const { files, report } = await collect(await folder(args[0] || o.dir), o, false, log)
      if (command === 'check') return report
      const { url } = await serve(files, o.port)
      return { ...report, url, message: 'Open the local URL in a browser. Press Control+C to stop.' }
    }
    case 'games': case 'jams': case 'limits': case 'link': case 'deploy': case 'status':
    case 'discard': case 'deployments': case 'releases': case 'pull': case 'open': case 'submit': case 'publish': case 'rename':
    case 'team': case 'remove': case 'rollback': case 'listing': case 'unpublish': case 'restore': case 'delete': case 'details':
    case 'stats': case 'statistics': case 'media': case 'banner': case 'share': case 'share-image':
    case 'notes': case 'release-notes': case 'related': case 'achievements':
      return manage(ctx)
    default: fail('unknown_command', 'Unknown command ' + command + '.', 'Run openvr help.')
  }
}

const argv = process.argv.slice(2)
const json = argv.includes('--json')
let command
try {
  const ctx = runtime(flags(argv))
  command = ctx.command
  const result = await run(ctx)
  if (json) console.log(JSON.stringify({ ok: true, command, ...result }))
  else console.log(display(command, result).replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ''))
} catch (error) {
  const issue = { code: error.code || 'command_failed', message: error.message,
    fix: error.fix || 'Check openvr help and retry.', path: error.path }
  if (json) console.log(JSON.stringify({ ...error.context, ok: false, command, error: issue }))
  else {
    if (error.context) console.error(JSON.stringify(error.context, null, 2))
    console.error([issue.message, issue.fix].join('\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ''))
  }
  process.exitCode = 1
}
