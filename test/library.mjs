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
const page = await browser.newPage({ reducedMotion: 'reduce', hasTouch: true })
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
// Capture the browser destination without leaving the launcher or contacting a game host.
async function expectLaunch(button, url) {
  await page.route(url, route => route.fulfill({ status: 204 }), { times: 1 })
  await Promise.all([page.waitForResponse(url), byId(button).click()])
  assert(await byId('porter').isHidden())
}
async function selected(title) {
  assert.equal(await byId('selection').innerText(), title)
  assert.equal(await page.locator('#rail [aria-pressed=true]').getAttribute('aria-label'), title)
  assert.equal(await page.locator('#dots [aria-pressed=true]').getAttribute('aria-label'), 'Select ' + title)
  for (const name of ['Enter VR', 'Play in browser']) {
    assert.equal(await page.getByRole('button', { name, exact: true }).count(), 1, name)
  }
}
try {
  await page.goto(origin, { waitUntil: 'domcontentloaded' })
  await page.locator('#rail button').first().waitFor()
  await selected('OpenVR Tactical')
  if (production) {
    for (const path of ['/breakwater', '/breakwater/']) {
      const res = await page.request.get(origin + path)
      assert.equal(res.status(), 200)
      assert.equal(res.url(), origin + '/tactical/')
    }
  }
  assert.equal(await page.locator('nav a').getAttribute('href'), 'https://github.com/Oasis-Simulations/OpenVR')
  assert(await byId('all').isHidden())
  assert.equal(await page.locator('#games button').count(), 8)
  assert.equal(await page.locator('#dots button').count(), 8)
  assert.equal(await page.locator('#backdrop video').evaluate(el => el.paused), true)
  assert.equal(await page.locator('#rail img[src$="-cover.webp"]').count(), 8)
  await page.waitForFunction(() => [...document.querySelectorAll('#rail img')].every(img => img.naturalWidth))
  await byId('previous').click()
  await selected('VR Drones Racing')
  await byId('next').click()
  await selected('OpenVR Tactical')
  await page.locator('#rail [aria-pressed=true]').focus()
  await page.keyboard.press('ArrowRight')
  await selected('Snowboard Pro XR')
  assert(await page.locator('#rail [aria-pressed=true]:focus').count())
  await page.getByRole('button', { name: 'Select OpenVR Tactical' }).tap()
  await selected('OpenVR Tactical')
  const box = await byId('rail').boundingBox()
  const y = box.y + box.height / 2
  await page.mouse.move(box.x + box.width * .65, y)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * .35, y, { steps: 8 })
  await page.mouse.up()
  await selected('Snowboard Pro XR')
  assert(await byId('detail').isHidden(), 'Dragging a cover should suppress its click')

  // WebXR may exist on a desktop browser even without a headset.
  await page.evaluate(() => Object.defineProperty(navigator, 'xr', { value: undefined }))
  await byId('enter-picker').click()
  await byId('vr-help').waitFor()
  assert.match(await byId('vr-message').innerText(), /Quest Browser/)
  assert.equal(await byId('fallback').innerText(), 'Play in browser')
  await expectLaunch('fallback', 'https://voxelmafia.github.io/Snowboard-Pro-XR/')
  assert(await byId('vr-help').isHidden())
  await selected('Snowboard Pro XR')
  await byId('details').click()
  assert.equal(await byId('game-name').innerText(), 'Snowboard Pro XR')
  await page.keyboard.press('Escape')
  await page.keyboard.press('/')
  assert(await byId('query').evaluate(input => input === document.activeElement))
  await page.keyboard.press('Escape')
  await byId('browse').click()
  assert(await byId('all').isVisible())
  await page.getByRole('button', { name: 'Shooter', exact: true }).click()
  assert.equal(await page.locator('#games button:visible').count(), 2)
  await byId('query').fill('no matching game')
  assert(await byId('empty').isVisible())
  await byId('query').fill('cats')
  await page.locator('#games button:visible').click()
  assert(await byId('all').isHidden())
  assert.equal(await byId('game-name').innerText(), 'Cats vs. Dogs')
  assert.equal(await byId('detail-play').innerText(), 'Play in browser')
  assert.equal(await byId('detail-pair').isVisible(), !local)
  await expectLaunch('detail-play', 'https://opengame.io/@bloo/cats-vs-dogs')
  await selected('Cats vs. Dogs')
  if (local) {
    await byId('port').click()
    await page.getByRole('button', { name: 'Try an example' }).waitFor()
    assert.equal(await page.getByText('Use a computer instead').filter({ visible: true }).count(), 0)
  } else {
    await byId('details').click()
    await byId('detail-pair').click()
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
  await byId('previous').click()
  await byId('home').click()
  await selected('OpenVR Tactical')
  for (const [width, height] of [[320, 568], [390, 844], [844, 390], [768, 820], [1024, 820], [1440, 820]]) {
    await page.setViewportSize({ width, height })
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
    for (const id of ['port', 'enter-picker', 'start', 'browse']) {
      assert(await byId(id).isVisible())
      const bounds = await byId(id).boundingBox()
      assert(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width && bounds.y + bounds.height <= height,
        id + ' outside ' + width + '×' + height)
    }
  }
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
