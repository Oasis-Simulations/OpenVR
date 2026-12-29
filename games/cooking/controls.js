import { Kitchen, SAVE_KEY, prettyName } from './game.js'
import { OVEN_SETTINGS, HEAT, RECIPES, clockText } from './recipes.js'
import { nameOf, seasonings, movable, clamp, stations, timerButtons } from './layout.js'
import { cookingStatus } from './cooking.js'
import { gestureFor, instructions, trackedInstructions } from './technique.js'

export function loadGame() {
  let save
  try {
    save = JSON.parse(localStorage.getItem(SAVE_KEY))
  } catch {}
  return new Kitchen(save)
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
export function actionName(g, id, hand = 0, guide = g.guide()) {
  const held = g.hands[hand]
  if (guide.target === id && (!guide.with || guide.with === held)) return guide.verb
  if (id === 'fridge' || id === 'oven' || id === 'drawer') return g.open[id] ? 'Close' : 'Open'
  if (id === 'panHandle' || id === 'potHandle') return 'Lift'
  if (id.startsWith('front') || id.startsWith('rear')) return 'Set down'
  if (id === 'timer' || id === 'ovenTimer') return 'Set timer'
  if (timerButtons.includes(id)) {
    if (id.endsWith('Plus')) return 'Add 1 minute'
    if (id.endsWith('Minus')) return 'Subtract 1 minute'
    if (g.timer.running) return 'Pause'
    return g.timer.remaining ? 'Resume' : 'Start ' + clockText(g.timer.duration || g.timerPreset())
  }
  if (id === 'left' || id === 'right' || id === 'dial') return 'Turn dial'
  if (id === 'sink' || id === 'tap' || id === 'soap') return held ? 'Wash' : 'Wash hands'
  if (id === 'bell') return 'Serve'
  if (id === 'chef') return 'Ask for help'
  if (id === 'counter') return 'Serve dish'
  if (id === 'surface' || id === 'prepMat') return 'Set down'
  if (id === 'board' || (g.loc(id) === 'board' && held === 'knife' && !g.chopped(id)))
    return held === 'knife' ? 'Cut' : held ? 'Place' : 'Inspect'
  if (['plate', 'pan', 'pot', 'sheet', 'rest', 'mix', 'steak'].includes(id) && held) {
    if (seasonings.includes(held))
      return held.toLowerCase().includes('salt') ? 'Sprinkle' : held === 'pepper' ? 'Grind' : 'Pour'
    if (['spoon', 'whisk', 'ladle', 'probe', 'tongs', 'spatula', 'mitt', 'towel'].includes(held))
      return 'Use ' + nameOf(held).toLowerCase()
    return 'Place'
  }
  if (movable.includes(id)) return 'Pick up'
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
  if (g.chopped(id) && g.loc(id) === 'board' && g.id === 'caprese')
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
  const app = {
    section: 0,
    selected: 0,
    prev: '',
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
      if (screen === 'book') {
        app.selected = g.index
        app.section = 0
      }
      app.prev = g.menu === 'pause' ? 'pause' : ''
      if (g.completed) app.prev = 'result'
      g.menu = screen
      g.hurry = false
      app.input?.cancel()
    },
    back() {
      if (g.menu === 'result') return
      if (!g.menu) return app.open('pause')
      if (g.menu === 'pause') app.prev = ''
      g.menu = app.prev || (g.completed ? 'result' : '')
      app.prev = ''
    },
    start(index) {
      g.start(index)
      app.photo = null
      volumes.refresh()
      app.prev = ''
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
          app.prev = ''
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
        case 'timer':
          app.prev = ''
          g.menu = ''
          app.use('timer')
          break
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
