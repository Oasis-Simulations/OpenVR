// What each sample has to do on desktop and in VR. `game` is the driver from
// ports.mjs. Callbacks passed to read() and until() run in the page and receive
// the state object that the original, unconverted game exposes for its own tests.

/** Most games open with a title card and start on Space. */
async function start(game, phase = 'playing') {
  await game.key('Space')
  await game.until('start', (g, phase) => g.phase === phase, phase)
}

export const plays = {
  'ember-isles': {
    checks: 'sail, throw an ember',
    async desktop(game) {
      await start(game)
      await game.key('KeyW', 700)
      await game.until('sail', g => g.position.z < -17.2)
    },
    async vr(game) {
      const from = await game.read(g => ({ x: g.position.x, z: g.position.z }))
      await game.stick('left', 0, -1)
      await game.until('sail from the left stick', (g, from) => g.speed > 2 && Math.hypot(g.position.x - from.x, g.position.z - from.z) > 1, from)
      const heading = await game.read(g => g.heading)
      await game.stick('left', -1, 0)
      await game.until('steer left', (g, heading) => g.heading > heading + 0.1, heading)
      await game.stick('left', 0, 0)
      await game.hold('right', 'trigger')
      await game.until('throw an ember', g => g.reload > 0)
      await game.hold('right', 'trigger', 0)
    },
    // Nobody is steering now, so the boat has to lose speed.
    after: game => game.until('slow down after VR', g => g.speed < 1.5),
  },

  'night-curator': {
    checks: 'aim, walk, crouch',
    async desktop(game) {
      await start(game)
      const z = await game.read(g => g.position.z)
      await game.key('KeyW', 400)
      await game.until('walk forward', (g, z) => g.position.z < z - 0.5, z)
    },
    async vr(game) {
      await game.aim(0.6, 0.1)
      await game.until('aim where the controller points', g => Math.abs(g.yaw - 0.6) < 0.15)
      // Turning the head must not turn the character.
      await game.head({ quaternion: [0, Math.sin(-0.4), 0, Math.cos(-0.4)] })
      await game.frames(20)
      await game.until('keep its aim', g => Math.abs(g.yaw - 0.6) < 0.15)
      await game.head({ quaternion: [0, 0, 0, 1] })
      const from = await game.read(g => ({ x: g.position.x, z: g.position.z }))
      await game.stick('left', 0, -1)
      await game.until('walk from the left stick', (g, from) => Math.hypot(g.position.x - from.x, g.position.z - from.z) > 0.6, from)
      await game.stick('left', 0, 0)
      await game.hold('right', 'b-button')
      await game.until('crouch', g => g.crouched && g.height < 1.2)
      await game.hold('right', 'b-button', 0)
      await game.until('stand up', g => !g.crouched)
    },
  },

  'crow-keeper': {
    checks: 'aim, fire, reload',
    async desktop(game) {
      await start(game)
      await game.key('Space')
      await game.until('fire', g => g.ammo === 5)
    },
    async vr(game) {
      await game.aim(-0.5, 0.3)
      await game.until('aim the popgun', g => Math.abs(g.yaw + 0.5) < 0.15 && Math.abs(g.pitch - 0.3) < 0.2)
      const ammo = await game.read(g => g.ammo)
      await game.tap('right', 'trigger')
      await game.until('fire', (g, ammo) => g.ammo === ammo - 1, ammo)
      await game.tap('left', 'x-button')
      await game.until('reload', g => g.reloading > 0)
      await game.until('finish reloading', g => g.ammo === 6)
    },
  },

  moonbowl: {
    checks: 'point at a tub, fill the bowl',
    async desktop(game) {
      await start(game, 'serving')
      await game.key('KeyA')
      await game.until('select the next tub', g => g.targets[g.selected].kind === 'egg')
    },
    async vr(game) {
      // Aim at two different tubs and take one serving from each.
      for (const kind of ['noodles', 'fishcake']) {
        const { yaw, pitch } = await game.read((g, kind) => {
          const { position } = g.targets.find(t => t.kind === kind).group, eye = g.camera.position
          const x = position.x - eye.x, y = position.y + 0.08 - eye.y, z = position.z - eye.z
          return { yaw: Math.atan2(-x, -z), pitch: Math.atan2(y, Math.hypot(x, z)) }
        }, kind)
        await game.aim(yaw, pitch)
        await game.until('select ' + kind, (g, kind) => g.targets[g.selected].kind === kind, kind)
        await game.tap('right', 'trigger')
        await game.until('add ' + kind, (g, kind) => g.bowl.includes(kind), kind)
      }
    },
  },

  'marble-cloister': {
    checks: 'roll, hop',
    async desktop(game) {
      await start(game)
      await game.key('KeyW', 300)
      await game.until('roll forward', g => g.velocity.z < -0.5 || g.position.z < 1.8)
    },
    async vr(game) {
      // Start over with X, then stay on the first slab.
      await game.tap('left', 'x-button')
      await game.until('restart', g => Math.abs(g.position.z - 2) < 0.2 && g.grounded)
      await game.stick('left', 1, 0)
      await game.until('roll right', g => g.velocity.x > 1)
      await game.stick('left', -1, 0)
      await game.until('roll back', g => g.velocity.x < -0.3)
      await game.stick('left', 0, 0)
      await game.until('settle', g => g.grounded && Math.abs(g.velocity.x) < 0.3)
      await game.hold('right', 'a-button')
      await game.until('hop', g => g.velocity.y > 2 && !g.grounded)
      await game.hold('right', 'a-button', 0)
    },
  },

  'desk-derby': {
    checks: 'drive, steer, boost',
    async desktop(game) {
      await start(game, 'racing')
      await game.key('KeyW', 500)
      await game.until('pull away', g => g.player.speed > 2)
    },
    async vr(game) {
      // Line up again, then take the first straight.
      await game.tap('left', 'x-button')
      await game.until('line up', g => g.phase === 'countdown')
      await game.until('start', g => g.phase === 'racing')
      await game.stick('left', 0, -1)
      await game.until('drive', g => g.player.speed > 5)
      const yaw = await game.read(g => g.player.yaw)
      await game.stick('left', -0.7, -0.7)
      await game.until('steer left', (g, yaw) => g.player.yaw > yaw + 0.15, yaw)
      await game.stick('left', 0, 0)
      const boosts = await game.read(g => g.boosts)
      await game.tap('right', 'a-button')
      await game.until('boost', (g, boosts) => g.boosting > 0 && g.boosts === boosts - 1, boosts)
    },
    after: game => game.until('coast after VR', g => g.boosting <= 0 && g.player.speed < 5),
  },

  'halo-salvage': {
    checks: 'aim, thrust, cut',
    async desktop(game) {
      await start(game, 'flying')
      await game.key('KeyW', 500)
      await game.until('thrust', g => g.velocity.length() > 2)
    },
    async vr(game) {
      await game.aim(0.5, 0.2)
      await game.until('aim the pod', g => Math.abs(g.yaw - 0.5) < 0.15 && Math.abs(g.pitch - 0.2) < 0.2)
      await game.hold('right', 'trigger')
      await game.until('cut', g => g.cutting)
      await game.hold('right', 'trigger', 0)
      await game.until('stop cutting', g => !g.cutting)
      const speed = await game.read(g => g.velocity.length())
      await game.stick('left', 0, -1)
      await game.until('thrust from the left stick', (g, speed) => g.velocity.length() > speed + 3, speed)
      await game.stick('left', 0, 0)
    },
    after: game => game.until('drift to a stop after VR', g => g.velocity.length() < 3),
  },

  'petal-siege': {
    checks: 'change flower, move, plant, grow',
    async desktop(game) {
      await start(game)
      await game.key('Space')
      await game.until('plant', g => g.flowers.length === 1 && g.nectar === 75)
    },
    async vr(game) {
      // A fresh garden puts the trowel on open grass with nothing planted.
      await game.tap('left', 'x-button')
      await game.until('restart', g => !g.flowers.length && g.row === 4)
      const kind = await game.read(g => g.kind)
      await game.tap('right', 'squeeze')
      await game.until('change flower', (g, kind) => g.kind !== kind, kind)
      await game.stick('left', 0, -1)
      await game.until('move the trowel', g => g.row < 4)
      await game.stick('left', 0, 0)
      await game.frames(5)
      await game.tap('right', 'a-button')
      await game.until('plant', g => g.flowers.length === 1 && g.flowers[0].row === g.row && g.flowers[0].kind === g.kind)
      await game.tap('right', 'trigger')
      await game.until('grow the same flower', g => g.flowers.length === 1 && g.flowers[0].level === 2)
    },
  },

  'floe-rumble': {
    checks: 'waddle, slide',
    async desktop(game) {
      await start(game)
      await game.key('KeyW', 300)
      await game.until('waddle', g => g.you.z < 4.5)
    },
    async vr(game) {
      // A fresh round, so rivals have had no time to interfere.
      await game.tap('left', 'x-button')
      await game.until('restart', g => g.phase === 'counting')
      await game.until('start', g => g.phase === 'playing' && g.you.rest <= 0)
      const x = await game.read(g => g.you.x)
      await game.stick('left', -1, 0)
      await game.until('waddle left', (g, x) => g.you.want.x < -0.9 && g.you.x < x - 0.2, x)
      await game.tap('right', 'a-button')
      await game.until('slide', g => g.you.slide > 0 && g.you.vx < -3)
      await game.stick('left', 0, 0)
    },
  },

  'sunken-prism': {
    checks: 'walk, face a mirror, turn it',
    async desktop(game) {
      await start(game)
      await game.key('KeyW', 300)
      await game.until('walk forward', g => g.position.z < 5.6)
    },
    async vr(game) {
      // Walk up to the middle mirror, look at it and turn it with each hand control.
      await game.stick('left', 0, -1)
      await game.until('walk to the mirror', g => g.position.z < 2.4)
      await game.stick('left', 0, 0)
      const yaw = await game.read(g => {
        const [column, row] = g.CHAMBERS[0].mirrors[1], mirror = g.place(column, row)
        return Math.atan2(g.position.x - mirror.x, g.position.z - mirror.z)
      })
      await game.aim(yaw)
      await game.until('face the mirror', g => g.facing === 1)
      await game.tap('right', 'squeeze')
      await game.until('turn the mirror with the grip', g => g.states[1] === 1 && g.turns === 5)
      await game.tap('right', 'trigger')
      await game.until('turn it back with the trigger', g => g.states[1] === 0 && g.turns === 4)
    },
  },
}
