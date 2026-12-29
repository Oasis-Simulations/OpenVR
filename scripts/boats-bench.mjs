import { angle, freshProfile, STORE, venues } from '../games/boats/catalog.js'
import { Course } from '../games/boats/course.js'
import { Race, STEP } from '../games/boats/race.js'

const profile = { ...freshProfile(), laps: 1, opponents: 11, assist: 2, auto: true }
const seed = 21219
const percentile = (values, p = 0.5) => values.toSorted((a, b) => a - b)[Math.floor(p * values.length)]
const fixed = (n) => Number(n.toFixed(2))

// Discard the countdown. Time the opening 20 seconds with the pack still
// close together. Restart each sample from exactly the same seed.
function physics(course) {
  const samples = []
  const input = { gas: 1 }
  const steps = Math.round(20 / STEP)
  for (let pass = 0; pass < 8; pass++) {
    const race = new Race(course, profile, seed)
    for (let i = 0; i < 3 / STEP; i++) race.step(input)
    const start = performance.now()
    for (let i = 0; i < steps; i++) race.step(input)
    if (pass) samples.push(((performance.now() - start) * 1000) / steps)
  }
  console.log(course.def.name, fixed(percentile(samples)), 'µs/step, median of seven 12-boat runs')
}

// Measure how far a 300 ms input turns the bow, and how far it continues
// to turn after the driver has released the wheel.
function tap(course) {
  const race = new Race(course, { ...profile, opponents: 0, assist: 0 }, seed)
  const b = race.player,
    p = course.at(35)
  Object.assign(b, { x: p.x, z: p.z, d: 35, s: 0, yaw: p.heading, travel: p.heading, v: 60, throttle: 1 })
  race.ticks = 361
  const degrees = (delta) => fixed((angle(delta) * 180) / Math.PI)
  for (let i = 0; i < 36; i++) race.step({ gas: 1, steer: 1 })
  const release = b.yaw
  for (let i = 0; i < 84; i++) race.step({ gas: 1 })
  console.log('Vortex at 60 m/s, no assist, 300 ms steering pulse')
  console.log(degrees(release - p.heading), 'degrees under input,', degrees(b.yaw - release), 'degrees after release')
}

// Instrument only the test page. Count both the mirrored and main pass.
// Callback duration includes physics, HUD and WebGL submission. GPU
// execution is asynchronous and is not measured by that number.
function instrument({ key, settings }) {
  localStorage.setItem(key, JSON.stringify(settings))
  let calls = 0
  const gl = WebGL2RenderingContext.prototype
  for (const method of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
    const original = gl[method]
    gl[method] = function (...args) {
      calls++
      return original.apply(this, args)
    }
  }
  const schedule = requestAnimationFrame.bind(window)
  const frames = (window.raceFrames = [])
  let first, previous
  window.requestAnimationFrame = (callback) =>
    schedule((now) => {
      const start = performance.now(),
        before = calls
      callback(now)
      if (calls === before || document.body.dataset.screen !== 'race') return
      const ms = performance.now() - start
      first ??= now
      const elapsed = now - first
      if (previous !== undefined) frames.push({ elapsed, interval: now - previous, ms, calls: calls - before })
      previous = now
    })
}

async function browserBench() {
  const { chromium } = await import('playwright')
  const { serveBoats, buildBoats } = await import('./boats.mjs')
  const server = await serveBoats(0, await buildBoats())
  let browser
  try {
    browser = await chromium.launch({ headless: true })
    for (const [venue, def] of venues.entries()) {
      const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
      await page.addInitScript(instrument, { key: STORE, settings: { ...profile, venue } })
      await page.goto('http://localhost:' + server.address().port + '/')
      await page.locator('[data-action="start"]').click()
      const until = (time) => page.waitForFunction((ms) => window.raceFrames.at(-1)?.elapsed >= ms, time)
      await until(4360)
      await page.keyboard.down('Space')
      await until(9500)
      await page.keyboard.up('Space')
      await until(14000)
      const frames = await page.evaluate(() => window.raceFrames)
      for (const [name, from, to] of [
        ['Grid', 550, 6200],
        ['Racing', 6200, 14000],
      ]) {
        const rows = frames.filter((f) => f.elapsed >= from && f.elapsed < to)
        const metric = (key, p) =>
          fixed(
            percentile(
              rows.map((row) => row[key]),
              p,
            ),
          )
        console.log(
          def.name,
          name,
          '—',
          metric('calls'),
          'median draws,',
          metric('ms'),
          'ms median callback,',
          metric('ms', 0.95),
          'ms p95 callback,',
          metric('interval', 0.95),
          'ms p95 frame interval',
        )
      }
      await page.close()
    }
  } finally {
    await browser?.close()
    server.close()
  }
}

const courses = venues.map((v) => new Course(v))
tap(courses[0])
for (const course of courses) physics(course)
if (process.argv.includes('--browser')) await browserBench()
