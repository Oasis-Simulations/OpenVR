// Node cancels the unread body of a fetch once its response is collected. A
// game file is opened before its play is recorded, so it must survive that gap.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import http from 'node:http'
import test from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { openRange } from '../library/server/releases.mjs'

setFlagsFromString('--expose-gc')
const collect = runInNewContext('gc')

test('a game file opened from storage survives garbage collection before it is sent', async t => {
  const head = 'x'.repeat(50_000), tail = 'y'.repeat(2_000_000), size = head.length + tail.length
  const server = http.createServer((_, res) => { res.write(head); setTimeout(() => res.end(tail), 30) }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + server.address().port
  const store = { range: async () => (await fetch(url)).body }
  for (const chunk of [undefined, size]) for (let i = 0; i < 5; i++) {
    const body = await openRange(store, 'a'.repeat(26), { chunk, size }, 0, size)
    await wait(5)
    collect()
    await wait(5)
    assert.equal((await new Response(body).arrayBuffer()).byteLength, size)
  }
})
