import logo from './assets/wakerush.svg'
import { icon } from './icons.js'
import { hulls, colors, kits, pad, stats, performanceOf, difficulties, patterns } from './catalog.js'

export const escapeText = (s) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
export const btn = (id, label, content, css = 'plate', attr = '') =>
  `<button data-action="${id}" class="${css}" aria-label="${label}" ${attr}>${content}</button>`
export const tool = (id, name, label, css = '') =>
  btn(id, label, icon(name), 'tool plate ' + css, `title="${label}"`)
export const arrow = (id, dir, label) =>
  btn(id + ':' + dir, (dir === 1 ? 'Next ' : 'Previous ') + label, icon(dir === 1 ? 'right' : 'left'), 'arrow')
export const heading = (title, extra = '') =>
  `<div class="heading"><i class="slats"></i><h2>${title}</h2>${extra}</div>`
export const sideOption = (id, ico, name, value) => `<div class="option plate">
    <label>${ico ? icon(ico) : ''}${name}</label>
    ${arrow(id, -1, name)}<strong>${value}</strong>${arrow(id, 1, name)}
  </div>`
export const primary = (id, text, ico = 'flag', attr = '') =>
  btn(id, text, `${icon(ico)}<span>${text}</span><i></i>`, 'primary', attr)

export function tools(p, vr) {
  return `<nav class="tools">${vr ? btn('vr', 'Race in VR', icon('vr') + '<strong>Race in VR</strong>', 'tool plate xrEntry', 'title="Race in VR"') : ''}${tool('records', 'trophy', 'Records')}${tool('controls', 'help', 'How to play')}
    ${tool('mute', p.master ? 'sound' : 'mute', p.master ? 'Mute sound' : 'Enable sound')}
    ${document.fullscreenEnabled ? tool('full', document.fullscreenElement ? 'small' : 'full', 'Toggle fullscreen') : ''}
    ${tool('settings', 'gear', 'Settings')}</nav>`
}
export function meters(build) {
  return `<div class="meters">${performanceOf(build)
    .ratings.map(
      (v, i) => `<div class="stat">
    <label>${stats[i]}</label><div class="gauge" aria-label="${v} of 12">${Array.from({ length: 12 }, (_, j) => `<b class="${j < v ? 'lit' : ''}"></b>`).join('')}</div>
  </div>`,
    )
    .join('')}</div>`
}
function summary(b, editor = false) {
  const hull = hulls[b.id]
  return `<section class="summary">
    <div class="selectBoat">
      ${editor ? '' : arrow('boat', -1, 'boat')}
      <div><label>${hull.type} <em></em> <small>${pad(b.id + 1)} <span>/ ${pad(hulls.length)}</span></small></label>
        <h1>${hull.name}</h1>
      </div>
      ${editor ? '' : arrow('boat', 1, 'boat') + btn('custom', 'Customize boat', icon('tune') + 'Customize', 'customize plate')}
    </div>${meters(b)}
  </section>`
}
function arena(course, i, active) {
  const title = escapeText(course.def.name)
  return btn(
    'arena:' + i,
    title,
    `<span class="panorama env${course.def.theme}"></span><span class="title"><b>${title}</b>
      <small>${icon('route')} ${(course.length / 1000).toFixed(2)} km</small></span>${course.outline()}
      ${active ? '<i>' + icon('check') + '</i>' : ''}`,
    'arena' + (active ? ' chosen' : ''),
    `aria-pressed="${active}"`,
  )
}
export function lobby(p, courses, vr = false) {
  const custom = p.venue > 1
  const list = custom ? [0, p.venue] : [0, 1]
  const brand =
    document.documentElement.dataset.home === '/'
      ? `<a class="launcherHome" href="/" aria-label="Back to simulations" title="Back to simulations">
        <span class="tool plate">${icon('back')}</span>${logo}</a>`
      : logo
  return `<section class="marina">${brand}${tools(p, vr)}
    <section class="setup">
      ${heading('Select arena', btn('cup', 'Set up a cup', icon('trophy') + 'Cup', 'builder cup') + btn('builder', 'Arena builder', icon('edit') + 'Builder', 'builder editTrack'))}
      <div class="cards">${list.map((i) => arena(courses[i], i, i === p.venue)).join('')}</div>
      ${p.courses.length ? btn('library', 'All arenas', 'All arenas (' + courses.length + ')' + icon('right'), 'library') : ''}
      <div class="options">
        ${sideOption('laps', 'laps', 'Laps', p.laps)}
        ${sideOption('opponents', 'rivals', 'Opponents', p.opponents)}
        ${sideOption('difficulty', 'level', 'Difficulty', difficulties[p.difficulty])}
      </div>
      ${btn('start', 'Start race', icon('flag') + '<span>Start race</span><kbd aria-hidden="true"></kbd><i></i>', 'primary quick', 'aria-keyshortcuts="W"')}
    </section>
    ${summary(p.builds[p.boat])}
  </section>`
}
export function garage(build) {
  const swatches = colors
    .map(([name, color], i) =>
      btn(
        'paint:' + i,
        name,
        build.paint === i ? icon('check') : '',
        'swatch' + (build.paint === i ? ' on' : ''),
        `style="--paint:${color}" title="${name}" aria-pressed="${build.paint === i}"`,
      ),
    )
    .join('')
  const options = kits
    .map(
      (k) => `<div>${sideOption(k.key, '', k.label, k.options[build[k.key]][0])}
    <p>${k.options[build[k.key]][1]}</p></div>`,
    )
    .join('')
  return `<section class="marina garage">
    <div class="back">${tool('cancel', 'back', 'Cancel customization')}<h2>Boat workshop</h2>${btn('reset', 'Reset boat', icon('undo') + 'Reset', 'builder')}</div>
    <section class="setup">
      ${heading('Customize', btn('reset', 'Reset boat', icon('undo') + 'Reset', 'builder'))}
      <div class="paint"><label>Paint <strong>${colors[build.paint][0]}</strong></label><div>${swatches}</div></div>
      <div class="options">
        ${sideOption('pattern', '', 'Livery', patterns[build.pattern])}
        ${sideOption('number', '', 'Number', `<input id="raceNumber" inputmode="numeric" maxlength="2" value="${pad(build.number)}" aria-label="Race number">`)}
      </div>
      <div class="parts">${options}</div>
      ${primary('equip', 'Save build', 'check')}
    </section>${summary(build, true)}
  </section>`
}
