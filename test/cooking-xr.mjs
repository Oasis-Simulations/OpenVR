import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { BOARD, mounts, stationPose, fridgeItems } from '../games/cooking/layout.js'
import { RECIPES } from '../games/cooking/recipes.js'

// Drive the actual WebXR session. No private game-state mutation, renderer
// stubs or calls to Kitchen.use. Only the public shell status is observed.
const state = (p) => p.evaluate(() => ({ ...document.getElementById('kitchen').dataset }))
export async function playVR({ open, button, key }) {
  const iwer = await readFile('node_modules/iwer/build/iwer.min.js', 'utf8')
  function install() {
    delete Navigator.prototype.xr
    const device = new IWER.XRDevice(IWER.metaQuest3, { stereoEnabled: true })
    device.installRuntime()
    device.position.set(0, 1.62, 0)
    device.primaryInputMode = 'controller'
    window.device = device
    const request = navigator.xr.requestSession.bind(navigator.xr)
    navigator.xr.requestSession = async (...args) => (window.session = await request(...args))
  }
  for (let index = 0; index < RECIPES.length; index++) {
    if (process.env.COOKING_XR_LESSON && RECIPES[index].id !== process.env.COOKING_XR_LESSON) continue
    const p = await open(
      { viewport: { width: 1440, height: 800 } },
      iwer + '\n;(' + install.toString() + ')()',
    )
    // Prove the lessons can be completed with actual tool trajectories.
    // A trigger press is never allowed to substitute a knife, stir or pour.
    assert.equal((await state(p)).handsOn, 'true')
    if (index) {
      await key(p, 'Tab')
      await button(p, 'select:' + index)
      await button(p, 'start')
    }
    await p.click('[data-do=vr]')
    await p.waitForFunction(() => window.session?.renderState.baseLayer)
    await p.waitForSelector('#hud', { state: 'hidden' })
    const step = (n = 2) =>
      p.evaluate(async (n) => {
        for (let i = 0; i < n; i++)
          await new Promise((resolve) => window.session.requestAnimationFrame(() => resolve()))
      }, n)
    const move = async (x, y, z, h = 'right', q = [0, 0, 0, 1]) => {
      await p.evaluate(
        ([x, y, z, h, q]) => {
          const c = window.device.controllers[h]
          c.position.set(x, y, z)
          c.quaternion.set(...q)
        },
        [x, y, z, h, q],
      )
      await step()
    }
    const btn = async (k, v, h = 'right') => {
      await p.evaluate(([k, v, h]) => window.device.controllers[h].updateButtonValue(k, v), [k, v, h])
      await step()
    }
    const tap = async (k, h = 'right') => {
      await btn(k, 1, h)
      await btn(k, 0, h)
    }
    const travel = () => tap('a-button')
    const grip = async (x, y, z, h = 'right') => {
      await move(x, y, z, h)
      await btn('squeeze', 1, h)
    }
    const release = async (x, y, z, h = 'right') => {
      await move(x, y, z, h)
      await btn('squeeze', 0, h)
    }
    const requireState = async (expected) => {
      await step(2)
      const current = await state(p)
      for (const [key, value] of Object.entries(expected))
        assert.equal(current[key], value, JSON.stringify(current))
    }
    await requireState({ mode: 'vr', handsOn: 'true', lesson: RECIPES[index].id })
    const driver = { p, step, move, btn, tap, travel, grip, release, requireState }
    if (index === 0) await caprese(driver)
    else await hot(driver, index)
    await p.evaluate(() => window.session.end())
    await p.waitForSelector('#hud', { state: 'visible' })
    await p.waitForSelector('#dialog.result .plateButton canvas')
    assert.equal((await state(p)).mode, 'flat')
    await p.close()
  }
}
async function caprese({ move, btn, tap, travel, grip, release, requireState, p }) {
  await requireState({ mode: 'vr', task: 'tomato' })
  await tap('b-button')
  await requireState({ menu: 'pause' })
  // A real laser hit at the floating recipe-book button.
  await move(0.186, 1.746, -0.284)
  await tap('trigger')
  await requireState({ menu: 'book' })
  await tap('b-button')
  await tap('b-button')
  await requireState({ menu: '' })
  await grip(-0.081, 0.981, -0.924)
  await grip(0.181, 1.011, -0.544, 'left')
  await requireState({ right: 'tomato', left: 'knife' })
  await tap('x-button', 'left')
  await btn('squeeze', 0, 'left')
  await move(-0.25, 1.35, -0.33, 'left')
  await travel()
  await move(0.018, 1.05, -0.597)
  await requireState({ task: 'board', right: 'tomato', left: '' })
  // Walk away with the tomato, turn once while holding the stick over,
  // then use A to return to the exact next work area without dropping it.
  await move(0.1, 1.35, -0.32)
  const stick = (h, x, y) =>
    p.evaluate(([h, x, y]) => window.device.controllers[h].updateAxes('thumbstick', x, y), [h, x, y])
  await stick('left', 1, 0)
  await p.waitForFunction(() => document.getElementById('kitchen').dataset.station === 'prep')
  await stick('left', 0, 0)
  await stick('right', 1, 0)
  await requireState({ heading: '-30', right: 'tomato' })
  await requireState({ heading: '-30', task: 'board' })
  await stick('right', 0, 0)
  await travel()
  await requireState({ heading: '0', station: 'prep', right: 'tomato' })
  await move(-0.144, 1.032, -0.544)
  await requireState({ placement: 'board' })
  await release(-0.144, 1.032, -0.544)
  await requireState({ task: 'knife', right: '', placement: '' })
  // Lift the blade edge between strokes. Never press the trigger to cut.
  async function slice(x, z) {
    await grip(0.2, 1.028, -0.477)
    await requireState({ right: 'knife' })
    for (const dx of [-0.022, 0.023, 0.044]) {
      await move(x + dx, 1.124, z)
      await p.waitForTimeout(85)
      await move(x + dx, 1.069, z)
      await move(x + dx, 1.011, z)
    }
    await btn('squeeze', 0)
  }
  await slice(-0.164 - mounts.board.x, -0.435)
  await requireState({ task: 'fridge', step: '2' })
  await travel()
  await move(0.16, 1.17, -0.31)
  await tap('trigger')
  await requireState({ task: 'mozzarella' })
  await grip(-0.18, 1.41, -0.63)
  await requireState({ task: 'fridge', right: 'mozzarella' })
  await move(-0.51, 1.171, -0.093, 'left')
  await tap('trigger', 'left')
  await move(-0.25, 1.35, -0.33, 'left')
  await requireState({ task: 'board', right: 'mozzarella' })
  await travel()
  await release(0.11, 1.023, -0.446)
  await slice(0.008 - mounts.board.x, -0.276)
  await requireState({ step: '3', task: 'tomato' })
  // Keep the plate in the left hand as the right hand arranges eight slices.
  await grip(0.532, 0.989, -0.53, 'left')
  await move(0.415, 1.068, -0.524, 'left')
  for (let j = 0; j < 4; j++) {
    for (const [x, z] of [
      [-0.125, -0.65],
      [0.029, -0.497],
    ]) {
      await grip(x, 1.038, z)
      await move(0.536, 1.186, -0.52)
      await requireState({ placement: 'plate' })
      await release(0.536, 1.186, -0.52)
    }
    await requireState({ task: j === 3 ? 'basil' : 'tomato', left: 'plate' })
  }
  await tap('x-button', 'left')
  await btn('squeeze', 0, 'left')
  await move(-0.25, 1.35, -0.33, 'left')
  await grip(-0.26, 1.016, -0.97)
  await travel()
  await move(0, 1.069, -0.628)
  await travel()
  await release(0, 1.01, -0.52)
  await requireState({ task: 'oil' })
  async function tilt(x, y, z, next) {
    const revision = await p.locator('#kitchen').getAttribute('data-progress')
    await move(x, y, z, 'right', [0, 0, 0.766044, 0.642788])
    await p.waitForFunction(
      ([task, previous]) => {
        const current = document.getElementById('kitchen').dataset
        return current.task === task && current.progress !== previous
      },
      [next, revision],
      { timeout: 5000 },
    )
    await btn('squeeze', 0)
  }
  await grip(0.1, 1.063, -0.979)
  await tilt(0.15, 1.22, -0.578, 'salt')
  await grip(0.082, 1.014, -0.828)
  await tilt(0.05, 1.162, -0.578, 'plate')
  await requireState({ task: 'plate' })
  await travel()
  await grip(0.004, 0.984, -0.55)
  const previousYaw = +(await state(p)).angle
  await move(0.004, 1.09, -0.55, 'right', [0, Math.SQRT1_2, 0, Math.SQRT1_2])
  const rotation = +(await state(p)).angle - previousYaw
  assert.ok(
    Math.abs(rotation - 90) < 2,
    'The plate should follow a quarter turn of the wrist, got ' + rotation,
  )
  await travel()
  await release(0.114, 1.12, -0.715)
  await requireState({ task: 'bell' })
  await travel()
  await move(0.006, 1.138, -0.245)
  await tap('trigger')
  await requireState({ menu: 'result', score: '100' })
  console.log('Stereo WebXR menu, dual grips, knife strokes, wrist pours and salad service passed')
}
async function hot(driver, index) {
  const { p, step, move, btn, tap, travel, grip, release, requireState } = driver
  const info = () => state(p)
  const neutral = () => move(0.385, 1.392, -0.244)
  const boardZ = [0.16, 0.319, 0.351]
  const boardX = [-0.164, 0.008, -0.201]
  const where = (id, m = mounts[id]) => {
    const { x, z, yaw } = stationPose(m.station, { id, ...m }, true)
    return [
      (m.x - x) * Math.cos(yaw) - (m.z - z) * Math.sin(yaw),
      m.y,
      (m.z - z) * Math.cos(yaw) + (m.x - x) * Math.sin(yaw),
    ]
  }
  async function approach(id, m) {
    await requireState({ task: id })
    await neutral()
    await travel()
    return where(id, m)
  }
  let front = true
  async function select(id, extra = {}) {
    const [x, y, z] = await approach(id, extra.pos)
    await move(x + (extra.x || 0), y + (extra.y || 0), z + (extra.z ?? 0.192))
    await tap('trigger')
  }
  async function turn(id) {
    for (let j = 0; j < 5; j++) {
      if ((await info()).task !== id) return
      await select(id)
    }
    throw Error('dial stuck ' + id)
  }
  async function wait() {
    const s = await info()
    if (s.phase !== 'wait') return
    await neutral()
    await travel()
    await p.waitForFunction(() => document.getElementById('kitchen').dataset.phase !== 'wait', undefined, {
      timeout: 38000,
    })
  }
  async function take(id, slot) {
    const cold = slot == null && fridgeItems.includes(id)
    if (cold && (await info()).task === 'fridge') await select('fridge')
    const m =
      slot == null ? mounts[id] : { id, station: 'prep', x: boardX[slot], y: BOARD + 0.05, z: boardZ[slot] }
    const [x, y, z] = await approach(id, m)
    await grip(x, y + (slot == null ? Math.min(m.h * 0.4, 0.056) : 0), z)
    await requireState({ right: id })
    await neutral()
    if (cold && (await info()).task === 'fridge') {
      await select('fridge', { pos: { ...mounts.fridge, x: -3.056, z: -1.865 } })
      await neutral()
    }
  }
  async function put() {
    await neutral()
    await btn('squeeze', 0)
    await requireState({ right: '' })
  }
  async function place(id) {
    const [x, y, z] = await approach(id)
    await release(x, y + 0.085, z + 0.05)
    await requireState({ right: '' })
  }
  async function rinse() {
    const [x, y, z] = await approach('sink')
    await move(x, y + 0.105, z + 0.05)
    await neutral()
  }
  async function prep(id, slot, offsets, rinseFirst = false) {
    await take(id)
    if (rinseFirst) await rinse()
    await place('board')
    await take('knife')
    const m = { id, station: 'prep', x: boardX[slot], y: BOARD + 0.05, z: boardZ[slot] }
    const [x, , z] = await approach(id, m)
    for (const dx of offsets) {
      if (id === 'garlic' && (await info()).lesson === 'steak') {
        const flat = [0, 0, Math.SQRT1_2, Math.SQRT1_2]
        await move(x - 0.032, BOARD + 0.08, z + 0.185, 'right', flat)
        await move(x - 0.032, BOARD + 0.035, z + 0.185, 'right', flat)
        await move(x - 0.032, BOARD + 0.008, z + 0.185, 'right', flat)
        continue
      }
      await move(x + dx, BOARD + 0.139, z + 0.185)
      await p.waitForTimeout(85)
      await move(x + dx, BOARD + 0.076, z + 0.185)
      await move(x + dx, BOARD + 0.03, z + 0.185)
    }
    await put()
  }
  async function season(id, to) {
    await take(id)
    const [x, y, z] = await approach(to)
    const q = [0, 0, 0.766044, 0.642788]
    const h = { salt: 0.11, stoveSalt: 0.11, stock: 0.212, pepper: 0.234 }[id] ?? 0.279
    const previous = (await info()).progress
    await move(x + h * 0.53, y + 0.22, z, 'right', q)
    await p.waitForFunction(
      (revision) => document.getElementById('kitchen').dataset.progress !== revision,
      previous,
      { timeout: 5200 },
    )
    await put()
  }
  async function stir(id, tool, n = 2) {
    const offset = { whisk: 0.236, spoon: 0.223, spatula: 0.222 }[tool]
    const [x, y, z] = await approach(id, front ? mounts[id] : { ...mounts[id], z: -3.015 })
    const height = y + (id === 'pot' ? 0.08 : 0.049)
    const radius = id === 'mix' ? 0.055 : 0.083
    for (let i = 0; i < n * 14; i++) {
      const theta = i * 0.647
      await move(x + Math.cos(theta) * radius, height, z + offset + Math.sin(theta) * radius)
      const after = await info()
      if (after.task !== id || after.phase === 'wait') break
    }
    await neutral()
  }
  async function sweeps(id, tool, n) {
    for (let j = 0; j < n; j++) {
      await wait()
      if ((await info()).task !== id) break
      await stir(id, tool, 1)
    }
  }
  async function service() {
    await wait()
    for (let i = 0; i < 4; i++) {
      const s = await info()
      if (s.task === 'fridge') await select('fridge', { pos: { ...mounts.fridge, x: -3.056, z: -1.865 } })
      else if (s.task === 'oven') await select('oven', { pos: { ...mounts.oven, y: 0.669, z: -1.976 } })
      else if (s.task === 'drawer') await select('drawer', { pos: { ...mounts.drawer, z: 0.917 } })
      else break
    }
    await take('plate')
    await approach('counter')
    await release(0.114, 1.12, -0.715)
    await select('bell', { y: 0.082, z: 0.32 })
    await requireState({ menu: 'result' })
    const s = await info()
    assert.ok(Number(s.score) >= 73, JSON.stringify(s))
    console.log('Stereo WebXR served ' + s.lesson + ' with a score of ' + s.score)
    await step()
  }
  async function add(id, to, slot) {
    await take(id, slot)
    await place(to)
  }
  async function dip(id, offset, m) {
    const [x, y, z] = await approach(id, m)
    await move(x, y + 0.054, z + offset)
    await neutral()
  }
  async function clean(id) {
    const [x, y, z] = await approach(id, { id, station: 'sink', x: -1.644, y: 0.958, z: 0.181 })
    await grip(x, y, z)
    await requireState({ right: id })
    await neutral()
    await rinse()
    await put()
  }
  async function soup() {
    await prep('onion', 0, [-0.022, 0.012, 0.031, 0.042])
    await prep('garlic', 1, [-0.012, 0, 0.012])
    await prep('tomato', 2, [-0.056, -0.033, 0.017, 0.043, 0.067], true)
    await turn('right')
    await season('stoveOil', 'pot')
    await add('onion', 'pot', 0)
    await season('stoveSalt', 'pot')
    await wait()
    await take('spoon')
    await sweeps('pot', 'spoon', 3)
    await put()
    await wait()
    await add('garlic', 'pot', 1)
    await take('spoon')
    await stir('pot', 'spoon', 1)
    await put()
    await wait()
    await add('tomato', 'pot', 2)
    await take('spoon')
    await sweeps('pot', 'spoon', 2)
    await put()
    await wait()
    await season('stock', 'pot')
    await turn('right')
    await wait()
    await turn('right')
    await take('spoon')
    for (let j = 0; j < 4; j++) {
      const s = await info()
      if (s.task !== 'pot') break
      await stir('pot', 'spoon', 1)
      await wait()
    }
    await put()
    await turn('right')
    await take('mitt')
    await dip('potHandle', 0)
    await requireState({ right: 'pot' })
    const [x, y, z] = await approach('rearPot')
    await release(x + 0.188, y + 0.19, z)
    await requireState({ right: '' })
    front = false
    await take('basil')
    await rinse()
    const rear = { ...mounts.pot, z: -3.015 }
    const [x1, y1, z1] = await approach('pot', rear)
    await release(x1, y1 + 0.204, z1 + 0.05)
    await take('spoon')
    await stir('pot', 'spoon', 1)
    await put()
    await take('ladle')
    for (let i = 0; i < 2; i++) {
      await dip('pot', 0.256, rear)
      const [x, y, z] = await approach('plate')
      await move(x, y + 0.174, z + 0.256, 'right', [0, 0, 0.766044, 0.642788])
      await p.waitForFunction(
        () =>
          document.getElementById('kitchen').dataset.task !== 'plate' ||
          document.getElementById('kitchen').dataset.step === '9',
        undefined,
        { timeout: 4000 },
      )
      await neutral()
    }
    await put()
    await service()
  }
  async function dry(target) {
    await take('towel')
    const [x, y, z] = await approach(target)
    await move(x, y + 0.14, z)
    await neutral()
    await put()
    await select('soap')
    await wait()
  }
  async function probe(target) {
    await select('drawer')
    await take('probe')
    await select('drawer', { pos: { ...mounts.drawer, z: 0.917 } })
    // Aim at the fillet itself, towards the far edge of the tray.
    await dip(target, target === 'sheet' ? 0.107 : 0.203)
  }
  async function steak() {
    await prep('garlic', 0, [0])
    await select('fridge')
    await take('rosemary')
    await rinse()
    await place('prepMat')
    await add('steak', 'rest')
    await dry('rest')
    await season('stoveSalt', 'rest')
    await season('pepper', 'rest')
    await turn('left')
    await season('searOil', 'pan')
    await wait()
    await take('tongs')
    await dip('rest', 0.218)
    await dip('pan', 0.218)
    await wait()
    const [x, y, z] = await approach('pan')
    await move(x, y + 0.061, z + 0.218)
    await move(x, y + 0.061, z + 0.218, 'right', [0, 0, 0.669, 0.743])
    await neutral()
    await wait()
    await put()
    await turn('left')
    await wait()
    await add('butter', 'pan')
    await add('garlic', 'pan', 0)
    const herb = await approach('rosemary', { station: 'prep', x: 1.273, y: 0.997, z: 0.058 })
    await grip(herb[0] + 0.01, herb[1] + 0.035, herb[2])
    await requireState({ right: 'rosemary' })
    await neutral()
    await place('pan')
    await wait()
    await take('spoon')
    for (let pass = 0; pass < 3; pass++) {
      await wait()
      const [bx, by, bz] = await approach('pan')
      await move(bx + 0.109, by + 0.031, bz + 0.223)
      await move(bx + 0.012, by + 0.112, bz + 0.223)
      await neutral()
    }
    await put()
    await wait()
    await probe('pan')
    await turn('left')
    await rinse()
    await put()
    await clean('tongs')
    await take('tongs')
    await dip('pan', 0.218)
    await place('plate')
    await wait()
    await service()
  }
  async function salmon() {
    await turn('dial')
    await select('fridge')
    await prep('asparagus', 0, [-0.081], true)
    await add('asparagus', 'sheet', 0)
    await prep('lemon', 0, [-0.031, 0.024, 0.045], true)
    await add('salmon', 'sheet')
    await dry('sheet')
    await season('oil', 'sheet')
    await season('salt', 'sheet')
    await season('pepper', 'sheet')
    await add('lemon', 'sheet', 0)
    await wait()
    await select('oven')
    await take('sheet')
    await approach('oven')
    await release(0.191, 1.02, -0.57)
    await requireState({ right: '' })
    const door = { pos: { ...mounts.oven, y: 0.669, z: -1.976 } }
    await select('oven', door)
    await select('ovenTimer')
    await requireState({ menu: 'timer' })
    await move(0.16, 1.216, -0.322)
    await tap('trigger')
    await requireState({ menu: '' })
    await wait()
    await select('oven')
    await take('mitt')
    await dip('sheet', 0.051, { ...mounts.sheet, x: 1.65, y: 0.988, z: -2.684 })
    await put()
    await select('oven', door)
    await requireState({ doors: '' })
    await probe('sheet')
    await turn('dial')
    await rinse()
    await put()
    await take('spatula')
    await dip('sheet', 0.224)
    await place('plate')
    await service()
  }
  async function eggs() {
    await select('fridge')
    await prep('chives', 0, [-0.069, -0.026, 0.005, 0.032, 0.056], true)
    await take('eggs')
    const [x, y, z] = await approach('mix')
    // Record what reaches the device APIs. Keep Web Audio playing and
    // forward pulses to IWER when the profile has an actuator.
    await p.evaluate(() => {
      window.eggPulses = []
      window.eggSounds = []
      const pad = Array.from(window.session.inputSources).find((s) => s.handedness === 'right').gamepad
      const motor = pad.hapticActuators[0]
      Object.defineProperty(pad, 'hapticActuators', {
        value: [
          {
            pulse(strength, ms) {
              if (strength === 0.5 && ms === 34) window.eggPulses.push(ms)
              return motor?.pulse(strength, ms) ?? Promise.resolve(true)
            },
          },
        ],
      })
      const start = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (...args) {
        const result = start.apply(this, args)
        // Two grain bursts in the shell, followed by the recorded
        // fracture and the egg dropping into the bowl.
        if (args[1] === 0 && Math.abs(this.buffer.duration - 0.097) < 0.00005) window.eggSounds.push('shell')
        if (args[1] === 8.135) window.eggSounds.push('crack')
        if (args[1] === 10.373) window.eggSounds.push('splash')
        return result
      }
    })
    const feedback = () => p.evaluate(() => [window.eggPulses.length, window.eggSounds.slice()])
    if (process.env.COOKING_CAPTURES)
      await p.screenshot({ path: process.env.COOKING_CAPTURES + '/xr-egg-guide.png' })
    // IWER positions the pointing ray, not the centre of the palm.
    // Measure their offset and aim the *visible egg* at the lip.
    const gripOffset = await p.evaluate(
      () =>
        new Promise((resolve) =>
          window.session.requestAnimationFrame((_, frame) => {
            const right = Array.from(window.session.inputSources).find((s) => s.handedness === 'right')
            const { x, y, z } = frame.getPose(right.gripSpace, right.targetRaySpace).transform.position
            resolve({ x, y, z })
          }),
        ),
    )
    const egg = (dx, height, dz) =>
      move(x + dx - gripOffset.x, y + height + 0.01 - gripOffset.y, z + dz + 0.05 - gripOffset.z)
    // A tap over the hollow center cannot hit the ceramic. Then use
    // short taps on the upper right, far left, and near edge.
    await egg(0, 0.16, 0)
    await egg(0, 0.127, 0)
    await requireState({ cracked: '0' })
    assert.deepEqual(await feedback(), [0, []])
    for (const [j, dx, dz] of [
      [1, 0.086, -0.086],
      [2, -0.122, 0],
      [3, 0, 0.122],
    ]) {
      await egg(dx, 0.148, dz)
      await egg(dx, 0.127, dz)
      await requireState({ cracked: String(j) })
      assert.deepEqual(await feedback(), [j, Array(j).fill(['shell', 'shell', 'crack', 'splash']).flat()])
    }
    await put()
    await select('soap')
    await wait()
    await season('salt', 'mix')
    await take('whisk')
    await stir('mix', 'whisk', 5)
    await turn('left')
    await requireState({ task: 'sink' })
    await rinse()
    await put()
    await add('butter', 'pan')
    await wait()
    await take('mix')
    const pan = await approach('pan')
    await move(pan[0], pan[1] + 0.254, pan[2], 'right', [0, 0, 0.766044, 0.642788])
    await p.waitForFunction(() => document.getElementById('kitchen').dataset.task === 'spatula', undefined, {
      timeout: 4000,
    })
    await put()
    await take('spatula')
    await sweeps('pan', 'spatula', 5)
    await wait()
    await turn('left')
    await requireState({ task: 'sink' })
    await rinse()
    await dip('pan', 0.222)
    await place('plate')
    await add('chives', 'plate', 0)
    await service()
  }
  await move(-0.38, 1.38, -0.26, 'left')
  await [null, eggs, soup, steak, salmon][index]()
}
