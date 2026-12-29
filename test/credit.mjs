// Who made a game: on the shelf, in search and details, and in its hover card.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const origin = 'https://openvr.dev', root = 'dist/openvr/public'
const game = (id, extra) => ({ id, title: 'Game ' + id, genre: 'Test', url: 'https://' + id + '.example/', cover: origin + '/cover/' + id, ...extra })
const maker = Array.from({ length: 5 }, (_, i) => game('m' + i, { publisher: 'cert', handle: 'cert' }))
const own = game('own', { publisher: 'OpenVR', handle: 'openvr', official: true })
const games = [own, maker[0], game('hidden', { publisher: 'Creator name hidden', anonymous: true, handle: 'leaked' }),
  game('fake', { publisher: 'OpenVR', official: 'yes' }), game('near', { publisher: '0penVR', handle: '0penVR' }),
  ...Array.from({ length: 12 }, (_, i) => game('x' + i, { publisher: 'Studio <b>' + i }))]
const square = color => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect width="16" height="9" fill="${color}"/></svg>`
const browser = await chromium.launch({ channel: 'chromium' })
try {
  const errors = []
  async function open(options = {}) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce', ...options })
    const asked = [], left = []
    await context.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin !== origin) { left.push(url.href); return route.fulfill({ status: 204 }) }
      if (url.pathname === '/api/catalog') return route.fulfill({ json: { games } })
      if (url.pathname.startsWith('/cover/')) return route.fulfill({ contentType: 'image/svg+xml', body: square(url.pathname.length % 2 ? '#fff' : '#000'), headers: { 'access-control-allow-origin': '*' } })
      if (url.pathname === '/api/accounts') {
        const name = url.searchParams.get('profile')
        if (name) asked.push(name)
        return route.fulfill({ json: name === 'openvr' ? { handle: 'openvr', name: 'OpenVR', official: true, games: [own] } : name ? { handle: 'cert', games: maker } : { user: null } })
      }
      return route.fulfill({ path: resolve(root + (url.pathname === '/' || url.pathname.startsWith('/@') ? '/index.html' : url.pathname)) })
    })
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(origin)
    await page.locator('.rail .tile').first().waitFor()
    return { page, asked, left, card: page.locator('.profile-card') }
  }
  const { page, asked, left, card } = await open()
  const by = i => page.locator('.rail .tile').nth(i).locator('.by')
  const openCard = () => page.evaluate(() => !!document.querySelector('.profile-card:popover-open'))

  // OpenVR's own games look different, and only the server's flag decides.
  assert.deepEqual(await Promise.all([0, 1, 2, 3, 4].map(i => by(i).innerText())), ['OpenVR', 'C\n@cert', 'Creator name hidden', 'O\nOpenVR', '0\n@0penVR'])
  assert.deepEqual(await page.locator('.rail .by.official').count(), 1)
  assert.equal(await by(0).locator('svg').count(), 1)
  assert.equal(await page.locator('.rail .by:not(.official) svg').count(), 0)
  assert.equal(await page.locator('.rail .by b').count(), 0, 'names are text')
  assert.equal(await by(2).evaluate(node => node.tagName), 'SPAN')
  assert.equal(await by(3).evaluate(node => node.tagName), 'SPAN')
  assert.equal(await page.locator('a[href*=leaked]').count(), 0)
  assert.equal(await page.locator('#byline .by').innerText(), 'OpenVR')
  assert.equal(await page.locator('button .by, a a').count(), 0, 'a credit is its own link')

  // The credit stays inside its cover, clear of the header, at every size.
  for (const [width, height] of [[1440, 900], [1024, 700], [844, 390], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height })
    const problem = await page.evaluate(() => {
      const box = node => node.getBoundingClientRect(), hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
      const line = box(document.querySelector('#byline .by'))
      if (document.documentElement.scrollWidth > innerWidth) return 'scrolls sideways'
      if (hit(line, box(document.querySelector('#signin'))) || hit(line, box(document.querySelector('header nav')))) return 'covers the header'
      if (hit(line, box(document.querySelector('#deck h1')))) return 'covers the title'
      for (const tile of document.querySelectorAll('.rail .tile')) {
        const art = box(tile.querySelector('.art')), credit = box(tile.querySelector('.by'))
        if (credit.left < art.left || credit.right > art.right || credit.top < art.top || credit.bottom > art.bottom) return 'leaves its cover'
      }
      const cards = [...document.querySelectorAll('.shortcut')].map(box)
      if (cards.length !== 2 || cards.some(b => !b.width || b.left < 0 || b.right > innerWidth + 1)) return 'cards to make a game are missing'
      if (cards[1].bottom + scrollY > document.querySelector('.rail').getBoundingClientRect().bottom + scrollY + 420) return 'cards are too far down'
    })
    assert.equal(problem, undefined, width + ' ' + problem)
  }
  await page.setViewportSize({ width: 1280, height: 900 })

  // Hover shows the card once, and it stays while the pointer is inside.
  assert.deepEqual(asked, [])
  await by(1).hover()
  await card.getByText('5 public games').waitFor()
  assert.equal(await card.locator('.covers img').count(), 3)
  assert.equal(await card.getByRole('link', { name: 'View profile' }).getAttribute('href'), origin + '/@cert')
  await card.getByRole('link').hover()
  await page.waitForTimeout(400)
  assert(await openCard())
  await page.mouse.move(5, 5)
  await page.waitForFunction(() => !document.querySelector('.profile-card:popover-open'))
  await by(0).hover()
  await card.getByText('1 public game', { exact: true }).waitFor()
  await card.getByText('Official games').waitFor()
  await page.mouse.move(5, 5)
  await by(1).hover()
  await card.getByText('5 public games').waitFor()
  assert.deepEqual(asked, ['cert', 'openvr'])
  await page.mouse.move(5, 5)
  await by(2).hover()
  await page.waitForTimeout(400)
  assert(!await openCard(), 'a hidden name has no card')
  assert.deepEqual(asked, ['cert', 'openvr'])

  // The keyboard reaches the name and then its card. Escape closes only the card.
  const focused = () => page.evaluate(() => document.activeElement.textContent.trim())
  await page.locator('.rail .tile button').nth(1).focus()
  await page.keyboard.press('Tab')
  await card.getByText('5 public games').waitFor()
  await page.keyboard.press('Tab')
  assert.equal(await focused(), 'View profile')
  await page.keyboard.press('Escape')
  assert(!await openCard())
  assert.match(await focused(), /@cert/)
  await page.keyboard.press('Tab')
  assert(!await openCard())
  await page.locator('#browse').click()
  await page.locator('#games .tile button').nth(1).focus()
  await page.keyboard.press('Tab')
  await card.getByText('5 public games').waitFor()
  await page.keyboard.press('Escape')
  assert(!await openCard() && await page.locator('#all').isVisible())
  // Search still opens the first match, and finds a creator.
  await page.locator('#query').fill('cert')
  assert.equal(await page.locator('#games .tile:visible').count(), 1)
  await page.keyboard.press('Enter')
  assert.equal(await page.locator('#game-name').innerText(), 'Game m0')
  assert.match(await page.locator('#credit').innerText(), /@cert/)
  await page.keyboard.press('Escape')
  assert.deepEqual(left, [], 'nothing above started a game')

  // A click goes to the profile, also for OpenVR.
  await by(0).click()
  await page.getByRole('heading', { name: 'OpenVR', exact: true }).waitFor()
  assert.equal(new URL(page.url()).pathname, '/@openvr')
  await page.getByText('Official games from OpenVR · 1 public game').waitFor()

  // A tap goes straight there. Neither touch nor Quest Browser waits for a card.
  const touch = await open({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })
  await touch.page.locator('.rail .by').nth(1).tap()
  await touch.page.getByRole('heading', { name: '@cert' }).waitFor()
  assert.deepEqual([new URL(touch.page.url()).pathname, touch.left], ['/@cert', []])
  const quest = await open({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/40.0 Chrome/138.0.0.0 VR Safari/537.36' })
  await quest.page.locator('.rail .by').nth(1).hover()
  await quest.page.waitForTimeout(400)
  assert.equal(await quest.card.count(), 0)
  await quest.page.locator('.rail .by').nth(1).click()
  await quest.page.getByRole('heading', { name: '@cert' }).waitFor()
  assert.deepEqual(errors, [])
  console.log('Creator credit, official games, hidden names, hover card, keyboard, touch and Quest Browser passed.')
} finally { await browser.close() }
