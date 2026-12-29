// Exercise the dashboard's real packer and upload service in Chromium with
// production script restrictions and no external network access.
import assert from 'node:assert/strict'
import { readFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { build } from 'esbuild'
import { fixture, game, origin } from './project-fixture.mjs'
import { uploadGame } from '../cli/upload.mjs'

const { account, projects } = await fixture()
const a = await account('a')
const script = await build({
  stdin: { resolveDir:process.cwd(), contents:`
    import { uploadScreen } from './library/upload.js'
    const request = async body => {
      const res = await fetch('/api/projects', body ? { method:'POST', body:JSON.stringify(body), headers:{ 'content-type':'application/json' } } : {})
      const data = await res.json()
      if (!res.ok) throw Object.assign(new Error(data.error), data)
      return data
    }
    const root = document.querySelector('#workspace')
    const data = await request()
    const signal = new AbortController().signal
    const project = data.projects.find(p => p.id === new URLSearchParams(location.search).get('game'))
    uploadScreen({root,request,account:{id:'${a.id}',handle:'dev'},data,project,signal,navigate: page => location.hash=page})
    document.querySelector('dialog').showModal()
  ` },
  bundle:true, write:false, format:'esm',
})
const css = (await Promise.all(['style','creator','upload'].map(name => readFile('library/' + name + '.css','utf8')))).join('\n')
const config = JSON.parse(await readFile('library/vercel.json','utf8'))
const headers = Object.fromEntries(config.headers.find(rule => rule.source === '/(.*)').headers.map(({key,value}) => [key,value]))
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport:{width:1200,height:920} })
  const errors = []
  page.setDefaultTimeout(5500)
  page.on('pageerror', error => errors.push(error.message))
  await page.context().grantPermissions(['clipboard-read','clipboard-write'])
  await page.context().addCookies([{ name:a.cookie.split('=')[0], value:a.cookie.split('=')[1], url:origin }])
  await page.route('**/*', async route => {
    const r = route.request()
    const path = new URL(r.url()).pathname
    if (path === '/') return route.fulfill({ headers, contentType:'text/html',body:`<!doctype html><link rel="stylesheet" href="/a.css"><dialog id="creator"><div class="inner"><h2 id="creator-heading">Upload or build a game</h2><div id="workspace"></div></div></dialog><script type="module" src="/run.js"></script>` })
    if (path === '/run.js') return route.fulfill({ contentType:'text/javascript', body:script.outputFiles[0].text })
    if (path === '/a.css') return route.fulfill({ contentType:'text/css', body:css })
    if (path === '/assets/space-grotesk.woff2') return route.fulfill({ contentType:'font/woff2', body:await readFile('library/assets/space-grotesk.woff2') })
    if (path === '/assets/inter.woff2') return route.fulfill({ contentType:'font/woff2', body:await readFile('library/assets/inter.woff2') })
    if (path !== '/api/projects') return route.abort()
    const response = await projects(new Request(r.url(),{ headers: await r.allHeaders(), method:r.method(), body:r.postDataBuffer() }))
    await route.fulfill({ status:response.status,headers:Object.fromEntries(response.headers),body:await response.text() })
  })
  const click = name => page.getByRole('button',{ name,exact:true }).click()
  const prompt = async () => {
    await click('Copy prompt')
    return page.evaluate(() => navigator.clipboard.readText())
  }
  const command = async text => {
    await click('Copy ' + text)
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), text)
  }
  const handoff = (text, privately) => {
    for (const part of [
      'https://openvr.dev/agents.md', 'npm i -g https://openvr.dev/cli.tgz', 'openvr skills show',
      'don’t ask again for those steps', 'Still ask before you delete anything', 'Never approve it yourself', '@dev',
      'openvr games', 'openvr limits', 'private preview', 'confirm them and that I have the rights',
      ...(privately ? ['openvr login --scope deploy --json', 'Stop there and don’t publish'] :
        ['openvr login --scope publish --json', 'openvr media', '--visibility public', 'Anyone with the link (unlisted)', 'Only me (private)', 'permanent link']),
    ]) assert(text.includes(part), 'Missing from agent prompt: ' + part)
    assert.doesNotMatch(text, privately ? /--scope (?:full|publish)|--visibility/ : /--scope full/)
  }
  await page.goto(origin,{waitUntil:'commit'})
  const deploy = await prompt()
  assert.match(deploy, /Take the game in this folder and publish it on OpenVR/)
  assert.match(deploy, /use --new for a new one/)
  handoff(deploy)
  await command('openvr login --scope publish')
  await command('openvr publish --visibility public')
  await page.getByText('Upload and publish your games, change who can play them').waitFor()
  await page.getByText('Delete games or releases, change who can edit a game').waitFor()
  await page.getByLabel('After the checks pass').selectOption('Keep it private and stop')
  handoff(await prompt(), true)
  await command('openvr login --scope deploy')
  assert.equal(await page.getByText('openvr publish --visibility').count(), 0)
  await page.getByLabel('After the checks pass').selectOption('Publish the game')
  await command('openvr deploy . --no-build --account dev --new')
  await page.getByText(/MCP can’t publish.*Anyone with the link.*30 minutes/).waitFor()
  await page.getByText(/0 B of 12 GiB stored/).waitFor()
  for (const width of [1200,768,390,320]) {
    await page.setViewportSize({ width,height:800 })
    assert(await page.locator('#creator').evaluate(el => el.clientWidth >= el.scrollWidth), 'horizontal overflow at ' + width)
    if (process.env.OPENVR_UPLOAD_SHOT && [1200,390].includes(width)) {
      await page.locator('#creator').evaluate(el => { el.scrollTop = 0 })
      await page.screenshot({ path: process.env.OPENVR_UPLOAD_SHOT + '-' + width + '.png' })
    }
  }
  await click('Build')
  const buildGame = await prompt()
  assert.match(buildGame, /ask for my game idea/)
  handoff(buildGame)
  const project = await a.create()
  const deployed = await uploadGame({project,zip:new Blob([game()]),fetch:(url,init)=>projects(new Request(origin+url,{
    ...init,headers:{...init.headers,origin,cookie:a.cookie},
  }))})
  const tracked = page.getByRole('link',{ name:'Track deployment' })
  await tracked.waitFor()
  assert.equal(await tracked.getAttribute('href'),'#deployment/'+deployed.deployment.id)
  await click('Upload')
  await click('Choose files')
  await page.getByText(/4 GiB zipped.*5 GiB unpacked.*25,000 files.*1 GiB per file.*12 releases and 12 GiB/).waitFor()
  await page.getByText(/12 GiB total across all games.*original ZIPs.*uploader.*16 GiB per day/).waitFor()
  await page.getByText(/retry an interrupted upload, choose the same build/).waitFor()
  // The same offer sits under the file picker.
  await page.getByRole('heading', { name: 'Or let your agent do it' }).waitFor()
  await click('Copy prompt to publish a game')
  handoff(await page.evaluate(() => navigator.clipboard.readText()))
  await page.getByText('Ask an agent to prepare your files').click()
  assert.match(await prompt(), /do not deploy, sign in, send an MCP draft or publish/)
  const chooser = page.getByLabel('Choose a .zip')
  await chooser.setInputFiles({name:'bad.zip',mimeType:'application/zip',buffer:Buffer.from('invalid')})
  await page.getByRole('checkbox').check()
  await click('Upload privately')
  await page.getByText(/Could not read the ZIP/).waitFor()
  assert.equal((await a.read()).projects.length,1)
  const selectedZIP = Buffer.from(game())
  await chooser.setInputFiles({name:'demo.zip',mimeType:'application/zip',buffer:selectedZIP})
  await page.getByText(/OpenVR stores this original ZIP.*privately.*storage limit/).waitFor()
  assert(await page.getByRole('button',{name:'Upload privately'}).isDisabled())
  await page.getByRole('checkbox').check()
  await click('Upload privately')
  await page.waitForURL(/#deployment\//)
  const updated = await a.read()
  assert.equal(updated.projects.length,2)
  const p = updated.projects.find(p => p.id !== project.id)
  assert.equal(p.deployments[0].stage,'ready')
  assert.equal(p.versions[0].archiveBytes,selectedZIP.length)
  assert.equal(p.active,null)
  await page.goto(origin + '?game=' + p.id, {waitUntil:'commit'})
  const update = await prompt()
  handoff(update)
  assert.match(update, /^Take the game in this folder and publish it on OpenVR/, 'a game that isn’t live yet is published, not updated')
  const link = 'openvr link ' + p.id + ' --account dev'
  assert(update.includes(link))
  assert.doesNotMatch(update, /--new/)
  await command(link)
  await command('openvr deploy . --no-build --account dev --game ' + p.id)
  assert(await page.locator('#creator').evaluate(el => el.clientWidth >= el.scrollWidth), 'update commands overflow on mobile')
  const dir = await mkdtemp(join(tmpdir(), 'openvr-export-'))
  try {
    await writeFile(join(dir,'index.html'),'<title>Folder</title><script src="./main.js"></script>')
    await writeFile(join(dir,'main.js'),'let frame = 0')
    await page.goto(origin, {waitUntil:'commit'})
    await click('Choose files')
    await page.getByLabel('Choose folder').setInputFiles(dir)
    await page.getByRole('checkbox').waitFor()
    assert.equal(await page.getByText(/OpenVR stores this original ZIP/).count(),0)
    await page.getByRole('checkbox').check()
    await click('Upload privately')
    await page.waitForURL(/#deployment\//)
    assert.equal((await a.read()).projects.find(p => p.title === 'Folder').deployments[0].review,'passed')
  } finally { await rm(dir, { recursive:true, force:true }) }

  await page.goto(origin, {waitUntil:'commit'})
  await page.locator('.up-screen').evaluate(root => {
    const transfer = new DataTransfer()
    transfer.items.add(new File([''],'export'))
    const file = (name, text) => ({ name, isFile:true, file: done => done(new File([text],name)) })
    const folder = (name, batches) => ({
      name, isDirectory:true, createReader: () => ({ readEntries: done => done(batches.shift() || []) }),
    })
    const entry = folder('export', [
      [file('index.html', '<title>Drag</title><script src="./assets/main.js"></script>')],
      [folder('assets', [[file('main.js', 'let x=2')]])],
    ])
    Object.defineProperty(transfer, 'items', { value: [{ kind: 'file', webkitGetAsEntry: () => entry }] })
    root.dispatchEvent(new DragEvent('drop', {bubbles:true, cancelable:true, dataTransfer:transfer}))
  })
  await page.getByRole('checkbox').check()
  await click('Upload privately')
  await page.waitForURL(/#deployment\//)
  assert.equal((await a.read()).projects.find(p => p.title === 'Drag').deployments[0].review,'passed')
  assert.deepEqual(errors,[])
  console.log('Upload tabs, clipboard, waiting for real uploads, retry, ZIP, folder, directory drag and mobile layouts passed.')
} finally { await browser.close() }
