import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { unzipSync } from 'fflate'

const production = process.argv.includes('--production'), local = process.argv.includes('--local')
assert(!(local && production))
const origin = local ? 'http://localhost:1234' : 'https://openvr.dev'
const root = local ? 'dist/local/public' : 'dist/openvr/public'
const fixture = { id: 'workshop', title: 'Workshop', genre: 'Practice', publisher: 'Maker', url: 'https://example.org/?practice', preview: 'https://preview.example.org/' }
const old = ['ports/catalog.json', 'ports/ember-isles.zip', 'ports/ember-isles/', 'tactical/', 'tactical/game.js', 'breakwater/', 'starter/', 'openvr-starter.zip', 'assets/tactical.mp4']
const browser = await chromium.launch({ channel: 'chromium' })
try {
  const page = await browser.newPage({ reducedMotion: 'reduce', hasTouch: true })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  let games = [fixture], fail = true
  const api = local ? '/catalog.json' : '/api/catalog'
  if (production) {
    const res = await page.request.get(origin + api)
    assert(res.ok())
    games = (await res.json()).games
    assert(games.length > 0)
    if (process.argv.includes('--launch')) {
      assert.equal(games.length, 1)
      assert.equal(games[0].title, 'Hands-On Practice')
      assert.equal(games[0].url, 'https://electrical.openvr.dev/?practice')
      assert.equal(games[0].cover, 'https://electrical.openvr.dev/cover.webp')
      assert.equal(games[0].preview, 'https://electrical.openvr.dev/preview/')
    }
    for (const path of old) assert.equal((await page.request.get(origin + '/' + path, { maxRedirects: 0 })).status(), 404, path)
  } else {
    const files = await readdir(root, { recursive: true })
    for (const path of old) assert(!files.includes(path.replace(/\/$/, '')), path)
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.href === fixture.preview) return route.fulfill({ contentType: 'text/html', body: `<canvas></canvas><script>
        onmessage = ({data}) => { if (data.type === 'openvr-preview') document.body.dataset.paused = data.paused }
        parent.postMessage({type:'openvr-preview-ready'}, '*')
      </script>` })
      assert.equal(url.origin, origin)
      if (url.pathname === api) {
        if (fail) { fail = false; return route.fulfill({ status: 503 }) }
        if (games.length > 1 && !local) {
          if (!url.search) return route.fulfill({ json: { games: games.slice(0, 1), cursor: 'page+2' } })
          assert.equal(url.searchParams.get('cursor'), 'page+2')
        }
        return route.fulfill({ json: { games } })
      }
      return route.fulfill({ path: resolve(root + (url.pathname === '/' ? '/index.html' : url.pathname)) })
    })
  }
  await page.goto(origin)
  const policies = page.locator('#policies a')
  assert.deepEqual(await policies.evaluateAll(links => links.map(a => a.href)), local ? [] :
    ['https://openvr.dev/privacy', 'https://openvr.dev/terms'])
  const id = name => page.locator('#' + name)
  if (!production) await page.getByRole('button', { name: 'Try again' }).click()
  await id('deck').waitFor()
  assert.equal(await id('selection').textContent(), games[0].title)
  assert.equal(await page.locator('#rail button:enabled').count(), games.length)
  assert.equal(await page.locator('#rail button:disabled').count(), 0)
  assert.equal(await page.locator('.shortcut:visible').count(), 2)
  assert.equal(await id('signin').isVisible(), !local)
  assert.equal(await id('signin').getAttribute('href'), '#creator')
  assert.doesNotMatch(await page.locator('body').innerText(), /oasis/i)
  assert(await page.evaluate(async () => (await document.fonts.load('490 24px "Space Grotesk"')).length > 0))
  for (const selector of ['.brand','header nav','#deck h1','#deck p:first-of-type','#next-step','#enter-picker','#start','#details','#shelf-heading','#browse']) {
    const [family, weight] = await page.locator(selector).evaluate(el => {
      const style = getComputedStyle(el)
      return [style.fontFamily, style.fontWeight]
    })
    assert.match(family, /^"Space Grotesk"/, selector)
    assert.equal(weight, '490', selector)
  }
  {
    assert.equal(await page.locator('.port-game').getAttribute('href'), '#port')
    assert.equal(await page.locator('.build-game').getAttribute('href'), '#agent')
  }
  if (games[0].preview) {
    assert.equal(await page.locator('#landscape iframe').getAttribute('src'), games[0].preview)
    await page.frameLocator('#landscape iframe').locator('canvas').first().waitFor({ state: 'attached' })
    await page.locator('#landscape iframe.ready').waitFor()
    assert(await id('pause-live').isHidden())
  }
  await page.locator('#rail img').first().evaluate(img => img.decode())
  assert.equal(await page.locator('#rail img').first().evaluate(img => img.naturalWidth > 0), true)
  assert.equal(await id('next').isHidden(), games.length === 1)
  for (const [width, height] of [[1440,900],[768,1024],[390,844],[320,568],[844,390]]) {
    await page.setViewportSize({ width, height })
    if (width === 1440) {
      const dimensions = await id('home').evaluate(el => [
        parseFloat(getComputedStyle(el).fontSize), el.querySelector('svg').getBoundingClientRect().width,
        parseFloat(getComputedStyle(el).columnGap),
      ].map(Math.round))
      assert.deepEqual(dimensions, [25, 23, 7])
    }
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    for (const name of ['home','port','enter-picker','start',...local ? [] : ['signin']]) {
      const box = await id(name).boundingBox()
      assert(box && box.x >= 0 && box.x + box.width <= width + 1 && box.y >= 0 && box.y + box.height <= height + 1, name + ' at ' + width)
    }
  }
  await page.setViewportSize({ width: 1360, height: 840 })
  if (games[0].preview) {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await id('motion').click()
    assert(await id('deck').isHidden())
    await id('pause-live').click()
    assert.equal(await id('pause-live').getAttribute('aria-label'), 'Resume scene')
    await id('return').click()
    assert(await id('deck').isVisible())
  }
  await id('browse').click()
  await id('query').fill('nothing matches this query')
  assert(await id('empty').isVisible())
  await id('clear').click()
  await page.locator('#games button').first().click()
  assert.equal(await id('game-name').textContent(), games[0].title)
  await page.keyboard.press('Escape')
  await id('enter-picker').click()
  await id('vr-help').waitFor()
  await page.keyboard.press('Escape')
  const url = games[0].url
  await page.route(url, route => route.fulfill({ status: 204 }))
  await Promise.all([page.waitForRequest(url), id('start').click()])
  await id('port').click()
  await id('port-file').setInputFiles({ name: 'starter.html', mimeType: 'text/html', buffer: await readFile(root + '/openvr-starter.html') })
  await page.getByRole('button', { name: 'Convert to VR' }).click()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download ZIP' }).click()])
  assert(unzipSync(await readFile(await download.path()))['openvr-adapter.js'])
  await page.keyboard.press('Escape')
  if (!production) {
    await page.locator('.build-game').click()
    await page.locator('#porter [data-view="agent"]').waitFor()
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !location.hash && !document.querySelector('dialog[open]'))
    games = [fixture, { ...fixture, title: 'Second <img src=x>', id: 'second', preview: undefined, webxr: false },
      { ...fixture, title: 'Invalid', id: 'bad', url: 'javascript:alert()' }]
    await page.reload()
    await id('next').click()
    assert.equal(await id('selection').textContent(), games[1].title)
    assert.equal(await page.locator('#rail button').count(), 2)
    assert.equal(await page.locator('.shortcut:visible').count(), 2, 'making a game stays on the homepage')
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 900 })
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'shelf fits ' + width)
    }
    await page.setViewportSize({ width: 1360, height: 840 })
    assert.match(await page.locator('#rail button').nth(1).innerText(), /Browser/)
    assert(await id('pause-live').isHidden())
    assert.equal(await page.locator('#rail strong img').count(), 0)
    assert.equal(await page.locator('#landscape iframe').count(), 0)
    assert.equal(await id('start').innerText(), 'Play ' + games[1].title)
    await page.keyboard.press('ArrowLeft')
    assert.equal(await id('selection').textContent(), fixture.title)
    assert.equal(await id('start').innerText(), 'Play ' + fixture.title)
    assert(await id('next-step').isHidden(), 'no headset hint on a computer')
  }
  assert.deepEqual(errors, [])
  console.log('Launcher, layout, game selection, browser handoff, conversion and retired routes passed.')
} finally { await browser.close() }
