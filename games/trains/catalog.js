// Fleet data. Names and liveries are original. `based` records the real type
// that supplied each machine's dimensions and performance.
// Mass in tonnes, power in kW at the rail, force in kN, speeds in km/h.

const paint = (name, body, roof, band, line, pattern, under = '#17191b') => ({ name, body, roof, band, line, pattern, under })

export const PATTERNS = [
  ['swoosh', 'Sweep'],
  ['bands', 'Bands'],
  ['nose', 'Warning nose'],
  ['pinstripe', 'Pinstripe'],
  ['split', 'Two-tone'],
  ['plain', 'Plain'],
]
export const COLORS = [
  '#f2f1ec', '#b9bec2', '#5b636a', '#1d2125', '#7d1220', '#c3261f', '#e2571e', '#f2a516', '#f5d327', '#7c9b3c',
  '#1f5b36', '#0f3d33', '#157a84', '#2f86c7', '#1c3f8f', '#141f42', '#5a2a6e', '#d6a77a', '#6b4326', '#ebdcb9',
]
export const HORNS = [
  ['k5', 'Five-chime air horn'],
  ['p3', 'Three-chime air horn'],
  ['euro', 'Two-tone horn'],
  ['whistle', 'Steam chime whistle'],
  ['peep', 'High steam whistle'],
  ['music', 'Electronic chime'],
]

export const CARS = {
  venture: { name: 'Corridor coach', kind: 'coach', length: 25.9, mass: 49, seats: 64, style: 'modern' },
  fluted: { name: 'Stainless streamliner', kind: 'coach', length: 25.9, mass: 58, seats: 52, style: 'fluted' },
  dome: { name: 'Vista dome', kind: 'coach', length: 25.9, mass: 64, seats: 46, style: 'dome' },
  mark3: { name: 'InterCity coach', kind: 'coach', length: 23, mass: 34, seats: 74, style: 'mark3' },
  teak: { name: 'Varnished teak coach', kind: 'coach', length: 18.6, mass: 34, seats: 64, style: 'teak' },
  compartment: { name: 'Suburban coach', kind: 'coach', length: 16.4, mass: 28, seats: 80, style: 'heritage' },
  boxcar: { name: 'Boxcar', kind: 'freight', length: 17.4, mass: 95 },
  hopper: { name: 'Covered hopper', kind: 'freight', length: 18.2, mass: 118 },
  gondola: { name: 'Coal gondola', kind: 'freight', length: 16.2, mass: 125 },
  tank: { name: 'Tank car', kind: 'freight', length: 17.9, mass: 116 },
  well: { name: 'Double-stack well car', kind: 'freight', length: 21.6, mass: 92 },
  flat: { name: 'Timber flat', kind: 'freight', length: 19.4, mass: 96 },
  caboose: { name: 'Caboose', kind: 'freight', length: 11.2, mass: 27 },
}

export const TRAINS = [
  {
    id: 'coastliner', name: 'Coastliner 44', based: 'Siemens Charger SC-44', year: 2017, type: 'Diesel-electric', region: 'United States',
    blurb: 'Quick, clean and quiet. A modern desk, four thousand horses and a top speed of 125 mph.',
    traction: 'diesel', mass: 122, power: 2980, force: 290, vmax: 201, dynamic: 160, brake: 1.05, units: 'mph', notches: 8, computer: true,
    body: { shape: 'charger', length: 21.8, width: 2.98, height: 3.84, bogies: [-6.55, 6.55], wheel: 0.51, axles: [-1.35, 1.35] },
    cab: { style: 'desk', side: 1, z: -7.5, floor: 1.55 },
    horn: 'k5', bell: true, cars: ['venture', 'fluted', 'dome'], consist: ['venture', 5],
    liveries: [
      paint('Sunburst', '#f0f0ea', '#e3e4df', '#f5b81c', '#f6d34a', 'swoosh', '#3b4147'),
      paint('Pacific', '#e8ecee', '#1d3f78', '#1f5fae', '#58b6d8', 'swoosh', '#20262d'),
      paint('Night Mail', '#1c2330', '#141922', '#c3261f', '#f2f1ec', 'bands'),
    ],
  },
  {
    id: 'evolution', name: 'Evolution 4400', based: 'GE ES44AC', year: 2005, type: 'Diesel-electric', region: 'United States',
    blurb: 'Six AC motors and 196 tonnes on the rail. Built to lift coal over mountains at walking pace.',
    traction: 'diesel', mass: 196, power: 3000, force: 800, vmax: 121, dynamic: 520, brake: 0.62, units: 'mph', notches: 8, computer: true,
    body: { shape: 'hood', wide: true, length: 22.3, width: 3.12, height: 4.7, bogies: [-6.9, 6.9], wheel: 0.53, axles: [-1.95, 0, 1.95] },
    cab: { style: 'stand', wide: true, side: 1, z: -6.9, floor: 1.95 },
    horn: 'k5', bell: true, cars: ['well', 'gondola', 'hopper', 'tank', 'boxcar', 'flat', 'caboose'], consist: ['well', 14], freight: true,
    liveries: [
      paint('Prairie Orange', '#d8541b', '#1b1d1f', '#1b1d1f', '#f2c12e', 'bands'),
      paint('Granite Blue', '#1d4a8c', '#16191d', '#f2c12e', '#f2f1ec', 'nose'),
      paint('Armour Yellow', '#eab22c', '#8c9296', '#c3261f', '#8c9296', 'split'),
    ],
  },
  {
    id: 'sd40', name: 'Forty Dash Two', based: 'EMD SD40-2', year: 1972, type: 'Diesel-electric', region: 'United States',
    blurb: 'Sixteen turbocharged cylinders and a desk full of real levers. The locomotive everyone can hear in their sleep.',
    traction: 'diesel', mass: 167, power: 2100, force: 410, vmax: 113, dynamic: 270, brake: 0.62, units: 'mph', notches: 8,
    body: { shape: 'hood', length: 20.98, width: 3.05, height: 4.6, bogies: [-6.65, 6.65], wheel: 0.51, axles: [-1.95, 0, 1.75] },
    cab: { style: 'stand', side: 1, z: -4.75, floor: 2.0 },
    horn: 'p3', bell: true, cars: ['boxcar', 'gondola', 'hopper', 'tank', 'flat', 'well', 'caboose'], consist: ['boxcar', 10], freight: true, mixed: true,
    liveries: [
      paint('Cascade Green', '#1e6a3c', '#141617', '#141617', '#f2f1ec', 'split'),
      paint('Tuscan', '#6a1a1d', '#1b1c1d', '#f2a516', '#f2a516', 'pinstripe'),
      paint('High Iron Black', '#1d2023', '#141617', '#f2f1ec', '#f2f1ec', 'nose'),
    ],
  },
  {
    id: 'comet', name: 'Silver Comet', based: 'EMD F7A', year: 1949, type: 'Diesel-electric', region: 'United States',
    blurb: 'The bulldog nose that sold America on diesels, with a matching string of stainless cars.',
    traction: 'diesel', mass: 105, power: 1050, force: 250, vmax: 164, dynamic: 0, brake: 0.95, units: 'mph', notches: 8,
    body: { shape: 'bulldog', length: 15.4, width: 3.02, height: 4.45, bogies: [-4.6, 4.6], wheel: 0.51, axles: [-1.37, 1.37] },
    cab: { style: 'stand', streamliner: true, side: 1, z: -4.55, floor: 2.05 },
    horn: 'p3', bell: true, cars: ['fluted', 'dome', 'venture'], consist: ['fluted', 5], units2: true,
    liveries: [
      paint('War Bonnet', '#c5c9cb', '#a9aeb1', '#b3201d', '#f2c12e', 'bonnet', '#8d9396'),
      paint('Daylight', '#c8431d', '#17191b', '#d9281c', '#e9e2d0', 'bands'),
      paint('Royal Blue', '#1c3264', '#8b9196', '#8b9196', '#f2c12e', 'bands'),
    ],
  },
  {
    id: 'northumbrian', name: 'Northumbrian', based: 'LNER Class A3 4-6-2', year: 1928, type: 'Express steam', region: 'United Kingdom',
    blurb: 'Three cylinders, 80-inch drivers and a corridor of varnished teak. Mind the water glass.',
    traction: 'steam', mass: 157, power: 1500, force: 146, vmax: 161, dynamic: 0, brake: 0.85, units: 'mph', notches: 0, boiler: 220,
    body: { shape: 'steam', plan: 'pacific', length: 14.2, tender: 7.7, width: 2.7, height: 3.99, wheel: 1.016 },
    cab: { style: 'footplate', side: -1, z: 5.85, floor: 1.5 },
    horn: 'whistle', cars: ['teak', 'compartment', 'mark3'], consist: ['teak', 7],
    liveries: [
      paint('Apple Green', '#3a6428', '#141617', '#15181a', '#f2f1ec', 'lined'),
      paint('Garter Blue', '#1b3f6c', '#141617', '#15181a', '#c3261f', 'lined'),
      paint('Brunswick Green', '#15352a', '#141617', '#15181a', '#e2811e', 'lined'),
    ],
  },
  {
    id: 'colossus', name: 'Colossus', based: 'Union Pacific 4-8-8-4', year: 1941, type: 'Articulated steam', region: 'United States',
    blurb: 'Two engines under one boiler, 40 metres long with its tender. It does not so much depart as relocate.',
    traction: 'steam', mass: 548, power: 4600, force: 602, vmax: 129, dynamic: 0, brake: 0.6, units: 'mph', notches: 0, boiler: 300,
    body: { shape: 'steam', plan: 'mallet', length: 26.2, tender: 14.6, width: 3.3, height: 4.94, wheel: 0.864 },
    cab: { style: 'footplate', side: 1, z: 11.75, floor: 2.3, big: true },
    horn: 'whistle', bell: true, cars: ['boxcar', 'gondola', 'tank', 'hopper', 'flat', 'caboose', 'fluted'], consist: ['boxcar', 14], freight: true, mixed: true,
    liveries: [
      paint('Graphite', '#1b1d1f', '#141516', '#5b636a', '#d8d9d6', 'lined'),
      paint('Greyhound', '#5b636a', '#2a2e31', '#1b1d1f', '#f2c12e', 'lined'),
      paint('Oxide', '#4a2019', '#141516', '#1b1d1f', '#ebdcb9', 'lined'),
    ],
  },
  {
    id: 'terrier', name: 'Little Marlow', based: 'LMS Fowler 3F 0-6-0T', year: 1924, type: 'Tank engine', region: 'United Kingdom',
    blurb: 'Fifty tonnes of enthusiasm. A forgiving first steam engine with a short branch train.',
    traction: 'steam', mass: 50, power: 420, force: 93, vmax: 89, dynamic: 0, brake: 0.8, units: 'mph', notches: 0, boiler: 160,
    body: { shape: 'steam', plan: 'tank', length: 9.55, width: 2.55, height: 3.75, wheel: 0.7 },
    cab: { style: 'footplate', side: -1, z: 2.65, floor: 1.38, small: true },
    horn: 'peep', cars: ['compartment', 'teak'], consist: ['compartment', 3],
    liveries: [
      paint('Crimson Lake', '#5e131b', '#141617', '#15181a', '#f2c12e', 'lined'),
      paint('Works Black', '#1a1c1e', '#141617', '#15181a', '#c3261f', 'lined'),
      paint('Branch Blue', '#1e4a78', '#141617', '#15181a', '#f2f1ec', 'lined'),
    ],
  },
  {
    id: 'intercity', name: 'InterCity Arrow', based: 'British Rail Class 43 HST', year: 1976, type: 'Diesel-electric', region: 'United Kingdom',
    blurb: 'A Valenta scream, a wedge nose and 125 mph since 1976. Still the world’s quickest diesel shape.',
    traction: 'diesel', mass: 70, power: 1320, force: 80, vmax: 201, dynamic: 0, brake: 1.0, units: 'mph', notches: 5, both: true, computer: false,
    body: { shape: 'wedge', length: 17.8, width: 2.74, height: 3.9, bogies: [-5.15, 5.15], wheel: 0.51, axles: [-1.3, 1.3] },
    cab: { style: 'eurodesk', center: true, side: -1, z: -5.6, floor: 1.35, dark: true },
    horn: 'euro', cars: ['mark3', 'teak'], consist: ['mark3', 7],
    liveries: [
      paint('Rail Blue', '#1f5f96', '#7d868c', '#f3c613', '#e9e7df', 'split', '#24282b'),
      paint('Executive', '#e4dcc9', '#474c51', '#3b4045', '#c3261f', 'bands', '#24282b'),
      paint('Western Green', '#0f3d33', '#0b2b25', '#0f3d33', '#d6a77a', 'pinstripe', '#1a1d1f'),
    ],
  },
  {
    id: 'hayabusa', name: 'Shirasagi 700', based: 'JR Central N700S', year: 2020, type: 'High-speed electric', region: 'Japan',
    blurb: 'Every axle powered and a nose shaped by tunnel booms. Arrive to the second.',
    traction: 'electric', mass: 44, power: 8540, force: 260, vmax: 300, dynamic: 240, brake: 1.15, units: 'km/h', notches: 13, unitTrain: true, both: true, computer: true,
    body: { shape: 'duckbill', length: 27.35, width: 3.36, height: 3.6, bogies: [-7.2, 8.9], wheel: 0.43, axles: [-1.25, 1.25] },
    cab: { style: 'bullet', center: true, z: -4.7, floor: 1.72, low: true },
    horn: 'music', cars: ['bullet'], consist: ['bullet', 7],
    liveries: [
      paint('Heron White', '#f4f5f4', '#e9ebea', '#1a3f94', '#1a3f94', 'bands', '#c9cdcf'),
      paint('Evergreen', '#e9eceb', '#14694f', '#14694f', '#d8638d', 'split', '#c9cdcf'),
      paint('Doctor', '#f3c81f', '#e8bd18', '#1a3f94', '#1a3f94', 'bands', '#c9a61e'),
    ],
  },
  {
    id: 'velaro', name: 'Weissblitz', based: 'Siemens Velaro / ICE 3', year: 2000, type: 'High-speed electric', region: 'Germany',
    blurb: 'Glass, white paint and one red line. Eight cars of quiet at 320 km/h.',
    traction: 'electric', mass: 52, power: 8000, force: 300, vmax: 320, dynamic: 270, brake: 1.1, units: 'km/h', notches: 10, unitTrain: true, both: true, computer: true,
    body: { shape: 'ogive', length: 25.7, width: 2.95, height: 3.89, bogies: [-7.6, 8.7], wheel: 0.46, axles: [-1.25, 1.25] },
    cab: { style: 'bullet', center: true, z: -7.3, floor: 1.4 },
    horn: 'euro', cars: ['velaro'], consist: ['velaro', 6],
    liveries: [
      paint('Traffic White', '#eceeed', '#d5d8d8', '#c3261f', '#c3261f', 'pinstripe', '#a9afb2'),
      paint('Azure', '#dfe3e5', '#c4cacd', '#1f5fae', '#7d1220', 'swoosh', '#5b636a'),
      paint('Champagne', '#c9b48e', '#4b4f52', '#6b1520', '#6b1520', 'bands', '#3b4147'),
    ],
  },
  {
    id: 'taurus', name: 'Taurus 6400', based: 'Siemens ES64U2 / Vectron', year: 2010, type: 'Electric locomotive', region: 'Austria',
    blurb: 'Sings a scale as it pulls away. Equally at home on a night express or 1,600 tonnes of containers.',
    traction: 'electric', mass: 88, power: 6400, force: 304, vmax: 230, dynamic: 240, brake: 1.0, units: 'km/h', notches: 0, computer: true, musical: true,
    body: { shape: 'euro', length: 19.3, width: 3.0, height: 4.1, bogies: [-4.95, 4.95], wheel: 0.575, axles: [-1.5, 1.5] },
    cab: { style: 'eurodesk', side: 1, z: -7.35, floor: 1.42 },
    horn: 'euro', cars: ['mark3', 'venture', 'well', 'tank'], consist: ['mark3', 6],
    liveries: [
      paint('Alpine Red', '#c1201c', '#5b636a', '#c1201c', '#f2f1ec', 'plain', '#3b4147'),
      paint('Nightjet', '#141f42', '#10172e', '#7d1220', '#f2f1ec', 'swoosh', '#20262d'),
      paint('Lineas', '#b9bec2', '#5b636a', '#7c9b3c', '#1d2125', 'swoosh', '#20262d'),
    ],
  },
  {
    id: 'metro', name: 'Crosstown', based: 'Kawasaki R160 / commuter EMU', year: 2008, type: 'Electric multiple unit', region: 'United States',
    blurb: 'Stainless, brisk and always about to leave. Short platforms, sharp stops, crowded doors.',
    traction: 'electric', mass: 39, power: 2400, force: 270, vmax: 129, dynamic: 210, brake: 1.25, units: 'mph', notches: 4, unitTrain: true, both: true, computer: true,
    body: { shape: 'box', length: 18.4, width: 2.98, height: 3.7, bogies: [-6.1, 6.1], wheel: 0.43, axles: [-1.05, 1.05] },
    cab: { style: 'metro', side: 1, z: -7.8, floor: 1.15 },
    horn: 'p3', cars: ['metro'], consist: ['metro', 5],
    liveries: [
      paint('Stainless', '#b7bcbf', '#8c9296', '#1c3f8f', '#1c3f8f', 'bands', '#24282b'),
      paint('Redbird', '#8a1c1c', '#6d7377', '#8a1c1c', '#f2f1ec', 'plain', '#24282b'),
      paint('Harbor', '#dfe3e5', '#157a84', '#157a84', '#f5d327', 'split', '#24282b'),
    ],
  },
]
Object.assign(CARS, {
  bullet: { name: 'Bullet train car', kind: 'coach', length: 25, mass: 41, seats: 90, style: 'bullet' },
  velaro: { name: 'High-speed coach', kind: 'coach', length: 24.8, mass: 50, seats: 66, style: 'velaro' },
  metro: { name: 'Metro car', kind: 'coach', length: 18.4, mass: 38, seats: 42, style: 'metro' },
})
export const FREIGHT_MIX = ['boxcar', 'tank', 'hopper', 'gondola', 'flat', 'boxcar', 'tank', 'hopper']
export const trainById = (id) => TRAINS.find((t) => t.id === id) ?? TRAINS[0]

export const HOURS = [
  { id: 'dawn', name: 'Dawn', clock: 6.3 },
  { id: 'day', name: 'Midday', clock: 12.2 },
  { id: 'gold', name: 'Golden hour', clock: 18.6 },
  { id: 'night', name: 'Night', clock: 22.4 },
]
export const WEATHERS = [
  { id: 'clear', name: 'Clear', grip: 1 },
  { id: 'cloud', name: 'Fair clouds', grip: 1 },
  { id: 'rain', name: 'Rain', grip: 0.62 },
  { id: 'fog', name: 'Fog', grip: 0.85 },
  { id: 'snow', name: 'Snow', grip: 0.55 },
]

/** Builds the list of vehicles behind (and including) the lead unit. */
export function makeConsist(train, setup) {
  const [type, count] = [setup?.car ?? train.consist[0], setup?.count ?? train.consist[1]]
  const cars = [{ lead: true, train, length: train.body.length, mass: train.mass }]
  if (train.body.tender) cars.push({ tender: true, train, length: train.body.tender, mass: 0 })
  for (let i = 0; i < count; i++) {
    let id = type
    if (setup?.car === 'mixed' || (!setup?.car && train.mixed)) id = FREIGHT_MIX[(i * 5 + (i >> 2)) % FREIGHT_MIX.length]
    if (i === count - 1 && train.freight && train.region === 'United States' && train.year < 1980 && id !== 'fluted') id = 'caboose'
    cars.push({ id, ...CARS[id], index: i })
  }
  if (train.both) cars.push({ tail: true, train, length: train.body.length, mass: train.mass })
  let at = 0
  for (const c of cars) {
    c.offset = at + c.length / 2
    at += c.length + (c.lead && train.body.tender ? 0.12 : train.unitTrain ? 0.7 : 1.05)
  }
  return cars
}

export const STORE = 'openvr-mainline-1'
export const DEFAULTS = {
  train: 'coastliner', route: 'coast', hour: 'day', weather: 'cloud', mode: 'service', leg: 0,
  builds: {},
  settings: { quality: 'auto', volume: 0.8, hints: true, assist: true, safety: true, fireman: true, hud: true, shake: true, snap: true, traffic: true },
  records: {}, distance: 0, runs: 0,
}
export function buildFor(profile, train) {
  return { livery: 0, body: null, roof: null, band: null, line: null, pattern: null, number: 0, name: '', wear: 0.25, horn: train.horn, car: train.mixed ? 'mixed' : train.consist[0], count: train.consist[1], ...profile.builds[train.id] }
}
export function liveryFor(train, build) {
  const base = train.liveries[build.livery] ?? train.liveries[0]
  const out = { ...base }
  for (const k of ['body', 'roof', 'band', 'line', 'pattern']) if (build[k]) out[k] = build[k]
  out.number = build.number || 100 + TRAINS.indexOf(train) * 137
  out.title = build.name || 'MAINLINE'
  out.wear = build.wear
  return out
}
