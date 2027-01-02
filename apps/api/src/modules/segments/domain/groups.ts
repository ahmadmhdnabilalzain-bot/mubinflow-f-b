/** Fees of one month on net sales. The franchise fee never falls under the agreed minimum. */
export function monthFees(
  netSalesFils: number,
  terms: { royaltyBp: number; marketingBp: number; minimumFils: number },
): { royaltyFils: number; marketingFils: number } {
  const base = Math.max(0, netSalesFils)
  const share = (bp: number) => Math.round((base * bp) / 10_000)
  return {
    royaltyFils: Math.max(terms.minimumFils, share(terms.royaltyBp)),
    marketingFils: share(terms.marketingBp),
  }
}

/** Value at transfer prices. Quantities are thousandths of the unit. */
export const transferValue = (
  lines: readonly { qty: number; sentQty: number | null; priceFils: number }[],
): number => lines.reduce((sum, l) => sum + Math.round(((l.sentQty ?? l.qty) * l.priceFils) / 1_000), 0)
