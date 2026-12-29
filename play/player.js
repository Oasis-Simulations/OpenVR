import { supports } from '../src/xr.ts'
import { headset } from './headset.js'

const select = id => document.getElementById(id)
const video = select('game'), launch = select('launch'), enter = select('enter')
const code = select('pair-code')
const status = text => { select('status').textContent = text }
let active

async function exchange(url, offer, signal) {
  async function post(path, body) {
    const response = await fetch(path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal,
    })
    if (!response.ok) {
      if (!code) throw Error(await response.text())
      const result = await response.json().catch(() => ({}))
      throw Error(result.error || 'Could not contact the pairing service. Try again.')
    }
    return response.json()
  }
  if (!code) return post('/connect', { url, offer })
  const { token } = await post('/api/pair', { action: 'offer', code: code.value.replace(' ', ''), url, offer })
  signal.throwIfAborted()
  code.value = ''
  status('Check the link on your computer and press Enter to approve it.')
  while (true) {
    await new Promise(resolve => setTimeout(resolve, 1500))
    signal.throwIfAborted()
    const { answer } = await post('/api/pair', { action: 'answer', token })
    if (answer) {
      signal.throwIfAborted()
      status('Connecting to the game over Wi-Fi…')
      return answer
    }
  }
}

function connect() {
  const pc = new RTCPeerConnection()
  const input = pc.createDataChannel('input')
  const tracking = pc.createDataChannel('tracking', { ordered: false, maxRetransmits: 0 })
  const abort = new AbortController()
  const { signal } = abort
  const media = new MediaStream()
  let session, state = {}, ended = false, timer, videoReceiver
  function send(event) {
    if (input.readyState === 'open') input.send(JSON.stringify(event))
  }
  function track(pose) {
    if (tracking.readyState === 'open' && tracking.bufferedAmount < 4096) tracking.send(JSON.stringify(pose))
  }
  function close(reason = '') {
    if (ended) return
    ended = true
    clearTimeout(timer)
    abort.abort()
    void session?.end().catch(() => {})
    send({ type: 'close' })
    pc.close()
    video.srcObject = null
    video.muted = true
    select('player').hidden = true
    launch.hidden = false
    enter.disabled = true
    select('play').disabled = false
    if (code) {
      code.disabled = select('url').disabled = select('sample').disabled = false
      select('play').textContent = 'Connect and play'
    }
    active = null
    status(reason)
  }
  function report() {
    const hint = enter.disabled && !session ? 'Open this page in Quest Browser to enter VR. ' : ''
    status(hint + (state.failed ? 'Stereo rendering failed for this game.' :
      state.available ? 'Three.js camera detected. Press the right stick in VR to switch views.' :
      'Start playing to detect a compatible Three.js camera.'))
  }

  pc.ontrack = ({ track, receiver }) => {
    if ('jitterBufferTarget' in receiver) receiver.jitterBufferTarget = 0
    media.addTrack(track)
    if (track.kind === 'video') {
      videoReceiver = receiver
      void video.play().catch(() => close('Could not start the game video.'))
    }
  }
  input.onmessage = ({ data }) => {
    state = JSON.parse(data)
    if (!select('player').hidden) report()
  }
  input.onclose = () => close('Disconnected from the game. Open it again to reconnect.')
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed') close('Could not reach the game. Check that both devices share the same Wi-Fi.')
  }
  enter.onclick = async () => {
    if (session || enter.disabled) return
    enter.disabled = true
    video.muted = false
    try {
      session = await headset(video, send, track, () => state, () => {
        session = undefined
        if (!ended) { enter.disabled = false; report() }
      }, videoReceiver)
      if (ended) await session.end()
    } catch (error) {
      if (!ended) { enter.disabled = false; status('Could not enter VR. ' + error.message) }
    }
  }
  function point(e) {
    const r = video.getBoundingClientRect()
    const clamp = n => Math.max(0, Math.min(1, n))
    send({ type: 'point', x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) })
  }
  video.addEventListener('pointerdown', e => {
    video.muted = false
    video.focus()
    video.setPointerCapture(e.pointerId)
    point(e)
    send({ type: 'button', button: e.button, down: true })
  }, { signal })
  video.addEventListener('pointerup', e => send({ type: 'button', button: e.button, down: false }), { signal })
  video.addEventListener('pointermove', e => {
    if (state.locked) send({ type: 'look', dx: e.movementX, dy: e.movementY })
    else point(e)
  }, { signal })
  video.addEventListener('contextmenu', e => e.preventDefault(), { signal })
  video.addEventListener('wheel', e => {
    e.preventDefault()
    send({ type: 'scroll', dy: e.deltaY })
  }, { signal, passive: false })
  for (const name of ['keydown', 'keyup']) video.addEventListener(name, e => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.code === 'Tab') return
    e.preventDefault()
    if (!e.repeat) send({ type: 'key', code: e.code, down: name === 'keydown' })
  }, { signal })
  for (const name of ['pointercancel', 'blur']) {
    video.addEventListener(name, () => send({ type: 'reset' }), { signal })
  }
  window.addEventListener('pagehide', () => close(), { signal })

  async function start(url) {
    pc.addTransceiver('video', { direction: 'recvonly' })
    pc.addTransceiver('audio', { direction: 'recvonly' })
    const ready = new Promise(resolve => { input.onopen = resolve })
    const playing = new Promise(resolve => video.addEventListener('playing', resolve, { signal, once: true }))
    video.srcObject = media
    timer = setTimeout(() => close('Connection timed out. Check Wi-Fi and the running computer host.'), code ? 210000 : 45000)
    await pc.setLocalDescription(await pc.createOffer())
    if (pc.iceGatheringState !== 'complete') await new Promise(resolve => {
      pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') resolve() }
      setTimeout(resolve, 3500)
    })
    await pc.setRemoteDescription(await exchange(url, pc.localDescription, signal))
    await Promise.all([ready, playing])
    if (ended) return
    clearTimeout(timer)
    launch.hidden = true
    select('player').hidden = false
    video.focus({ preventScroll: true })
    const vr = await supports('immersive-vr')
    if (ended) return
    enter.disabled = !vr
    if (enter.disabled) enter.title = 'Open this link in Quest Browser to enter VR.'
    report()
  }
  return { close, start }
}

launch.addEventListener('submit', e => {
  e.preventDefault()
  if (active) return
  const direct = select('direct')
  if (direct && !direct.hidden) return direct.click()
  if (!window.RTCPeerConnection) return status('Open this page in a browser with WebRTC support.')
  select('play').disabled = true
  if (code) {
    code.disabled = select('url').disabled = select('sample').disabled = true
    select('play').textContent = 'Connecting…'
  }
  status(code ? 'Checking the computer code…' : 'Opening the game on your computer…')
  const connection = active = connect()
  connection.start(select('url').value).catch(error => connection.close(error.message))
})
select('stop').onclick = () => active?.close()
select('porter')?.addEventListener('close', () => {
  active?.close()
  code.value = ''
  status('')
})
