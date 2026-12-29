import { createHash, randomBytes } from 'node:crypto'
import { AccountError } from './identity.mjs'
import { libraryHost } from './releases.mjs'

const callback = 'https://' + libraryHost + '/api/accounts?callback=google'
export function createProvider({ url = process.env.OPENVR_SUPABASE_URL, key = process.env.OPENVR_SUPABASE_KEY, send = fetch } = {}) {
  const endpoint = path => {
    if (!url?.startsWith('https://') || !key) throw new AccountError('Sign-in is not configured on this server.', 503)
    return new URL('/auth/v1/' + path, url)
  }
  async function post(path, body) {
    const res = await send(endpoint(path), {
      method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(15000),
    })
    const data = await res.json()
    if (res.status === 429) throw new AccountError('Too many attempts. Wait a minute and try again.', 429, 'rate_limit')
    if (!res.ok && path.endsWith('password') && data.error_code === 'invalid_credentials') return null
    if (!res.ok || !data.access_token) {
      if (data.error_code === 'weak_password')
        throw new AccountError('Choose a longer, unique password that has not appeared in a data breach.', 422, 'weak_password')
      if (res.status >= 500) throw new AccountError('Sign-in is temporarily unavailable.', 503)
      throw new AccountError('Check your email and password, or use your original sign-in method.', 401, 'invalid_credentials')
    }
    const id = data.user?.id?.replaceAll('-', '')
    if (!data.user?.email || !/^[a-f0-9]{32}$/.test(id))
      throw new AccountError('Sign-in failed. Start again.', 401)
    if (path.endsWith('pkce')) {
      // With email confirmation off, a password account cannot prove mailbox
      // ownership. Never grant access to a Google workspace on matching email,
      // even if the underlying auth service automatically links identities.
      const google = data.user.identities?.find(i => i.provider === 'google')
      const subject = google?.identity_data?.sub
      if (!subject || !google.identity_data.email_verified) throw new AccountError('Google sign-in failed.', 401)
      return { id: createHash('sha256').update('openvr/google/' + subject).digest('hex').slice(0, 32),
        email: google.identity_data.email, name: 'Creator', onboard: true, provider: 'google' }
    }
    return { id, email: data.user.email, name: 'Creator', onboard: true, provider: 'password' }
  }
  return {
    async password(email, password, beforeRegistration) {
      const body = { email, password }
      const user = await post('token?grant_type=password', body)
      if (user) return user
      await beforeRegistration?.()
      const created = await post('signup', body)
      if (!created) throw new AccountError('Check your email and password.', 401)
      return created
    },
    google() {
      const verifier = randomBytes(48).toString('base64url')
      const target = endpoint('authorize')
      target.search = new URLSearchParams({ provider: 'google', prompt: 'select_account', redirect_to: callback,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 's256' })
      return { verifier, url: target.href }
    },
    exchange: (auth_code, code_verifier) => post('token?grant_type=pkce', { auth_code, code_verifier }),
  }
}
