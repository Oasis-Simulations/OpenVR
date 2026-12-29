import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { launchGame } from './game-host.mjs'
import { publicGameURL } from './game-url.mjs'

const files = new Map([
  ['/', ['../play/index.html', 'text/html']],
  ['/style.css', ['../play/style.css', 'text/css']],
  ['/player.js', ['../dist/player.js', 'text/javascript']],
])

export async function play({ port = 5174, start = launchGame, validate = publicGameURL } = {}) {
  let current
  const server = createServer(async (req, res) => {
    function send(status, message, mime = 'text/plain') {
      res.writeHead(status, {
        'Content-Type': mime + '; charset=utf-8', 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin',
        'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'",
      }).end(message)
    }
    const host = req.headers.host
    const actual = server.address().port
    if (![ `localhost:${actual}`, `127.0.0.1:${actual}` ].includes(host)) return send(403, 'Local connections only.')
    if (req.method === 'GET' && files.has(req.url)) {
      const [file, mime] = files.get(req.url)
      try { send(200, await readFile(new URL(file, import.meta.url)), mime) }
      catch { send(500, 'Run npm run build first.') }
      return
    }
    if (req.url !== '/connect' || req.method !== 'POST') return send(404, 'Not found')
    if (req.headers.origin !== 'http://' + host || req.headers['content-type'] !== 'application/json') {
      return send(403, 'Open the local game launcher.')
    }
    let url, offer
    try {
      let body = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        body += chunk
        if (body.length > 65536) return send(413, 'Request too large.')
      }
      ;({ url, offer } = JSON.parse(body))
      if (offer?.type !== 'offer' || typeof offer.sdp !== 'string') throw Error()
    } catch { return send(400, 'Invalid connection request.') }
    try { url = await validate(url) }
    catch (error) { return send(400, error.message) }
    if (current) return send(409, 'A game is already open. Close it before starting another.')
    const release = () => { if (current === session) current = undefined }
    const session = current = start(url, offer, release)
    res.on('close', () => {
      if (!res.writableEnded) void session.then(s => s.close()).catch(() => {})
    })
    try {
      const { description } = await session
      send(200, JSON.stringify(description), 'application/json')
    } catch (error) {
      release()
      console.error('Could not start the game:', error.message.split('\n')[0])
      send(502, error.message.includes('Executable doesn') ? 'Run npx playwright install chromium on the host.' :
        'The game did not open. Check the link and the Chromium installation on your computer.')
    }
  })
  server.on('close', () => { void current?.then(s => s.close()).catch(() => {}) })
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  return server
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const server = await play()
    console.log('OpenVR games · http://localhost:5174\nQuest 3: use the same Wi-Fi, forward USB with adb reverse tcp:5174 tcp:5174, then open that address in Quest Browser.')
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close())
  } catch (error) {
    console.error(error.code === 'EADDRINUSE' ? 'Port 5174 is busy. Close the other launcher first.' : error.message)
    process.exitCode = 1
  }
}
