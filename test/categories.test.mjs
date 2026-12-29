// One category list for the site, server, command line and prompts, the row
// rules that use it, and the ranking behind the Popular row.
import assert from 'node:assert/strict'
import test from 'node:test'
import { categories, categoryOf } from '../cli/categories.mjs'
import { help } from '../cli/tooling.mjs'
import { publishPrompt } from '../library/agent-guide.js'
import { createCatalog } from '../library/api/catalog.mjs'
import { sections, limits } from '../library/sections.js'
import { curate, overview } from '../library/server/moderation.mjs'
import { popular, popularity } from '../library/server/projects.mjs'
import { statsKey } from '../library/server/presentation.mjs'
import { fixture, origin } from './project-fixture.mjs'

test('any genre lands in one category, and the list is offered wherever a genre is set', () => {
  for (const name of categories) for (const text of [name, name.toLowerCase(), ' ' + name.toUpperCase()]) assert.equal(categoryOf(text), name)
  for (const [genre, name] of Object.entries({ Electrical: 'Training', Racing: 'Sports & Racing', 'Racing simulator': 'Sports & Racing',
    'First-person shooter': 'Shooter', 'Tower defense': 'Strategy', Auto: 'Other', Game: 'Other', 'Spell thing': 'Other', '': 'Other', '<b>': 'Other', constructor: 'Other' })) {
    assert.equal(categoryOf(genre), name, genre)
  }
  for (const value of [null, undefined, 7, {}]) assert.equal(categoryOf(value), 'Other')
  for (const goal of ['new', 'existing', 'convert', 'update']) assert(publishPrompt({ host: 'openvr.dev', goal }).includes(categories.join(', ')))
  for (const name of categories) assert(help.includes(name), name)
})

test('rows appear only when they add something', () => {
  const make = (n, extra) => Array.from({ length: n }, (_, i) => ({ id: 'g' + i, category: categories[i % 3], published: i + 1, featured: i < 3, ...extra }))
  const ids = result => result.rows.map(row => row.id)
  const top = make(4).map(g => g.id)
  for (const n of [1, 3, limits.few - 1]) assert.deepEqual([ids(sections(make(n), top)), sections(make(n)).kinds], [['all'], []])
  assert.deepEqual(ids(sections(make(12), ['g3', 'g4', 'g5', 'g6'])), ['featured', 'popular', 'new'])
  assert.deepEqual(ids(sections(make(12), ['g0', 'g1', 'g2', 'g6'])), ['featured', 'new'], 'mostly the featured games again')
  assert.deepEqual(ids(sections(make(12), ['g9', 'gone', 'gone2', 'gone3'])), ['featured', 'new'], 'three of the ranked games left')
  assert.deepEqual(ids(sections(make(12, { featured: false, published: 0 }))), ['all'])
  const { kinds } = sections(make(10))
  assert.deepEqual(kinds.map(k => [k.name, k.games.length]), [['Action', 4], ['Shooter', 3], ['Adventure', 3]])
  assert.deepEqual(sections(make(10, { category: 'Puzzle' })).kinds, [], 'one category is no choice')
})

async function setup() {
  const f = await fixture()
  const publish = async (letter, title, genre) => {
    const maker = await f.account(letter)
    const p = (await maker.upload(await maker.create({ title, ...(genre && { genre }) }))).projects.find(row => row.title === title)
    return { maker, p: (await maker.action(p, 'publish', { version: p.versions[0].id, visibility: 'public' })).projects.find(row => row.id === p.id) }
  }
  return { ...f, publish }
}

test('older free text is accepted, and an admin’s category stays until it is cleared', async () => {
  const { publish, pick, games, store } = await setup()
  const { maker, p } = await publish('a', 'Wires', 'Electrical')
  assert.deepEqual([p.genre, p.category, p.categorySet], ['Electrical', 'Training', false])
  await pick(p)
  assert.deepEqual((await games()).map(g => [g.genre, g.category]), [['Electrical', 'Training']])
  const mine = async () => (await maker.read()).projects[0]
  // Creators cannot set the correction themselves.
  await maker.action(await mine(), 'category', { category: 'Action' }, 400)
  await maker.action(await mine(), 'details', { details: { genre: 'Weird new thing', category: 'Action' }, category: 'Action' })
  assert.equal((await games())[0].category, 'Other')
  for (const category of ['Nonsense', undefined, null]) await assert.rejects(curate(store, { id: p.id, action: 'category', category }), { status: 400 })
  await curate(store, { id: p.id, action: 'category', category: 'Puzzle' })
  await maker.action(await mine(), 'details', { details: { genre: 'Shooter' } })
  assert.deepEqual([(await games())[0].category, (await mine()).category, (await mine()).categorySet], ['Puzzle', 'Puzzle', true])
  const [seen] = (await overview(store)).games
  assert.deepEqual([seen.category, seen.corrected, seen.decision.action], ['Puzzle', 'Puzzle', 'category'])
  await curate(store, { id: p.id, action: 'category', category: '' })
  assert.equal((await games())[0].category, 'Shooter')
})

test('featured games follow the admin’s order, and only enough page loads make a ranking', async () => {
  const { publish, pick, store } = await setup()
  const made = []
  for (const letter of 'abcde') made.push((await publish(letter, 'Game ' + letter)).p)
  for (const p of made) await pick(p)
  let at = Date.now()
  const feature = i => curate(store, { id: made[i].id, action: 'feature', version: made[i].active }, () => at += 1000)
  const handler = createCatalog(async () => store, { now: () => at })
  const read = async (query = '') => (await handler(new Request(origin + '/api/catalog' + query))).json()
  for (const i of [2, 0, 1, 2]) await feature(i)
  const first = await read(), all = [...first.games]
  for (let next = first.cursor; next;) {
    const page = await read('?cursor=' + encodeURIComponent(next))
    assert.equal(page.popular, undefined, 'the order comes with the first page')
    all.push(...page.games)
    next = page.cursor
  }
  assert.deepEqual(first.games.filter(g => g.featured).map(g => g.title), ['Game c', 'Game b', 'Game a'])
  assert.equal(all.length, 5, 'a featured game is listed once')

  const loads = async (i, plays) => {
    const key = statsKey(made[i].id), row = await store.record(key)
    assert(await store.save(key, { plays, lastPlayedAt: null }, row?.etag))
  }
  assert.deepEqual(first.popular, [])
  for (const [i, n] of [[0, 30], [1, 500], [2, popularity.loads], [3, popularity.loads - 1]]) await loads(i, n)
  assert.deepEqual(await popular(store), [], 'three games are not a ranking')
  await loads(4, 31)
  const order = [1, 4, 0, 2].map(i => made[i].id)
  assert.deepEqual(await popular(store), order)
  // Kept for a few minutes, sent once, and never with the numbers.
  assert.deepEqual((await read()).popular, [])
  at += 5 * 60_000
  assert.deepEqual((await read()).popular, order)
  assert.equal((await read('?scope=public')).popular, undefined)
  assert.doesNotMatch(JSON.stringify(await read()), /plays|500|lastPlayed/)
  await curate(store, { id: made[1].id, action: 'remove' })
  assert.deepEqual(await popular(store), [], 'a removed game no longer counts')
  // The games still load when the counts cannot be read.
  const broken = createCatalog(async () => ({ ...store, record: path => path.includes('/stats/') ? Promise.reject(Error('down')) : store.record(path) }))
  const answer = await (await broken(new Request(origin + '/api/catalog'))).json()
  assert.deepEqual([answer.games.length > 0, answer.popular], [true, []])
})
