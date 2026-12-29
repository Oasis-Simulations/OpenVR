import { Vector3 as V } from 'three'

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const horizontal = (a, b) => new V(b.x - a.x, 0, b.z - a.z).normalize()

// Prefer unoccupied entry points and rotate through unused doors, cover and
// stairs. A freshly marked route gets priority over automatically sampled ones.
export function assignEntry(game, bot, player, initial = false) {
  const { routes } = game.layout
  let best = -Infinity, entry
  for (const r of routes) {
    const p = r.path[0], distance = dist(p, player)
    if (distance < 1.12 || game.bots.some(b => b !== bot && b.hp > 0 && b.route && dist(b.p, p) < 1.04)) continue
    const inView = horizontal(player, p).dot(game.forward)
    const unused = r.used == null ? 6 : Math.min(5, (game.time - r.used) * .55)
    const preference = r.kind === 'stairs' ? 6 : r.kind === 'cover' ? 4 : r.kind === 'spot' ? 3 : 0
    const score = unused + preference + (initial && r.manual ? 14 : 0) + (initial ? inView * 4 : -inView * 1.85)
      - (r === bot.route ? 9 : 0) - Math.max(0, distance - 4) + Math.random() * (initial ? .35 : 2.7)
    if (score > best) { entry = r; best = score }
  }
  if (!entry) return false
  bot.route = entry
  entry.used = game.time
  bot.p.copy(entry.path[0])
  bot.home = bot.p.clone()
  bot.waypoint = 1
  bot.peek = null
  bot.duck = entry.kind === 'cover' ? 1.38 : 0
  bot.wait = entry.kind === 'cover' ? .46 + Math.random() * .36 : 0
  bot.walk = bot.strafe = bot.steps = 0
  bot.facing = horizontal(bot.p, player)
  return true
}

function travel(bot, target, speed, dt, layout, onSteps) {
  const diff = target.clone().sub(bot.p)
  const d = diff.length()
  if (d < .015) return true
  const next = bot.p.clone().addScaledVector(diff, Math.min(1, speed * dt / d))
  if (!onSteps && !layout.clear(next, .22)) return true
  bot.p.copy(next)
  return d <= speed * dt
}

// Re-evaluate sightlines from candidate peeks, rather than strafing blindly into a wall.
function peek(game, bot, player, canSee) {
  const home = bot.home
  const toEye = horizontal(home, player)
  const right = new V(toEye.z, 0, -toEye.x)
  let best = -Infinity, chosen = home
  for (const side of [bot.step, -bot.step]) for (const dx of [.55, .92, 1.34, 1.82]) {
    const p = home.clone().addScaledVector(right, side * dx)
    if (dist(p, player) < 1.25 || game.bots.some(b => b !== bot && dist(p, b.p) < .83)) continue
    let reachable = true
    for (let i = 1; i <= 6 && reachable; i++) reachable = game.layout.clear(home.clone().lerp(p, i / 6), .23)
    if (!reachable) continue
    const score = (canSee(p, player) ? 6 : 0) + (side === bot.step ? 1 : 0) + Math.random() - dx * .25
    if (score > best) { best = score; chosen = p }
  }
  return chosen
}

export function roomMotion(game, bot, dt, player, canSee) {
  const { route, home } = bot
  if (!route) return
  const stairs = route.kind === 'stairs'
  const path = route.path
  bot.wait -= dt
  if (bot.wait > 0) return
  const hiding = route.kind === 'cover' && (bot.returning || bot.blind || bot.flinch > .75)
  bot.duck += ((hiding ? 1.38 : 0) - bot.duck) * Math.min(1, dt * 7)
  if (bot.waypoint < path.length) {
    const destination = path[bot.waypoint]
    if (travel(bot, destination, stairs ? 1.15 : 1.76, dt, game.layout, stairs)) {
      bot.waypoint++
      if (stairs && bot.waypoint === path.length) home.copy(bot.p)
    }
    return
  }
  if (stairs && Math.abs(home.y) > .1) {
    // Stay on the elevated landing. Descend a few treads before reappearing.
    const last = path.length - 1
    const target = path[bot.returning ? Math.max(0, last - 3) : last]
    if (travel(bot, target, 1.1, dt, game.layout, true)) {
      bot.returning = !bot.returning
      bot.wait = .9 + Math.random() * 1.1
    }
    return
  }
  if (hiding) bot.returning = true
  if (!bot.peek) bot.peek = peek(game, bot, player, canSee)
  const target = bot.returning ? home : bot.peek
  if (travel(bot, target, bot.blind ? 1.1 : 1.65, dt, game.layout, false)) {
    bot.wait = bot.returning ? .42 + Math.random() * .36 : 1.15 + Math.random() * .85
    if (bot.returning) { bot.peek = null; bot.step *= -1 }
    bot.returning = !bot.returning
  }
}
