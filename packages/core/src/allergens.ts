/** Allergens that must be declared (GSO 9 list, as used by UAE municipalities). */
export const ALLERGENS = [
  'gluten',
  'crustaceans',
  'eggs',
  'fish',
  'peanuts',
  'soy',
  'milk',
  'tree_nuts',
  'celery',
  'mustard',
  'sesame',
  'sulphites',
  'molluscs',
  'lupin',
] as const

/**
 * A dish as somebody built it: what the chosen options add and take out. Taking out never hides what another option
 * adds, or what is there because the kitchen is using something else today. Shared, so that the phone warns about
 * exactly what the server will ask about.
 */
export function dishAllergens<A extends string>(
  dish: { allergens: readonly A[]; substituteAllergens?: readonly A[] | undefined },
  chosen: readonly { addsAllergens: readonly A[]; removesAllergens: readonly A[] }[],
): A[] {
  const removed = new Set(chosen.flatMap((o) => o.removesAllergens))
  return [
    ...new Set([
      ...dish.allergens.filter((a) => !removed.has(a)),
      ...chosen.flatMap((o) => o.addsAllergens),
      ...(dish.substituteAllergens ?? []),
    ]),
  ]
}

/**
 * Calories of a dish as built: its own figure, plus what each chosen option adds (a minus figure takes away). Null
 * where the dish has no figure, so that a number is never made up from extras alone.
 */
export function dishCalories(
  base: number | null,
  chosen: readonly { calories?: number | null | undefined; qty: number }[],
): number | null {
  if (base === null) return null
  return Math.max(
    0,
    chosen.reduce((sum, o) => sum + (o.calories ?? 0) * o.qty, base),
  )
}
