import type { Allergen } from '@mubinflow/contracts'

/**
 * What one dish of a set meal warns of. A line carries the allergens of the whole set; left out here are those
 * that only another dish of the set explains. Whatever nothing explains stays on every dish: a warning too many
 * is better than one too few.
 */
export function ofThisDish(
  warned: readonly Allergen[],
  /** In this dish, or in the set itself. */
  own: readonly Allergen[],
  others: readonly Allergen[],
): Allergen[] {
  return warned.filter((a) => own.includes(a) || !others.includes(a))
}
