/**
 * The price of one of a dish as it was sold: its own price with its size and extras, so that quantity times price gives
 * the line on paper. Weighed goods carry their price per unit of weight and no extras are added to it.
 */
export function unitPriceSold(line: {
  soldBy: 'portion' | 'weight' | 'open'
  unitPriceFils: number
  options: readonly { priceFils: number; qty: number }[]
}): number {
  if (line.soldBy === 'weight') return line.unitPriceFils
  return line.options.reduce((sum, o) => sum + o.priceFils * o.qty, line.unitPriceFils)
}
