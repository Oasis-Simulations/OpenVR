// The ball rack's layout, shared by the rules and the scenery.
export const RACK = { half: 0.68, rail: 0.86, gauge: 0.085, tube: 0.012 }
export const RACK_SLOTS = [-0.5, -0.25, 0, 0.25, 0.5]
// A ball rests on both rails, so a smaller ball sits lower.
export const seatHeight = (r) => RACK.rail + Math.sqrt((r + RACK.tube) ** 2 - RACK.gauge ** 2)
