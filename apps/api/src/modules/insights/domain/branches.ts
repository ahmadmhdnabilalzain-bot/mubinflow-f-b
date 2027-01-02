/**
 * Why one branch does worse than another, in money a day. Days a branch did not trade are left out, so a branch that
 * opens six days is not called weak for it.
 */

export interface BranchFigures {
  branchId: string
  tradingDays: number
  bills: number
  netFils: number
  /** Null when ingredient costs may not be seen or are not known. */
  costFils: number | null
  discountFils: number
  voidFils: number
}

export type Cause = 'orders' | 'bill' | 'food_cost' | 'discounts' | 'voids'

export interface BranchComparison extends BranchFigures {
  salesPerDayFils: number
  billsPerDay: number
  averageBillFils: number
  foodCostBp: number | null
  /** Behind the leader in sales a day. Zero for the leader. */
  gapFils: number
  /** What the branch is worse at, the costliest first. `orders` and `bill` add up to the gap. */
  causes: { cause: Cause; filsPerDay: number }[]
}

export const NEEDED_DAYS = 7
/** Under a dirham a day is no cause of anything. */
const NOTICEABLE_FILS = 100

const share = (part: number, whole: number) => (whole > 0 ? part / whole : 0)

export function compareBranches(all: readonly BranchFigures[]): {
  leaderId: string | null
  branches: BranchComparison[]
} {
  const measured = all.map((b) => ({
    ...b,
    salesPerDayFils: Math.round(share(b.netFils, b.tradingDays)),
    billsPerDay: Math.round(share(b.bills, b.tradingDays) * 10) / 10,
    averageBillFils: Math.round(share(b.netFils, b.bills)),
    foodCostBp: b.costFils === null ? null : Math.round(share(b.costFils, b.netFils) * 10_000),
  }))
  const judged = measured.filter((b) => b.tradingDays >= NEEDED_DAYS)
  const leader =
    judged.length < 2 ? undefined : judged.toSorted((a, b) => b.salesPerDayFils - a.salesPerDayFils)[0]
  const branches = measured.map((b) => {
    if (!leader || b === leader || b.tradingDays < NEEDED_DAYS) return { ...b, gapFils: 0, causes: [] }
    const gapFils = leader.salesPerDayFils - b.salesPerDayFils
    const mine = share(b.bills, b.tradingDays)
    // Split so that the two parts always add up to the gap.
    const fromOrders = Math.round(
      (share(leader.bills, leader.tradingDays) - mine) * share(leader.netFils, leader.bills),
    )
    // A rate that is worse than the leader's, as money on this branch's own sales.
    const excess = (ofMine: number, ofLeader: number) =>
      Math.round((share(ofMine, b.netFils) - share(ofLeader, leader.netFils)) * b.salesPerDayFils)
    const found: { cause: Cause; filsPerDay: number }[] = [
      { cause: 'orders', filsPerDay: fromOrders },
      { cause: 'bill', filsPerDay: gapFils - fromOrders },
      { cause: 'discounts', filsPerDay: excess(b.discountFils, leader.discountFils) },
      { cause: 'voids', filsPerDay: excess(b.voidFils, leader.voidFils) },
    ]
    if (b.costFils !== null && leader.costFils !== null) {
      found.push({ cause: 'food_cost', filsPerDay: excess(b.costFils, leader.costFils) })
    }
    return {
      ...b,
      gapFils,
      causes: found
        .filter((c) => c.filsPerDay >= NOTICEABLE_FILS)
        .sort((x, y) => y.filsPerDay - x.filsPerDay),
    }
  })
  return { leaderId: leader?.branchId ?? null, branches }
}
