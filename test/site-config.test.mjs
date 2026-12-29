import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { siteConfig } from '../scripts/site-config.mjs'
import { buildFunctions } from '../scripts/build-functions.mjs'
import { buildAdapter, buildAgentFiles } from '../scripts/build-ports.mjs'

test('the same fixed domain drives game isolation, API checks, prompts and draft links', async () => {
  const host = 'vr.example.org'
  const config = siteConfig(host)
  const routes = config.vercel(JSON.parse(await readFile('library/vercel.json', 'utf8')))
  const policy = routes.headers[0].headers.find(h => h.key === 'Content-Security-Policy').value
  assert(policy.includes('form-action https://*.play.' + host + ';'))
  assert(!policy.includes('openvr.dev'))
  const pattern = new RegExp('^' + routes.routes[0].has[0].value + '$')
  for (const name of ['play.vr.example.org', 'id.play.vr.example.org.']) assert(pattern.test(name))
  for (const name of [host, 'play.openvr.dev', 'id.play.vrXexample.org', 'id.play.vr.example.org.fake']) assert(!pattern.test(name))
  const files = await buildFunctions(undefined, config)
  for (const [name, bytes] of Object.entries(files)) {
    const source = Buffer.from(bytes).toString()
    assert(source.includes(host), name)
    assert(!source.includes('openvr.dev'), name)
  }
  const release = await import('data:text/javascript;base64,' + Buffer.from(files['release.mjs']).toString('base64'))
  let setups = 0
  const handle = release.createRelease(async () => { setups++ })
  for (const [hostname, origin, status] of [
    ['openvr.dev', 'openvr.dev', 403], [host, 'openvr.dev', 403], [host, host, 503],
  ]) {
    const response = await handle(new Request('https://' + hostname + '/api/release', {
      method: 'POST', headers: { Origin: 'https://' + origin, 'Content-Type': 'application/zip',
        'X-OpenVR-Rights': 'confirmed', 'X-OpenVR-Units': '1', 'X-OpenVR-Mode': 'first-person' },
    }))
    assert.equal(response.status, status)
  }
  assert.equal(setups, 1)
  const assets = await buildAgentFiles(await buildAdapter(), { host })
  for (const name of ['build-prompt.txt', 'port-prompt.txt', 'llms.txt']) {
    const text = Buffer.from(assets[name]).toString()
    assert(text.includes('https://' + host))
    assert(!text.includes('openvr.dev'))
  }
})

test('reject URLs, ports, patterns, malformed labels and IPs in hosted builds', () => {
  for (const value of ['', 'https://example.org', 'user@example.com', 'example.com:443', 'localhost',
    '127.0.0.1', 'example.com/page', '*.example.org', 'vr..org', 'host-.com', 'host.com\n', 'a'.repeat(64) + '.com']) {
    assert.throws(() => siteConfig(value), /OPENVR_HOST/, value)
  }
})
