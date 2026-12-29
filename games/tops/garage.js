import { catalog, presets, readBuild, pieces, maxRank, upgradePrices, wrap } from './parts.js'

function integer(value, min, max, fallback) {
  return Number.isInteger(value) && value >= min && value <= max ? value : fallback
}

// A player's parts follow them between their saved tops. The opponent has a
// separate inventory so improving a part never silently buffs the CPU.
function inventory(save, side) {
  return {
    slot: integer(save?.slot, 0, presets.length - 1, side),
    kits: presets.map((kit, i) => readBuild(save?.kits?.[i], kit)),
    ranks: Object.fromEntries(
      pieces.map((key) => [key, catalog[key].map((_, i) => integer(save?.ranks?.[key]?.[i], 1, maxRank, 1))]),
    ),
  }
}

function equipped(kit, ranks) {
  return { ...kit, levels: Object.fromEntries(pieces.map((key) => [key, ranks[key][kit[key]]])) }
}

export class Garage {
  constructor(save) {
    this.credits = integer(save?.credits, 0, Number.MAX_SAFE_INTEGER, 360)
    this.players = [0, 1].map((i) => inventory(save?.players?.[i], i))
    this.records = {
      bestRPM: integer(save?.records?.bestRPM, 0, 20000, 0),
      bestTime: integer(save?.records?.bestTime, 0, 120000, 0),
      rounds: integer(save?.records?.rounds, 0, Number.MAX_SAFE_INTEGER, 0),
    }
    this.draft = null
  }

  snapshot() {
    return { credits: this.credits, players: this.players, records: this.records }
  }

  savedBuild(side) {
    const player = this.players[side]
    return equipped(player.kits[player.slot], player.ranks)
  }
  build(side) {
    if (this.draft?.side === side) return equipped(this.draft.kit, this.draft.ranks)
    return this.savedBuild(side)
  }

  cycle(side, delta) {
    const player = this.players[side]
    player.slot = wrap(player.slot + delta, presets.length)
  }

  // All workbench actions, including upgrade spending, are provisional
  // until Equip. Closing or resetting the bench never loses credits.
  edit(side, part = 'core') {
    const player = this.players[side]
    this.draft = {
      side,
      part,
      kit: { ...player.kits[player.slot] },
      ranks: structuredClone(player.ranks),
      cost: 0,
      spread: true,
    }
  }

  set(key, index) {
    if (this.draft && catalog[key]?.[index]) this.draft.kit[key] = index
  }

  reset() {
    const { side, part } = this.draft
    this.edit(side, part)
    this.draft.kit = { ...presets[this.players[side].slot] }
  }

  get price() {
    const { part, ranks, kit } = this.draft
    if (!ranks[part]) return 0
    return upgradePrices[ranks[part][kit[part]] - 1] ?? 0
  }

  upgrade() {
    const { part, ranks, kit, cost } = this.draft
    const price = this.price
    if (price === 0 || price + cost > this.credits) return false
    this.draft.cost += price
    ranks[part][kit[part]]++
    return true
  }

  equip() {
    const { side, kit, ranks, cost } = this.draft
    const player = this.players[side]
    player.kits[player.slot] = kit
    player.ranks = ranks
    this.credits -= cost
    this.draft = null
  }
}
