/** The price to offer a dish at so that it sells today without being given away. Pure. */
const OFF_BP = 2_000
/** Never below twice what it costs, which keeps food cost at about half even on an offer. */
const LEAST_TIMES_COST = 2
const STEP_FILS = 50

export function specialPrice(priceFils: number, costFils: number): number {
  const off = priceFils * (1 - OFF_BP / 10_000)
  const floor = costFils * LEAST_TIMES_COST
  const rounded = Math.ceil(Math.max(off, floor) / STEP_FILS) * STEP_FILS
  // A dish that already earns little is put forward at its own price.
  return Math.min(priceFils, rounded)
}
