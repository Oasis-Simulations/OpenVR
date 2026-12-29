const symbols = {
  left: '<path d="m15 5-7 7 7 7" stroke-width="3"/>',
  right: '<path d="m9 5 7 7-7 7" stroke-width="3"/>',
  down: '<path d="m5 9 7 7 7-7" stroke-width="2.6"/>',
  forward: '<path d="m4 5 7 7-7 7m9-14 7 7-7 7" stroke-width="3"/>',
  back: '<path d="M20 12H4m7-7-7 7 7 7"/>',
  x: '<path d="m5 5 14 14M5 19 19 5"/>',
  check: '<path d="m4 12 5 5L20 6" stroke-width="3"/>',
  vr: '<path d="M3 7c1-3 17-3 18 0l1 9c0 3-6 4-8 1q-2-3-4 0c-2 3-8 2-8-1z"/><circle cx="7.5" cy="12" r="1.5"/><circle cx="16.5" cy="12" r="1.5"/>',
  help: '<path d="M7.5 8a4.55 4.55 0 1 1 6.3 4.2c-1.5.6-1.8 1.4-1.8 2.8" stroke-width="2.7"/><circle cx="12" cy="20" r=".8" fill="currentColor"/>',
  sound:
    '<path d="M3 9v6h4l5 4V5L7 9z" fill="currentColor"/><path d="M16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
  mute: '<path d="M3 9v6h4l5 4V5L7 9z" fill="currentColor"/><path d="m16 9 6 6m-6 0 6-6"/>',
  fullscreen: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5" stroke-width="2.4"/>',
  shrink: '<path d="M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5"/>',
  wrench:
    '<path d="M20.3 10a5.5 5.5 0 0 1-6.2 1.8l-8.2 8.1a2 2 0 0 1-2.8-2.8l8.1-8.2a5.5 5.5 0 0 1 7.1-6.5L15 6l.4 2.6L18 9l3.6-3.4a5.5 5.5 0 0 1-1.3 4.4Z" fill="currentColor" stroke-width="1.15"/>',
  cpu: '<path d="m3 3 4 1 12 12-3 3L4 7zm13 12-3 3m5-5-5 5m5 0 3 3m-11-6-3 4-3-3 4-4m5-4 4-4 4-1-1 4-4 4M6 18l-3 3m3-8 5 5"/>',
  local:
    '<circle cx="9" cy="7" r="3.4"/><path d="M2 20v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2zm14-16a3.6 3.6 0 0 1 0 7m2 3a5 5 0 0 1 4 5v1"/>',
  solo: '<ellipse cx="12" cy="9" rx="9.7" ry="4"/><path d="m4 11 5 6h6l5-6M12 17v4M10 9h4"/>',
  pause: '<path d="M8 5v14m8-14v14" stroke-width="4"/>',
  workshop: '<path d="m2 8 10-5 10 5v13H2zM6 21V10h12v11M6 14h12m-12 3h12"/>',
  expand: '<path d="m2 16 10 5 10-5M2 12l10 5 10-5M2 8l10 5 10-5-10-5z"/>',
  rotate: '<path d="M5 9h6V3M5 9a8 8 0 1 1-1 6"/>',
  power: '<path d="M14 2 3 14h8l-1 8 11-12h-8z" fill="currentColor" stroke-width="1.4"/>',
  coin: '<path d="m12 2 9 5v10l-9 5-9-5V7Z" fill="#f1ac12" stroke="#ffdd65"/><path d="m14 6-6 7h4l-1 5 5-7h-4z" stroke="none" fill="#fff8bd"/>',
  up: '<path d="m5 12 7-7 7 7m-14 7 7-7 7 7" stroke-width="2.5"/>',
  play: '<path d="m6 4 13 8-13 8z" fill="currentColor"/>',
}
export const icon = (name) =>
  '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="2" aria-hidden="true">' +
  symbols[name] +
  '</svg>'
