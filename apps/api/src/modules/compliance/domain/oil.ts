/**
 * Baskets that went through one fryer. The sales do not say which fryer a portion went into, so what was fried is
 * shared evenly among the fryers in use.
 */
export function basketsFried(portionsMilli: number, portionsPerBasket: number, fryers: number): number {
  return Math.ceil(portionsMilli / 1_000 / portionsPerBasket / Math.max(1, fryers))
}
