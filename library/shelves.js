// The homepage rows. Each holds a few games. "See all" opens the full list.
import { art, games, mode } from './catalog.js'
import { credit } from './credit.js'
import { limits } from './sections.js'

const el = (tag, props, ...children) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}

/** A cover, its name and who made it. The same card fills the full list. */
export function tile(game, open, eager) {
  const img = new Image()
  // The headset gallery draws the same pictures, which needs readable pixels.
  img.crossOrigin = 'anonymous'
  img.referrerPolicy = 'no-referrer'
  img.alt = ''
  img.draggable = false
  if (!eager) img.loading = 'lazy'
  img.onerror = () => { img.onerror = null; img.src = '/assets/icon.svg' }
  img.src = art(game)
  const button = el('button', { title: game.title, onclick: () => open(games.indexOf(game)) }, el('div', { className: 'art' }, img),
    el('strong', { textContent: game.title }), el('small', { textContent: game.category + ' · ' + mode(game) }))
  button.setAttribute('aria-label', game.title)
  button.setAttribute('aria-haspopup', 'dialog')
  const holder = el('div', { className: 'tile' }, ...[button, credit(game)].filter(Boolean))
  holder.dataset.game = game.id
  return holder
}

export function createShelves(root, { rows, kinds }, { open, focus, seeAll }) {
  let current
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  const mark = () => {
    for (const node of root.querySelectorAll('.tile')) {
      const button = node.firstChild
      if (node.dataset.game === current) button.setAttribute('aria-current', 'true')
      else button.removeAttribute('aria-current')
    }
  }
  function shelf({ id, title, note }) {
    const heading = el('h2', { id: 'shelf-' + id, textContent: title })
    const all = el('button', { className: 'see-all', textContent: 'See all' })
    all.setAttribute('aria-haspopup', 'dialog')
    const rail = el('div', { className: 'rail' })
    rail.setAttribute('role', 'group')
    const arrows = [-1, 1].map(way => {
      const arrow = el('button', { className: 'round glass turn', hidden: true,
        onclick: () => rail.scrollBy({ left: way * rail.clientWidth, behavior: still.matches ? 'instant' : 'smooth' }) })
      arrow.innerHTML = '<svg aria-hidden="true"><use href="#arrow"/></svg>'
      arrow.setAttribute('aria-label', (way < 0 ? 'Back in ' : 'More in ') + title)
      return arrow
    })
    const measure = () => {
      const spare = rail.scrollWidth - rail.clientWidth
      for (const arrow of arrows) arrow.hidden = spare < 8
      arrows[0].disabled = rail.scrollLeft < 8
      arrows[1].disabled = rail.scrollLeft > spare - 8
    }
    rail.addEventListener('scroll', measure, { passive: true })
    new ResizeObserver(measure).observe(rail)
    // Arrow keys move along this row. Elsewhere they change the selected game.
    rail.addEventListener('keydown', event => {
      const way = { ArrowLeft: -1, ArrowRight: 1 }[event.key], from = event.target.closest('.tile')
      if (!way || !from || event.metaKey || event.ctrlKey || event.altKey) return
      event.preventDefault()
      const next = way < 0 ? from.previousElementSibling : from.nextElementSibling
      if (!next) return
      next.firstChild.focus()
      focus(games.findIndex(game => game.id === next.dataset.game))
    })
    const section = el('section', { className: 'shelf' },
      el('div', { className: 'shelf-head' }, el('div', {}, heading, el('p', { textContent: note })), all, ...arrows), rail)
    section.setAttribute('aria-labelledby', heading.id)
    root.append(section)
    function fill(list, eager, label = title) {
      const top = list.slice(0, limits.row)
      rail.style.setProperty('--cards', Math.min(4, Math.max(3, top.length)))
      rail.replaceChildren(...top.map((game, i) => tile(game, open, eager && i < 4)))
      rail.setAttribute('aria-label', label)
      rail.scrollLeft = 0
      all.setAttribute('aria-label', 'See all: ' + label)
      mark()
      measure()
    }
    return { section, all, rail, fill }
  }
  for (const [i, row] of rows.entries()) {
    const { section, all, fill } = shelf(row)
    all.onclick = () => seeAll({ title: row.title, games: row.games })
    // The full list and its search are always beside the first row.
    if (!i) {
      all.after(document.querySelector('#browse'))
      all.hidden = row.id === 'all'
      section.id = 'first-shelf'
    }
    fill(row.games, !i)
  }
  if (kinds.length) {
    const { all, rail, fill } = shelf({ id: 'categories', title: 'Explore categories', note: 'Pick the kind of game you feel like.' })
    const chips = el('div', { className: 'chips' }), status = el('p', { className: 'sr-only' })
    chips.setAttribute('role', 'group')
    chips.setAttribute('aria-label', 'Categories')
    status.setAttribute('role', 'status')
    function pick(kind, first) {
      for (const chip of chips.children) chip.setAttribute('aria-pressed', String(chip.textContent === kind.name))
      fill(kind.games, false, kind.name)
      all.onclick = () => seeAll({ category: kind.name })
      if (!first) status.textContent = kind.name + ', ' + kind.games.length + (kind.games.length === 1 ? ' game' : ' games')
    }
    chips.append(...kinds.map(kind => el('button', { textContent: kind.name, onclick: () => pick(kind) })))
    rail.before(chips, status)
    pick(kinds[0], true)
  }
  return { select(game) { current = game.id; mark() } }
}
