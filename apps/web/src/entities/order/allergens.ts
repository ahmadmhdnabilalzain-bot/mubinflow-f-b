import type { Allergen, SellableItem } from '@mubinflow/contracts'

export interface Choice {
  optionId: string
  qty: number
}

/** Allergens of an item with the chosen options, the same way the server works them out. */
export function allergensOf(item: SellableItem, chosen: readonly Choice[]): Allergen[] {
  const ids = new Set(chosen.map((c) => c.optionId))
  const picked = item.groups.flatMap((g) => g.options).filter((o) => ids.has(o.id))
  const removed = new Set(picked.flatMap((o) => o.removesAllergens))
  return [
    ...new Set([...item.allergens.filter((a) => !removed.has(a)), ...picked.flatMap((o) => o.addsAllergens)]),
  ]
}
