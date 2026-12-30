import { Race, STEP } from './race.js'
import { Cup } from './cup.js'
import { Hud } from './hud.js'
import { distance } from './instruments.js'
import { Stage } from './scene.js'
import { clamp, mod, hulls, stock, patterns, venues } from './catalog.js'
import { Course } from './course.js'
import { courseKey, readProfile, saveProfile, record, maxCustom } from './profile.js'
import { lobby, garage } from './menu.js'
import {
  settings,
  instructions,
  records,
  paused,
  results,
  cameraModes,
  library,
  removeCourse,
  cupPicker,
  cupStandings,
} from './dialogs.js'
import { AudioMix } from './audio.js'
import { Headset } from './headset.js'
import { Input } from './input.js'
import { Editor } from './editor.js'

class Game {
  constructor() {
    this.ui = document.querySelector('#ui')
    this.modal = document.querySelector('#overlay')
    this.p = readProfile()
    this.stage = new Stage(document.querySelector('#view'), this.p)
    this.stage.quality = this.p.quality
    this.audio = new AudioMix(this.p)
    this.courses = venues.concat(this.p.courses).map((def) => new Course(def))
    this.overlay = ''
    this.screen = 'loading'
    this.last = 0
  }
  async init() {
    await Promise.all([
      document.fonts.load('italic 900 80px Exo'),
      document.fonts.load('600 16px Barlow'),
      document.fonts.load('700 16px Condensed'),
      this.stage.init(),
    ])
    this.input = new Input(this)
    this.headset = new Headset(this)
    this.home()
    addEventListener('resize', () => {
      this.stage.resize()
      if (this.screen === 'builder') {
        this.editor.fit()
        this.editor.update()
      }
      this.dirty = true
    })
    document.addEventListener('fullscreenchange', () => this.renderMenu())
    const loading = document.querySelector('#load')
    this.stage.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault()
      this.lost = true
      this.stage.pending?.warm?.return()
      this.input.suspend()
      loading.querySelector('span').textContent = 'Restoring graphics…'
      loading.hidden = false
    })
    this.stage.canvas.addEventListener('webglcontextrestored', () => {
      this.stage.resize()
      this.lost = false
      this.dirty = true
      this.last = 0
      loading.hidden = true
    })
    this.stage.draw(0)
    if (!this.lost) loading.hidden = true
    this.stage.renderer.setAnimationLoop((now, frame) => this.frame(now, frame))
  }
  get driving() {
    return this.screen === 'race' && !this.overlay && !this.race.done
  }
  notice(text) {
    const el = document.querySelector('#notice')
    clearTimeout(this.timer)
    el.textContent = text
    el.hidden = false
    this.timer = setTimeout(() => (el.hidden = true), 2300)
  }
  save() {
    if (!saveProfile(this.p) && !this.warned) {
      this.notice('Storage unavailable. Changes will last until you close this page.')
      this.warned = true
    }
  }
  swap(el, html) {
    const focused = document.activeElement
    const preserve = el.contains(focused) && focused.matches(':focus-visible') && focused.dataset.action
    const scroll = el.querySelector('.sheet')?.scrollTop
    const listScroll = el.querySelector('.scroll')?.scrollTop
    el.innerHTML = html
    if (scroll && el.querySelector('.sheet')) el.querySelector('.sheet').scrollTop = scroll
    if (listScroll && el.querySelector('.scroll')) el.querySelector('.scroll').scrollTop = listScroll
    if (preserve) el.querySelector('[data-action="' + preserve + '"]')?.focus({ preventScroll: true })
  }
  renderMenu() {
    if (this.screen === 'garage') this.swap(this.ui, garage(this.build))
    if (this.screen === 'lobby') this.swap(this.ui, lobby(this.p, this.courses, this.headset.available))
  }
  switchScreen(name) {
    this.finishing = false
    this.screen = name
    document.body.dataset.screen = name
    this.popup('')
    this.input.clear()
    this.stage.canvas.setAttribute(
      'aria-label',
      name === 'race' ? 'Boat race' : '3D preview. Drag to rotate your boat.',
    )
    document.querySelector('#notice').hidden = true
    this.dirty = true
  }
  popup(id) {
    const { modal, ui, p, race } = this
    const previous = this.overlay
    this.overlay = id
    document.body.dataset.overlay = id
    ui.inert = !!id
    modal.hidden = !id
    const content = {
      settings: () => settings(p),
      controls: () => instructions(this.input.device, p),
      records: () => records(p, this.courses),
      pause: () => paused(race),
      results: () => (this.cup ? cupStandings(this.cup, race) : results(p, race, this.best)),
      cup: () => cupPicker(p, this.courses, this.order),
      library: () => library(this.courses, p),
      delete: () => removeCourse(this.courses[this.removal], this.removal),
    }
    if (id) {
      this.swap(modal, content[id]())
      const title = modal.querySelector('h1,h2')
      modal.setAttribute('aria-label', title?.textContent ?? id)
      if (previous !== id && this.input.device === 'pad') modal.querySelector('.primary')?.focus()
    } else modal.replaceChildren()
  }
  home() {
    this.switchScreen('lobby')
    this.stage.leave()
    this.race = this.hud = this.editor = this.cup = this.trial = null
    this.audio.phaseChange('lobby')
    this.stage.showArena(this.courses[this.p.venue])
    this.stage.showBoat(this.p.builds[this.p.boat])
    this.renderMenu()
  }
  workshop() {
    this.build = { ...this.p.builds[this.p.boat] }
    this.switchScreen('garage')
    this.renderMenu()
  }
  returnToChart() {
    this.switchScreen('builder')
    this.stage.leave()
    this.race = this.hud = this.trial = null
    this.audio.phaseChange('lobby')
    this.ui.replaceChildren(this.editor.root)
    this.editor.update()
  }
  start() {
    const { stage, p } = this
    const course = this.trial ?? this.cup?.course ?? this.courses[p.venue]
    const settings = this.trial ? { ...p, laps: 1, opponents: 0 } : p
    this.race = new Race(course, settings, this.cup?.seed ?? Math.floor(Math.random() * 1e9))
    if (this.trial) {
      this.race.trial = true
      this.race.round = 'Test lap'
    }
    if (this.cup) this.race.round = 'Round ' + (this.cup.round + 1) + ' / ' + this.cup.courses.length
    this.switchScreen('race')
    stage.grid(this.race, p)
    this.refreshControls()
    this.accumulator = 0
    this.last = 0
    this.gridPending = true
    this.audio.phaseChange('countdown', stage.theme)
  }
  refreshControls() {
    if (this.screen !== 'race' || this.race.done) return
    this.hud = new Hud(this.ui, this.race, this.p, this.input.device)
    this.hud.update(this.stage.camera)
  }
  pause() {
    if (!this.driving) return
    this.input.clear()
    this.audio.phaseChange('pause')
    this.popup('pause')
  }
  resume() {
    if (this.screen !== 'race' || this.race.done) return
    this.popup('')
    this.input.clear()
    this.last = 0
    this.audio.phaseChange(this.race.time < 0 ? 'countdown' : 'race', this.stage.theme)
    this.refreshControls()
  }
  back() {
    if (this.finishing) {
      this.results()
      return
    }
    if (this.headset.session && (this.headset.ready || this.overlay === 'results')) {
      this.headset.run('exit')
      return
    }
    if (this.overlay === 'pause') this.action('resume')
    else if (this.overlay === 'results') this.action('home')
    else if (this.overlay) this.action('back')
    else if (this.driving) this.action('pause')
    else if (this.screen === 'garage' || this.screen === 'builder') this.action('cancel')
  }
  volume(key, el) {
    this.p[key] = +el.value
    el.nextElementSibling.textContent = el.value + '%'
    this.audio.volume()
    this.save()
  }
  edit(index) {
    if (!(index >= venues.length) && this.p.courses.length >= maxCustom) {
      this.notice('All ten slots are in use. Edit or delete a custom arena first.')
      this.popup('library')
      return
    }
    const edit = index >= venues.length
    this.switchScreen('builder')
    this.editor = new Editor(this.ui, this.courses, index ?? this.p.venue, edit)
  }
  discardRecord(key) {
    if (!this.courses.some((c) => courseKey(c.def) === key)) delete this.p.records[key]
  }
  saveCourse() {
    const def = this.editor.result()
    if (!def) return
    const i = this.editor.edit ? this.editor.index : this.courses.length
    const old = this.courses[i]
    this.p.courses[i - venues.length] = def
    this.courses[i] = new Course(def)
    this.p.venue = i
    if (old) this.discardRecord(courseKey(old.def))
    this.home()
    this.save()
    this.notice(def.name + ' selected')
  }
  remove(i) {
    if (i < venues.length || !this.courses[i] || this.overlay !== 'delete') return
    const [old] = this.courses.splice(i, 1)
    this.p.courses.splice(i - venues.length, 1)
    if (this.p.venue === i) this.p.venue = 0
    else if (this.p.venue > i) this.p.venue--
    this.discardRecord(courseKey(old.def))
    this.save()
    this.home()
    this.popup('library')
  }
  action(command) {
    const [key, arg] = command.split(':')
    const n = arg === undefined ? undefined : Number(arg)
    const { p, stage, audio } = this
    audio.cue(['back', 'home', 'cancel'].includes(key) ? 'back' : 'select')
    if (key === 'full') {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
      else
        document.documentElement.requestFullscreen?.().catch(() => this.notice('Fullscreen is unavailable here.'))
      return
    }
    if (key === 'mute') {
      p.master = !p.master
      audio.volume()
      this.save()
      this.renderMenu()
      if (this.overlay === 'settings') this.popup('settings')
      else if (this.screen !== 'lobby' || this.overlay) this.notice(p.master ? 'Sound on' : 'Sound off')
      return
    }
    switch (key) {
      case 'skip':
        if (this.finishing) this.results()
        return
      case 'back':
        this.popup(this.overlay === 'delete' ? 'library' : this.screen === 'race' ? 'pause' : '')
        return
      case 'pause':
        this.pause()
        return
      case 'resume':
        this.resume()
        return
      case 'home':
        if (this.trial) {
          this.returnToChart()
          return
        }
        this.home()
        return
      case 'cancel':
        this.home()
        return
      case 'trial': {
        const draft = this.editor.result()
        if (!draft) return
        this.trial = new Course(draft)
        this.start()
        return
      }
      case 'controls':
      case 'records':
      case 'settings':
      case 'library':
        this.popup(key)
        return
      case 'vr':
        this.headset.enter()
        return
      case 'cup':
        this.order = [p.venue, p.venue === 0 ? 1 : 0]
        this.popup('cup')
        return
      case 'round':
        if (this.order.includes(n)) this.order.splice(this.order.indexOf(n), 1)
        else this.order.push(n)
        this.popup('cup')
        return
      case 'startCup':
      case 'again':
        if (this.order.length < 2) return
        this.cup = new Cup(
          this.order.map((i) => this.courses[i]),
          Math.floor(Math.random() * 1e9),
        )
        this.start()
        return
      case 'next':
        this.start()
        return
      case 'start':
      case 'restart':
        this.start()
        return
      case 'custom':
        this.workshop()
        return
      case 'builder':
        this.edit(n)
        return
      case 'saveCourse':
        this.saveCourse()
        return
      case 'delete':
        this.removal = n
        this.popup('delete')
        return
      case 'remove':
        this.remove(n)
        return
      case 'resetBoat':
        if (this.overlay === 'pause') this.resume()
        if (this.driving && this.race.time >= 0) this.race.resetBoat()
        return
      case 'camera':
      case 'auto':
      case 'motion':
      case 'assist':
      case 'units':
      case 'quality':
        if (typeof p[key] === 'boolean') p[key] = !p[key]
        else p[key] = mod(p[key] + (n ?? 1), key === 'units' ? 2 : 3)
        if (key === 'quality') {
          stage.quality = p.quality
          stage.resolution = 1
          stage.clearSamples()
          stage.resize()
          this.dirty = true
        }
        if (this.race) {
          this.race.assist = p.assist
          this.race.auto = p.auto
          if (key === 'camera' && this.driving) this.hud.message(cameraModes[p.camera] + ' camera', 0.9)
        }
        this.save()
        if (this.overlay === 'settings') this.popup('settings')
        return
    }
    if (this.screen === 'builder') {
      this.editor.action(key, n)
      return
    }
    if (this.screen === 'garage') {
      if (key === 'equip') {
        p.builds[p.boat] = this.build
        this.home()
        this.notice('Build saved')
        this.save()
        return
      }
      if (key === 'reset') this.build = stock(p.boat)
      else if (key === 'paint') this.build.paint = n
      else if (['pattern', 'number', 'engine', 'fins', 'tank'].includes(key)) {
        const count = key === 'number' ? 100 : key === 'pattern' ? patterns.length : 3
        this.build[key] = mod(this.build[key] + n, count)
      } else return
      stage.showBoat(this.build)
      this.renderMenu()
      return
    }
    if (this.screen !== 'lobby') return
    if (key === 'boat') {
      p.boat = mod(p.boat + n, hulls.length)
      stage.showBoat(p.builds[p.boat])
    } else if (key === 'arena') {
      p.venue = n
      this.popup('')
      stage.showArena(this.courses[p.venue])
    } else if (key === 'laps' || key === 'opponents') p[key] = mod(p[key] - 1 + n, key === 'laps' ? 5 : 11) + 1
    else if (key === 'difficulty') p.difficulty = mod(p.difficulty + n, 3)
    else return
    this.renderMenu()
    this.save()
  }
  rumble(strength, duration) {
    if (this.headset.session) this.headset.haptics(strength, duration)
    else this.input.rumble(strength, duration)
  }
  event(e) {
    const { stage, hud, race, p } = this
    this.audio.cue(e.type, e)
    switch (e.type) {
      case 'count':
        if (!e.n) {
          this.audio.phaseChange('race', stage.theme)
          if (race.player.spool > 0.8) this.rumble(0.32, 123)
        }
        break
      case 'sprint':
        hud.message('Finish in ' + distance(race.total - race.player.d, p.units), 1.37)
        break
      case 'lead':
        hud.message('In the lead', 1.1)
        break
      case 'fuel':
        stage.wake.collect(race.view, e.x, e.z)
        this.rumble(0.17, 66)
        hud.message('+' + Math.ceil(e.amount) + ' L fuel')
        break
      case 'lap':
        hud.message(e.lap === p.laps ? 'Final lap' : 'Lap ' + e.lap, 1.84)
        break
      case 'reset':
        stage.centerChase()
        hud.message('Back on course')
        break
      case 'deck':
        stage.shake = e.amount * 0.42
        this.rumble(0.19 + 0.57 * e.amount, 79)
        break
      case 'land':
      case 'hit':
        stage.shake = e.amount * (e.type === 'hit' ? 0.95 : 0.68)
        this.rumble(e.amount, e.type === 'hit' ? 147 : 206)
        if (e.type === 'land' && e.duration > 0.7)
          hud.message((e.clean ? 'Clean landing  ·  ' : '') + e.duration.toFixed(2) + ' s air', 1.22)
        break
      case 'jumpDenied':
        hud.message(e.reason, 0.96)
        break
      case 'jump':
        this.rumble(e.manual ? 0.48 : 0.24, e.manual ? 115 : 72)
        break
      case 'boost':
        this.rumble(0.29, 228)
        break
      case 'finish':
        const previous = p.records[courseKey(race.course.def)]?.best
        this.best = !this.trial && record(p, race)
        if (this.cup) {
          this.cup.finish(race)
          if (this.cup.done) {
            p.cups++
            if (this.cup.standings[0].player) p.trophies++
          }
        }
        if (previous && this.best) this.audio.say('record', 2.36)
        this.save()
        this.audio.phaseChange('results', stage.theme)
        this.input.clear()
        if (p.motion && !this.headset.session && !this.trial) {
          stage.finishShot = 0.001
          this.finishing = true
          this.accumulator = 0
          hud.finish()
        } else this.results()
        break
    }
  }
  results() {
    this.finishing = false
    this.popup('results')
  }
  frame(now, frame) {
    if (this.lost) return
    const dt = this.last ? clamp((now - this.last) * 0.001, 0, 0.105) : 0
    this.last = now
    if (this.headset.session && !frame) return
    const input = this.input.poll(dt)
    if (this.headset.session) this.headset.controls(input)
    const { stage, race } = this
    const active = this.driving
    if (active) {
      this.accumulator += dt
      // A tap shorter than a display frame must reach a physics step.
      if (this.accumulator >= STEP) this.input.jumpPending = false
      while (this.accumulator >= STEP) {
        race.step(input)
        this.accumulator -= STEP
      }
      race.sample(this.accumulator / STEP)
      if (race.events.length) for (const e of race.drain()) this.event(e)
    }
    if (this.finishing) {
      stage.finishShot = clamp(stage.finishShot + dt / 1.92)
      const step = dt * 0.37
      this.accumulator += step
      while (this.accumulator >= STEP) {
        race.runOut()
        this.accumulator -= STEP
      }
      race.sample(this.accumulator / STEP)
      stage.draw(step)
      if (stage.finishShot === 1) this.results()
    } else if (this.headset.session) this.headset.render(frame, active ? dt : 0, now)
    else if ((!race && this.screen !== 'builder' && !this.overlay) || active || this.dirty) {
      stage.draw(dt)
      this.hud?.update(stage.camera)
      this.dirty = false
    }
    if (this.gridPending && active) {
      // The first draw may still link a shader. Only start the three-second
      // countdown after the grid is on screen.
      this.gridPending = false
      this.last = 0
    }
    const depth = active ? stage.tunnel : 0
    const yaw = this.headset.session ? this.headset.listenerYaw : stage.direction + (stage.lookBack ? Math.PI : 0)
    this.audio.update(race, dt, depth, stage.flight?.position, yaw || 0)
  }
}

async function boot() {
  const game = new Game()
  await game.init()
}
boot().catch((error) => {
  document.querySelector('#load span').textContent = 'Could not start the marina. Enable WebGL 2 and reload.'
  console.error(error)
})
