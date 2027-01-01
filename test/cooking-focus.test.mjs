import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { Box3, Group, PerspectiveCamera, Raycaster, Vector3 } from 'three'
import { controls } from '../games/cooking/controls.js'
import { RIM_HEIGHT, rimPoint } from '../games/cooking/eggs.js'
import { Kitchen } from '../games/cooking/game.js'
import { desktopInput } from '../games/cooking/inputs.js'
import { COUNTER, stations } from '../games/cooking/layout.js'
import { RECIPES } from '../games/cooking/recipes.js'
import { cutPoint, positionOf, targets } from '../games/cooking/targets.js'

// Use the production grips, camera projections and batched meshes. The
// canvas labels and baked maps don't contribute to the picking geometry.
const { outputFiles } = await build({
  stdin: {
    contents: `
      export { presentation } from './presentation.js'
      export { makeModel } from './scene.js'
      import { textures } from './geometry.js'
      import { Texture } from 'three'
      textures.shadow = new Texture()
    `,
    resolveDir: fileURLToPath(new URL('../games/cooking/', import.meta.url)),
  },
  loader: { '.webp': 'empty', '.bin': 'empty' },
  banner: {
    js: 'const document = { createElement: () => ({ getContext: () => ({ fillText() {}, fillRect() {} }) }) }',
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
})
const { presentation, makeModel } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)

function setup(t, lesson, width, height, pointerType) {
  const canvas = Object.assign(new EventTarget(), {
    clientWidth: width,
    clientHeight: height,
    classList: { add() {}, remove() {} },
    style: {},
    focus() {},
    setPointerCapture() {},
  })
  const stick = Object.assign(new EventTarget(), { firstElementChild: { style: {} } })
  const ticket = { getBoundingClientRect: () => ({ right: 0, bottom: 0 }) }
  const previous = { window: globalThis.window, document: globalThis.document }
  globalThis.window = new EventTarget()
  const blink = { style: {} }
  globalThis.document = { getElementById: (id) => ({ stick, ticket, blink })[id] }
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[name]
      else globalThis[name] = value
    }
  })
  let ms = 1000
  t.mock.method(performance, 'now', () => ms)
  const g = new Kitchen(
    { motion: false },
    RECIPES.findIndex((r) => r.id === lesson),
  )
  const volumes = targets(g)
  const app = controls(g, volumes, { unlock() {}, voice() {} })
  const camera = new PerspectiveCamera(63, width / height, 0.022, 42)
  const pose = { ...stations.prep }
  const items = { knife: makeModel('knife'), whisk: makeModel('whisk'), mix: makeModel('mix') }
  const view = {
    camera,
    pose,
    items,
    root: new Group(),
    renderer: { domElement: canvas, xr: { isPresenting: false }, shadowMap: {} },
    controls: {
      doors: { fridge: new Group(), oven: new Group(), drawer: new Group() },
      knobs: { left: new Group(), right: new Group() },
      stove: { temperature() {}, countdown() {}, knob: new Group(), warmth: {}, glow: {} },
      water: new Group(),
      bell: new Group(),
      stock: {},
      display() {},
    },
    updateCamera() {
      camera.position.set(pose.x, pose.eye, pose.z)
      camera.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ')
      camera.updateMatrixWorld()
    },
  }
  const visuals = presentation(view, g, volumes)
  const input = (app.input = desktopInput(app, view, g, volumes, visuals))
  function frame() {
    ms += 1000 / 60
    input.frame(1 / 60)
    visuals.render(ms / 1000, 1 / 60, input.active()?.id)
  }
  function go(station, target) {
    if (station) input.go(station, target)
    else app.help()
    frame()
    frame()
  }
  function until(ready) {
    for (let i = 0; i < 240 && !ready(g); i++) {
      const guide = g.guide()
      if (guide.wait) g.hurry = true
      else assert.ok(g.use(guide.target), guide.text)
      g.tick(0.28)
    }
    assert.ok(ready(g), g.guide().text)
    volumes.refresh()
    frame()
  }
  function pin(id) {
    const p = input.project(volumes.get(id))
    assert.ok(p?.visible, id)
    return [Math.round(p.x), Math.round(p.y)]
  }
  function screen(world) {
    const p = new Vector3().copy(world).project(camera)
    return [Math.round(((p.x + 1) * width) / 2), Math.round(((1 - p.y) * height) / 2)]
  }
  const local = (id, p) => screen(items[id].localToWorld(new Vector3().copy(p)))
  function cast([x, y]) {
    const rc = new Raycaster()
    rc.setFromCamera({ x: (2 * x) / width - 1, y: 1 - (2 * y) / height }, camera)
    return rc
  }
  const behind = (p) => volumes.raycast(cast(p).ray)?.id
  function meshHit(id, p) {
    const obj = items[id]
    obj.updateWorldMatrix(true, true)
    const hit = cast(p).intersectObject(obj)[0]
    assert.ok(hit, 'expected visible ' + id + ' at ' + p)
    return obj.worldToLocal(hit.point)
  }
  function pointer(type, [clientX, clientY], pointerId = 1) {
    ms += 12
    canvas.dispatchEvent(
      Object.assign(new Event('pointer' + type), {
        clientX,
        clientY,
        pointerId,
        pointerType,
        button: 0,
      }),
    )
  }
  function tap(p, expected) {
    if (pointerType === 'mouse' && expected) {
      pointer('move', p)
      frame()
      assert.equal(input.active()?.id, expected)
    }
    pointer('down', p)
    if (expected) assert.equal(input.active()?.id, expected)
    pointer('up', p)
    frame()
  }
  function drag(from, to) {
    pointer('down', from)
    for (let i = 1; i <= 8; i++) {
      pointer(
        'move',
        from.map((v, j) => v + ((to[j] - v) * i) / 8),
      )
      frame()
    }
    pointer('up', to)
    frame()
  }
  go('prep')
  return {
    g,
    app,
    input,
    items,
    visuals,
    volumes,
    pose,
    go,
    frame,
    until,
    pin,
    screen,
    local,
    behind,
    meshHit,
    pointer,
    tap,
    drag,
  }
}

for (const config of [
  [320, 568, 'touch'],
  [568, 320, 'touch'],
  [1440, 900, 'mouse'],
]) {
  const [width, height, pointerType] = config
  const size = `${width}×${height} ${pointerType}`
  test(size + ' closes the fridge through a supported bowl and still requires real rim contact', (t) => {
    const { g, app, input, go, until, pin, local, pointer, tap } = setup(t, 'eggs', ...config)
    until((game) => game.guide().target === 'eggs')
    app.command('return')
    go('prep', 'mix')
    tap(pin('mix'))
    go()
    tap(pin('eggs'))
    go()
    assert.deepEqual(g.hands, ['eggs', 'mix'])
    assert.equal(input.active().id, 'fridge')
    const fridge = pin('fridge')
    g.assist = false
    pointer('down', fridge)
    assert.equal(input.active()?.id, 'mix')
    pointer('cancel', fridge)
    g.assist = true
    tap(fridge, 'fridge')
    assert.equal(g.open.fridge, false)
    assert.equal(g.cook.cracked, 0)
    tap(local('mix', { x: 0, y: RIM_HEIGHT, z: 0 }))
    assert.equal(g.cook.cracked, 0)
    for (const angle of [0, Math.PI / 2, Math.PI]) {
      const rim = rimPoint(angle)
      tap(local('mix', rim))
      const crack = g.events.findLast((e) => e.type === 'crack')
      assert.ok(crack?.physical)
      assert.ok(new Vector3().copy(crack.crackPoint).distanceTo(rim) < 0.006)
    }
    assert.equal(g.cook.cracked, 3)
  })

  test(size + ' grabs the wire tip above the spoon, stirs, then turns on the marked burner', (t) => {
    const { g, app, input, go, until, pin, screen, local, meshHit, behind, pointer, tap, drag } = setup(
      t,
      'eggs',
      ...config,
    )
    until((game) => game.guide().target === 'whisk')
    app.command('return')
    go('prep', 'mix')
    tap(pin('mix'))
    go()
    const tip = local('whisk', { x: 0, y: 0.182, z: 0 })
    assert.equal(behind(tip), 'spoon')
    assert.ok(meshHit('whisk', tip).y > 0.16)
    // Part of the wooden shaft is visible through the gap beside the tip.
    const spare = screen({ x: 0.958, y: 1.212, z: -0.24 })
    pointer('down', spare)
    assert.equal(input.active()?.id, 'spoon')
    pointer('cancel', spare)
    g.assist = false
    pointer('down', tip)
    assert.equal(input.active()?.id, 'whisk')
    pointer('cancel', tip)
    g.assist = true
    tap(tip, 'whisk')
    assert.deepEqual(g.hands, ['whisk', 'mix'])
    const bowl = (x) => local('mix', { x, y: 0.063, z: 0 })
    tap(bowl(0))
    assert.equal(g.cook.whisk, 0)
    for (let i = 1; i <= 5; i++) {
      drag(bowl(-0.064), bowl(0.064))
      assert.equal(g.cook.whisk, i)
    }
    go()
    assert.equal(g.guide().target, 'left')
    const burner = pin('left')
    if (pointerType === 'touch') {
      // A second finger changes this into a direct twist of the bowl.
      const [x, y] = burner
      pointer('down', burner)
      pointer('down', [x, y + 26], 2)
      pointer('move', [x - 26, y], 2)
      pointer('up', [x - 26, y], 2)
      pointer('up', burner)
      assert.ok(Math.abs(g.items.mix.yaw + Math.PI / 2) < 1e-6)
      assert.equal(g.cook.heat.left, 0)
    }
    tap(burner, 'left')
    assert.equal(g.cook.heat.left, 1)
    assert.deepEqual(g.hands, ['whisk', 'mix'])
    assert.equal(g.cook.whisk, 5)
  })

  for (const id of ['knife', 'butter']) {
    test(size + ' recovers the loose ' + id + ' behind the faucet only with guidance', (t) => {
      const tool = id === 'knife'
      const { g, app, input, volumes, pose, go, frame, until, pin, screen, pointer, behind, tap } = setup(
        t,
        tool ? 'caprese' : 'eggs',
        ...config,
      )
      until((game) => game.guide().target === id)
      assert.ok(app.use(id))
      if (g.open.fridge) assert.ok(app.use('fridge'))
      const point = { x: tool ? -1.3 : -1.26, y: COUNTER, z: tool ? -0.5 : -0.46 }
      go('prep')
      const drop = screen(point)
      // The rear ledge is off screen in portrait. Use an exact world
      // position for the small pat of butter, including on wide screens.
      if (tool && drop[0] >= 0) {
        assert.equal(behind(drop), 'surface')
        tap(drop)
      } else assert.ok(app.use('surface', 0, { point, blocked: volumes.blocked }))
      go()
      assert.equal(g.loc(id), 'loose')
      if (!tool) {
        // Back up until the faucet is reachable but the butter isn't.
        pose.z = 1.7
        frame()
        const far = pin(id)
        assert.ok(input.project(volumes.get(id)).distance > 2.17)
        pointer('down', far)
        assert.equal(input.active()?.id, 'tap')
        pointer('cancel', far)
        go()
      }
      assert.equal(input.active().id, id)
      const dot = pin(id)
      assert.equal(behind(dot), 'tap')
      const faucet = tool ? pin('tap') : screen({ x: -1.1, y: 1.255, z: -0.066 })
      pointer('down', faucet)
      assert.equal(input.active()?.id, 'tap')
      pointer('cancel', faucet)
      g.assist = false
      pointer('down', dot)
      assert.equal(input.active()?.id, 'tap')
      pointer('cancel', dot)
      g.assist = true
      tap(dot, id)
      assert.equal(g.hands[0], id)
      assert.equal(g.washing, 0)
    })
  }

  test(size + ' carries the held knife across marble without turning or cutting', (t) => {
    const { g, pose, pin, local, screen, meshHit, behind, tap, drag } = setup(t, 'caprese', ...config)
    const landing = screen({ x: 0.025, y: COUNTER, z: 0.481 })
    for (const [z, assist] of [
      [0, true],
      [0.045, false],
    ]) {
      g.assist = assist
      tap(pin('knife'))
      const grip = local('knife', { x: 0, y: 0, z })
      if (z === 0) assert.equal(behind(grip), 'surface')
      assert.equal(behind(landing), 'surface')
      meshHit('knife', grip)
      drag(grip, landing)
      assert.equal(g.loc('knife'), 'loose')
      assert.equal(pose.yaw, stations.prep.yaw)
      assert.equal(pose.pitch, stations.prep.pitch)
    }
    assert.ok(!g.events.some((e) => e.type === 'cut'))
  })

  test(size + ' turns a supported bowl with one finger, leaving the counter and camera alone', (t) => {
    const { g, pose, frame, local, pointer } = setup(t, 'eggs', ...config)
    assert.ok(g.use('mix'))
    assert.ok(g.moveVessel(0))
    frame()
    const arc = Array.from({ length: 13 }, (_, i) => local('mix', rimPoint((i * Math.PI) / 36)))
    const at = (i) => arc[i]
    const start = at(0)
    const yaw = pose.yaw
    const pitch = pose.pitch
    pointer('down', start)
    for (let i = 1; i <= 12; i++) {
      pointer('move', at(i))
      frame()
    }
    pointer('up', at(12))
    frame()
    assert.deepEqual(g.hands, [null, 'mix'])
    assert.ok(Math.abs(g.items.mix.yaw + Math.PI / 3) < 0.08, String(g.items.mix.yaw))
    assert.equal(pose.yaw, yaw)
    assert.equal(pose.pitch, pitch)
    assert.equal(g.open.drawer, false)
  })

  for (const supported of [false, true]) {
    test(size + ' aims both Caprese slices on a ' + (supported ? 'held' : 'resting') + ' plate', (t) => {
      const { g, app, go, until, pin, local, meshHit, tap } = setup(t, 'caprese', ...config)
      until((game) => game.guide().step === 2)
      app.command('return')
      if (supported) {
        assert.ok(app.use('plate'))
        g.turn('plate', 0.41)
      }
      const plate = g.cook.plate
      const dir = supported ? -1 : 1
      for (const [i, id] of ['tomato', 'mozzarella'].entries()) {
        go()
        tap(pin(id))
        assert.equal(g.hands[0], id)
        if (supported) go('prep', 'whisk')
        else go('prep', width < height ? 'plate' : undefined)
        const angle = (5 * Math.PI) / 6 + (i * dir * Math.PI) / 4
        const point = local('plate', { x: 0.069 * Math.sin(angle), y: 0.016, z: 0.069 * Math.cos(angle) })
        const hit = meshHit('plate', point)
        tap(point, 'plate')
        assert.equal(plate.sequence[i], id)
        if (!i) assert.ok(Math.abs(plate.angle - Math.atan2(hit.x, hit.z)) < 1e-5)
        else assert.equal(plate.dir, dir)
      }
    })
  }
}

test('a sideways drag on wood beside the blade pans, while a downstroke through food cuts', (t) => {
  const { g, pose, go, until, pin, screen, tap, drag } = setup(t, 'caprese', 360, 640, 'touch')
  until((game) => game.guide().target === 'knife')
  const [kx, ky] = pin('knife')
  drag([kx, ky], [kx + 13, ky + 4])
  drag([260, 415], [160, 415])
  assert.ok(Math.abs(pose.yaw) > 0.15)
  assert.equal(g.hands[0], 'knife')
  go('prep')
  const [x, y] = screen(cutPoint(g, 'tomato'))
  tap([x, y])
  assert.equal(g.items.tomato.cuts, 0)
  drag([x, y], [x, y + 38])
  assert.equal(g.items.tomato.cuts, 1)
  assert.equal(pose.yaw, stations.prep.yaw)
})

test('a short stroke on the curved shoulder of a turned tomato reaches the last cut', (t) => {
  const { g, go, until, pin, tap, screen, meshHit, drag, frame } = setup(t, 'caprese', 390, 844, 'touch')
  until((game) => game.guide().target === 'knife')
  go('prep')
  g.turn('tomato', (-2 * Math.PI) / 3)
  frame()
  tap(pin('knife'))
  for (const [n, dy] of [7, 0, 8].entries()) {
    const [x, y] = screen(cutPoint(g, 'tomato'))
    const p = [x, y + dy]
    const hit = meshHit('tomato', p)
    if (n === 2) assert.ok(Math.abs(hit.x - 0.044) < 0.002)
    drag(p, [p[0], p[1] + 38])
    assert.equal(g.items.tomato.cuts, n + 1)
  }
})

for (const steps of [1, 8]) {
  test('continuous strokes re-aim as the chive guides recede, ' + steps + ' samples', (t) => {
    const { g, go, until, pin, tap, screen, pointer, frame } = setup(t, 'eggs', 390, 844, 'touch')
    until((game) => game.guide().target === 'knife')
    go('prep')
    g.turn('chives', Math.PI / 2)
    frame()
    tap(pin('knife'))
    let previous
    function sweep(to) {
      if (!previous) pointer('down', to)
      else
        for (let i = 1; i <= steps; i++) {
          pointer(
            'move',
            to.map((c, j) => previous[j] + ((c - previous[j]) * i) / steps),
          )
          frame()
        }
      previous = to
    }
    for (let n = 1; n <= 5; n++) {
      const p = screen(cutPoint(g, 'chives'))
      sweep(p)
      sweep([p[0], p[1] + 38])
      assert.equal(g.items.chives.cuts, n)
    }
    pointer('up', previous)
    assert.equal(g.faults.cut, undefined)
  })
}

test('touching the displayed overlap on a distant, turned plate follows the preview', (t) => {
  const { g, app, go, until, pose, tap, local, frame, pointer, visuals } = setup(
    t,
    'caprese',
    844,
    390,
    'touch',
  )
  until((game) => game.guide().step === 2)
  app.command('return')
  go('prep')
  pose.z = 1.805
  frame()
  tap(local('tomato', { x: 0, y: 0.03, z: 0 }))
  g.turn('plate', -Math.PI / 3)
  frame()
  tap(local('plate', { x: 0, y: 0.016, z: 0.069 }))
  tap(local('mozzarella', { x: 0, y: 0.03, z: 0 }))
  const pad = visuals.placements[0]
  const [x, y] = local('plate', { ...pad.offset, y: pad.lift })
  pointer('down', [x, y])
  pointer('move', [x, y + 1])
  frame()
  pointer('up', [x, y + 1])
  const plate = g.cook.plate
  const { shift, radius } = plate.layout[1]
  const angle = plate.angle + plate.dir * (Math.PI / 4 + shift)
  const gap = Math.hypot(Math.sin(angle) * radius - pad.offset.x, Math.cos(angle) * radius - pad.offset.z)
  assert.ok(gap < 0.008, 'missed the displayed landing by ' + Math.round(gap * 1000) + ' mm')
})

for (const [width, height] of [
  [360, 640],
  [844, 390],
  [1440, 900],
]) {
  for (const vessel of ['mix', 'plate']) {
    test(
      'looking down while leaning over the board keeps the supported ' +
        vessel +
        ' above the wood at ' +
        width,
      (t) => {
        const { g, app, frame, items, pose } = setup(t, 'eggs', width, height, 'touch')
        assert.ok(app.use(vessel))
        assert.ok(g.moveVessel(0))
        assert.ok(app.use('whisk'))
        for (const pitch of [-0.4, -0.9, -1.1, -1.45]) {
          Object.assign(pose, { z: 0.745, pitch })
          frame()
          const box = new Box3().setFromObject(items[vessel], true)
          assert.ok(box.min.y >= COUNTER + 0.044, 'bottom reached ' + box.min.y)
        }
      },
    )
  }
}

for (const cooked of [false, true]) {
  test(
    'a ' + (cooked ? 'seared' : 'raw') + ' steak stays between both jaws and above the surface on pickup',
    (t) => {
      const { g, go, frame, tap, pin, pointer, app, until, input, volumes, items } = setup(
        t,
        'steak',
        844,
        390,
        'touch',
      )
      const source = cooked ? 'pan' : 'rest'
      until(
        (game) =>
          game.guide().with === 'tongs' &&
          game.guide().target === source &&
          ['Scoop', 'Lift'].includes(game.guide().verb),
      )
      app.command('return')
      go(g.stationOf('tongs'), 'tongs')
      tap(pin('tongs'))
      go(g.stationOf(source), source)
      const p = pin(source)
      const r = input.project(volumes.get(source)).radius
      pointer('down', p)
      pointer('move', [p[0], p[1] + r * 0.7])
      frame()
      assert.equal(g.load.tongs, cooked ? 'steak' : 'raw')
      items.tongs.updateWorldMatrix(true, true)
      const b = new Box3().setFromObject(items.tongs.children[1], true)
      const height = b.max.y - b.min.y
      assert.ok(height < 0.08, 'scooped meat must not turn on its end')
      assert.ok(b.min.y >= positionOf(g, source).y, 'food under the pan or tray')
      pointer('up', [p[0], p[1] + r * 0.7])
    },
  )
}

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [667, 375],
  [844, 390],
  [1440, 900],
  [1920, 1080],
]) {
  test('Prep shortcut frames every edge of the bowl while carrying eggs at ' + width, (t) => {
    const { g, app, go, until, local, tap, pose, frame } = setup(t, 'eggs', width, height, 'touch')
    until((game) => game.guide().target === 'eggs')
    assert.ok(app.use('eggs'))
    assert.ok(app.use('fridge'))
    go('prep')
    if (width / height >= 1.77) assert.equal(pose.yaw, stations.prep.yaw)
    for (let i = 0; i < 72; i++) {
      const [x, y] = local('mix', rimPoint((i * Math.PI) / 36))
      assert.ok(x >= 4 && x <= width - 4 && y > 0 && y < height, 'rim outside view at ' + [x, y])
    }
    for (const angle of [-Math.PI * 0.25, Math.PI, 0]) {
      tap(local('mix', rimPoint(angle)))
      frame()
    }
    assert.equal(g.cook.cracked, 3)
  })
}

test('the lower shoulder on an onion is valid contact, even on the far side of the guide', (t) => {
  const { g, go, until, pin, tap, screen, meshHit, frame, drag } = setup(t, 'soup', 390, 844, 'touch')
  until((game) => game.guide().target === 'knife' && game.loc('onion') === 'board')
  go('prep')
  g.turn('onion', Math.PI)
  frame()
  tap(pin('knife'))
  for (let i = 1; i <= 4; i++) {
    const [x, y] = screen(cutPoint(g, 'onion'))
    const p = [x, y + (i === 4 ? 20 : 0)]
    if (i === 4) assert.ok(Math.abs(meshHit('onion', p).x - 0.042) < 0.01)
    drag(p, [x, p[1] + 38])
    assert.equal(g.items.onion.cuts, i)
  }
})

test('a loaded tool eases out of the pan when the finger lifts, with no drift while paused', (t) => {
  const { g, app, go, pin, until, frame, items, visuals, pointer, tap, volumes, input } = setup(
    t,
    'steak',
    844,
    390,
    'touch',
  )
  until(
    (game) => game.guide().target === 'pan' && game.guide().with === 'tongs' && game.guide().verb === 'Lift',
  )
  app.command('return')
  go('stove', 'tongs')
  tap(pin('tongs'))
  go('stove', 'pan')
  g.motion = true
  const source = pin('pan')
  const radius = input.project(volumes.get('pan')).radius
  const at = [source[0], source[1] + radius * 0.7]
  pointer('down', source)
  pointer('move', at)
  frame()
  assert.equal(g.load.tongs, 'steak')
  const steak = items.tongs.children[1]
  const height = () => {
    items.tongs.updateWorldMatrix(true, true)
    return new Box3().setFromObject(steak, true).min.y
  }
  const before = height()
  const pickup = items.tongs.position.clone()
  pointer('up', at)
  frame()
  assert.ok(height() > before, 'clear the skillet on release')
  assert.ok(pickup.distanceTo(items.tongs.position) < 0.08, 'no abrupt jump')
  g.menu = 'pause'
  const frozen = items.tongs.position.clone()
  for (let k = 0; k < 16; k++) frame()
  assert.ok(frozen.distanceTo(items.tongs.position) < 1e-6)
  g.menu = ''
  for (let k = 0; k < 18; k++) {
    frame()
    assert.ok(height() >= before - 0.003)
  }
  assert.ok(items.tongs.position.distanceTo(pickup) > 0.18)
  assert.equal(visuals.gestures[0], null)
})

test('motion follows the pickup, yields immediately to a gesture, and stops on a station jump', (t) => {
  const { g, frame, items, visuals, app, go } = setup(t, 'caprese', 1280, 800, 'mouse')
  const knife = items.knife
  const start = knife.position.clone()
  g.motion = true
  g.events.length = 0
  assert.ok(app.use('knife'))
  for (const event of g.events) visuals.action(event)
  frame()
  assert.ok(knife.position.distanceTo(start) < 0.08)
  assert.ok(knife.position.y > start.y)
  const contact = {
    tool: 'knife',
    kind: 'cut',
    position: new Vector3(0.01, 1.008, 0.22),
    quaternion: knife.quaternion.clone(),
  }
  visuals.gestures[0] = contact
  frame()
  assert.ok(knife.position.equals(contact.position))
  visuals.gestures[0] = null
  visuals.lift('knife', 0, contact)
  go('oven')
  const carry = knife.position.clone()
  for (let i = 0; i < 12; i++) frame()
  assert.ok(carry.distanceTo(knife.position) < 1e-6)
  g.motion = false
  visuals.lift('knife', 0, contact)
  frame()
  assert.ok(carry.distanceTo(knife.position) < 1e-6)
})
