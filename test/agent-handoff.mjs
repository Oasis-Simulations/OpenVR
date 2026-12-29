// Explicit production smoke test. Only the public starter goes into a temporary
// draft. No model calls, game publication, private files or saved draft tokens.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { chromium } from 'playwright'
import { strFromU8, unzipSync } from 'fflate'

if (!process.argv.includes('--production')) throw Error('Use --production to create a temporary draft on openvr.dev.')
const site = 'https://openvr.dev'
const client = new Client({ name: 'openvr-production-check', version: '1' })
const browser = await chromium.launch({ channel: 'chromium' })
try {
  const page = await browser.newPage({ reducedMotion: 'reduce', permissions: ['clipboard-write', 'clipboard-read'] })
  const writes = [], errors = []
  page.on('pageerror', error => errors.push(error.name))
  page.on('request', request => {
    if (request.method() !== 'GET') writes.push(new URL(request.url()).pathname)
  })
  await client.connect(new StreamableHTTPClientTransport(new URL(site + '/mcp')))
  assert.equal(client.getServerVersion().name, 'openvr')
  assert.deepEqual((await client.listTools()).tools.map(tool => tool.name), ['openvr_starter', 'openvr_prepare_game'])
  const guide = await client.callTool({ name: 'openvr_starter', arguments: {} })
  assert(!guide.isError)
  await page.goto(site + '/#agent', { waitUntil: 'domcontentloaded' })
  for (const name of ['build', 'port']) {
    const prompt = (await client.getPrompt({ name: 'openvr_' + name })).messages[0].content.text
    assert(guide.content.some(block => block.text.includes(prompt)))
    assert.equal(await (await fetch(site + '/' + name + '-prompt.txt')).text(), prompt)
    const copy = page.locator('[data-prompt=' + name + ']')
    await copy.click()
    await copy.filter({ hasText: 'Copied' }).waitFor()
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), prompt)
  }
  await page.getByText('Connect with MCP').click()
  const address = page.locator('[data-act=mcp]')
  await address.click()
  await address.filter({ hasText: 'Copied' }).waitFor()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), site + '/mcp')
  const [download] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('link', { name: 'Download starter template' }).click(),
  ])
  const html = await readFile(await download.path(), 'utf8')
  assert(html.includes('<title>OpenVR Starter</title>') && guide.content.some(block => block.text.includes(html)))
  console.log('✓ Official MCP client, prompt clipboard, server address and starter download agree.')

  const prepared = await client.callTool({ name: 'openvr_prepare_game', arguments: { html, mode: 'first-person', unitsPerMeter: 1 } })
  if (prepared.isError) throw Error(prepared.content[0].text.slice(0, 200))
  const { url, expiresAt } = prepared.structuredContent
  assert(/^https:\/\/openvr\.dev\/#draft=[\w-]{43}$/.test(url))
  assert(Date.parse(expiresAt) > Date.now() && Date.parse(expiresAt) <= Date.now() + 31 * 60_000)
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url() === site + '/api/draft'),
    page.evaluate(hash => { location.hash = hash }, new URL(url).hash),
  ])
  assert.equal(response.status(), 200)
  assert.match(response.headers()['cache-control'], /no-store/)
  assert.deepEqual(await response.json(), { html, mode: 'first-person', unitsPerMeter: 1 })
  await page.locator('#port-setup [data-draft]').waitFor()
  assert(page.url() === site + '/')
  assert(await page.getByRole('radio', { name: 'First person' }).isChecked())
  await page.getByRole('button', { name: 'Convert to VR' }).click()
  const [port] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', { name: 'Download ZIP' }).click(),
  ])
  const files = unzipSync(await readFile(await port.path()))
  assert.match(strFromU8(files['index.html']), /OpenVR Starter/)
  assert(files['openvr-adapter.js'] && files['vendor/three.module.min.js'])
  assert(!await page.locator('#port-rights').isChecked())
  assert.deepEqual(writes, ['/api/draft'])
  assert.deepEqual(errors, [])
  console.log('✓ Temporary draft retrieved, reviewed and converted in a signed-out browser. No publication.')
} finally {
  await Promise.all([browser.close(), client.close()])
}
