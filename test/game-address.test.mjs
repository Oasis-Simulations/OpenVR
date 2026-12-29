// Every game keeps one address. Updates, saves, old links and closed games.
import assert from 'node:assert/strict'
import test from 'node:test'
import { strToU8, zipSync } from 'fflate'
import { takeOffline } from '../library/server/moderation.mjs'
import { fixture, origin } from './project-fixture.mjs'

const build = (label, extra = {}) => zipSync(Object.fromEntries(Object.entries({
  'index.html': '<!doctype html><title>Game</title><script src="app.js"></script>', 'app.js': 'window.build = "' + label + '"', ...extra,
}).map(([name, text]) => [name, strToU8(text)])))
const closed = 'This game is not available. It may have been removed by its publisher.\n'

async function setup(visibility = 'public') {
  const f = await fixture()
  const owner = await f.account('a')
  const project = await owner.create()
  const add = async label => (await owner.upload((await owner.read()).projects[0], build(label, { ['only-' + label + '.txt']: label }))).projects[0].versions[0]
  const change = async (action, extra) => (await owner.action((await owner.read()).projects[0], action, extra)).projects[0]
  const publish = (version, where = visibility) => change('publish', { version: version.id, visibility: where })
  const open = async (at, path = '', headers, method) => {
    const response = await f.get(at, path, headers, method)
    return { status: response.status, headers: response.headers, body: await response.text(),
      pin: response.headers.get('set-cookie')?.split(';')[0] }
  }
  const one = await add('one')
  const game = await publish(one)
  return { ...f, owner, project, add, change, publish, open, one, game }
}
const asset = pin => ({ cookie: pin, 'sec-fetch-dest': 'script', 'sec-fetch-site': 'same-origin' })

test('one address opens the latest published release, everywhere it is shown', async () => {
  const { add, publish, open, one, game, pick, games, change, owner } = await setup()
  assert.equal(game.url, 'https://my-game.openvr.dev/')
  assert.equal((await open(game, 'app.js')).body, 'window.build = "one"')
  await pick(game)
  const two = await add('two')
  assert.equal((await open(game, 'app.js')).body, 'window.build = "one"', 'an upload changes nothing for players')
  const updated = await publish(two)
  assert.equal(updated.url, game.url)
  assert.equal((await open(game, 'app.js')).body, 'window.build = "two"')
  assert.equal((await games())[0].url, game.url)
  assert.equal(updated.deployments.find(d => d.releaseId === two.id)?.publishedUrl ?? game.url, game.url)
  const back = await change('rollback', { version: one.id })
  assert.equal(back.url, game.url)
  assert.equal((await open(game, 'app.js')).body, 'window.build = "one"')
  assert.equal((await owner.read()).projects[0].url, game.url)
})

test('links to older releases lead to the game while it is open', async () => {
  for (const visibility of ['public', 'unlisted']) {
    const { add, publish, open, one, game } = await setup(visibility)
    const two = await add('two')
    // The current release's own host sends players on too.
    for (const version of [one, two]) {
      if (version === two) {
        assert.deepEqual([(await open(two)).status, (await open(two)).body], [404, closed], 'an unpublished build says nothing about its game')
        await publish(two)
      }
      for (const [path, target] of [['', ''], ['only-one.txt?level=2&x=%2F', 'only-one.txt?level=2&x=%2F'], ['/evil.example/', '/evil.example/']]) {
        const moved = await open(version, path)
        assert.equal(moved.status, 302, visibility)
        assert.equal(moved.headers.get('location'), game.url + target)
        assert.equal(new URL(moved.headers.get('location')).host, new URL(game.url).host)
        assert.equal(moved.headers.get('cache-control'), 'private, no-store')
        assert.match(moved.headers.get('content-security-policy'), /default-src 'none'/)
        assert.equal(moved.body, '')
      }
    }
  }
})

test('private and withdrawn games stay closed at every address', async () => {
  const { add, publish, open, one, game, change, store } = await setup()
  const two = await add('two')
  await publish(two)
  const { pin } = await open(game)
  const shut = async label => {
    for (const at of [game, one, two]) for (const path of ['', 'app.js', 'only-one.txt', 'missing.txt']) {
      for (const [headers, method] of [[{}, 'GET'], [asset(pin), 'GET'], [{ range: 'bytes=0-1' }, 'GET'], [{ 'if-none-match': '*' }, 'GET'], [{}, 'HEAD']]) {
        const answer = await open(at, path, headers, method)
        assert.deepEqual([answer.status, method === 'HEAD' ? closed : answer.body], [404, closed], label + ' ' + path)
        for (const name of ['location', 'etag', 'set-cookie']) assert.equal(answer.headers.get(name), null)
      }
    }
    // A game that never existed gives the same answer.
    const unknown = await open({ url: 'https://g-' + 'a'.repeat(26) + '.play.openvr.dev/' })
    assert.deepEqual([unknown.status, unknown.body], [404, closed])
  }
  await change('unpublish')
  await shut('unpublished')
  await change('restore')
  assert.equal((await open(game)).status, 200)
  await takeOffline(store, game.id)
  await shut('taken offline')
  await change('delete')
  await shut('deleted')
})

test('files never mix between releases or go stale after an update or rollback', async () => {
  const { add, publish, open, one, game, change, advance } = await setup()
  const first = await open(game)
  const script = await open(game, 'app.js', asset(first.pin))
  assert.equal(script.body, 'window.build = "one"')
  const two = await add('two')
  await publish(two)
  // Both builds put app.js at the same offset and length. Tags still differ.
  const fresh = await open(game, 'app.js', { 'if-none-match': script.headers.get('etag') })
  assert.deepEqual([fresh.status, fresh.body], [200, 'window.build = "two"'])
  const partial = await open(game, 'app.js', { range: 'bytes=0-5', 'if-range': script.headers.get('etag') })
  assert.equal(partial.status, 200, 'a partial file never continues with another build')

  // The page that was loading when the update landed finishes with its own files.
  assert.equal((await open(game, 'app.js', asset(first.pin))).body, 'window.build = "one"')
  assert.equal((await open(game, 'only-one.txt', asset(first.pin))).body, 'one')
  // Opening or reloading the page always gets the update, whatever the cookie says.
  for (const headers of [{ cookie: first.pin }, { cookie: first.pin, 'sec-fetch-dest': 'document' },
    { cookie: first.pin, 'sec-fetch-dest': 'document', 'if-none-match': first.headers.get('etag') }]) {
    const page = await open(game, '', headers)
    assert.equal(page.status, 200)
    assert.notEqual(page.pin, first.pin)
    assert.equal((await open(game, 'app.js', asset(page.pin))).body, 'window.build = "two"')
  }
  assert.equal((await open(game, 'app.js', { cookie: first.pin, 'sec-fetch-dest': 'document' })).body, 'window.build = "two"')

  const { pin } = await open(game)
  await change('rollback', { version: one.id })
  assert.equal((await open(game, 'app.js', asset(pin))).body, 'window.build = "two"')
  assert.equal((await open(game, 'app.js', asset((await open(game)).pin))).body, 'window.build = "one"')
  // A removed release has nothing left to serve, so the current one answers.
  await change('remove', { version: two.id })
  assert.equal((await open(game, 'app.js', asset(pin))).body, 'window.build = "one"')
  assert.equal((await open(two)).status, 404)
  // The memory of a release does not last forever.
  const third = await add('three')
  const last = (await open(game)).pin
  await publish(third)
  assert.equal((await open(game, 'app.js', asset(last))).body, 'window.build = "one"')
  advance(13 * 3600_000)
  assert.equal((await open(game, 'app.js', asset(last))).body, 'window.build = "three"')
})

test('the release cookie cannot reach an unpublished build or another game', async () => {
  const { add, open, game, owner } = await setup()
  const { pin, headers } = await open(game)
  assert.match(headers.get('set-cookie'), /^__Host-OpenVRRelease=.+; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=43200$/)
  const secret = await add('secret')
  const [name, value] = pin.split('='), [, expires, auth] = value.split('.')
  const other = await (async () => {
    const made = (await owner.upload(await owner.create({ title: 'Other' }), build('other'))).projects[0]
    return (await owner.action(made, 'publish', { version: made.versions[0].id, visibility: 'unlisted' })).projects[0]
  })()
  const foreign = (await open(other)).pin
  for (const cookie of [[secret.id, expires, auth].join('.'), [secret.id, expires, 'x'.repeat(43)].join('.'), secret.id, '..', value + '.x',
    foreign.split('=')[1], value + '; ' + name + '=' + value]) {
    const response = await open(game, 'app.js', asset(name + '=' + cookie))
    assert.deepEqual([response.status, response.body], [200, 'window.build = "one"'], cookie)
  }
  assert.equal((await open(game, 'only-secret.txt', asset(name + '=' + [secret.id, expires, auth].join('.')))).status, 404)
  // The library's cookies are never part of this.
  assert(!pin.includes(owner.id))
})

test('private previews play on their own host, never at the game’s address', async () => {
  const { add, owner, open, game, exchange, one } = await setup()
  const two = await add('two')
  const preview = async version => {
    const p = (await owner.read()).projects[0]
    return owner.action(p, 'preview', { version: version.id })
  }
  const grant = await preview(two)
  assert.equal(grant.url, two.url)
  assert.notEqual(new URL(grant.url).host, new URL(game.url).host)
  const cookie = (await exchange(grant)).headers.get('set-cookie').split(';')[0]
  assert.equal((await open(two, 'app.js', { cookie })).body, 'window.build = "two"')
  assert.equal((await open(game, 'app.js', { cookie })).body, 'window.build = "one"')
  assert.equal((await exchange({ ...grant, url: game.url })).status, 405)
  // A team can still open an older or current release as a preview.
  const current = await preview(one)
  const again = (await exchange(current)).headers.get('set-cookie').split(';')[0]
  assert.equal((await open(one, 'app.js', { cookie: again })).body, 'window.build = "one"')
  assert.equal((await open(one, 'app.js')).status, 302)
})

test('page loads count at the game’s address, once per opened page', async () => {
  const { add, publish, open, game, one, owner } = await setup()
  const plays = async () => (await (await owner.api(undefined, '?project=' + game.id + '&stats=1')).json()).stats.plays
  await open(game)
  await open(game, 'app.js')
  await open(game, '', { 'sec-fetch-dest': 'empty' })
  await open(game, '', {}, 'HEAD')
  await publish(await add('two'))
  await open(one)
  assert.equal(await plays(), 1)
  await open(game)
  assert.equal(await plays(), 2, 'the count continues after an update')
})

test('only exact game hosts open games', async () => {
  const { play, game } = await setup()
  const old = 'g-' + game.id
  for (const host of ['my-game.play.openvr.dev', 'x.my-game.openvr.dev', 'my-game.openvr.dev:8443', 'my-game.openvr.dev.', 'my--game.openvr.dev',
    'xn--game.openvr.dev', 'openvr.dev', 'my-game.openvr.dev.evil.example', game.id + '.play.openvr.dev', 'g' + game.id + '.play.openvr.dev',
    old + '.openvr.dev', 'x.' + old + '.play.openvr.dev', 'g-.play.openvr.dev', old + '.play.openvr.dev:8443']) {
    assert.equal((await play(new Request('https://' + host + '/'))).status, 404, host)
  }
  assert.equal((await play(new Request(game.url, { headers: { 'x-forwarded-host': 'openvr.dev' } }))).status, 404)
  assert.equal((await play(new Request(game.url, { method: 'POST', headers: { origin }, body: 'token=x' }))).status, 405)
  assert.equal((await play(new Request(game.url + 'sw.js', { headers: { 'service-worker': 'script' } }))).status, 403)
})
