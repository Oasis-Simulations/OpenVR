// The local launcher is a static site. Never mount the repo, deployment tree or APIs.
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { serve } from './serve.mjs'

const directory = fileURLToPath(new URL('../dist/local/public/', import.meta.url))

export function serveLocal(port = 5173) {
  return serve({ directory, port, staticOnly: true })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: { port: { type: 'string', default: '5173' } } })
    if (!/^\d+$/.test(values.port)) throw Error('Expected a numeric --port')
    const server = await serveLocal(Number(values.port))
    console.log('OpenVR local · http://127.0.0.1:' + server.address().port + '/')
  } catch (err) {
    console.error(err.code === 'EADDRINUSE' ? 'Port busy. Try npm run dev -- --port 0.' : err.message)
    process.exitCode = 1
  }
}
