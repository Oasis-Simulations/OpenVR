import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from './three/three.module.min.js'

function paint(width, height, draw) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d'), width, height)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

export function wallTexture() {
  return paint(256, 256, (c) => {
    c.fillStyle = '#263a5c'
    c.fillRect(0, 0, 256, 256)
    // Fan motif above a brass rail, dark panels below it.
    c.strokeStyle = '#34507a'
    c.lineWidth = 2
    for (let y = 0; y < 4; y++) for (let x = -1; x < 5; x++) {
      for (let r = 8; r <= 28; r += 7) {
        c.beginPath()
        c.arc(x * 64 + (y % 2) * 32 + 32, 32 + y * 36, r, Math.PI, 0)
        c.stroke()
      }
    }
    c.fillStyle = '#141f38'
    c.fillRect(0, 168, 256, 88)
    c.fillStyle = '#c69a4e'
    c.fillRect(0, 160, 256, 8)
    c.fillRect(0, 246, 256, 4)
    c.fillRect(0, 6, 256, 5)
    c.strokeStyle = '#8c6b38'
    c.lineWidth = 3
    for (let x = 8; x < 256; x += 64) c.strokeRect(x, 180, 48, 56)
  })
}

export function floorTexture() {
  const texture = paint(256, 256, (c) => {
    for (let i = 0; i < 4; i++) {
      c.fillStyle = (i % 2 ^ i >> 1) ? '#4b566e' : '#1c2438'
      c.fillRect((i % 2) * 128, (i >> 1) * 128, 128, 128)
    }
    c.strokeStyle = '#ffffff12'
    for (let i = 0; i < 26; i++) {
      c.beginPath()
      c.moveTo(i * 37 % 256, i * 91 % 256)
      c.bezierCurveTo(i * 53 % 256, i * 17 % 256, i * 29 % 256, i * 71 % 256, i * 83 % 256, i * 41 % 256)
      c.stroke()
    }
    c.fillStyle = '#c69a4e'
    for (const [x, y] of [[0, 0], [128, 0], [0, 128], [128, 128]]) {
      c.save(); c.translate(x, y); c.rotate(Math.PI / 4); c.fillRect(-9, -9, 18, 18); c.restore()
    }
  })
  texture.wrapS = texture.wrapT = RepeatWrapping
  return texture
}

/** Four little abstract canvases, one atlas quarter each. */
export function paintingTexture() {
  return paint(512, 512, (c) => {
    const frame = (x, y, sky, body) => {
      c.save()
      c.translate(x, y)
      c.fillStyle = '#c69a4e'; c.fillRect(0, 0, 256, 256)
      c.fillStyle = '#5b431f'; c.fillRect(12, 12, 232, 232)
      c.beginPath(); c.rect(20, 20, 216, 216); c.clip()
      c.fillStyle = sky; c.fillRect(0, 0, 256, 256)
      body()
      c.restore()
    }
    const disc = (x, y, r, color) => { c.fillStyle = color; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill() }
    frame(0, 0, '#e8b98a', () => {
      disc(170, 84, 34, '#d9503f')
      for (let i = 0; i < 4; i++) {
        c.fillStyle = ['#8f5a6b', '#5f4668', '#3b3558', '#222444'][i]
        c.beginPath(); c.moveTo(0, 256)
        for (let x = 0; x <= 256; x += 16) c.lineTo(x, 128 + i * 28 + Math.sin(x * 0.03 + i * 2) * 20)
        c.lineTo(256, 256); c.fill()
      }
    })
    frame(256, 0, '#dcd6c4', () => {
      c.fillStyle = '#28608a'; c.fillRect(48, 44, 84, 130)
      c.fillStyle = '#e4a82f'; c.fillRect(104, 104, 100, 92)
      disc(172, 80, 38, '#c94b3b')
      c.strokeStyle = '#1c1c24'; c.lineWidth = 6
      c.beginPath(); c.moveTo(30, 210); c.lineTo(220, 40); c.stroke()
    })
    frame(0, 256, '#1d3b48', () => {
      for (let i = 9; i > 0; i--) disc(128, 132, i * 12, i % 2 ? '#e9c46a' : '#2a6f7a')
      disc(128, 132, 9, '#c94b3b')
    })
    frame(256, 256, '#a9c3b6', () => {
      c.fillStyle = '#4d6b57'; c.fillRect(0, 180, 256, 80)
      c.fillStyle = '#f4efe2'
      c.beginPath(); c.ellipse(128, 150, 52, 34, 0, 0, 7); c.fill()
      c.lineWidth = 16; c.strokeStyle = '#f4efe2'
      c.beginPath(); c.moveTo(166, 140); c.quadraticCurveTo(206, 100, 176, 70); c.stroke()
      disc(172, 66, 13, '#f4efe2')
      c.fillStyle = '#e08a2f'; c.fillRect(182, 62, 20, 7)
    })
  })
}

export function moonTexture() {
  return paint(128, 256, (c) => {
    c.filter = 'blur(5px)'
    c.fillStyle = '#a9c8ff'
    for (let y = 0; y < 3; y++) for (let x = 0; x < 2; x++) c.fillRect(18 + x * 48, 18 + y * 76, 42, 68)
  })
}

export function card(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  let last
  return {
    texture,
    write(key, draw) {
      if (key === last) return
      last = key
      draw(canvas.getContext('2d'), width, height)
      texture.needsUpdate = true
    },
  }
}
