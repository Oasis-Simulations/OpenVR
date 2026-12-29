import { Garage } from './garage.js'
import { Battle } from './battle.js'
import { attributes, pieces } from './parts.js'
import { Ripcord, cpuRip, rpmFor } from './launcher.js'

export const modes = { cpu: 'VS CPU', local: 'Local 2P', solo: 'Solo spin' }
export const difficulties = ['Easy', 'Normal', 'Hard']
export const INTRO = 0.52
export const COUNTDOWN = INTRO + 3
export const SETTLE = 1.45
export function ripGrade(power) {
  return power >= 0.94
    ? 'Perfect rip!'
    : power >= 0.72
      ? 'Great rip!'
      : power >= 0.47
        ? 'Good rip'
        : 'Soft rip'
}
export const SETTINGS_KEY = 'openvr.tops.v1'
const valid = (value, options, fallback) => (options.includes(value) ? value : fallback)

export class Game {
  constructor(save, random = Math.random) {
    this.garage = new Garage(save?.garage)
    this.mode = valid(save?.mode, Object.keys(modes), 'cpu')
    this.level = valid(save?.level, [0, 1, 2], 1)
    this.target = valid(save?.target, [1, 2, 3], 2)
    this.muted = save?.muted === true
    this.random = random
    this.events = []
    this.revision = 0
    this.reset()
  }

  snapshot() {
    const { mode, level, target, muted } = this
    return { mode, level, target, muted, garage: this.garage.snapshot() }
  }

  reset(newMatch = true) {
    if (newMatch) {
      this.score = [0, 0]
      this.round = 1
    }
    this.garage.draft = this.menu = this.pull = this.battle = null
    this.turn = 0
    this.launches = []
    this.count = null
    this.award = 0
    this.personalBest = false
    this.phaseTo('ready')
  }

  phaseTo(phase) {
    this.phase = phase
    this.age = 0
    this.revision++
  }

  label(id) {
    if (this.mode === 'local') return id === 0 ? 'Player 1' : 'Player 2'
    return id === 0 ? 'You' : 'CPU'
  }
  get finished() {
    return this.mode === 'solo' || this.score.includes(this.target)
  }
  get active() {
    return !['ready', 'result', 'handoff'].includes(this.phase)
  }
  get warning() {
    return this.phase === 'battle' && this.battle.windup
  }
  get power() {
    return this.pull?.power ?? 0
  }
  get rpm() {
    if (!this.power) return 0
    return rpmFor(attributes(this.garage.build(this.turn)), this.power)
  }

  nextRound() {
    if (!this.finished) this.round++
    this.reset(this.finished)
  }

  start() {
    if (this.menu || !['ready', 'handoff', 'result'].includes(this.phase)) return
    if (this.phase === 'result') this.nextRound()
    this.count = null
    this.phaseTo('countdown')
    this.events.push({ type: 'lock' })
  }

  grab(time) {
    if (this.menu || this.phase !== 'armed' || this.pull) return false
    this.pull = new Ripcord(time)
    this.events.push({ type: 'grab' })
    this.revision++
    return true
  }

  draw(time, distance, lateral) {
    if (!this.pull) return
    const before = this.pull.distance
    this.pull.sample(time, distance, lateral)
    if (Math.floor(before * 12) < Math.floor(this.pull.distance * 12)) {
      this.events.push({ type: 'tooth', power: this.pull.power })
    }
  }

  cancel() {
    if (this.pull) {
      this.pull = null
      this.revision++
      this.events.push({ type: 'cancel' })
    }
  }

  release(mounts) {
    if (!this.pull) return
    const shot = this.pull.release()
    if (!shot) {
      this.cancel()
      this.events.push({ type: 'short' })
      return
    }
    this.pull = null
    shot.origin = mounts?.[this.turn]
    this.launches[this.turn] = shot
    this.events.push({ type: 'rip', power: shot.power })
    if (this.mode === 'local' && this.turn === 0) {
      this.turn = 1
      this.phaseTo('handoff')
      return
    }
    if (this.mode === 'cpu') this.launches[1] = { ...cpuRip(this.level, this.random), origin: mounts?.[1] }
    const builds = this.launches.map((_, id) => this.garage.build(id))
    this.battle = new Battle(builds, this.launches)
    this.battle.beginDrop(this.launches)
    if (this.mode === 'cpu' && this.level !== 0) {
      this.battle.attackAt = this.level === 1 ? 5.9 + this.random() * 3.17 : 3.5 + this.random() * 3.2
    }
    this.phaseTo('drop')
  }

  strike() {
    if (this.phase !== 'battle' || this.menu || this.mode !== 'cpu' || !this.battle.strike(0)) return
    this.revision++
  }

  pause() {
    this.cancel()
    if (this.menu || !this.active || this.phase === 'settle') return
    this.menu = 'pause'
    this.events.push({ type: 'pause' })
    this.revision++
  }

  closeMenu() {
    if (this.menu === 'warehouse') this.garage.draft = null
    this.menu = this.menu === 'help' && this.active ? 'pause' : null
    this.revision++
  }

  // HTML, gamepad and spatial buttons all resolve to the same actions.
  action(command) {
    const [verb, value, extra] = command.split(':')
    if (verb === 'strike') return this.strike()
    const n = Number(value)
    const edit = this.garage.draft
    this.revision++
    if (verb === 'back') {
      if (this.menu) this.closeMenu()
      else if (this.phase === 'handoff') this.reset(false)
      else this.pause()
    } else if (verb === 'sound') this.muted = !this.muted
    else if (verb === 'help' && (!this.active || this.menu === 'pause')) this.menu = 'help'
    else if (verb === 'start') this.start()
    else if (verb === 'setup') this.nextRound()
    else if (verb === 'quit') this.reset()
    else if (verb === 'retry') {
      this.reset(false)
      this.start()
    } else if (verb === 'options' && this.phase === 'ready') this.menu = 'options'
    else if (this.menu === 'options') {
      const prior = [this.mode, this.level, this.target]
      if (verb === 'mode') this.mode = valid(value, Object.keys(modes), this.mode)
      if (verb === 'level') this.level = valid(n, [0, 1, 2], this.level)
      if (verb === 'target') this.target = valid(n, [1, 2, 3], this.target)
      if (prior[0] !== this.mode || prior[1] !== this.level || prior[2] !== this.target) {
        this.score = [0, 0]
        this.round = 1
      }
    } else if (verb === 'cycle' && !this.menu && this.phase === 'ready') {
      this.garage.cycle(n, Number(extra))
    } else if (verb === 'warehouse' && !this.menu && ['ready', 'result'].includes(this.phase)) {
      if (this.phase === 'result') this.nextRound()
      this.garage.edit(n)
      this.menu = 'warehouse'
    } else if (edit) {
      if (verb === 'part' && (pieces.includes(value) || value === 'paint')) edit.part = value
      if (verb === 'select') this.garage.set(edit.part, n)
      if (verb === 'paint') this.garage.set(value, Number(extra))
      if (verb === 'spread') edit.spread = !edit.spread
      if (verb === 'stock') this.garage.reset()
      if (verb === 'upgrade' && edit.part !== 'paint' && this.garage.upgrade())
        this.events.push({ type: 'upgrade' })
      if (verb === 'equip') {
        this.garage.equip()
        this.menu = null
        this.events.push({ type: 'lock' })
      }
    }
    this.events.push({ type: 'save' })
  }

  tick(dt) {
    if (this.menu) return
    this.age += dt
    if (this.phase === 'countdown' && this.age >= INTRO) {
      const count = Math.max(0, 3 - Math.floor(this.age - INTRO))
      if (count !== this.count) {
        if (count === 3) this.age = INTRO
        this.count = count
        this.events.push({ type: 'count', count })
        this.revision++
      }
      if (count === 0) this.phaseTo('armed')
    } else if (this.phase === 'drop') {
      if (this.battle.drop(this.age)) this.phaseTo('battle')
      this.events.push(...this.battle.events)
      this.battle.events.length = 0
    } else if (this.phase === 'battle') {
      const windup = this.warning
      this.battle.advance(dt)
      if (windup !== this.warning || this.battle.events.some((e) => e.type === 'counter')) this.revision++
      this.events.push(...this.battle.events)
      this.battle.events.length = 0
      if (this.battle.result) this.finish()
    } else if (this.phase === 'settle' && this.age > SETTLE) {
      this.phaseTo('result')
      this.events.push({ type: 'result' })
    }
  }

  finish() {
    const { winner, reason } = this.battle.result
    if (winner !== null) this.score[winner]++
    const solo = this.mode === 'solo'
    const records = this.garage.records
    records.rounds++
    records.bestRPM = Math.max(records.bestRPM, this.battle.tops[0].startRPM)
    if (solo) {
      const millis = Math.round(this.battle.time * 1000)
      this.personalBest = records.bestTime > 0 && millis > records.bestTime
      records.bestTime = Math.max(records.bestTime, millis)
    }
    this.award = solo ? 50 : 80 + (this.mode === 'cpu' && winner === 0 ? 50 + 20 * this.level : 0)
    this.garage.credits += this.award
    this.phaseTo('settle')
    this.events.push({ type: 'finish', winner, reason }, { type: 'save' })
  }
}
