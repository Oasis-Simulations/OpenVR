import test from 'node:test'
import assert from 'node:assert/strict'
import { Sweep, Tilt, pointerMotion } from '../games/cooking/motion.js'

const rates = [12, 24, 30, 60, 72, 90, 120, 240]
const tau = 2 * Math.PI

// Replay the same physical path, including its endpoints, at each cadence.
function replay(hz, seconds, sample) {
  const hits = []
  for (let i = 0; i <= hz * seconds; i++) {
    const t = i / hz
    if (sample(t, tau * t)) hits.push(t)
  }
  return hits
}

test('a compact whisk oval and a wide pot circle count equally in either direction', () => {
  for (const hz of rates) {
    for (const dir of [-1, 1]) {
      for (const [radius, width, depth] of [
        [0.1, 0.46, 0.295],
        [0.136, 0.94, 0.86],
      ]) {
        const sweep = new Sweep()
        const hits = replay(hz, 4, (t, a) => {
          const angle = dir * (a + 0.1 * Math.sin(a)) + 2.95
          const x = 0.045 + width * Math.cos(angle),
            z = -0.035 + depth * Math.sin(angle)
          return sweep.sample(x * radius, z * radius, t, radius)
        })
        assert.equal(hits.length, 12, `${radius} m, ${hz} Hz, direction ${dir}`)
      }
    }
  }
})

test('a fold from the middle counts once per crossing on a wrist or finger', () => {
  for (const hz of rates) {
    for (const span of [0.53, 0.95]) {
      const wrist = new Sweep(),
        finger = pointerMotion('stir', 210, 160, 48, 0)
      const hits = replay(hz, 4, (t, a) => {
        const along = span * Math.sin(a),
          across = 0.12 * Math.sin(2 * a) + 0.02
        const x = 0.8 * along - 0.6 * across,
          z = 0.6 * along + 0.8 * across
        const hit = wrist.sample(0.14 * x, 0.14 * z, t, 0.14)
        assert.equal(finger.sample(210 + 48 * x, 160 + 48 * z, t), hit)
        return hit
      })
      // Four cycles starting and ending at the center have seven full passes.
      assert.equal(hits.length, 7, `span ${span} at ${hz} Hz`)
    }
  }
})

test('side entry, uneven samples and hand tremor do not change the number of passes', () => {
  for (const hz of rates) {
    const fold = new Sweep(),
      oval = new Sweep(),
      whisk = new Sweep()
    let folds = 0,
      passes = 0,
      turns = 0
    // Reach in from the right and fold along the front-to-back axis.
    fold.sample(0.9, 0, 0)
    for (let i = 0; i <= 4 * hz; i++) {
      const t = (i + 0.15 * Math.sin(i * 2.4)) / hz,
        a = tau * t
      const x = 0.017 * Math.sin(i * 1.8),
        z = 0.017 * Math.cos(i * 2.7)
      folds += fold.sample(x, z + 0.54 * Math.sin(a), t + 0.1)
      passes += oval.sample(x + 0.7 * Math.cos(a), z + 0.05 + 0.16 * Math.sin(a), t)
      turns += whisk.sample(x + 0.45 * Math.cos(a), z + 0.045 + 0.25 * Math.sin(a), t)
    }
    assert.deepEqual([folds, passes, turns], [7, 8, 12], `${hz} Hz`)
  }
})

test('small circles in place, jitter and short reversals cannot accumulate into a stir', () => {
  for (const path of [
    (a) => [0.07 * Math.cos(a), 0.08 * Math.sin(a)],
    (a) => [0.34 + 0.08 * Math.sin(a), 0.11 * Math.cos(a)],
    (a) => [0.73 + 0.035 * Math.cos(13 * a), 0.035 * Math.sin(9 * a)],
    (a) => [0.32 * Math.sin(a), 0.04],
  ]) {
    const sweep = new Sweep()
    assert.deepEqual(
      replay(90, 15, (t, a) => sweep.sample(...path(3 * a), t)),
      [],
    )
  }
})

test('a small lead-in in the other direction does not cancel an intentional stir', () => {
  const sweep = new Sweep()
  const hits = replay(60, 2, (t) => {
    const angle = t <= 1 ? t : 1 - 2.3 * (t - 1)
    return sweep.sample(0.35 * Math.sin(angle), 0.35 * Math.cos(angle), t)
  })
  assert.equal(hits.length, 1)
  assert.ok(hits[0] > 1.8)
})

test('a burst of coalesced input cannot queue up stirs for later jitter', () => {
  const sweep = new Sweep()
  let hits = 0
  for (let i = 0; i <= 60; i++) {
    const a = (tau * i) / 20
    hits += sweep.sample(0.5 * Math.cos(a), 0.5 * Math.sin(a), i * 0.0005)
  }
  assert.equal(hits, 1)
  assert.deepEqual(
    replay(60, 1, (t, a) => sweep.sample(0.5, 0.02 * Math.cos(21 * a), t + 0.1)),
    [],
  )
})

test('fast whisking counts equally with alternating short and long frames', () => {
  for (const hz of rates) {
    const sweep = new Sweep()
    let hits = 0
    for (let i = 0; i <= 4 * hz; i++) {
      const skew = i === 0 || i === 4 * hz ? 0 : i % 2 ? 0.18 : -0.18
      const t = (i + skew) / hz,
        a = tau * 2.25 * t
      hits += sweep.sample(0.65 * Math.cos(a), 0.65 * Math.sin(a), t)
    }
    assert.equal(hits, 28, `${hz} Hz`)
  }
})

test('reacquiring the tool, a clock reset or a tracked jump cannot bridge a fold', () => {
  for (const interrupt of [
    (s) => s.reset(),
    (s) => s.sample(1.3, 0, 1.05),
    (s) => s.sample(NaN, 0, 1.05),
    (s) => s.sample(0, 0, 1.05, -1),
    (s) => s.sample(0.7, 0, 1.008),
    (s) => s.sample(0.7, 0, 0.99),
  ]) {
    const s = new Sweep()
    s.sample(-0.7, 0, 1)
    assert.ok(!interrupt(s))
    assert.equal(s.sample(0.7, 0, 1.1), false)
    assert.equal(s.sample(-0.7, 0, 1.2), true)
    assert.equal(s.sample(0.7, 0, 1.7), false)
  }
})

test('a single bad pose cannot start a return stroke or backdate a pour', () => {
  for (const t of [0.9, 1, 1.008]) {
    const sweep = new Sweep()
    sweep.sample(-0.7, 0, 1)
    assert.equal(sweep.sample(0.7, 0, t), false)
    assert.equal(sweep.sample(-0.7, 0, 1.1), false)
  }
  const tilt = new Tilt()
  tilt.sample(0.2, 1)
  assert.equal(tilt.sample(0.2, 0.6), 0)
  assert.equal(tilt.sample(0.2, 1.1), 0)
  const oil = pointerMotion('pour', 0, 0, 50, 1)
  assert.equal(oil.sample(0, 0, 0.5), false)
  assert.equal(oil.sample(0, 0, 1.1), false)
  assert.equal(oil.depth, 0)
})

test('a slightly wavering wrist produces continuous flow and one measured serving', () => {
  for (const hz of rates) {
    const tilt = new Tilt()
    let previous = 0
    const hits = replay(hz, 2, (t) => {
      const amount = tilt.sample(0.41 + 0.046 * Math.sin(43 * t), t, true, 'pot')
      if (!tilt.complete) assert.ok(amount >= previous)
      previous = amount
      return amount === 1
    })
    assert.equal(hits.length, 1)
    assert.ok(hits[0] >= 0.46 && hits[0] <= 0.46 + 1 / hz)
    assert.equal(tilt.sample(NaN, 2.1), 0)
    assert.equal(tilt.sample(0.2, 2.2, true, 'plate'), 0)
    assert.equal(tilt.sample(0.2, 2.7, true, 'plate'), 0)
    tilt.sample(0.92, 2.8)
    tilt.sample(0.2, 2.9)
    assert.equal(tilt.sample(0.2, 3.4), 1)
  }
})

test('pours need one uninterrupted target and cannot bank time during tracking loss', () => {
  const tilt = new Tilt()
  const tip = (t, active = true, target = 'pot') => tilt.sample(0.2, t, active, target)
  assert.equal(tilt.sample(0.49, 0), 0)
  assert.equal(tilt.sample(0.49, 0.5), 0)
  assert.equal(tip(1), 0)
  assert.ok(tip(1.3) > 0)
  assert.equal(tip(1.4, false), 0)
  assert.equal(tip(1.5), 0)
  assert.equal(tip(1.8, true, 'plate'), 0)
  assert.equal(tip(2), 0)
  assert.ok(tip(2.3) > 0)
  assert.equal(tip(2.1), 0)
  assert.equal(tip(3.1), 0)
  assert.equal(tilt.sample(0.64, 3.4), 0)
  assert.equal(tip(3.6), 0)
  assert.equal(tip(4.1), 1)
})

test('basting requires a fresh scoop for each pass, including a sparse stroke over the steak', () => {
  for (const hz of rates) {
    const spoon = pointerMotion('baste', 0, 0, 80, 0)
    const hits = replay(hz, 3, (t, a) => spoon.sample(80 * (0.5 + 0.27 * Math.cos(a)), 6, t))
    assert.equal(hits.length, 3, `${hz} Hz`)
  }
  const spoon = pointerMotion('baste', 0, 0, 100, 0)
  assert.equal(spoon.sample(76, 4, 0), false)
  assert.equal(spoon.sample(-48, 5, 0.1), true)
  assert.equal(spoon.sample(5, 2, 0.2), false)
  assert.equal(spoon.sample(0, 80, 0.3), false)
  assert.equal(spoon.sample(80, 0, 0.4), false)
  assert.equal(spoon.sample(7, 0, 0.5), true)
  assert.equal(spoon.depth, 1)
})

test('hovering near the steak, leaving the skillet and losing samples do not baste', () => {
  const spoon = pointerMotion('baste', 0, 0, 50, 0)
  assert.deepEqual(
    replay(60, 2, (t, a) => spoon.sample(26 + 4 * Math.sin(5 * a), 0, t)),
    [],
  )
  const path = [
    [40, 2.1],
    [65, 2.2],
    [2, 2.3],
    [40, 2.4],
    [NaN, 2.5],
    [2, 2.6],
    [40, 2.7],
    [0, 3.3],
    [51, 3.4],
    [0, 3.405],
  ]
  for (const [x, t] of path) assert.equal(spoon.sample(x, 0, t), false)
})

test('a steady finger hold pours once at the same time regardless of event rate', () => {
  for (const hz of rates) {
    const oil = pointerMotion('pour', 100, 200, 45, 0)
    const hits = replay(hz, 2, (t, a) => oil.sample(100 + Math.sin(5 * a), 200 + Math.cos(6 * a), t))
    assert.equal(hits.length, 1)
    assert.ok(hits[0] >= 0.57 && hits[0] <= 0.57 + 1 / hz)
  }
})

test('exiting a vessel, losing focus or rewinding time cancels an unfinished finger pour', () => {
  const oil = pointerMotion('pour', 0, 0, 50, 0)
  for (const [x, t] of [
    [0, 0.4],
    [75, 0.5],
    [0, 0.8],
    [0, 1.2],
    [0, 1],
    [0, 1.4],
    [0, 3],
  ]) {
    assert.equal(oil.sample(x, 0, t), false)
    assert.ok(oil.depth >= 0 && oil.depth < 1)
  }
  assert.equal(oil.depth, 0)
  assert.equal(oil.sample(0, 0, 3.6), true)
})

test('short downward gestures and an upward flip remain usable on phones and large displays', () => {
  for (const radius of [19, 50, 180]) {
    for (const [kind, pixels] of [
      ['pour', 56],
      ['dip', 30],
      ['probe', 30],
      ['crack', 17],
      ['flip', -48],
    ]) {
      const m = pointerMotion(kind, 100, 100, radius, 0)
      const stroke = Math.sign(pixels) * Math.min(Math.abs(pixels), radius)
      assert.equal(m.sample(100, 100 - 0.2 * stroke, 0.02), false, kind)
      assert.equal(m.sample(101, 100 + 0.2 * stroke, 0.05), false, kind)
      assert.ok(m.depth > 0 && m.depth < 1)
      assert.equal(m.sample(102, 100 + stroke, 0.12), true, kind)
      assert.equal(m.sample(102, 100 + stroke, 0.15), false, kind)
      assert.equal(m.did, 0)
    }
  }
})

test('moving in sideways cannot finish an off-target stroke', () => {
  for (const kind of ['crack', 'dip', 'probe', 'flip', 'pour', 'cut']) {
    const m = pointerMotion(kind, 0, 0, 50, 0)
    const end = kind === 'flip' ? -40 : 40
    assert.equal(m.sample(0, 0, 0), false)
    assert.equal(m.sample(90, end, 0.1), false)
    assert.equal(m.valid, false)
    assert.equal(m.sample(0, end, 0.2), false, kind)
    assert.equal(m.sample(0, end, 0.25), false, kind)
    assert.equal(m.sample(NaN, end, 0.3), false)
    assert.equal(m.depth, 0)
  }
})

test('knife travel follows a high approach and repeated cuts need real lifts', () => {
  const knife = pointerMotion('cut', 100, 200, 50, 0)
  knife.sy = 132
  assert.equal(knife.sample(100, 132, 0), false)
  assert.equal(knife.sample(100, 161, 0.08), false)
  assert.ok(knife.depth > 0 && knife.depth < 1)
  assert.equal(knife.sample(103, 219, 0.14), true)
  assert.equal(knife.sample(102, 212, 0.18), false)
  assert.equal(knife.sample(99, 223, 0.22), false)
  assert.equal(knife.sample(101, 202, 0.28), false)
  assert.equal(knife.depth, 0)
  assert.equal(knife.sample(99, 230, 0.34), true)
  const fast = pointerMotion('cut', 0, 0, 24, 0)
  assert.equal(fast.sample(1, 59, 0.07), true)
})
