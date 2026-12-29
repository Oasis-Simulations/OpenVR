import { HEAT, clockText } from './recipes.js'
import { fridgeItems, nameOf } from './layout.js'
import { READY } from './cooking.js'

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
    if (g.open.fridge && fridgeItems.includes(extra.with) && foods[extra.with].from === 'home') {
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
      garlic: g.id === 'steak' ? 'Crush the garlic' : 'Mince the garlic',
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
      'Set the ' + (key === 'left' ? 'skillet' : 'pot') + ' burner to ' + HEAT[n].toLowerCase() + '.',
      'Turn dial',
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
    if (c.dial) return ask('dial', 'Turn the oven off.', 'Turn dial', { setting: 0 })
    if (g.probeDirty) return clean('probe')
    if (g.open.drawer) return ask('drawer', 'Close the utensil drawer.', 'Close drawer')
    if (loc('plate') !== 'pass') return move('plate', 'counter', 'Set your dish by the bell.', { voice: 15 })
    return ask('bell', 'Ring the bell for Chef Lucia.', 'Serve')
  }
  if (g.washing > 0) {
    step = g.washStep
    return ask('sink', 'Scrub with soap for 20 seconds.', 'Washing', {
      meter: [Math.max(0, 20 - g.washing), 20],
      wait: true,
    })
  }
  if (g.id === 'eggs' && g.dirty) {
    step = 1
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
  const finishedSoup = g.id === 'soup' && c.simmer >= 720
  if (holding('pan') || (['eggs', 'steak'].includes(g.id) && loc('pan') === 'rear' && !p.main)) {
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
        if (holding('mozzarella') || holding('tomato')) id = holding('mozzarella') ? 'mozzarella' : 'tomato'
        const extra = { voice: 3, meter: [p.sequence.length, 8] }
        return holding(id)
          ? ask('plate', 'Place a slice on the plate. Alternate red and white.', 'Arrange', {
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
      const herbs = prep('chives', 4)
      if (herbs) return herbs
      step = 1
      if (c.cracked < 3)
        return use('eggs', 'mix', 'Tap an egg on the counter and open it into the bowl.', 'Crack egg', {
          meter: [c.cracked, 3],
        })
      if (g.dirty) return wash()
      step = 2
      if (!c.salt) return flavor('salt', 'mix', 'Season with a pinch of salt.')
      if (c.whisk < 5) return mix('whisk', 'mix', 'Whisk the eggs until evenly yellow.', c.whisk, 5, 5)
      step = 3
      if (!p.main && c.egg < 71 && c.heat.left !== 1) return heat('left', 1)
      if (loc('butter') !== 'pan') return move('butter', 'pan', 'Add butter to the warm skillet.')
      if (c.foam < 1) return wait('pan', 'Let the butter melt and foam gently.', c.foam * 100, 100)
      step = 4
      if (loc('eggs') !== 'pan')
        return use('mix', 'pan', 'Tip the beaten eggs into the skillet.', 'Pour', {
          gesture: 'pour',
          voice: 6,
        })
      if (c.folds < 5) return mix('spatula', 'pan', 'Sweep the spatula across the pan.', c.folds, 5, 6)
      if (c.egg < 71)
        return {
          ...wait('pan', 'Let the curds set fully. Keep folding gently.', c.egg, 71, 6),
          with: 'spatula',
          gesture: 'stir',
        }
      step = 5
      if (c.heat.left !== 0) return heat('left', 0)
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
      if (c.stirs < 3) return mix('spoon', 'pot', 'Stir the onion to coat it evenly.', c.stirs, 3)
      if (c.onion < 240) return wait('pot', 'Soften the onion until translucent.', c.onion, 240)
      step = 2
      if (loc('garlic') !== 'pot') return move('garlic', 'pot', 'Add the minced garlic.')
      if (!c.aromatics) return mix('spoon', 'pot', 'Stir the garlic through the softened onion.', 0, 1)
      if (c.garlic < 30)
        return {
          ...wait('pot', 'Cook the garlic briefly, just until fragrant.', c.garlic, 30),
          with: 'spoon',
          gesture: 'stir',
        }
      step = 3
      if (loc('tomato') !== 'pot')
        return move('tomato', 'pot', 'Tip the chopped tomatoes and juices into the pot.')
      if (c.baseStirs < 2) return mix('spoon', 'pot', 'Stir and crush a few chunks.', c.baseStirs, 2)
      if (c.tomato < 180) return wait('pot', 'Watch for the tomatoes to release their juices.', c.tomato, 180)
      step = 4
      if (!c.stock) return flavor('stock', 'pot', 'Pour in 250 ml of stock.')
      if (!c.boiled && c.heat.right !== 3) return heat('right', 3)
      if (!c.boiled) return wait('pot', 'Bring the soup to a rolling boil.', c.degrees.pot, 100)
      step = 5
      if (c.simmer < 720 && c.heat.right !== 1) return { ...heat('right', 1), voice: 8 }
      if (c.simmer < 720) {
        const n = Math.floor(c.simmer / 300) + 1
        if (c.simmerStirs < n)
          return mix('spoon', 'pot', 'Sweep the bottom to keep the soup from sticking.', c.simmerStirs, n)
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
      if (holding('rosemary') && !foods.steak.placed)
        return ask('prepMat', 'Set the dry rosemary on the prep tray.', 'Set down', { with: 'rosemary' })
      step = 1
      if (!foods.steak.placed) return move('steak', 'rest', 'Set the steak on the separate raw meat tray.')
      if (!foods.steak.dry)
        return use('towel', 'rest', 'Pat both sides dry with a paper towel.', 'Pat dry', { voice: 10 })
      if (g.dirty) return wash()
      if (!c.salt) return flavor('stoveSalt', 'rest', 'Season both sides with salt.')
      if (!c.pepper) return flavor('pepper', 'rest', 'Grind pepper over both sides.')
      step = 2
      if (loc('steak') === 'rest') {
        if (c.heat.left !== 3) return heat('left', 3)
        if (!c.oil) return flavor('searOil', 'pan', 'Add 1 tbsp of sunflower oil.')
        if (c.degrees.pan < 181) return wait('pan', 'Let the oil heat until it shimmers.', c.degrees.pan, 181)
        if (!g.load.tongs) return use('tongs', 'rest', 'Lift the steak with the tongs.', 'Lift')
        return use('tongs', 'pan', 'Lower the steak into the pan, away from you.', 'Lay down')
      }
      step = 3
      if (!p.main && Math.min(...c.sear) < 78) {
        if (c.heat.left < 2) return heat('left', 3)
        if (c.sear[c.face] < 78)
          return wait('pan', 'Sear this side until a brown crust forms.', c.sear[c.face], 78)
        return use('tongs', 'pan', 'Turn the steak with the tongs.', 'Flip', { gesture: 'flip' })
      }
      step = 4
      if (!p.main && (c.core < READY || (c.heat.left > 1 && c.bastes < 3)) && c.heat.left !== 1)
        return { ...heat('left', 1), voice: 11 }
      for (const id of ['butter', 'garlic', 'rosemary']) {
        if (loc(id) !== 'pan')
          return move(id, 'pan', 'Add the ' + lower(id) + ' to the skillet.', { voice: 11 })
      }
      if (c.bastes < 3)
        return use('spoon', 'pan', 'Spoon foaming butter over the steak.', 'Baste', {
          gesture: 'stir',
          meter: [c.bastes, 3],
          voice: 11,
        })
      step = 5
      if (c.check < READY) {
        if (c.core < READY)
          return wait('pan', 'Keep basting gently before checking the center.', c.core, READY, 12)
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
      if (c.dial !== 3 && c.check < READY)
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
      if (g.dirty) return wash()
      if (!c.oil) return flavor('oil', 'sheet', 'Coat the salmon and asparagus with olive oil.')
      if (!c.salt) return flavor('salt', 'sheet', 'Season both with a pinch of salt.')
      if (!c.pepper) return flavor('pepper', 'sheet', 'Add freshly ground pepper.')
      if (loc('lemon') !== 'sheet') return move('lemon', 'sheet', 'Lay the lemon rounds on the salmon.')
      step = 4
      if (loc('sheet') !== 'oven' && c.core < READY) {
        if (g.open.oven && c.degrees.oven < 170)
          return ask('oven', 'Close the door to let the oven heat up.', 'Close door')
        if (!g.open.oven && c.degrees.oven < 198)
          return wait('dial', 'Allow the oven to reach 200°C.', c.degrees.oven, 200)
        if (!g.open.oven) return ask('oven', 'Open the preheated oven.', 'Open door')
        if (c.roast > 0 && !holding('sheet'))
          return use('mitt', 'sheet', 'Use the mitt to put the hot tray back in.', 'Return tray')
        return move('sheet', 'oven', 'Slide the tray onto the middle rack.', { verb: 'Insert tray' })
      }
      if (loc('sheet') === 'oven' && (c.core < READY || !c.ovenTime)) {
        if (g.open.oven) return ask('oven', 'Close the oven door to bake.', 'Close door')
        if (!c.ovenTime) return ask('ovenTimer', 'Set a 12 minute timer.', 'Set timer')
        return wait('oven', 'Bake until the salmon turns opaque.', c.roast, 720)
      }
      step = 5
      if (loc('sheet') === 'oven') {
        if (!g.open.oven) return ask('oven', 'Open the oven to check the salmon.', 'Open door', { voice: 14 })
        return use('mitt', 'sheet', 'Use the mitt to take the hot tray out.', 'Remove tray', { voice: 14 })
      }
      if (c.check < READY) return probe('sheet', 14)
      step = 6
      if (c.dial) return ask('dial', 'Turn the oven off.', 'Turn dial', { setting: 0 })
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
