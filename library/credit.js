// Who made a game, shown on its cover. The credit is its own link beside the
// card's button, so it never starts the game. Names come from publishers and
// are set as text. Only the server marks a game as official.
import { hosted, localMode } from './services.js'
import { art } from './catalog.js'

const el = (tag, props, ...children) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}
const hue = name => [...name.toLowerCase()].reduce((n, c) => (n * 31 + c.codePointAt(0)) % 360, 7)
function badge(game) {
  if (game.official) {
    const icon = el('i', { className: 'badge' })
    icon.innerHTML = '<svg><use href="#mark"/></svg>'
    icon.setAttribute('aria-hidden', 'true')
    return icon
  }
  const name = game.handle || game.credit
  const initial = el('i', { className: 'badge', textContent: [...name.toUpperCase()][0] })
  initial.style.background = `hsl(${hue(name)} 48% 32%)`
  initial.setAttribute('aria-hidden', 'true')
  return initial
}

export function credit(game) {
  if (!game.credit) return null
  const text = el('span', { textContent: game.credit })
  const className = 'by' + (game.official ? ' official' : '')
  if (game.hidden) return el('span', { className, title: game.credit }, text)
  if (!game.handle || localMode) return el('span', { className, title: game.credit }, badge(game), text)
  const link = el('a', { className, href: '/@' + game.handle, draggable: false }, badge(game), text)
  link.setAttribute('aria-label', 'By ' + game.credit + (game.official ? ', official game.' : '.') + ' View profile')
  preview(link, game)
  return link
}

// The same public answer that draws the profile page, so hidden names and
// private games are never in it.
const profiles = new Map()
function profile(handle) {
  if (!profiles.has(handle)) {
    const answer = hosted.profile(handle).then(res => {
      if (!res.ok) throw Error('Profile unavailable')
      return res.json()
    })
    answer.catch(() => profiles.delete(handle))
    profiles.set(handle, answer)
  }
  return profiles.get(handle)
}

let card, anchor, timer
function close() {
  clearTimeout(timer)
  if (card?.matches(':popover-open')) card.hidePopover()
  anchor = null
}
const later = (fn, wait) => { clearTimeout(timer); timer = setTimeout(fn, wait) }
function place() {
  const at = anchor.getBoundingClientRect(), { offsetWidth: width, offsetHeight: height } = card
  const below = at.bottom + 8 + height <= innerHeight || at.top < height + 8
  card.style.left = Math.max(10, Math.min(at.right - width, innerWidth - width - 10)) + 'px'
  card.style.top = (below ? at.bottom + 8 : at.top - height - 8) + 'px'
}
function open(link, game) {
  clearTimeout(timer)
  if (anchor === link) return
  close()
  if (!card) {
    card = el('div', { className: 'profile-card glass', popover: 'manual' })
    card.setAttribute('role', 'group')
    card.onpointerenter = () => clearTimeout(timer)
    card.onpointerleave = () => later(close, 220)
    card.addEventListener('focusout', event => { if (!card.contains(event.relatedTarget) && event.relatedTarget !== anchor) close() })
    addEventListener('scroll', event => { if (anchor && !card.contains(event.target)) close() }, { capture: true, passive: true })
    addEventListener('resize', close)
    // Escape closes the card alone, not the dialog behind it.
    addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !anchor) return
      event.preventDefault()
      event.stopPropagation()
      const back = card.contains(document.activeElement) && anchor
      close()
      if (back) { back.dataset.quiet = ''; back.focus(); delete back.dataset.quiet }
    }, true)
  }
  anchor = link
  card.setAttribute('aria-label', game.credit)
  const count = el('p', { textContent: 'Loading games…' }), covers = el('div', { className: 'covers' })
  count.setAttribute('role', 'status')
  card.replaceChildren(
    el('div', { className: 'who' }, badge(game), el('div', {}, el('strong', { textContent: game.credit }),
      ...(game.official ? [el('small', { textContent: 'Official games' })] : []))),
    count, covers, el('a', { className: 'pill solid', href: link.href, textContent: 'View profile' }))
  link.after(card) // Tab continues from the name into its card.
  card.showPopover()
  place()
  profile(game.handle).then(({ games }) => {
    if (anchor !== link) return
    count.textContent = games.length === 1 ? '1 public game' : games.length + ' public games'
    covers.append(...games.slice(0, 3).map(item => el('img', { src: art(item), alt: '', referrerPolicy: 'no-referrer',
      onerror() { this.onerror = null; this.src = '/assets/icon.svg?mark' } })))
    place()
  }, () => { if (anchor === link) count.textContent = 'Couldn’t load the games.' })
}

function preview(link, game) {
  // Hover is unreliable in Quest Browser. There and on touch, a tap opens the profile.
  const hovers = !/OculusBrowser/.test(navigator.userAgent)
  link.addEventListener('pointerenter', event => {
    if (hovers && event.pointerType === 'mouse') later(() => { if (link.isConnected) open(link, game) }, anchor === link ? 0 : 160)
  })
  link.addEventListener('pointerleave', () => later(close, 220))
  link.addEventListener('focus', () => { if (!('quiet' in link.dataset) && link.matches(':focus-visible')) open(link, game) })
  link.addEventListener('blur', event => { if (anchor === link && !card.contains(event.relatedTarget)) close() })
}
export const closeCredit = close
