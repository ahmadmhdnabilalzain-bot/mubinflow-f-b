import { allocate, type Fils, roundDiv, splitEqually } from '@mubinflow/core'

/** What one order line, or a part of it, costs. gross = lineDiscount + orderDiscount + amount. */
export interface Share {
  lineId: string
  /** Thousandths of a portion. A dish shared between two checks gives 500 to each. */
  qty: number
  grossFils: Fils
  discountFils: Fils
  orderDiscountFils: Fils
  amountFils: Fils
}

export interface DiscountRule {
  /** Null: on the whole order. */
  lineId: string | null
  kind: 'percent' | 'amount' | 'free'
  value: number
}

export interface PricedLine {
  id: string
  qty: number
  grossFils: Fils
  /** The dish takes no discounts. Only giving it away altogether still can. */
  noDiscounts?: boolean
}

const rate = (amount: Fils, bp: number) => Number(roundDiv(BigInt(amount) * BigInt(bp), 10_000n))
const sum = (values: readonly number[]) => values.reduce((s, v) => s + v, 0)

export function lineDiscount(gross: Fils, rule: DiscountRule | undefined): Fils {
  if (!rule) return 0
  if (rule.kind === 'free') return gross
  if (rule.kind === 'percent') return rate(gross, Math.min(rule.value, 10_000))
  return Math.min(rule.value, gross)
}

/**
 * Prices what is not yet fixed on a check. `taken` is what split and paid checks already carry: it never moves,
 * so the parts always add up to the order however it was split.
 */
export function openShares(
  lines: readonly PricedLine[],
  discounts: readonly DiscountRule[],
  taken: readonly Share[] = [],
): Share[] {
  const left = lines.map((line) => {
    const rule = discounts.find((d) => d.lineId === line.id)
    const own = line.noDiscounts && rule?.kind !== 'free' ? 0 : lineDiscount(line.grossFils, rule)
    const before = taken.filter((t) => t.lineId === line.id)
    const grossFils = line.grossFils - sum(before.map((t) => t.grossFils))
    const discountFils = own - sum(before.map((t) => t.discountFils))
    return {
      lineId: line.id,
      qty: line.qty - sum(before.map((t) => t.qty)),
      grossFils,
      discountFils,
      after: Math.max(0, grossFils - discountFils),
      spared: !!line.noDiscounts,
    }
  })
  const whole = discounts.find((d) => d.lineId === null)
  // A discount on the whole order passes over the dishes that take none.
  const afters = left.map((l) => (l.spared && whole?.kind !== 'free' ? 0 : l.after))
  let onOrder = afters.map(() => 0)
  if (whole?.kind === 'percent') onOrder = afters.map((a) => rate(a, Math.min(whole.value, 10_000)))
  else if (whole?.kind === 'free') onOrder = afters
  else if (whole && left.length > 0) {
    const used = sum(taken.map((t) => t.orderDiscountFils))
    onOrder = allocate(Math.max(0, Math.min(whole.value - used, sum(afters))), afters)
  }
  return left
    .map(({ after, spared: _, ...l }, i) => {
      const orderDiscountFils = onOrder[i] ?? 0
      return { ...l, orderDiscountFils, amountFils: after - orderDiscountFils }
    })
    .filter((l) => l.qty > 0 || l.grossFils > 0)
}

/** Cuts one share into parts by weight. Every field adds up to what was there. */
export function divide(share: Share, weights: readonly number[]): Share[] {
  const amounts = allocate(share.amountFils, weights)
  const own = allocate(share.discountFils, weights)
  const onOrder = allocate(share.orderDiscountFils, weights)
  const qty = allocate(share.qty, weights)
  return weights.map((_, i) => ({
    lineId: share.lineId,
    qty: qty[i] ?? 0,
    discountFils: own[i] ?? 0,
    orderDiscountFils: onOrder[i] ?? 0,
    amountFils: amounts[i] ?? 0,
    grossFils: (amounts[i] ?? 0) + (own[i] ?? 0) + (onOrder[i] ?? 0),
  }))
}

const notEmpty = (s: Share) => s.qty > 0 || s.grossFils > 0

/**
 * Splits shares so that each check gets the wanted amount exactly. Every check takes part of every line, in
 * proportion to what it still has to receive.
 */
export function splitByAmounts(shares: readonly Share[], amounts: readonly Fils[]): Share[][] {
  const total = sum(shares.map((s) => s.amountFils))
  if (sum(amounts) !== total) throw new RangeError('The amounts must add up to what is open')
  const need = [...amounts]
  const checks: Share[][] = amounts.map(() => [])
  for (const share of shares) {
    const parts = divide(share, sum(need) > 0 ? need : need.map(() => 1))
    parts.forEach((part, i) => {
      need[i] = (need[i] ?? 0) - part.amountFils
      if (notEmpty(part)) checks[i]?.push(part)
    })
  }
  return checks
}

export function splitEvenly(shares: readonly Share[], ways: number): Share[][] {
  return splitByAmounts(shares, splitEqually(sum(shares.map((s) => s.amountFils)), ways))
}

/** Lines per check. A line named on several checks is shared equally between them. */
export function splitByLines(shares: readonly Share[], checks: readonly (readonly string[])[]): Share[][] {
  const result: Share[][] = checks.map(() => [])
  for (const share of shares) {
    const holders = checks.flatMap((ids, i) => (ids.includes(share.lineId) ? [i] : []))
    if (holders.length === 0) continue
    divide(
      share,
      holders.map(() => 1),
    ).forEach((part, n) => {
      result[holders[n] ?? 0]?.push(part)
    })
  }
  return result
}

/** One check per seat. What has no seat is shared by all of them. */
export function splitBySeat(shares: readonly Share[], seatOf: ReadonlyMap<string, number | null>): Share[][] {
  const seats = [...new Set(shares.flatMap((s) => seatOf.get(s.lineId) ?? []))].sort((a, b) => a - b)
  if (seats.length === 0) return []
  return splitByLines(
    shares,
    seats.map((seat) => shares.filter((s) => (seatOf.get(s.lineId) ?? seat) === seat).map((s) => s.lineId)),
  )
}
