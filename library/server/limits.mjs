// Vercel sets the client address. A self-hosted proxy must strip incoming
// forwarding headers and set the verified address itself.
import { createHmac } from 'node:crypto'
import { isIP } from 'node:net'
import { sharedDatabase } from './metadata.mjs'

const GiB = 1024 ** 3
export function network(ip) {
  if (isIP(ip) === 4) return ip
  if (isIP(ip) !== 6) return 'unknown'
  const canonical = new URL('https://[' + ip.split('%')[0] + ']').hostname.slice(1, -1)
  const mapped = /^::ffff:([\da-f]+):([\da-f]+)$/.exec(canonical)
  if (mapped) return mapped.slice(1).flatMap(pair => [parseInt(pair, 16) >> 8, parseInt(pair, 16) & 255]).join('.')
  const [head, tail] = canonical.split('::')
  const groups = head ? head.split(':') : []
  if (tail !== undefined) {
    const end = tail ? tail.split(':') : []
    while (groups.length + end.length < 8) groups.push('0')
    groups.push(...end)
  }
  return groups.slice(0, 4).join(':')
}

export function clientNetwork(request) {
  return network(request.headers.get('x-vercel-forwarded-for') || request.headers.get('x-real-ip'))
}

export class Limited extends Error {
  constructor(seconds) {
    super('Too many requests or the transfer allowance was reached. Retry in ' + Math.ceil(seconds / 60) + ' min.')
    this.seconds = seconds
  }
  response() {
    return Response.json({ error: this.message, code: 'rate_limit', retryAfter: this.seconds,
      fix: 'Wait for the limit to reset. Resume an interrupted upload with the same files.' },
    { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': String(this.seconds), 'X-Content-Type-Options': 'nosniff' } })
  }
}

// Every resource key and UTC period has a distinct domain. A bucket is
// unlinkable across resources, and no raw identifiers go to Postgres.
export function dimensions(key, rules) {
  if (!key || key.length < 32) throw Error('Server limits are not configured')
  return rules.map(([resource, subject, allowance, period = 600, units = 1]) => ({
    bucket: createHmac('sha256', key).update(JSON.stringify(['openvr/limits/v1', resource, subject, period])).digest('hex'),
    allowance, period, units,
  }))
}
export async function consume(rules, sql, key = process.env.OPENVR_SESSION_KEY) {
  const entries = dimensions(key, rules)
  sql ??= await sharedDatabase()
  const [row] = await sql`select openvr.consume(${sql.json(entries)}::jsonb) as retry`
  if (!Number.isSafeInteger(row?.retry) || row.retry < 0) throw Error('Could not confirm capacity')
  if (row.retry) throw new Limited(row.retry)
  return true
}

export function accountRules(request, action, input = {}) {
  const ip = clientNetwork(request)
  switch (action) {
    case 'password': {
      const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : ''
      return [['password', ip, 15], ['password-pair', [ip, email], 6], ['password-address', email, 30]]
    }
    case 'register': return [['signup', ip, 10, 3600], ['signup-total', '*', 250, 3600]]
    case 'google': return [['google', ip, 30]]
    case 'device-start': return [['terminal-start', ip, 12]]
    case 'device-poll': return [['terminal-poll', ip, 500]]
    case 'available': return [['availability', ip, 240]]
    case 'token-create': return [['issue-token', ip, 15, 3600]]
    case 'claim': return [['claim-handle', ip, 20]]
    default: return [['account-change', ip, 80]]
  }
}
export const accountLimit = (request, key, action, input) => consume(accountRules(request, action, input), undefined, key)

export function projectRules(request, user, input, owner, bytes = 0) {
  const ip = clientNetwork(request), { action } = input
  const operations = action === 'part' ? 'parts' : action === 'advance' ? 'advance' : 'writes'
  const rules = [['creator-' + operations, user.id, action === 'part' ? 420 : 100, 60]]
  if (action === 'create') rules.push(['new-project', user.id, 15, 3600], ['new-project-ip', ip, 40, 3600])
  if (['begin', 'upload'].includes(action))
    rules.push(['new-upload', user.id, 36, 3600], ['new-upload-ip', ip, 90, 3600])
  if (action === 'submit' || (action === 'advance' && input.stage === 'reviewing'))
    rules.push(['review', user.id, 30, 3600])
  if (action === 'media') rules.push(['media', user.id, 60, 3600])
  if (action === 'preview') rules.push(['preview', user.id, 60])
  if (bytes > 0) rules.push(
    ['ingress', user.id, 16 * GiB, 86400, bytes],
    ['owner-ingress', owner, 24 * GiB, 86400, bytes],
    ['network-ingress', ip, 32 * GiB, 86400, bytes],
    ['site-ingress', '*', 128 * GiB, 86400, bytes],
  )
  return rules
}
// Each check can look up several names.
export const nameRules = (request, user) => [['link-check', user.id, 240], ['link-check-ip', clientNetwork(request), 600]]
// The sitewide cap bounds stored text. The per-game rule stops one network
// from burying a game under repeated reports.
export function reportRules(request, game) {
  const ip = clientNetwork(request)
  return [['report', ip, 5], ['report-day', ip, 20, 86400], ['report-game', [ip, game], 2, 86400],
    ['report-site-day', '*', 1000, 86400]]
}
export const adminRules = user => [['admin', user.id, 240, 60]]
export function deliveryRules(request, size) {
  return [
    ['download', clientNetwork(request), 32 * GiB, 86400, size],
    ['all-downloads', '*', 512 * GiB, 86400, size],
  ]
}
