// Plays the ten unconverted desktop samples in a browser, straight from their ZIPs.
// node test/samples.mjs [id ...]
import assert from 'node:assert/strict'
import { buildSamples } from '../samples/build.mjs'
import { openSamples } from './samples-harness.mjs'
import { players } from './samples-players.mjs'

const wanted = process.argv.slice(2)
const samples = (await buildSamples()).filter(sample => !wanted.length || wanted.includes(sample.id))
assert(samples.length, 'No such sample')
const browser = await openSamples(samples)

/** Parts of the state that a new run has to put back, leaving out clocks, captions and what follows from the pose. */
const snapshot = () => {
  const plain = {}
  for (const [name, value] of Object.entries(window.game)) {
    if (['number', 'string', 'boolean'].includes(typeof value) && !/clock|time|seconds|ended|sinceEnd|settle|dawn|reason|message|note|verdict|height|facing|grounded/i.test(name)) plain[name] = value
  }
  return plain
}

try {
  for (const { id } of samples) {
    const { win, lose, rules, ready = 'playing', tries = 1 } = players[id]
    const { page, problems } = await browser.open(id)
    const phase = () => page.evaluate(() => window.game.phase)
    /** Hand the controls to a player until the run ends. Returns the phase and the seconds of play. */
    const play = (make, seconds) => page.evaluate(([make, seconds]) => {
      const think = (0, eval)('(' + make + ')')()
      let frames = 0, draws = 0, triangles = 0
      const over = game => game.phase === 'won' || game.phase === 'lost'
      window.player.run(seconds, (game, player) => {
        frames++
        draws = Math.max(draws, window.work.draws)
        triangles = Math.max(triangles, window.work.triangles)
        think(game, player)
        return over(game)
      })
      window.player.hold()
      window.player.release()
      return { phase: window.game.phase, seconds: Math.round(frames / 60), draws, triangles: Math.round(triangles) }
    }, [String(make), seconds])
    const again = () => page.evaluate(() => { window.player.run(3); window.player.tap('Space') })

    // The title waits for the player, and a click starts the game.
    await page.evaluate(() => window.player.run(2))
    assert.equal(await phase(), 'ready', id + ' waits on its title')
    await page.evaluate(() => window.player.click())
    assert.equal(await phase(), ready, id + ' starts on a click')
    const fresh = await page.evaluate(snapshot)

    const checks = await page.evaluate(rules => (0, eval)('({' + rules + '})').rules(window.game, window.player), String(rules))
    for (const [what, passed] of Object.entries(checks)) assert(passed, `${id}: ${what}`)

    // R starts over at any time.
    await page.evaluate(() => window.player.tap('KeyR'))
    if (!['crow-keeper', 'moonbowl'].includes(id)) assert.deepEqual(await page.evaluate(snapshot), fresh, id + ' restarts on R')

    const lost = await play(lose, 400)
    assert.equal(lost.phase, 'lost', id + ' can be lost')
    await again()
    assert.deepEqual(await page.evaluate(snapshot), fresh, id + ' starts clean after a loss')

    let won, matches = 0
    do {
      if (matches++) await again()
      won = await play(win, 600)
    } while (won.phase !== 'won' && matches < tries)
    assert.equal(won.phase, 'won', id + ' can be won')
    await again()
    assert.deepEqual(await page.evaluate(snapshot), fresh, id + ' starts clean after a win')
    // Shadows included, for one eye. A headset draws the scene twice.
    assert(won.draws < 160 && won.triangles < 100000, `${id} stays light: ${won.draws} draws, ${won.triangles} triangles`)

    assert.deepEqual(problems, [], id + ' runs without errors, warnings or outside requests')
    await page.close()

    // Once more in real time with the browser's own keyboard and clock.
    const live = await browser.open(id, { controlled: false })
    await live.page.waitForTimeout(150)
    const title = await live.page.locator('canvas').screenshot()
    await live.page.keyboard.press('Space')
    await live.page.waitForFunction(ready => window.game.phase === ready, ready)
    await live.page.waitForTimeout(250)
    const running = await live.page.locator('canvas').screenshot()
    // A flat frame compresses to almost nothing.
    assert(title.length > 8000 && running.length > 8000, id + ' draws a picture')
    assert(!title.equals(running), id + ' leaves its title')
    assert.deepEqual(live.problems, [], id + ' runs cleanly in real time')
    await live.page.close()

    console.log(`${id}: ${Object.keys(checks).length} rules, lost in ${lost.seconds} s, won in ${won.seconds} s${matches > 1 ? ` on match ${matches}` : ''}, restarts, up to ${won.draws} draws and ${won.triangles} triangles`)
  }
} finally {
  await browser.close()
}
