/**
 * What the cashier was told an item costs: a basket keeps that price until they are told of another one. Nothing
 * on a till changes what a sale costs without saying so.
 */
export interface Price {
  /** One portion, or one kilogram of what is sold by weight. */
  unit: number
  /** Options and set choices. */
  extras: number
  /** Which dish and extras this is the price of. A line that has become something else is priced afresh. */
  of?: string
}

export const amountAt = (price: Price, qty: number, byWeight: boolean): number =>
  byWeight
    ? Math.round((price.unit * qty) / 1_000_000) + price.extras
    : Math.round(((price.unit + price.extras) * qty) / 1_000)

export interface PriceChange {
  key: string
  was: Price
  now: Price
}

export const priceChanges = <L extends { key: string; told?: Price | undefined }>(
  lines: readonly L[],
  priceNow: (line: L) => Price | null,
): PriceChange[] =>
  lines.flatMap((line) => {
    const now = priceNow(line)
    const was = line.told
    return was && now && was.of === now.of && (was.unit !== now.unit || was.extras !== now.extras)
      ? [{ key: line.key, was, now }]
      : []
  })
