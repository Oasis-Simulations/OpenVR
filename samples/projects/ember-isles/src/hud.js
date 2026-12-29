import * as THREE from '../vendor/three.module.js'

function panel(width, height, pixels) {
  const canvas = document.createElement('canvas')
  canvas.width = pixels
  canvas.height = Math.round(pixels * height / width)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, fog: false }))
  mesh.renderOrder = 10
  let shown = ''
  // Upload the canvas again only when what it says has changed.
  mesh.userData.draw = (key, paint) => {
    if (key === shown) return
    shown = key
    const g = canvas.getContext('2d')
    g.clearRect(0, 0, canvas.width, canvas.height)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    paint(g, canvas.width, canvas.height)
    texture.needsUpdate = true
  }
  return mesh
}

function plaque(g, w, h, r) {
  g.fillStyle = '#1c1c3cdd'
  g.beginPath()
  g.roundRect(6, 6, w - 12, h - 12, r)
  g.fill()
  g.lineWidth = 5
  g.strokeStyle = '#f0b86a'
  g.stroke()
}

const serif = size => `600 ${size}px Georgia, 'Noto Serif', serif`

export function createHud(scene) {
  const status = panel(5.6, 1.21, 1024), banner = panel(8.4, 4.35, 1024)
  scene.add(status, banner)
  return {
    status, banner,
    showStatus(flame, lit, total, note) {
      const level = Math.ceil(flame)
      status.userData.draw([level, lit, note].join(), (g, w, h) => {
        plaque(g, w, h, 40)
        g.fillStyle = '#ffffff22'
        g.beginPath(); g.roundRect(48, 44, 560, 54, 27); g.fill()
        const fill = g.createLinearGradient(48, 0, 608, 0)
        fill.addColorStop(0, '#ff5a36')
        fill.addColorStop(1, '#ffd36e')
        g.fillStyle = fill
        g.beginPath(); g.roundRect(48, 44, Math.max(54, 560 * level / 100), 54, 27); g.fill()
        for (let i = 0; i < total; i++) {
          g.beginPath()
          g.arc(690 + i * 66, 71, 23, 0, Math.PI * 2)
          g.fillStyle = i < lit ? '#ffd36e' : '#ffffff22'
          g.fill()
        }
        g.fillStyle = '#fff1d8'
        g.font = serif(54)
        g.fillText(note, w / 2, 158, w - 80)
      })
    },
    showBanner(title, lines) {
      banner.visible = Boolean(title)
      if (!title) return
      banner.userData.draw(title + lines.join(), (g, w, h) => {
        plaque(g, w, h, 46)
        g.fillStyle = '#ffcf7a'
        g.font = serif(118)
        g.fillText(title, w / 2, 108, w - 90)
        g.fillStyle = '#fff1d8'
        g.font = serif(46)
        lines.forEach((line, i) => g.fillText(line, w / 2, 236 + i * 72, w - 90))
      })
    },
  }
}
