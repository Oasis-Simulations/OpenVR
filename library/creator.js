import { gamesScreen } from './creator-games.js'
import { reportForm } from './report.js'
import { scopes } from '../cli/scopes.mjs'

// All values supplied by publishers, archives and the server are rendered as
// text. The launcher never injects a creator's HTML, even for private previews.
const el = (tag, text = '', props = {}) => Object.assign(document.createElement(tag), { textContent: text }, props)
const box = (className, ...items) => {
  const group = el('div', '', { className })
  group.append(...items)
  return group
}
const link = (text, href, className = '', outside = false) =>
  el('a', text, { href, className, ...(outside ? { target: '_blank', rel: 'noopener noreferrer' } : {}) })
const field = (parent, title, props = {}, tag = 'input') => {
  const label = el('label', title)
  const input = el(tag, '', props)
  label.append(input)
  parent.append(label)
  return input
}
let view, waitingFile, waitingPublish
export async function show(root, file, publish = false) {
  const dialog = root.closest('dialog')
  const heading = dialog.querySelector('#creator-heading')
  view?.abort()
  view = new AbortController()
  const { signal } = view
  if (file) { waitingFile = file; waitingPublish = publish }
  const [page, id] = location.hash.slice(1).split('/')
  const profile = !page && location.pathname.startsWith('/@')
  let user
  const notice = el('p', '', { className: 'notice' })
  notice.setAttribute('role', 'alert')
  const body = el('div')
  root.replaceChildren(body, notice)
  dialog.addEventListener('close', () => { view.abort(); waitingFile = null }, { once: true, signal })
  function screen(title, small = false) {
    if (signal.aborted) return
    heading.textContent = title
    dialog.toggleAttribute('data-small', small)
    dialog.scrollTop = 0
    notice.textContent = ''
    body.replaceChildren()
  }
  const showError = error => {
    if (signal.aborted) return
    notice.textContent = [error.message, error.fix].filter(Boolean).join(' ')
    notice.scrollIntoView({ block: 'nearest' })
  }
  function navigate(path, replace = false) {
    if (signal.aborted) return
    if (replace || location.hash === '#' + path || location.pathname !== '/') {
      history[replace ? 'replaceState' : 'pushState'](null, '', '/#' + path)
      void show(root)
    } else location.hash = path
  }
  function button(text, action, className = '') {
    const control = el('button', text, { type: 'button', className })
    control.onclick = async () => {
      if (control.disabled) return
      notice.textContent = ''
      control.disabled = true
      try { await action() } catch (e) { showError(e) }
      finally { control.disabled = control.dataset.blocked === 'true' }
    }
    return control
  }
  const actions = (...items) => box('actions', ...items)
  const panel = (...items) => box('panel', ...items)
  function form() {
    const node = el('form')
    node.onkeydown = e => {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !e.isComposing) {
        e.preventDefault()
        node.querySelector('button.primary')?.click()
      }
    }
    node.onsubmit = event => { event.preventDefault(); node.querySelector('button.primary')?.click() }
    return node
  }
  async function api(path, payload) {
    const res = await fetch('/api/' + path, { cache: 'no-store', signal,
      ...(payload ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) } : {}) })
    const data = await res.json().catch(() => null)
    if (!res.ok || !data) throw Object.assign(Error(data?.error || 'Couldn’t connect to OpenVR. Try again.'), { fix: data?.fix })
    return data
  }
  const accounts = (action, input) => api('accounts', action && { action, ...input })
  const request = (data, query = '') => api('projects' + query, data)
  function session(current) {
    user = current
    const signin = document.querySelector('#signin')
    if (signin) signin.textContent = user ? 'Your games' : 'Sign in'
    const admin = document.querySelector('#admin')
    if (admin) admin.hidden = !user?.admin
    try {
      for (const [key, on] of [['openvr.account', user], ['openvr.admin', user?.admin]]) {
        if (on) localStorage.setItem(key, '1')
        else localStorage.removeItem(key)
      }
    } catch { /* Private browsing can disable storage. */ }
  }
  const logout = () => button('Sign out', async () => {
    await accounts('logout')
    waitingFile = null
    session(null)
    navigate('creator', true)
  })
  function signIn() {
    screen(waitingFile && waitingPublish ? 'Sign in to publish.' : 'Sign in or create an account.', true)
    const google = button('Continue with Google', async () => {
      // A local conversion can be over 100 MB. Keep its File in this tab's
      // memory throughout OAuth instead of persisting it or uploading early.
      if (!waitingFile) {
        const { url } = await accounts('google', { to: location.hash })
        location.assign(url)
        return
      }
      const flow = crypto.randomUUID()
      const channel = new BroadcastChannel('openvr-signin-' + flow)
      const popup = window.open('about:blank', '_blank', 'popup,width=560,height=740')
      if (!popup) {
        channel.close()
        throw Error('Allow the Google sign-in window to keep this game open, or use email and password.')
      }
      popup.opener = null
      let timer
      const cancel = button('Cancel Google sign-in', () => end())
      const end = () => {
        clearTimeout(timer)
        channel.close()
        cancel.remove()
        popup.close()
        google.hidden = false
      }
      google.hidden = true
      google.after(cancel)
      signal.addEventListener('abort', end, { once: true })
      // The provider can sever the popup's window reference. Only a completion
      // message crosses tabs. Verify the new session with our server.
      channel.onmessage = async () => {
        end()
        try { await signedIn((await accounts()).user) } catch (error) { showError(error) }
      }
      timer = setTimeout(end, 600000)
      try {
        const { url } = await accounts('google', { to: '#return-upload/' + flow })
        if (!signal.aborted && cancel.isConnected) popup.location.replace(url)
      } catch (error) {
        end()
        throw error
      }
    }, 'google wide')
    // System authentication and browser autofill work without any external scripts.
    const mark = el('img', '', { src: '/assets/google.svg', alt: '', width: 20, height: 20 })
    mark.setAttribute('aria-hidden', 'true')
    google.prepend(mark)
    if (waitingFile) body.append(el('p', 'Ready to upload · ' + waitingFile.name + '. It stays open here while you sign in.'))
    const login = form()
    const email = field(login, 'Email address', { type: 'email', name: 'email', autocomplete: 'username',
      placeholder: 'you@example.com', required: true, maxLength: 254 })
    const password = field(login, 'Password', { type: 'password', name: 'password', autocomplete: 'current-password',
      placeholder: 'At least 10 characters', minLength: 10, required: true })
    login.append(el('p', 'New email? We’ll create your account. Save your password because email resets are unavailable.', { className: 'fine' }))
    login.append(button('Continue with email', async () => {
      if (!login.reportValidity()) return
      const result = await accounts('password', { email: email.value, password: password.value })
      password.value = ''
      await signedIn(result.user)
    }, 'primary wide'))
    const terms = el('p', '', { className: 'fine' })
    terms.append('Google and password accounts are separate. By continuing you agree to the ',
      link('Terms', '/terms', '', true), ' and ', link('Privacy Policy', '/privacy', '', true), '.')
    body.append(google, box('or', 'or'), login, terms)
    if (page === 'signin-error') notice.textContent = 'Google sign-in was cancelled or expired. Please try again.'
  }
  function handleSetup(settings = false) {
    screen(settings ? 'Account settings' : 'Claim your handle', !settings)
    const claim = form()
    const handle = field(claim, 'Handle', { placeholder: 'Your handle', autocomplete: 'off', spellcheck: false,
      autocapitalize: 'off', maxLength: 20, value: user.handle || '' })
    const feedback = el('p', '', { className: 'fine' })
    feedback.setAttribute('role', 'status')
    const address = el('code')
    const submit = button(settings ? 'Change handle' : 'Claim handle', async () => {
      handle.readOnly = true
      let result
      try { result = await accounts('claim', { handle: handle.value }) }
      catch (error) {
        handle.readOnly = false
        handle.oninput()
        throw error
      }
      session({ ...user, handle: result.handle })
      navigate(settings ? 'settings' : page === 'signin-error' ? 'creator' : location.hash.slice(1) || 'creator', true)
    }, 'primary wide')
    claim.append(address, feedback, submit)
    let timer
    handle.oninput = () => {
      const name = handle.value
      clearTimeout(timer)
      submit.disabled = true
      submit.dataset.blocked = 'true'
      address.textContent = location.host + '/@' + (name || 'your-handle')
      feedback.className = 'fine'
      if (name === user.handle) { feedback.textContent = 'Your current public address'; return }
      if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,19}$/.test(name)) {
        feedback.textContent = 'Use 3–20 letters, numbers, hyphens or underscores. Start with a letter or number.'
        return
      }
      feedback.textContent = 'Checking availability…'
      timer = setTimeout(async () => {
        try {
          const { available } = await accounts('available', { handle: name })
          if (handle.value !== name) return
          feedback.className = available ? 'fine tag' : 'fine error'
          feedback.textContent = available ? 'Available' : 'That handle is taken.'
          submit.disabled = !available
          submit.dataset.blocked = String(!available)
        } catch (error) { if (handle.value === name) feedback.textContent = error.message }
      }, 250)
    }
    handle.oninput()
    if (settings) body.append(actions(link('Your games', '#creator'), link('View public profile', '/@' + user.handle, '', true)))
    body.append(el('p', user.email || user.name), claim, logout())
    if (!settings) { handle.focus(); return }
    const tokens = panel(el('h3', 'Authorized terminals'))
    body.append(panel(el('h3', 'Your account ID'), el('p', 'Share this ID with an owner to join their project.'), el('code', user.id)), tokens)
    void accounts('tokens').then(({ tokens: items }) => {
      if (!items.length) tokens.append(el('p', 'No active tokens'))
      for (const token of items) tokens.append(actions(el('span', token.name + ' · ' + (scopes[token.scope]?.label || token.scope)),
        button('Revoke', async () => {
          await accounts('token-revoke', { id: token.id })
          navigate('settings', true)
        })))
    }).catch(showError)
  }
  async function device() {
    screen('Authorize a terminal', true)
    const result = await accounts('device-info', { userCode: id })
    const state = status => {
      const info = { expired: 'This code expired. Run openvr login again to get a new one.', denied: 'Access denied.',
        approved: 'Access approved. Return to your terminal to finish signing in.', completed: 'The terminal is signed in.' }
      body.replaceChildren(el('p', info[status] || 'This request is unavailable.'), link('Your games', '#creator', 'button'))
    }
    if (result.status !== 'pending') return state(result.status)
    const access = scopes[result.scope]
    const confirm = el('label', 'I or my agent ran openvr login, and the codes match.')
    const check = el('input', '', { type: 'checkbox' })
    confirm.prepend(check)
    const decide = async action => {
      const decision = await accounts('device-' + action, { userCode: id })
      clearTimeout(timer)
      state(decision.status)
    }
    const allow = button('Allow access', () => decide('approve'), 'primary')
    allow.disabled = true
    check.onchange = () => { allow.disabled = !check.checked; allow.dataset.blocked = String(!check.checked) }
    body.append(el('strong', '@' + user.handle), el('p', user.email || user.id),
      el('h3', access.label), el('p', 'This lets the terminal ' + access.can[0].toLowerCase() + access.can.slice(1)),
      ...(access.cannot ? [el('p', 'It can’t ' + access.cannot[0].toLowerCase() + access.cannot.slice(1))] : []),
      el('p', 'Only approve a code you started yourself. Anyone with this access can act on your games.', { className: 'warning' }),
      box('device', id), el('small', 'Expires at ' + new Date(result.expiresAt).toLocaleTimeString()), confirm,
      actions(allow, button('Deny', () => decide('deny'))), logout())
    const timer = setTimeout(() => state('expired'), Math.max(0, Date.parse(result.expiresAt) - Date.now()))
    signal.addEventListener('abort', () => clearTimeout(timer))
  }
  async function signedIn(current) {
    if (signal.aborted) return
    session(current)
    if (!user) return signIn()
    if (page === 'return-upload' && id) {
      const channel = new BroadcastChannel('openvr-signin-' + id)
      channel.postMessage('signed-in')
      channel.close()
      screen('Signed in', true)
      body.append(el('p', 'Return to your original tab to continue with your game.'))
      window.close()
      return
    }
    if (!user.handle) return handleSetup()
    if (page === 'settings') return handleSetup(true)
    if (page === 'device') return device()
    if (page === 'admin') {
      const { adminScreen } = await import('./admin.js')
      return adminScreen({ body, screen, button, link, el, box, actions, showError, signal, admin: input => api('admin', input) })
    }
    screen('Your games')
    body.append(el('p', 'Loading games…'))
    const data = await request()
    if (signal.aborted) return
    const file = waitingFile, publishing = !!file && waitingPublish
    waitingFile = null
    await gamesScreen({ user, data, page, id, file, publishing, signal, reopen: selected => show(root, selected, publishing), request, body, screen, button, navigate,
      logout, el, actions, panel, link, field, showError, form, box })
  }
  function report(game) {
    const holder = el('div')
    const open = button('Report game', () => { open.replaceWith(reportForm(game)) })
    holder.append(open)
    return holder
  }
  screen('OpenVR', true)
  body.append(el('p', 'Connecting…'))
  try {
    if (profile) {
      const name = location.pathname.slice(2).split('/')[0]
      const data = await api('accounts?profile=' + encodeURIComponent(name))
      screen(data.official ? data.name : '@' + data.handle)
      const { length } = data.games
      body.append(el('p', (data.official ? 'Official games from OpenVR' : 'Creator on OpenVR') + ' · ' +
        (length ? length + (length === 1 ? ' public game' : ' public games') : 'No public games yet')))
      for (const game of data.games) {
        const text = box('', el('h3', game.title), el('p', game.description), actions(link('Play ' + game.title, game.url, 'button primary'), report(game)))
        const row = box('panel admin-game', text)
        if (game.cover) {
          const cover = link('', game.url, 'cover')
          cover.tabIndex = -1
          cover.setAttribute('aria-hidden', 'true')
          cover.append(el('img', '', { src: game.cover, alt: '', referrerPolicy: 'no-referrer', onerror: () => cover.remove() }))
          row.prepend(cover)
        }
        body.append(row)
      }
      body.append(actions(link('Back to OpenVR', '/')))
    } else await signedIn((await accounts()).user)
  } catch (e) {
    if (signal.aborted) return
    screen('OpenVR', true)
    body.append(actions(button('Try again', () => show(root, file)), link('Your games', '/#creator')))
    showError(e)
  }
}
