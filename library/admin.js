// The server checks the session and admin list on every request. This page only
// draws what it returns. Titles, descriptions and reports come from strangers,
// so everything is set as text.
import { categories } from '../cli/categories.mjs'

const reasons = { broken: 'Doesn’t work', harmful: 'Harmful or misleading', rights: 'Used without permission', other: 'Something else' }
const verbs = { add: 'Added to homepage', feature: 'Featured', unfeature: 'Unfeatured', remove: 'Removed from homepage', offline: 'Taken offline', allow: 'Publishing allowed',
  category: 'Category changed', official: 'Marked as an OpenVR game', unofficial: 'No longer an OpenVR game', unlink: 'Link taken back' }
const sorts = { loads: 'Most played', newest: 'Newest' }
const order = {
  loads: (a, b) => (b.loads ?? -1) - (a.loads ?? -1),
  newest: (a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)),
}
const time = date => new Date(date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export async function adminScreen({ body, screen, button, link, el, box, actions, showError, signal, admin }) {
  let sort = 'loads'
  const run = input => async () => {
    let data
    try { data = await admin(input) } catch (error) {
      // Show the current games beside the reason the action was refused.
      try { render(await admin()) } catch { /* Keep the first error. */ }
      throw error
    }
    render(data)
  }
  const act = (label, game, input, className) => {
    const control = button(label, run(input), className)
    control.setAttribute('aria-label', label + ' · ' + (game.title || game.id))
    return control
  }
  const sure = (control, question) => {
    const go = control.onclick
    control.onclick = () => { if (confirm(question)) return go() }
    return control
  }
  const categoryChoice = game => {
    const select = el('select')
    select.setAttribute('aria-label', 'Category · ' + game.title)
    select.add(new Option(game.corrected ? 'Use the creator’s choice' : game.category + ' (creator’s choice)', ''))
    for (const name of categories) select.add(new Option(name, name))
    select.value = game.corrected
    select.onchange = async () => {
      select.disabled = true
      try { await run({ action: 'category', id: game.id, category: select.value })() } catch (error) { showError(error) }
    }
    return select
  }
  // The version and revision are the ones on screen. The server refuses if either changed.
  const exact = (action, { id, version, revision }) => ({ action, id, version, revision })

  function summary(game) {
    const text = box('', el('h3', game.title || 'Deleted game'))
    if (game.removed) { text.append(el('p', 'The creator deleted this game.')); return text }
    const creator = el('p', game.anonymous ? 'Name hidden from players · Owner ' : 'By ')
    creator.append(game.handle ? link('@' + game.handle, '/@' + game.handle, '', true) : game.publisher)
    text.append(creator)
    if (game.official) text.append(el('p', 'Players see OpenVR as the creator.'))
    if (game.url) text.append(el('p', new URL(game.url).host))
    if (game.owner) text.append(el('code', game.owner))
    if (game.description) text.append(el('p', game.description))
    const facts = [game.loads === null ? 'Page loads not counted' : game.loads !== undefined &&
      game.loads.toLocaleString() + (game.loads === 1 ? ' page load' : ' page loads'),
      game.publishedAt && 'Published ' + time(game.publishedAt)].filter(Boolean)
    if (facts.length) text.append(el('p', facts.join(' · ')))
    const { decision } = game
    if (decision) text.append(el('p', (verbs[decision.action] || decision.action) + ' by ' + (decision.by.email || decision.by.name) +
      ' · ' + time(decision.at), { className: 'fine' }))
    return text
  }
  function panel(game, ...controls) {
    const row = box('panel admin-game')
    if (game.cover) {
      const cover = el('img', '', { src: game.cover, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' })
      cover.onerror = () => cover.remove()
      row.append(cover)
    }
    const text = summary(game)
    const play = game.url && link('Play', game.url, 'button', true)
    play?.setAttribute('aria-label', 'Play · ' + game.title)
    text.append(actions(...[play, ...controls].filter(Boolean)))
    row.append(text)
    return row
  }
  function section(title, items, empty, draw) {
    const group = el('section')
    group.append(el('h2', title + (items.length ? ' · ' + items.length : '')))
    if (!items.length) group.append(el('p', empty))
    else group.append(...items.map(draw))
    return group
  }
  function render(data) {
    if (signal.aborted) return
    const { games, offline, reports } = data
    screen('Admin')
    body.append(actions(link('Your games', '#creator'), button('Reload', run())))
    body.append(section('Reports', reports, 'No open reports.', report => {
      const { game } = report
      const take = !game.removed && !game.external && !game.offline && act('Take offline', game, { action: 'offline', id: game.id }, 'danger')
      if (take) sure(take, 'Take “' + game.title + '” offline? Its link stops working for everyone, and the creator can’t publish it again until an admin allows it.')
      const row = panel(game, act('Dismiss', game, { action: 'dismiss', report: report.id }), take)
      const note = box('admin-report', el('strong', (reasons[report.reason] || report.reason) + ' · ' + time(report.createdAt)))
      if (report.details) note.append(el('p', report.details))
      if (game.version !== report.version && !game.removed) note.append(el('p', 'The game has a different release now.', { className: 'fine' }))
      if (game.offline) note.append(el('p', 'This game is offline.', { className: 'fine' }))
      row.lastChild.prepend(note)
      return row
    }))
    const label = el('label', 'Sort games by')
    const choice = el('select')
    for (const [value, title] of Object.entries(sorts)) choice.add(new Option(title, value))
    choice.value = sort
    const lists = el('div')
    const list = () => {
      const sorted = games.toSorted(order[sort])
      const row = game => {
        const item = panel(game,
          !game.homepage && act('Add to homepage', game, exact('add', game), 'primary'),
          game.homepage && act(game.featured ? 'Move to front' : 'Feature', game, exact('feature', game)),
          game.featured && act('Unfeature', game, { action: 'unfeature', id: game.id }),
          game.homepage && act('Remove from homepage', game, { action: 'remove', id: game.id }),
          game.official ? act('Undo OpenVR game', game, { action: 'unofficial', id: game.id })
            : sure(act('Mark as OpenVR game', game, exact('official', game)), 'Show “' + game.title + '” as made by OpenVR? The account that owns it can still update it.'),
          game.link && sure(act('Take back link', game, { action: 'unlink', id: game.id }), 'Take back “' + game.link + '”? The link stops working and nobody can claim the name. The game stays public at a temporary link.'))
        const tag = [game.official && 'Official OpenVR game', game.featured && 'Featured', game.external && 'Hosted by its publisher', game.updated && 'Updated since you added it'].filter(Boolean).join(' · ')
        const group = el('label', 'Category')
        group.append(categoryChoice(game))
        item.lastChild.append(group)
        if (tag) item.lastChild.firstChild.after(el('p', tag, { className: 'tag' }))
        return item
      }
      lists.replaceChildren(
        section('On the homepage', sorted.filter(game => game.homepage), 'No games are on the homepage.', row),
        section('Other public games', sorted.filter(game => !game.homepage), 'No other public games.', row))
    }
    choice.onchange = () => { sort = choice.value; list() }
    label.append(choice)
    body.append(label, el('p', 'Page loads count every visit to a game’s page. They are not unique players, and anyone can inflate them. The homepage shows a Featured row once three games are featured, the latest first.', { className: 'fine' }), lists)
    list()
    if (offline.length) body.append(section('Taken offline', offline, '', game =>
      panel(game, act('Allow publishing', game, { action: 'allow', id: game.id }))))
  }
  screen('Admin')
  body.append(el('p', 'Loading…'))
  try { render(await admin()) } catch (error) {
    if (signal.aborted) return
    screen('Admin', true)
    body.append(actions(link('Your games', '#creator', 'button')))
    showError(error)
  }
}
