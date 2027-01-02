/** What a change would have made of the weeks just gone, had as many portions been sold. */

export interface Sold {
  /** Milli portions. */
  qty: number
  /** Without VAT, for all of them together. */
  netFils: number
  /** One portion. */
  costFils: number
  costIfFils: number
}

export interface Outcome {
  priceFils: number
  priceIfFils: number
  salesIfFils: number
  totalCostFils: number
  totalCostIfFils: number
  marginBp: number
  marginIfBp: number
  changeFils: number
}

const margin = (price: number, cost: number) =>
  price > 0 ? Math.round(((price - cost) * 10_000) / price) : 0

export function outcome(sold: Sold, priceChangeBp: number): Outcome {
  const portions = sold.qty / 1_000
  const priceFils = Math.round(sold.netFils / portions)
  const salesIfFils = Math.round((sold.netFils * (10_000 + priceChangeBp)) / 10_000)
  const priceIfFils = Math.round(salesIfFils / portions)
  const totalCostFils = Math.round(sold.costFils * portions)
  const totalCostIfFils = Math.round(sold.costIfFils * portions)
  return {
    priceFils,
    priceIfFils,
    salesIfFils,
    totalCostFils,
    totalCostIfFils,
    marginBp: margin(priceFils, sold.costFils),
    marginIfBp: margin(priceIfFils, sold.costIfFils),
    changeFils: salesIfFils - totalCostIfFils - (sold.netFils - totalCostFils),
  }
}
