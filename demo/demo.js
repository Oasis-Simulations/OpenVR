// The example works as a normal web page. OpenVR only needs the target element.
const synth = document.querySelector('#synth')
const scope = document.querySelector('#scope')
const plot = document.querySelector('#plot')
const output = document.querySelector('output')
const [minus, plus] = document.querySelectorAll('.tuning button')
let frequency = 2, shape = 0

function wave(t) {
  const y = Math.sin(t)
  return shape === 0 ? y : shape === 1 ? Math.asin(y) * 2 / Math.PI : Math.tanh(5 * y)
}

function drawPanel() {
  output.value = frequency + ' Hz'
  minus.disabled = frequency <= 1
  plus.disabled = frequency >= 5
  const paths = []
  for (let n = 0; n < 24; n++) {
    const points = []
    for (let x = 0; x <= 600; x += 3) {
      const t = x / 600
      const y = 82 + n * 2.6 + 70 * Math.sin(Math.PI * t) ** 0.6 * wave(t * frequency * Math.PI * 2 - n * 0.072)
      points.push(x + ',' + y.toFixed(1))
    }
    paths.push(`<polyline fill="none" stroke="hsl(${171 + 3.1*n} 89% 68%)" stroke-width="1.65" points="${points.join(' ')}"/>`)
  }
  plot.innerHTML = paths.join('')
}
function activate(button) {
  for (const sibling of button.parentNode.querySelectorAll('button')) sibling.setAttribute('aria-pressed', String(sibling === button))
}
document.querySelectorAll('.choices button').forEach((button, i) => {
  button.onclick = () => { shape = i; activate(button); drawPanel() }
})
minus.onclick = () => { frequency--; drawPanel() }
plus.onclick = () => { frequency++; drawPanel() }
drawPanel()

let playing = true, phase = 0
function drawCanvas() {
  const ctx = scope.getContext('2d')
  ctx.fillStyle = '#0d192d'
  ctx.fillRect(0, 0, scope.width, scope.height)
  ctx.fillStyle = '#fff'
  ctx.font = 'bold 40px Arial'
  ctx.fillText('Wave lab', 52, 84)
  ctx.font = '27px monospace'
  ctx.fillStyle = '#adcae4'
  ctx.fillText(playing ? 'Tap to pause' : 'Tap to resume', 52, 670)
  for (let n = 0; n < 45; n++) {
    ctx.strokeStyle = `hsl(${170 + 1.6 * n} 86% 69%)`
    ctx.lineWidth = 3
    ctx.beginPath()
    for (let x = 0; x <= 1200; x += 4) {
      const y = 280 + 4 * n + 130 * Math.sin(x * 0.009 + phase - n / 16) + 45 * Math.cos(x * 0.014 + n / 50 + 2 * phase)
      ctx.lineTo(x, y)
    }
    ctx.stroke()
  }
}
function frame(time) {
  if (!scope.hidden && playing) { phase = time * 0.0015; drawCanvas() }
}
function animate(time) {
  if (scope.hidden) return
  if (!window.viewer?.session) frame(time)
  requestAnimationFrame(animate)
}
scope.onclick = () => { playing = !playing; drawCanvas() }
scope.onkeydown = e => { if (['Enter', ' '].includes(e.key)) { e.preventDefault(); scope.click() } }

const launcher = document.querySelector('#launcher')
const target = document.querySelector('#target')
const code = document.querySelector('#code')
const copy = document.querySelector('#copy')
function snippet() {
  const value = target.value.trim()
  copy.disabled = !value
  const escaped = value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  code.textContent = `<script defer src="./openvr.js" data-target="${escaped}"></script>`
  copy.textContent = 'Copy script'
}
target.oninput = snippet
copy.onclick = async () => {
  try {
    await navigator.clipboard.writeText(code.textContent)
    copy.textContent = 'Copied!'
  } catch {
    window.getSelection().selectAllChildren(code)
    copy.textContent = 'Press Ctrl+C'
  }
}

function load(id) {
  window.viewer?.dispose()
  synth.hidden = id !== 'synth'
  scope.hidden = id !== 'scope'
  if (!scope.hidden) { drawCanvas(); requestAnimationFrame(animate) }
  document.querySelector('#hint').textContent = scope.hidden
    ? 'Change the wave, then try the same controls in 3D. Both views use the same page.'
    : 'Tap to pause the animation. Open the 3D view and tap the canvas again to resume.'
  target.value = '#' + id
  snippet()
  window.viewer = OpenVR.mount(target.value, { controls: launcher, onXRFrame: frame })
}
document.querySelectorAll('[data-source]').forEach(button => {
  button.onclick = () => {
    if (button.getAttribute('aria-pressed') === 'true') return
    activate(button)
    load(button.dataset.source)
  }
})
load('synth')
Promise.all(['immersive-vr', 'immersive-ar'].map(OpenVR.supports)).then(([vr, ar]) => {
  document.querySelector('#device').textContent = vr || ar
    ? 'Headset available · Point and select or tap the panel.'
    : 'Desktop preview available. Open on a WebXR headset for VR.'
  document.querySelector('.status').classList.toggle('ready', vr || ar)
})
