import assert from 'node:assert/strict'
import dns from 'node:dns/promises'
import test from 'node:test'
import { publicGameURL } from '../scripts/game-url.mjs'

test('normalizes game links and preserves paths, queries and fragments', async t => {
  const lookup = t.mock.method(dns, 'lookup', async () => [
    { address: '93.184.216.34' }, { address: '2606:4700:4700::1111' },
  ])
  assert.equal(await publicGameURL('https://Games.Example:443/@creator/level-one?q=a b#play'),
    'https://games.example/@creator/level-one?q=a%20b#play')
  assert.equal(await publicGameURL('https://93.184.216.34'), 'https://93.184.216.34/')
  assert.equal(await publicGameURL('https://[2606:4700:4700::1111]'), 'https://[2606:4700:4700::1111]/')
  assert.deepEqual(lookup.mock.calls.map(c => c.arguments), [['games.example', { all: true }]])
})

test('rejects non-HTTPS, credentials, custom ports and local or reserved addresses before lookup', async t => {
  const lookup = t.mock.method(dns, 'lookup', async () => [])
  for (const input of [null, [], 'bad', 'file:///etc/hosts', 'javascript:alert(1)', 'http://example.org',
    'https://alice:secret@example.org/', 'https://example.org:8443']) {
    await assert.rejects(publicGameURL(input), /public HTTPS/)
  }
  for (const host of ['localhost.', 'games.localhost', 'pc.local', '127.1', '0x7f000001', '0', '10.0.1.3',
    '169.254.169.254', '172.31.255.255', '192.168.0.1', '100.64.10.1', '192.0.2.1', '224.0.0.2',
    '[::1]', '[::ffff:127.0.0.1]', '[fc00::1]', '[fe80::1]', '[2001:db8::1]', '[2002:7f00:1::]']) {
    await assert.rejects(publicGameURL('https://' + host), /reserved/, host)
  }
  assert.equal(lookup.mock.callCount(), 0)
})

test('fails closed for mixed DNS answers, no records and lookup failures', async t => {
  const link = 'https://games.example/'
  const lookup = t.mock.method(dns, 'lookup', async () => [
    { address: '93.184.216.34' }, { address: '::1' },
  ])
  await assert.rejects(publicGameURL(link), /reserved/)
  lookup.mock.mockImplementation(async () => [])
  await assert.rejects(publicGameURL(link), /Could not resolve/)
  lookup.mock.mockImplementation(async () => { throw Error('internal resolver details') })
  await assert.rejects(publicGameURL(link), /Could not resolve/)
})
