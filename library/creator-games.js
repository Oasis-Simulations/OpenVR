// The browser and command line both follow the same deployment records.
// Publishing is always an explicit, revision-checked action.
const stages = { uploading: 'Uploading', checking: 'Server checks', preview: 'Private preview ready',
  reviewing: 'Automatic review', ready: 'Ready to publish', failed: 'Review needs attention', published: 'Published' }
const live = project => project.active && project.visibility !== 'private'
const formatTime = date => new Date(date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export async function gamesScreen(ctx) {
  const { user, data, page, id, file, signal, request, body, screen, button, navigate, logout,
    el, actions, panel, link, field, showError, form, box } = ctx
  const { projects, jams = [] } = data
  const back = () => link('Your games', '#creator')
  const home = () => actions(back(), link('@' + user.handle, '#settings'))
  const primary = (name, path) => button(name, () => navigate(path), 'primary')
  const ref = project => ({ project: project.id, revision: project.revision })
  const change = (project, action, extra = {}) => request({ action, ...ref(project), ...extra })
  const projectLink = project => link(project.title, '#game/' + project.id)
  function dashboard() {
    screen('Your games')
    body.append(box('actions spread', actions(link('@' + user.handle, '#settings'), logout()), primary('Upload your game', 'upload')))
    if (!projects.length) {
      body.append(box('panel empty', el('img', '', { src: '/assets/icon.svg', alt: '' }),
        el('h3', 'No games yet'), el('p', 'Start with a built web game or give the instructions to your agent.'),
        button('Upload a private game', () => navigate('upload'))))
      return
    }
    for (const p of projects) {
      const latest = p.deployments?.[0]
      const state = live(p) ? (p.visibility === 'public' ? 'Public' : 'Unlisted') : 'Private'
      const note = latest && latest.releaseId !== p.active ? ' · ' + stages[latest.stage] : ''
      const row = box('panel game-list', box('', el('h3', p.title), el('p', state + note + (p.owner === user.id ? '' : ' · Team'))))
      if (live(p)) row.append(link('Play', p.url, 'button', true))
      row.append(button('Manage', () => navigate('game/' + p.id)))
      body.append(row)
    }
  }
  function preview(p, version) {
    return button('Play private preview', async () => {
      const { url, token } = await change(p, 'preview', { version })
      const target = el('form', '', { action: url, method: 'post', target: '_blank', rel: 'noopener' })
      target.append(el('input', '', { type: 'hidden', name: 'token', value: token }))
      body.append(target)
      target.submit()
      target.remove()
    })
  }
  function liveLink(p) {
    const address = el('input', '', { readOnly: true, value: p.url })
    address.setAttribute('aria-label', 'Game link')
    address.onfocus = () => address.select()
    return panel(el('h3', p.visibility === 'public' ? 'Public' : 'Unlisted · Anyone with the link can play'),
      address, actions(link('Play in browser', p.url, 'button primary', true), button('Copy link', async () => {
        try { await navigator.clipboard.writeText(p.url); address.select() } catch { address.select() }
      })))
  }
  function details(p, d) {
    screen('Confirm details')
    body.append(actions(back(), projectLink(p)))
    const fields = form(), inputs = {}
    const schema = { title: ['Title', 80], description: ['Description', 400], genre: ['Genre', 32],
      controls: ['Controls', 500], players: ['Players', 80] }
    // Existing games keep website edits unless the publisher changes the fields.
    const defaults = p.active || p.versions.length > 1 ? p : { ...p, ...d.details }
    for (const [key, [label, maxLength]] of Object.entries(schema)) {
      inputs[key] = field(fields, label, { maxLength, required: key === 'title', value: defaults[key] || '',
        placeholder: 'Auto' }, ['description', 'controls'].includes(key) ? 'textarea' : 'input')
    }
    const visibility = field(fields, 'Visibility', {}, 'select')
    for (const [value, title] of [['public', 'Public · Listed in discovery'], ['unlisted', 'Unlisted · Anyone with the link'],
      ['private', 'Private preview · Your team only']]) visibility.add(new Option(title, value))
    if (live(p)) visibility.value = p.visibility
    let jam
    if (jams.length) {
      jam = field(fields, 'Event (optional)', {}, 'select')
      jam.add(new Option('No event', ''))
      for (const item of jams) jam.add(new Option(item.title, item.id))
      jam.value = p.jam || ''
    }
    const publish = button('Publish', async () => {
      if (!fields.reportValidity()) return
      const details = Object.fromEntries(Object.entries(inputs).map(([key, node]) => [key, node.value.trim()]))
      const result = await change(p, 'publish', { version: d.releaseId, visibility: visibility.value, details,
        ...(jam ? { jam: jam.disabled ? '' : jam.value } : {}) })
      const fresh = result.projects.find(row => row.id === p.id)
      const publicLink = live(fresh)
      screen(publicLink ? 'Published' : 'Private preview')
      body.append(actions(back(), projectLink(fresh)), el('h2', fresh.title),
        publicLink ? liveLink(fresh) : panel(el('p', 'Only your team can play this release.'), preview(fresh, d.releaseId)))
    }, 'primary')
    const summary = el('p')
    visibility.onchange = () => {
      const privateOnly = visibility.value === 'private'
      if (jam) jam.disabled = visibility.value !== 'public'
      publish.textContent = privateOnly ? 'Save privately' : 'Publish'
      summary.textContent = privateOnly && live(p) ? 'Saving as private will also take your current game offline.'
        : live(p) ? 'This will replace the current release. Older versions stay in release history.'
          : privateOnly ? 'No public link will be created.' : 'This release goes live when you publish.'
    }
    visibility.onchange()
    fields.append(summary, actions(publish, button('Cancel', () => navigate('deployment/' + d.id))))
    body.append(fields)
  }
  function deployment(p, d) {
    const eligible = d.review === 'passed'
    const pending = d.review === 'pending'
    const published = d.stage === 'published'
    screen(stages[d.stage] || 'Deployment')
    body.append(actions(back(), projectLink(p)), el('h3', p.title), el('small', 'Deployment ID'), el('br'), el('code', d.id),
      el('br'), el('small', 'Release ID'), el('br'), el('code', d.releaseId))
    const stagesList = el('ol', '', { className: 'progress-list' })
    const sequence = ['uploading', 'checking', 'preview', 'reviewing', 'ready', 'published']
    const current = sequence.indexOf(d.stage === 'failed' ? 'reviewing' : d.stage)
    for (const [i, name] of sequence.entries()) {
      const item = el('li', stages[name], { className: current >= i ? 'done' : '' })
      if (current === i) item.setAttribute('aria-current', 'step')
      stagesList.append(item)
    }
    body.append(stagesList)
    if (published) body.append(liveLink(p))
    const checks = panel(el('h3', 'Review · ' + d.review))
    for (const message of d.validation) checks.append(el('p', '✓ ' + message))
    for (const report of d.findings) {
      checks.append(el('strong', [report.path, report.message].filter(Boolean).join(' · ')), el('p', report.fix || 'Check your export and upload again.'))
    }
    if (d.stage === 'uploading') checks.append(el('p', Math.round(d.loaded / (d.total || 1) * 100) + '% uploaded'))
    if (pending) checks.append(el('p', 'Keep the uploader running. If interrupted, choose the same export to resume.'))
    if (eligible && !d.findings.length) checks.append(el('p', 'Automated file checks passed. Play the game to check its controls and performance.'))
    body.append(checks)
    const options = actions()
    if (d.previewUrl) options.append(preview(p, d.releaseId))
    if (eligible) options.append(button('Confirm details', () => details(p, d), 'primary'))
    if (!eligible) options.append(primary(pending ? 'Resume upload' : 'Upload a fix', 'upload/' + p.id))
    if (pending) {
      options.append(button('Discard incomplete upload', async () => {
        if (!confirm('Discard the uploaded parts for this deployment?')) return
        await change(p, 'discard', { deployment: d.id })
        navigate('game/' + p.id)
      }))
      const timer = setTimeout(async () => {
        try {
          const fresh = await request()
          const row = fresh.projects.find(r => r.id === p.id)
          const next = row?.deployments.find(entry => entry.id === d.id)
          if (next && !signal.aborted) deployment(row, next)
          else if (!signal.aborted) navigate('creator')
        } catch (e) { showError(e) }
      }, 3500)
      signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
    }
    body.append(options)
  }
  function projectScreen(p) {
    screen(p.title)
    const refresh = async (action, input) => {
      await change(p, action, input)
      navigate('game/' + p.id, true)
    }
    body.append(home())
    if (live(p)) body.append(liveLink(p))
    if (p.external) return
    const commands = actions(primary('Upload a new release', 'upload/' + p.id))
    if (live(p)) commands.append(button('Unpublish', () => {
      if (confirm('Make this game private? Anyone using its current link will lose access.')) return refresh('unpublish')
    }))
    else if (p.active) commands.append(button('Restore listing', () => refresh('restore')))
    body.append(commands, el('p', 'New uploads stay private until you publish. Your live release stays playable during review.'))
    body.append(el('h3', 'Release history'))
    if (!p.deployments.length && !p.versions.length) body.append(el('p', 'No builds uploaded yet'))
    for (const d of p.deployments) {
      const version = p.versions.find(v => v.id === d.releaseId)
      const row = panel(el('h3', [version?.number, d.update?.title, stages[d.stage]].filter(Boolean).join(' · ')),
        el('p', formatTime(d.createdAt)), el('code', d.releaseId))
      if (d.update?.notes) row.append(el('p', d.update.notes))
      const buttons = actions(button('View deployment', () => navigate('deployment/' + d.id)))
      if (version) buttons.append(preview(p, version.id))
      if (d.review === 'passed' && live(p) && p.versions.findIndex(v => v.id === p.active) < p.versions.indexOf(version)) {
        buttons.append(button('Roll back', () => {
          if (confirm('Replace the live release with this version?')) return refresh('rollback', { version: version.id })
        }))
      }
      if (p.owner === user.id && version) buttons.append(button('Remove version', () => {
        if (confirm('Permanently remove this version?' + (version.id === p.active ? ' This will also take the game offline.' : '')))
          return refresh('remove', { version: version.id })
      }, 'danger'))
      row.append(buttons)
      body.append(row)
    }
    for (const v of p.versions.filter(v => !p.deployments.some(d => d.releaseId === v.id))) {
      const row = panel(el('strong', 'Earlier release · ' + formatTime(v.createdAt)), actions(preview(p, v.id),
        button('Confirm details', () => details(p, { releaseId: v.id, details: p }))))
      if (p.owner === user.id) row.append(button('Remove version', () => {
        if (confirm('Permanently remove this version?')) return refresh('remove', { version: v.id })
      }))
      body.append(row)
    }
    if (p.owner !== user.id) return
    const team = el('details')
    team.append(el('summary', 'Manage team and project'), el('p', 'Team members can upload, preview and publish. Find account IDs in Account settings.'))
    for (const member of p.members) team.append(actions(el('code', member), button('Revoke', () => refresh('revoke', { member }))))
    const member = field(team, 'Account ID', { maxLength: 32 })
    team.append(actions(button('Add member', () => refresh('grant', { member: member.value.trim() })), button('Delete project', async () => {
      if (!confirm('Permanently delete this game and all its releases?')) return
      await change(p, 'delete')
      navigate('creator')
    }, 'danger')))
    body.append(team)
  }
  const project = id && projects.find(p => p.id === id)
  if (page === 'upload') {
    if (id && !project) throw Error('That game is not available to this account.')
    screen('Upload or build a game')
    const root = el('div')
    body.append(actions(back(), project ? projectLink(project) : link('@' + user.handle, '#settings')), root)
    const { uploadScreen } = await import('./upload.js')
    if (signal.aborted) return
    const targets = projects.filter(p => !p.external)
    if (file && targets.length) {
      const choice = el('div')
      const target = field(choice, 'Destination game', {}, 'select')
      target.add(new Option('New game', ''))
      for (const game of targets) target.add(new Option(game.title, game.id))
      target.value = project?.id || ''
      target.onchange = () => {
        const path = target.value ? 'upload/' + target.value : 'upload'
        history.replaceState(null, '', '/#' + path)
        void ctx.reopen(file)
      }
      body.insertBefore(choice, root)
    }
    await uploadScreen({ root, request, account: user, data, project, file, navigate, signal })
  } else if (page === 'game' && project) projectScreen(project)
  else if (['deployment', 'preview'].includes(page)) {
    const p = projects.find(p => p.deployments.some(d => d.id === id))
    if (!p) throw Error('No deployment found for this account. Check the link and the signed-in account.')
    deployment(p, p.deployments.find(d => d.id === id))
  } else dashboard()
}
