import * as THREE from 'three'
import { COURSE, LIMIT, clamp } from './race.js'
import { timeString } from './finish.js'
import { canvasMap } from './scenery.js'

const phrases = {
  ready: 'Green light',
  green: 'Green light',
  warning: 'Stop now',
  red: 'Red light',
  shot: 'Eliminated',
  timeout: 'Time’s up',
  won: 'You made it',
}
const reason = {
  shot: 'You moved on red.',
  timeout: 'You ran out of time.',
  won: 'You crossed the finish line.',
}
const $ = (id) => document.getElementById(id)
function text(id, value) {
  if ($(id).textContent !== String(value)) $(id).textContent = value
}
function icon(element, name) {
  element.querySelector('use').setAttribute('href', '#' + name)
}

export function resultVisible(race, reduced) {
  return race.over && race.phaseTime >= (race.phase === 'shot' && !reduced ? 0.92 : 0.24)
}

export function createHud(camera, actions) {
  const headDisplay = xrDisplay(camera)
  const overlay = $('overlay'),
    hint = $('hint'),
    hud = $('hud')
  let shown = '',
    toastTimer,
    silent = false
  for (const [id, action] of Object.entries({
    mute: actions.mute,
    pause: actions.pause,
    controls: actions.pause,
    fullscreen: actions.fullscreen,
    vr: actions.enter,
    continue: actions.confirm,
    restart: actions.restart,
  })) {
    $(id).addEventListener('click', () => {
      $(id).blur()
      action()
    })
  }
  document.addEventListener('fullscreenchange', () => {
    $('fullscreen').setAttribute('aria-label', document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen')
  })
  $('fullscreen').hidden = !document.fullscreenEnabled
  document.addEventListener('keydown', (e) => {
    if (!overlay.hidden && e.code === 'Tab') {
      e.preventDefault()
      const other = document.activeElement === $('continue') && !$('restart').hidden
      $(other ? 'restart' : 'continue').focus()
    }
  })
  const stop = () => {
    actions.sprint(false)
  }
  hint.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    hint.setPointerCapture(e.pointerId)
    actions.sprint(true)
  })
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) hint.addEventListener(event, stop)
  hint.addEventListener('click', (e) => {
    if (e.detail === 0) actions.confirm()
  })

  function mute(muted) {
    if (silent === muted) return
    silent = muted
    icon($('mute'), muted ? 'silent' : 'speaker')
    const label = muted ? 'Enable sound' : 'Mute sound'
    $('mute').setAttribute('aria-label', label)
    $('mute').title = label + ' (M)'
  }
  function notice(message) {
    clearTimeout(toastTimer)
    text('notice', message)
    $('notice').hidden = false
    toastTimer = setTimeout(() => {
      $('notice').hidden = true
    }, 4200)
  }
  function dialog(race) {
    const paused = race.paused
    const pre = race.phase === 'ready'
    const won = race.phase === 'won'
    const panel = overlay.querySelector('section')
    icon(panel, paused ? 'pad' : won ? 'flag' : race.phase === 'timeout' ? 'clock' : 'target')
    text('headline', paused ? (pre ? 'Controls' : 'Paused') : phrases[race.phase])
    text(
      'reason',
      paused ? 'Sprint on green. Release on amber. Move on red and you’ll be shot.' : reason[race.phase],
    )
    $('help').hidden = !paused
    $('summary').hidden = paused
    $('restart').hidden = !paused || pre
    icon($('continue'), paused ? 'play' : 'again')
    $('continue').querySelector('span').textContent = paused
      ? pre
        ? 'Back to start'
        : 'Resume'
      : won
        ? 'Run again'
        : 'Try again'
    text('score', Math.max(0, Math.floor(race.player.s)) + ' m')
    text('elapsed', (LIMIT - race.clock).toFixed(1) + ' s')
    text('count', won ? '#' + (race.finished + 1) : race.alive)
    text('resultStat', won ? 'Place' : 'Alive')
    overlay.hidden = false
    $('continue').focus({ preventScroll: true })
  }
  function update(race, xr, holding, reduced) {
    const phase = race.phase
    const menu = race.paused || resultVisible(race, reduced)
    const state =
      (xr ? 'xr' : 'flat') + (menu ? (race.paused ? 'paused' : phase) : race.over ? 'ending' : 'field')
    if (state !== shown) {
      shown = state
      hud.hidden = menu || race.over || xr
      overlay.hidden = true
      if (menu && !xr) dialog(race)
    }
    const hideHint = phase !== 'ready' && !holding
    if (hint.hidden !== hideHint) hint.hidden = hideHint
    if (document.body.dataset.phase !== phase) {
      document.body.dataset.phase = phase
      text('call', phrases[phase])
    }
    text('alive', race.alive)
    text('time', timeString(race.clock))
    $('time').classList.toggle('urgent', race.clock <= 10)
    text('metres', race.remaining)
    const width = clamp((race.player.s / COURSE) * 100, 0, 100).toFixed(1) + '%'
    const bar = document.querySelector('.track i')
    if (bar.style.width !== width) bar.style.width = width
    const shot = phase === 'shot'
    $('impact').style.opacity = shot ? String(reduced ? 0.25 : Math.max(0.4, 1 - race.phaseTime * 0.7)) : '0'
    headDisplay(race, xr, menu)
  }
  return {
    update,
    mute,
    notice,
    canEnter: (ok) => {
      $('vr').hidden = !ok
    },
  }
}

// DOM overlays are not guaranteed in immersive VR. Keep the signal just
// above eye level on a stereo plane, refreshed only when a displayed value changes.
function xrDisplay(camera) {
  const map = canvasMap(1024, 384, () => {})
  const c = map.image.getContext('2d')
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.48, 0.555),
    new THREE.MeshBasicMaterial({
      map,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      fog: false,
    }),
  )
  mesh.renderOrder = 100
  mesh.frustumCulled = false
  mesh.visible = false
  camera.add(mesh)
  let prev
  return (race, xr, menu) => {
    mesh.visible = xr
    if (!xr) return
    const { phase, paused } = race
    const key = [phase, paused, menu, race.remaining, race.alive, timeString(race.clock)].join()
    if (key === prev) return
    prev = key
    mesh.position.set(0, menu ? 0 : 0.82, -1.85)
    c.clearRect(0, 0, 1024, 384)
    const tone =
      phase === 'red' || phase === 'shot' || phase === 'timeout'
        ? '#ff6658'
        : phase === 'warning'
          ? '#ffcd52'
          : '#61ff97'
    const line = (msg, y, size, color = '#fff') => {
      c.textAlign = 'center'
      c.fillStyle = color
      c.font = '700 ' + size + 'px "Barlow Condensed"'
      c.fillText(msg, 512, y, 964)
    }
    c.fillStyle = '#101e2bf2'
    c.beginPath()
    c.roundRect(6, 6, 1012, menu ? 372 : phase === 'ready' ? 283 : 186, 40)
    c.fill()
    line(paused ? 'PAUSED' : phrases[phase].toUpperCase(), menu ? 115 : 85, menu ? 88 : 78, tone)
    const info =
      timeString(race.clock) +
      '     /     ' +
      race.alive +
      ' ALIVE     /     ' +
      race.remaining +
      ' M TO FINISH'
    if (menu) {
      line(paused ? 'Left stick to sprint   ·   Right stick to turn' : reason[phase], 191, 47)
      line(paused ? 'Release on amber. Moving on red is fatal.' : info, 251, 42, '#ced8e0')
      line(paused ? 'A  Resume     /     X  Restart' : 'A  Run again', 332, 53, tone)
    } else {
      line(info, 155, 44)
      if (phase === 'ready') line('Left stick to sprint   ·   B to pause', 251, 47)
    }
    map.needsUpdate = true
  }
}
