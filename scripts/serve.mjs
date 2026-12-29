import { once } from 'node:events'
import { createReadStream } from 'node:fs'
import { access, readFile, realpath, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { isAbsolute, join, relative, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import mime from 'mime'

const demo = fileURLToPath(new URL('../demo', import.meta.url))
const bundle = fileURLToPath(new URL('../dist/openvr.js', import.meta.url))
const usage = `npm start                              Run the OpenVR demo
npm start -- <directory> [selector]    Preview a built static site (default target: main)
npm start -- ../my-site/dist '#app' --port 5174

Serve only trusted files. The server binds to loopback and injects /openvr.js
into HTML responses in memory. Use --port 0 to pick an available port.`

function inject(html, selector) {
  const escaped = selector.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const tag = `<script defer src="/openvr.js" data-target="${escaped}"></script>`
  const end = Array.from(html.matchAll(/<\/body\s*>/gi)).at(-1)?.index ?? html.length
  return html.slice(0, end) + tag + html.slice(end)
}

// Serve single byte ranges for media seeking. Ignore unsupported multi-range requests.
function byteRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header)
  if (!match || (!match[1] && !match[2])) return
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  return { start, end }
}

export async function serve({ directory, selector = 'main', port = 5173, staticOnly = false } = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Expected --port between 0 and 65535')
  const root = await realpath(directory ?? demo)
  if (!(await stat(root)).isDirectory()) throw Error(`Expected a static site directory, got ${root}`)
  if (!staticOnly) await access(bundle).catch(() => { throw Error('Missing dist/openvr.js. Run npm run build first.') })

  const server = createServer(async (req, res) => {
    const fail = (code, message) => res.writeHead(code, { 'Content-Type': 'text/plain' }).end(message)
    res.setHeader('Cache-Control', 'no-store')
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD')
      return fail(405, 'Method not allowed')
    }
    try {
      const raw = req.url.split('?')[0]
      const path = decodeURIComponent(raw)
      if (!path.startsWith('/') || path.startsWith('//') || /[\\\0]/.test(path)) return fail(400, 'Invalid path')
      if (path.split('/').some(part => part.startsWith('.'))) return fail(404, 'Not found')

      const script = !staticOnly && path === '/openvr.js'
      const name = path.endsWith('/') ? path + 'index.html' : path
      const file = script ? bundle : await realpath(join(root, name))
      // Check the resolved path as well, including any symlinked parent or index file.
      const rel = relative(root, file)
      if (!script && (isAbsolute(rel) || rel.split(sep).some(part => part.startsWith('.')))) {
        return fail(404, 'Not found')
      }
      const info = await stat(file)
      if (info.isDirectory() && !path.endsWith('/')) {
        return res.writeHead(301, { Location: raw + '/' + req.url.slice(raw.length) }).end()
      }
      if (!info.isFile()) return fail(404, 'Not found')

      if (staticOnly) {
        res.setHeader('X-Content-Type-Options', 'nosniff')
        res.setHeader('Referrer-Policy', 'no-referrer')
        if (path === '/openvr-starter.html') {
          res.setHeader('Content-Disposition', 'attachment; filename="openvr-starter.html"')
          res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox")
        }
        if (path === '/port-worker.js') res.setHeader('Content-Security-Policy', "default-src 'none'; connect-src 'self'")
      }
      const type = mime.getType(name)
      const head = req.method === 'HEAD'
      res.setHeader('Content-Type', type ?? 'application/octet-stream')
      if (!staticOnly && directory != null && type === 'text/html') {
        const html = inject(await readFile(file, 'utf8'), selector)
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.setHeader('Content-Length', Buffer.byteLength(html))
        return res.end(head ? undefined : html)
      }

      const range = byteRange(req.headers.range, info.size)
      res.setHeader('Accept-Ranges', 'bytes')
      if (range) {
        const { start, end } = range
        if (start > end) {
          res.setHeader('Content-Range', `bytes */${info.size}`)
          return fail(416, 'Range not satisfiable')
        }
        res.statusCode = 206
        res.setHeader('Content-Range', `bytes ${start}-${end}/${info.size}`)
      }
      res.setHeader('Content-Length', range ? range.end - range.start + 1 : info.size)
      if (head) return res.end()
      await pipeline(createReadStream(file, range), res)
    } catch (err) {
      if (res.headersSent || res.destroyed) return res.destroy()
      if (err instanceof URIError) return fail(400, 'Invalid path')
      if (['ENOENT', 'EACCES', 'ENOTDIR', 'ELOOP'].includes(err.code)) return fail(404, 'Not found')
      console.error(err)
      fail(500, 'Could not serve file')
    }
  })
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  return server
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { values, positionals } = parseArgs({
      options: { port: { type: 'string', default: '5173' }, help: { type: 'boolean', short: 'h' } },
      allowPositionals: true,
    })
    if (values.help) console.log(usage)
    else {
      if (positionals.length > 2) throw Error('Expected a directory and one quoted selector')
      if (!/^\d+$/.test(values.port)) throw Error('Expected a numeric --port')
      const [directory, selector] = positionals
      const server = await serve({ directory, selector, port: Number(values.port) })
      console.log(`OpenVR preview: http://localhost:${server.address().port}/`)
    }
  } catch (err) {
    console.error(err.code === 'EADDRINUSE' ? 'Port busy. Try --port 0.' : err.message, '\n\n' + usage)
    process.exitCode = 1
  }
}
