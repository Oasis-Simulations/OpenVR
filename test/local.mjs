// Exercise the same loopback server as npm run dev. No hosted route is mocked.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { unzipSync } from 'fflate'
import { serveLocal } from '../scripts/dev.mjs'

const server = await serveLocal(0)
const { address, port } = server.address()
const origin = 'http://' + address + ':' + port
let browser
try {
  assert.equal(address, '127.0.0.1')
  for (const path of ['/api/mcp', '/api/pair', '/api/release', '/api/draft', '/api/assist', '/mcp',
    '/.env.local', '/.git/config', '/vercel.json', '/package.json', '/openvr.js', '/OpenVR-Helper.zip']) {
    assert.equal((await fetch(origin + path)).status, 404, path)
  }
  assert.equal((await fetch(origin + '/api/release', { method: 'POST' })).status, 405)
  const starter = await fetch(origin + '/openvr-starter.html')
  assert.match(starter.headers.get('content-disposition'), /^attachment/)
  assert.match(starter.headers.get('content-security-policy'), /sandbox/)
  for (const path of ['/llms.txt', '/build-prompt.txt', '/port-prompt.txt', '/index.html']) {
    const response = await fetch(origin + path)
    assert.equal(response.status, 200)
    assert.doesNotMatch(await response.text(), /openvr\.dev|openvr_prepare_game|data-target="main"/i)
  }
  for (const route of ['/library.js', '/port-worker.js']) {
    const js = await fetch(origin + route)
    assert.equal(js.status, 200)
    assert.doesNotMatch(await js.text(), /openvr\.dev|\/api\/(?:release|draft|assist|pair)|BLOB_READ_WRITE_TOKEN|AI_GATEWAY_API_KEY/i)
  }
  browser = await chromium.launch({ channel: 'chromium' })
  const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' })
  const unexpected = []
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin === origin && !url.pathname.startsWith('/api/') && url.pathname !== '/mcp') return route.continue()
    unexpected.push(url.origin + url.pathname)
    return route.abort()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => unexpected.push(error.message))
  await page.goto(origin + '/#port')
  await page.locator('#port-file').setInputFiles({
    name: 'lantern.html', mimeType: 'text/html', buffer: Buffer.from(await starter.arrayBuffer()),
  })
  await page.getByRole('button', { name: 'Convert to VR' }).click()
  const [download] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', { name: 'Download ZIP' }).click(),
  ])
  const files = unzipSync(await readFile(await download.path()))
  assert(files['openvr-adapter.js'] && files['vendor/three.module.min.js'])
  assert.match(Buffer.from(files['index.html']).toString(), /attachOpenVR/)
  assert.deepEqual(unexpected, [])
  console.log('Loopback launcher converted the starter without API calls or external requests.')
} finally {
  await browser?.close()
  server.close()
}
