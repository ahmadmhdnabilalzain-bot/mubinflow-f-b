import type { Allergen, SellableItem } from '@mubinflow/contracts'
import { allGroups } from '@mubinflow/core'

export interface Choice {
  optionId: string
  qty: number
}

/** Allergens of an item with the chosen options, the same way the server works them out. */
export function allergensOf(item: SellableItem, chosen: readonly Choice[]): Allergen[] {
  const ids = new Set(chosen.map((c) => c.optionId))
  const picked = allGroups(item.groups)
    .flatMap((g) => g.options)
    .filter((o) => ids.has(o.id))
  const removed = new Set(picked.flatMap((o) => o.removesAllergens))
  return [
    ...new Set([
      ...item.allergens.filter((a) => !removed.has(a)),
      ...picked.flatMap((o) => o.addsAllergens),
      // No option takes out what is there because the kitchen is using a substitute.
      // A menu kept on a device from before has no such list.
      ...(item.substituteAllergens ?? []),
    ]),
  ]
}
