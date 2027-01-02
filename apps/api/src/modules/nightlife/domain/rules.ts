/** The rules of a night, without a database or a clock. Money is fils. */

export interface Movement {
  direction: 'in' | 'out'
  people: number
  reentry: boolean
}

/** People inside now: everybody who came in, less those who went out. Never below zero. */
export const headcount = (movements: readonly Movement[]): number =>
  Math.max(
    0,
    movements.reduce((sum, m) => sum + (m.direction === 'in' ? m.people : -m.people), 0),
  )

/** How many came in for the first time. Somebody who steps out and back counts once. */
export const firstEntries = (movements: readonly Movement[]): number =>
  movements.reduce((sum, m) => sum + (m.direction === 'in' && !m.reentry ? m.people : 0), 0)

export const fits = (inside: number, coming: number, capacity: number): boolean => inside + coming <= capacity

/** A guest list place is for the guest and their plus-ones. */
export const placesLeft = (plusOnes: number, arrived: number): number => Math.max(0, 1 + plusOnes - arrived)

export const pastCutoff = (cutoffAt: string | null, now: Date): boolean =>
  cutoffAt !== null && new Date(cutoffAt).getTime() < now.getTime()

export const minimumSpend = (price: { minSpendFils: number; perPerson: boolean }, covers: number): number =>
  price.perPerson ? price.minSpendFils * covers : price.minSpendFils

export const remainingSpend = (minimumFils: number, spentFils: number): number =>
  Math.max(0, minimumFils - spentFils)

/**
 * The price of a shortfall line. Charges and VAT may be added on top of menu prices, so the line is scaled down by
 * what the bill so far adds: the guest then ends at the minimum, not far above it.
 */
export function shortfallPrice(remainingFils: number, totalFils: number, lineFils: number): number {
  if (totalFils <= 0 || lineFils <= 0) return remainingFils
  return Math.ceil((remainingFils * lineFils) / totalFils)
}

/**
 * What a top-up line already on the bill should now cost: more while the table is short of its minimum, less
 * when it has ordered more since, nothing when the rest of the bill reaches the minimum on its own.
 */
export const topUpPrice = (
  priceFils: number,
  minimumFils: number,
  totalFils: number,
  lineFils: number,
): number => Math.max(0, priceFils + shortfallPrice(minimumFils - totalFils, totalFils, lineFils))

/** Per guest of their list who came, plus a share of what their tables spent. */
export const commission = (
  rate: { perGuestFils: number; spendBp: number },
  guests: number,
  spendFils: number,
): number => guests * rate.perGuestFils + Math.round((spendFils * rate.spendBp) / 10_000)

/** What an entry gives back at the bar, less what was already used. */
export const creditLeft = (given: number, used: number): number => Math.max(0, given - used)
