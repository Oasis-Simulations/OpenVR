import { Box3, Ray, Sphere, Vector3 as V } from 'three'

import { assignEntry, roomMotion } from './encounters.js'

export const guns = [
  { name: 'Phantom', kind: 'Suppressed rifle', cost: 2900, mag: 30, rate: 11, reload: 2.5, body: 39, head: 156, spread: .014, kick: .013, auto: true },
  { name: 'Vandal', kind: 'Assault rifle', cost: 2900, mag: 25, rate: 9.75, reload: 2.5, body: 40, head: 160, spread: .021, kick: .021, auto: true },
  { name: 'Deagle', kind: 'Heavy sidearm', cost: 800, mag: 6, rate: 4, reload: 1.85, body: 55, head: 159, spread: .029, kick: .065, auto: false },
]
export const kits = [
  { name: 'Cinder', color: '#ffad5d', abilities: ['Curve flash', 'Firebomb', 'Firewall'], times: [5, 8, 10],
    info: ['Blind around corners. Hold aim to bend left.', 'Burn a patch of ground. Stand in it to heal.', 'Raise a burning screen to cut enemy sight.'] },
  { name: 'Umbra', color: '#ca91ff', abilities: ['Evil eye', 'Siphon', 'Phase'], times: [7, 5, 9],
    info: ['A floating eye blinds rivals who see it.', 'Absorb a recent elimination to heal 60 HP.', 'Evade damage for 2.5s. Firing is disabled.'] },
]
export const names = ['Circuit', 'Kite', 'Bastion', 'Vesper']
export const goal = 15
export const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))
export const flat = dir => new V(dir.x, 0, dir.z).normalize()
const raised = (p, h) => new V(p.x, p.y + h, p.z)
const ray = new Ray(), hit = new V(), target = new Box3(), skull = new Sphere()
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const nearLine = (a, b, p) => {
  const ab = b.clone().sub(a)
  const fraction = clamp(p.clone().sub(a).dot(ab) / (ab.lengthSq() || 1))
  return distance(a.clone().addScaledVector(ab, fraction), p)
}

export function solid(boxes) {
  return boxes.map(b => new Box3(new V(b.minX, -1, b.minZ), new V(b.maxX, b.height, b.maxZ)))
}

// Resolve one axis at a time, so a diagonal input slides along the free edge.
export function move(boxes, p, dx, dz, radius = .34) {
  for (const axis of ['x', 'z']) {
    const other = axis === 'x' ? 'z' : 'x'
    const step = axis === 'x' ? dx : dz
    if (!step) continue
    const old = p[axis]
    p[axis] += step
    for (const { min, max } of boxes) {
      if (p[other] <= min[other] - radius || p[other] >= max[other] + radius) continue
      if (old <= min[axis] - radius && p[axis] > min[axis] - radius) p[axis] = min[axis] - radius
      if (old >= max[axis] + radius && p[axis] < max[axis] + radius) p[axis] = max[axis] + radius
    }
  }
  return p
}

export function limit(boxes, origin, dir, max = 48) {
  ray.set(origin, dir)
  if (!boxes.floorY) {
    if (dir.y < 0) max = Math.min(max, Math.max(0, -origin.y / dir.y))
  } else {
    // All directions can intersect a staircase. Stop a ray leaving a lower
    // stairwell through the landing, even when it is travelling upwards.
    const end = Math.min(max, 18)
    for (let t = 0; t <= end; t += .055) {
      const y = origin.y + dir.y * t
      if (y > 3.7 && dir.y >= 0) break
      if (y <= boxes.floorY(origin.x + dir.x * t, origin.z + dir.z * t)) { max = t; break }
    }
  }
  for (const box of boxes) {
    if (box.containsPoint(origin)) return 0
    if (ray.intersectBox(box, hit)) max = Math.min(max, hit.distanceTo(origin))
  }
  return max
}

export function visible(boxes, a, b) {
  const delta = b.clone().sub(a)
  const d = delta.length()
  if (d < .001) return true
  return limit(boxes, a, delta.normalize(), d) >= d - .001
}

function blockedByFire(effects, a, b) {
  for (const e of effects) {
    if (e.type !== 'wall') continue
    const ax = b.x - a.x, az = b.z - a.z, bx = e.end.x - e.p.x, bz = e.end.z - e.p.z
    const den = ax * bz - az * bx
    if (Math.abs(den) < 1e-5) continue
    const x = e.p.x - a.x, z = e.p.z - a.z
    const t = (x * bz - z * bx) / den, u = (x * az - z * ax) / den
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return true
  }
  return false
}

export function trace(boxes, bots, origin, dir) {
  let d = limit(boxes, origin, dir), victim, head = false
  for (const b of bots) {
    if (b.hp <= 0 || b.hidden) continue
    const lower = .68 * (b.duck ?? 0)
    target.min.set(b.p.x - .254, b.p.y + .06, b.p.z - .21)
    target.max.set(b.p.x + .254, b.p.y + 1.48 - lower, b.p.z + .21)
    skull.set(raised(b.p, 1.665 - lower), .18)
    if (ray.intersectBox(target, hit) && hit.distanceTo(origin) < d) {
      d = hit.distanceTo(origin)
      victim = b
      head = false
    }
    if (ray.intersectSphere(skull, hit) && hit.distanceTo(origin) < d) {
      d = hit.distanceTo(origin)
      victim = b
      head = true
    }
  }
  const point = origin.clone().addScaledVector(dir, d)
  const leg = victim && !head && point.y < victim.p.y + .78 - .42 * (victim.duck ?? 0)
  return { point, victim, head, leg, d }
}

// Build a small visibility graph around cover so rivals can flank a hidden player.
function routes(boxes, spawns) {
  const expanded = boxes.map(b => b.clone().expandByScalar(.339))
  const nodes = spawns.map(p => raised(p, .15))
  for (const b of boxes) {
    for (const x of [b.min.x - .45, b.max.x + .45]) for (const z of [b.min.z - .45, b.max.z + .45]) {
      const p = new V(x, .15, z)
      if (Math.abs(x) < 12 && z > -15 && z < 12 && !expanded.some(b => b.containsPoint(p))) nodes.push(p)
    }
  }
  const edges = nodes.map(a => nodes.map(b => visible(expanded, a, b) ? a.distanceTo(b) : Infinity))
  for (let i = 0; i < nodes.length; i++) for (const row of edges) {
    for (let k = 0; k < nodes.length; k++) row[k] = Math.min(row[k], row[i] + edges[i][k])
  }
  return (p, dest) => {
    const a = raised(p, .15), b = new V(dest.x, .15, dest.z)
    if (visible(expanded, a, b)) return dest
    const ends = nodes.map((n, i) => visible(expanded, n, b) ? i : -1).filter(i => i >= 0)
    let nearest = Infinity, waypoint = dest
    nodes.forEach((n, i) => {
      const start = a.distanceTo(n)
      if (start < .12 || !visible(expanded, a, n)) return
      for (const j of ends) {
        const cost = start + edges[i][j] + nodes[j].distanceTo(b)
        if (cost < nearest) { nearest = cost; waypoint = n }
      }
    })
    return waypoint
  }
}

export class Match {
  constructor(arena, room = false, emit = () => {}) {
    this.boxes = solid(arena.boxes)
    this.spawns = arena.spawns
    this.room = room
    this.route = room ? null : routes(this.boxes, this.spawns)
    this.emit = emit
    this.forward = new V(0, 0, -1)
    this.kit = 0
    this.selected = 0
    this.rifle = 0
    this.pistol = false
    this.cash = 2100
    this.reset()
  }

  reset() {
    this.time = this.kills = this.deaths = this.streak = this.dead = this.invuln = 0
    this.spread = this.reload = this.next = this.hit = this.hurt = this.phase = 0
    this.feed = []
    this.recoilX = this.recoilY = this.burst = this.selfFlash = 0
    this.pulled = false
    this.hp = 100
    this.cool = [0, 0, 0, 0, 0, 0]
    this.clips = guns.map(g => g.mag)
    this.reserve = guns.map(g => 3 * g.mag)
    this.effects = []
    this.bots = this.spawns.slice(0, this.room ? 2 : 3).map((p, index) => ({
      index, p: p.clone(), hp: 125, blind: 0, shot: 1.75 + .5 * index, fire: 0, death: 0,
      step: index % 2 ? 1 : -1, change: 1 + index * .25, walk: 0, routeTime: 0, visible: true,
      flinch: 0, duck: 0, strafe: 0, steps: 0, salvo: 0,
    }))
  }

  setRoom(layout, player, fresh) {
    this.layout = layout
    this.boxes = solid(layout.boxes)
    if (layout.hasSteps) this.boxes.floorY = layout.floorY
    this.spawns = layout.routes.map(r => r.path[0])
    if (fresh) {
      // Keep the score and loadout when repositioning rivals from pause.
      for (const b of this.bots) { b.route = null; b.returning = false }
    }
    for (const b of this.bots) {
      if (!fresh && b.route && !b.hidden) {
        if (b.route.kind !== 'stairs' && layout.clear(b.p, .2) && layout.clear(b.home, .2)) continue
        if (b.route.kind === 'stairs' && layout.routes.some(r => r.kind === 'stairs' &&
          r.path[0].distanceTo(b.route.path[0]) < .2 && r.path.at(-1).distanceTo(b.route.path.at(-1)) < .2)) continue
      }
      b.hidden = !assignEntry(this, b, player, true)
      b.shot = 1.55 + b.index * .32
    }
  }

  get gun() { return guns[this.selected] }
  get abilities() { return kits[this.kit] }
  get over() { return this.kills >= goal || this.deaths >= goal }
  get soul() { return this.effects.findLast(e => e.type === 'soul') }
  owns(i) { return i === 2 ? this.pistol : this.rifle === i }

  buy(i) {
    if (!this.owns(i)) {
      const trade = i === 2 ? 0 : guns[this.rifle].cost
      if (this.cash + trade < guns[i].cost) return false
      this.cash += trade - guns[i].cost
      if (i === 2) this.pistol = true
      else this.rifle = i
    }
    this.selected = i
    if (!this.clips[i] && !this.reserve[i]) this.reserve[i] = 3 * guns[i].mag
    this.reload = this.spread = this.recoilX = this.recoilY = this.burst = 0
    this.emit('equip')
    return true
  }

  load() {
    if (this.dead || this.reload || this.clips[this.selected] === this.gun.mag || !this.reserve[this.selected]) return
    this.reload = this.gun.reload
    this.emit('reload')
  }

  fx(type, p, life, args) {
    const e = { type, p: p.clone(), life, age: 0, ...args }
    this.effects.push(e)
    return e
  }

  damage(bot, n, head = false, source = this.gun.name) {
    if (bot.hp <= 0 || bot.hidden || this.over) return
    bot.hp -= n
    bot.flinch = 1
    this.hit = .13
    this.headshot = head
    if (bot.hp > 0) return
    this.kills++
    this.cash = Math.min(9000, this.cash + 300)
    this.streak++
    this.hit = .27
    bot.death = 2.4
    if (this.kit) this.fx('soul', raised(bot.p, 1.1), 6)
    this.feed.unshift({ left: 'You', right: names[bot.index], source, head, time: this.time })
    this.emit('kill')
  }

  trigger(down, ...args) {
    if (down && (!this.pulled || this.gun.auto)) this.shoot(...args)
    this.pulled = down
  }

  shotDirection(dir) {
    const side = new V(-dir.z, 0, dir.x).normalize()
    const up = new V().crossVectors(side, dir)
    return dir.clone().addScaledVector(side, this.recoilX).addScaledVector(up, this.recoilY).normalize()
  }

  shoot(origin, dir, muzzle, aiming, moving) {
    if (this.dead || this.next > 0 || this.reload || this.phase || this.over) return
    const i = this.selected, gun = this.gun
    if (!this.clips[i]) { this.load(); return }
    this.clips[i]--
    this.next = 1 / gun.rate
    const err = (this.spread + (moving ? .02 : 0)) * (aiming ? .4 : 1)
    const aim = this.shotDirection(dir)
    if (err) aim.add(new V(Math.random() - .5, Math.random() - .5, Math.random() - .5).multiplyScalar(err)).normalize()
    // Aim through the sights, but a barrel behind cover cannot shoot through it.
    const sight = trace(this.boxes, this.bots, origin, aim)
    const blocked = !visible(this.boxes, origin, muzzle)
    const shot = blocked
      ? trace(this.boxes, this.bots, origin, muzzle.clone().sub(origin).normalize())
      : sight.d < origin.distanceTo(muzzle) ? sight
      : trace(this.boxes, this.bots, muzzle, sight.point.clone().sub(muzzle).normalize())
    const { point, victim, head, leg } = shot
    const d = point.distanceTo(origin)
    this.spread = Math.min(gun.spread * 1.7, this.spread + gun.spread * .84)
    this.burst++
    const amount = gun.kick * (aiming ? .62 : 1)
    this.recoilY = Math.min(.095, this.recoilY + amount)
    this.recoilX = clamp(this.recoilX + amount * Math.sin(this.burst * .71) * .55, -.045, .045)
    this.fx('tracer', blocked ? origin : muzzle, .055, { end: point })
    this.fx('spark', point, .135, { flesh: !!victim })
    this.emit('shot', i)
    if (victim) {
      const scale = (i === 0 && d > 15 ? .9 : i === 2 && d > 20 ? .85 : 1) * (leg ? .72 : 1)
      this.damage(victim, (head ? gun.head : gun.body) * scale, head)
    }
    if (!this.clips[i]) this.load()
  }

  cast(slot, origin, dir, left, kit = this.kit) {
    const key = kit * 3 + slot
    if (this.dead || this.cool[key] || this.phase || this.over) return
    const f = flat(dir)
    if (!f.lengthSq()) f.z = -1
    const r = new V(-f.z, 0, f.x)
    if (key === 0) {
      this.fx('curve', origin, .52, { start: origin.clone(), dir: dir.clone(), side: r.multiplyScalar(left ? -1 : 1) })
    } else if (key === 1) {
      this.fx('bomb', origin, 3, { v: dir.clone().multiplyScalar(this.room ? 4 : 10.8).add(new V(0, 2.9, 0)) })
    } else if (key === 2) {
      const ground = new V(origin.x, .06, origin.z)
      const reach = Math.min(this.room ? 1.25 : 4.5, limit(this.boxes, ground, f) - .1)
      if (reach < .15) { this.emit('note', 'Aim away from cover'); return }
      const mid = ground.addScaledVector(f, reach)
      const w = this.room ? 1.65 : 4.5
      const end = mid.clone().addScaledVector(r, limit(this.boxes, mid, r, w))
      r.negate()
      this.fx('wall', mid.addScaledVector(r, limit(this.boxes, mid, r, w)), 5, { end })
    } else if (key === 3) {
      const p = origin.clone().addScaledVector(dir, this.room ? 1.4 : 4.7)
      p.y = clamp(p.y + .47, .8, 3.5)
      this.fx('eye', origin, 3.6, { start: origin.clone(), end: p })
    } else if (key === 4) {
      const soul = this.soul
      if (!soul) { this.emit('note', 'Eliminate a rival first'); return }
      if (this.hp === 100) { this.emit('note', 'Health full'); return }
      this.hp = Math.min(100, this.hp + 60)
      this.fx('drain', soul.p, .5, { end: origin.clone() })
      this.effects.splice(this.effects.indexOf(soul), 1)
    } else this.phase = 2.5
    this.cool[key] = kits[kit].times[slot]
    this.emit('ability', key)
    return true
  }

  exposure(bot, orb, player) {
    if (bot.hp <= 0 || bot.hidden) return 0
    const eye = raised(bot.p, 1.65 - bot.duck * .68)
    const offset = orb.clone().sub(eye), range = offset.length()
    if (range > 17 || !visible(this.boxes, eye, orb) || blockedByFire(this.effects, eye, orb)) return 0
    const facing = bot.facing ?? flat(player.clone().sub(eye))
    const angle = facing.dot(flat(offset))
    return clamp((angle + .2) * 1.4) * clamp((18 - range) / 9)
  }

  updateEffects(dt, player) {
    for (const e of [...this.effects]) {
      e.age += dt
      if (e.type === 'eye') {
        e.p.lerpVectors(e.start, e.end, 1 - (1 - clamp(e.age / .21)) ** 3)
      }
      if (e.type === 'curve' || e.type === 'bomb') {
        let step
        if (e.type === 'curve') {
          // Leave room for the player's outstretched hand in a tight playspace.
          const t = clamp(e.age / e.life), range = this.room ? .31 : 1
          step = e.start.clone().addScaledVector(e.dir, Math.sin(t * 1.75) * 3.8 * range)
            .addScaledVector(e.side, clamp((t - .24) / .76) ** 2 * 2.75 * range).sub(e.p)
        } else {
          e.v.y -= 10 * dt
          step = e.v.clone().multiplyScalar(dt)
        }
        const len = step.length(), dir = step.normalize()
        const max = limit(this.boxes, e.p, dir, len)
        e.p.addScaledVector(dir, Math.max(0, max - .001))
        if (max < len || e.age >= e.life) {
          e.age = e.life
          if (e.type === 'bomb') {
            e.p.y = (this.boxes.floorY?.(e.p.x, e.p.z) ?? 0) + .035
            this.fx('burn', e.p, 5, { radius: this.room ? 1.22 : 2.85 })
            this.emit('burn')
          } else {
            this.fx('flash', e.p, .32)
            this.emit('burst')
            for (const bot of this.bots) {
              const amount = this.exposure(bot, e.p, player)
              if (amount) bot.blind = Math.max(bot.blind, .26 + 2.1 * amount)
            }
            const glance = e.p.clone().sub(player).normalize().dot(this.forward)
            if (glance > .67 && visible(this.boxes, player, e.p) && !blockedByFire(this.effects, player, e.p)) {
              this.selfFlash = .65 * clamp((glance - .67) * 3)
            }
          }
        }
      }
      if (e.type === 'eye' || e.type === 'burn' || e.type === 'wall') {
        for (const bot of this.bots) {
          if (bot.hp <= 0 || bot.hidden) continue
          if (e.type === 'eye' && e.age > .065 && this.exposure(bot, e.p, player) > .05) bot.blind = Math.max(bot.blind, .28)
          if (e.type === 'burn' && distance(bot.p, e.p) <= e.radius && visible(this.boxes, e.p, raised(bot.p, .15))) {
            this.damage(bot, dt * 73, false, 'Firebomb')
          }
          if (e.type === 'wall' && nearLine(e.p, e.end, bot.p) < .42) this.damage(bot, dt * 90, false, 'Firewall')
        }
        if (!this.dead && e.type === 'burn' && distance(player, e.p) < e.radius && visible(this.boxes, e.p, player)) {
          this.hp = Math.min(100, this.hp + dt * 18)
        }
      }
    }
    this.effects = this.effects.filter(e => e.age < e.life)
  }

  respawn(bot, player) {
    if (this.layout) {
      if (!assignEntry(this, bot, player)) { bot.death = .25; bot.hidden = true; return }
      bot.hidden = false
    } else {
      const scores = this.spawns.map(p => {
        const occupied = this.bots.some(other => bot !== other && distance(p, other.p) < 1.6)
        const concealed = !visible(this.boxes, player, raised(p, 1.65))
        const behind = flat(p.clone().sub(player)).dot(this.forward) < .28
        return (occupied ? -100 : 0) + Math.min(9, distance(p, player)) + Math.random() * 2.5 +
          (concealed ? 4 : behind ? 2 : 0)
      })
      bot.p.copy(this.spawns[scores.indexOf(Math.max(...scores))])
    }
    const unused = names.map((_, i) => i).filter(i => !this.bots.some(other => other.index === i))
    Object.assign(bot, { index: unused[0] ?? bot.index, blind: 0, hp: 125, shot: 1.5, fire: 0, routeTime: 0, walk: 0, death: 0, returning: false, salvo: 0, flinch: 0, strafe: 0 })
  }

  updateBot(bot, dt, player, moving) {
    if (bot.hp <= 0) {
      bot.death -= dt
      if (bot.death <= 0) this.respawn(bot, player)
      return
    }
    if (bot.hidden) return
    const toPlayer = flat(player.clone().sub(bot.p))
    const d = distance(player, bot.p)
    const eye = raised(bot.p, 1.6 - .68 * bot.duck)
    const sees = visible(this.boxes, eye, player)
    bot.visible = sees && !blockedByFire(this.effects, eye, player)
    bot.fire = Math.max(0, bot.fire - dt * 9)
    bot.flinch = Math.max(0, bot.flinch - dt * 5.3)
    bot.facing ??= toPlayer.clone()
    if (!bot.blind) bot.facing.lerp(toPlayer, 1 - Math.exp(-dt * 9)).normalize()
    bot.blind = Math.max(0, bot.blind - dt)
    bot.change -= dt
    if (bot.change <= 0) {
      bot.step *= -1
      bot.change = .85 + Math.random() * 1.35
    }
    const before = bot.p.clone()
    if (this.layout) {
      roomMotion(this, bot, dt, player, (p, dest) => visible(this.boxes, raised(p, 1.6), dest))
    } else if (!this.room) {
      const velocity = new V(toPlayer.z, 0, -toPlayer.x).multiplyScalar(bot.step * (bot.blind ? .36 : 1.06))
      if (!sees && !bot.blind) {
        bot.routeTime -= dt
        if (bot.routeTime <= 0 || distance(bot.p, bot.goal) < .16) {
          bot.goal = this.route(bot.p, player).clone()
          bot.routeTime = .48
        }
        velocity.copy(flat(bot.goal.clone().sub(bot.p))).multiplyScalar(2.1)
      } else if (d > 12 || d < 4) velocity.addScaledVector(toPlayer, d > 12 ? 1.15 : -1.6)
      for (const other of this.bots) {
        if (other !== bot && distance(other.p, bot.p) < 1.1) velocity.addScaledVector(flat(bot.p.clone().sub(other.p)), 1.8)
      }
      move(this.boxes, bot.p, velocity.x * dt, velocity.z * dt)
      if (bot.p.distanceTo(before) < .1 * dt) bot.step *= -1
    }
    bot.walk = clamp(bot.p.distanceTo(before) / dt)
    bot.strafe = clamp((toPlayer.z * (bot.p.x - before.x) - toPlayer.x * (bot.p.z - before.z)) / dt, -1, 1)
    bot.steps += bot.p.distanceTo(before)
    if (bot.steps > .67) { bot.steps = 0; this.emit('step', bot.p) }
    const mouth = raised(bot.p, 1.43 - .68 * bot.duck)
    const chest = player.clone().add(new V(0, -.25, 0))
    if (!bot.visible || bot.blind || this.invuln || this.phase || this.dead || bot.facing.dot(toPlayer) < .88 ||
      !visible(this.boxes, mouth, chest) || blockedByFire(this.effects, mouth, chest)) {
      bot.salvo = 0
      bot.shot = Math.max(.44, bot.shot)
      return
    }
    bot.shot -= dt
    if (bot.shot > 0) return
    if (bot.salvo) { bot.salvo--; bot.shot = .12 + Math.random() * .04 }
    else { bot.salvo = Math.random() < .5 ? 1 : 2; bot.shot = 1.24 + Math.random() * .91 }
    bot.fire = 1
    const accurate = Math.random() < (moving ? .15 : .28) + Math.min(this.kills * .008, .09)
    const end = player.clone()
    if (!accurate) end.x += Math.random() > .5 ? .8 : -.8
    end.y -= .33
    this.fx('tracer', mouth.addScaledVector(toPlayer, .66), .095, { end, enemy: true })
    this.emit('enemy', bot.p)
    if (!accurate) return
    this.hurt = .38
    this.from = bot.p.clone()
    this.hp = Math.max(0, this.hp - 14)
    if (!this.hp) {
      this.dead = 2
      this.deaths++
      this.streak = 0
      this.feed.unshift({ left: names[bot.index], right: 'You', source: 'Rifle', time: this.time })
      this.emit('down')
    }
  }

  update(dt, player, moving) {
    if (!dt || this.over) return
    this.time += dt
    this.feed = this.feed.filter(k => this.time - k.time < 4.5).slice(0, 4)
    for (const key of ['next', 'hit', 'invuln', 'hurt', 'phase', 'selfFlash']) this[key] = Math.max(0, this[key] - dt)
    this.cool = this.cool.map(t => Math.max(0, t - dt))
    if (!this.next) {
      this.spread = Math.max(0, this.spread - dt * .16)
      this.recoilX *= Math.exp(-dt * 16)
      this.recoilY *= Math.exp(-dt * 16)
      if (!this.spread) this.burst = 0
    }
    if (this.reload) {
      const previous = this.reload
      this.reload = Math.max(0, this.reload - dt)
      for (const [portion, effect] of [[.31, 'insert'], [.15, 'rack']]) {
        const cue = portion * this.gun.reload
        if (previous > cue && this.reload <= cue) this.emit(effect)
      }
      if (!this.reload) {
        const i = this.selected, n = Math.min(this.gun.mag - this.clips[i], this.reserve[i])
        this.clips[i] += n
        this.reserve[i] -= n
        this.emit('equip')
      }
    }
    if (this.dead) {
      this.dead = Math.max(0, this.dead - dt)
      if (!this.dead) {
        this.hp = 100
        this.reload = 0
        this.cool.fill(0)
        this.clips = guns.map(g => g.mag)
        this.reserve = guns.map(g => 3 * g.mag)
        this.invuln = 2
        this.emit('respawn')
      }
    }
    this.updateEffects(dt, player)
    for (const bot of this.bots) if (!this.over) this.updateBot(bot, dt, player, moving)
  }
}
