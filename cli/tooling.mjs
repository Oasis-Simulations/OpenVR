import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { readFile, lstat, writeFile } from 'node:fs/promises'
import { choice, fail, pkg, safeDir, site } from './core.mjs'
import { runCommand } from './project.mjs'
import { categories } from './categories.mjs'

const install = 'npm i -g ' + site + '/cli.tgz'
export const help = `OpenVR ${pkg.version} · https://openvr.dev
Usage   openvr COMMAND [arguments] [--json]

Get started
  setup [--agents claude,codex,cursor,opencode] [--no-skills | --dry-run]
  skills [list | install | show]    Inspect or install the agent guide
  login [--scope deploy|publish|full]   Authorize this terminal using your browser
                                    deploy uploads, publish also publishes, full also deletes
  login --poll [--wait]             Complete a pending authorization
  whoami   logout [--local]         Inspect or revoke this terminal
  tokens list | create --name NAME [--scope deploy|publish|full] | revoke ID

Prepare a web export
  init [DIR] [--command CMD --output DIR]    Create openvr.json
  check [DIR] [--build] [--no-install]       Validate index.html and assets
  dev [DIR] [--build] [--port PORT]          Serve the checked files locally

Deploy and review
  games   limits   jams             List accessible games, quotas or events
  link GAME_ID [DIR]                Link a checkout to an existing game
  deploy [DIR] [--new] [--no-build] [--preview-only] [--dry-run]
          [--major | --minor | --patch] [--update-title TEXT] [--notes TEXT]
  status [DEPLOYMENT_ID] [--watch] [--timeout SECONDS]
  discard DEPLOYMENT_ID             Abandon an interrupted upload
  deployments   releases            Show processing and release history
  open [--preview] [--deployment ID] [--no-open]
  submit [RELEASE_ID]               Resubmit for review
  publish [RELEASE_ID] --visibility public|unlisted|private [--jam ID]
          [--link NAME]                 Choose https://NAME.openvr.dev/
          [--hide-name | --show-name]   Hide or show your name to players
          [--title TEXT --description TEXT --genre CATEGORY --controls TEXT --players TEXT]
          Categories: ${categories.slice(0, 6).join(', ')},
          ${categories.slice(6).join(', ')}
  rollback RELEASE_ID [--visibility public|unlisted|private]
  remove RELEASE_ID                 Permanently delete an inactive release

Manage a game
  pull [DEST] [--release ID]        Download a web export into a new directory
  pull --metadata                   Refresh local details, preserving build settings
  details [--title TEXT ...]        Read or edit the same fields as publish
  team [list | grant ACCOUNT_ID | revoke ACCOUNT_ID]
  rename NAME                       Change the link. The old one leads to it
  listing [public|unlisted|private]   unpublish   restore   delete --game ID
  media [FILE] [--kind cover|banner|share]   banner FILE   share-image FILE
  release-notes [RELEASE_ID] [--notes TEXT --type TYPE --update-title TEXT]
  related [GAME_ID ... | --clear]   achievements [--file JSON | --clear]
  statistics   upgrade   version   help

Use --game ID or --dir DIR to choose a linked project. --account HANDLE checks
the active account. --json writes one result to stdout and progress to stderr.
--yes confirms an action the creator asked for. A request to publish a game
covers uploading and publishing that game once. Ask before deleting, changing
another game or changing who can play. Only the creator approves a login code.
Publishing with --yes also needs --confirm-details.
Deploy builds by default. Even --dry-run can run scripts and write files.
--install opts in to dependency installation. --no-build skips build commands.
No deployment automatically changes the live release.
Agent guide   https://openvr.dev/agents.md`

const locations = {
  claude: '.claude/skills',
  codex: '.agents/skills',
  cursor: '.cursor/skills',
  opencode: '.config/opencode/skills',
}
async function inspect(path, skill) {
  try {
    const stat = await lstat(path)
    if (!stat.isFile()) fail('unsafe_path', 'Expected a regular file at ' + path)
    return (await readFile(path, 'utf8')) === skill ? 'current' : 'different'
  } catch (error) {
    if (error.code === 'ENOENT') return 'create'
    throw error
  }
}

export async function tooling(ctx) {
  const { o, command, confirm, log, args } = ctx
  if (command === 'help') return { help }
  if (command === 'version') return { package: pkg.name, version: pkg.version }
  if (command === 'upgrade') {
    await confirm('Install the current OpenVR CLI globally with ' + install + '?')
    await runCommand(install, homedir())
    return { message: 'Installation finished. Run openvr version to check the active executable.' }
  }
  const guide = join(import.meta.dirname, 'AGENTS.md')
  const skill = await readFile(new URL('./SKILL.md', import.meta.url), 'utf8')
  if (o['no-skills']) return { guide, changed: [], message: 'No skills installed. Use the CLI directly.' }
  const action = command === 'setup' ? 'install' : choice(args[0] || 'list', ['list','install','show'], 'skills')
  if (action === 'show') return { guide, skill, instructions: await readFile(guide, 'utf8') }
  const agents = o.agents ? [...new Set(o.agents.split(',').map(s => s.trim().toLowerCase()))] : Object.keys(locations)
  const files = []
  for (const agent of agents) {
    const path = join(homedir(), locations[choice(agent, Object.keys(locations), '--agents')], 'openvr', 'SKILL.md')
    files.push({ agent, path, status: await inspect(path, skill) })
  }
  const pending = files.filter(f => f.status !== 'current')
  const plan = { guide, files, changed: [], note: 'These Markdown instructions help coding agents use openvr. They grant no access and install no SDK.' }
  if (action === 'list' || o['dry-run'] || !pending.length) return plan
  if (!o.force && pending.some(f => f.status === 'different')) {
    fail('skill_conflict', 'An OpenVR skill has local edits or is from another version.', 'Inspect openvr skills and back up edits before using --force.', plan)
  }
  log(plan.note + '\n' + pending.map(f => (f.status === 'create' ? 'Create ' : 'Replace ') + f.path).join('\n'))
  await confirm('Install these skills? To skip, run openvr setup --no-skills.', plan)
  for (const file of pending) {
    await safeDir(dirname(file.path))
    if (await inspect(file.path, skill) !== file.status) fail('skill_conflict', 'A skill changed during setup. Review openvr skills.')
    await writeFile(file.path, skill, { flag: file.status === 'create' ? 'wx' : 'w', mode: 0o644 })
    plan.changed.push(file.path)
  }
  return plan
}

// Keep human output short for common tasks. Structured output is always
// available with --json, including every field from a review.
export function display(command, result) {
  const account = user => '@' + (user.handle || user.name) + ' · ' + user.id
  const lines = (...parts) => parts.filter(Boolean).join('\n')
  if (result.help) return result.help
  if (command === 'version') return result.version
  if (command === 'whoami') return account(result.user) + ' · ' + result.user.scope + ' · ' + result.origin
  if (command === 'login') {
    if (result.status === 'completed') return 'Authorized ' + account(result.user) + ' · ' + result.scope
    return lines('Open ' + result.verificationUrl, 'Confirm ' + result.userCode + ' and the account in your browser.',
      'This ' + result.scope + ' request expires at ' + result.expiresAt + '.', 'Finish with ' + result.next)
  }
  if (command === 'setup' || command === 'skills') {
    if (result.instructions) return lines(result.skill, result.instructions)
    return lines(result.message || result.note, ...((result.files || []).map(f =>
      (result.changed.includes(f.path) ? 'Installed' : f.status) + '   ' + f.path)), 'Agent guide   ' + result.guide)
  }
  if (command === 'init') return lines('Created ' + result.manifest, JSON.stringify(result.project, null, 2), result.note, 'Next   ' + result.next)
  if (command === 'check' || command === 'dev') {
    return lines('Checked ' + result.files + ' files (' + result.bytes + ' bytes) in ' + result.output,
      ...(result.checks || []), result.ignored.length && 'Excluded   ' + result.ignored.join(', '), result.url, result.message)
  }
  if (command === 'games') return lines(account(result.user), result.games.length ? null : 'No games yet',
    ...result.games.map(p => [p.title, p.id, p.visibility, p.stage].filter(Boolean).join(' · ')))
  if (command === 'open') return result.url
  if (command === 'link') return lines('Linked ' + account(result.user) + ' to ' + result.game.title + ' · ' + result.game.id, result.directory)
  if (result.deploymentId) {
    return lines(result.game.title + ' · ' + result.game.id + ' · ' + result.game.visibility,
      'Deployment   ' + result.deploymentId + ' · ' + result.stage, 'Release      ' + result.releaseId,
      'Review       ' + result.review, ...(result.validation || []),
      ...(result.findings || []).map(f => [f.path, f.message, f.fix].filter(Boolean).join(' ')),
      result.trackingUrl && 'Track        ' + result.trackingUrl,
      result.previewUrl && 'Preview      ' + result.previewUrl,
      result.publishedUrl && 'Published    ' + result.publishedUrl,
      result.message)
  }
  if (result.url && Object.keys(result).length === 1) return result.url
  if (result.message && Object.keys(result).length === 1) return result.message
  return JSON.stringify(result, null, 2)
}
