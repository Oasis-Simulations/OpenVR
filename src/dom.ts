import { panelFonts } from './fonts.js'

// Copy resolved values so ancestor selectors, design tokens and responsive rules
// still apply inside the standalone SVG. A supplied stylesheet skips this walk.
const properties = `
  display box-sizing width height min-width min-height max-width max-height
  position top right bottom left z-index isolation float clear overflow overflow-wrap
  padding margin border border-top border-right border-bottom border-left
  border-radius border-collapse border-spacing outline box-shadow opacity aspect-ratio
  visibility background color color-scheme appearance accent-color
  font-family font-size font-style font-weight font-variant line-height
  letter-spacing text-align text-decoration text-indent text-transform text-shadow
  white-space word-break word-spacing vertical-align list-style direction
  flex-flow flex-grow flex-shrink flex-basis order align-items align-content
  align-self justify-content justify-items justify-self gap grid-template-columns
  grid-template-rows grid-area grid-auto-flow grid-auto-columns grid-auto-rows
  transform transform-origin object-fit object-position
  fill fill-opacity stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray
`.trim().split(/\s+/)

function copyStyle(computed: CSSStyleDeclaration, target: Element) {
  const style = (target as HTMLElement).style
  if (!style) return
  for (const name of properties) {
    const value = computed.getPropertyValue(name)
    if (value) style.setProperty(name, value)
  }
  style.animation = 'none'
  style.transition = 'none'
}

// Recreate decorative pseudo-elements using resolved values, including
// positioned overlays that make text legible over images.
function decoration(node: Element, copy: Element, pseudo: '::before' | '::after') {
  const style = getComputedStyle(node, pseudo)
  const text = style.content
  if (style.display === 'none' || !text.startsWith('"') || !text.endsWith('"')) return
  const span = copy.ownerDocument.createElement('span')
  span.textContent = text.slice(1, -1)
  copyStyle(style, span)
  if (pseudo === '::before') copy.prepend(span)
  else copy.append(span)
}

const images = new WeakMap<HTMLImageElement, { url: string, data: string }>()

function clone(source: HTMLElement, families: Set<string>, css?: string) {
  // Import into an inactive document so copying a component cannot mount it
  // again or invoke its image load handlers.
  const inert = document.implementation.createHTMLDocument()
  const root = inert.importNode(source, true)
  const nodes = [source, ...source.querySelectorAll('*')]
  const copies = [root, ...root.querySelectorAll('*')]
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i], copy = copies[i]
    if (node.matches('script, style, link, iframe, object, embed, [data-openvr-ui]')) {
      copy.remove()
      continue
    }
    if (css === undefined) {
      const style = getComputedStyle(node)
      families.add(style.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '').toLowerCase())
      copyStyle(style, copy)
      if (node instanceof HTMLElement && !node.matches('img, input, select, textarea, option, br, hr')) {
        decoration(node, copy, '::before')
        decoration(node, copy, '::after')
      }
    }
    // DOM properties can differ from the serialized attributes.
    if (node instanceof HTMLInputElement) {
      copy.setAttribute('value', node.type === 'password' || node.type === 'file' ? '' : node.value)
      copy.toggleAttribute('checked', node.checked)
    } else if (node instanceof HTMLTextAreaElement) {
      copy.textContent = node.value
    } else if (node instanceof HTMLOptionElement) {
      copy.toggleAttribute('selected', node.selected)
    } else if (node instanceof HTMLImageElement && node.naturalWidth) {
      // SVG images cannot load subresources. Inline only decoded, readable pixels.
      copy.removeAttribute('srcset')
      const cached = images.get(node)
      const url = node.currentSrc
      if (cached && url && url === cached.url) {
        copy.setAttribute('src', cached.data)
        continue
      }
      const c = document.createElement('canvas')
      const ratio = Math.min(1, 2048 / Math.max(node.naturalWidth, node.naturalHeight),
        2 * Math.max(node.width / node.naturalWidth, node.height / node.naturalHeight) || 1)
      c.width = Math.round(node.naturalWidth * ratio)
      c.height = Math.round(node.naturalHeight * ratio)
      c.getContext('2d')!.drawImage(node, 0, 0, c.width, c.height)
      try {
        const data = c.toDataURL()
        images.set(node, { url, data })
        copy.setAttribute('src', data)
      } catch { copy.removeAttribute('src') }
    }
  }
  return root
}

export async function snapshot(source: HTMLElement, css: string | undefined, scale: number) {
  const { width, height } = source.getBoundingClientRect()
  if (!width || !height) throw Error('OpenVR needs a visible element with a nonzero size.')
  const families = new Set<string>()
  const root = clone(source, families, css)
  for (const [key, value] of Object.entries({
    margin: '0', position: 'relative', inset: 'auto', transform: 'none',
    isolation: 'isolate', 'box-sizing': 'border-box', width: width + 'px', height: height + 'px',
  })) root.style.setProperty(key, value, 'important')
  const wrap = root.ownerDocument.createElement('div')
  // A transparent card normally gets its background from its surroundings.
  let background = 'rgba(0, 0, 0, 0)'
  for (let parent = source.parentElement; parent; parent = parent.parentElement) {
    background = getComputedStyle(parent).backgroundColor
    if (background !== 'rgba(0, 0, 0, 0)') break
  }
  wrap.style.backgroundColor = background === 'rgba(0, 0, 0, 0)' ? 'white' : background
  css ??= await panelFonts(families)
  if (css) {
    const style = root.ownerDocument.createElement('style')
    style.textContent = css
    wrap.append(style)
  }
  wrap.append(root)
  const factor = Math.min(scale, 2048 / Math.max(width, height))
  const w = Math.max(1, Math.round(width * factor))
  const h = Math.max(1, Math.round(height * factor))
  const content = new XMLSerializer().serializeToString(wrap)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${width} ${height}">
    <foreignObject width="100%" height="100%">${content}</foreignObject></svg>`
  const image = new Image()
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  try { await image.decode() }
  catch { throw Error('Could not paint the HTML panel. Check the HTML and whether img-src allows data: images.') }
  return image
}

// Raycaster UVs start at bottom left. DOM coordinates start at top left.
export function mapUV(u: number, v: number, width: number, height: number) {
  if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1 && width > 0 && height > 0)) return null
  return { x: Math.min(width - 0.001, u * width), y: Math.min(height - 0.001, (1 - v) * height) }
}

export function press(source: HTMLElement, u: number, v: number) {
  const rect = source.getBoundingClientRect()
  const point = mapUV(u, v, rect.width, rect.height)
  if (!point) return false
  const clientX = rect.left + point.x, clientY = rect.top + point.y
  const inside = (node: Element) => source.contains(node) && !node.closest('[data-openvr-ui]')
  let target = document.elementsFromPoint(clientX, clientY).find(inside)
  if (!target && (clientX < 0 || clientX >= innerWidth || clientY < 0 || clientY >= innerHeight)) {
    // A page can extend beyond the phone or headset browser viewport.
    for (const node of [source, ...source.querySelectorAll('*')]) {
      const r = node.getBoundingClientRect()
      if (clientX < r.left || clientX >= r.right || clientY < r.top || clientY >= r.bottom) continue
      const style = getComputedStyle(node)
      if (inside(node) && style.visibility === 'visible' && style.pointerEvents !== 'none') target = node
    }
  }
  if (!target || target.closest(':disabled, [aria-disabled="true"], [inert]')) return false
  const event = { bubbles: true, cancelable: true, composed: true, clientX, clientY, view: window,
    pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, detail: 1 }
  target.dispatchEvent(new PointerEvent('pointerdown', { ...event, buttons: 1 }))
  target.dispatchEvent(new PointerEvent('pointerup', event))
  if (source.contains(target)) target.dispatchEvent(new PointerEvent('click', event))
  return true
}
