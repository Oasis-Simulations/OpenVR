import { Kitchen, SAVE_KEY, prettyName } from './game.js'
import { OVEN_SETTINGS, HEAT, RECIPES, clockText, cutCount, produce } from './recipes.js'
import { burnerOf, fridgeItems, movable, clamp, stations, timerButtons, wells } from './layout.js'
import { canLoadOven, cookingStatus, READY, ruined } from './cooking.js'
import { gestureFor, instructions, trackedInstructions } from './technique.js'

export function loadGame() {
  let save
  try {
    save = JSON.parse(localStorage.getItem(SAVE_KEY))
  } catch {}
  return new Kitchen({ guidedClock: true, ...save })
}
export function saveGame(g) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(g.snapshot()))
  } catch {
    g.feedback('Storage is unavailable. Scores will last for this session.')
  }
}
export const toggleOptions = [
  ['sound', 'Kitchen sounds', 'Utensils, cooking, timers and voice'],
  ['voice', 'Chef Lucia', 'Spoken technique tips with captions'],
  ['assist', 'Show hints', 'Highlight the next object to use'],
  ['handsOn', 'Hands-on cooking', 'Require tool movements for kitchen techniques'],
  ['motion', 'Motion effects', 'Camera sway and station transitions'],
  ['haptics', 'Vibration', 'Feel contact on supported phones and controllers'],
  ['seated', 'Seated VR', 'Raise the virtual viewpoint to counter height'],
]

// The desktop HUD supplies pointer directions for gestures. The spatial
// label needs the tracked movement, or the single action a trigger performs.
function techniqueName(g, id, held, kind) {
  const move = g.handsOn
  switch (kind) {
    case 'cut':
      if (id === 'garlic' && g.id === 'steak') return move ? 'Press flat' : 'Crush'
      return move ? 'Slice down' : 'Cut'
    case 'crack':
      return move ? 'Tap the rim' : 'Crack egg'
    case 'pour':
      if (held === 'salt' || held === 'stoveSalt') return move ? 'Tilt to sprinkle' : 'Sprinkle'
      if (held === 'pepper') return move ? 'Tilt to grind' : 'Grind'
      return move ? 'Tilt to pour' : 'Pour'
    case 'flip':
      return move ? 'Twist to flip' : 'Flip'
    case 'dip':
      if (held === 'ladle') return move ? 'Dip to scoop' : 'Scoop'
      return move ? 'Dip to lift' : 'Lift'
    case 'probe':
      return move ? 'Insert tip' : 'Check temperature'
    case 'baste':
      return 'Dip and baste'
    case 'stir':
      if (held === 'whisk') return move ? 'Whisk in circles' : 'Whisk'
      if (held === 'spatula') return move ? 'Sweep to fold' : 'Fold'
      if (id === 'pan' && g.id === 'steak') return 'Baste'
      return move ? 'Stir in circles' : 'Stir'
  }
}

function washName(g, id, held) {
  if (id !== 'soap' && (['eggs', 'steak', 'salmon'].includes(held) || g.load[held] === 'raw'))
    return 'Do not wash'
  if (g.load[held]) return 'Set food down'
  if (!held || g.dirty || (id === 'soap' && !g.dirtyTool(held)))
    return g.hands.some((tool) => g.load[tool]) ? 'Set food down' : 'Wash hands'
  if (produce.includes(held)) return 'Rinse'
  if (['whisk', 'spatula', 'probe', 'tongs'].includes(held)) return 'Wash tool'
  return 'Run water'
}

function pickupName(g, id, held) {
  if (g.load[held] || (['eggs', 'steak', 'salmon'].includes(id) && g.hands.some((tool) => g.load[tool])))
    return 'Set food down'
  const place = g.loc(id)
  if (place === 'home' && fridgeItems.includes(id) && !g.open.fridge) return 'Open fridge'
  if (id === 'probe' && place === 'home' && !g.open.drawer) return 'Open drawer'
  if (id === 'plate' && place === 'pass' && g.canServe) return 'Ring bell'
  if (id === 'sheet' && (place === 'oven' || (g.cook.degrees.sheet > 52 && held !== 'mitt')))
    return 'Use mitt'
  if (held && (g.dirty || ['steak', 'salmon', 'eggs'].includes(held))) return 'Put back first'
  return 'Pick up'
}

export function actionName(g, id, hand = 0, guide = g.guide()) {
  const held = g.hands[hand],
    c = g.cook,
    location = g.loc(id)
  const guided = guide.target === id && (!guide.with || guide.with === held)
  if (guide.discard && (guided || (id === 'sheet' && g.id === 'salmon'))) return 'Discard batch'
  const knob = id === 'left' || id === 'right' || id === 'dial'
  const setting = id === 'dial' ? c.dial : c.heat[id]
  if (knob && setting && (ruined(c) || ((g.dirty || g.washing) && c.danger >= 2))) return 'Turn off'
  if (g.washing) return 'Washing'
  if (id === 'sink' || id === 'tap' || id === 'soap') return washName(g, id, held)
  if (id === 'chef') return 'Ask for help'
  if (
    g.dirty &&
    id !== 'towel' &&
    !(held === 'towel' && (id === 'sheet' || id === 'rest' || location === 'rest')) &&
    !(g.id === 'eggs' && held === 'eggs' && id === 'mix' && c.cracked < 3)
  )
    return 'Wash hands first'
  if (knob) {
    if (!setting && id !== 'dial' && g.loc(id === 'left' ? 'pan' : 'pot') !== 'home') return 'Set down first'
    if (g.assist && guided && guide.setting !== undefined) {
      if (guide.setting === 0) return 'Turn off'
      const level = id === 'dial' ? OVEN_SETTINGS[guide.setting] + '°C' : HEAT[guide.setting].toLowerCase()
      return 'Set to ' + level
    }
    return setting === (id === 'dial' ? OVEN_SETTINGS : HEAT).length - 1 ? 'Turn off' : 'Turn dial'
  }
  // A completed vessel can be picked up even while holding its seasoning.
  // Use the same intent and hand as the ray, before naming a tool action.
  if (g.willPickUp(id, held)) return pickupName(g, id, held)
  const kind = gestureFor(g, id, hand)
  if (kind) return techniqueName(g, id, held, kind)
  if (id === held) return 'Put back'
  if (id === 'panHandle' || id === 'potHandle') {
    if (g.load[held]) return 'Set food down'
    const vessel = id.slice(0, 3)
    if (c.heat[burnerOf(vessel)]) return 'Turn off first'
    if (c.degrees[vessel] > 52 && held !== 'mitt') return 'Use mitt'
    return 'Lift'
  }
  if (guided && !guide.pickup && !guide.wait) return guide.verb
  if (
    id === 'oven' &&
    held === 'sheet' &&
    g.open.oven &&
    g.id === 'salmon' &&
    canLoadOven(c) &&
    !c.plate.main &&
    c.check < READY
  )
    return 'Insert tray'
  if (id === 'fridge' || id === 'oven' || id === 'drawer') return g.open[id] ? 'Close' : 'Open'
  if (id.startsWith('front') || id.startsWith('rear')) return 'Set down'
  if (id === 'timer' || id === 'ovenTimer') return 'Set timer'
  if (timerButtons.includes(id)) {
    if (id.endsWith('Plus')) return 'Add 1 minute'
    if (id.endsWith('Minus')) return 'Subtract 1 minute'
    if (g.timer.running) return 'Pause'
    return g.timer.remaining ? 'Resume' : 'Start ' + clockText(g.timer.duration || g.timerPreset())
  }
  if (id === 'bell') return g.canServe ? 'Serve' : 'Check recipe'
  if (id === 'counter') return g.held('plate') ? 'Place' : 'Bring dish'
  if (id === 'surface' || id === 'sheetStand') return 'Set down'
  // The board, trays and plate accept specific tools and ingredients.
  // Unrelated tools can still be swapped for a movable vessel.
  if (id === 'prepMat') {
    if (['steak', 'salmon', 'eggs'].includes(held)) return 'Keep separate'
    return fridgeItems.includes(held) || wells.includes(held) ? 'Set down' : 'Inspect'
  }
  if (id === 'board') {
    if (cutCount[held]) return g.items[held].clean ? 'Place' : 'Rinse first'
    if (held) return 'Inspect'
    return Object.values(g.items).some((item) => item.place === 'board') ? 'Pick up' : 'Inspect'
  }
  if (location === 'board' && guide.target === 'board' && guide.with === held) return 'Place'
  if (id === 'rest' || location === 'rest') {
    if (held === 'towel') return 'Pat dry'
    if (held === 'steak') return 'Place'
    return g.load[held] === 'raw' ? 'Set down' : 'Inspect'
  }
  if (id === 'sheet') {
    if (location === 'oven') return held === 'mitt' ? 'Remove tray' : 'Use mitt'
    if (held === 'towel') return 'Pat dry'
    if (held === 'mitt') {
      if (c.plate.main || g.load.spatula === 'salmon') return 'Empty tray'
      if (c.check >= READY) return 'Use spatula'
      if (c.core >= READY) return 'Use probe'
      return g.open.oven ? 'Return tray' : 'Open door'
    }
    if (['lemon', 'asparagus', 'salmon'].includes(held)) return 'Place'
    if (held === 'probe' || held === 'spatula') return 'Inspect'
  }
  if (id === 'plate') {
    if (['steak', 'salmon', 'eggs'].includes(held) || g.load[held] === 'raw') return 'Keep separate'
    if (g.load[held]) return 'Plate'
    if (held === 'tomato' || held === 'mozzarella') return 'Arrange'
    if (held === 'chives' || held === 'basil') return 'Place'
  }
  if (id === 'mix' && held === 'whisk') return 'Whisk'
  if (id === 'pan' && g.load[held] === 'raw') return 'Lay down'
  if (g.load[held]) return 'Set food down'
  if (id === 'pan' || id === 'pot') {
    const ingredients =
      id === 'pan' ? ['butter', 'garlic', 'rosemary'] : ['onion', 'garlic', 'tomato', 'basil']
    if (ingredients.includes(held)) return 'Place'
    return guided && guide.wait ? guide.verb : 'Inspect'
  }
  if (movable.includes(id)) return pickupName(g, id, held)
  return 'Inspect'
}
export function targetTitle(g, id) {
  if (id === 'surface') return 'Worktop'
  if (timerButtons.includes(id)) return clockText(g.timer.remaining)
  if (id === 'left' || id === 'right')
    return (id === 'left' ? 'Skillet' : 'Pot') + ' · ' + HEAT[g.cook.heat[id]]
  if (id === 'dial') return 'Oven · ' + (g.cook.dial ? OVEN_SETTINGS[g.cook.dial] + '°C' : 'Off')
  if (id === 'plate' && g.cook.plate.main) return g.recipe.title
  if (id === 'tomato' && g.id === 'soup') return 'Tomatoes'
  if (
    (id === 'tomato' || id === 'mozzarella') &&
    g.chopped(id) &&
    g.loc(id) === 'board' &&
    g.id === 'caprese'
  )
    return id === 'tomato' ? 'Tomato slices' : 'Mozzarella slices'
  return prettyName(g, id)
}
export function handTitle(g, h = 0) {
  const id = g.hands[h]
  if (!id) return ''
  const load = g.load[id]
  return (
    prettyName(g, id) +
    (load
      ? ' · ' + { scramble: 'Eggs', raw: 'Raw steak', soup: 'Soup', steak: 'Steak', salmon: 'Salmon' }[load]
      : '')
  )
}
export function stateText(g) {
  const { cook: c } = g
  if (c.alert) {
    if (g.probeDirty && g.held('probe') && c.lastReading !== null)
      return (Math.floor(c.lastReading * 10) / 10).toFixed(1) + '°C · ' + c.alert
    return c.alert
  }
  if (g.washing > 0) return 'Hand wash · ' + Math.ceil(g.washing) + 's'
  const heat = []
  if (c.heat.left) heat.push('Skillet · ' + HEAT[c.heat.left])
  if (c.heat.right) heat.push('Pot · ' + HEAT[c.heat.right])
  if (c.dial) heat.push('Oven · ' + Math.round(c.degrees.oven) + '°C')
  if (g.held('probe') && g.probeDirty && c.lastReading !== null)
    heat.push('Probe · ' + (Math.floor(c.lastReading * 10) / 10).toFixed(1) + '°C')
  const result = cookingStatus(g)
  if (result && !c.plate.main) heat.push(result)
  return heat.join('   /   ')
}
export function controls(g, volumes, sound) {
  // Both Escape and the controller's Back button unwind one screen at a
  // time. Returning to the book must also preserve its current recipe/page.
  const parents = []
  const app = {
    section: 0,
    selected: 0,
    get prev() {
      return parents.at(-1) || ''
    },
    vr: null,
    input: null,
    currentStation: () => (app.vr?.active ? app.vr.station() : app.input.station()),
    unlock() {
      sound.unlock()
      if (!g.heard.has(0) && g.id === 'caprese' && g.chapter === 0) {
        g.heard.add(0)
        sound.voice(0)
      }
    },
    go(id, focus) {
      if (!stations[id]) return
      parents.length = 0
      g.menu = ''
      if (app.vr?.active) app.vr.go(id, focus)
      else app.input.go(id, focus)
    },
    help() {
      const next = g.guide()
      app.go(next.station, next.target)
    },
    use(id, h = 0, options = {}) {
      if (!id || g.paused) return false
      if (g.handsOn && !options.physical) {
        const kind = gestureFor(g, id, h, options)
        if (kind) {
          const crush = kind === 'cut' && g.id === 'steak' && id === 'garlic'
          return g.feedback(
            app.vr?.active
              ? crush
                ? 'Lay the flat of the blade on the clove and press down.'
                : trackedInstructions[kind]
              : crush
                ? 'Swipe down on the garlic to press it with the flat of the blade.'
                : instructions[kind],
            'technique',
            2.5,
          )
        }
      }
      const rev = g.revision
      const start = g.events.length
      const result = g.use(id, h, options)
      // Pointer motions have already moved the tool to the contact point.
      // Retain the effects but do not play a second scripted stroke.
      if (options.physical) for (let i = start; i < g.events.length; i++) g.events[i].physical = true
      if (g.revision !== rev) volumes.refresh()
      return result
    },
    open(screen) {
      if (!screen && g.completed) screen = 'result'
      if (!screen || !g.menu || screen === 'pause' || screen === 'result') parents.length = 0
      else if (screen !== g.menu) {
        // Switching between desktop and VR help can revisit a parent.
        const index = parents.indexOf(screen)
        if (index < 0) parents.push(g.menu)
        else parents.length = index
      }
      if (screen === 'book' && g.menu !== 'book') {
        app.selected = g.index
        app.section = 0
      }
      g.menu = screen
      g.hurry = false
      app.input?.cancel()
    },
    back() {
      if (g.menu === 'result') return
      if (!g.menu) return app.open('pause')
      g.menu = parents.pop() || (g.completed ? 'result' : '')
    },
    start(index) {
      g.start(index)
      app.photo = null
      volumes.refresh()
      app.go('prep')
      if (g.index === 0) {
        g.heard.add(0)
        g.emit('voice', { index: 0 })
      }
    },
    command(command) {
      app.unlock()
      const [action, value] = command.split(':')
      const n = Number(value)
      if (!['interact', 'toggle', 'go', 'hurry'].includes(action)) g.emit('click')
      switch (action) {
        case 'resume':
          app.open('')
          break
        case 'back':
          app.back()
          break
        case 'inspect':
        case 'confirm':
        case 'pause':
        case 'help':
        case 'book':
        case 'vrHelp':
        case 'stations':
        case 'settings':
          app.open(action)
          break
        case 'savePhoto': {
          if (!app.photo) break
          const download = document.createElement('a')
          download.href = app.photo.toDataURL('image/png')
          download.download = 'Cucina-' + g.id + '.png'
          download.click()
          break
        }
        case 'vr':
          app.vr.enter()
          break
        case 'exitVR':
          app.vr.exit()
          break
        case 'go':
          app.go(value)
          break
        case 'locate': {
          if (g.completed || app.selected !== g.index || !g.recipe.ingredients.some(([id]) => id === value))
            break
          const { station, target } = g.ingredient(value)
          if (!station) break
          app.go(station, target)
          if (!app.vr?.active) app.input.highlight(target)
          const item = prettyName(g, value).toLowerCase()
          g.feedback(
            target === 'fridge' ? 'Open the fridge for the ' + item + '.' : 'Find the ' + item + ' here.',
            'info',
            2.4,
          )
          break
        }
        case 'hint':
          app.help()
          break
        case 'hurry':
          if (g.guide().wait) g.hurry = !g.hurry
          break
        case 'interact':
          app.input.interact()
          break
        case 'return':
          g.putBack(n || 0)
          volumes.refresh()
          break
        case 'timer': {
          // XR also opens the timer from Pause. Let the kitchen check
          // whether the timer is usable without losing that parent on failure.
          const previous = g.menu
          g.menu = ''
          const opened = app.use('timer')
          g.menu = previous
          if (opened) app.open('timer')
          break
        }
        case 'pace':
          g.cycleClock()
          saveGame(g)
          break
        case 'time':
          g.timerEdit = clamp(g.timerEdit + n, 1, 5999)
          break
        case 'preset':
          g.timerEdit = n
          break
        case 'run':
          g.setTimer(g.timerEdit)
          app.open('')
          break
        case 'clear':
          g.setTimer(0)
          app.open('')
          break
        case 'toggleTime':
          if (g.timerEdit !== Math.ceil(g.timer.remaining)) g.setTimer(g.timerEdit, !g.timer.running)
          else g.toggleTimer()
          app.open('')
          break
        case 'retry':
          app.start(g.index)
          break
        case 'next':
          app.start((g.index + 1) % RECIPES.length)
          break
        case 'start':
          app.start(app.selected)
          break
        case 'select':
          app.selected = clamp(n, 0, RECIPES.length - 1)
          app.section = 0
          break
        case 'page':
          app.section = n
          break
        case 'toggle':
          if (!toggleOptions.some(([key]) => key === value)) return
          g[value] = !g[value]
          if (value === 'seated' && app.vr.active) app.vr.recenter()
          if (g.sound) g.emit('click')
          saveGame(g)
          break
        case 'full':
          try {
            const change = document.fullscreenElement
              ? document.exitFullscreen()
              : document.documentElement.requestFullscreen()
            change?.catch(() => g.feedback('Fullscreen is unavailable on this device.'))
          } catch {
            g.feedback('Fullscreen is unavailable on this device.')
          }
          break
      }
    },
  }
  return app
}
