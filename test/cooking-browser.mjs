import assert from 'node:assert/strict'
import { touchMotions, touchLessons } from './cooking-touch.mjs'
import { playVR } from './cooking-xr.mjs'
import { chromium } from 'playwright'
import { buildCooking, serveCooking } from '../scripts/cooking.mjs'
import { RECIPES } from '../games/cooking/recipes.js'
import { SAVE_KEY } from '../games/cooking/game.js'

const html = await buildCooking()
assert.ok(html.includes('Cooking Simulator'))
assert.ok(!html.includes('/* bundle */'))
const errors = []
let server, browser
const frame = (p) =>
  p.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  )
const state = (p) =>
  p.evaluate(() => {
    const el = (id) => document.getElementById(id)
    return {
      ...el('kitchen').dataset,
      goal: el('goal').innerText,
      note: el('message').hidden ? '' : el('message').innerText,
      object: el('target').hidden ? '' : el('tag').dataset.object,
      away: el('travel').dataset.away === 'true',
      hurrying: el('shortcut').textContent.includes('Normal speed'),
    }
  })
async function open(options = {}, init) {
  const p = await browser.newPage({ viewport: { width: 1360, height: 840 }, ...options })
  p.setDefaultTimeout(25000)
  p.on('pageerror', (e) => errors.push(e.message.slice(0, 250)))
  p.on('console', (e) => {
    if (e.type() === 'error' || e.text().includes('Kitchen geometry changed'))
      errors.push(e.text().slice(0, 280))
  })
  p.on('request', (req) => {
    if (/^https?:/.test(req.url()) && !req.url().startsWith('http://127.0.0.1:'))
      errors.push('Unexpected remote request')
  })
  if (init) await p.addInitScript({ content: init })
  await p.goto('http://127.0.0.1:' + server.address().port + '/')
  await p.waitForSelector('#kitchen[data-ready]')
  return p
}
async function key(p, k) {
  await p.keyboard.press(k)
  await frame(p)
}
async function button(p, action) {
  await p
    .locator('button[data-do="' + action + '"]:visible')
    .first()
    .click()
  await frame(p)
}
async function dot(p, expected) {
  const s = await state(p)
  assert.equal(s.object, expected, s.goal + ' on ' + s.station + ' (' + s.note + ')')
  return p.locator('.pinDot').evaluate((el) => {
    const r = el.getBoundingClientRect()
    return [r.x + r.width * 0.5, r.y + r.height * 0.5]
  })
}
async function point(p, id) {
  const [x, y] = await dot(p, id)
  await p.mouse.click(x, y)
  await frame(p)
}
async function desktop() {
  const p = await open()
  const s = await state(p)
  assert.equal(s.lesson, 'caprese')
  assert.equal(s.task, 'tomato')
  assert.equal(s.mode, 'flat')
  await key(p, 'm')
  assert.equal(await p.evaluate((key) => JSON.parse(localStorage.getItem(key)).sound, SAVE_KEY), false)
  assert.match(await p.locator('#caption').innerText(), /Welcome to my kitchen/)
  await key(p, 'm')
  await key(p, 'Tab')
  assert.equal(await p.locator('.recipeOption').count(), 5)
  await button(p, 'page:1')
  assert.equal(await p.locator('.method li').count(), 6)
  await button(p, 'page:2')
  assert.ok((await p.locator('.safety').innerText()).includes('145°F'))
  await key(p, 'Escape')
  await key(p, 't')
  for (const label of ['4× speed', 'Real time', '12× speed', 'Guided pace']) {
    await button(p, 'pace')
    assert.equal(await p.locator('.clockSpeed button').innerText(), label)
  }
  await button(p, 'preset:60')
  await button(p, 'time:1')
  assert.equal(await p.locator('.digits b').last().innerText(), '01')
  await button(p, 'run')
  await key(p, 't')
  await button(p, 'toggleTime')
  await frame(p)
  const paused = await p.locator('#clock').textContent()
  await p.waitForTimeout(180)
  assert.equal(await p.locator('#clock').textContent(), paused)
  await key(p, 't')
  await button(p, 'clear')
  assert.equal(await p.locator('#clock').textContent(), '00:00')
  await key(p, 'h')
  assert.equal((await state(p)).menu, 'help')
  await key(p, 'Escape')
  await key(p, 'Escape')
  await button(p, 'settings')
  await button(p, 'toggle:motion')
  await button(p, 'back')
  await button(p, 'resume')
  await key(p, 'g')
  await button(p, 'go:fridge')
  assert.equal((await state(p)).station, 'fridge')
  await key(p, 'Tab')
  await button(p, 'locate:tomato')
  assert.equal((await state(p)).station, 'prep')
  // Use actual projected geometry and a moving pointer, without a game-state hook.
  await point(p, 'tomato')
  assert.equal((await state(p)).right, 'tomato')
  await key(p, 'Space')
  await point(p, 'sink')
  await key(p, 'Space')
  await point(p, 'board')
  await point(p, 'knife')
  assert.equal((await state(p)).right, 'knife')
  const [x, y] = await dot(p, 'tomato')
  assert.equal(await p.locator('#tag kbd, #shortcut kbd').count(), 0)
  assert.match(await p.locator('#tag').innerText(), /Swipe down/i)
  await key(p, 'e')
  assert.equal(await p.locator('#meter b').textContent(), '0 / 3')
  await p.mouse.move(x, y - 4)
  await p.mouse.down()
  for (let j = 0; j < 3; j++) {
    await p.mouse.move(x, y + 35, { steps: 6 })
    if (j < 2) await p.mouse.move(x, y - 24, { steps: 7 })
  }
  await p.mouse.up()
  await frame(p)
  assert.equal((await state(p)).step, '2')
  await key(p, 'q')
  assert.equal((await state(p)).right, '')
  assert.equal((await state(p)).handsOn, 'true')
  // Keep an accessible keyboard path through each complete lesson.
  await key(p, 'Escape')
  await button(p, 'toggle:handsOn')
  await button(p, 'resume')
  assert.equal((await state(p)).handsOn, 'false')
  await key(p, 'Tab')
  assert.equal(await p.locator('[data-do="locate:tomato"]').innerText(), 'Board')
  await button(p, 'locate:mozzarella')
  await point(p, 'fridge')
  await p.waitForTimeout(515)
  await point(p, 'mozzarella')
  assert.equal((await state(p)).right, 'mozzarella')
  for (let j = 0; j < RECIPES.length; j++) {
    if (j > 0) {
      await button(p, 'next')
      assert.equal((await state(p)).lesson, RECIPES[j].id)
    }
    let steps = 0,
      prior = '',
      repeats = 0
    while (steps++ < 185) {
      const s = await state(p)
      if (s.menu === 'result') break
      const signature = [s.menu, s.step, s.task, s.goal, s.right, s.station, s.progress].join('/')
      repeats = signature === prior ? repeats + 1 : 0
      prior = signature
      assert.ok(repeats < 7, 'Could not act on ' + signature + ' ' + s.note)
      if (s.menu === 'timer') {
        await button(p, 'run')
        continue
      }
      assert.ok(!s.menu, s.menu)
      if (s.phase === 'wait') {
        if (!s.hurrying) await key(p, 'Space')
        await p.waitForFunction(
          () => document.getElementById('kitchen').dataset.phase !== 'wait',
          undefined,
          { timeout: 37000 },
        )
        continue
      }
      if (s.away) {
        await key(p, 'Space')
        continue
      }
      assert.equal(s.object, s.task, JSON.stringify(s))
      if (s.right === 'knife' && s.task === 'mozzarella') {
        assert.equal(await p.locator('#tag kbd').textContent(), 'E')
        assert.match(await p.locator('#tag').innerText(), /Cut/i)
      }
      await key(p, 'e')
    }
    const served = await state(p)
    assert.equal(served.menu, 'result', JSON.stringify(served))
    assert.ok(Number(served.score) >= 73)
    assert.ok((await p.locator('.review').innerText()).includes('Chef Lucia'))
    await p.waitForSelector('.plateButton canvas')
    if (j === 0) {
      await button(p, 'inspect')
      const photo = await p.locator('#dialog.inspect canvas').evaluate((canvas) => {
        const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
        let reds = 0,
          greens = 0
        for (let i = 0; i < data.length; i += 4) {
          if (data[i] > data[i + 1] * 1.65 && data[i] > 175) reds++
          if (data[i + 1] > data[i] * 1.18 && data[i + 1] > 86) greens++
        }
        return { reds, greens }
      })
      assert.ok(photo.reds > 3000 && photo.greens > 900, 'Missing tomato or basil in the 3D plate photo')
      const image = p.locator('#dialog.inspect canvas')
      const original = await image.evaluate((el) => el.toDataURL())
      await image.focus()
      await key(p, 'ArrowRight')
      await p.waitForFunction(
        () =>
          document.querySelector('#dialog.inspect canvas').dataset.angle ===
          document.getElementById('kitchen').dataset.angle,
      )
      const turned = await image.evaluate((el) => el.toDataURL())
      assert.ok(turned !== original, 'Keyboard rotation should re-render the served plate')
      const requested = p.waitForEvent('download')
      await button(p, 'savePhoto')
      const png = await requested
      assert.equal(png.suggestedFilename(), 'Cucina-caprese.png')
      assert.equal(await png.failure(), null)
      const chunks = []
      for await (const part of await png.createReadStream()) chunks.push(part)
      assert.ok(
        Buffer.concat(chunks).equals(Buffer.from(turned.split(',')[1], 'base64')),
        'The download must match the current plate angle',
      )
      await png.delete()
      await button(p, 'back')
    }
    console.log(RECIPES[j].title + ' served in ' + steps + ' interactions with a score of ' + served.score)
  }
  const records = await p.evaluate((key) => JSON.parse(localStorage.getItem(key)).records, SAVE_KEY)
  assert.equal(Object.keys(records).length, 5)
  await button(p, 'retry')
  assert.equal((await state(p)).step, '1')
  await p.reload()
  await p.waitForSelector('#kitchen[data-ready]')
  await key(p, 'Tab')
  assert.match(await p.locator('.bookStats').innerText(), /Best/)
  await button(p, 'select:1')
  await button(p, 'start')
  // Replay the egg step with real mouse motion. Position the cursor well
  // above the lip first so that no approximate box hit can count as a tap.
  for (let i = 0; i < 25; i++) {
    const s = await state(p)
    if (s.right === 'eggs' && s.task === 'mix') break
    await key(p, s.away ? 'Space' : 'e')
  }
  assert.equal((await state(p)).right, 'eggs')
  await key(p, 'Escape')
  await button(p, 'toggle:handsOn')
  await button(p, 'resume')
  assert.equal((await state(p)).handsOn, 'true')
  await key(p, 'Space')
  const [ex, ey] = await dot(p, 'mix')
  await p.mouse.click(ex, ey - 45)
  await frame(p)
  assert.equal((await state(p)).cracked, '0')
  await p.mouse.click(ex, ey)
  await frame(p)
  assert.equal((await state(p)).cracked, '1')
  await p.mouse.move(ex, ey - 45)
  await p.mouse.down()
  await p.mouse.move(ex, ey + 25, { steps: 6 })
  await p.mouse.up()
  await frame(p)
  assert.equal((await state(p)).cracked, '2')
  await p.mouse.click(ex, ey)
  await frame(p)
  assert.equal((await state(p)).task, 'soap')
  assert.equal((await state(p)).cracked, '3')
  console.log('Mouse taps, a downward swipe and a miss over the egg bowl passed')
  await p.close()
}
async function touch() {
  const p = await open({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  })
  assert.ok(await p.isVisible('#stick'))
  const tap = async (id) => {
    const xy = await dot(p, id)
    await p.touchscreen.tap(...xy)
    await frame(p)
  }
  await tap('tomato')
  assert.equal((await state(p)).right, 'tomato')
  assert.match(await p.locator('#travel').innerText(), /Go to Sink/)
  await p.tap('#travel')
  await frame(p)
  await tap('sink')
  assert.equal((await state(p)).task, 'board')
  await key(p, 'Space')
  await tap('board')
  assert.equal((await state(p)).task, 'knife')
  await p.tap('.recipes')
  await frame(p)
  assert.equal(await p.locator('[data-do="locate:tomato"]').innerText(), 'Board')
  await p.tap('[data-do="select:4"]')
  await frame(p)
  await p.tap('[data-do="start"]')
  await frame(p)
  assert.equal((await state(p)).lesson, 'salmon')
  await p.setViewportSize({ width: 844, height: 390 })
  await frame(p)
  await p.tap('[data-do="stations"]')
  await frame(p)
  await p.tap('[data-do="go:oven"]')
  await frame(p)
  await tap('dial')
  assert.match(await p.locator('#heat').innerText(), /Oven/)
  await p.close()
  console.log('Touch picking, travel, lessons and oven controls passed in portrait and landscape')
}

try {
  server = await serveCooking(0, html)
  browser = await chromium.launch()
  const techniques = process.argv.includes('--techniques')
  if (techniques || !process.argv.slice(2).length) await touchLessons({ open, frame, state, dot })
  if (!techniques && !process.argv.includes('--vr')) await touchMotions({ open, frame, state, dot })
  if (!techniques && !process.argv.includes('--vr') && !process.argv.includes('--touch')) {
    await touch()
    await desktop()
  }
  if (!techniques && !process.argv.includes('--flat') && !process.argv.includes('--touch'))
    await playVR({ open, key, button })
  assert.deepEqual(errors, [])
} catch (error) {
  if (errors.length) console.error(errors)
  throw error
} finally {
  await browser?.close()
  server?.close()
}
