import { btn, tool, primary, heading, sideOption, escapeText } from './menu.js'
import { icon } from './icons.js'
import { clock, hulls, difficulties } from './catalog.js'
import { courseKey } from './profile.js'
import { jumpCost, jumpSpeed } from './handling.js'

export const cameraModes = ['Chase', 'Wide', 'Bow']
const rows = [
  ['assist', 'Steering assist', ['Off', 'Light', 'Full']],
  ['auto', 'Auto throttle', ['Off', 'On']],
  ['camera', 'Camera', cameraModes],
  ['units', 'Speed', ['MPH', 'KM/H']],
  ['motion', 'Camera effects', ['Off', 'On']],
  ['quality', 'Graphics', ['Auto', 'High', 'Low']],
]
const title = (name, back = 'back') => heading(name, tool(back, 'close', 'Close'))
const speed = (p, v) => Math.round(v * (p.units ? 3.6 : 2.23694)) + (p.units ? ' km/h' : ' mph')

export function settings(p) {
  const slider = (id, label) => `<div class="slider"><label for="${id}">${label}</label>
    <input id="${id}" type="range" min="0" max="100" value="${p[id]}" data-volume="${id}"/>
    <output>${p[id]}%</output></div>`
  return `<section class="sheet settings">
    ${title('Settings')}
    <div class="audioOptions">${tool('mute', p.master ? 'sound' : 'mute', p.master ? 'Mute sound' : 'Enable sound')}
      <div>${slider('music', 'Music')}${slider('effects', 'Effects')}${slider('voice', 'Voice')}</div>
    </div>
    <div class="options">${rows.map(([k, label, list]) => sideOption(k, '', label, list[+p[k]])).join('')}</div>
    <p>${['Steer through every turn yourself.', 'A light pull toward the next turn helps you stay on course.', 'Follow the racing line automatically. Steer to overtake or collect fuel.'][p.assist]}</p>
    ${primary('back', 'Done', 'check')}
  </section>`
}

export function instructions(mode, p) {
  const actions = [
    ['Throttle', 'W / ↑', 'RT', 'Play'],
    ['Brake / reverse', 'S / ↓', 'LT', 'Brake'],
    ['Steer', 'A D / ← →', 'Left stick', 'Arrows'],
    ['Boost', 'Space / Shift', 'A', 'Bolt'],
    ['Jump', 'E', 'LB', 'Up arrow'],
    ['Camera', 'C', 'Y', 'Camera'],
    ['Look back', 'Q', 'RB', '—'],
    ['Reset boat', 'R', 'X', 'Pause menu'],
    ['Pause', 'Esc / P', 'Menu', 'Pause'],
  ]
  return `<section class="sheet manual">
    ${title('How to play')}
    <div class="manualGrid">
      <div><table><thead><tr><th></th>${['Keyboard', 'Gamepad', 'Touch'].map((m, i) => `<th class="${['keys', 'pad', 'touch'][i] === mode ? 'accent' : ''}">${m}</th>`).join('')}</tr></thead>
      <tbody>${actions.map((a) => `<tr>${a.map((s) => '<td>' + s + '</td>').join('')}</tr>`).join('')}</tbody></table>
        <div class="guide headsetHelp">
          <h3>${icon('vr')} VR controllers</h3>
          <p>Steer with either stick. Right trigger accelerates, left trigger brakes. Squeeze either grip to boost. Click a stick to jump. B pauses, X changes the view and Y recenters.</p>
        </div>
      </div>
      <div class="guide">
        <h3>${icon('flag')} Quick start</h3>
        <p>Hold W or RT in the marina to start. Keep the throttle down through the countdown for a stronger launch.</p>
        <h3>${icon('route')} Racing line</h3>
        <p>Keep red buoys to your left, yellow to your right. Tap brake while steering to slide. Hold it at a stop to reverse.</p>
        <h3>${icon('fuel')} Boost fuel</h3>
        <p>Hold boost for speed. Cyan pickups give up to 38 L per lap. Your engine runs even when empty.</p>
        <h3>${icon('bolt')} Jumps</h3>
        <p>Yellow ramps are free. From ${speed(p, jumpSpeed)}, tap Jump for ${jumpCost} L. Steer and boost in the air to line up your landing.</p>
        <h3>${icon('rivals')} Drafting</h3>
        <p>Follow between a rival’s foam trails to gain speed. Pull out to pass. Side arrows warn of a boat alongside.</p>
      </div>
    </div>
    ${primary('back', 'Got it', 'check')}
  </section>`
}
export function records(p, courses) {
  return `<section class="sheet records">
    ${title('Race records')}
    <p>Best laps and top speeds across all boats on this device.</p>
    ${p.cups ? '<div class="trophyCount">' + icon('trophy') + p.trophies + ' won / ' + p.cups + ' cups completed</div>' : ''}
    <div class="scroll"><table><thead><tr><th>Arena</th><th>Best lap</th><th>Boat</th><th>Top speed</th><th>Wins</th></tr></thead>
    <tbody>${courses
      .map(({ def }) => {
        const r = p.records[courseKey(def)]
        return `<tr><td>${escapeText(def.name)}</td><td class="accent">${clock(r?.best)}</td>
        <td>${r ? hulls[r.build].name : '—'}</td><td>${r ? speed(p, r.top) : '—'}</td><td>${r ? r.wins + ' / ' + r.runs : '—'}</td></tr>`
      })
      .join('')}</tbody></table></div>
    ${primary('back', 'Back', 'back')}
  </section>`
}

export function paused(race) {
  return `<section class="sheet pause">
    ${heading('Paused')}
    <p>${race.round ? race.round + ' · ' : ''}${escapeText(race.course.def.name)} · Lap ${race.player.lap} / ${race.laps} · ${clock(race.elapsed)}</p>
    ${primary('resume', 'Resume', 'play')}
    <div class="options">
    ${[
      ['resetBoat', 'undo', 'Reset boat'],
      ['restart', 'laps', race.trial ? 'Restart test lap' : 'Restart race'],
      ['settings', 'gear', 'Settings'],
      ['controls', 'help', 'Controls'],
      ['home', race.trial ? 'edit' : 'home', race.trial ? 'Back to builder' : 'Exit to marina'],
    ]
      .map(([id, ico, label]) => btn(id, label, icon(ico) + label, 'secondary plate'))
      .join('')}
    </div>
  </section>`
}
export function results(p, race, record) {
  const b = race.player,
    first = b.position === 1
  const place = ordinal(b.position)
  const total = b.finish
  if (race.trial)
    return `<section class="sheet result testResult">
    <div class="summaryTitle"><label>${escapeText(race.course.def.name)} · Test lap</label>
      <h1>${clock(total)}</h1>
      <div class="finishStats"><div><label>Top speed</label><b>${speed(p, b.maximum)}</b></div>
        <div><label>Fuel pickups</label><b>${b.pickups}</b></div><div><label>Jumps</label><b>${b.jumps}</b></div></div>
    </div>
    <p>Test laps leave your saved arenas and race records unchanged.</p>
    <div class="actions">${btn('restart', 'Test again', icon('laps') + 'Test again', 'secondary plate')}${primary('home', 'Back to builder', 'edit')}</div>
  </section>`
  return `<section class="sheet result">
    <div class="summaryTitle"><label>${escapeText(race.course.def.name)} · ${difficulties[p.difficulty]} · ${p.laps} ${p.laps === 1 ? 'lap' : 'laps'}</label>
      <h1>${first ? 'Victory!' : place + ' place'}</h1>
      <div class="finishStats">${[
        ['Time', clock(total)],
        [record ? 'New best lap' : 'Best lap', clock(Math.min(...b.lapTimes))],
        ['Top speed', speed(p, b.maximum)],
      ]
        .map(
          ([label, v], i) =>
            `<div class="${i === 1 && record ? 'accent' : ''}"><label>${label}</label><b>${v}</b></div>`,
        )
        .join('')}</div>
    </div>
    <div class="scroll"><table>
    <thead><tr><th>Pos</th><th>Pilot</th><th>Boat</th><th>Finish / progress</th></tr></thead>
    <tbody>${race.order
      .map(
        (o) => `<tr class="${o.player ? 'me' : ''}"><td>${o.position}</td><td>${o.name}</td>
      <td>${hulls[o.build.id].name}</td><td>${o.finish !== null ? clock(o.finish) : Math.max(0, Math.floor((o.atFlag / race.total) * 100)) + '%'}</td></tr>`,
      )
      .join('')}
    </tbody></table></div>
    <div class="actions">${btn('home', 'Marina', icon('home') + 'Marina', 'secondary plate')}${primary('restart', 'Race again', 'laps')}</div>
  </section>`
}

export function library(courses, p) {
  return `<section class="sheet librarySheet">
    ${title('All arenas')}
    <div class="scroll">${courses
      .map((c, i) => {
        const label = escapeText(c.def.name)
        return `<div class="courseRow">${btn('arena:' + i, label, `<span class="panorama env${c.def.theme}"></span><span>${label}<small>${(c.length / 1000).toFixed(2)} km</small></span>${p.venue === i ? icon('check') : ''}`, 'rowSelect')}
        ${tool('builder:' + i, 'edit', i > 1 ? 'Edit ' + label : 'Build from ' + label)}
        ${i > 1 ? tool('delete:' + i, 'bin', 'Delete ' + label) : ''}</div>`
      })
      .join('')}</div>
    ${primary('builder', 'New arena', 'plus')}
  </section>`
}
export function removeCourse(c, i) {
  return `<section class="sheet confirm">${title('Delete arena?')}<p>Delete “${escapeText(c.def.name)}” and its local records? This cannot be undone.</p>
    <div class="actions">${btn('library', 'Cancel', 'Cancel', 'secondary plate')}${primary('remove:' + i, 'Delete', 'bin')}</div></section>`
}

export function cupPicker(p, courses, order) {
  const rows = courses.map((course, i) => {
    const name = escapeText(course.def.name)
    const pos = order.indexOf(i)
    return btn(
      'round:' + i,
      name,
      `<span class="panorama env${course.def.theme}"></span>
      <span>${name}<small>${(course.length / 1000).toFixed(2)} km</small></span>
      <b>${pos < 0 ? icon('plus') : pos + 1}</b>`,
      'rowSelect',
      `aria-pressed="${pos !== -1}"`,
    )
  })
  return `<section class="sheet cupSheet">
    ${title('Race a cup')}
    <p>Choose at least two arenas in race order. Tap a numbered arena to remove it. The same pilots race every round.</p>
    <div class="scroll">${rows.join('')}</div>
    <p>${hulls[p.boat].name} · ${p.laps} ${p.laps === 1 ? 'lap' : 'laps'} per round · ${p.opponents} ${p.opponents === 1 ? 'opponent' : 'opponents'} · ${difficulties[p.difficulty]}</p>
    ${primary('startCup', 'Start cup', 'trophy', order.length < 2 ? 'disabled' : '')}
  </section>`
}

function ordinal(n) {
  return ['', '1st', '2nd', '3rd'][n] || n + 'th'
}

export function cupStandings(cup, race) {
  const place = cup.standings.findIndex((o) => o.player) + 1
  const next = cup.course
  const title = cup.done ? (place === 1 ? 'Cup champion' : ordinal(place) + ' in cup') : 'Cup standings'
  return `<section class="sheet result series">
    <div class="summaryTitle">
      <label>Round ${cup.round} / ${cup.courses.length} · ${escapeText(race.course.def.name)}</label>
      <h1>${title}</h1>
      <p>${ordinal(race.player.position)} this race · ${clock(race.elapsed)} · Fastest lap ${clock(Math.min(...race.player.lapTimes))}</p>
    </div>
    <div class="scroll">
      <table><thead><tr><th>Rank</th><th>Pilot</th><th>Boat</th><th>Finish</th><th>Points</th><th>Total</th></tr></thead>
      <tbody>${cup.standings
        .map(
          (o, i) => `<tr class="${o.player ? 'me' : ''}">
        <td>${i + 1}</td><td>${o.name}</td><td>${hulls[o.boat].name}</td>
        <td>${ordinal(o.place)}</td><td>+${o.points}</td><td>${o.total}</td></tr>`,
        )
        .join('')}</tbody>
      </table>
    </div>
    <p>${next ? 'Next · ' + escapeText(next.def.name) : 'Tied points are decided by the final race.'}</p>
    <div class="actions">${btn('home', 'Marina', icon('home') + 'Marina', 'secondary plate')}
      ${cup.done ? primary('again', 'New cup', 'trophy') : primary('next', 'Next race', 'flag')}</div>
  </section>`
}
