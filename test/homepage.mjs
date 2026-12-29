// The homepage rows with a few games and with many: order, thresholds, chips,
// "See all" and paging. No row grows without end.
import assert from 'node:assert/strict'
import { resolve, join } from 'node:path'
import { chromium } from 'playwright'
import { categories } from '../cli/categories.mjs'

const origin = 'https://openvr.dev', root = 'dist/openvr/public', shots = process.env.SHOTS
const names = ['Neon', 'Quiet', 'Paper', 'Copper', 'Lunar', 'Velvet', 'Rusty', 'Hidden', 'Amber', 'Glass'], things = ['Harbor', 'Circuit', 'Garden', 'Foundry', 'Orbit', 'Arena']
const cover = n => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="hsl(${n * 47 % 360} 60% 58%)"/><stop offset="1" stop-color="hsl(${(n * 47 + 70) % 360} 55% 22%)"/></linearGradient></defs><rect width="1600" height="900" fill="url(#g)"/><circle cx="${300 + n * 137 % 1000}" cy="${300 + n * 61 % 300}" r="${140 + n * 31 % 160}" fill="#fff" opacity=".28"/><path d="M0 ${620 + n * 17 % 120}Q400 ${480 + n * 23 % 160} 800 640T1600 560V900H0Z" fill="#081020" opacity=".62"/></svg>`
// Ten categories in uneven numbers. Nothing is listed under Other.
const kind = i => categories[Math.floor((i % 10) * (i % 7) / 6) % 10]
const make = i => ({ id: 'g' + i, title: names[i % 10] + ' ' + things[Math.floor(i / 10)], genre: kind(i), category: kind(i), url: 'https://g' + i + '.example/',
  cover: origin + '/cover/' + i, publishedAt: new Date(Date.UTC(2026, 0, 1 + i)).toISOString(), webxr: i % 5 !== 3,
  ...(i % 4 ? { publisher: 'maker' + i % 6, handle: 'maker' + i % 6 } : { publisher: 'OpenVR', handle: 'openvr', official: true }), ...(i < 6 && { featured: true }) })
const many = Array.from({ length: 60 }, (_, i) => make(i)), few = many.slice(0, 4)
const popular = Array.from({ length: 20 }, (_, i) => 'g' + (10 + i))

const browser = await chromium.launch({ channel: 'chromium' })
try {
  const errors = []
  async function open(games, ranking = [], options = {}) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', ...options })
    const asked = []
    await context.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin !== origin) return route.fulfill({ status: 204 })
      asked.push(url.pathname + url.search)
      if (url.pathname === '/api/catalog') {
        const at = Number(url.searchParams.get('cursor') ?? 0)
        return route.fulfill({ json: { games: games.slice(at, at + 50), cursor: at + 50 < games.length ? String(at + 50) : undefined, ...(!at && { popular: ranking }) } })
      }
      if (url.pathname.startsWith('/cover/')) return route.fulfill({ contentType: 'image/svg+xml', body: cover(Number(url.pathname.slice(7))), headers: { 'access-control-allow-origin': '*' } })
      return route.fulfill({ path: resolve(root + (url.pathname === '/' ? '/index.html' : url.pathname)) })
    })
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(origin)
    await page.locator('.rail .tile').first().waitFor()
    const row = title => page.locator('.shelf').filter({ has: page.getByRole('heading', { name: title, exact: true }) })
    return { page, asked, row, headings: () => page.locator('.tools h2').allInnerTexts(),
      titles: scope => scope.locator('.tile strong').allInnerTexts() }
  }
  const shot = async (page, name) => {
    if (!shots) return
    // Full-page captures do not scroll, so ask for the covers that are still waiting.
    await page.evaluate(() => Promise.all([...document.querySelectorAll('.rail img')].map(img => { img.loading = 'eager'; return img.decode().catch(() => {}) })))
    await page.screenshot({ path: join(shots, name + '.png'), fullPage: true })
  }
  // Nothing scrolls sideways but the rows, and everything can be hit from a headset.
  async function layout(page, name) {
    for (const [width, height] of [[1440, 900], [1280, 760], [768, 1024], [390, 844], [320, 568]]) {
      await page.setViewportSize({ width, height })
      const problem = await page.evaluate(() => {
        if (document.documentElement.scrollWidth > innerWidth) return 'scrolls sideways'
        for (const node of document.querySelectorAll('.tools :is(.rail button,.chips button,.see-all,.turn,.shortcut,#browse)')) {
          const { width, height } = node.getBoundingClientRect()
          if (width && height && Math.min(width, height) < 43.5) return node.className + ' ' + node.textContent + ' is small'
        }
        for (const node of document.querySelectorAll('.tools :is(h2,.see-all,#browse,.shortcut)')) {
          const box = node.getBoundingClientRect()
          if (box.width && (box.left < 0 || box.right > innerWidth + 1)) return node.textContent + ' is cut off'
        }
      })
      assert.equal(problem, undefined, name + ' at ' + width + ': ' + problem)
      await shot(page, name + '-' + width)
    }
    await page.setViewportSize({ width: 1440, height: 900 })
  }

  // A few games are one row. Popular, New and categories would only repeat it.
  for (const count of [1, 2, 4, 7]) {
    const { page, headings, titles } = await open(many.slice(0, count), popular)
    assert.deepEqual(await headings(), ['Games', 'Make your own'], count + ' games')
    assert.equal((await titles(page)).length, count)
    assert.equal(await page.locator('.chips').count(), 0)
    assert(await page.locator('#browse').isVisible())
    assert(await page.locator('.port-game').isVisible() && await page.locator('.build-game').isVisible())
    await layout(page, 'few-' + count)
    await page.context().close()
  }

  // A larger catalog is split up. No row holds more than eight games.
  const { page, asked, row, headings, titles } = await open(many, popular)
  assert.deepEqual(await headings(), ['Featured', 'Popular', 'New', 'Explore categories', 'Make your own'])
  assert.deepEqual(await titles(row('Featured')), many.slice(0, 6).map(g => g.title), 'in the order the server sends')
  assert.deepEqual(await titles(row('Popular')), many.slice(10, 18).map(g => g.title))
  assert.deepEqual(await titles(row('New')), many.slice(52).reverse().map(g => g.title))
  assert.equal(await page.locator('.rail').count(), 4)
  for (const rail of await page.locator('.rail').all()) assert(await rail.locator('.tile').count() <= 8)
  // Only the first covers load at once, and scrolling down adds no games or requests for more.
  assert(asked.filter(path => path.startsWith('/cover/')).length < 24, 'covers load when they are near')
  const height = await page.evaluate(() => document.documentElement.scrollHeight)
  await page.keyboard.press('End')
  await page.waitForTimeout(400)
  await page.evaluate(() => scrollTo(0, 1e6))
  await page.waitForTimeout(400)
  assert.equal(await page.evaluate(() => document.documentElement.scrollHeight), height)
  assert.equal(asked.filter(path => path.startsWith('/api/catalog')).length, 2, 'one request for each catalog page')
  await layout(page, 'many')

  // Chips change one row. The largest category comes first, and empty ones are missing.
  const chips = row('Explore categories').locator('.chips button'), filled = await chips.allInnerTexts()
  const size = name => many.filter(g => g.category === name).length
  assert.deepEqual([...filled].sort(), categories.filter(size).sort())
  assert.deepEqual(filled.map(size), filled.map(size).sort((a, b) => b - a))
  assert(!filled.includes('Other'))
  assert.equal(await chips.first().getAttribute('aria-pressed'), 'true')
  await chips.nth(2).click()
  assert.equal(await row('Explore categories').locator('[aria-pressed=true]').innerText(), filled[2])
  assert.deepEqual(await titles(row('Explore categories')), many.filter(g => g.category === filled[2]).slice(0, 8).map(g => g.title))
  assert.match(await row('Explore categories').getByRole('status').innerText(), new RegExp('^' + filled[2] + ', \\d+ games?$'))

  // "See all" opens the same games in the full list, a page at a time.
  const list = page.locator('#games'), title = page.locator('#all-title')
  await row('Explore categories').locator('.see-all').click()
  assert.equal(await page.locator('#categories [aria-pressed=true]').innerText(), filled[2])
  assert.equal(await list.locator('.tile').count(), size(filled[2]))
  await page.keyboard.press('Escape')
  await row('Popular').locator('.see-all').click()
  assert.equal(await title.innerText(), 'Popular')
  assert.deepEqual(await titles(list), popular.map(id => many.find(g => g.id === id).title))
  // Search always covers every game.
  await page.locator('#query').fill(many[59].title)
  assert.equal(await title.innerText(), 'All games')
  assert.deepEqual(await titles(list), [many[59].title])
  await page.locator('#all .dismiss').click()
  await row('New').locator('.see-all').click()
  assert.equal((await titles(list))[0], many[59].title)
  await page.keyboard.press('Escape')
  await page.locator('#browse').click()
  assert.equal(await list.locator('.tile').count(), 24)
  assert.equal(await page.locator('#count').innerText(), 'Showing 24 of 60 games')
  await page.locator('#all').evaluate(node => node.scrollTo(0, 1e6))
  await page.waitForTimeout(300)
  assert.equal(await list.locator('.tile').count(), 24, 'scrolling adds nothing')
  if (shots) await page.screenshot({ path: join(shots, 'all.png') })
  await page.locator('#more').click()
  assert.equal(await list.locator('.tile').count(), 48)
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), many[24].title)
  await page.locator('#more').click()
  assert.equal(await list.locator('.tile').count(), 60)
  assert(await page.locator('#more').isHidden())
  await page.keyboard.press('Escape')

  // One selection, wherever the game appears. Arrows move along a row, or change the game above.
  assert.equal(await page.locator('#selection').innerText(), many[0].title)
  await page.locator('#next').click()
  assert.equal(await page.locator('#selection').innerText(), many[1].title)
  await row('Popular').locator('.tile button').first().focus()
  await page.keyboard.press('ArrowRight')
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), many[11].title)
  assert.equal(await page.locator('#selection').innerText(), many[11].title)
  const marked = await page.locator('.tile [aria-current=true]').evaluateAll(all => all.map(node => node.getAttribute('aria-label')))
  assert(marked.length && marked.every(name => name === many[11].title))
  const popularRow = row('Popular').locator('.rail')
  await popularRow.evaluate(node => { node.scrollLeft = 0 })
  await row('Popular').getByRole('button', { name: 'More in Popular' }).click()
  await page.waitForFunction(node => node.scrollLeft > node.clientWidth / 2, await popularRow.elementHandle())
  // A card opens the game's details where the player is, not at the top of the page.
  const before = await page.evaluate(() => scrollY)
  await row('New').locator('.tile button').first().click()
  assert.equal(await page.locator('#game-name').innerText(), many[59].title)
  assert.equal(await page.locator('#detail-play').innerText(), 'Play ' + many[59].title)
  await page.keyboard.press('Escape')
  assert(Math.abs(await page.evaluate(() => scrollY) - before) < 400)

  // Too little to rank, and rows that would repeat the ones above, stay out.
  assert.deepEqual(await (await open(many)).headings(), ['Featured', 'New', 'Explore categories', 'Make your own'])
  const repeat = await open(many.map((g, i) => ({ ...g, featured: i >= 52 })), popular.slice(0, 4))
  assert.deepEqual(await repeat.headings(), ['Featured', 'Popular', 'Explore categories', 'Make your own'])
  const alike = await open(many.slice(0, 9).map(g => ({ ...g, featured: false, category: 'Puzzle', publishedAt: undefined })))
  assert.deepEqual(await alike.headings(), ['Games', 'Make your own'])
  // A catalog from before categories still sorts by genre. Unknown ones go last.
  const older = await open(many.slice(0, 12).map(({ category, ...g }, i) => ({ ...g, genre: ['Electrical', 'Zorb', 'Zorb', 'Racing'][i % 4] })))
  assert.deepEqual(await older.page.locator('.chips button').allInnerTexts(), ['Sports & Racing', 'Training', 'Other'])
  assert.deepEqual(errors, [])
  console.log('Homepage rows, few and many games, categories, See all, paging and selection passed.')
} finally { await browser.close() }
