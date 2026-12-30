// Works out how light bounces around each cab and coach, using Blender's Cycles
// path tracer, and saves it as one small image per interior.
//   node scripts/trains-light.mjs <blender executable> [id,id...]
// Run it again after changing the shape of an interior. The game ignores an
// image that no longer matches and falls back to an even light.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const [blender, only] = process.argv.slice(2)
if (!blender) throw Error('Expected the path of a Blender executable')
const game = fileURLToPath(new URL('../games/trains/', import.meta.url)), out = game + 'assets/'
const page = `
import * as T from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { TRAINS, CARS } from './catalog.js'
import { buildCab } from './cabs.js'
import { buildCoach } from './coaches.js'
import { loadFonts } from './art.js'
const ready = loadFonts()
window.list = () => {
  const styles = [...new Set(Object.values(CARS).filter((c) => c.kind === 'coach').map((c) => c.style))]
  return [...TRAINS.map((t) => 'cab-' + t.id), ...styles.map((s) => 'coach-' + s)]
}
window.pack = async (id) => {
  await ready
  const train = TRAINS.find((t) => 'cab-' + t.id === id), colors = (train ?? TRAINS[0]).liveries[0]
  const room = train ? buildCab(train, colors) : buildCoach(Object.values(CARS).find((c) => 'coach-' + c.style === id), colors)
  const root = new T.Group(), M = new T.Matrix4()
  room.group.updateMatrixWorld(true)
  for (const m of room.layout.meshes) {
    const g = new T.BufferGeometry()
    for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, m.geometry.attributes[k].clone())
    g.setAttribute('uv1', m.geometry.attributes.uv1)
    // Only brightness matters: the three color channels carry three separate lights.
    const n = g.attributes.position.count, c = m.geometry.attributes.color, own = m.material.color ?? new T.Color(1, 1, 1), grey = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      const v = Math.min(0.82, Math.max(0.03, m.userData.decal ? 0.25 : 0.2126 * own.r * (c ? c.getX(i) : 1) + 0.7152 * own.g * (c ? c.getY(i) : 1) + 0.0722 * own.b * (c ? c.getZ(i) : 1)))
      grey.set([v, v, v], i * 3)
    }
    g.setAttribute('color', new T.BufferAttribute(grey, 3))
    g.applyMatrix4(m.matrixWorld)
    root.add(new T.Mesh(g, new T.MeshStandardMaterial({ vertexColors: true })))
  }
  const file = await new GLTFExporter().parseAsync(root, { binary: true })
  const bytes = new Uint8Array(file)
  let s = ''
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return { model: btoa(s), info: { hash: room.layout.hash, density: Math.round(room.layout.density), triangles: room.layout.triangles, patches: room.layout.patches, rects: room.layout.rects, lamps: room.lampPanels ?? [[...room.dome, 0.42, 0.13]], furnace: room.furnace?.at ?? null, openings: room.openings.map(([m, pts]) => {
    const b = new T.Box2().setFromPoints(pts.map((p) => new T.Vector2(...p))), c = b.getCenter(new T.Vector2()), q = b.getSize(new T.Vector2())
    return { at: new T.Vector3(c.x, c.y, -0.06).applyMatrix4(m).toArray(), x: new T.Vector3(1, 0, 0).transformDirection(m).toArray(), y: new T.Vector3(0, 1, 0).transformDirection(m).toArray(), size: [q.x, q.y] }
  }) } }
}
`
const js = (await build({
  stdin: { contents: page, resolveDir: game, loader: 'js' }, bundle: true, write: false, format: 'iife', target: 'es2022',
  loader: { '.webp': 'dataurl', '.woff2': 'dataurl', '.mp3': 'binary', '.bin': 'binary' },
})).outputFiles[0].text
const server = createServer((req, res) => (req.url === '/bake.js' ? res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(js) : res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><meta charset=utf-8><script src="/bake.js"></script>')))
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const work = await mkdtemp(join(tmpdir(), 'trains-light-'))
const browser = await chromium.launch(), jobs = [], twins = []
try {
  const p = await browser.newPage()
  p.on('console', (m) => m.type() === 'error' && console.log('  ', m.text().slice(0, 300)))
  p.on('pageerror', (e) => console.log('  ', e.stack.slice(0, 500)))
  p.setDefaultTimeout(0)
  await p.goto('http://127.0.0.1:' + server.address().port + '/')
  for (const id of (only ? only.split(',') : await p.evaluate(() => window.list()))) {
    const { model, info } = await p.evaluate((id) => window.pack(id), id)
    // Two coaches with the same furniture can share one image.
    const twin = jobs.find((j) => j.hash === info.hash)
    if (twin) {
      twins.push([id, twin.id])
      continue
    }
    await writeFile(join(work, id + '.glb'), Buffer.from(model, 'base64'))
    jobs.push({ id, ...info })
    console.log(id, JSON.stringify({ ...info, rects: undefined }).slice(0, 220))
  }
} finally {
  await browser.close()
  server.close()
}
await writeFile(join(work, 'jobs.json'), JSON.stringify(jobs))
try {
  const run = spawn(blender, ['-b', '--factory-startup', '--python-exit-code', '1', '-P', fileURLToPath(new URL('trains-light.py', import.meta.url)), '--', work, out], { stdio: ['ignore', 'pipe', 'inherit'] })
  run.stdout.on('data', (d) => String(d).split('\n').forEach((l) => l.startsWith('>>') && console.log(l)))
  const [code] = await once(run, 'close')
  if (code) throw Error('Blender stopped with code ' + code)
  const done = JSON.parse(await readFile(join(work, 'done.json'), 'utf8'))
  const known = JSON.parse(await readFile(out + 'light.json', 'utf8').catch(() => '{}'))
  for (const { id, hash } of jobs) known[id] = { hash, ...done[id] }
  for (const [id, as] of twins) known[id] = { ...known[as], as }
  await writeFile(out + 'light.json', JSON.stringify(known, null, 1) + '\n')
  const ids = Object.keys(known).sort(), name = (id) => id.replace(/\W/g, '_')
  await writeFile(game + 'bakes.js', '// Generated by scripts/trains-light.mjs. Light worked out ahead of time for each interior.\nimport info from \'./assets/light.json\'\n' + ids.filter((id) => !known[id].as).map((id) => `import ${name(id)} from './assets/light-${id}.webp'\n`).join('') + '\nexport const bakes = {\n' + ids.map((id) => `  '${id}': { ...info['${id}'], src: ${name(known[id].as ?? id)} },\n`).join('') + '}\n')
} finally {
  if (!process.env.KEEP) await rm(work, { recursive: true, force: true })
  else console.log('Kept ' + work)
}
