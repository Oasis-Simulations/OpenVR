// What the homepage shows, from the games an admin put there. A small catalog
// is one row. A larger one splits up, and a row that would mostly repeat the
// games above it stays out. The server decides if the popular list is long
// enough to mean something, and sends only its order.
import { categories, other } from '../cli/categories.mjs'

export const limits = { few: 8, row: 8, featured: 3, fresh: 4, kinds: 2 }

/** Categories that have games, the largest first and Other last. */
export function kinds(games) {
  return categories.map(name => ({ name, games: games.filter(game => game.category === name) }))
    .filter(kind => kind.games.length)
    .sort((a, b) => (a.name === other) - (b.name === other) || b.games.length - a.games.length)
}

export function sections(games, popular = []) {
  const all = { id: 'all', title: 'Games', note: 'Play on your headset or in your browser.', games }
  if (games.length < limits.few) return { rows: [all], kinds: [] }
  const rows = [], shown = new Set()
  function add(row, least) {
    const top = row.games.slice(0, limits.row)
    if (row.games.length < least || top.filter(game => shown.has(game)).length > top.length / 2) return
    for (const game of top) shown.add(game)
    rows.push(row)
  }
  add({ id: 'featured', title: 'Featured', note: 'Picked by OpenVR.', games: games.filter(game => game.featured) }, limits.featured)
  add({ id: 'popular', title: 'Popular', note: 'The games people open most.',
    games: popular.map(id => games.find(game => game.id === id)).filter(Boolean) }, limits.fresh)
  add({ id: 'new', title: 'New', note: 'The latest games on OpenVR.',
    games: games.filter(game => game.published).sort((a, b) => b.published - a.published) }, limits.fresh)
  const groups = kinds(games)
  return { rows: rows.length ? rows : [all], kinds: groups.length < limits.kinds ? [] : groups }
}
