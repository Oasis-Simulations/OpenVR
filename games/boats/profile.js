import { colors, freshProfile, hulls, patterns, STORE, venues } from './catalog.js'
import { validateCourse } from './course.js'

const int = (n, min, max, fallback) => (Number.isInteger(n) && n >= min && n <= max ? n : fallback)
const bounded = (n, max) => (Number.isFinite(n) && n > 0 && n < max ? n : null)
export const maxCustom = 10

export function courseData(raw) {
  if (validateCourse(raw)) return null
  const { points, ramps, fuel, theme, chop, width } = raw
  return { name: raw.name.trim(), points, ramps, fuel, theme, chop, width }
}

export function parseProfile(value) {
  const p = freshProfile()
  if (!value || typeof value !== 'object') return p
  if (Array.isArray(value.courses)) p.courses = value.courses.slice(0, maxCustom).map(courseData).filter(Boolean)
  for (const [k, min, max] of [
    ['boat', 0, hulls.length - 1],
    ['venue', 0, p.courses.length + 1],
    ['difficulty', 0, 2],
    ['laps', 1, 5],
    ['opponents', 1, 11],
    ['cups', 0, 9999999],
    ['music', 0, 100],
    ['effects', 0, 100],
    ['voice', 0, 100],
    ['quality', 0, 2],
    ['assist', 0, 2],
    ['camera', 0, 2],
    ['units', 0, 1],
  ])
    p[k] = int(value[k], min, max, p[k])
  p.trophies = int(value.trophies, 0, p.cups, 0)
  for (const key of ['master', 'auto', 'motion']) if (typeof value[key] === 'boolean') p[key] = value[key]
  p.builds.forEach((b, i) => {
    const v = value.builds?.[i]
    if (!v) return
    for (const [k, max] of [
      ['paint', colors.length - 1],
      ['pattern', patterns.length - 1],
      ['number', 99],
      ['engine', 2],
      ['fins', 2],
      ['tank', 2],
    ])
      b[k] = int(v[k], 0, max, b[k])
  })
  for (const course of venues.concat(p.courses)) {
    const key = courseKey(course),
      r = value.records?.[key]
    if (!r) continue
    p.records[key] = {
      best: bounded(r.best, 86400),
      build: int(r.build, 0, 3, 0),
      wins: int(r.wins, 0, 9999999, 0),
      runs: int(r.runs, 0, 9999999, 0),
      top: bounded(r.top, 130) ?? 0,
    }
  }
  return p
}

export function courseKey(course) {
  if (venues.includes(course)) return 'arena-' + course.theme
  // Leave the display name out so a rename keeps existing times.
  const { theme, points, width, ramps, fuel, chop } = course
  return JSON.stringify([theme, points, width, ramps, fuel, chop])
}
export function record(p, race) {
  const b = race.player,
    key = courseKey(race.course.def)
  const r = (p.records[key] ??= { runs: 0, wins: 0, best: null, top: 0 })
  const best = Math.min(...b.lapTimes)
  const faster = !r.best || best < r.best
  if (faster) {
    r.best = best
    r.build = b.build.id
  }
  r.top = Math.max(r.top, b.maximum)
  r.runs++
  if (b.position === 1) r.wins++
  return faster
}
export function readProfile() {
  try {
    return parseProfile(JSON.parse(localStorage.getItem(STORE)))
  } catch {
    return freshProfile()
  }
}
export function saveProfile(p) {
  try {
    localStorage.setItem(STORE, JSON.stringify(p))
    return true
  } catch {
    return false
  }
}
