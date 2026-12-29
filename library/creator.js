import { startRegistration, startAuthentication } from '@simplewebauthn/browser'

// No creator-supplied string is HTML. All build execution happens on an
// isolated host, including previews of files that haven't been published yet.
const element = (tag, text, attrs = {}) => Object.assign(document.createElement(tag), { textContent: text }, attrs)
const input = (name, size) => {
  const field = element('input', '', { placeholder: name, maxLength: size })
  field.setAttribute('aria-label', name)
  return field
}
const row = (...children) => {
  const box = element('div', '', { className: 'row' })
  box.append(...children)
  return box
}
async function request(path, data, zip) {
  const res = await fetch('/api/' + path, data || zip ? {
    method: 'POST', headers: zip ? { 'Content-Type': 'application/zip', 'X-OpenVR-Rights': 'confirmed' }
      : { 'Content-Type': 'application/json' }, body: zip || JSON.stringify(data),
  } : { cache: 'no-store' })
  const body = await res.json()
  if (!res.ok) throw Error(body.error || 'Please try again.')
  return body
}

let generation = 0
export async function show(root, pending) {
  const current = ++generation
  let user, projects = [], selected, busy = false
  const status = element('p', '', { role: 'status' })
  const body = element('div')
  root.replaceChildren(status, body)

  async function run(task) {
    if (busy || current !== generation) return
    busy = body.inert = true
    status.textContent = 'Working…'
    try {
      await task()
      status.textContent = ''
    } catch (error) {
      status.textContent = error.name === 'NotAllowedError' ? 'Passkey cancelled or unavailable. Try again on a device with a passkey.' : error.message
    } finally { busy = body.inert = false }
  }
  function button(label, action, primary = false) {
    const button = element('button', label, { type: 'button', className: 'pill ' + (primary ? 'solid' : 'glass') })
    button.onclick = () => run(action)
    return button
  }
  const link = (label, href) => element('a', label, { className: 'pill glass', href, target: '_blank', rel: 'noopener' })
  const add = (...nodes) => body.append(...nodes)
  const copy = text => add(element('p', text))
  const heading = text => add(element('h3', text))
  const accounts = (action, args) => request('accounts', action && { action, ...args })

  async function refresh(data, zip) {
    const query = zip ? '?' + new URLSearchParams(data) : ''
    const response = await request('projects' + query, data, zip)
    projects = response.projects
    if (zip) pending = null
    selected = response.project || selected
    render()
  }
  async function authenticate(name) {
    const { options } = name === undefined ? await accounts('login') : await accounts('register', { name })
    const start = name === undefined ? startAuthentication : startRegistration
    const response = await start({ optionsJSON: options })
    user = (await accounts('verify', { response })).user
    await refresh()
  }
  function render() {
    body.replaceChildren()
    if (pending) copy('Ready to upload · ' + pending.name)
    if (!user) {
      copy('Sign in with a passkey to manage games and invite collaborators. Playing and converting files are free to use without an account.')
      add(button('Sign in with passkey', () => authenticate(), true))
      heading('New creator')
      const name = input('Display name', 48)
      add(name, button('Create a passkey', () => authenticate(name.value)))
      copy('Your display name appears on published games. Save your passkey somewhere you can recover it. It’s your only way back into this account.')
      return
    }
    add(row(element('strong', user.name), button('Refresh', () => refresh()), button('Sign out', async () => {
      await accounts('logout')
      user = selected = null
      projects = []
      render()
    })))
    const code = element('code', user.id)
    add(element('p', 'Share this account ID with a project owner to join their team.'), code)
    heading('Projects')
    const menu = element('select')
    menu.setAttribute('aria-label', 'Select project')
    for (const project of projects) menu.add(new Option(project.title, project.id))
    menu.add(new Option('New project', ''))
    const project = projects.find(p => p.id === selected) || (!selected && selected !== '' && projects[0])
    menu.value = project?.id || ''
    menu.onchange = () => { selected = menu.value; render() }
    add(menu)
    if (!project) {
      const title = input('Project name', 80), genre = input('Genre', 32), description = input('Description', 400)
      if (pending) title.value = pending.name.replace(/\.zip$/i, '').slice(0, 80)
      add(title, genre, description, button('Create private project', () => refresh({
        action: 'create', title: title.value, genre: genre.value, description: description.value,
      }), true))
      return
    }
    const owner = project.owner === user.id
    const ref = { project: project.id, revision: project.revision }
    const update = (action, params) => refresh({ ...ref, action, ...params })
    if (project.external) {
      copy('Managed on a separate deployment.')
      add(link('Open game', project.url))
      return
    }
    heading('Upload a build')
    copy('Use a finished WebXR ZIP up to 4 MB, including one from an agent. Put index.html at the root. Anyone who plays can inspect client files. Keep secrets and private logic on a server.')
    const file = element('input', '', { type: 'file', accept: '.zip' })
    file.setAttribute('aria-label', 'WebXR ZIP')
    const rights = element('input', '', { type: 'checkbox' })
    const permission = element('label')
    permission.append(rights, ' I have permission to upload and publish this build.')
    add(file, permission, button('Upload privately', () => {
      const build = file.files[0] || pending
      if (!build || !/\.zip$/i.test(build.name)) throw Error('Choose a ZIP first.')
      if (build.size > 4 * 1024 * 1024) throw Error('Builds must be 4 MB or smaller.')
      if (!rights.checked) throw Error('Confirm that you have permission to publish this game.')
      return refresh(ref, build)
    }, true))
    if (project.versions.length) {
      heading('Versions')
      copy('Private builds are for your team. Anyone with an unlisted link can play. Public games appear in the public catalog. The home carousel is curated separately.')
      if (project.url && project.visibility !== 'private') {
        const url = element('input', '', { readOnly: true, value: project.url })
        url.setAttribute('aria-label', 'Game link')
        url.onfocus = () => url.select()
        add(url, link('Play current version', project.url))
      }
    }
    for (const [i, version] of project.versions.entries()) {
      const active = project.active === version.id
      const box = element('section')
      const visibility = element('select')
      for (const v of ['private', 'unlisted', 'public']) visibility.add(new Option(v, v))
      visibility.value = active ? project.visibility : 'private'
      visibility.setAttribute('aria-label', 'Visibility')
      const versionInfo = { version: version.id }
      const title = version.id.slice(0, 7) + ' · ' + new Date(version.createdAt).toLocaleString()
      box.append(element('strong', title), element('p', active ? 'Current · ' + project.visibility : 'Private draft'))
      const preview = button('Preview', async () => {
        const { token, url } = await request('projects', { ...ref, ...versionInfo, action: 'preview' })
        const form = element('form', '', { action: url, method: 'post', target: '_blank', rel: 'noopener' })
        form.append(element('input', '', { type: 'hidden', name: 'token', value: token }))
        body.append(form)
        form.submit()
        form.remove()
      })
      const publish = button(active ? 'Change visibility' : i > project.versions.findIndex(v => v.id === project.active) && project.active ? 'Roll back' : 'Publish', () =>
        update('publish', { ...versionInfo, visibility: visibility.value }), true)
      const tools = row(visibility, publish, preview)
      if (owner) tools.append(button('Remove', () => {
        if (confirm('Permanently remove this version?')) return update('remove', versionInfo)
      }))
      box.append(tools)
      add(box)
    }
    if (!owner) return
    heading('Team')
    copy('Team members can preview, upload and publish builds. Only the owner can remove versions or change membership.')
    for (const member of project.members) add(row(element('code', member), button('Revoke', () => update('revoke', { member }))))
    const member = input('Account ID', 32)
    add(member, row(button('Add member', () => update('grant', { member: member.value.trim() })),
      button('Delete project', async () => {
        if (confirm('Delete this project and every version permanently?')) {
          selected = ''
          await update('delete')
        }
      })))
  }
  await run(async () => {
    user = (await accounts()).user
    if (user) await refresh()
    else render()
  })
}
