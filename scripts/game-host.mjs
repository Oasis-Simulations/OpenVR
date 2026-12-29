import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright'
import { createGameControls } from './game-controls.mjs'
import { installThreeBridge } from './three-bridge.mjs'

const viewport = { width: 1280, height: 720 }

// This function runs only in a trusted blank sender tab, never in the game.
async function capture() {
  window.stream = await navigator.mediaDevices.getDisplayMedia({
    video: { displaySurface: 'browser', frameRate: { ideal: 60, max: 60 } },
    audio: { suppressLocalAudioPlayback: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    systemAudio: 'exclude', monitorTypeSurfaces: 'exclude', selfBrowserSurface: 'exclude', surfaceSwitching: 'exclude',
  })
  if (stream.getVideoTracks()[0]?.getSettings().displaySurface !== 'browser') {
    stream.getTracks().forEach(track => track.stop())
    throw Error('Could not capture the game tab.')
  }
}

// Complete local ICE gathering before returning an answer. No signaling service,
// STUN or TURN server receives the game link, input, or media.
async function answer(offer) {
  const pc = new RTCPeerConnection()
  let timer
  pc.onconnectionstatechange = () => {
    clearTimeout(timer)
    if (['failed', 'closed'].includes(pc.connectionState)) window.finish()
    if (pc.connectionState === 'disconnected') timer = setTimeout(window.finish, 5000)
    if (pc.connectionState === 'connected') window.connected()
  }
  pc.ondatachannel = ({ channel }) => {
    if (!['input', 'tracking'].includes(channel.label)) return channel.close()
    if (channel.label === 'input') {
      window.state = data => {
        if (channel.readyState !== 'open') return false
        channel.send(JSON.stringify(data))
        return true
      }
      channel.onclose = () => window.finish()
    }
    channel.onmessage = ({ data }) => {
      if (typeof data !== 'string' || data.length > 4096) return
      try { window.receive(channel.label, JSON.parse(data)) } catch {}
    }
  }
  for (const track of stream.getTracks()) {
    track.onended = () => window.finish()
    pc.addTrack(track, stream)
  }
  await pc.setRemoteDescription(offer)
  await pc.setLocalDescription(await pc.createAnswer())
  if (pc.iceGatheringState !== 'complete') await new Promise(resolve => {
    pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') resolve() }
    setTimeout(resolve, 3500)
  })
  return pc.localDescription.toJSON()
}

function validPose(data) {
  const vector = (v, size) => Array.isArray(v) && v.length === size &&
    v.every(n => Number.isFinite(n) && Math.abs(n) < 100)
  return Number.isInteger(data?.id) && data.id >= 0 && data.id < 256 &&
    Array.isArray(data.eyes) && data.eyes.length === 2 &&
    data.eyes.every(eye => vector(eye?.matrix, 16) && vector(eye?.lens, 4))
}

// A game portal can keep its player inside a small cross-origin iframe. Fill
// the captured tab during stereo only, preserving the site's own inline styles.
async function fitPlayer(frame) {
  const elements = []
  for (let child = frame; child.parentFrame(); child = child.parentFrame()) {
    const element = await child.frameElement().catch(() => null)
    if (!element) break
    const expanded = await element.evaluate(el => {
      const r = el.getBoundingClientRect()
      if (r.x === 0 && r.y === 0 && r.width === innerWidth && r.height === innerHeight) return false
      const rule = document.createElement('style')
      rule.textContent = `iframe[data-openvr-player] {
        position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important;
        border: none !important; padding: 0 !important; margin: 0 !important;
        max-width: none !important; max-height: none !important; z-index: 2147483647 !important;
      }`
      el.setAttribute('data-openvr-player', '')
      document.documentElement.append(rule)
      el.__openVRStyle = rule
      return true
    }).catch(() => false)
    if (expanded) elements.push(element)
    else await element.dispose()
  }
  return async () => {
    for (const element of elements) {
      await element.evaluate(el => {
        el.__openVRStyle?.remove()
        delete el.__openVRStyle
        el.removeAttribute('data-openvr-player')
      }).catch(() => {})
      await element.dispose()
    }
  }
}

// Only one pose may be in flight to Chromium. Discard superseded head poses.
function trackGame(game, sender, controls, close) {
  let target, latest, restore, busy = false, running = true, scanning = false
  let requested = false, locked = false, previous = '', lockVersion, reported = false
  async function flush() {
    if (busy) return
    busy = true
    try {
      while (running && target && latest !== undefined) {
        const value = latest
        latest = undefined
        const frame = target
        if (value && !restore) restore = await fitPlayer(frame)
        await frame.evaluate(pose => window.__openVR?.track(pose), value).catch(() => {})
        if (!value || target !== frame) {
          await restore?.()
          restore = undefined
        }
      }
    } catch {
      // A frame or its containing document can vanish while being resized.
      restore = undefined
    } finally { busy = false }
  }

  async function scan() {
    if (!running || scanning) return
    scanning = true
    try {
      const frames = await Promise.all(game.frames().map(async frame => {
        const info = await frame.evaluate(() => window.__openVR?.status()).catch(() => null)
        return { frame, info }
      }))
      const candidates = frames.filter(({ info }) => info?.available && !info.problem)
      const selected = candidates.find(({ info }) => info.locked) ?? candidates.at(-1)
      if (target !== selected?.frame) {
        await target?.evaluate(() => window.__openVR?.track(null)).catch(() => {})
        await restore?.()
        restore = undefined
        target = selected?.frame
        latest = undefined
        requested = locked = false
      }
      const nowLocked = !!selected?.info.locked
      // A quick pause and Resume can both happen between two scans.
      if (nowLocked !== locked || (nowLocked && selected.info.lockVersion !== lockVersion)) {
        requested = locked = nowLocked
        if (!locked) { latest = null; void flush() }
      }
      lockVersion = selected?.info.lockVersion
      if (!requested) reported = false
      const state = {
        available: !!target, locked, world: !!target && requested,
        // A request can precede the first stereo render by several frames.
        // Confirm presentation separately over the reliable input channel.
        stereo: requested && !!selected?.info.stereo,
        failed: frames.some(({ info }) => !!info?.problem),
      }
      if (JSON.stringify(state) !== previous) {
        // The receiver can join after detection, so retry until the channel opens.
        const sent = await sender.evaluate(s => window.state?.(s), state)
        if (sent) previous = JSON.stringify(state)
      }
    } catch { /* Navigating or closing. */ }
    finally { scanning = false }
  }
  const timer = setInterval(scan, 250)
  return {
    receive(label, event) {
      if (!running) return
      if (label === 'tracking') {
        if (target && requested && validPose(event)) {
          latest = event
          void flush()
        }
      } else if (event?.type === 'close') {
        void close()
      } else if (event?.type === 'view' && requested && !reported) {
        if (event.status === 'timeout') console.log('Headset timed out waiting for stereo video.')
        else if (event.status === 'direct' || event.status === 'tracked') {
          console.log('Headset rendered stereo for six seconds (' + event.status + ').')
        } else return
        reported = true
      } else if (event?.type === 'toggle' || event?.type === 'menu') {
        requested = event.type === 'toggle' && !!target && !requested
        if (!requested && target) {
          // Menu rays need absolute pointing again. Releasing lock also lets
          // games display their own pause UI after a headset interruption.
          if (locked) void target.evaluate(() => document.exitPointerLock()).catch(() => {})
          latest = null
          void flush()
        }
        previous = ''
        void scan()
      } else {
        void controls.send(event).catch(() => {})
      }
    },
    stop() { running = false; clearInterval(timer) },
  }
}

export async function launchGame(url, offer, onClose, prepareGame) {
  // A fresh sandboxed process contains only our two tabs. Capture the unique
  // placeholder BEFORE navigating, so no third-party tab or desktop can match.
  const title = 'OpenVR-' + randomUUID()
  const browser = await chromium.launch({
    channel: 'chromium', chromiumSandbox: true,
    args: ['--auto-select-tab-capture-source-by-title=' + title],
  })
  let tracker, controls, stopped = false
  const timeout = setTimeout(close, 45000)
  async function close() {
    if (stopped) return
    stopped = true
    clearTimeout(timeout)
    tracker?.stop()
    // Closing the disposable process must not depend on a responsive game frame.
    void controls?.dispose().catch(() => {})
    await browser.close().catch(() => {})
    onClose()
  }
  browser.on('disconnected', close)
  try {
    const context = await browser.newContext({ viewport, acceptDownloads: false, serviceWorkers: 'block' })
    const game = await context.newPage()
    await game.route('http://127.0.0.1/game', route => route.fulfill({ contentType: 'text/html', body: '<title>' + title + '</title>' }), { times: 1 })
    await game.goto('http://127.0.0.1/game')
    const sender = await context.newPage()
    await sender.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<title>OpenVR</title>' }))
    await sender.goto('http://127.0.0.1/')
    await sender.bringToFront()
    // Playwright evaluate supplies user activation in this disposable browser.
    await sender.evaluate(capture)
    controls = createGameControls(game, viewport)
    tracker = trackGame(game, sender, controls, close)
    await sender.exposeFunction('receive', tracker.receive)
    await sender.exposeFunction('connected', () => clearTimeout(timeout))
    await sender.exposeFunction('finish', () => { void close() })
    game.on('close', close)
    context.on('page', page => { if (page !== game && page !== sender) void page.close().catch(() => {}) })
    await game.addInitScript(installThreeBridge)
    await prepareGame?.(game)
    await game.bringToFront()
    const response = await game.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 })
    if (!response?.ok()) throw Error('The game page could not be opened.')
    const description = await sender.evaluate(answer, offer)
    return { description, close }
  } catch (error) {
    await close()
    throw error
  }
}
