// A cup keeps the same pilots and equipment across the selected courses.
// Boat IDs follow the grid, even when a different pilot wins each heat.
export const scores = [25, 18, 15, 12, 10, 8, 6, 5, 4, 3, 2, 1]

export class Cup {
  constructor(courses, seed) {
    this.courses = courses
    this.seed = seed
    this.standings = []
    this.round = 0
  }
  get course() {
    return this.courses[this.round]
  }
  get done() {
    return this.round === this.courses.length
  }
  finish(race) {
    if (!race.done || race.course !== this.course) return
    this.standings = race.order.map((b) => {
      const prev = this.standings.find((o) => o.id === b.id)
      const points = scores[b.position - 1]
      return {
        id: b.id,
        player: b.player,
        boat: b.build.id,
        name: b.name,
        place: b.position,
        points,
        total: (prev?.total ?? 0) + points,
      }
    })
    // The last race breaks a tie on total points.
    this.standings.sort((a, b) => b.total - a.total || a.place - b.place)
    this.round++
  }
}
