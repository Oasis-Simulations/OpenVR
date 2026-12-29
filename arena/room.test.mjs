import assert from 'node:assert/strict'
import test from 'node:test'
import { Matrix4, Scene, Vector3 as V } from 'three'
import { Match, limit, trace, visible } from './match.js'
import { createRoomScan } from './room-scan.js'
import { RoomSetup, roomLayout } from './room.js'

const eye = new V(0, 1.65, 0), view = new V(0, 0, -1)
const toward = (a, b) => b.clone().sub(a).normalize()
const head = b => b.p.clone().add(new V(0, 1.665 - .68 * b.duck, 0))

function setup(t) {
  const markers = new RoomSetup(new Scene())
  t.after(() => markers.dispose())
  return markers
}

function mark(markers, x, z) {
  const target = markers.target(eye, toward(eye, new V(x, markers.level, z)), eye)
  assert.ok(target)
  return markers.mark(target, eye)
}

function plane(width, depth, pose, semanticLabel) {
  const x = width / 2, z = depth / 2
  return { planeSpace: { matrix: pose.elements }, lastChangedTime: 1, semanticLabel,
    polygon: [[-x, -z], [x, -z], [x, z], [-x, z]].map(([x, z]) => ({ x, y: 0, z })) }
}

function scan(t, ...planes) {
  const scanner = createRoomScan(new Scene())
  t.after(() => scanner.dispose())
  const frame = { detectedPlanes: new Set(planes), getPose: transform => ({ transform }) }
  return scanner.update(frame, {}, 0, eye)
}

function match(t, layout, count = 1) {
  t.mock.method(Math, 'random', () => .1)
  const spawns = [new V(0, 0, -2), new V(1.4, 0, -2)].slice(0, count)
  const game = new Match({ boxes: [], spawns }, true)
  game.setRoom(layout, eye, true)
  return game
}

function advance(game, seconds, player = eye) {
  for (let i = 0; i < Math.round(seconds * 50); i++) game.update(.02, player, false)
}

test('setup validates controller rays, supports undo and removes rotated depth masks', t => {
  const m = setup(t)
  assert.equal(m.target(eye, view, eye), null)
  assert.equal(m.target(eye, new V(0, -1, 0), eye), null)
  mark(m, 0, -.9)
  assert.equal(m.entries.length, 0)
  mark(m, 1, -2)
  m.select('cover')
  mark(m, -1, -2)
  m.undo()
  assert.ok(!m.first)
  assert.equal(m.entries.length, 1)
  mark(m, -1, -2)
  m.adjust(1)
  mark(m, 1, -3)
  const cover = m.entries[1]
  assert.equal(cover.height, 1.2)
  assert.equal(cover.mask.material.colorWrite, false)
  assert.equal(m.masks.children.length, 1)
  const layout = roomLayout(null, m.entries, eye, view)
  assert.ok(!layout.clear(cover.center))
  for (const route of cover.routes) assert.ok(layout.clear(route[0]))
  let disposed = false
  cover.mask.geometry.addEventListener('dispose', () => { disposed = true })
  m.undo()
  assert.ok(disposed)
  assert.equal(m.masks.children.length, 0)
  assert.ok(roomLayout(null, m.entries, eye, view).clear(cover.center))
  m.undo()
  assert.equal(m.entries.length, 0)
})

for (const mode of ['manual', 'scanned']) {
  test(mode + ' couch protects a crouching rival, then the moving peek exposes a real hitbox', t => {
    const m = setup(t)
    let surfaces
    if (mode === 'manual') {
      m.select('cover')
      mark(m, -1.15, -2)
      mark(m, 1.15, -2)
    } else {
      surfaces = scan(t, plane(9, 9, new Matrix4(), 'floor'),
        plane(2.3, .7, new Matrix4().makeTranslation(0, 1.1, -2.35), 'couch'))
    }
    const layout = roomLayout(surfaces, m.entries, eye, view)
    const game = match(t, layout), [b] = game.bots
    assert.equal(b.route.kind, 'cover')
    assert.equal(b.route.manual, mode === 'manual')
    const start = b.p.clone()
    b.shot = 0
    advance(game, .22)
    assert.ok(b.duck >= 1 && !b.visible)
    assert.equal(game.exposure(b, eye, eye), 0)
    game.shoot(eye, toward(eye, head(b)), eye)
    assert.equal(b.hp, 125)
    assert.equal(game.hp, 100)
    for (let i = 0; i < 120; i++) {
      game.update(.02, eye, false)
      assert.ok(layout.clear(b.p, .2))
      if (b.walk > 0 && b.duck < .2 && b.visible && b.p.distanceTo(start) > .25) break
    }
    assert.ok(b.walk > 0 && b.duck < .2 && b.visible && b.p.distanceTo(start) > .25)
    assert.ok(game.exposure(b, eye, eye) > 0)
    game.shoot(eye, toward(eye, head(b)), eye)
    assert.ok(game.headshot && b.hp <= 0)
    assert.equal(game.kills, 1)
    advance(game, 2.6)
    assert.ok(b.hp > 0 && !b.hidden && layout.clear(b.p, .2))
  })
}

function manualStairs(t, sign) {
  const m = setup(t)
  m.select('stairs')
  mark(m, 0, -1.5)
  for (let i = 0; i < 11; i++) m.adjust(sign)
  mark(m, 0, -4.8)
  assert.equal(m.level, 0)
  return roomLayout(null, m.entries, eye, view)
}

for (const sign of [1, -1]) {
  for (const mode of ['manual', 'scanned']) {
    test(mode + (sign > 0 ? ' stairs above the floor' : ' stairs below the landing') + ' support a continuous climb', t => {
      let layout
      if (mode === 'manual') layout = manualStairs(t, sign)
      else {
        const steps = Array.from({ length: 11 }, (_, i) => plane(1.05, .3, new Matrix4().makeRotationY(.33)
          .multiply(new Matrix4().makeTranslation(0, sign * (i + 1) * .18, -1.5 - .3 * (i + 1)))))
        const surfaces = scan(t, plane(11, 11, new Matrix4(), 'floor'), ...steps)
        layout = roomLayout(surfaces, [], eye, view)
      }
      const game = match(t, layout), [b] = game.bots
      assert.ok(layout.hasSteps)
      assert.equal(b.route.kind, 'stairs')
      const path = b.route.path
      assert.ok(path.length >= 10)
      if (sign < 0) {
        const target = head(b), dir = toward(eye, target)
        assert.ok(target.y < 0 && limit([], eye, dir) < eye.distanceTo(target))
        assert.ok(visible(game.boxes, eye, target))
        assert.equal(trace(game.boxes, [b], eye, dir).victim, b)
      }
      game.invuln = 10
      for (let i = 0; i < 300 && b.waypoint < path.length; i++) {
        const before = b.p.clone()
        game.update(.02, eye, false)
        assert.ok(b.p.distanceTo(before) < .06 && b.p.y >= before.y - .001)
      }
      assert.ok(b.p.distanceTo(path.at(-1)) < .025)
      assert.ok(Math.abs(b.p.y - Math.max(0, sign * 1.98)) < .03)
      assert.ok(visible(game.boxes, eye, head(b)))
      game.shoot(eye, toward(eye, head(b)), eye)
      assert.ok(game.headshot && b.hp <= 0)
    })
  }
}

test('stair surfaces stop horizontal shots and block shots coming up through the landing', t => {
  const game = match(t, manualStairs(t, 1))
  const from = new V(0, .34, 0), to = new V(0, .34, -4)
  assert.ok(!visible(game.boxes, from, to))
  game.setRoom(manualStairs(t, -1), eye, true)
  const under = new V(0, -1.5, -4.5), across = new V(3, 1.6, -4.5)
  assert.ok(!visible(game.boxes, under, across))
  assert.ok(!visible(game.boxes, across, under))
  assert.ok(visible(game.boxes, under, eye))
})

test('an elevated viewer can aim down over cover while a low muzzle hits the couch', t => {
  const m = setup(t)
  m.select('cover')
  mark(m, -1, -1.7)
  mark(m, 1, -1.7)
  const game = match(t, roomLayout(null, m.entries, eye, view))
  const b = game.bots[0], high = eye.clone().setY(2.6)
  b.duck = 0
  const aim = toward(high, head(b))
  assert.equal(trace(game.boxes, [b], high, aim).victim, b)
  game.shoot(high, aim, new V(0, .58, -1.1))
  assert.equal(b.hp, 125)
  b.wait = 1
  advance(game, .45, high)
  game.shoot(high, aim, high)
  assert.ok(b.hp <= 0)
})

test('partial scans exclude entry points across walls, including after repeated respawns', t => {
  const wall = plane(9, 2.5, new Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 1.25, -1.5), 'wall')
  const surfaces = scan(t, wall)
  const layout = roomLayout(surfaces, [], eye, view)
  assert.ok(layout.routes.length > 2)
  const game = match(t, layout, 2)
  for (let i = 0; i < 20; i++) {
    const b = game.bots[i % 2]
    game.respawn(b, eye)
    assert.ok(!b.hidden && b.p.z > -1.45 && layout.clear(b.p, .2))
    assert.ok(b.p.distanceTo(game.bots[1 - i % 2].p) > 1)
  }
})

test('a blocked room hides rivals from damage and restores them when the scan clears', t => {
  const open = roomLayout(null, [], eye, view)
  const game = match(t, open), [b] = game.bots
  const sealed = roomLayout({ boxes: [{ minX: -7, maxX: 7, minZ: -7, maxZ: 7, height: 2.5 }],
    floor: false, stairs: [], spawns: [], covers: [] }, [], eye, view)
  game.setRoom(sealed, eye, false)
  assert.ok(b.hidden)
  assert.equal(trace([], [b], eye, toward(eye, head(b))).victim, undefined)
  assert.equal(game.exposure(b, eye, eye), 0)
  game.fx('burn', b.p, 2, { radius: 1 })
  b.shot = 0
  advance(game, 1)
  assert.equal(b.hp, 125)
  assert.equal(game.hp, 100)
  game.setRoom(open, eye, false)
  assert.ok(!b.hidden && open.clear(b.p))
})

test('a blocked stair marker warns immediately and lets the player retry the second landing', t => {
  const wall = plane(9, 2.5, new Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 1.25, -2.5), 'wall')
  const surfaces = scan(t, wall), m = setup(t)
  m.select('stairs')
  mark(m, 0, -1.5)
  assert.match(m.mark(new V(0, .72, -3.1), eye, surfaces), /Wall blocks/)
  assert.equal(m.entries.length, 0)
  assert.ok(m.first)
  assert.equal(m.mark(new V(1.5, .72, -1.5), eye, surfaces), 'Stair route saved')
  assert.equal(m.entries.length, 1)
})

test('a manually marked staircase cannot spawn a rival inside a scanned wall', t => {
  const wall = plane(9, 2.5, new Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 1.25, -1.5), 'wall')
  const m = setup(t)
  m.select('stairs')
  mark(m, 0, -1.5)
  m.adjust(4)
  mark(m, 0, -2.7)
  const layout = roomLayout(scan(t, wall), m.entries, eye, view)
  const game = match(t, layout)
  assert.ok(game.bots.every(b => b.hidden || layout.clear(b.p, .2)))
})

test('rivals return to cover after attacking and cannot keep firing from a concealed position', t => {
  const m = setup(t)
  m.select('cover')
  mark(m, -1.15, -2)
  mark(m, 1.15, -2)
  const game = match(t, roomLayout(null, m.entries, eye, view))
  const b = game.bots[0]
  let attacked = false, retreated = false
  for (let i = 0; i < 400; i++) {
    const hp = game.hp
    game.update(.02, eye, false)
    if (game.hp < hp) {
      assert.ok(b.visible, 'enemy shot through cover')
      attacked = true
    }
    if (attacked && !b.visible && b.duck > 1 && b.wait > .2) {
      const remaining = game.hp
      b.shot = 0
      advance(game, .16)
      assert.equal(game.hp, remaining)
      retreated = true
      break
    }
  }
  assert.ok(attacked && retreated)
})

test('an updated scan retiring a stairwell also retires the active elevated route', t => {
  const game = match(t, manualStairs(t, -1))
  const b = game.bots[0]
  assert.ok(b.p.y < -1)
  game.setRoom(roomLayout(null, [], eye, view), eye, false)
  assert.ok(!b.hidden && b.route.kind !== 'stairs')
  assert.equal(b.p.y, 0)
})
