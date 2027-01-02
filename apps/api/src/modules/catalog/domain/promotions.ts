import type { Fils } from '@mubinflow/core'
import { applyRate } from '@mubinflow/core'

/** An offer that depends on what else is on the order. */
export interface Promotion {
  id: string
  kind: 'buy_get' | 'package' | 'coupon'
  buyItemIds: readonly string[]
  buyQty: number
  getItemIds: readonly string[]
  getQty: number
  percentOff: number
  amountOff: Fils | null
  code: string | null
  stackable: boolean
  priority: number
  /** How many more times it may be given to this order. Null: as often as it fits. */
  timesLeft: number | null
  /** Older terms of the same offer share its cap. Left out: it has only its own. */
  family?: string
}

export interface PromotionLine {
  id: string
  menuItemId: string
  /** Thousandths of a portion. Only whole portions take part. */
  qty: number
  grossFils: Fils
  /** Whether this promotion was on where and when the line was ordered. */
  onFor: (promotionId: string) => boolean
}

export interface Given {
  /** What comes off each line. */
  lines: Map<string, { amountFils: Fils; promotionIds: Set<string> }>
  times: Map<string, number>
}

const familyOf = (p: Promotion) => p.family ?? p.id

interface Unit {
  line: PromotionLine
  fils: Fils
  /** What is still to pay for it. */
  left: Fils
  /** Part of an offer that takes nothing on top, as what was bought or what was got. */
  locked: boolean
  /** Part of any offer. An offer that takes nothing on top stays away from it. */
  used: boolean
}

function unitsOf(lines: readonly PromotionLine[]): Unit[] {
  return lines.flatMap((line) => {
    if (line.qty % 1_000 !== 0 || line.qty === 0) return []
    const count = line.qty / 1_000
    const each = Math.floor(line.grossFils / count)
    return Array.from({ length: count }, (_, i) => {
      const fils = i === 0 ? line.grossFils - each * (count - 1) : each
      return { line, fils, left: fils, locked: false, used: false }
    })
  })
}

const free = (p: Promotion, u: Unit) => !u.locked && (p.stackable || !u.used) && u.line.onFor(p.id)

function give(given: Given, p: Promotion, unit: Unit, amount: Fils) {
  if (amount <= 0) return
  unit.left -= amount
  const line = given.lines.get(unit.line.id) ?? { amountFils: 0, promotionIds: new Set<string>() }
  line.amountFils += amount
  line.promotionIds.add(p.id)
  given.lines.set(unit.line.id, line)
}

function mark(p: Promotion, units: readonly Unit[]) {
  for (const u of units) {
    u.used = true
    if (!p.stackable) u.locked = true
  }
}

function buyAndGet(given: Given, p: Promotion, units: Unit[], used: Map<string, number>) {
  const taken = new Set<Unit>()
  let times = 0
  const before = used.get(familyOf(p)) ?? 0
  while (p.timesLeft === null || before + times < p.timesLeft) {
    const open = units.filter((u) => !taken.has(u) && free(p, u))
    // The dearest are the ones paid for and the cheapest the ones given, as a guest expects of "the cheapest free".
    const buy = open
      .filter((u) => p.buyItemIds.includes(u.line.menuItemId))
      .sort((a, b) => b.left - a.left)
      .slice(0, p.buyQty)
    if (buy.length < p.buyQty) break
    const get = open
      .filter((u) => !buy.includes(u) && p.getItemIds.includes(u.line.menuItemId))
      .sort((a, b) => a.left - b.left)
      .slice(0, p.getQty)
    if (get.length === 0) break
    for (const u of get) give(given, p, u, applyRate(u.left, p.percentOff))
    for (const u of [...buy, ...get]) taken.add(u)
    mark(p, [...buy, ...get])
    times += 1
  }
  if (times === 0) return
  given.times.set(p.id, times)
  used.set(familyOf(p), before + times)
}

function coupon(given: Given, p: Promotion, units: Unit[], used: Map<string, number>) {
  const open = units.filter(
    (u) =>
      free(p, u) && (p.getItemIds.length === 0 || p.getItemIds.includes(u.line.menuItemId)) && u.left > 0,
  )
  // One coupon once on an order, under whichever of its terms.
  if (open.length === 0 || p.timesLeft === 0 || used.has(familyOf(p))) return
  if (p.amountOff === null) for (const u of open) give(given, p, u, applyRate(u.left, p.percentOff))
  else {
    let rest = Math.min(
      p.amountOff,
      open.reduce((s, u) => s + u.left, 0),
    )
    for (const u of open) {
      const amount = Math.min(rest, u.left)
      give(given, p, u, amount)
      rest -= amount
    }
  }
  mark(p, open)
  given.times.set(p.id, 1)
  used.set(familyOf(p), 1)
}

/**
 * What the offers take off an order. The highest priority goes first. A dish is part of one offer only, unless
 * the offers that meet on it say another may come on top. Coupons come after the others of the same priority.
 */
export function applyPromotions(
  lines: readonly PromotionLine[],
  promotions: readonly Promotion[],
  codes: readonly string[],
): Given {
  const given: Given = { lines: new Map(), times: new Map() }
  const units = unitsOf(lines)
  const typed = new Set(codes.map((c) => c.toUpperCase()))
  const ordered = promotions
    .filter((p) => !p.code || typed.has(p.code.toUpperCase()))
    .toSorted(
      (a, b) =>
        b.priority - a.priority ||
        Number(a.kind === 'coupon') - Number(b.kind === 'coupon') ||
        a.id.localeCompare(b.id),
    )
  const used = new Map<string, number>()
  for (const p of ordered) {
    if (p.kind === 'coupon') coupon(given, p, units, used)
    else buyAndGet(given, p, units, used)
  }
  return given
}
