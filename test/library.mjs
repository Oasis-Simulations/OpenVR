import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { unzipSync, strFromU8 } from 'fflate'

const production = process.argv.includes('--production')
const local = process.argv.includes('--local')
assert(!(local && production), 'Choose either --local or --production')
const origin = local ? 'http://localhost:1234' : 'https://openvr.dev'
const folder = local ? 'dist/local/public' : 'dist/openvr/public'
const browser = await chromium.launch({ channel: 'chromium' })
const page = await browser.newPage({ reducedMotion: 'reduce' })
page.setDefaultTimeout(12000)
const errors = []
page.on('pageerror', error => errors.push(error.message))
if (!production) {
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin || url.pathname.startsWith('/api/')) {
      errors.push('Unexpected request to ' + url.pathname)
      return route.abort()
    }
    const path = url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname
    return route.fulfill({ path: resolve(folder + path) })
  })
}
const byId = id => page.locator('#' + id)
try {
  await page.goto(origin, { waitUntil: 'domcontentloaded' })
  await page.locator('#rail button').first().waitFor()
  assert.equal(await page.locator('h1').innerText(), 'OpenVR Tactical')
  if (production) {
    for (const path of ['/breakwater', '/breakwater/']) {
      const res = await page.request.get(origin + path)
      assert.equal(res.status(), 200)
      assert.equal(res.url(), origin + '/tactical/')
    }
  }
  assert.equal(await page.locator('nav a').getAttribute('href'), 'https://github.com/Oasis-Simulations/OpenVR')
  assert.equal(await page.locator('#games button').count(), 8)
  assert.equal(await page.locator('#backdrop video').evaluate(el => el.paused), true)
  await page.waitForFunction(() => [...document.querySelectorAll('#rail img')].every(img => img.naturalWidth))
  assert.equal(await page.locator('#rail img[src$=".svg"]').count(), 7)
  await page.keyboard.press('ArrowRight')
  assert.equal(await page.locator('h1').innerText(), 'Snowboard Pro XR')
  await byId('details').click()
  assert.equal(await byId('game-name').innerText(), 'Snowboard Pro XR')
  await page.keyboard.press('Escape')
  await byId('browse').click()
  await page.getByRole('button', { name: 'Shooter', exact: true }).click()
  assert.equal(await page.locator('#games button:visible').count(), 2)
  await byId('query').fill('no matching game')
  assert(await byId('empty').isVisible())
  await byId('query').fill('cats')
  await page.locator('#games button:visible').click()
  if (local) {
    assert.equal(await byId('detail-play').innerText(), 'Open game')
    const game = 'https://opengame.io/@bloo/cats-vs-dogs'
    // Intercept the deliberate navigation, without ever visiting a third-party page.
    await page.route(game, route => route.fulfill({ status: 204 }), { times: 1 })
    await Promise.all([page.waitForResponse(game), byId('detail-play').click()])
    assert(await byId('porter').isHidden())
    await byId('port').click()
    await page.getByRole('button', { name: 'Try an example' }).waitFor()
    assert.equal(await page.getByText('Use a computer instead').filter({ visible: true }).count(), 0)
  } else {
    await byId('detail-play').click()
    assert.equal(await byId('url').inputValue(), 'https://opengame.io/@bloo/cats-vs-dogs')
    assert(await byId('pair-code').isVisible())
    await byId('url').fill('https://esc.art/?from=library')
    assert(await byId('pair-code').isHidden())
    assert.equal(await byId('direct').getAttribute('href'), 'https://esc.art/')
    await byId('sample').click()
    assert(await byId('pair-code').isEnabled())
    const zip = await page.evaluate(async () => [...new Uint8Array(await (await fetch('/OpenVR-Helper.zip')).arrayBuffer())])
    const files = unzipSync(new Uint8Array(zip))
    assert(strFromU8(files['package.json']).includes('node scripts/pair.mjs'))
    assert.match(strFromU8(files.LICENSE), /MIT License/)
    assert(Object.keys(files).every(file => /^(LICENSE|README\.txt|package\.json|scripts\/[a-z-]+\.mjs)$/.test(file)))
    await byId('to-importer').click()
  }

  // Convert an example with the real converter. Nothing is uploaded.
  await page.getByRole('button', { name: 'Try an example' }).click()
  const convert = page.locator('#port-samples button')
  await convert.first().waitFor()
  assert.equal(await convert.count(), 10)
  const worker = page.waitForEvent('worker')
  await convert.first().click()
  assert.equal(new URL((await worker).url()).pathname, '/port-worker.js')
  await page.waitForFunction(() => /^(Ready|Couldn)/.test(document.querySelector('#port-title').textContent), null, { timeout: 30000 })
  assert.equal(await byId('port-title').innerText(), 'Ready for VR', await byId('port-failure').textContent())
  if (local) assert(await byId('port-publish').isHidden())
  const [download] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', { name: 'Download ZIP' }).click(),
  ])
  const port = Object.entries(unzipSync(await readFile(await download.path())))
  assert(port.some(([name]) => name === 'index.html'))
  assert(port.some(([, data]) => strFromU8(data).includes('attachOpenVR')))

  // The published starter, Three.js package and agent screen work together.
  const starter = await page.evaluate(async () => (await fetch('/openvr-starter.html')).text())
  await page.goto(origin + '/#agent', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'Copy prompt to build a new game' }).waitFor()
  assert.equal(await page.getByRole('link', { name: 'Play starter' }).getAttribute('href'), '/starter/')
  assert.match(await page.evaluate(async () => (await fetch('/starter/index.html')).text()), /Lantern Keeper/)
  assert.equal(await page.getByRole('link', { name: 'Download starter game' }).getAttribute('href'), '/openvr-starter.html')
  await byId('port-file').setInputFiles({ name: 'starter.html', mimeType: 'text/html', buffer: Buffer.from(starter) })
  await page.getByRole('button', { name: 'Convert to VR' }).click()
  await page.waitForFunction(() => /^(Ready|Couldn)/.test(document.querySelector('#port-title').textContent), null, { timeout: 30000 })
  assert.equal(await byId('port-title').innerText(), 'Ready for VR', await byId('port-failure').textContent())
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !location.hash)
  await byId('home').click()
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({width, height: 820})
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
    assert(await byId('port').isVisible())
  }
  await byId('previous').click()
  await byId('start').click()
  await page.getByRole('button', { name: 'Start match' }).waitFor()
  assert.equal(await page.title(), 'OpenVR Tactical')
  await byId('library').click()
  await byId('port').waitFor()
  assert.equal(page.url(), origin + '/')
  assert.deepEqual(errors, [])
  console.log(local ? 'Local library, external launch, examples, agent starter and downloads passed without any hosted services.' :
    'Game library, search, native launch, helper package, example conversion, computer pairing and return navigation passed.')
} finally {
  await browser.close()
}
