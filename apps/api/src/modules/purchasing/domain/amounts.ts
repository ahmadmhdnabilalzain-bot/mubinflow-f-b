import { roundDiv } from '@mubinflow/core'

const times = (a: number, b: number, over: number) => Number(roundDiv(BigInt(a) * BigInt(b), BigInt(over)))

/** What a number of packs (in thousandths) costs at the price of one pack. */
export const priceOfPacks = (priceFils: number, packs: number) => times(priceFils, packs, 1_000)
/** How much that many packs hold, in milli base units. */
export const qtyOf = (packQty: number, packs: number) => times(packQty, packs, 1_000)
/** Whole packs needed to cover a quantity, as thousandths. */
export const packsFor = (needQty: number, packQty: number) => Math.ceil(needQty / packQty) * 1_000

/** The same number typed with other spacing or capitals is the same bill. */
export const billKey = (number: string) => number.replace(/[\s.\-/\\#]+/g, '').toUpperCase()

/** Billed against received, for the same goods. Positive means we are asked for more than arrived or agreed. */
export function compare(
  billed: { qty: number; netFils: number },
  received: { qty: number; valueFils: number },
) {
  const agreed = received.qty > 0 ? times(received.valueFils, billed.qty, received.qty) : 0
  return { qtyDifference: billed.qty - received.qty, priceDifferenceFils: billed.netFils - agreed }
}

export function billStatus(totalFils: number, paidFils: number, creditedFils: number) {
  if (paidFils + creditedFils >= totalFils) return 'paid' as const
  return paidFils > 0 ? ('part_paid' as const) : ('open' as const)
}

interface Billed {
  netFils: number
  vatFils: number
  claimVat: boolean
}

/** What a line really costs: VAT that cannot be claimed back is part of it. */
export const costOfLine = (line: Billed, registered: boolean) =>
  line.netFils + (registered && line.claimVat ? 0 : line.vatFils)

/** VAT can be claimed only between two registered businesses, and not on every kind of expense. */
export function billTotals(lines: readonly Billed[], registered: boolean) {
  const sum = (pick: (l: (typeof lines)[number]) => number) => lines.reduce((s, l) => s + pick(l), 0)
  const netFils = sum((l) => l.netFils)
  const vatFils = sum((l) => l.vatFils)
  return {
    netFils,
    vatFils,
    totalFils: netFils + vatFils,
    recoverableVatFils: registered ? sum((l) => (l.claimVat ? l.vatFils : 0)) : 0,
  }
}

/** Whether a billed amount is more than `percent` above what the order's price says for the same quantity. */
export const aboveOrder = (
  billed: { qty: number; netFils: number },
  ordered: { priceFils: number; packQty: number },
  percent: number,
) =>
  ordered.priceFils > 0 &&
  BigInt(billed.netFils) * BigInt(ordered.packQty) * 100n >
    BigInt(ordered.priceFils) * BigInt(billed.qty) * BigInt(100 + percent)
