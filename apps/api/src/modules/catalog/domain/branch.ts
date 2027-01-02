/** What a branch may do with the company's menu: pure rules. */

export interface Freedom {
  priceBandBp: number
  mayHide: boolean
}
export const NONE: Freedom = { priceBandBp: 0, mayHide: false }

/** The lowest and highest price a branch may ask for a dish. */
export function priceBand(companyFils: number, freedom: Freedom): { minFils: number; maxFils: number } {
  const room = Math.floor((companyFils * freedom.priceBandBp) / 10_000)
  return { minFils: companyFils - room, maxFils: companyFils + room }
}

/**
 * The price a branch sells at. Held inside today's band: when head office moves the company price or narrows the
 * band, an older branch price cannot stay outside it.
 */
export function branchPrice(companyFils: number, asked: number | null, freedom: Freedom): number {
  if (asked === null || freedom.priceBandBp === 0) return companyFils
  const { minFils, maxFils } = priceBand(companyFils, freedom)
  return Math.min(maxFils, Math.max(minFils, asked))
}
