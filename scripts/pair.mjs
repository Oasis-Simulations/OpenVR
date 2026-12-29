import { createInterface } from 'node:readline/promises'
import { setTimeout as sleepFor } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { launchGame } from './game-host.mjs'
import { publicGameURL } from './game-url.mjs'

// The downloadable helper pins this default to the site that built it.
const site = 'https://openvr.dev'

async function post(data) {
  const response = await fetch(site + '/api/pair', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data), signal: AbortSignal.timeout(12_000), redirect: 'error',
  })
  const body = await response.json()
  if (!response.ok) throw Error(body.error || 'Pairing failed. Try again.')
  return body
}

async function prompt(url, expiresAt) {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    const signal = AbortSignal.timeout(Math.max(1, expiresAt - Date.now()))
    const text = await rl.question(`\nYour headset wants to play\n${url}\n\nPress Enter to open this game or type N to decline. `, { signal })
    return text === ''
  } catch { return false }
  finally { rl.close() }
}

export async function runPair({
  request = post, confirm = prompt, launch = launchGame, validate = publicGameURL, log = console.log, sleep = sleepFor,
} = {}) {
  const { code, secret, expiresAt } = await request({ action: 'create' })
  const host = { code, secret }
  log(`Open ${site} on your headset and select Port game.\nUse code ${code} within five minutes. Keep both devices on the same network.`)
  let offer
  do {
    await sleep(1500)
    if (Date.now() >= expiresAt) throw Error('Code expired. Run the helper again.')
    offer = await request({ action: 'poll', ...host })
  } while (offer.pending)
  const complete = result => request({ action: 'complete', ...host, requestId: offer.requestId, ...result })
  let session
  try {
    // URL serialization strips terminal control characters and displays the
    // ASCII host. Validate again on this computer before launching Chromium.
    const url = await validate(offer.url)
    if (!await confirm(url, offer.expiresAt) || Date.now() >= offer.expiresAt) {
      await complete({ failed: 'declined' })
      log('Request declined.')
      return
    }
    log('Opening the game…')
    session = await launch(url, offer.offer, () => log('Game closed.'))
  } catch (error) {
    await complete({ failed: 'game' }).catch(() => {})
    throw Error(error.message.includes('Executable doesn') ? 'Run npx playwright install chromium and try again.' :
      'Could not open the game. Check the public HTTPS link and Chromium installation.')
  }
  try {
    await complete({ answer: session.description })
  } catch (error) {
    await session.close()
    throw error
  }
  log('Game ready. Keep this window open while you play. Press Ctrl+C to stop.')
  return session
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const session = await runPair()
    if (session) process.once('SIGINT', () => { void session.close() })
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
