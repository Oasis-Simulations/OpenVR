import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { serve } from '../scripts/serve.mjs'

async function preview(t, options) {
  const server = await serve({ ...options, port: 0 })
  t.after(() => new Promise(resolve => server.close(resolve)))
  assert.equal(server.address().address, '127.0.0.1')
  return (path, init) => fetch(`http://127.0.0.1:${server.address().port}${path}`, init)
}

async function site(t) {
  const tmp = await mkdtemp(join(tmpdir(), 'openvr-test-'))
  t.after(() => rm(tmp, { force: true, recursive: true }))
  const directory = join(tmp, 'site')
  await mkdir(directory)
  return directory
}

test('demo and browser bundle are served unchanged', async t => {
  const get = await preview(t)
  for (const [url, file] of [['/', '../demo/index.html'], ['/openvr.js?v=1', '../dist/openvr.js']]) {
    const response = await get(url)
    assert.equal(response.status, 200)
    assert.equal(await response.text(), await readFile(new URL(file, import.meta.url), 'utf8'))
  }
})

test('add a script to HTML responses without modifying source, including quoted selectors', async t => {
  const directory = await site(t)
  const file = join(directory, 'index.html')
  const html = '<BODY><main>⚙</main><script>const template="</body>"</script></BODY>'
  await writeFile(file, html)
  const get = await preview(t, { directory, selector: '[data-panel="a&b"] > #view' })
  const response = await get('/?a=1')
  const expected = html.replace('</BODY>',
    '<script defer src="/openvr.js" data-target="[data-panel=&quot;a&amp;b&quot;] &gt; #view"></script></BODY>')
  assert.equal(await response.text(), expected)
  assert.equal(await readFile(file, 'utf8'), html)
  const head = await get('/', { method: 'HEAD' })
  assert.equal(Number(head.headers.get('content-length')), Buffer.byteLength(expected))
  assert.equal(await head.text(), '')
})

test('nested static pages default to main, assets retain their content type and support seeking', async t => {
  const directory = await site(t)
  await mkdir(join(directory, 'sub page'))
  await writeFile(join(directory, 'sub page', 'index.html'), '<main>Hi</main>')
  await writeFile(join(directory, 'clip.mp4'), '0123456789')
  const get = await preview(t, { directory })
  const page = await get('/sub%20page?mode=1')
  assert.match(page.url, /sub%20page\/\?mode=1$/)
  assert.match(await page.text(), /<main>Hi<\/main><script .*data-target="main"/)
  const range = await get('/clip.mp4', { headers: { Range: 'bytes=2-4' } })
  assert.equal(range.status, 206)
  assert.equal(range.headers.get('content-type'), 'video/mp4')
  assert.equal(range.headers.get('content-range'), 'bytes 2-4/10')
  assert.equal(await range.text(), '234')
  assert.equal((await get('/clip.mp4', { headers: { Range: 'bytes=20-' } })).status, 416)
})

test('refuse malformed paths, dotfiles, traversal and symlinks outside the site', async t => {
  const directory = await site(t)
  await writeFile(join(directory, '.env'), 'private')
  await writeFile(join(directory, '..', 'secret'), 'private')
  await symlink(join(directory, '..', 'secret'), join(directory, 'index.html'))
  const get = await preview(t, { directory })
  for (const path of ['/', '/.env', '/%2e%2e%2fsecret', '/missing']) {
    assert.equal((await get(path)).status, 404, path)
  }
  assert.equal((await get('/%zz')).status, 400)
  assert.equal((await get('/', { method: 'POST' })).status, 405)
})

test('CLI explains how to start and rejects invalid ports', () => {
  const script = fileURLToPath(new URL('../scripts/serve.mjs', import.meta.url))
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', timeout: 5000 })
  assert.match(run('--help').stdout, /npm start -- <directory>/)
  const invalid = run('--port', '65536')
  assert.equal(invalid.status, 1)
  assert.match(invalid.stderr, /--port between 0 and 65535/)
})
