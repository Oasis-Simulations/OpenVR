import { HEAT, clockText } from './recipes.js'
import { fridgeItems, nameOf } from './layout.js'
import {
  READY,
  SET,
  FOLDS,
  ruined,
  canLoadOven,
  needsBroth,
  coolButter,
  coolOil,
  searTarget,
  garlicReady,
  stockReady,
  canLiftSteak,
  protectCrust,
  scrapeSoup,
} from './cooking.js'

const lower = (id) => nameOf(id).toLowerCase()
const toolVerb = {
  knife: 'Slice',
  spoon: 'Stir',
  tongs: 'Turn',
  whisk: 'Whisk',
  ladle: 'Scoop',
  probe: 'Check',
  spatula: 'Fold',
  towel: 'Pat dry',
  mitt: 'Lift',
}

// A recommendation is derived from what actually happened, including work done
// out of order. Input never advances a chapter counter or calls the guide to cook.
export function guidance(g) {
  const c = g.cook,
    p = c.plate,
    foods = g.items
  const loc = (id) => g.loc(id),
    holding = (id) => g.hands.includes(id)
  let step = 0
  function ask(target, text, verb = '', extra = {}) {
    // Prompt while the player is still beside the fridge, before carrying
    // a portion away. Manual movements remain possible in either order.
    if (!g.dirty && g.open.fridge && fridgeItems.includes(extra.with) && foods[extra.with].from === 'home') {
      return ask('fridge', 'Close the fridge to keep the food cold.', 'Close fridge')
    }
    const station = g.stationOf(target)
    return { target, text, verb, station, step, title: g.recipe.chapters[step][0], ...extra }
  }
  function pick(id, verb, extra) {
    if (id === 'probe' && loc(id) === 'home' && !g.open.drawer)
      return ask('drawer', 'Open the utensil drawer below the board.', 'Open drawer', extra)
    if (fridgeItems.includes(id) && loc(id) === 'home' && !g.open.fridge)
      return ask('fridge', 'Open the fridge for ' + lower(id) + '.', 'Open fridge', extra)
    const name =
      id === 'eggs'
        ? 'three eggs'
        : id === 'plate' && g.id === 'soup'
          ? 'the soup bowl'
          : id === 'garlic'
            ? 'the garlic'
            : 'the ' + lower(id)
    const text = verb || 'Pick up ' + name + '.'
    return ask(id, text, 'Pick up', { ...extra, pickup: true, verb: 'Pick up' })
  }
  function move(id, to, text, extra = {}) {
    if (!holding(id)) return pick(id, null, extra)
    return ask(to, text, extra.verb || 'Place', { with: id, ...extra })
  }
  function use(id, to, text, verb, extra = {}) {
    if (!holding(id)) return pick(id, null, extra)
    return ask(to, text, verb || toolVerb[id] || 'Use', { with: id, ...extra })
  }
  function rinse(id, voice) {
    if (!holding(id))
      return pick(
        id,
        id === 'tomato'
          ? g.id === 'soup'
            ? 'Pick up two ripe tomatoes.'
            : 'Pick up a tomato from the produce bins.'
          : null,
        { voice },
      )
    return ask('sink', 'Rinse the ' + lower(id) + ' under running water.', 'Rinse', { with: id })
  }
  function prep(id, voice) {
    if (g.chopped(id)) return null
    if (!foods[id].clean) return rinse(id, voice)
    if (loc(id) !== 'board')
      return move(id, 'board', 'Put the ' + lower(id) + ' on the cutting board.', { voice })
    const chop = {
      onion: 'Dice the onion',
      asparagus: 'Trim the woody ends',
      garlic: g.id === 'steak' ? 'Crush the garlic with the flat of the knife' : 'Mince the garlic',
      chives: 'Chop the chives',
      tomato: g.id === 'soup' ? 'Chop both tomatoes' : 'Slice the tomato',
    }
    const cuts = g.cutsNeeded(id)
    return use(
      'knife',
      id,
      (chop[id] || 'Slice the ' + lower(id)) + '.',
      id === 'garlic' && g.id === 'steak' ? 'Crush' : 'Cut',
      { meter: [foods[id].cuts, cuts], gesture: 'cut', voice },
    )
  }
  const flavor = (id, target, label) =>
    use(
      id,
      target,
      label,
      id === 'pepper' ? 'Grind' : id.toLowerCase().includes('salt') ? 'Sprinkle' : 'Pour',
      { gesture: 'pour' },
    )
  const heat = (key, n) =>
    ask(
      key,
      n
        ? 'Set the ' + (key === 'left' ? 'skillet' : 'pot') + ' burner to ' + HEAT[n].toLowerCase() + '.'
        : 'Turn off the ' + (key === 'left' ? 'skillet' : 'pot') + ' burner.',
      n ? 'Turn dial' : 'Turn off',
      { setting: n },
    )
  const wait = (target, text, value, goal, voice) =>
    ask(target, text, 'Watch', { meter: [Math.min(value, goal), goal], wait: true, voice })
  const wash = () => ask('soap', 'Wash your hands with soap after raw food.', 'Wash hands')
  const clean = (id) => use(id, 'sink', 'Wash the ' + lower(id) + ' with hot, soapy water.', 'Wash tool')
  const mix = (tool, target, text, n, total, voice) =>
    use(tool, target, text, toolVerb[tool], { meter: [Math.min(n, total), total], gesture: 'stir', voice })
  function probe(target, voice) {
    if (holding('probe') && g.open.drawer) return ask('drawer', 'Slide the drawer closed.', 'Close drawer')
    if (g.probeDirty) return clean('probe')
    return use('probe', target, 'Check the thickest part. Aim for at least 63°C.', 'Check temperature', {
      voice,
    })
  }
  function serve() {
    if (g.open.fridge) return ask('fridge', 'Close the fridge to keep the food cold.', 'Close fridge')
    if (g.open.oven) return ask('oven', 'Close the oven door.', 'Close oven')
    if (c.heat.left) return heat('left', 0)
    if (c.heat.right) return heat('right', 0)
    if (c.dial) return ask('dial', 'Turn the oven off.', 'Turn off', { setting: 0 })
    for (const id of ['probe', 'tongs', 'whisk', 'spatula']) if (g.dirtyTool(id)) return clean(id)
    if (g.open.drawer) return ask('drawer', 'Close the utensil drawer.', 'Close drawer')
    if (loc('plate') !== 'pass') return move('plate', 'counter', 'Set your dish by the bell.', { voice: 15 })
    return ask('bell', 'Ring the bell for Chef Lucia.', 'Serve')
  }
  if (ruined(c)) {
    step = g.chapter
    for (const key of ['left', 'right']) if (c.heat[key]) return { ...heat(key, 0), title: 'Batch ruined' }
    if (c.dial)
      return ask('dial', 'Turn the oven off before discarding the batch.', 'Turn dial', {
        setting: 0,
        title: 'Batch ruined',
      })
    if (c.expired)
      return ask('chef', 'Two hours out of refrigeration. Discard this batch.', 'Discard batch', {
        discard: true,
        title: 'Food safety',
      })
    const target = g.id === 'salmon' ? 'oven' : g.id === 'soup' ? 'pot' : 'pan'
    if (holding(target)) return moveCookware(target, true)
    return ask(target, 'This batch is beyond saving. Discard it for a fresh start.', 'Discard batch', {
      discard: true,
      title: 'Batch ruined',
    })
  }
  if (g.washing > 0) {
    step = g.washStep
    return ask('sink', 'Scrub with soap for 20 seconds.', 'Washing', {
      meter: [Math.max(0, 20 - g.washing), 20],
      wait: true,
    })
  }
  // A raw-food task can begin out of order. Only request actions the player
  // can safely perform before touching the next clean handle or ingredient.
  if (['eggs', 'steak', 'salmon'].some((id) => holding(id) && id !== g.id)) {
    step = g.chapter
    return ask('soap', 'Put the raw portion back and wash your hands.', 'Wash hands')
  }
  if (g.dirty) {
    step = g.id === 'salmon' ? 3 : 1
    if (g.id === 'eggs' && holding('eggs') && c.cracked < 3)
      return use('eggs', 'mix', 'Tap the top rim of the bowl. Lift for the next egg.', 'Crack egg', {
        meter: [c.cracked, 3],
        gesture: 'crack',
      })
    if (g.id === 'steak' && foods.steak.placed && !foods.steak.dry)
      return use('towel', 'rest', 'Pat both sides dry with a paper towel.', 'Pat dry', { voice: 10 })
    if (g.id === 'salmon' && loc('salmon') === 'sheet' && !foods.salmon.dry)
      return use('towel', 'sheet', 'Blot the salmon with a fresh paper towel.', 'Pat dry')
    return wash()
  }
  function moveCookware(id, rear) {
    const key = (rear ? 'rear' : 'front') + (id === 'pan' ? 'Pan' : 'Pot')
    if (holding(id))
      return ask(key, 'Set the ' + lower(id) + ' on the ' + lower(key) + '.', 'Set down', { with: id })
    if (c.degrees[id] > 52 && !holding('mitt'))
      return pick('mitt', 'Use a dry mitt to move the hot ' + lower(id) + '.')
    return ask(id + 'Handle', 'Lift the ' + lower(id) + ' by the handle.', 'Lift', {
      with: holding('mitt') ? 'mitt' : undefined,
    })
  }
  if (
    holding('sheet') &&
    (g.id !== 'salmon' ||
      loc('lemon') !== 'sheet' ||
      !c.oil ||
      !c.salt ||
      !c.pepper ||
      c.check >= READY ||
      c.core >= READY ||
      p.main)
  ) {
    step = g.chapter
    return ask('sheetStand', 'Set the tray down beside the oven.', 'Set down', { with: 'sheet' })
  }
  const finishedSoup = g.id === 'soup' && c.simmer >= 720
  const donePan = g.id === 'eggs' ? c.eggPeak >= SET : canLiftSteak(c)
  if (holding('pan') || (['eggs', 'steak'].includes(g.id) && loc('pan') === 'rear' && !p.main && !donePan)) {
    step = g.chapter
    return moveCookware('pan', false)
  }
  if (holding('pot') || (g.id === 'soup' && loc('pot') === 'rear' && !finishedSoup)) {
    step = g.chapter
    return moveCookware('pot', finishedSoup)
  }
  switch (g.id) {
    case 'caprese': {
      const tomato = prep('tomato', loc('tomato') === 'board' ? 1 : undefined)
      if (tomato) return tomato
      step = 1
      const cheese = prep('mozzarella', 2)
      if (cheese) return cheese
      step = 2
      if (p.tomato < 4 || p.mozzarella < 4) {
        let id = p.tomato <= p.mozzarella ? 'tomato' : 'mozzarella'
        if (p.sequence.at(-1) === id && p[id === 'tomato' ? 'mozzarella' : 'tomato'] < 4)
          id = id === 'tomato' ? 'mozzarella' : 'tomato'
        if (!p.sequence.length && !holding(id) && (holding('mozzarella') || holding('tomato')))
          id = holding('mozzarella') ? 'mozzarella' : 'tomato'
        const extra = { voice: 3, meter: [p.sequence.length, 8] }
        const arrange =
          p.sequence.length === 0
            ? 'Place the first slice anywhere around the rim.'
            : p.sequence.length === 1
              ? 'Overlap the first slice on either side.'
              : 'Follow the ring. Alternate tomato and mozzarella.'
        return holding(id)
          ? ask('plate', arrange, 'Arrange', {
              with: id,
              ...extra,
            })
          : pick(id, 'Pick up a ' + lower(id) + ' slice.', extra)
      }
      step = 3
      if (!foods.basil.clean) return rinse('basil')
      if (loc('basil') !== 'plate') return move('basil', 'plate', 'Tear the basil over the salad.')
      step = 4
      if (!c.oil) return flavor('oil', 'plate', 'Drizzle 1 tbsp of olive oil over the slices.')
      if (!c.salt) return flavor('salt', 'plate', 'Finish with a pinch of sea salt.')
      break
    }
    case 'eggs': {
      // If eggs went in early, the skillet takes priority over garnish.
      if (loc('eggs') !== 'pan' || p.main) {
        const herbs = prep('chives', 4)
        if (herbs) return herbs
      }
      if (loc('eggs') === 'pan' && c.eggPeak >= SET && c.heat.left) {
        step = 5
        return heat('left', 0)
      }
      step = 1
      if (c.cracked < 3)
        return use('eggs', 'mix', 'Tap the top rim of the bowl. Lift for the next egg.', 'Crack egg', {
          meter: [c.cracked, 3],
          gesture: 'crack',
        })
      step = 2
      if (!c.salt) return flavor('salt', 'mix', 'Season with a pinch of salt.')
      if (c.whisk < 5) return mix('whisk', 'mix', 'Whisk the eggs until evenly yellow.', c.whisk, 5, 5)
      step = loc('eggs') === 'pan' ? 4 : 3
      if (loc('eggs') !== 'pan' && coolButter(c)) {
        if (c.heat.left) return heat('left', 0)
        return wait('pan', 'Let the skillet cool before adding the eggs.', 218 - c.degrees.pan, 100)
      }
      if (!p.main && c.eggPeak < SET && c.heat.left !== 1) return heat('left', 1)
      if (g.whiskDirty && loc('eggs') !== 'pan') return clean('whisk')
      if (loc('butter') !== 'pan') return move('butter', 'pan', 'Add butter to the warm skillet.')
      if (c.foam < 1) return wait('pan', 'Let the butter melt and foam gently.', c.foam * 100, 100)
      step = 4
      if (loc('eggs') !== 'pan')
        return use('mix', 'pan', 'Tip the beaten eggs into the skillet.', 'Pour', {
          gesture: 'pour',
          voice: 6,
        })
      if (c.eggPeak < SET) {
        if (!holding('spatula')) return pick('spatula', null, { voice: 6 })
        const goal = FOLDS[c.folds] || SET
        if (c.folds < 5 && c.eggPeak >= goal && c.foldDelay > 0)
          return wait('pan', 'Let the next layer of egg start to set.', 9 - c.foldDelay, 9, 6)
        if (c.eggPeak < goal)
          return {
            ...wait(
              'pan',
              c.folds === 5
                ? 'Let the curds set fully. Watch for any liquid.'
                : 'Let the next layer start to set.',
              c.egg,
              goal,
              6,
            ),
            with: 'spatula',
            gesture: 'stir',
          }
        return mix('spatula', 'pan', 'Sweep the bottom and fold the curds in.', c.folds, 5, 6)
      }
      step = 5
      if (c.heat.left !== 0) return heat('left', 0)
      if (g.spatulaDirty) return clean('spatula')
      if (g.whiskDirty) return clean('whisk')
      if (!p.main)
        return g.load.spatula
          ? use('spatula', 'plate', 'Slide the eggs onto the plate.', 'Plate')
          : use('spatula', 'pan', 'Lift the eggs out of the skillet.', 'Lift')
      if (loc('chives') !== 'plate')
        return move('chives', 'plate', 'Sprinkle the chopped chives over the eggs.')
      break
    }
    case 'soup': {
      for (const id of ['onion', 'garlic', 'tomato']) {
        const next = prep(id, 7)
        if (next) return next
      }
      step = 1
      if (!c.boiled && !c.stock && c.heat.right !== 2) return heat('right', 2)
      if (!c.oil) return flavor('stoveOil', 'pot', 'Pour 1 tbsp of olive oil into the pot.')
      if (loc('onion') !== 'pot') return move('onion', 'pot', 'Add the diced onion to the oil.')
      if (!c.salt) return flavor('stoveSalt', 'pot', 'Sprinkle a pinch of salt over the onion.')
      if (c.stirs < 3 && c.degrees.pot <= 65)
        return wait('pot', 'Let the oil warm gently.', c.degrees.pot, 66)
      if (c.stirs < 3 && c.onion >= 80 * c.stirs)
        return mix('spoon', 'pot', 'Stir the onion to coat it evenly.', c.stirs, 3)
      if (c.onion < 240) return wait('pot', 'Soften the onion until translucent.', c.onion, 240)
      step = 2
      if (loc('garlic') !== 'pot') return move('garlic', 'pot', 'Add the minced garlic.')
      if (!c.aromatics && !garlicReady(c))
        return mix('spoon', 'pot', 'Stir the garlic through the softened onion.', 0, 1)
      if (c.garlic < 30)
        return {
          ...wait('pot', 'Cook the garlic briefly, just until fragrant.', c.garlic, 30),
          with: 'spoon',
          gesture: 'stir',
        }
      step = 3
      if (loc('tomato') !== 'pot')
        return move('tomato', 'pot', 'Tip the chopped tomatoes and juices into the pot.')
      if (!stockReady(c) && c.baseStirs < 2 && c.tomato >= 80 * c.baseStirs)
        return mix('spoon', 'pot', 'Stir and crush a few chunks.', c.baseStirs, 2)
      if (!stockReady(c) && c.tomato < 180)
        return wait('pot', 'Watch for the tomatoes to release their juices.', c.tomato, 180)
      step = 4
      if (!c.stock) return flavor('stock', 'pot', 'Pour in 250 ml of stock.')
      if (needsBroth(c)) {
        if (c.heat.right) return heat('right', 0)
        return flavor('stock', 'pot', 'Top up the pot with stock to replace the lost liquid.')
      }
      if (!c.boiled && c.heat.right !== 3) return heat('right', 3)
      if (!c.boiled) return wait('pot', 'Bring the soup to a rolling boil.', c.degrees.pot, 100)
      step = 5
      if (c.simmer < 720 && c.heat.right !== 1) return { ...heat('right', 1), voice: 8 }
      if (c.simmer < 720) {
        const window = Math.floor(c.simmer / 300)
        if (c.degrees.pot <= 65)
          return wait('pot', 'Warm the soup gently before stirring.', c.degrees.pot, 66)
        if (c.lastSweep !== window || scrapeSoup(c))
          return mix('spoon', 'pot', 'Sweep the bottom to keep the soup from sticking.', window, 3)
        return wait('pot', 'Simmer gently for ' + clockText(720 - c.simmer) + ' more.', c.simmer, 720)
      }
      step = 6
      if (c.heat.right !== 0) return { ...heat('right', 0), voice: 9 }
      if (loc('pot') !== 'rear') return { ...moveCookware('pot', true), voice: 9 }
      if (!foods.basil.clean) return rinse('basil')
      if (loc('basil') !== 'pot') return move('basil', 'pot', 'Tear in the basil, off the heat.')
      if (!c.finish) return mix('spoon', 'pot', 'Stir in the fresh basil.', 0, 1)
      step = 7
      if (p.soup < 2)
        return g.load.ladle
          ? use('ladle', 'plate', 'Pour the soup into the serving bowl.', 'Pour', { gesture: 'pour' })
          : use('ladle', 'pot', 'Dip the ladle into the soup.', 'Scoop', { meter: [p.soup, 2] })
      break
    }
    case 'steak': {
      const next = prep('garlic')
      if (next) return next
      if (!foods.rosemary.clean) return rinse('rosemary')
      if (holding('rosemary') && !foods.steak.placed && g.fitsTray('rosemary'))
        return ask('prepMat', 'Set the dry rosemary on the prep tray.', 'Set down', { with: 'rosemary' })
      step = 1
      if (!foods.steak.placed) return move('steak', 'rest', 'Set the steak on the separate raw meat tray.')
      if (!foods.steak.dry)
        return use('towel', 'rest', 'Pat both sides dry with a paper towel.', 'Pat dry', { voice: 10 })
      if (!c.salt) return flavor('stoveSalt', 'rest', 'Season both sides with salt.')
      if (!c.pepper) return flavor('pepper', 'rest', 'Grind pepper over both sides.')
      step = 2
      if (loc('steak') === 'rest') {
        if (coolOil(c)) {
          if (c.heat.left === 3) return heat('left', 2)
          return wait('pan', 'Let the oil stop smoking before searing.', 218 - c.degrees.pan, 13)
        }
        if (c.heat.left !== 3 && !(c.hotOil > 80 && c.heat.left === 2)) return heat('left', 3)
        if (g.load.tongs === 'raw' && !c.oil)
          return ask('rest', 'Set the steak back while you heat the oil.', 'Set down', { with: 'tongs' })
        if (!c.oil) return flavor('searOil', 'pan', 'Add 1 tbsp of sunflower oil.')
        if (c.degrees.pan < searTarget(c))
          return wait('pan', 'Let the oil heat until it shimmers.', c.degrees.pan, searTarget(c))
        if (!g.load.tongs) return use('tongs', 'rest', 'Lift the steak with the tongs.', 'Lift')
        return use('tongs', 'pan', 'Lower the steak into the pan, away from you.', 'Lay down')
      }
      step = 3
      if (!p.main && Math.min(...c.sear) < 78) {
        if (c.sear[c.face] >= 78 && c.peak >= READY && g.tongsDirty) return clean('tongs')
        if (c.sear[c.face] >= 78)
          return use('tongs', 'pan', 'Turn the steak with the tongs.', 'Flip', { gesture: 'flip' })
        if (c.heat.left < 2 || (c.heat.left === 2 && c.hotOil > 80)) return heat('left', 3)
        return wait('pan', 'Sear this side until a brown crust forms.', c.sear[c.face], 78)
      }
      step = 4
      if (!p.main && protectCrust(c)) {
        if (c.heat.left) return heat('left', 0)
        if (c.core < READY || (c.bastes < 3 && c.peak < 68))
          return wait('pan', 'Let the hot skillet cool with the burner off.', 218 - c.degrees.pan, 71)
      }
      // If the center is already drying out, save the steak. Missing
      // the baste costs technique points, but reheating for it is worse.
      if (c.peak >= 68 && c.bastes < 3 && !p.main) {
        if (c.check < READY && c.core < READY) {
          if (c.heat.left !== 1) return heat('left', 1)
          return wait('pan', 'Warm the center gently before probing.', c.core, READY)
        }
        if (c.heat.left) return heat('left', 0)
      } else if (!p.main) {
        const residual = c.peak >= READY && c.degrees.pan >= 85
        if (
          !p.main &&
          !(residual && !c.heat.left) &&
          c.heat.left !== 1 &&
          (c.bastes < 3 || (c.check < READY && (c.core < READY || c.heat.left > 1)))
        )
          return { ...heat('left', 1), voice: 11 }
        if (!p.main && loc('butter') !== 'pan' && c.degrees.pan > 147)
          return wait('pan', 'Let the pan cool a little to protect the butter.', 218 - c.degrees.pan, 71, 11)
        for (const id of ['butter', 'garlic', 'rosemary']) {
          if (loc(id) !== 'pan')
            return move(id, 'pan', 'Add the ' + lower(id) + ' to the skillet.', { voice: 11 })
        }
        if (c.bastes < 3) {
          if (c.heat.left !== 1 && !(residual && !c.heat.left)) return heat('left', 1)
          if (c.foam < 1 || c.degrees.pan < 75)
            return wait('pan', 'Wait for the butter to foam.', c.foam * 100, 100)
          if (c.panned - c.lastBaste < 2.5)
            return wait('pan', 'Let the butter pool again.', c.panned - c.lastBaste, 2.5)
        }
        if (c.bastes < 3)
          return use('spoon', 'pan', 'Spoon foaming butter over the steak.', 'Baste', {
            gesture: 'stir',
            meter: [c.bastes, 3],
            voice: 11,
          })
      }
      step = 5
      if (c.check < READY) {
        if (c.core < READY) {
          if (c.foam < 1 || c.degrees.pan < 75)
            return wait('pan', 'Let the butter warm and foam again.', c.foam * 100, 100)
          return wait('pan', 'Keep basting gently before checking the center.', c.core, READY, 12)
        }
        return probe('pan', 12)
      }
      step = 6
      if (c.heat.left !== 0) return heat('left', 0)
      if (g.probeDirty) return clean('probe')
      if (g.tongsDirty) return clean('tongs')
      if (!p.main)
        return g.load.tongs
          ? use('tongs', 'plate', 'Lay the steak on the clean serving plate.', 'Plate')
          : use('tongs', 'pan', 'Lift the steak with clean tongs.', 'Lift')
      if (c.rest < 180)
        return wait('plate', 'Rest another ' + clockText(180 - c.rest) + ' before serving.', c.rest, 180)
      break
    }
    case 'salmon': {
      if (c.dial !== 3 && c.check < READY && c.core < READY)
        return ask('dial', 'Set the oven to 200°C.', 'Turn dial', { setting: 3 })
      step = 1
      const veg = prep('asparagus', 13)
      if (veg) return veg
      if (loc('asparagus') !== 'sheet')
        return move('asparagus', 'sheet', 'Spread the asparagus on the baking tray.')
      step = 2
      const citrus = prep('lemon')
      if (citrus) return citrus
      step = 3
      if (loc('salmon') !== 'sheet')
        return move('salmon', 'sheet', 'Place the salmon skin side down on the tray.')
      if (!foods.salmon.dry)
        return use('towel', 'sheet', 'Blot the salmon with a fresh paper towel.', 'Pat dry')
      if (!c.oil) return flavor('oil', 'sheet', 'Coat the salmon and asparagus with olive oil.')
      if (!c.salt) return flavor('salt', 'sheet', 'Season both with a pinch of salt.')
      if (!c.pepper) return flavor('pepper', 'sheet', 'Add freshly ground pepper.')
      if (loc('lemon') !== 'sheet') return move('lemon', 'sheet', 'Lay the lemon rounds on the salmon.')
      step = 4
      if (loc('sheet') !== 'oven' && c.core < READY && c.check < READY) {
        if (g.open.oven && !canLoadOven(c))
          return ask('oven', 'Close the door to let the oven heat up.', 'Close door')
        if (!g.open.oven && c.degrees.oven < 198)
          return wait('dial', 'Allow the oven to reach 200°C.', c.degrees.oven, 200)
        if (!g.open.oven) return ask('oven', 'Open the preheated oven.', 'Open door')
        if (c.roast > 0 && c.degrees.sheet > 52 && !holding('sheet'))
          return use('mitt', 'sheet', 'Use the mitt to put the hot tray back in.', 'Return tray')
        return move('sheet', 'oven', 'Slide the tray onto the middle rack.', { verb: 'Insert tray' })
      }
      if (loc('sheet') === 'oven' && c.core < READY) {
        if (g.open.oven) return ask('oven', 'Close the oven door to bake.', 'Close door')
        if (!c.ovenTime && c.roast < 540)
          return ask(
            'ovenTimer',
            'Set the timer for ' + clockText(g.timerPreset()) + ' to check the fish.',
            'Set timer',
          )
        return wait('oven', 'Bake until the salmon turns opaque.', c.core - 5, READY - 5)
      }
      step = 5
      if (loc('sheet') === 'oven') {
        if (!g.open.oven) return ask('oven', 'Open the oven to check the salmon.', 'Open door', { voice: 14 })
        return use('mitt', 'sheet', 'Use the mitt to take the hot tray out.', 'Remove tray', { voice: 14 })
      }
      if (g.open.oven) return ask('oven', 'Close the oven before checking the fish.', 'Close door')
      if (c.check < READY) return probe('sheet', 14)
      step = 6
      if (c.dial) return ask('dial', 'Turn the oven off.', 'Turn off', { setting: 0 })
      if (g.probeDirty) return clean('probe')
      if (!p.main)
        return g.load.spatula
          ? use('spatula', 'plate', 'Slide everything onto a clean plate.', 'Plate')
          : use('spatula', 'sheet', 'Lift the fish and asparagus with the spatula.', 'Lift')
      break
    }
  }
  step = g.recipe.chapters.length - 1
  return serve()
}
