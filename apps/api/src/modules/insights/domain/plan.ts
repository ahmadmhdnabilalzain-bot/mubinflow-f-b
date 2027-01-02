/**
 * Plans tried against four weeks that really happened: other opening hours, other wages, one more branch. The
 * arithmetic only. What it assumes is said on the screen beside the figure.
 */

/** Four weeks of one venue or branch, from its books. */
export interface Weeks {
  salesFils: number
  foodFils: number
  staffFils: number
  otherFils: number
}

export const leftOf = (w: Weeks) => w.salesFils - w.foodFils - w.staffFils - w.otherFils

/** What is left of a fils of sales after its ingredients. */
const keptShare = (w: Weeks) => (w.salesFils > 0 ? (w.salesFils - w.foodFils) / w.salesFils : 0)

/** Sales that pay for a cost, ingredients included. Null when sales do not even cover ingredients. */
export function salesToCover(costFils: number, w: Weeks): number | null {
  const kept = keptShare(w)
  return kept > 0 ? Math.round(costFils / kept) : null
}

export interface HoursPlan {
  /** Change in what is left over four weeks. Null, like the sales, when nothing says what the hours would sell. */
  changeFils: number | null
  salesChangeFils: number | null
  staffChangeFils: number
  /** Sales each trading day that the added or saved hours are worth in wages and ingredients. */
  breakEvenPerDayFils: number | null
}

/**
 * Opening earlier or later. Staff cost is spread evenly over the hours the venue sells, so an hour more or less costs
 * or saves one hour of it.
 */
export function otherHours(input: {
  weeks: Weeks
  tradingDays: number
  /** Hours from the first that sells to the last. */
  hoursSelling: number
  /** Positive: opens this many hours earlier. Negative: later. */
  added: number
  /** What those hours sold, or are expected to sell, over the four weeks. Null when nothing says. */
  hoursSalesFils: number | null
}): HoursPlan {
  const { weeks, tradingDays, hoursSelling, added, hoursSalesFils } = input
  const sign = Math.sign(added)
  const staffChangeFils = Math.round((weeks.staffFils * added) / hoursSelling)
  const salesChangeFils = hoursSalesFils === null ? null : sign * hoursSalesFils
  const food = weeks.salesFils > 0 ? (weeks.foodFils * (salesChangeFils ?? 0)) / weeks.salesFils : 0
  const needed = salesToCover(Math.abs(staffChangeFils), weeks)
  return {
    changeFils: salesChangeFils === null ? null : Math.round(salesChangeFils - food - staffChangeFils),
    salesChangeFils,
    staffChangeFils,
    breakEvenPerDayFils: needed === null || tradingDays === 0 ? null : Math.round(needed / tradingDays),
  }
}

export function otherWages(weeks: Weeks, changeBp: number) {
  const costFils = Math.round((weeks.staffFils * changeBp) / 10_000)
  const sales = salesToCover(costFils, weeks)
  return {
    costFils,
    /** More sales, at the same prices, that would pay for it. */
    moreSalesFils: sales,
    /** Or this much on every price, if as much is sold. */
    priceBp: weeks.salesFils > 0 ? Math.round((costFils * 10_000) / weeks.salesFils) : null,
  }
}

const DAYS_A_MONTH = 365 / 12

/** A branch like another one, at a share of its size, with its own rent and other costs. */
export function newBranch(input: { like: Weeks; sizeBp: number; otherFils?: number; setUpFils: number }) {
  const at = (fils: number) => Math.round((fils * input.sizeBp) / 10_000)
  const weeks: Weeks = {
    salesFils: at(input.like.salesFils),
    foodFils: at(input.like.foodFils),
    staffFils: at(input.like.staffFils),
    otherFils: input.otherFils ?? at(input.like.otherFils),
  }
  const leftFils = leftOf(weeks)
  const monthly = (leftFils * DAYS_A_MONTH) / 28
  return {
    ...weeks,
    leftFils,
    /** Months until what it leaves has paid for setting it up. Null when it leaves nothing. */
    paybackMonths: input.setUpFils > 0 && monthly > 0 ? Math.ceil(input.setUpFils / monthly) : null,
  }
}
