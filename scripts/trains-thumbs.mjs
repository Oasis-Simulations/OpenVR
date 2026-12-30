// Renders the small pictures used by the train and line pickers.
//   node scripts/trains-thumbs.mjs
import { once } from 'node:events'
import { writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { serveTrains } from './trains.mjs'

// Where each line is pictured: train, distance along it, hour and camera.
const SPOTS = {
  coast: { train: 'coastliner', s: 5480, hour: 'day', orbit: { yaw: 2.35, pitch: 0.12, far: 34, along: 24 } },
  highland: { train: 'northumbrian', s: 4600, hour: 'gold', orbit: { yaw: 2.3, pitch: 0.02, far: 46, along: 20 } },
  desert: { train: 'evolution', s: 5180, hour: 'gold', orbit: { yaw: 2.35, pitch: 0.06, far: 40, along: 24 } },
  express: { train: 'hayabusa', s: 15600, hour: 'day', orbit: { yaw: 2.3, pitch: 0.1, far: 32, along: 26 } },
  alpine: { train: 'taurus', s: 2500, hour: 'day', orbit: { yaw: 2.4, pitch: 0.02, far: 26, along: 18 } },
}
const game = fileURLToPath(new URL('../games/trains/', import.meta.url))
const page = `
import * as T from 'three'
import { loadFonts } from './art.js'
import { DEFAULTS, TRAINS, buildFor, liveryFor } from './catalog.js'
import { air } from './air.js'
import { Rolling } from './rolling.js'
import { Sky } from './sky.js'
import './film.js'
const r = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
r.toneMapping = T.CustomToneMapping
r.shadowMap.enabled = true
r.shadowMap.type = T.PCFShadowMap
const scene = new T.Scene(), sky = new Sky(r, scene)
sky.sun.span([[16, 3072, 1, 0.5]])
const save = async (w, h, q) => {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const x = c.getContext('2d')
  x.imageSmoothingQuality = 'high'
  x.drawImage(r.domElement, 0, 0, w, h)
  return c.toDataURL('image/webp', q)
}
window.ids = TRAINS.map((t) => t.id)
window.train = async (id) => {
  await loadFonts()
  const look = await sky.set('day', 'clear', { heading: 2.2, ground: [0.3, 0.3, 0.28] })
  scene.remove(sky.dome)
  const t = TRAINS.find((q) => q.id === id), roll = new Rolling(t, liveryFor(t, buildFor(DEFAULTS, t)), {}, 3)
  scene.add(roll.group)
  // The front points left. Every train is drawn to the same scale.
  roll.place((s, d, o) => Object.assign(o, { x: -s, y: 0, z: d, h: -Math.PI / 2, roll: 0, pitch: 0 }), 0, 0, 0)
  roll.group.updateMatrixWorld(true)
  roll.lights(0, false)
  const wide = 27, tall = 7.6, cam = new T.OrthographicCamera(-0.6, wide - 0.6, 5.6, -0.4, 1, 200)
  cam.top = -0.3 + (wide * 120) / 420
  cam.bottom = -0.3
  cam.position.set(0, 0, 60)
  cam.updateProjectionMatrix()
  sky.sun.follow(new T.Vector3(12, 1, 0), new T.Vector3(0, 0, 0.001), air.sun.value)
  r.toneMappingExposure = look.exposure * 0.55
  r.setClearColor(0, 0)
  r.setSize(1680, 480)
  r.render(scene, cam)
  r.render(scene, cam)
  roll.free()
  void tall
  return save(420, 120, 0.86)
}`
const { outputFiles } = await build({ stdin: { contents: page, resolveDir: game, loader: 'js' }, bundle: true, write: false, format: 'iife', target: 'es2022', loader: { '.webp': 'dataurl', '.woff2': 'dataurl', '.bin': 'binary' } })
const server = createServer((req, res) => (req.url === '/x.js' ? res.end(outputFiles[0].text) : res.setHeader('Content-Type', 'text/html').end('<!doctype html><meta charset="utf-8"><script src="x.js"></script>'))).listen(0, '127.0.0.1')
await once(server, 'listening')
const browser = await chromium.launch()
try {
  const p = await browser.newPage()
  p.setDefaultTimeout(0)
  p.on('pageerror', (e) => console.error(e))
  await p.goto('http://127.0.0.1:' + server.address().port + '/')
  const names = []
  for (const id of await p.evaluate(() => window.ids)) {
    const url = await p.evaluate((id) => window.train(id), id)
    await writeFile(game + 'assets/thumb-' + id + '.webp', Buffer.from(url.split(',')[1], 'base64'))
    names.push(id)
  }
  await p.close()
  // Line pictures come from the game itself, with a train on the best-known spot.
  const live = await serveTrains(0), q = await browser.newPage({ viewport: { width: 1564, height: 460 } })
  q.setDefaultTimeout(0)
  q.on('pageerror', (e) => console.error(e))
  await q.addInitScript(() => localStorage.setItem('openvr-mainline-1', JSON.stringify({ settings: { quality: 'high' } })))
  await q.goto('http://127.0.0.1:' + live.address().port + '/')
  await q.waitForSelector('#load', { state: 'hidden' })
  for (const [id, spot] of Object.entries(SPOTS)) {
    const url = await q.evaluate(async ({ id, train, s, hour, orbit }) => {
      const { app } = document.getElementById('view').game
      Object.assign(app.profile, { train, route: id, hour, weather: 'cloud' })
      app.profile.settings.hud = app.profile.settings.hints = false
      await app.loadRoute()
      app.drive()
      const v = app.service
      Object.assign(v, { s, phase: 'run', doors: 0, target: Math.max(1, v.stops.findIndex((k) => k.marker > s)) })
      v.dynamics.v = 18
      app.session.auto = true
      for (let i = 0; i < 600 && (!i || !app.world.ready); i++) app.world.update(v.s, 0.001, 60)
      app.setView('yard')
      Object.assign(app.orbit, orbit)
      app.fov = 38
      await new Promise((k) => setTimeout(k, 4000))
      app.draw()
      const c = document.createElement('canvas'), w = app.renderer.domElement
      Object.assign(c, { width: 782, height: 230 })
      const x = c.getContext('2d')
      x.imageSmoothingQuality = 'high'
      x.drawImage(w, 0, 0, 782, 230)
      return c.toDataURL('image/webp', 0.84)
    }, { id, ...spot })
    await writeFile(game + 'assets/thumb-route-' + id + '.webp', Buffer.from(url.split(',')[1], 'base64'))
    names.push('route-' + id)
  }
  live.close()
  const key = (n) => n.replace('-', '_')
  await writeFile(game + 'thumbs.js', '// Generated by scripts/trains-thumbs.mjs.\n' + names.map((n) => `import ${key(n)} from './assets/thumb-${n}.webp'\n`).join('') + 'export const art = {\n' + names.map((n) => `  '${n}': ${key(n)},\n`).join('') + '}\n')
  console.log('Wrote ' + names.length + ' pictures')
} finally {
  await browser.close()
  server.close()
}
