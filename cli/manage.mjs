// Account-bound deployment and management. Every write uses a fresh project
// revision, so an older terminal cannot silently replace web changes.
import { spawn } from 'node:child_process'
import { lstat, readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { choice, fail, number, readJSON } from './core.mjs'
import { allows } from './scopes.mjs'
import { categoryOf } from './categories.mjs'
import { collect, details, folder, linkProject, manifestName, pull, readLink, uploadTitle } from './project.mjs'
import { uploadGame } from './upload.mjs'

const endpoint = '/api/projects'
const visibilities = ['public', 'unlisted', 'private']
const summary = p => p && ({ id: p.id, title: p.title, visibility: p.visibility, active: p.active,
  url: p.visibility === 'private' ? null : p.url, link: p.link ?? null, revision: p.revision, nameHidden: !!p.anonymous })
const identity = (user, p) => '@' + user.handle + ' → ' + (p ? p.title + ' (' + p.id + ')' : 'new private game')
const find = (projects, id) => projects.find(p => p.id === id)
const newest = p => p.deployments?.[0]
const list = (items, o) => o.limit ? items.slice(0, number(o.limit, 1, 1000, '--limit')) : items
const previewURL = (origin, id) => origin + '/#preview/' + encodeURIComponent(id)

function report(p, deployment, origin) {
  if (!deployment) fail('no_deployment', 'There is no matching deployment.', 'Run openvr deployments.')
  const { id, releaseId, stage, review, findings, validation, loaded, total } = deployment
  const isLive = p.active === releaseId && ['public','unlisted'].includes(p.visibility)
  return {
    game: summary(p), deploymentId: id, releaseId, stage, loaded, total, review, findings, validation,
    details: deployment.details, trackingUrl: deployment.trackingUrl || origin + '/#deployment/' + encodeURIComponent(id),
    previewUrl: deployment.previewUrl || (['preview','reviewing','ready','published'].includes(stage) ? previewURL(origin, id) : null),
    publishedUrl: isLive ? p.url : null,
    message: isLive ? 'This release is live.' : review === 'passed' ? 'Review passed. Confirm details and visibility before publishing.' :
      review === 'failed' ? 'Review failed. Fix the findings and deploy again.' : 'Wait for server checks and review.',
  }
}
function reviewed(p, deployment, origin) {
  const result = report(p, deployment, origin)
  if (result.stage === 'failed' || result.review === 'failed') {
    fail('review_failed', 'This release did not pass review.', 'Fix the findings, then deploy the corrected export.', result)
  }
  return result
}

function update(o, prior = {}) {
  const flags = ['major','minor','patch'].filter(key => o[key])
  if (flags.length + Number(Boolean(o.type)) > 1) fail('invalid_update', 'Choose one release type.')
  return {
    type: choice(o.type || flags[0] || prior.type || 'patch', ['major','minor','patch'], '--type'),
    title: o['update-title'] ?? prior.title ?? '', notes: o.notes ?? prior.notes ?? '',
  }
}
function selectDeployment(p, id, release) {
  return p.deployments?.find(d => (!id || d.id === id) && (!release || d.releaseId === release))
}
async function status(ctx, p) {
  const { o, args, request, origin } = ctx
  const deadline = ctx.deadline()
  const id = args[0] || o.deployment || selectDeployment(p, null, o.release)?.id
  if (!id) fail('no_deployment', 'There are no matching deployments.', 'Run openvr deployments.')
  let prior
  while (true) {
    const d = selectDeployment(p, id, o.release)
    const result = reviewed(p, d, origin)
    if (!o.watch || ['passed', 'failed'].includes(d.review) || ['ready','failed','published','cancelled'].includes(d.stage)) return result
    if (Date.now() >= deadline) fail('watch_timeout', 'Still waiting for processing.', 'Run openvr status --watch again.', result)
    if (prior !== d.stage) ctx.log('Deployment ' + id + ' · ' + d.stage)
    prior = d.stage
    await wait(2000)
    p = find((await request(endpoint)).projects, p.id)
    if (!p) fail('missing_game', 'This game is no longer available.')
  }
}

async function deploy(ctx, root, user, p, limits) {
  const { o, log, request, confirm, origin } = ctx
  const planned = { user, game: summary(p), limits, autoPublish: false }
  const label = identity(user, p)
  log(label + '\nCurrent account quotas ' + JSON.stringify(limits))
  log('Uploading starts a private review. Publishing always requires a separate action.')
  if (!p && !o.new && !o['dry-run'] && !ctx.isInteractive) {
    fail('link_required', 'This checkout has no game link.',
      'Use openvr games and openvr link GAME_ID, or use --new for a new game.', planned)
  }
  if (p?.external) fail('external_game', 'This game is hosted by its publisher.')
  const change = update(o)
  if (!o['dry-run']) {
    if (!o['no-build']) log('Build commands can execute project scripts, write files or install packages.')
    await confirm('Deploy ' + label + ' from ' + root + ' and confirm you have the rights to upload it?', planned)
  }
  const { files, metadata, report: validation } = await collect(root, o, true, log)
  const title = uploadTitle(root, metadata, validation)
  if (o['dry-run']) return { ...planned, title, validation, uploaded: false, message: 'Local check only. Build commands may have changed local files.' }
  if (!p) {
    const created = await request(endpoint, { action: 'create', ...metadata, title })
    p = find(created.projects, created.project)
    if (!p) fail('create_failed', 'OpenVR did not return the created project.', 'Check openvr games before creating another project.')
    log('Created ' + identity(user, p))
  }
  if (!p.id || !user.id) fail('missing_target', 'Missing game or account.')
  let progress = {}
  try {
    await linkProject(root, user, p, origin)
    let prior
    const result = await uploadGame({
      project: p, files, metadata, update: change, fetch: ctx.send, endpoint: origin + endpoint,
      onProgress(event) {
        progress = event
        const percent = event.total ? Math.floor(event.loaded / event.total * 100) : 0
        if (prior !== event.stage + percent) {
          log([event.deploymentId, event.stage, event.total && percent + '%'].filter(Boolean).join(' · '))
          prior = event.stage + percent
        }
      },
    })
    p = find(result.projects || [], p.id) || p
    return { user, limits, ...reviewed(p, result.deployment || newest(p), origin) }
  } catch (error) {
    error.context = { user, limits, game: summary(p), ...progress, ...error.context }
    if (progress.deploymentId) error.context.trackingUrl ||= origin + '/#deployment/' + progress.deploymentId
    error.context.next = error.code === 'review_failed' ? 'Correct the findings and deploy another release.' :
      'Check openvr status. If interrupted, deploy the same build again to resume. Link game ' + p.id + ' if needed.'
    throw error
  }
}

async function media(file, kind) {
  if (!file) fail('missing_image', 'Choose an image with --file PATH.')
  const stat = await lstat(file)
  const type = { '.png':'png', '.webp':'webp', '.jpeg':'jpeg', '.jpg':'jpeg' }[extname(file).toLowerCase()]
  if (!stat.isFile() || !type || !stat.size || stat.size > 2 * 1024 ** 2) {
    fail('invalid_image', 'Choose a PNG, WebP or JPEG file up to 2 MiB.')
  }
  return { kind: choice(kind, ['cover','banner','share'], 'media kind'),
    image: 'data:image/' + type + ';base64,' + (await readFile(file)).toString('base64') }
}
async function openLink(ctx, url) {
  if (!url) fail('no_url', 'There is no playable URL yet.', 'Use openvr status to check the deployment.')
  if (!ctx.o.json && !ctx.o['no-open']) {
    const target = new URL(url)
    if (target.protocol !== 'https:' && target.origin !== ctx.origin) fail('unsafe_url', 'The game link must use HTTPS.')
    const [cmd, ...args] = process.platform === 'darwin' ? ['open'] :
      process.platform === 'win32' ? ['rundll32.exe','url.dll,FileProtocolHandler'] : ['xdg-open']
    await new Promise((resolve, reject) => {
      const child = spawn(cmd, [...args, target.href], { stdio:'ignore' })
      child.once('error', reject)
      child.once('close', code => code ? reject(new Error('Open this URL manually: ' + target.href)) : resolve())
    })
  }
  return { url }
}

export async function manage(ctx) {
  const { args, command, o, request, confirm, log, origin } = ctx
  const user = await ctx.account()
  const { projects, limits, jams } = await request(endpoint)
  if (command === 'games') return { user, games: list(projects.map(p => ({ ...summary(p), stage: newest(p)?.stage })), o) }
  if (command === 'limits') return { user, limits }
  if (command === 'jams') return { jams }
  const root = await folder(o.dir || (command === 'deploy' ? args[0] : command === 'link' ? args[1] : null) || '.')
  const current = await readLink(root)
  if (command === 'link') {
    const p = find(projects, args[0] || o.game)
    if (!p) fail('missing_game', 'Supply an accessible game ID.', 'Run openvr games.')
    if (current && (current.project !== p.id || current.account !== user.id || current.origin !== origin)) {
      await confirm('Replace the current link with ' + identity(user, p) + ' at ' + root + '?')
    }
    await linkProject(root, user, p, origin)
    return { user, game: summary(p), directory: root }
  }
  if (current && (!o.game || command === 'deploy') && (current.account !== user.id || current.origin !== origin)) {
    fail('link_mismatch', 'This folder belongs to a different account or OpenVR server.', 'Check openvr whoami and explicitly link with openvr link GAME_ID.')
  }
  if (command === 'deploy' && current && (o.new || (o.game && o.game !== current.project))) {
    fail('linked_game', 'This folder already targets another game.', 'Check openvr games and deliberately link the right game with openvr link GAME_ID.')
  }
  const id = o.game || current?.project
  const p = find(projects, id)
  if (!p && id) fail('missing_game', 'The linked game is unavailable.', 'Run openvr games and openvr link GAME_ID.')
  if (command === 'deploy') return deploy(ctx, root, user, p, limits)
  if (!p) fail('link_required', 'Choose a game using --game ID or openvr link GAME_ID.', 'Run openvr games.')
  if (command === 'status') return status(ctx, p)
  if (command === 'deployments') return { game: summary(p), deployments: list(p.deployments || [], o) }
  if (command === 'releases') return { game: summary(p), releases: list(p.versions || [], o) }
  if (command === 'pull') return pull(ctx, root, p, o.release)
  if (command === 'stats' || command === 'statistics') return request(endpoint + '?' + new URLSearchParams({ project: p.id, stats: 1 }))
  const deployment = selectDeployment(p, o.deployment, o.release)
  if (command === 'open') {
    const preview = deployment?.previewUrl || (deployment?.stage === 'ready' ? previewURL(origin, deployment.id) : null)
    return openLink(ctx, o.preview || o.deployment || o.release || p.visibility === 'private' || !p.url ? preview : p.url)
  }

  const target = { user, game: summary(p) }
  const label = identity(user, p)
  const explicit = ['submit','publish','rollback','remove','notes','release-notes'].includes(command) && args[0]
  const version = explicit || o.release || deployment?.releaseId
  const release = p.versions?.find(v => v.id === version)
  const selected = selectDeployment(p, o.deployment, version)
  const save = async (action, extra = {}, question = action, context = {}) => {
    if (!allows(user.scope, action)) {
      if (allows('publish', action)) fail('scope_required', 'This terminal can only upload.', 'Ask the user to approve openvr login --scope publish, or publish from Your games on the website.')
      fail('scope_required', 'This terminal cannot ' + ({ grant: 'change who can edit a game', revoke: 'change who can edit a game', delete: 'delete a game', remove: 'delete a release' }[action] || 'do that') + '.',
        'Use Your games on the website.')
    }
    await confirm(question + ' for ' + label + '?', { ...target, ...context })
    const result = await request(endpoint, { action, project: p.id, revision: p.revision, ...extra })
    const next = find(result.projects || [], p.id)
    if (action === 'delete') {
      if (result.project !== null || next) fail('delete_unconfirmed', 'OpenVR did not confirm deletion.', 'Run openvr games before trying again.')
      return { deleted: p.id }
    }
    if (!next) fail('missing_game', 'OpenVR did not return the updated game.', 'Check openvr games before retrying.')
    if (action === 'grant' || action === 'revoke') return { game: summary(next), owner: next.owner, members: next.members }
    if (action === 'remove') return { game: summary(next), removed: version }
    const d = result.deployment || selectDeployment(next, null, version)
    if (action === 'submit') return reviewed(next, d, origin)
    if (action === 'publish' || action === 'rollback') {
      if (next.active !== version || next.visibility !== extra.visibility) fail('publish_mismatch', 'The release is not active at the requested visibility.', 'Check openvr status.')
      return { ...(d ? report(next, d, origin) : { game: summary(next), releaseId: version }),
        details: details(next), publishedUrl: next.visibility === 'private' ? null : next.url,
        message: next.visibility === 'private' ? 'Private preview only. Sign in to play.' :
          'Release published. The link stays the same for every update.' +
          (next.visibility === 'public' ? ' OpenVR picks the games on its homepage.' : '') }
    }
    return { game: summary(next), details: details(next), ...(['related','media','achievements'].includes(action) && { [action]: next[action] }),
      ...(action === 'notes' && { release: next.versions.find(v => v.id === version) }) }
  }
  // Ask before proposing a name, so the creator sees the link they will get.
  // The server claims it at publication and has the last word.
  const findLink = async (wanted, title) => {
    const { link } = await request(endpoint + '?' + new URLSearchParams({ project: p.id, title, ...(wanted ? { link: wanted } : {}) }))
    if (link && !link.available) fail('link_unavailable', link.message, link.suggestion && 'Try --link ' + link.suggestion + '.', { ...target, suggestion: link.suggestion })
    return link
  }
  if (command === 'publish' || command === 'rollback') {
    if (!version || !release || (o.deployment && !selected)) fail('missing_release', 'Choose an existing release ID.', 'Run openvr releases.')
    if (command === 'publish' && o.yes && !explicit && !o.release && !o.deployment) {
      fail('choose_release', 'Choose the exact approved release ID for noninteractive publication.', 'Check openvr releases and pass the approved release ID.')
    }
    if (command === 'rollback' && !explicit && !o.release) fail('choose_release', 'Choose a release to restore with openvr rollback RELEASE_ID.')
    if ((selected?.review || release.review) !== 'passed') fail('not_ready', 'Only reviewed releases can go live.', 'Check openvr status.')
    const visibility = choice(o.visibility || (command === 'rollback' ? p.visibility : undefined), visibilities, '--visibility')
    if (command === 'rollback') return save('rollback', { version, visibility }, 'Restore ' + version + ' as ' + visibility, { version, visibility })
    const changes = { ...(o['overwrite-metadata'] && details(await readJSON(join(root, manifestName)))), ...details(o) }
    const proposed = { ...(!p.active && details(selected?.details || {})), ...details(p), ...changes }
    // Left out unless asked for, so an update keeps the current choice.
    const anonymous = o['hide-name'] ? true : o['show-name'] ? false : undefined
    if (visibility === 'private' && o.link) fail('link_private', 'Only a game that others can play has a link.', 'Leave out --link, or choose public or unlisted.')
    // openvr.json only names a game that has no link yet. Later changes are deliberate.
    const manifest = p.link ? {} : await readJSON(join(root, manifestName), {})
    const wanted = o.link ?? (p.link ? undefined : manifest.link || undefined)
    if (wanted !== undefined && typeof wanted !== 'string') fail('invalid_manifest', 'The link field must be text.')
    const found = visibility !== 'private' && allows(user.scope, 'publish') && (wanted ? wanted !== p.link : !p.link)
      ? await findLink(wanted, proposed.title) : undefined
    const prompt = { version, visibility, link: visibility === 'private' ? null : found?.url ?? p.url, details: proposed,
      category: p.categorySet ? p.category : categoryOf(proposed.genre), jam: o.jam, nameHidden: anonymous ?? !!p.anonymous }
    log('Confirm game details\n' + JSON.stringify(prompt, null, 2))
    if (o.yes && !o['confirm-details']) fail('confirm_details', 'Review the proposed details before publishing.', 'Check the details. Add --confirm-details only after approval.', { ...target, ...prompt })
    return save('publish', { version, visibility, details: proposed, jam: o.jam, anonymous, link: found?.name }, 'Confirm details and publish ' + version + ' as ' + visibility, prompt)
  }
  if (command === 'rename') {
    if (!args[0]) fail('missing_link', 'Supply the new link name.', 'Use openvr rename NAME.')
    const found = allows(user.scope, 'rename') ? await findLink(args[0], p.title) : { url: args[0] }
    return save('rename', { link: args[0] }, 'Change the link to ' + found?.url + '. The old link will lead there, and progress that players saved in their browser stays at the old link',
      { link: found?.url })
  }
  if (command === 'submit') {
    if (!version) fail('missing_release', 'Specify a release to review.')
    return save('submit', { version }, 'Resubmit ' + version + ' for review')
  }
  if (command === 'discard') {
    const id = args[0] || o.deployment
    if (!id || !selectDeployment(p, id)) fail('missing_deployment', 'Specify the incomplete deployment ID.', 'Run openvr deployments.')
    return save('discard', { deployment: id }, 'Discard incomplete deployment ' + id)
  }
  if (command === 'listing') {
    const visibility = args[0] || o.visibility
    if (!visibility) return { game: summary(p) }
    return save('listing', { visibility: choice(visibility, visibilities, 'listing') }, 'Change visibility to ' + visibility)
  }
  if (command === 'unpublish' || command === 'restore') return save(command)
  if (command === 'delete') {
    if (!o.game) fail('game_required', 'Permanent deletion requires --game GAME_ID.', 'Use openvr unpublish to keep your releases.')
    return save('delete', {}, 'Permanently delete all releases')
  }
  if (command === 'remove') {
    if ((!explicit && !o.release) || !release) fail('choose_release', 'Choose a release ID with openvr releases.')
    if (version === p.active && p.visibility !== 'private') fail('active_release', 'This is the live release.', 'First unpublish or switch the live release.')
    return save('remove', { version }, 'Permanently remove release ' + version)
  }
  if (command === 'team') {
    if (!args.length || args[0] === 'list') return { game: summary(p), owner: p.owner, members: p.members }
    const action = choice(args[0], ['grant','revoke'], 'team')
    const member = args[1]
    if (!member) fail('member_required', 'Supply a creator account ID.')
    return save(action, { member }, action === 'grant' ? 'Grant game and publishing access to ' + member : 'Revoke access from ' + member)
  }
  if (command === 'details') {
    const change = { ...(o['overwrite-metadata'] && details(await readJSON(join(root, manifestName)))), ...details(o) }
    if (!Object.keys(change).length) return { game: summary(p), details: details(p) }
    return save('details', { details: { ...details(p), ...change } }, 'Change details ' + JSON.stringify(change))
  }
  if (command === 'notes' || command === 'release-notes') {
    if (!release) fail('missing_release', 'Choose a release with openvr releases.')
    if (!['notes','type','update-title','major','minor','patch'].some(flag => flag in o)) return { release }
    return save('notes', { version, update: update(o, release.update) }, 'Update release notes on ' + version)
  }
  if (command === 'related') {
    if (!args.length && !o.clear) return { related: p.related }
    return save('related', { related: o.clear ? [] : args }, 'Replace related games')
  }
  if (command === 'achievements') {
    if (!o.file && !o.clear) return { achievements: p.achievements }
    const achievements = o.clear ? [] : await readJSON(o.file)
    if (!Array.isArray(achievements)) fail('invalid_achievements', 'Supply a JSON array of achievements with id and title.')
    return save('achievements', { achievements }, 'Replace achievements')
  }
  const kind = { banner: 'banner', 'share-image':'share', share:'share' }[command] || o.kind || 'cover'
  const file = o.file || args[0]
  if (!file && command === 'media') return { media: p.media }
  return save('media', await media(file, kind), 'Replace ' + kind + ' with ' + file)
}
