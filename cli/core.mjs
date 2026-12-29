// Shared input, storage and request boundaries for the OpenVR CLI.
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline/promises'
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { scopeNames } from './scopes.mjs'

export const pkg = JSON.parse(await readFile(new URL('./package.json', import.meta.url)))
export const site = 'https://openvr.dev'
export const booleanFlags = ['json', 'yes', 'help', 'version', 'build', 'no-build', 'install', 'no-install',
  'no-skills', 'force', 'poll', 'wait', 'no-wait', 'watch', 'new', 'overwrite-metadata', 'preview-only',
  'preview', 'dry-run', 'confirm-details', 'metadata', 'clear', 'no-open', 'local', 'hide-name', 'show-name', 'major', 'minor', 'patch']
export const stringFlags = ['dir', 'account', 'game', 'output', 'command', 'title', 'description', 'genre', 'controls',
  'players', 'name', 'scope', 'agents', 'port', 'type', 'notes', 'update-title', 'visibility', 'jam', 'release',
  'deployment', 'file', 'limit', 'timeout', 'kind', 'link']

export function flags(argv) {
  const options = {}
  for (const flag of booleanFlags) options[flag] = { type: 'boolean' }
  for (const flag of stringFlags) options[flag] = { type: 'string' }
  options.help.short = 'h'
  options.version.short = 'v'
  options.yes.short = 'y'
  const { values, positionals } = parseArgs({ args: argv, options, allowPositionals: true })
  for (const [key, value] of Object.entries(values)) {
    if (typeof value === 'string' && value.startsWith('--')) fail('missing_value', 'Expected a value after --' + key + '.')
  }
  for (const pair of [['install', 'no-install'], ['build', 'no-build'], ['wait', 'no-wait'], ['game', 'new'], ['hide-name', 'show-name']]) {
    if (pair.every(key => values[key])) fail('incompatible_options', 'Choose one of --' + pair.join(' and --') + '.')
  }
  const command = values.help ? 'help' : values.version ? 'version' : positionals.shift() || 'help'
  if (!['help','version'].includes(command)) {
    const allowed = {
      'preview-only':['deploy'], 'new':['deploy'], 'overwrite-metadata':['publish','details'],
      'confirm-details':['publish'], 'visibility':['publish','rollback','listing'], 'jam':['publish'],
      'hide-name':['publish'], 'show-name':['publish'], 'link':['publish'],
      'force':['setup','skills'], 'scope':['login','token','tokens'], 'local':['logout'],
      'preview':['open'], 'watch':['status'], 'metadata':['pull'], 'clear':['achievements','related'],
    }
    for (const [key, commands] of Object.entries(allowed)) {
      if (key in values && !commands.includes(command)) fail('unsupported_option', '--' + key + ' is only valid for ' + commands.join(', ') + '.')
    }
    const exactTargets = { delete: 0, unpublish: 0, restore: 0, details: 0, publish: 1, rollback: 1, rename: 1,
      submit: 1, remove: 1, discard: 1, listing: 1, deploy: 1, link: 2, team: 2 }
    if (positionals.length > exactTargets[command]) fail('extra_arguments', 'Too many arguments for ' + command + '.', 'Check openvr help before proceeding.')
    if (positionals.length && ((['publish','submit','remove','rollback','notes','release-notes'].includes(command) && values.release) ||
        (['discard','status'].includes(command) && values.deployment) || (command === 'link' && values.game) ||
        (command === 'listing' && values.visibility) || (command === 'deploy' && values.dir))) {
      fail('ambiguous_target', 'Choose one target for ' + command + '.')
    }
  }
  return { options: values, command, args: positionals }
}

export function fail(code, message, fix, context) {
  throw Object.assign(new Error(message), { code, fix, context })
}
export function choice(value, allowed, option) {
  if (!allowed.includes(value)) fail('invalid_option', 'Choose ' + allowed.join(' or ') + ' for ' + option + '.')
  return value
}
export function number(value, min, max, name) {
  const n = Number(value)
  if (!Number.isSafeInteger(n) || n < min || n > max) fail('invalid_number', name + ' must be between ' + min + ' and ' + max + '.')
  return n
}
export async function safeDir(folder) {
  await mkdir(folder, { recursive: true, mode: 0o700 })
  if (!(await lstat(folder)).isDirectory()) fail('unsafe_path', folder + ' must be a directory, without symlinks.')
}
export async function readJSON(file, fallback) {
  try {
    const info = await lstat(file)
    if (!info.isFile() || info.size > 1024 ** 2) fail('unsafe_file', 'Expected a regular JSON file under 1 MB at ' + file)
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT' && fallback !== undefined) return fallback
    if (error instanceof SyntaxError) fail('invalid_json', 'Invalid JSON in ' + file, 'Correct the file and retry.')
    throw error
  }
}
export async function writeJSON(file, data, replace = false) {
  await safeDir(dirname(file))
  const temp = replace ? file + '.' + randomUUID() : file
  try {
    await writeFile(temp, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
    if (replace) await rename(temp, file)
  } finally {
    if (replace) await rm(temp, { force: true })
  }
}

export function runtime(args) {
  const { command, options: o } = args
  // Never forward production credentials to a custom server. A separate profile
  // and an explicit origin are required to use a self-hosted development setup.
  const url = new URL(process.env.OPENVR_ORIGIN || site)
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if (url.href !== url.origin + '/' || !(url.protocol === 'https:' || (url.protocol === 'http:' && local))) {
    fail('invalid_origin', 'OPENVR_ORIGIN must be an HTTPS origin or a loopback address.')
  }
  const origin = url.origin
  const profile = join(resolve(process.env.OPENVR_CONFIG_DIR || join(homedir(), '.config', 'openvr')), encodeURIComponent(origin))
  const authFile = join(profile, 'auth.json')
  const deviceFile = join(profile, 'device.json')
  const environmentToken = origin === site ? process.env.OPENVR_TOKEN : process.env.OPENVR_CUSTOM_TOKEN
  const isInteractive = !o.json && process.stdin.isTTY && process.stderr.isTTY
  const log = text => process.stderr.write(String(text).replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '') + '\n')
  async function confirm(message, context) {
    if (o.yes) return
    if (isInteractive) {
      const rl = createInterface({ input: process.stdin, output: process.stderr })
      let response
      try { response = await rl.question(message.replace(/[\u0000-\u001f\u007f]/g, '') + ' [y/N] ') }
      finally { rl.close() }
      if (/^y(es)?$/i.test(response.trim())) return
      fail('cancelled', 'Cancelled.')
    }
    fail('needs_approval', message, 'If the user has not already asked for exactly this, ask first. Then repeat with --yes.', context)
  }

  // Keep the approved account stable if another terminal logs in mid-upload.
  let credential = environmentToken
  async function send(input, init = {}, anonymous = false) {
    const target = new URL(input, origin)
    if (target.origin !== origin || !target.pathname.startsWith('/api/')) fail('wrong_origin', 'Refusing to send a token outside the configured OpenVR API.')
    const headers = new Headers(init.headers)
    if (!anonymous) {
      credential ||= (await readJSON(authFile, {})).token
      if (!credential) fail('login_required', 'This terminal is not authorized.', 'Run openvr login and confirm the code on the website.')
      headers.set('Authorization', 'Bearer ' + credential)
    }
    try {
      return await fetch(target, { ...init, headers, redirect: 'error', signal: init.signal || AbortSignal.timeout(120000) })
    } catch (error) {
      fail('network_error', 'Could not reach ' + origin + '.', 'Check your connection. Check openvr status before repeating an interrupted deployment.')
    }
  }
  async function request(input, data, anonymous = false) {
    const response = await send(input, data ? {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    } : {}, anonymous)
    const result = await response.json().catch(() => null)
    if (!response.ok || !result) {
      const resolutions = { 401: 'Run openvr login.', 403: 'Check account access and terminal scope.',
        404: 'Use openvr games to verify the game ID.', 409: 'Run openvr status to refresh before retrying.',
        429: 'Wait and try again later.' }
      fail(result?.code || 'http_' + response.status, result?.error || 'OpenVR returned HTTP ' + response.status,
        result?.fix || resolutions[response.status] || 'Check openvr status and retry.', { status: response.status, findings: result?.findings })
    }
    return result
  }
  async function account() {
    const { user } = await request('/api/accounts')
    if (!user?.id) fail('login_required', 'Sign in to OpenVR.', 'Run openvr login.')
    if (o.account && ![user.id, user.handle].includes(o.account.replace(/^@/, ''))) {
      fail('wrong_account', 'Signed in as @' + user.handle + ', not the requested account.', 'Check openvr whoami or run openvr login.')
    }
    return user
  }
  const deadline = () => Date.now() + number(o.timeout || 600, 1, 86400, '--timeout') * 1000
  return { ...args, command, o, origin, authFile, deviceFile, environmentToken, isInteractive, log, confirm, send, request, account, deadline }
}

export async function auth(ctx) {
  const { command, args, o, account, request, origin, authFile, deviceFile, environmentToken, log, confirm, isInteractive } = ctx
  const api = (action, extra, anonymous = false) => request('/api/accounts', { action, ...extra }, anonymous)
  if (command === 'whoami') return { user: await account(), origin }
  if (command === 'logout') {
    if (!o.local) await api('logout')
    if (!environmentToken) await rm(authFile, { force: true })
    await rm(deviceFile, { force: true })
    return { revoked: !o.local, message: environmentToken ? 'Unset your OpenVR token environment variable.' : 'This terminal is signed out.' }
  }
  if (command !== 'login') {
    const action = args[0] || 'list'
    if (action === 'list') return api('tokens')
    const user = await account()
    if (action === 'create') {
      const scope = choice(o.scope || 'deploy', scopeNames, '--scope')
      const name = o.name || args[1]
      if (!name) fail('name_required', 'Name this token with --name.')
      await confirm('Create a ' + scope + ' token for @' + user.handle + '? Save the secret securely.', { user, scope, name })
      return api('token-create', { name, scope })
    }
    if (action === 'revoke' && args[1]) {
      await confirm('Revoke token ' + args[1] + ' on @' + user.handle + '?')
      return api('token-revoke', { id: args[1] })
    }
    fail('invalid_action', 'Use openvr tokens list, create --name NAME or revoke ID.')
  }
  if (environmentToken) fail('token_override', 'An OpenVR environment token is active.', 'Unset it before authorizing a new terminal.')
  let device
  if (o.poll) {
    device = await readJSON(deviceFile, null)
    if (!device) fail('missing_login', 'This terminal has no pending authorization.', 'Run openvr login to receive a code.')
  } else {
    const scope = choice(o.scope || 'deploy', scopeNames, '--scope')
    device = await api('device-start', { scope }, true)
    if (!device.deviceCode || !device.userCode || !device.verificationUrl) fail('invalid_device', 'The server returned an incomplete authorization.')
    const url = new URL(device.verificationUrl, origin)
    if (url.origin !== origin) fail('invalid_device', 'The approval page is outside OpenVR.')
    device.verificationUrl = url.href
    device.scope = scope
    await writeJSON(deviceFile, device, true)
  }
  const { userCode, verificationUrl, expiresAt, interval, scope } = device
  const pending = { status: 'pending', userCode, verificationUrl, expiresAt, interval, scope, next: 'openvr login --poll' }
  const watching = o.wait || (!o['no-wait'] && isInteractive)
  if (!o.poll && !watching) return pending
  if (!o.poll) log('Open ' + verificationUrl + '\nConfirm code ' + userCode + ' and the account. Choose Allow access to authorize this terminal.')
  const deadline = ctx.deadline()
  do {
    const approved = Date.now() >= new Date(expiresAt).getTime() ? { status: 'expired' } :
      await api('device-poll', { deviceCode: device.deviceCode }, true)
    if (approved.status === 'pending') {
      if (!watching || Date.now() >= deadline) return pending
      await wait(Math.max(1000, Math.min(30000, Number(interval || 3) * 1000)))
      continue
    }
    if (approved.status === 'approved' && approved.token && approved.user) {
      await writeJSON(authFile, { token: approved.token }, true)
      await rm(deviceFile, { force: true })
      return { status: 'completed', user: approved.user, scope: approved.scope || scope }
    }
    await rm(deviceFile, { force: true })
    fail('device_' + approved.status, 'Device authorization ' + approved.status + '.', 'Run openvr login to get a new code.', { status: approved.status })
  } while (true)
}
