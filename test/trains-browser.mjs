import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { TRAINS } from '../games/trains/catalog.js'
import { serveTrains } from '../scripts/trains.mjs'

const iwer = await readFile(new URL('../node_modules/iwer/build/iwer.min.js', import.meta.url), 'utf8')
// Set TRAINS_URL to check a hosted copy.
const server = process.env.TRAINS_URL ? null : await serveTrains(0), url = process.env.TRAINS_URL ?? `http://127.0.0.1:${server.address().port}/`
const browser = await chromium.launch(), errors = []
const STORE = 'openvr-mainline-1'

async function open(options = {}, { profile, script } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, ...options }), page = await context.newPage()
  page.setDefaultTimeout(60000)
  page.on('pageerror', (e) => errors.push(e.message))
  // The browser may drop the graphics context when a shared GPU runs short. The game recovers by itself.
  page.on('console', (m) => m.type() === 'error' && !/VALIDATE_STATUS|favicon/.test(m.text()) && errors.push(m.text()))
  if (script) await page.addInitScript(script)
  if (profile) await page.addInitScript(([k, v]) => localStorage.getItem(k) ?? localStorage.setItem(k, v), [STORE, JSON.stringify(profile)])
  await page.goto(url)
  await page.waitForSelector('#load', { state: 'hidden' })
  return page
}
const state = (page) => page.evaluate(() => {
  const { app } = document.getElementById('view').game, v = app.service, c = v?.controls
  return { mode: app.mode, view: app.view, train: app.profile.train, route: app.profile.route, body: app.session.colors.body, doors: v?.doors, phase: v?.phase, s: v?.s, kmh: v?.kmh, throttle: c?.throttle, brake: c?.brake, reverser: c?.reverser, auto: app.session.auto, tier: app.tier, at: app.session.coachAt }
})
const settle = (page) => page.waitForFunction(() => document.getElementById('load').hidden && !document.getElementById('view').game.app.busy)
/** Middle of a cab control on the screen. */
const point = (page, id) => page.evaluate((id) => {
  const { app } = document.getElementById('view').game, c = app.room.by(id)
  const v = c.where.clone().applyMatrix4(app.room.group.matrixWorld).project(app.camera)
  return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight]
}, id)
/** Average brightness from 0 to 255 over a part of the picture. */
async function light(page, clip) {
  const data = (await page.screenshot({ clip })).toString('base64')
  return page.evaluate(async (data) => {
    const i = new Image()
    i.src = 'data:image/png;base64,' + data
    await i.decode()
    const c = new OffscreenCanvas(i.width, i.height).getContext('2d')
    c.drawImage(i, 0, 0)
    const p = c.getImageData(0, 0, i.width, i.height).data
    let sum = 0
    for (let k = 0; k < p.length; k += 4) sum += (p[k] + p[k + 1] + p[k + 2]) / 3
    return sum / (p.length / 4)
  }, data)
}
/** Moves the train along the line and waits for the scenery. */
const jump = (page, s, kmh = 60) => page.evaluate(async ([s, kmh]) => {
  const { app } = document.getElementById('view').game, v = app.service
  Object.assign(v, { s, phase: 'run', doors: 0, target: v.stops.findIndex((q) => q.marker > s) })
  v.dynamics.v = kmh / 3.6
  app.session.auto = true
  for (let i = 0; i < 900; i++) {
    app.world.update(v.s, 0.001, 60)
    if (app.world.ready) break
  }
  await new Promise((r) => setTimeout(r, 1800))
}, [s, kmh])

async function step(name, run) {
  const at = Date.now()
  await run()
  console.log(`ok ${name} (${((Date.now() - at) / 1000).toFixed(1)} s)`)
}
try {
  let page
  await step('yard, paint and journey', async () => {
    page = await open()
    assert.equal(await page.title(), 'Mainline · Train Simulator')
    assert.equal((await state(page)).mode, 'menu')
    await page.getByRole('button', { name: 'Taurus 6400' }).click()
    await settle(page)
    assert.equal((await state(page)).train, 'taurus')
    const factory = (await state(page)).body
    await page.getByRole('button', { name: 'Paint' }).click()
    await page.locator('.swatches button').nth(3).click()
    await settle(page)
    assert.notEqual((await state(page)).body, factory)
    await page.getByRole('button', { name: 'Journey' }).click()
    await page.getByRole('button', { name: /Alpine Main Line/ }).first().click()
    await page.waitForTimeout(200)
    await settle(page)
    assert.equal((await state(page)).route, 'alpine')
  })
  await step('choices survive a reload', async () => {
    const before = await state(page)
    await page.reload()
    await page.waitForSelector('#load', { state: 'hidden' })
    const after = await state(page)
    assert.deepEqual([after.train, after.route, after.body], [before.train, before.route, before.body])
  })
  await step('keyboard departure', async () => {
    await page.click('[data-do=drive]')
    await settle(page)
    assert.equal((await state(page)).mode, 'drive')
    await page.keyboard.press('o')
    await page.waitForFunction(() => document.getElementById('view').game.app.service.doors > 0)
    await page.evaluate(() => (document.getElementById('view').game.app.service.phase = 'run'))
    await page.keyboard.press('o')
    await page.evaluate(() => (document.getElementById('view').game.app.service.doors = 0))
    for (let i = 0; i < 4; i++) await page.keyboard.press('w')
    await page.waitForFunction(() => document.getElementById('view').game.app.service.kmh > 2)
    const s = await state(page)
    assert.ok(s.throttle > 0 && s.reverser === 1 && s.brake === 0, JSON.stringify(s))
  })
  await step('mouse drags a lever', async () => {
    const id = await page.evaluate(() => document.getElementById('view').game.app.room.controls.find((c) => c.type === 'lever' && /brake/i.test(c.label) && !c.spring).id)
    const get = () => page.evaluate((id) => { const { app } = document.getElementById('view').game; return app.room.by(id).read(app.session.st) }, id)
    const before = await get(), [x, y] = await point(page, id)
    for (const dy of [-110, 110]) {
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x, y + dy, { steps: 10 })
      await page.mouse.up()
      if ((await get()) !== before) break
    }
    assert.notEqual(await get(), before, id)
  })
  await step('every view, and a walk through the train', async () => {
    for (const [k, view] of [['2', 'lean'], ['3', 'coach'], ['4', 'chase'], ['5', 'line'], ['6', 'nose'], ['1', 'cab']]) {
      await page.keyboard.press(k)
      await page.waitForTimeout(250)
      assert.equal((await state(page)).view, view)
    }
    await page.keyboard.press('3')
    const from = (await state(page)).at
    await page.keyboard.down('ArrowDown')
    await page.waitForFunction((from) => document.getElementById('view').game.app.session.coachAt !== from, from)
    await page.keyboard.up('ArrowDown')
    await page.keyboard.press('1')
  })
  await step('tunnels are closed and dark', async () => {
    const clip = { x: 420, y: 60, width: 300, height: 90 }
    await jump(page, 5000)
    const day = await light(page, clip)
    await jump(page, 6300)
    const dark = await light(page, clip)
    assert.ok(dark < day * 0.45, `${dark} against ${day}`)
  })
  await step('pause and settings', async () => {
    await page.keyboard.press('Escape')
    assert.equal((await state(page)).mode, 'pause')
    const s = (await state(page)).s
    await page.waitForTimeout(400)
    assert.equal((await state(page)).s, s)
    await page.click('[data-do=resume]')
    assert.equal((await state(page)).mode, 'drive')
  })
  await step('a run ends with a result', async () => {
    await page.evaluate(() => { const v = document.getElementById('view').game.app.service; v.s = v.stops.at(-1).marker - 90; v.target = v.stops.length - 1; v.dynamics.v = 8; v.phase = 'run' })
    await page.waitForFunction(() => document.getElementById('view').game.app.mode === 'result', null, { timeout: 360000 })
    await page.click('[data-do=yard]')
    assert.equal((await state(page)).mode, 'menu')
    await page.context().close()
  })
  await step('baked light matches every interior', async () => {
    page = await open()
    for (const train of TRAINS) {
      const stale = await page.evaluate(async (id) => {
        const { app } = document.getElementById('view').game, out = []
        Object.assign(app.profile, { train: id, route: 'desert' })
        app.drive()
        for (const view of ['cab', ...(app.session.hasCoach ? ['coach'] : [])]) {
          app.setView(view)
          await app.room.ready
          if (!app.room.glow) out.push(app.room.id)
        }
        return out
      }, train.id)
      assert.deepEqual(stale, [], 'Run scripts/trains-light.mjs again')
    }
    await page.context().close()
  })
  await step('touch slider on a phone', async () => {
    page = await open({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true }, { profile: { settings: { quality: 'low' } } })
    await page.click('[data-do=drive]')
    await settle(page)
    const box = await page.locator('.slide').boundingBox()
    assert.ok(box.x + box.width <= 844 && box.y + box.height <= 390)
    await page.evaluate(() => (document.getElementById('view').game.app.service.phase = 'run'))
    const x = box.x + box.width / 2, at = await page.locator('.slide i').boundingBox()
    await page.mouse.move(x, at.y + at.height / 2)
    await page.mouse.down()
    await page.mouse.move(x, box.y + 30, { steps: 8 })
    await page.mouse.up()
    assert.ok((await state(page)).throttle > 0.4, JSON.stringify(await state(page)))
    await page.context().close()
  })
  await step('emulated Quest 3', async () => {
    page = await open({}, {
      profile: { settings: { quality: 'low' } },
      script: iwer + `;(()=>{delete Navigator.prototype.xr;const d=new IWER.XRDevice(IWER.metaQuest3,{stereoEnabled:true});d.installRuntime();d.position.set(0,1.62,0);d.primaryInputMode='controller';window.device=d;const q=navigator.xr.requestSession.bind(navigator.xr);navigator.xr.requestSession=async(...a)=>(window.session=await q(...a))})()`,
    })
    await page.click('[data-do=vr]')
    await page.waitForFunction(() => window.session?.renderState.baseLayer)
    const frames = (n) => page.evaluate(async (n) => { for (let i = 0; i < n; i++) await new Promise((k) => session.requestAnimationFrame(k)) }, n)
    const shift = async (dx, dy, dz) => { await page.evaluate((d) => { const p = device.controllers.right.position; p.set(p.x + d[0], p.y + d[1], p.z + d[2]) }, [dx, dy, dz]); await frames(8) }
    const press = async (id, v, hand = 'right') => { await page.evaluate(([i, v, h]) => device.controllers[h].updateButtonValue(i, v), [id, v, hand]); await frames(4) }
    await page.evaluate(() => { device.controllers.left.position.set(-0.25, 1.2, -0.3); device.controllers.right.position.set(0.2, 1.25, -0.3) })
    await frames(30)
    /** Puts the fingertip or the palm of the right hand on a point in the room. */
    const reach = async (want, part) => {
      for (let i = 0; i < 4; i++) {
        const now = await page.evaluate((part) => { const h = document.getElementById('view').game.hands[1]; return (part === 'tip' ? h.glove.at[9] : h.palm).toArray() }, part)
        await shift(...want.map((v, k) => v - now[k]))
      }
    }
    const touch = async (label) => {
      const [x, y, z, a, b, c] = await page.evaluate((label) => {
        const { tablet } = document.getElementById('view').game, s = tablet.spots.find((q) => q.label === label), m = tablet.mesh
        m.updateMatrix()
        const p = m.position.clone().set(((s.x + s.w / 2) / 1200 - 0.5) * 0.66, 0.22 - ((s.y + s.h / 2) / 800) * 0.44, 0).applyMatrix4(m.matrix)
        return [...p.toArray(), ...m.position.clone().set(0, 0, 1).transformDirection(m.matrix).toArray()]
      }, label)
      for (const k of [0.08, -0.004, 0.12]) await reach([x + a * k, y + b * k, z + c * k], 'tip')
    }
    await touch('Silver Comet')
    assert.equal((await state(page)).train, 'comet')
    await touch('Paint')
    await touch('Train')
    await touch('Coastliner 44')
    await touch('Drive')
    await frames(40)
    assert.equal((await state(page)).mode, 'drive')
    await press('b-button', 1)
    await press('b-button', 0)
    await page.waitForFunction(() => document.getElementById('view').game.app.service.doors > 0)
    await page.evaluate(() => { const v = document.getElementById('view').game.app.service; v.phase = 'run'; v.doors = 0 })
    const lever = await page.evaluate(() => {
      const { app } = document.getElementById('view').game
      return app.room.by('throttle').where.clone().applyMatrix4(app.rig.matrixWorld.clone().invert().multiply(app.room.group.matrixWorld)).toArray()
    })
    await reach(lever, 'palm')
    await press('squeeze', 1)
    await shift(0, -0.02, -0.13)
    const pushed = await state(page)
    await press('squeeze', 0)
    assert.ok(pushed.throttle > 0.4, JSON.stringify(pushed))
    const load = await page.evaluate(() => { const { render } = document.getElementById('view').game.app.renderer.info; return [render.calls, render.triangles] })
    console.log('   both eyes and shadows:', load[0], 'draws,', Math.round(load[1] / 1000) + 'k triangles')
    assert.ok(load[0] < 700 && load[1] < 1.4e6, String(load))
    await page.evaluate(() => session.end())
    await page.waitForFunction(() => !document.getElementById('view').game.app.xr)
    await page.context().close()
  })
  assert.deepEqual(errors, [])
  console.log('all train simulator browser checks passed')
} finally {
  await browser.close()
  server?.close()
}
