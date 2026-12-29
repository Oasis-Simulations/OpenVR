// Someone to play each sample. Every function here runs in the page and presses
// real keys and mouse buttons; the game state is only read, never written.
//
// win    makes a player: a function called before each frame, true when the run is over
// lose   the same, for the most ordinary way to fail (often doing nothing)
// rules  checks one or two rules on the way; returns { what: passed }

const nothing = () => () => false

export const players = {
  'ember-isles': {
    win: () => (g, p) => {
      if (g.phase !== 'playing') return true
      const from = g.position, range = at => Math.hypot(at.x - from.x, at.z - from.z)
      const goal = g.flame < 22 ? { x: 0, z: 0 } : g.beacons.filter(b => !b.lit).sort((a, b) => range(a) - range(b))[0]
      if (!goal) return false
      const turn = p.wrap(Math.atan2(from.x - goal.x, from.z - goal.z) - g.heading)
      p.hold('KeyW', turn > 0.08 ? 'KeyA' : turn < -0.08 ? 'KeyD' : '')
      const lamp = goal.name && Math.abs(turn) < 0.4 && range(goal) < 23 && g.reload <= 0
      const gloam = g.gloams.some(m => m.wait <= 0 && range(m.root.position) < 14 && g.reload <= -0.6)
      if (lamp || gloam) p.click()
    },
    lose: nothing,
    rules(g, p) {
      const before = g.flame
      p.tap('Space')
      const thrown = g.flame === before - 2
      p.tap('Space')
      const held = g.flame === before - 2
      p.run(1)
      const drift = before - 2 - g.flame
      const mark = g.flame
      p.hold('KeyW', 'ShiftLeft'); p.run(1); p.hold()
      return { 'an ember costs two flame': thrown, 'the throw has to cool down': held, 'full sail burns more flame': mark - g.flame > drift * 1.3 }
    },
  },

  'night-curator': {
    win: () => {
      // Breadth-first walk over the floor plan, crouching when a sentry faces us.
      const cell = 2.4
      const plan = ['###############', '#1...#...#...2#', '#..o.......o..#', '#....#...#....#', '###.###.###.###', '#.............#', '#..o..o.o..o..#', '#.............#', '###.###.###.###', '#....#...#....#', '#3.o.......o.4#', '#....#.P.#....#', '#######X#######']
      const tile = at => [Math.round(at.x / cell + 7), Math.round(at.z / cell + 6)]
      const route = (from, to) => {
        const back = new Map([[from.join(), null]]), queue = [from]
        for (const [c, r] of queue) {
          if (c === to[0] && r === to[1]) {
            const out = []
            for (let k = to.join(); k; k = back.get(k)) out.unshift(k.split(',').map(Number))
            return out
          }
          for (const [x, y] of [[c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]]) {
            const goal = x === to[0] && y === to[1]
            if (back.has(x + ',' + y) || (!goal && '#oX1234'.includes(plan[y]?.[x] ?? '#'))) continue
            back.set(x + ',' + y, c + ',' + r)
            queue.push([x, y])
          }
        }
        return [from]
      }
      return (g, p) => {
        if (g.phase !== 'playing') return true
        const relic = [2, 0, 1, 3].map(i => g.relics[i]).find(r => !r.taken), goal = relic ? relic.spot : g.exit
        if (relic && Math.hypot(goal.x - g.position.x, goal.z - g.position.z) < 1.8) p.tap('KeyE')
        const steps = route(tile(g.position), tile(goal)), next = steps[1] ?? steps[0]
        const turn = p.wrap(Math.atan2(g.position.x - (next[0] - 7) * cell, g.position.z - (next[1] - 6) * cell) - g.yaw)
        p.aim(turn, 0, 0.0023)
        const seen = g.sentries.some(({ body, facing }) => {
          const dx = g.position.x - body.position.x, dz = g.position.z - body.position.z, far = Math.hypot(dx, dz)
          return far < 13 && far > 4 && Math.abs(p.wrap(Math.atan2(-dx, -dz) - facing)) < 1
        })
        p.hold(Math.abs(turn) < 0.5 ? 'KeyW' : '', seen ? 'KeyC' : '')
      }
    },
    // Walk into the middle of the hall and wait to be noticed.
    lose: () => (g, p) => { p.hold(g.position.z > 0 ? 'KeyW' : '') },
    rules(g, p) {
      p.tap('KeyE')
      const empty = g.held === 0
      p.hold('KeyC'); p.run(0.5)
      const low = g.crouched && g.height < 1.2
      p.hold('KeyS'); p.run(2); p.hold()
      return { 'nothing to take out of reach': empty, 'crouching lowers the eye': low, 'the exit stays shut without the relics': g.phase === 'playing' && g.position.z < g.exit.z - 1 }
    },
  },

  'crow-keeper': {
    win: () => {
      let frame = 0
      return (g, p) => {
        if (g.phase !== 'playing') return true
        const near = crow => crow.mesh.position.length()
        const crow = g.crows.filter(c => ['coming', 'pecking', 'leaving'].includes(c.state))
          .sort((a, b) => (b.state !== 'coming') - (a.state !== 'coming') || near(a) - near(b))[0]
        if (!crow) return false
        const at = crow.mesh.position, dx = at.x - g.x, dz = at.z - g.z, far = Math.hypot(dx, dz)
        const yaw = p.wrap(Math.atan2(-dx, -dz) - g.yaw), pitch = Math.atan2(at.y - 1.65, far) + far * 0.0004 - g.pitch
        p.aim(yaw, pitch)
        if (Math.abs(yaw) < 0.03 && Math.abs(pitch) < 0.03 && far < 22 && ++frame % 12 === 0) p.click()
      }
    },
    lose: nothing,
    rules(g, p) {
      const shots = []
      for (let i = 0; i < 6; i++) { p.click(); shots.push(g.ammo); p.run(0.1) }
      const reloading = g.reloading > 0
      p.click()
      const stuck = g.ammo === 0
      p.run(1.3)
      return { 'six corks, one per click': shots.join() === '5,4,3,2,1,0', 'an empty gun reloads and cannot fire': reloading && stuck, 'reloading refills it': g.ammo === 6 }
    },
  },

  moonbowl: {
    ready: 'serving',
    win: () => {
      let frame = 0
      return (g, p) => {
        if (g.phase !== 'serving') return true
        if (++frame % 14) return false
        const seat = g.seats.filter(s => s.order).sort((a, b) => a.patience - b.patience)[0]
        if (!seat) return false
        const want = seat.order.find(kind => !g.bowl.includes(kind)) ?? 'serve'
        const index = g.targets.findIndex(t => t.kind === want)
        p.tap(g.selected === index ? 'Space' : g.selected < index ? 'KeyD' : 'KeyA')
      }
    },
    lose: nothing,
    rules(g, p) {
      p.run(1)
      const seat = g.seats.find(s => s.order), wrong = ['egg', 'noodles', 'fishcake'].find(kind => seat.order.join() !== kind)
      const pick = kind => {
        while (g.targets[g.selected].kind !== kind) p.tap('KeyD')
        p.tap('Space')
      }
      pick(wrong); pick(wrong)
      const once = g.bowl.join() === wrong
      const patience = seat.patience
      pick('serve')
      const cost = patience - seat.patience === 5 && g.served === 0 && g.bowl.length === 0
      seat.order.forEach(pick)
      pick('serve')
      return { 'an ingredient goes in once': once, 'a wrong bowl costs patience': cost, 'the ordered bowl is served': g.served === 1 && !seat.order }
    },
  },

  'marble-cloister': {
    win: () => {
      const at = i => window.game.slabs[i].mesh.position, on = i => () => [at(i).x, at(i).z], spot = (x, z) => () => [x, z]
      // Each leg: where to roll, when to hop, what to wait for, and what to ride meanwhile.
      const legs = [
        { to: spot(0, -15), hop: m => m.z < -10.7 },
        { to: spot(6, -15) }, { to: spot(11, -15.6) }, { to: spot(11, -18) },
        { to: on(5), hop: m => m.z < -18.3, wait: () => Math.abs(at(5).x - 11) < 0.5 },
        { to: spot(11, -26.5), hop: m => m.z < -22, wait: () => Math.abs(at(5).x - 11) < 1.5, ride: on(5) },
        { to: spot(5.5, -27), hop: m => m.x < 8.8 }, { to: spot(1, -27), hop: m => m.x < 4.6 },
        { to: spot(-4, -28), hop: m => m.x < 0.1 }, { to: spot(-4, -36.4) },
        { to: on(11), hop: m => m.z < -36.7, wait: () => at(11).z > -39.1 },
        { to: spot(-4, -45), hop: m => m.z < -41.5, wait: () => at(11).z < -41, ride: on(11) },
        { to: spot(-4, -48.6) },
      ]
      let hopped = false, goal = [0, 2]
      return (g, p) => {
        const leg = legs[0], here = g.position
        if (g.phase !== 'playing' || !leg) return true
        leg.going ||= !leg.wait || leg.wait()
        if (leg.going) goal = leg.to()
        else if (leg.ride) goal = leg.ride()
        if (leg.going && leg.hop?.(here) && !hopped) { p.tap('Space'); hopped = true }
        const x = goal[0] - here.x - g.velocity.x * 0.4, z = goal[1] - here.z - g.velocity.z * 0.4
        p.hold(x > 0.1 ? 'KeyD' : x < -0.1 ? 'KeyA' : '', z > 0.1 ? 'KeyS' : z < -0.1 ? 'KeyW' : '')
        if (leg.going && g.grounded && Math.hypot(goal[0] - here.x, goal[1] - here.z) < 0.6) { legs.shift(); hopped = false }
      }
    },
    lose: () => (g, p) => { p.hold('KeyD') },
    rules(g, p) {
      p.run(1)
      const floor = g.position.y
      p.tap('Space'); p.run(0.25)
      const up = g.position.y > floor + 0.5
      p.tap('Space'); p.run(0.1)
      const single = g.velocity.y < 4
      p.run(1)
      p.hold('KeyD')
      const fell = p.run(8, g => g.lives === 2)
      p.hold()
      return { 'a hop leaves the ground': up, 'there is no second hop in the air': single, 'a fall costs one marble and rolls a new one': fell && g.phase === 'playing' && Math.abs(g.position.x) < 0.5 }
    },
  },

  'desk-derby': {
    ready: 'countdown',
    win: () => (g, p) => {
      if (g.phase === 'won' || g.phase === 'lost') return true
      const me = g.player, ahead = g.line[(me.index + 11) % g.line.length]
      const turn = p.wrap(Math.atan2(me.x - ahead.x, me.z - ahead.z) - me.yaw)
      p.hold('KeyW', turn > 0.05 ? 'KeyA' : turn < -0.05 ? 'KeyD' : '')
      if (g.boosts && g.boosting <= 0 && Math.abs(turn) < 0.08) p.tap('Space')
    },
    // Keep to the track, but only tap the throttle.
    lose: () => {
      let frame = 0
      return (g, p) => {
        const me = g.player, ahead = g.line[(me.index + 11) % g.line.length]
        const turn = p.wrap(Math.atan2(me.x - ahead.x, me.z - ahead.z) - me.yaw)
        p.hold(++frame % 10 < 5 ? 'KeyW' : '', turn > 0.05 ? 'KeyA' : turn < -0.05 ? 'KeyD' : '')
      }
    },
    rules(g, p) {
      p.hold('KeyW'); p.run(1)
      const held = g.player.speed === 0
      p.run(5, g => g.phase === 'racing')
      p.run(1.5)
      const speed = g.player.speed, boosts = g.boosts
      p.tap('Space'); p.run(0.5)
      const boosted = g.boosts === boosts - 1 && g.player.speed > speed + 1
      p.run(1.5); p.hold('KeyS'); p.run(2); p.hold()
      return { 'nobody moves before the start': held, 'a boost is spent and speeds you up': boosted, 'the brake slows you down': g.player.speed < speed }
    },
  },

  'halo-salvage': {
    ready: 'flying',
    win: () => {
      let cutting = false
      return (g, p) => {
        if (g.phase !== 'flying') return true
        const from = g.pod.position, range = o => o.mesh.position.distanceTo(from)
        const nearest = list => list.sort((a, b) => range(a) - range(b))[0]
        const shard = nearest(g.shards.filter(s => s.live)), rock = nearest(g.rocks.filter(r => r.alive))
        const full = g.crystals >= g.needed, goal = full ? g.halo.position : (shard ?? rock).mesh.position
        const x = goal.x - from.x, y = goal.y - from.y, z = goal.z - from.z, flat = Math.hypot(x, z)
        const yaw = p.wrap(Math.atan2(-x, -z) - g.yaw), pitch = Math.atan2(y, flat) - g.pitch, far = Math.hypot(flat, y)
        p.aim(yaw, pitch, 0.0021)
        const cut = !full && !shard && Math.abs(yaw) < 0.1 && Math.abs(pitch) < 0.1 && far < 40
        if (cut !== cutting) { cutting = cut; cut ? p.press() : p.release() }
        p.hold(Math.abs(yaw) < 0.5 && (shard || full || far > 30) ? 'KeyW' : '')
      }
    },
    lose: nothing,
    rules(g, p) {
      const air = g.air
      p.run(2)
      const calm = air - g.air
      p.hold('KeyW'); p.run(1)
      const moving = g.velocity.length() > 1
      p.hold('KeyW', 'ShiftLeft')
      const mark = g.air
      p.run(2); p.hold()
      return { 'air runs down': calm > 1.9 && calm < 2.1, 'thrust moves the pod': moving, 'boosting burns air faster': mark - g.air > calm * 1.5 }
    },
  },

  'petal-siege': {
    win: () => {
      const plan = [['thornbloom', 2, 4], ['thornbloom', 2, 2], ['thornbloom', 5, 5], ['frostbell', 2, 6], ['thornbloom', 8, 3], ['thornbloom', 10, 5], ['frostbell', 5, 3], ['thornbloom', 2, 4], ['thornbloom', 5, 5], ['thornbloom', 8, 3], ['thornbloom', 10, 5], ['thornbloom', 7, 4], ['thornbloom', 7, 4], ['thornbloom', 2, 2], ['thornbloom', 5, 5], ['frostbell', 10, 4], ['thornbloom', 10, 5], ['thornbloom', 7, 4]]
      let frame = 0
      return (g, p) => {
        if (g.phase !== 'playing') return true
        if (++frame % 6 || !plan.length) return false
        const [kind, column, row] = plan[0]
        if (g.kind !== kind) p.tap('KeyE')
        else if (g.column !== column) p.tap(g.column < column ? 'KeyD' : 'KeyA')
        else if (g.row !== row) p.tap(g.row < row ? 'KeyS' : 'KeyW')
        else if (g.nectar >= g.FLOWERS[kind].cost) { p.tap('Space'); plan.shift() }
      }
    },
    lose: nothing,
    rules(g, p) {
      const go = (column, row) => {
        while (g.column !== column) p.tap(g.column < column ? 'KeyD' : 'KeyA')
        while (g.row !== row) p.tap(g.row < row ? 'KeyS' : 'KeyW')
      }
      const [column, row] = [...g.road].map(cell => cell.split(',').map(Number)).find(([c, r]) => c > 0 && r > 0)
      const nectar = g.nectar
      go(column, row); p.tap('Space')
      const path = g.flowers.length === 0 && g.nectar === nectar
      go(2, 4); p.tap('Space')
      const paid = g.flowers.length === 1 && g.nectar === nectar - g.FLOWERS.thornbloom.cost
      for (let i = 0; i < 6; i++) p.tap('Space')
      const level = g.flowers[0].level
      for (let i = 0; i < 6; i++) { go(i, 0); p.tap('Space') }
      return { 'nothing grows on the path': path, 'a flower costs nectar': paid, 'planting again makes it bloom, up to level three': level > 1 && level <= 3, 'you cannot overspend': g.nectar >= 0 && g.nectar < g.FLOWERS.thornbloom.cost }
    },
  },

  'floe-rumble': {
    ready: 'counting',
    // The rivals fight back, so allow a few matches.
    tries: 6,
    win: () => (g, p) => {
      if (g.phase === 'won' || g.phase === 'lost') return true
      const me = g.you, gap = c => Math.hypot(c.x - me.x, c.z - me.z)
      const foe = g.cast.filter(c => c !== me && !c.out).sort((a, b) => gap(a) - gap(b))[0]
      let x = -me.x - me.vx * 0.5, z = -me.z - me.vz * 0.5, hit = false
      if (foe) {
        const dx = foe.x - me.x, dz = foe.z - me.z
        // Hold the middle, and only charge a rival whose back is to the sea.
        if (gap(foe) < 2.2 && me.rest <= 0 && foe.x * dx + foe.z * dz > 0) { x = dx / gap(foe); z = dz / gap(foe); hit = true }
      }
      p.hold(x > 0.35 ? 'KeyD' : x < -0.35 ? 'KeyA' : '', z > 0.35 ? 'KeyS' : z < -0.35 ? 'KeyW' : '')
      if (hit && g.phase === 'playing') p.tap('Space')
    },
    // Walk off the edge.
    lose: () => (g, p) => { p.hold('KeyS') },
    rules(g, p) {
      p.hold('KeyW'); p.run(1); p.hold()
      const still = Math.hypot(g.you.vx, g.you.vz) < 0.01
      p.run(5, g => g.phase === 'playing')
      p.run(0.6)
      p.hold('KeyW'); p.tap('Space'); p.run(0.05)
      const slid = Math.hypot(g.you.vx, g.you.vz) > 5, rest = g.you.rest
      p.run(0.1); p.tap('Space')
      const waits = g.you.rest < rest
      p.hold()
      return { 'nobody moves during the count': still, 'a slide launches you': slid, 'you have to rest before the next one': waits }
    },
  },

  'sunken-prism': {
    win: () => {
      const answers = [[0, 1, 2], [0, 2, 3, 4], [0, 1, 3, 4, 5]]
      return (g, p) => {
        if (g.phase !== 'playing') return true
        const left = answers[g.chamber]
        if (!left.length || g.solvedFor) { p.hold(); return false }
        const [column, row] = g.CHAMBERS[g.chamber].mirrors[left[0]], at = g.place(column, row)
        const turn = p.wrap(Math.atan2(g.position.x - at.x, g.position.z - at.z) - g.yaw)
        p.aim(turn)
        if (g.facing === left[0] && Math.abs(turn) < 0.3) { p.hold(); p.tap('KeyE'); left.shift(); return false }
        // Sidestep now and then so nothing in the way can block the walk for good.
        p.hold(Math.abs(turn) < 0.6 ? 'KeyW' : '', Math.floor(g.clock / 1.5) % 3 === 0 ? 'KeyD' : '')
      }
    },
    // Fiddle with one mirror until the turns are gone.
    lose: () => {
      let frame = 0
      return (g, p) => {
        const [column, row] = g.CHAMBERS[0].mirrors[1], at = g.place(column, row)
        const turn = p.wrap(Math.atan2(g.position.x - at.x, g.position.z - at.z) - g.yaw)
        p.aim(turn)
        p.hold(g.facing !== 1 && Math.abs(turn) < 0.6 ? 'KeyW' : '')
        if (g.facing === 1 && ++frame % 20 === 0) p.tap('KeyE')
      }
    },
    rules(g, p) {
      const turns = g.turns, before = g.states.join()
      p.tap('KeyE')
      const far = g.facing >= 0 || (g.turns === turns && g.states.join() === before)
      p.run(20, (g, p) => {
        const [column, row] = g.CHAMBERS[0].mirrors[1], at = g.place(column, row)
        const turn = p.wrap(Math.atan2(g.position.x - at.x, g.position.z - at.z) - g.yaw)
        p.aim(turn)
        p.hold(Math.abs(turn) < 0.6 ? 'KeyW' : '')
        return g.facing === 1
      })
      p.hold()
      const was = g.states[1]
      p.tap('KeyE')
      return { 'mirrors out of reach stay put': far, 'a turn flips one mirror and is spent': g.states[1] !== was && g.turns === turns - 1 }
    },
  },
}
