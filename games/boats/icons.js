const paths = {
  left: 'm15 5-7 7 7 7',
  right: 'm9 5 7 7-7 7',
  plus: 'M4 12h16M12 4v16',
  check: 'm4 13 5 5L20 6',
  gear: 'm10 2-.65 2.3-2.4 1.4-2.45-.4-2 3.4L4 10.6v2.8l-1.5 1.9 2 3.4 2.45-.4 2.4 1.4L10 22h4l.65-2.3 2.4-1.4 2.45.4 2-3.4-1.5-1.9v-2.8l1.5-1.9-2-3.4-2.45.4-2.4-1.4L14 2z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  sound: 'M3 9v6h4l5 4V5L7 9z M16 8a6 6 0 0 1 0 8m3.1-11a10 10 0 0 1 0 14',
  mute: 'M3 9v6h4l5 4V5L7 9z M16 9l6 6m-6 0 6-6',
  full: 'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5',
  small: 'M9 4v5H4m11-5v5h5M4 15h5v5m11-5h-5v5',
  trophy: 'M6 3h12v4c0 6-2.6 9-6 9S6 13 6 7zM6 5H2c0 4 1.5 7 5 7M18 5h4c0 4-1.5 7-5 7m-5 4v4m-4 1h8',
  laps: 'm13 2 4 4-4 4M17 6H9a7 7 0 1 0 0 14h6a7 7 0 0 0 6.5-9',
  rivals:
    'M12.5 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0 M2 20v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2M16 4a3.5 3.5 0 0 1 0 7m3 3a4 4 0 0 1 3 4v2',
  level: 'M4 19v-4h2v4zm7 0v-9h2v9zm7 0V5h2v14z',
  tune: 'm14 6.5 4 4 3.9-3.9a6.5 6.5 0 0 1-8.4 7.9l-6.4 6.4a2.9 2.9 0 0 1-4-4l6.4-6.4a6.5 6.5 0 0 1 8.4-7.9z',
  edit: 'm4 15 12-12q1-1 2 0l3 3q1 1 0 2L9 20l-6 1zm10-10 5 5M12 21h9',
  pause: 'M6 5h3v14H6zm9 0h3v14h-3z',
  play: 'M6 4v16l14-8z',
  back: 'M20 12H4m7-7-7 7 7 7',
  close: 'M5 5l14 14M5 19 19 5',
  route:
    'M7.5 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0 M21.5 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0 M7.6 17H17a2.75 2.75 0 0 0 0-5.5H7a2.75 2.75 0 0 1 0-5.5h9.4',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  fuel: 'M3 21V4h11v17M1.5 21h14M4 11h9m1 2h1q2 0 2 2v2a2 2 0 0 0 4 0V9l-3.5-4M21 9h-2.5V7',
  jump: 'm5 11 7-7 7 7M12 4v13M3 20q3-2 6 0t6 0 6 0',
  bolt: 'M13.5 1 3.6 14H11l-1.5 9 11-14H13z',
  home: 'M2 11 12 3l10 8M5 10v10h5v-6h4v6h5V10',
  bin: 'M3 6h18m-16 0 1 15h12l1-15M9 6V3h6v3m-5 4v7m4-7v7',
  undo: 'M4 5v7h7M4 12c7-10 17-6 17 1 0 5-3 7-8 7h-3',
  rotate: 'M3 9a9 5 0 1 1 3 5M3 5v5h5 M10 6v8l2-2 3 3v-3l3-1z',
  help: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 9a3 3 0 1 1 4.5 2.6Q12 12.5 12 14M12 17h.01',
  vr: 'M2 9q0-4 4-4h12q4 0 4 4v7q0 4-5 3l-3-3h-4l-3 3q-5 1-5-3zM7 12h.01M17 12h.01',
}
const flag =
  '<path d="M3 22 7 3M7 3h16l-3 13H4z" stroke-width="1.6"/><path d="m6.3 7.4 4 .1 1-4.5 4 .1-1 4.4H18l1-4.4h4l-1 4.4h-4l-1 4.3h4L20 16h-4l1-4.2h-4l-1 4.2H8l1-4.2H5zM10 7.4l-1 4.4h4l1-4.4z" fill="currentColor" fill-rule="evenodd" stroke="none"/>'
export function icon(name) {
  const fill = ['bolt', 'play', 'pause', 'tune'].includes(name) ? 'currentColor' : 'none'
  const weight = ['left', 'right', 'check'].includes(name) ? 3.2 : 2.1
  return (
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="' +
    fill +
    '" stroke="currentColor" stroke-width="' +
    weight +
    '" stroke-linecap="round" stroke-linejoin="round">' +
    (name === 'flag' ? flag : '<path d="' + paths[name] + '"/>') +
    '</svg>'
  )
}
