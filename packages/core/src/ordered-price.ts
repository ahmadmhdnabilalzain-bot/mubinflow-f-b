/** What was ordered, as a price for the pack that came: the same unit price in a pack of another size costs more or less. */
export const priceAtPack = (ordered: { priceFils: number; packQty: number }, packQty: number): number =>
  Math.round((ordered.priceFils * packQty) / ordered.packQty)
