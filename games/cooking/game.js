import {
  RECIPES,
  CLOCK_RATES,
  clockLabel,
  HEAT,
  OVEN_SETTINGS,
  cutCount,
  produce,
  clockText,
} from './recipes.js'
import {
  nameOf,
  homeOf,
  mounts,
  movable,
  wells,
  seasonings,
  fridgeItems,
  clamp,
  pans,
  burnerOf,
  timerButtons,
} from './layout.js'
import { supportedRest, flatSize, slotRest } from './worktop.js'
import {
  cookStep,
  newCook,
  READY,
  FOLDS,
  SET,
  heatAlert,
  handsBusy,
  mixPot,
  searTarget,
  brothInPot,
  returnLadle,
  ruined,
  canLoadOven,
  canLiftSteak,
  needsBroth,
  LADLE,
  garlicReady,
  stockReady,
} from './cooking.js'
import { guidance } from './guide.js'
import { servingTemp } from './holding.js'
import { measure, seasoning } from './measures.js'
import { arrangeSlice } from './plating.js'
import { turnDelta, localPoint } from './motion.js'

export const SAVE_KEY = 'cucina-v1'
const raw = ['steak', 'salmon', 'eggs']
export const lower = (id) => nameOf(id).toLowerCase()
export const handPlace = (hand) => 'hand' + hand
export const prettyName = (g, id) => (id === 'plate' && g.id === 'soup' ? 'Soup bowl' : nameOf(id))

function freshItem(id) {
  return {
    id,
    place: 'home',
    clean: !produce.includes(id),
    cuts: 0,
    yaw: 0,
    dry: false,
    placed: false,
    loose: null,
  }
}

export class Kitchen {
  events = []
  menu = ''
  notice = ''
  noteTime = 0
  noteKind = ''
  records = {}
  revision = 0
  constructor(save = {}, index = 0) {
    this.sound = save?.sound !== false
    this.voice = save?.voice !== false
    this.assist = save?.assist !== false
    this.motion = save?.motion !== false
    this.handsOn = save?.handsOn !== false
    this.haptics = save?.haptics !== false
    this.seated = save?.seated === true
    this.clockRate = CLOCK_RATES.includes(save?.clockRate) ? save.clockRate : CLOCK_RATES[0]
    this.guidedClock = this.clockRate === 12 && save?.guidedClock === true
    for (const { id } of RECIPES) {
      const best = save?.records?.[id]
      if (Number.isInteger(best) && best > 0 && best <= 100) this.records[id] = best
    }
    this.start(index)
  }
  snapshot() {
    const { records, sound, voice, assist, handsOn, haptics, motion, seated, clockRate } = this
    return {
      records,
      sound,
      voice,
      assist,
      handsOn,
      haptics,
      motion,
      seated,
      clockRate,
      guidedClock: this.guidedClock,
    }
  }
  start(index) {
    this.index = clamp(Math.trunc(index) || 0, 0, RECIPES.length - 1)
    this.recipe = RECIPES[this.index]
    this.id = this.recipe.id
    this.items = Object.fromEntries(movable.map((id) => [id, freshItem(id)]))
    this.cook = newCook()
    this.hands = [null, null]
    this.load = { tongs: '', spatula: '', ladle: '' }
    this.open = { fridge: false, oven: false, drawer: false }
    this.timer = { duration: 0, remaining: 0, running: false, done: false }
    this.menu = ''
    this.completed = null
    this.time = 0
    this.water = 0
    this.washing = 0
    this.dirty = this.tongsDirty = this.probeDirty = false
    this.whiskDirty = this.spatulaDirty = false
    this.washStep = 0
    this.hurry = false
    this.faults = {}
    this.notice = ''
    this.noteTime = 0
    this.noteKind = ''
    this.clearOnPickup = false
    this.timerEdit = 0
    this.heard = new Set()
    this.chapter = 0
    this.events.length = 0
    this.revision++
    this.emit('start')
  }
  emit(type, info = {}) {
    this.events.push({ type, ...info })
  }
  feedback(text, kind = 'info', duration = 3) {
    this.notice = text
    this.noteKind = kind
    this.noteTime = duration
    this.clearOnPickup = false
    if (kind === 'warn') this.emit('warn')
    return false
  }
  // A confirmation should not cover the next tool instruction. Alarms,
  // temperature readings and warnings stay up for their full duration.
  confirmHandling(text, duration = 1.6) {
    this.feedback(text, 'good', duration)
    this.clearOnPickup = true
  }
  fault(code, text, loss = 3) {
    this.faults[code] ??= { text, loss }
  }
  loc(id) {
    return this.items[id]?.place
  }
  held(id) {
    return this.hands.includes(id)
  }
  turn(id, angle) {
    const item = this.items[id]
    const inspecting = id === 'plate' && this.menu === 'inspect' && item?.place === 'pass'
    if (!item || (this.paused && !inspecting) || !Number.isFinite(angle)) return
    const yaw = turnDelta(0, item.yaw + angle)
    if (
      id === 'sheet' &&
      item.place === 'home' &&
      !supportedRest(id, mounts.sheet, yaw, false, undefined, item.cuts, this)
    )
      return
    if (item.place === 'loose' && !supportedRest(id, item.loose, yaw, false, undefined, item.cuts, this))
      return
    if (item.place === 'board' || item.place === 'prepMat') {
      const rest = slotRest(this, item, item.place, yaw, false)
      if (!rest) return
      Object.assign(item, rest)
    } else item.yaw = yaw
    // Asymmetric handles and cut portions rotate about a point offset
    // from the centre of the picking volume.
    if (['loose', 'board', 'prepMat'].includes(item.place) || (id === 'sheet' && !this.held(id)))
      this.revision++
  }
  stationOf(id) {
    const place = this.loc(id)
    if (place === 'pass') return 'pass'
    if (place === 'loose') return this.items[id].loose.station
    if (place && mounts[place]) return this.stationOf(place)
    return homeOf(id)
  }
  cutsNeeded(id) {
    if (this.id === 'steak' && id === 'garlic') return 1
    if (this.id === 'soup' && id === 'tomato') return 5
    return cutCount[id] || 0
  }
  chopped(id) {
    return !!this.cutsNeeded(id) && this.items[id].cuts >= this.cutsNeeded(id)
  }
  guide() {
    return guidance(this)
  }
  relevant(id) {
    return this.recipe.ingredients.some(([source]) => seasoning(source) === seasoning(id))
  }
  // Look up the actual portion, including ingredients set down mid-lesson.
  // Seasonings stay in their bottles, so use the amount added to the dish.
  ingredient(id) {
    const place = this.loc(id)
    const used = seasonings.includes(id)
      ? this.cook[seasoning(id)] > 0
      : ['pot', 'pan', 'mix', 'sheet', 'plate'].includes(place) ||
        (id === 'steak' && this.load.tongs === 'raw')
    if (used) return { used: true, label: measure(this.id, id, this.cook[seasoning(id)]) || 'Added' }
    if (this.held(id)) return { label: 'In hand' }
    const target = place === 'home' && fridgeItems.includes(id) && !this.open.fridge ? 'fridge' : id
    const label = { board: 'Board', prepMat: 'Prep tray', rest: 'Meat tray' }[place]
    return { station: this.stationOf(id), target, label }
  }
  get paused() {
    return !!this.menu || !!this.completed
  }
  get safe() {
    const c = this.cook
    return (
      !this.dirty &&
      !this.washing &&
      !this.probeDirty &&
      !this.tongsDirty &&
      !this.whiskDirty &&
      !this.spatulaDirty &&
      !this.hands.some((id) => raw.includes(id)) &&
      !this.held('pan') &&
      !this.held('pot') &&
      !this.held('sheet') &&
      !c.heat.left &&
      !c.heat.right &&
      !c.dial &&
      !this.open.fridge &&
      !this.open.oven &&
      !this.open.drawer
    )
  }
  get canServe() {
    const { plate: p } = this.cook
    if (ruined(this.cook) || !this.safe || this.loc('plate') !== 'pass') return false
    if (this.id === 'caprese')
      return (
        p.tomato === 4 &&
        p.mozzarella === 4 &&
        this.loc('basil') === 'plate' &&
        this.cook.oil > 0 &&
        this.cook.salt > 0
      )
    if (this.id === 'eggs') return this.cook.eggPeak >= SET && p.main && this.loc('chives') === 'plate'
    if (this.id === 'soup') return p.soup === 2
    if (this.id === 'steak') return p.main && this.cook.rest >= 180 && this.cook.check >= READY
    return p.main && this.cook.check >= READY
  }
  tick(dt) {
    dt = clamp(dt, 0, 0.5)
    if (this.noteTime > 0) this.noteTime -= dt
    if (this.paused) return
    this.time += dt
    this.water = Math.max(0, this.water - dt)
    // Stop fast-forward at the alarm, even if it falls between frames.
    // The rest of the frame runs at the selected cooking pace.
    const timer = this.timer
    const fast = this.hurry ? Math.min(dt, timer.running ? timer.remaining / 48 : dt) : 0
    const seconds = fast * 48 + (dt - fast) * this.pace
    if (this.washing > 0) {
      this.water = Math.max(this.water, 0.2)
      this.washing = Math.max(0, this.washing - seconds)
      if (!this.washing) {
        this.dirty = false
        this.confirmHandling('Clean hands. Ready to cook.', 1.8)
      }
    }
    // Integrate in small increments, including during accelerated waiting.
    for (let left = seconds; left > 0; left -= 0.6) cookStep(this, Math.min(0.6, left))
    heatAlert(this)
    if (timer.running) {
      timer.remaining = Math.max(0, timer.remaining - seconds)
      if (timer.remaining < 0.001) {
        timer.done = true
        timer.running = this.hurry = false
        timer.remaining = 0
        this.emit('alarm')
        this.feedback('Time’s up. Check your food.', 'good', 4)
      }
    }
    const next = this.guide()
    if (!next.wait) this.hurry = false
    if (next.step > this.chapter) {
      this.emit('progress', { chapter: next.step })
      this.chapter = next.step
    }
    if (next.voice !== undefined && !this.heard.has(next.voice) && this.time > 0.25) {
      this.heard.add(next.voice)
      this.emit('voice', { index: next.voice })
    }
  }
  get pace() {
    return this.guidedClock && this.clockRate === 12 && handsBusy(this) ? 4 : this.clockRate
  }
  get paceLabel() {
    return this.guidedClock ? 'Guided pace' : clockLabel(this.clockRate)
  }
  cycleClock() {
    if (this.clockRate === 12 && !this.guidedClock) {
      this.guidedClock = true
      return
    }
    this.guidedClock = false
    this.clockRate = CLOCK_RATES[(CLOCK_RATES.indexOf(this.clockRate) + 1) % CLOCK_RATES.length]
  }
  setTimer(seconds, run = true) {
    const duration = clamp(Math.round(Number(seconds) || 0), 0, 5999)
    this.timer = { duration, remaining: duration, running: run && duration > 0, done: false }
    this.timerChanged()
  }
  timerChanged() {
    const { running, remaining } = this.timer
    if (
      this.id === 'salmon' &&
      this.loc('sheet') === 'oven' &&
      this.cook.core < READY &&
      this.cook.roast < 560
    )
      this.cook.ovenTime = running && remaining + this.cook.roast >= 595 && remaining <= 900
    this.emit('timer')
    const label = running ? 'Timer running · ' : 'Timer paused · '
    this.feedback(remaining ? label + clockText(remaining) + ' · ' + this.paceLabel : 'Timer cleared', 'good')
  }
  timerPreset() {
    if (this.id === 'salmon')
      return this.loc('sheet') === 'oven' ? Math.max(60, Math.ceil((720 - this.cook.roast) / 15) * 15) : 720
    if (this.id === 'steak') {
      if (this.cook.plate.main) return Math.ceil(Math.max(0, 180 - this.cook.rest)) || 180
      return 90
    }
    if (this.id === 'soup') {
      if (this.cook.boiled) return Math.ceil(Math.max(0, 720 - this.cook.simmer)) || 720
      return 240
    }
    return 120
  }
  toggleTimer() {
    if (!this.timer.remaining) return this.setTimer(this.timer.duration || this.timerPreset())
    this.timer.running = !this.timer.running
    this.timerChanged()
  }
  pressTimer(id) {
    if (id.endsWith('Play')) this.toggleTimer()
    else this.setTimer(this.timer.remaining + (id.endsWith('Plus') ? 60 : -60), this.timer.running)
    return true
  }
  dial(id, direction = 1, value) {
    const c = this.cook,
      oven = id === 'dial',
      list = oven ? OVEN_SETTINGS : HEAT
    const old = oven ? c.dial : c.heat[id]
    const next =
      value === undefined
        ? (old + list.length + direction) % list.length
        : clamp(Math.round(value), 0, list.length - 1)
    if (!oven && next && this.loc(id === 'left' ? 'pan' : 'pot') !== 'home')
      return this.feedback('Put the cookware on the front burner before lighting it.', 'warn')
    if (oven) c.dial = next
    else c.heat[id] = next
    this.feedback(
      (oven ? 'Oven' : id === 'left' ? 'Skillet' : 'Stockpot') +
        ' · ' +
        (oven ? (next ? list[next] + '°C' : 'Off') : list[next]),
      'info',
      1.1,
    )
    this.emit('switch', { id, previous: old })
    return true
  }
  door(id, open = !this.open[id]) {
    if (open === this.open[id]) return false
    this.open[id] = open
    this.revision++
    this.emit('door', { id, open })
    return true
  }
  store(hand, place) {
    const id = this.hands[hand]
    if (!id) return
    const item = this.items[id]
    item.place = place || item.from || 'home'
    if (['board', 'prepMat'].includes(item.place)) this.allocate(item, item.place)
    if (!place && item.place === 'loose') {
      const rest =
        supportedRest(id, item.loose, item.yaw, false, undefined, item.cuts, this) ||
        supportedRest(id, item.loose, item.restYaw, true, undefined, item.cuts, this)
      if (rest) {
        item.loose = rest.point
        item.yaw = rest.yaw
      } else item.place = 'home'
    }
    if (item.withMitt) {
      const mitt = this.items.mitt
      mitt.place = mitt.from || 'home'
      item.withMitt = false
    }
    if (this.dirtyTool(id)) {
      item.yaw = 0
      item.loose = {
        x: id === 'probe' || id === 'whisk' ? -1.549 : -1.644,
        y: 0.939,
        z: 0.181,
        station: 'sink',
      }
      item.place = 'loose'
    }
    if (item.place === 'home') {
      if (id === 'sheet' && !supportedRest(id, mounts.sheet, item.yaw, false, undefined, 0, this))
        item.yaw = item.from === 'home' ? item.restYaw : 0
      item.loose = null
      if (flatSize[id]) item.yaw = 0
    }
    this.hands[hand] = null
    this.revision++
  }
  moveVessel(from) {
    const id = this.hands[from],
      to = 1 - from
    if (!['plate', 'mix'].includes(id) || this.hands[to] || this.dirty || this.paused || this.washing)
      return false
    this.hands[from] = null
    this.hands[to] = id
    this.items[id].place = handPlace(to)
    this.revision++
    return true
  }
  putBack(hand, quiet = false) {
    const id = this.hands[hand]
    if (!id) return false
    if (raw.includes(id)) this.dirty = true
    if (this.load[id]) {
      if (id === 'ladle') returnLadle(this.cook)
      this.load[id] = ''
      if (!quiet) this.feedback('Returned the food to the cookware.')
    }
    this.store(hand)
    this.emit('place', { id, hand })
    return true
  }
  grab(id, hand = 0) {
    const item = this.items[id]
    if (!item || this.held(id) || this.paused || this.washing > 0) return false
    if (this.dirty && !['towel', 'soap'].includes(id))
      return this.feedback('Wash your hands at the sink after handling raw food.', 'warn')
    if (raw.includes(id) && this.load[this.hands[1 - hand]])
      return this.feedback('Set the food down before handling a raw ingredient.', 'warn')
    if (this.load[this.hands[hand]]) return this.feedback('Set the food down or return the utensil first.')
    if (fridgeItems.includes(id) && item.place === 'home' && !this.open.fridge)
      return this.door('fridge', true)
    if (id === 'probe' && item.place === 'home' && !this.open.drawer) return this.door('drawer', true)
    if (pans.includes(id)) {
      if (this.cook.heat[burnerOf(id)])
        return this.feedback('Switch the burner off before moving the cookware.', 'warn')
      if (this.cook.degrees[id] > 52 && this.hands[hand] !== 'mitt')
        return this.feedback('Use a dry oven mitt on the hand gripping the hot handle.', 'warn')
    }
    if (id === 'steak' && this.load.tongs === 'raw') return false
    if (item.place === 'oven') return this.feedback('Use a dry oven mitt to take out the tray.', 'warn')
    if (item.place === 'pass' && this.canServe)
      return this.feedback('Ring the brass bell to serve your dish.')
    if (['pot', 'pan', 'mix', 'plate', 'sheet'].includes(item.place))
      return this.feedback('Use the right utensil to lift food out.')
    if (id === 'steak' && item.place === 'rest') return this.feedback('Use tongs to handle the raw steak.')
    if (id === 'sheet' && this.cook.degrees.sheet > 52 && this.hands[hand] !== 'mitt')
      return this.feedback('The tray is hot. Use the oven mitt.', 'warn')
    item.withMitt = (pans.includes(id) || id === 'sheet') && this.hands[hand] === 'mitt'
    if (item.withMitt) this.store(hand, id)
    else if (this.hands[hand]) {
      this.putBack(hand, true)
      if (this.dirty) return this.feedback('Wash your hands after handling raw food.', 'warn')
    }
    item.from = item.place
    item.restYaw = item.yaw
    item.place = handPlace(hand)
    this.hands[hand] = id
    if (this.clearOnPickup) this.noteTime = 0
    this.emit('grab', { id, hand })
    this.revision++
    if (!this.relevant(id) && (fridgeItems.includes(id) || wells.includes(id)))
      this.feedback(
        prettyName(this, id) +
          (raw.includes(id)
            ? ' isn’t needed. Put it back and wash your hands.'
            : ' isn’t needed for this dish. You can sort it on the prep tray.'),
        'info',
        3.2,
      )
    return true
  }
  dirtyTool(id) {
    return (
      (id === 'probe' && this.probeDirty) ||
      (id === 'tongs' && this.tongsDirty) ||
      (id === 'whisk' && this.whiskDirty) ||
      (id === 'spatula' && this.spatulaDirty)
    )
  }
  canRest(hand) {
    if (this.dirty || this.washing || this.paused || ruined(this.cook)) return false
    const id = this.hands[hand]
    if (
      !id ||
      pans.includes(id) ||
      raw.includes(id) ||
      this.load[id] ||
      this.dirtyTool(id) ||
      (id === 'sheet' && this.cook.degrees.sheet > 52)
    )
      return false
    return true
  }
  placeLoose(hand, point, heading, blocked) {
    if (!this.canRest(hand)) return false
    const id = this.hands[hand]
    const item = this.items[id]
    const rest = supportedRest(id, point, heading ?? item.yaw, true, blocked, item.cuts, this)
    if (!rest) return false
    item.loose = rest.point
    item.yaw = rest.yaw
    this.store(hand, 'loose')
    this.emit('place', { id, hand, place: 'loose' })
    return true
  }
  place(hand, place, details = {}) {
    const id = this.hands[hand]
    const temperature = this.cook.degrees[place]
    this.store(hand, place)
    if (place === 'pot' && (id === 'onion' || id === 'tomato')) mixPot(this.cook, id)
    this.emit('place', { id, place, hand, temperature, ...details })
    return true
  }
  wash(hand, id) {
    const held = this.hands[hand]
    if (id !== 'soap' && (raw.includes(held) || this.load[held] === 'raw'))
      return this.feedback('Never wash raw meat, fish or eggs. Splashes spread germs.', 'warn')
    if (!this.dirty && this.load[held]) return this.feedback('Put the food down before washing the utensil.')
    const cleaningTool = this.dirtyTool(held)
    if (this.dirty || (id === 'soap' && !cleaningTool) || !held) {
      if (this.hands.some((tool) => this.load[tool]))
        return this.feedback('Set down loaded utensils before washing both hands.')
      // Both hands are needed. Put food and tools back on their own
      // surfaces before beginning the timed wash, including in VR.
      for (const h of [0, 1]) this.putBack(h, true)
      this.washStep = this.guide().step
      this.washing = 20
      this.water = 0.2
      this.emit('water', { hand })
      return true
    }
    this.water = 1.3
    if (['probe', 'tongs', 'whisk', 'spatula'].includes(held)) {
      this[held + 'Dirty'] = false
      this.items[held].from = 'home'
      this.confirmHandling('Washed the ' + lower(held) + ' with hot, soapy water.')
      this.emit('water', { hand })
      return true
    }
    if (!produce.includes(held)) return this.feedback('Rinse fresh produce under the tap.')
    this.items[held].clean = true
    this.items[held].dry = true
    this.confirmHandling(prettyName(this, held) + ' rinsed and patted dry.', 1.8)
    this.emit('water', { id: held, hand })
    return true
  }
  onBoard(hand) {
    const id = this.hands[hand]
    if (!cutCount[id])
      return this.feedback(
        raw.includes(id)
          ? 'Use the separate tray for raw proteins.'
          : 'Use the board for produce or mozzarella.',
        'warn',
      )
    if (!this.items[id].clean) return this.feedback('Rinse the ' + lower(id) + ' at the sink first.', 'warn')
    // A long spear can block a cut before all three slots are occupied.
    // Shift only finished or unrelated portions, one at a time, and
    // confirm that the drop can actually land on the requested board.
    const item = this.items[id]
    while (!slotRest(this, item, 'board')) {
      const piles = Object.values(this.items).filter((i) => i.place === 'board')
      const extra = piles.find((i) => !this.relevant(i.id)) ?? piles.find((i) => this.chopped(i.id))
      if (!this.relevant(id) || !extra)
        return this.feedback('Move a portion to the prep tray to clear some space.')
      this.allocate(extra, 'prepMat')
      this.revision++
      this.feedback(prettyName(this, extra.id) + ' set aside beside the board.')
    }
    return this.place(hand, 'board')
  }
  fitsTray(id) {
    return !!slotRest(this, this.items[id], 'prepMat')
  }
  allocate(item, place) {
    // A second hand can fill a slot while the first hand is busy. Recheck
    // capacity even on a cancelled drag or after removing just one slice.
    for (const dest of place === 'board' ? ['board', 'prepMat'] : ['prepMat']) {
      const rest = slotRest(this, item, dest)
      if (rest) {
        Object.assign(item, rest)
        return
      }
    }
    for (let i = 0; i < 12; i++) {
      const x = 1.582 - 0.19 * (i % 6),
        z = -0.221 - 0.16 * Math.floor(i / 6)
      const rest = supportedRest(item.id, { x, z }, item.yaw, true, undefined, item.cuts, this)
      if (!rest) continue
      item.place = 'loose'
      item.loose = rest.point
      item.yaw = rest.yaw
      return
    }
    item.place = 'home'
  }
  cut(id, hand, accuracy = 1, contact = {}) {
    if (this.loc(id) !== 'board' || !cutCount[id]) {
      const portion = Object.values(this.items).find((v) => v.place === 'board' && !this.chopped(v.id))
      if (!portion) return this.feedback('Put an uncut ingredient on the board first.')
      id = portion.id
    }
    if (this.chopped(id)) return this.feedback('Those pieces are ready to move.')
    this.items[id].cuts++
    const done = this.chopped(id)
    if (this.relevant(id) && accuracy < 0.39) this.fault('cut', 'Follow the cut guide for even pieces.', 5)
    const { cutPoint, offset, speed, draw } = contact
    this.emit('cut', { id, hand, done, accuracy, cutPoint, offset, speed, draw })
    this.revision++
    if (done) this.confirmHandling(prettyName(this, id) + ' ready.', 1.3)
    return true
  }
  season(id, target, hand, portion = 1) {
    if (!Number.isFinite(portion) || portion <= 0) return false
    const kind = seasoning(id),
      c = this.cook
    const allowed = {
      caprese: { oil: 'plate', salt: 'plate' },
      eggs: { salt: 'mix' },
      soup: { oil: 'pot', salt: 'pot', stock: 'pot' },
      steak: { oil: 'pan', salt: 'rest', pepper: 'rest' },
      salmon: { oil: 'sheet', salt: 'sheet', pepper: 'sheet' },
    }[this.id]
    if (!allowed[kind] || target !== allowed[kind])
      return this.feedback('Check the recipe for where to add the ' + lower(id) + '.')
    if (this.id === 'caprese' && c.plate.sequence.length < 8)
      return this.feedback('Alternate all eight slices before dressing the salad.')
    if (this.id === 'eggs' && this.loc('eggs') === 'pan') return this.feedback('The mixing bowl is empty.')
    if (this.id === 'eggs' && c.cracked < 3) return this.feedback('Crack all three eggs into the bowl first.')
    if (this.id === 'steak' && kind !== 'oil' && (this.loc('steak') !== 'rest' || this.load.tongs === 'raw'))
      return this.feedback('Season the steak while it is on the meat tray.')
    if (this.id === 'steak' && kind === 'oil' && this.loc('steak') === 'pan')
      return this.feedback('Add the oil before laying the steak in the skillet.')
    if (this.id === 'soup' && c.plate.soup === 2) return this.feedback('The soup has already been served.')
    if (this.id === 'steak' && kind !== 'oil' && !this.items.steak.dry)
      return this.feedback('Season the steak after drying it.')
    if (
      this.id === 'salmon' &&
      (!this.items.salmon.dry || this.cook.roast > 0 || this.loc('sheet') === 'oven')
    )
      return this.feedback('Season the dry fillet on the tray before baking it.')
    if (this.id === 'steak' && kind === 'oil' && id !== 'searOil')
      return this.feedback('Choose the sunflower oil by the skillet for high heat.')
    if (this.id !== 'steak' && id === 'searOil')
      return this.feedback('Use the green bottle of olive oil for this recipe.')
    const temperature = c.degrees[target]
    const toppingUp = kind === 'stock' && needsBroth(c)
    if (kind === 'stock') {
      if (toppingUp && c.heat.right)
        return this.feedback('Switch off the burner before replacing the lost broth.', 'warn')
      if (!stockReady(c) || this.loc('tomato') !== 'pot')
        return this.feedback('Stir and soften the tomatoes before adding stock.')
      if (!c.stock) {
        if (c.baseStirs < 2) this.fault('tomato', 'Stir the tomatoes as their juices reduce.', 6)
        mixPot(c, 'stock')
        c.unstirred = 0
      } else {
        // Mixing more stock into the remaining broth cools it. Include
        // the pot's stored heat even if the last of the liquid boiled off.
        const added = Math.min(1.35 - c.liquid, portion * 0.5)
        c.degrees.pot += ((20 - c.degrees.pot) * added) / (0.3 + brothInPot(c) + added)
        c.liquid += added
        if (toppingUp && !this.faults.spill)
          this.fault('liquid', 'Keep a gentle simmer to avoid boiling away too much broth.', 15)
      }
    }
    c[kind] += portion
    if (c[kind] > 1.45 && !toppingUp)
      this.fault(kind, 'Use less ' + lower(id) + ' next time. Measure as you go.', 8)
    this.emit('pour', { id, target, hand, portion, temperature })
    this.revision++
    const amount = measure(this.id, id, portion)
    const total = measure(this.id, id, c[kind])
    if (c[kind] > 1.45 && !toppingUp)
      this.feedback(total + ' of ' + lower(id) + ' · Recipe calls for ' + measure(this.id, id), 'warn', 3.2)
    else this.confirmHandling(amount + ' · ' + lower(id))
    return true
  }
  bowl(hand, options = {}) {
    const id = this.hands[hand],
      c = this.cook
    if (this.id !== 'eggs') return this.feedback('The mixing bowl is used for the herb scramble.')
    if (id === 'eggs' && c.cracked < 3) {
      if (options.dropping) return this.feedback('Hold the egg and tap the top rim of the bowl.')
      c.cracked++
      this.dirty = true
      this.emit('crack', { id, hand, target: 'mix', crackPoint: options.crackPoint })
      this.confirmHandling(c.cracked + '/3 eggs cracked', 1.1)
      if (c.cracked === 3) {
        this.store(hand, 'mix')
      }
      this.revision++
      return true
    }
    if (id === 'whisk') {
      if (c.cracked < 3 || !c.salt)
        return this.feedback('Crack all three eggs and add a pinch of salt first.')
      if (this.loc('eggs') !== 'mix') return this.feedback('The bowl is empty.')
      this.whiskDirty = true
      c.whisk++
      this.emit('stir', { hand, target: 'mix' })
      this.revision++
      return true
    }
    return this.feedback('Use the eggs, salt or whisk with the bowl.')
  }
  heatOff(id) {
    if (this.cook.heat[id]) return this.feedback('Turn the burner off before plating.', 'warn')
    return true
  }
  checkTemperature(hand, target) {
    const c = this.cook
    if (c.plate.main || this.load.tongs === 'steak' || this.load.spatula === 'salmon')
      return this.feedback('The food has already been lifted out.')
    if (this.probeDirty) return this.feedback('Wash the probe at the sink before checking again.', 'warn')
    if (
      (target === 'pan' && this.loc('steak') !== 'pan') ||
      (target === 'sheet' && (this.loc('salmon') !== 'sheet' || this.loc('sheet') === 'oven'))
    )
      return this.feedback('Check the thickest part after moving the tray clear of the oven.')
    // Keep the actual current reading separate from evidence that this
    // serving already reached temperature before resting.
    c.lastReading = c.core
    if (c.check < READY || c.core >= READY) c.check = c.core
    this.probeDirty = true
    this.emit('probe', { hand, target })
    const safe = c.check >= READY
    const reading =
      c.core >= READY
        ? 'Safe temperature reached'
        : safe
          ? 'Cooling after cooking'
          : 'Keep cooking to at least 63°C'
    this.feedback((Math.floor(c.core * 10) / 10).toFixed(1) + '°C · ' + reading, safe ? 'good' : 'warn', 4)
    return true
  }
  skillet(hand) {
    const id = this.hands[hand],
      c = this.cook
    if (c.plate.main || this.load.spatula === 'scramble' || this.load.tongs === 'steak')
      return this.feedback('The food has already been lifted out.')
    if (this.id === 'eggs') {
      if (id === 'butter') return this.place(hand, 'pan')
      if (id === 'mix') {
        if (c.whisk < 5 || this.loc('eggs') !== 'mix')
          return this.feedback('Whisk until no white streaks remain.')
        if (c.foam < 1) return this.feedback('Wait for the butter to foam gently.')
        this.items.eggs.place = 'pan'
        this.revision++
        this.emit('pour', { id, hand, target: 'pan', temperature: c.degrees.pan })
        return true
      }
      if (id === 'spatula' && this.loc('eggs') === 'pan' && !c.plate.main) {
        if (c.eggPeak >= SET) {
          if (!this.heatOff('left')) return false
          if (this.spatulaDirty)
            return this.feedback('Wash the spatula that touched raw egg before lifting the curds.', 'warn')
          if (c.folds < 5)
            this.fault(
              'folds',
              'Fold as the eggs set to avoid a tough layer on the bottom.',
              Math.min(20, 5 * (5 - c.folds)),
            )
          return this.scoop(id, 'scramble', hand)
        }
        this.spatulaDirty = true
        if (!c.heat.left) this.feedback('The egg is still liquid. Keep cooking gently on low.')
        if (c.eggPeak >= FOLDS[c.folds] && c.foldDelay === 0 && c.degrees.pan > 65) {
          c.folds++
          c.foldDelay = 9
        }
        c.sinceFold = 0
        this.emit('stir', { hand, target: 'pan' })
        this.revision++
        return true
      }
      return this.feedback('Use butter, beaten eggs or the spatula here.')
    }
    if (this.id !== 'steak') return this.feedback('Use the skillet for eggs or steak.')
    if (id === 'probe') return this.checkTemperature(hand, 'pan')
    if (id === 'tongs') {
      if (this.load.tongs === 'raw') {
        if (c.degrees.pan < searTarget(c) || !c.oil)
          return this.feedback('Heat the sunflower oil until it shimmers first.')
        this.load.tongs = ''
        this.items.steak.place = 'pan'
        this.tongsDirty = true
        this.emit('place', { id: 'steak', place: 'pan', hand, temperature: c.degrees.pan })
        this.revision++
        return true
      }
      if (this.loc('steak') !== 'pan' || c.plate.main)
        return this.feedback('Use the tongs to lift the seasoned steak.')
      if (this.tongsDirty && c.peak >= READY)
        return this.feedback('Wash the raw tongs before touching cooked steak.', 'warn')
      if (canLiftSteak(c)) {
        if (this.probeDirty) return this.feedback('Wash the thermometer before lifting the steak.', 'warn')
        if (this.tongsDirty) return this.feedback('Wash the raw tongs at the sink before plating.', 'warn')
        return this.scoop(id, 'steak', hand)
      }
      if (c.core < READY || Math.min(...c.sear) < 78) this.tongsDirty = true
      c.face = 1 - c.face
      c.turned = true
      this.emit('flip', { hand })
      this.revision++
      return true
    }
    if (['butter', 'rosemary', 'garlic'].includes(id)) {
      if (Math.min(...c.sear) < 78) return this.feedback('Get a brown crust on each side first.')
      if (c.heat.left > 1) return this.feedback('Lower the heat to protect the butter and garlic.', 'warn')
      if (id === 'garlic' && !this.chopped(id)) return this.feedback('Crush the garlic on the board first.')
      if (id === 'rosemary' && !this.items[id].dry) return this.feedback('Rinse and dry the rosemary first.')
      return this.place(hand, 'pan')
    }
    if (id === 'spoon') {
      if (['butter', 'rosemary', 'garlic'].some((i) => this.loc(i) !== 'pan'))
        return this.feedback('Add butter, garlic and rosemary before basting.')
      if (c.foam < 1 || c.degrees.pan < 75) return this.feedback('Wait for the butter to foam on low heat.')
      if (c.panned - c.lastBaste < 2.5)
        return this.feedback('Let the butter pool before spooning it over again.')
      c.basting = 40
      c.lastBaste = c.panned
      c.bastes++
      this.emit('baste', { hand })
      this.revision++
      return true
    }
    return this.feedback('Use the tongs, basting spoon or thermometer here.')
  }
  pot(hand) {
    if (this.id !== 'soup') return this.feedback('Choose the soup lesson to cook in the stockpot.')
    const id = this.hands[hand],
      c = this.cook
    if (id === 'spoon') {
      if (this.loc('onion') !== 'pot') return this.feedback('Add diced onion to the oil first.')
      if (c.degrees.pot > 65) c.unstirred = 0
      if (this.loc('basil') === 'pot') c.finish++
      else if (c.stock) {
        // Each five-minute window needs a fresh sweep. Early stirring
        // cannot stand in for scraping the bottom later in the simmer.
        const window = Math.floor(c.simmer / 300)
        if (
          c.boiled &&
          c.degrees.pot > 65 &&
          c.heat.right === 1 &&
          c.simmer < 720 &&
          c.lastSweep !== window
        ) {
          c.lastSweep = window
          c.simmerStirs++
        }
      } else if (this.loc('garlic') !== 'pot') {
        if (c.degrees.pot > 65) c.stirs = Math.min(3, Math.floor(c.onion / 80) + 1, c.stirs + 1)
      } else if (this.loc('tomato') === 'pot')
        c.baseStirs = Math.min(2, Math.floor(c.tomato / 80) + 1, c.baseStirs + 1)
      else if (c.degrees.pot > 65) c.aromatics++
      this.emit('stir', { hand, target: 'pot' })
      this.revision++
      return true
    }
    if (id === 'ladle') {
      if (!c.finish || c.simmer < 720 || this.loc('pot') !== 'rear' || !this.heatOff('right'))
        return this.feedback('Finish simmering and stir in the basil off heat.')
      if (needsBroth(c)) return this.feedback('There is too little broth. Add stock before serving.', 'warn')
      if (c.plate.soup >= 2) return this.feedback('Your bowl is full.')
      return this.scoop(id, 'soup', hand)
    }
    if (id === 'basil') {
      if (!this.items[id].clean) return this.feedback('Rinse the fresh leaves before tearing them.')
      if (c.heat.right || c.simmer < 720 || this.loc('pot') !== 'rear')
        return this.feedback('Move the pot off the heat before adding basil.')
      return this.place(hand, 'pot')
    }
    if (!['tomato', 'onion', 'garlic'].includes(id)) return this.feedback('Check your soup ingredients.')
    if (!this.chopped(id)) return this.feedback('Use the knife on the board first.')
    if (!c.oil) return this.feedback('Coat the pot with olive oil first.')
    if (id === 'garlic' && (c.onion < 240 || c.stirs < 3 || !c.salt))
      return this.feedback('Soften the seasoned onion until translucent first.')
    if (id === 'tomato' && !garlicReady(c)) return this.feedback('Let the garlic cook briefly first.')
    if (id === 'tomato') {
      if (!c.aromatics) this.fault('garlic', 'Stir the garlic before it catches on the bottom.', 6)
    }
    c.unstirred = 0
    return this.place(hand, 'pot')
  }
  scoop(id, contents, hand) {
    if (raw.includes(this.hands[1 - hand]))
      return this.feedback('Put the raw ingredient back and wash your hands before lifting food.', 'warn')
    if (this.load[id]) return this.feedback('Move the ' + lower(id) + ' to the serving plate.')
    this.load[id] = contents
    if (contents === 'soup') this.cook.ladleTemp = this.cook.degrees.pot
    const target = { raw: 'rest', soup: 'pot', salmon: 'sheet', scramble: 'pan', steak: 'pan' }[contents]
    this.emit('scoop', { id, hand, target })
    this.revision++
    return true
  }
  proteinTray(hand, slot) {
    const id = this.hands[hand],
      c = this.cook
    const steak = slot === 'rest',
      protein = steak ? 'steak' : 'salmon'
    if (this.id !== protein) return this.feedback('This tray is for the ' + protein + ' lesson.')
    if (!steak && this.loc('sheet') === 'oven') {
      if (!this.open.oven) return this.feedback('Open the oven door first.')
      if (id !== 'mitt') return this.feedback('Grab the red oven mitt before reaching inside.', 'warn')
      this.items.sheet.place = 'home'
      this.revision++
      this.emit('place', { id: 'sheet', hand, place: 'home' })
      return true
    }
    if (id === protein) {
      if (steak && (!this.chopped('garlic') || !this.items.rosemary.clean))
        return this.feedback('Prepare the aromatics before handling raw meat.')
      if (!steak && (this.loc('asparagus') !== 'sheet' || !this.chopped('lemon')))
        return this.feedback('Finish preparing the asparagus and lemon first.')
      this.items[id].placed = true
      this.dirty = true
      return this.place(hand, slot)
    }
    if (steak && id === 'tongs' && this.load.tongs === 'raw') {
      this.load.tongs = ''
      this.revision++
      this.emit('place', { id: 'steak', place: 'rest', hand })
      return true
    }
    if (c.plate.main || this.load.tongs === 'raw' || this.load.spatula === 'salmon')
      return this.feedback('There is no food left on this tray.')
    if (id === 'towel' && this.loc(protein) === slot) {
      this.items[protein].dry = true
      this.emit('wipe', { hand })
      this.store(hand, 'home')
      return true
    }
    if (steak && id === 'tongs' && this.loc('steak') === 'rest') {
      if (!c.salt || !c.pepper || !this.items.steak.dry)
        return this.feedback('Pat dry and season both sides before searing.')
      this.tongsDirty = true
      return this.scoop('tongs', 'raw', hand)
    }
    if (!steak) {
      if (id === 'asparagus' || id === 'lemon') {
        if (!this.chopped(id)) return this.feedback('Prepare the ' + lower(id) + ' on the board.')
        if (id === 'lemon' && this.loc('salmon') !== 'sheet')
          return this.feedback('Lay the lemon on top of the salmon.')
        return this.place(hand, 'sheet')
      }
      if (id === 'probe') return this.checkTemperature(hand, 'sheet')
      if (id === 'mitt') {
        if (c.core >= READY || c.check >= READY)
          return this.feedback('Check the fish with a clean thermometer before serving.')
        return this.insertSheet(hand)
      }
      if (id === 'spatula' && !c.plate.main) {
        if (c.dial || this.probeDirty)
          return this.feedback('Turn off the oven and wash the thermometer before plating.')
        if (c.check < READY) return this.feedback('Check the salmon with a clean thermometer first.', 'warn')
        return this.scoop('spatula', 'salmon', hand)
      }
    }
    return this.feedback(
      steak ? 'Dry and season the steak on this tray.' : 'Place prepared ingredients on the tray.',
    )
  }
  insertSheet(hand) {
    const c = this.cook
    if (this.held('sheet') && this.hands[hand] !== 'sheet')
      return this.feedback('Move the tray with the hand holding it.')
    if (c.plate.main || this.load.spatula === 'salmon') return this.feedback('The tray is empty.')
    if (!this.open.oven) return this.door('oven', true)
    if (
      this.id !== 'salmon' ||
      this.loc('salmon') !== 'sheet' ||
      this.loc('lemon') !== 'sheet' ||
      !c.salt ||
      !c.pepper ||
      !c.oil ||
      !this.items.salmon.dry
    )
      return this.feedback('Prepare the salmon, vegetables and seasoning before baking.')
    if (!canLoadOven(c)) return this.feedback('Preheat to 200°C with the door closed.')
    this.items.sheet.yaw = 0
    if (this.hands[hand] === 'sheet') this.store(hand, 'oven')
    else this.items.sheet.place = 'oven'
    this.revision++
    if (c.roast < 560)
      c.ovenTime = this.timer.running && this.timer.remaining + c.roast >= 595 && this.timer.remaining <= 900
    this.emit('place', { id: 'sheet', place: 'oven', hand })
    return true
  }
  spill(hand, overPot = false, point) {
    const bowl = this.hands[hand] === 'plate'
    if (bowl) {
      if (!this.cook.plate.soup) return
      this.cook.plate.soup--
    } else {
      if (this.hands[hand] !== 'ladle' || this.load.ladle !== 'soup') return
      this.load.ladle = ''
      if (overPot) returnLadle(this.cook)
      else this.cook.ladleTemp = null
    }
    if (overPot && !bowl) {
      this.revision++
      this.feedback('Soup returned to the pot. Dip again to serve.')
      return
    }
    this.cook.liquid = Math.max(0, this.cook.liquid - LADLE)
    this.fault('spill', 'Keep the ladle and serving bowl level when carrying soup.', 7)
    this.emit('spill', { hand, point: point && { x: point.x, y: point.y, z: point.z } })
    this.revision++
    this.feedback(
      bowl
        ? 'Soup spilled. Level the bowl and replace the lost scoop.'
        : 'Soup spilled. Dip again and keep the ladle level.',
      'warn',
    )
  }
  onPlate(hand, point, local = false) {
    const id = this.hands[hand],
      c = this.cook,
      p = c.plate
    if (this.load[id]) {
      const contents = this.load[id]
      if (contents === 'raw')
        return this.feedback('Keep raw meat off the serving plate. Use the hot skillet.', 'warn')
      if (
        (contents === 'soup' && (c.heat.right || this.loc('pot') !== 'rear')) ||
        (contents === 'salmon' && c.dial) ||
        (['steak', 'scramble'].includes(contents) && c.heat.left)
      )
        return this.feedback('Turn off the heat before plating.', 'warn')
      if (contents === 'soup') {
        c.servingTemp = (c.servingTemp * p.soup + (c.ladleTemp ?? c.degrees.pot)) / (p.soup + 1)
        c.ladleTemp = null
        p.soup++
      } else p.main = true
      this.load[id] = ''
      this.emit(contents === 'soup' ? 'pour' : 'plate', { id, hand, target: 'plate' })
      this.revision++
      return true
    }
    if (this.id === 'caprese') {
      if (id === 'tomato' || id === 'mozzarella') {
        if (!this.chopped(id)) return this.feedback('Slice it on the cutting board first.')
        if (!this.chopped('tomato') || !this.chopped('mozzarella'))
          return this.feedback('Finish both sets of slices first.')
        if (point && !local) point = localPoint(point, this.items.plate.yaw)
        arrangeSlice(p, this.items[id], point)
        if (p.sequence.at(-1) === id)
          this.fault('pattern', 'Alternate tomato and mozzarella for a balanced bite.', 8)
        p.sequence.push(id)
        p[id]++
        const pile = this.items[id]
        if (p[id] < 4) pile.yaw = pile.restYaw ?? pile.yaw
        this.store(hand, p[id] >= 4 ? 'plate' : pile.from)
        this.emit('plate', { id, hand })
        return true
      }
      if (id === 'basil' && this.items.basil.clean && p.sequence.length === 8)
        return this.place(hand, 'plate')
      return this.feedback('Arrange the slices, then add clean basil.')
    }
    if (this.id === 'eggs' && id === 'chives' && this.chopped(id) && p.main) return this.place(hand, 'plate')
    return this.feedback(
      this.id === 'soup' ? 'Use the ladle to fill the bowl.' : 'Use a clean utensil to move the cooked food.',
      'warn',
    )
  }
  discard() {
    if (!ruined(this.cook)) return false
    const tip = {
      eggs: 'Keep the skillet on low. Fold as curds form and switch off as soon as the eggs set.',
      soup: 'Stir across the bottom and lower the heat as soon as the broth boils.',
      steak: 'Turn each side when brown, lower the heat and wait for the pan to cool before basting.',
      salmon: 'Check the thickest part early. The timer only rings. It does not turn off the oven.',
    }[this.id]
    this.completed = {
      failed: true,
      score: 0,
      stars: 0,
      suggestions: [
        {
          text: this.cook.expired
            ? 'The food was left out for two hours. Serve promptly or refrigerate perishables within two hours.'
            : this.cook.damage + ' ruined this batch. ' + tip,
          loss: 100,
        },
      ],
    }
    this.menu = 'result'
    this.hurry = this.timer.running = false
    this.emit('warn')
    return true
  }
  serve() {
    if (this.completed) return false
    if (!this.canServe)
      return this.feedback(
        this.loc('plate') !== 'pass' ? 'Set your finished dish on the serving counter.' : this.guide().text,
        'warn',
      )
    const c = this.cook
    if (servingTemp(this) < 42)
      this.fault('cold', 'Bring hot food to the pass sooner. This plate cooled before service.', 8)
    if (c.burn > 5)
      this.fault(
        'burn',
        'Lower the heat earlier to avoid browning or drying out the food.',
        Math.min(95, Math.ceil(8 + c.burn * 0.91)),
      )
    if (c.hotSeconds > 66) this.fault('heat', 'Ease back the heat sooner for a gentler cook.', 7)
    if (this.id === 'soup' && c.simmerStirs < 3)
      this.fault('simmer', 'Stir every few minutes to prevent sticking.', 12)
    if (this.id === 'soup' && c.stock && c.liquid < 0.6)
      this.fault('liquid', 'Keep a gentle simmer to avoid boiling away too much broth.', 15)
    if (this.id === 'eggs' && c.dry > 50) this.fault('dry', 'Lift the curds sooner so they stay tender.', 12)
    if (c.peak > 72) this.fault('done', 'Check earlier so the center stays moist.', 10)
    if (this.id === 'salmon' && !c.ovenTime)
      this.fault('timer', 'Use a 10–15 minute oven timer as a reminder to check the fish.', 6)
    if (this.id === 'steak' && c.bastes < 3)
      this.fault('baste', 'Lower the heat sooner and baste while the center is still cooking.', 15)
    if (this.id === 'steak' && Math.abs(c.sear[0] - c.sear[1]) > 105)
      this.fault('faces', 'Give both sides similar time against the hot skillet.', 7)
    const suggestions = Object.values(this.faults)
    const score = Math.max(0, 100 - suggestions.reduce((n, f) => n + f.loss, 0))
    this.completed = { score, suggestions, stars: score >= 90 ? 3 : score >= 73 ? 2 : score >= 50 ? 1 : 0 }
    if (this.completed.stars > 0) this.records[this.id] = Math.max(score, this.records[this.id] || 0)
    this.menu = 'result'
    this.timer.running = false
    this.hurry = false
    this.emit('serve')
    this.emit('save')
    this.emit('voice', { index: score >= 90 ? 16 : 17 })
    return true
  }
  // Share pickup intent with gesture recognition. A tap can switch tools
  // after a measurement, while a drop or deliberate pour cannot.
  willPickUp(target, id, options = {}) {
    if (
      options.dropping ||
      options.explicitPour ||
      this.load[id] ||
      target === id ||
      !movable.includes(target)
    )
      return false
    const goal = this.guide()
    if (goal.pickup && goal.target === target) return true
    if (!seasonings.includes(id)) return false
    const c = this.cook
    return (
      (target === 'mix' && c.whisk >= 5) ||
      (target === 'sheet' && !!(c.oil && c.salt && c.pepper) && this.loc('lemon') === 'sheet') ||
      (target === 'plate' && this.id === 'caprese' && !!(c.salt && c.oil))
    )
  }
  // The desktop ray, a tracked controller and the touch interface all call
  // the same operations. Moving the view cannot manipulate the food.
  use(target, hand = 0, options = {}) {
    if (this.paused || !target) return false
    const id = this.hands[hand],
      location = this.loc(target),
      c = this.cook
    const { point, reverse = false, value, accuracy, amount } = options
    // A dangerous appliance must still be possible to switch off. A
    // stopped wash needs a fresh full cycle before any food is handled.
    if (
      (this.dirty || this.washing) &&
      c.danger >= 2 &&
      ['left', 'right', 'dial'].includes(target) &&
      (target === 'dial' ? c.dial : c.heat[target])
    ) {
      this.dirty = true
      this.washing = this.water = 0
      this.dial(target, 1, 0)
      this.feedback('Heat off. Wash your hands again before handling food.', 'warn')
      return true
    }
    if (ruined(c)) {
      const recovery = this.guide()
      if (recovery.discard && (target === recovery.target || (target === 'sheet' && this.id === 'salmon')))
        return this.discard()
      if (['left', 'right', 'dial'].includes(target)) {
        // Emergency shutoff stays possible, including while handling raw food.
        if (target === 'dial' ? c.dial : c.heat[target]) return this.dial(target, 1, 0)
        return false
      }
      if (
        ['rearPan', 'rearPot', 'frontPan', 'frontPot'].includes(target) &&
        pans.includes(id) &&
        target.toLowerCase().endsWith(id)
      )
        return this.place(hand, target.startsWith('front') ? 'home' : 'rear')
      if (!['oven', 'fridge', 'drawer', 'chef', 'sink', 'soap', 'tap'].includes(target))
        return this.feedback(recovery.text, 'warn')
    }
    if (this.washing > 0) return this.feedback('Finish washing your hands.', 'info', 1)
    if (
      this.dirty &&
      !['soap', 'tap', 'sink', 'chef', 'towel'].includes(target) &&
      !(id === 'towel' && (['sheet', 'rest'].includes(target) || location === 'rest')) &&
      !(this.id === 'eggs' && id === 'eggs' && target === 'mix' && c.cracked < 3)
    ) {
      return this.feedback('Use soap at the sink before touching anything else.', 'warn')
    }
    if (timerButtons.includes(target)) return this.pressTimer(target)
    if (target === 'timer' || target === 'ovenTimer') {
      this.menu = 'timer'
      this.timerEdit = this.timer.remaining ? Math.ceil(this.timer.remaining) : this.timerPreset()
      this.hurry = false
      return true
    }
    if (target === 'fridge') return this.door('fridge')
    if (target === 'drawer') return this.door('drawer')
    if (target === 'left' || target === 'right' || target === 'dial') {
      const current = target === 'dial' ? c.dial : c.heat[target]
      // A physical knob has end stops. A tap on a guided dial takes the
      // indicated setting directly, so reducing heat never flares it first.
      const step = reverse ? -1 : 1
      if (options.tuning) return this.dial(target, step, value ?? current + step)
      const goal = this.assist && !reverse && value === undefined && this.guide()
      const setting = goal && goal.target === target ? goal.setting : value
      return this.dial(target, step, setting)
    }
    if (target === 'bell') return this.serve()
    if (target === 'chef') return this.feedback(this.guide().text, 'info', 4)
    if (['tap', 'sink', 'soap'].includes(target)) return this.wash(hand, target)
    if (target === 'sheetStand' && id === 'sheet') {
      this.items.sheet.yaw = 0
      return this.place(hand, 'home')
    }
    if (target === 'oven') {
      if (id === 'sheet' && this.open.oven && !canLoadOven(c)) return this.door('oven', false)
      if (id === 'sheet' && this.id === 'salmon' && c.dial === 3 && !c.plate.main && c.check < READY)
        return this.insertSheet(hand)
      return this.door('oven')
    }
    if (target === 'counter') {
      if (id === 'plate') {
        const phase = this.guide()
        if (!this.safe || phase.step !== this.recipe.chapters.length - 1)
          return this.feedback('Finish the recipe first. ' + phase.text)
        return this.place(hand, 'pass')
      }
      return this.feedback('Bring your finished plate or bowl to this counter.')
    }
    if (target === 'panHandle' || target === 'potHandle') return this.grab(target.slice(0, 3), hand)
    if (['frontPan', 'frontPot', 'rearPan', 'rearPot'].includes(target)) {
      if (!pans.includes(id) || !target.toLowerCase().endsWith(id))
        return this.feedback('Use the matching burner for each pot or pan.')
      return this.place(hand, target.startsWith('front') ? 'home' : 'rear')
    }
    // A pointer can mean either “apply this tool” or “take that item”.
    // A direct pickup remains possible when another item is in the hand,
    // e.g. the finished plate while still holding the pepper mill.
    if (this.willPickUp(target, id, options)) return this.grab(target, hand)
    if (target === 'surface' && id && point)
      return this.placeLoose(hand, point, options.heading, options.blocked)
    if (target === 'plate' && raw.includes(id))
      return this.feedback('Keep raw foods separate from the serving plate.', 'warn')
    if (options.dropping && id === 'knife') return false
    if (id === 'knife' && (target === 'board' || (location === 'board' && !this.chopped(target)))) {
      const recommended = this.guide().target
      return this.cut(
        target === 'board' && this.loc(recommended) === 'board' ? recommended : target,
        hand,
        accuracy,
        options,
      )
    }
    if (target === 'prepMat') {
      if (!id) return this.feedback('Set ingredients here to keep them separate.')
      if (raw.includes(id)) return this.feedback('Keep raw foods on their own tray.', 'warn')
      if (!fridgeItems.includes(id) && !wells.includes(id))
        return this.feedback('Keep the prep tray clear for ingredients.')
      if (!this.fitsTray(id)) return this.feedback('The prep tray is full. Take an ingredient off first.')
      return this.place(hand, 'prepMat')
    }
    if (target === 'board') {
      if (!id) {
        const v = Object.values(this.items).find((i) => i.place === 'board')
        return v
          ? this.grab(v.id, hand)
          : this.feedback('Pick up an ingredient before placing it on the board.')
      }
      return this.onBoard(hand)
    }
    if (id === target) return this.putBack(hand)
    if (location === 'board' && cutCount[id] && !this.held(target)) {
      const next = this.guide()
      if (options.dropping || (next.target === 'board' && next.with === id)) return this.onBoard(hand)
    }
    if (['plate', 'sheet', 'pan', 'pot', 'mix', 'rest'].includes(location)) target = location
    if (pans.includes(target) && this.held(target)) return this.feedback('Set the cookware down first.')
    if (id && seasonings.includes(id) && ['pan', 'pot', 'rest', 'sheet', 'plate', 'mix'].includes(target)) {
      return this.season(id, target, hand, amount)
    }
    if (id && target === 'rest') return this.proteinTray(hand, 'rest')
    if (target === 'sheet' && this.loc('sheet') === 'oven') return this.proteinTray(hand, 'sheet')
    if (
      id &&
      target === 'sheet' &&
      ['lemon', 'asparagus', 'salmon', 'spatula', 'towel', 'probe', 'mitt'].includes(id)
    ) {
      if (id === 'mitt' && c.roast && c.check >= READY)
        return this.feedback('Use a spatula to serve the salmon.')
      return this.proteinTray(hand, 'sheet')
    }
    if (target === 'mix' && id && ['eggs', 'whisk'].includes(id)) {
      if (!options.dropping && id === 'whisk' && c.whisk >= 5 && this.guide().target === 'mix')
        return this.grab('mix', hand)
      return this.bowl(hand, options)
    }
    if (target === 'pan') return this.skillet(hand)
    if (target === 'pot') return this.pot(hand)
    if (
      target === 'plate' &&
      id &&
      (this.load[id] || ['chives', 'basil', 'tomato', 'mozzarella'].includes(id))
    )
      return this.onPlate(hand, point, options.local)
    if (movable.includes(target)) {
      if (options.dropping) return false
      if (this.load[id] && target !== 'plate')
        return this.feedback('Set the food down or return the utensil first.')
      return this.grab(target, hand)
    }
    return this.feedback(this.guide().text)
  }
}
