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
import { cookStep, newCook, READY } from './cooking.js'
import { guidance } from './guide.js'

export const SAVE_KEY = 'cucina-v1'
const raw = ['steak', 'salmon']
const seasoning = (id) => ({ stoveOil: 'oil', stoveSalt: 'salt', searOil: 'oil' })[id] || id
export const lower = (id) => nameOf(id).toLowerCase()
export const handPlace = (hand) => 'hand' + hand
export const prettyName = (g, id) => (id === 'plate' && g.id === 'soup' ? 'Soup bowl' : nameOf(id))

function freshItem(id) {
  return { id, place: 'home', clean: !produce.includes(id), cuts: 0, dry: false, placed: false, loose: null }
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
    this.seated = save?.seated === true
    this.clockRate = CLOCK_RATES.includes(save?.clockRate) ? save.clockRate : CLOCK_RATES[0]
    for (const { id } of RECIPES) {
      const best = save?.records?.[id]
      if (Number.isInteger(best) && best > 0 && best <= 100) this.records[id] = best
    }
    this.start(index)
  }
  snapshot() {
    const { records, sound, voice, assist, motion, seated, clockRate } = this
    return { records, sound, voice, assist, motion, seated, clockRate }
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
    this.dirty = this.warned = this.tongsDirty = this.probeDirty = false
    this.washStep = 0
    this.hurry = false
    this.faults = {}
    this.notice = ''
    this.noteTime = 0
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
    if (kind === 'warn') this.emit('warn')
    return false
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
    if (used) return { used: true, label: 'Added' }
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
    if (!this.safe || this.loc('plate') !== 'pass') return false
    if (this.id === 'caprese')
      return (
        p.tomato === 4 &&
        p.mozzarella === 4 &&
        this.loc('basil') === 'plate' &&
        this.cook.oil > 0 &&
        this.cook.salt > 0
      )
    if (this.id === 'eggs') return p.main && this.loc('chives') === 'plate'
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
    const seconds = dt * (this.hurry ? 48 : this.clockRate)
    if (this.washing > 0) {
      this.water = Math.max(this.water, 0.2)
      this.washing = Math.max(0, this.washing - seconds)
      if (!this.washing) {
        this.dirty = false
        this.feedback('Clean hands. Ready to cook.', 'good', 1.8)
      }
    }
    // Integrate in small increments, including during accelerated waiting.
    for (let left = seconds; left > 0; left -= 0.6) cookStep(this, Math.min(0.6, left))
    const timer = this.timer
    if (timer.running) {
      timer.remaining = Math.max(0, timer.remaining - seconds)
      if (timer.remaining < 0.001) {
        timer.done = true
        timer.running = false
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
  cycleClock() {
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
      running &&
      this.id === 'salmon' &&
      remaining >= 600 &&
      remaining <= 900 &&
      this.loc('sheet') === 'oven'
    )
      this.cook.ovenTime = true
    this.emit('timer')
    const label = running ? 'Timer running · ' : 'Timer paused · '
    this.feedback(
      remaining ? label + clockText(remaining) + ' · ' + clockLabel(this.clockRate) : 'Timer cleared',
      'good',
    )
  }
  timerPreset() {
    if (this.id === 'salmon') return 720
    if (this.id === 'steak') return this.cook.plate.main ? 180 : 90
    if (this.id === 'soup') return this.cook.boiled ? 720 : 240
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
    this.emit('switch', { id })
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
    if (item.withMitt) {
      const mitt = this.items.mitt
      mitt.place = mitt.from || 'home'
      item.withMitt = false
    }
    if (id === 'probe' && this.probeDirty) {
      item.loose = { x: -1.549, y: 0.939, z: 0.181, station: 'sink' }
      item.place = 'loose'
    }
    if (item.place === 'home') item.loose = null
    this.hands[hand] = null
    this.revision++
  }
  putBack(hand, quiet = false) {
    const id = this.hands[hand]
    if (!id) return false
    if (this.load[id]) {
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
    if (fridgeItems.includes(id) && item.place === 'home' && !this.open.fridge)
      return this.door('fridge', true)
    if (id === 'probe' && item.place === 'home' && !this.open.drawer) return this.door('drawer', true)
    if (pans.includes(id)) {
      if (this.cook.heat[burnerOf(id)])
        return this.feedback('Switch the burner off before moving the cookware.', 'warn')
      if (this.cook.degrees[id] > 52 && this.hands[hand] !== 'mitt')
        return this.feedback('Use a dry oven mitt on the hand gripping the hot handle.', 'warn')
    }
    if (item.place === 'oven') return this.feedback('Use a dry oven mitt to take out the tray.', 'warn')
    if (item.place === 'pass' && this.canServe)
      return this.feedback('Ring the brass bell to serve your dish.')
    if (['pot', 'pan', 'mix', 'plate', 'sheet'].includes(item.place))
      return this.feedback('Use the right utensil to lift food out.')
    if (id === 'steak' && item.place === 'rest') return this.feedback('Use tongs to handle the raw steak.')
    if (id === 'sheet' && this.cook.roast > 0 && this.hands[hand] !== 'mitt')
      return this.feedback('The tray is hot. Use the oven mitt.', 'warn')
    if (this.dirty && !['towel', 'soap'].includes(id))
      return this.feedback('Wash your hands at the sink after handling raw food.', 'warn')
    item.withMitt = pans.includes(id) && this.hands[hand] === 'mitt'
    if (item.withMitt) this.store(hand, id)
    else if (this.hands[hand]) this.putBack(hand, true)
    item.from = item.place
    item.place = handPlace(hand)
    this.hands[hand] = id
    this.emit('grab', { id, hand })
    this.revision++
    if (!this.relevant(id) && (fridgeItems.includes(id) || wells.includes(id)))
      this.feedback(
        prettyName(this, id) + ' isn’t needed for this dish. You can sort it on the prep tray.',
        'info',
        3.2,
      )
    return true
  }
  placeLoose(hand, point) {
    const id = this.hands[hand]
    if (
      !id ||
      pans.includes(id) ||
      raw.includes(id) ||
      id === 'eggs' ||
      this.load[id] ||
      (id === 'sheet' && this.cook.roast > 0)
    )
      return false
    this.items[id].loose = { ...point }
    this.store(hand, 'loose')
    this.emit('place', { id, hand })
    return true
  }
  place(hand, place, details = {}) {
    const id = this.hands[hand]
    this.store(hand, place)
    this.emit('place', { id, place, hand, ...details })
    return true
  }
  wash(hand, id) {
    const held = this.hands[hand]
    if (raw.includes(held) || held === 'eggs' || this.load[held] === 'raw')
      return this.feedback('Never wash raw meat, fish or eggs. Splashes spread germs.', 'warn')
    if (this.load[held]) return this.feedback('Put the food down before washing the utensil.')
    this.water = 1.3
    if (held === 'probe' || held === 'tongs') {
      if (held === 'probe') {
        this.probeDirty = false
        this.items.probe.from = 'home'
      } else this.tongsDirty = false
      this.feedback('Washed the ' + lower(held) + ' with hot, soapy water.', 'good')
      this.emit('water', { hand })
      return true
    }
    if (this.dirty || id === 'soap' || !held) {
      this.washStep = this.guide().step
      this.washing = 20
      this.water = 0.2
      this.emit('water', { hand })
      return true
    }
    if (!produce.includes(held)) return this.feedback('Rinse fresh produce under the tap.')
    this.items[held].clean = true
    this.items[held].dry = true
    this.feedback(prettyName(this, held) + ' rinsed and patted dry.', 'good', 1.8)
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
    const occupied = Object.values(this.items).filter((v) => v.place === 'board')
    if (occupied.length >= 3) {
      const extra = occupied.find((v) => !this.relevant(v.id))
      if (!this.relevant(id) || !extra)
        return this.feedback('Move a portion to the prep tray to clear some space.')
      if (Object.values(this.items).filter((v) => v.place === 'prepMat').length < 4) {
        extra.slot = this.freeSlot('prepMat')
        extra.place = 'prepMat'
        this.feedback(prettyName(this, extra.id) + ' set aside on the prep tray.')
      } else {
        extra.place = 'loose'
        extra.loose = { x: 1.582, y: 0.935, z: -0.221, station: 'prep' }
        this.feedback(prettyName(this, extra.id) + ' set aside beside the prep tray.')
      }
    }
    this.items[id].slot = this.freeSlot('board')
    return this.place(hand, 'board')
  }
  freeSlot(place) {
    const taken = new Set(
      Object.values(this.items)
        .filter((v) => v.place === place)
        .map((v) => v.slot),
    )
    return [0, 1, 2, 3].find((i) => !taken.has(i)) ?? 0
  }
  cut(id, hand, accuracy = 1) {
    if (this.loc(id) !== 'board' || !cutCount[id]) {
      const portion = Object.values(this.items).find((v) => v.place === 'board' && !this.chopped(v.id))
      if (!portion) return this.feedback('Put an uncut ingredient on the board first.')
      id = portion.id
    }
    if (this.chopped(id)) return this.feedback('Those pieces are ready to move.')
    this.items[id].cuts++
    const done = this.chopped(id)
    if (accuracy < 0.39) this.fault('cut', 'Follow the cut guide for even pieces.', 5)
    this.emit('cut', { id, hand, done })
    this.revision++
    if (done) this.feedback(prettyName(this, id) + ' ready.', 'good', 1.3)
    return true
  }
  season(id, target, hand, portion = 1) {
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
    if (this.id === 'eggs' && c.cracked < 3) return this.feedback('Crack all three eggs into the bowl first.')
    if (this.id === 'steak' && kind !== 'oil' && !this.items.steak.dry)
      return this.feedback('Season the steak after drying it.')
    if (this.id === 'salmon' && (!this.items.salmon.dry || this.cook.roast > 0))
      return this.feedback('Season the dry fillet on the tray before baking it.')
    if (this.id === 'steak' && kind === 'oil' && id !== 'searOil')
      return this.feedback('Choose the sunflower oil by the skillet for high heat.')
    if (this.id !== 'steak' && id === 'searOil')
      return this.feedback('Use the green bottle of olive oil for this recipe.')
    if (kind === 'stock') {
      if (c.tomato < 180 || c.baseStirs < 2 || this.loc('tomato') !== 'pot')
        return this.feedback('Stir and soften the tomatoes before adding stock.')
      if (!c.stock) c.degrees.pot = 43
    }
    c[kind] += portion
    if (c[kind] > 1.45) this.fault(kind, 'Use less ' + lower(id) + ' next time. Measure as you go.', 8)
    this.emit('pour', { id, target, hand })
    this.revision++
    const amount =
      kind === 'stock'
        ? '250 ml'
        : kind === 'oil'
          ? '1 tbsp'
          : kind === 'pepper'
            ? '¼ tsp'
            : this.id === 'steak'
              ? '½ tsp'
              : 'A measured pinch'
    this.feedback(amount + ' · ' + lower(id), 'good', 1.6)
    return true
  }
  bowl(hand) {
    const id = this.hands[hand],
      c = this.cook
    if (this.id !== 'eggs') return this.feedback('The mixing bowl is used for the herb scramble.')
    if (id === 'eggs' && c.cracked < 3) {
      c.cracked++
      this.emit('crack', { id, hand, target: 'mix' })
      if (c.cracked === 3) {
        this.store(hand, 'mix')
        this.dirty = true
      }
      this.revision++
      return true
    }
    if (id === 'whisk') {
      if (c.cracked < 3 || !c.salt)
        return this.feedback('Crack all three eggs and add a pinch of salt first.')
      if (this.loc('eggs') !== 'mix') return this.feedback('The bowl is empty.')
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
    if (this.probeDirty) return this.feedback('Wash the probe at the sink before checking again.', 'warn')
    if (
      (target === 'pan' && this.loc('steak') !== 'pan') ||
      (target === 'sheet' && (this.loc('salmon') !== 'sheet' || this.loc('sheet') === 'oven'))
    )
      return this.feedback('Check the thickest part after moving the tray clear of the oven.')
    c.check = c.core
    this.probeDirty = true
    this.emit('probe', { hand, target })
    const safe = c.core >= READY
    this.feedback(
      (Math.floor(c.core * 10) / 10).toFixed(1) +
        '°C · ' +
        (safe ? 'Safe temperature reached' : 'Keep cooking to at least 63°C'),
      safe ? 'good' : 'warn',
      4,
    )
    return true
  }
  skillet(hand) {
    const id = this.hands[hand],
      c = this.cook
    if (this.id === 'eggs') {
      if (id === 'butter') return this.place(hand, 'pan')
      if (id === 'mix') {
        if (c.whisk < 5 || this.loc('eggs') !== 'mix')
          return this.feedback('Whisk until no white streaks remain.')
        if (c.foam < 1) return this.feedback('Wait for the butter to foam gently.')
        this.items.eggs.place = 'pan'
        this.revision++
        this.emit('pour', { id, hand, target: 'pan' })
        return true
      }
      if (id === 'spatula' && this.loc('eggs') === 'pan' && !c.plate.main) {
        if (c.egg >= 71 && c.folds >= 5 && !c.heat.left) return this.scoop(id, 'scramble', hand)
        c.folds++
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
        if (c.degrees.pan < 181 || !c.oil)
          return this.feedback('Heat the sunflower oil until it shimmers first.')
        this.load.tongs = ''
        this.items.steak.place = 'pan'
        this.tongsDirty = true
        this.emit('place', { id: 'steak', place: 'pan', hand })
        this.revision++
        return true
      }
      if (this.loc('steak') !== 'pan' || c.plate.main)
        return this.feedback('Use the tongs to lift the seasoned steak.')
      if (c.check >= READY && c.bastes >= 3 && Math.min(...c.sear) >= 78 && !c.heat.left) {
        if (this.tongsDirty) return this.feedback('Wash the raw tongs at the sink before plating.', 'warn')
        return this.scoop(id, 'steak', hand)
      }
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
      if (this.loc('basil') === 'pot') c.finish++
      else if (c.stock) {
        // Each five-minute window needs a fresh sweep. Early stirring
        // cannot stand in for scraping the bottom later in the simmer.
        if (c.boiled && c.heat.right === 1)
          c.simmerStirs = Math.min(3, Math.floor(c.simmer / 300) + 1, c.simmerStirs + 1)
      } else if (this.loc('garlic') !== 'pot') c.stirs++
      else if (this.loc('tomato') === 'pot') c.baseStirs++
      else c.aromatics++
      this.emit('stir', { hand, target: 'pot' })
      this.revision++
      return true
    }
    if (id === 'ladle') {
      if (!c.finish || c.simmer < 720 || !this.heatOff('right'))
        return this.feedback('Finish simmering and stir in the basil off heat.')
      if (c.plate.soup >= 2) return this.feedback('Your bowl is full.')
      return this.scoop(id, 'soup', hand)
    }
    if (id === 'basil') {
      if (!this.items[id].clean) return this.feedback('Rinse the fresh leaves before tearing them.')
      if (c.heat.right || c.simmer < 720) return this.feedback('Save the basil for the end, off heat.')
      return this.place(hand, 'pot')
    }
    if (!['tomato', 'onion', 'garlic'].includes(id)) return this.feedback('Check your soup ingredients.')
    if (!this.chopped(id)) return this.feedback('Use the knife on the board first.')
    if (!c.oil) return this.feedback('Coat the pot with olive oil first.')
    if (id === 'garlic' && (c.onion < 240 || c.stirs < 3 || !c.salt))
      return this.feedback('Soften the seasoned onion until translucent first.')
    if (id === 'tomato' && (!c.aromatics || c.garlic < 30))
      return this.feedback('Let the garlic cook briefly first.')
    if (id === 'tomato') c.degrees.pot = 84
    return this.place(hand, 'pot')
  }
  scoop(id, contents, hand) {
    if (this.load[id]) return this.feedback('Move the ' + lower(id) + ' to the serving plate.')
    this.load[id] = contents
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
      if (id === 'mitt') return this.insertSheet(hand)
      if (id === 'spatula' && !c.plate.main) {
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
    if (c.dial !== 3 || c.degrees.oven < 170) return this.feedback('Preheat to 200°C with the door closed.')
    if (this.hands[hand] === 'sheet') this.store(hand, 'oven')
    else this.items.sheet.place = 'oven'
    this.revision++
    this.emit('place', { id: 'sheet', place: 'oven', hand })
    return true
  }
  onPlate(hand, point) {
    const id = this.hands[hand],
      c = this.cook,
      p = c.plate
    if (this.load[id]) {
      const contents = this.load[id]
      if (contents === 'raw')
        return this.feedback('Keep raw meat off the serving plate. Use the hot skillet.', 'warn')
      if (contents === 'soup') p.soup++
      else p.main = true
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
        // The plate guides a ring. Aim chooses the start and direction,
        // while each slice still needs to be picked up and set down.
        if (!p.sequence.length && point) p.angle = Math.atan2(point.x, point.z)
        if (p.sequence.length === 1 && point)
          p.dir = Math.sin(Math.atan2(point.x, point.z) - (p.angle || 0)) < 0 ? -1 : 1
        if (p.sequence.at(-1) === id)
          this.fault('pattern', 'Alternate tomato and mozzarella for a balanced bite.', 8)
        p.sequence.push(id)
        p[id]++
        this.store(hand, p[id] >= 4 ? 'plate' : 'board')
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
  serve() {
    if (!this.canServe)
      return this.feedback(
        this.loc('plate') !== 'pass' ? 'Set your finished dish on the serving counter.' : this.guide().text,
        'warn',
      )
    const c = this.cook
    if (c.burn > 5)
      this.fault(
        'burn',
        'Lower the heat earlier to avoid browning or drying out the food.',
        Math.min(30, Math.round(c.burn * 0.42)),
      )
    if (c.hotSeconds > 66) this.fault('heat', 'Ease back the heat sooner for a gentler cook.', 7)
    if (c.core > 72) this.fault('done', 'Check earlier so the center stays moist.', 10)
    if (this.id === 'salmon' && !c.ovenTime)
      this.fault('timer', 'Use a 10–15 minute oven timer as a reminder to check the fish.', 6)
    if (this.id === 'steak' && Math.abs(c.sear[0] - c.sear[1]) > 105)
      this.fault('faces', 'Give both sides similar time against the hot skillet.', 7)
    const suggestions = Object.values(this.faults)
    const score = Math.max(35, 100 - suggestions.reduce((n, f) => n + f.loss, 0))
    this.completed = { score, suggestions, stars: score >= 90 ? 3 : score >= 73 ? 2 : 1 }
    this.records[this.id] = Math.max(score, this.records[this.id] || 0)
    this.menu = 'result'
    this.timer.running = false
    this.hurry = false
    this.emit('serve')
    this.emit('save')
    this.emit('voice', { index: score >= 90 ? 16 : 17 })
    return true
  }
  // The desktop ray, a tracked controller and the touch interface all call
  // the same operations. Moving the view cannot manipulate the food.
  use(target, hand = 0, options = {}) {
    if (this.paused || !target) return false
    const id = this.hands[hand],
      location = this.loc(target),
      c = this.cook
    const { point, reverse = false, value, accuracy, amount } = options
    if (timerButtons.includes(target)) return this.pressTimer(target)
    if (target === 'timer' || target === 'ovenTimer') {
      this.menu = 'timer'
      this.timerEdit = this.timer.remaining ? Math.ceil(this.timer.remaining) : this.timerPreset()
      this.hurry = false
      return true
    }
    if (target === 'fridge') return this.door('fridge')
    if (target === 'drawer') return this.door('drawer')
    if (target === 'left' || target === 'right' || target === 'dial')
      return this.dial(target, reverse ? -1 : 1, value)
    if (target === 'bell') return this.serve()
    if (target === 'chef') return this.feedback(this.guide().text, 'info', 4)
    if (this.washing > 0) return this.feedback('Finish washing your hands.', 'info', 1)
    if (['tap', 'sink', 'soap'].includes(target)) return this.wash(hand, target)
    if (target === 'oven') {
      if (id === 'sheet' && this.open.oven && this.cook.degrees.oven < 170) return this.door('oven', false)
      if (id === 'sheet' && this.loc('sheet') !== 'oven') return this.insertSheet(hand)
      return this.door('oven')
    }
    if (target === 'counter') {
      if (id === 'plate') {
        const phase = this.guide()
        if (phase.step !== this.recipe.chapters.length - 1)
          return this.feedback('Finish the recipe first. ' + phase.text)
        return this.place(hand, 'pass')
      }
      return this.feedback('Bring your finished plate or bowl to this counter.')
    }
    if (this.dirty && target !== 'towel' && id !== 'towel')
      return this.feedback('Use soap at the sink before touching other food.', 'warn')
    if (target === 'panHandle' || target === 'potHandle') return this.grab(target.slice(0, 3), hand)
    if (['frontPan', 'frontPot', 'rearPan', 'rearPot'].includes(target)) {
      if (!pans.includes(id) || !target.toLowerCase().endsWith(id))
        return this.feedback('Use the matching burner for each pot or pan.')
      return this.place(hand, target.startsWith('front') ? 'home' : 'rear')
    }
    // A pointer can mean either “apply this tool” or “take that item”.
    // A direct pickup remains possible when another item is in the hand,
    // e.g. the finished plate while still holding the pepper mill.
    const intent = this.guide()
    if (
      intent.target === target &&
      intent.pickup &&
      !options.explicitPour &&
      !options.dropping &&
      target !== id &&
      movable.includes(target)
    ) {
      return this.grab(target, hand)
    }
    if (target === 'plate' && (raw.includes(id) || id === 'eggs'))
      return this.feedback('Keep raw foods separate from the serving plate.', 'warn')
    if (id === 'knife' && (target === 'board' || (location === 'board' && !this.chopped(target)))) {
      const recommended = this.guide().target
      return this.cut(
        target === 'board' && this.loc(recommended) === 'board' ? recommended : target,
        hand,
        accuracy,
      )
    }
    if (target === 'prepMat') {
      if (!id) return this.feedback('Set ingredients here to keep them separate.')
      if (raw.includes(id) || id === 'eggs') return this.feedback('Keep raw foods on their own tray.', 'warn')
      if (!fridgeItems.includes(id) && !wells.includes(id))
        return this.feedback('Keep the prep tray clear for ingredients.')
      if (Object.values(this.items).filter((i) => i.place === 'prepMat').length >= 4)
        return this.feedback('The prep tray is full. Take an ingredient off first.')
      this.items[id].slot = this.freeSlot('prepMat')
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
    if (location === 'board' && cutCount[id] && !this.held(target)) return this.onBoard(hand)
    if (['plate', 'sheet', 'pan', 'pot', 'mix', 'rest'].includes(location)) target = location
    if (id && seasonings.includes(id) && ['pan', 'pot', 'rest', 'sheet', 'plate', 'mix'].includes(target)) {
      // A finished measurement goes back on the counter before lifting a vessel.
      if (
        ((target === 'mix' && c.whisk >= 5) ||
          (target === 'sheet' && c.oil && c.salt && c.pepper && this.loc('lemon') === 'sheet') ||
          (target === 'plate' && this.id === 'caprese' && c.salt && c.oil)) &&
        !options.explicitPour
      )
        return this.grab(target, hand)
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
      if (id === 'whisk' && c.whisk >= 5 && this.guide().target === 'mix') return this.grab('mix', hand)
      return this.bowl(hand)
    }
    if (target === 'pan') return this.skillet(hand)
    if (target === 'pot') return this.pot(hand)
    if (
      target === 'plate' &&
      id &&
      (this.load[id] || ['chives', 'basil', 'tomato', 'mozzarella'].includes(id))
    )
      return this.onPlate(hand, point)
    if (movable.includes(target)) {
      if (this.load[id] && target !== 'plate')
        return this.feedback('Set the food down or return the utensil first.')
      return this.grab(target, hand)
    }
    if (target === 'surface' && id && point) return this.placeLoose(hand, point)
    return this.feedback(this.guide().text)
  }
}
