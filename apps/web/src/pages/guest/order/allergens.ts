import type { Allergen, GuestItem, GuestLineInput } from '@mubinflow/contracts'
import { allGroups, dishAllergens, dishCalories } from '@mubinflow/core'
import type { Tools } from './text.ts'

/** The parts of a set meal that come whatever is chosen. */
const fixedParts = (item: GuestItem, items: ReadonlyMap<string, GuestItem>): GuestItem[] =>
  item.comboSteps
    .filter((step) => step.min > 0 && step.min >= step.choices.length)
    .flatMap((step) => step.choices.flatMap((c) => items.get(c.itemId) ?? []))

/** What is in the dish for certain, with the fixed parts of a set and anything chosen so far. */
export function contained(
  item: GuestItem,
  items: ReadonlyMap<string, GuestItem>,
  chosen: readonly GuestItem[] = [],
): Allergen[] {
  const parts = [item, ...fixedParts(item, items), ...chosen]
  return [...new Set(parts.flatMap((p) => p.allergens))]
}

/** The options of a dish that a line takes, each with how often. */
const chosenOf = (item: GuestItem, picked: GuestLineInput['options']) => {
  const options = new Map(allGroups(item.groups).flatMap((g) => g.options.map((o) => [o.id, o] as const)))
  return (picked ?? []).flatMap((p) => {
    const option = options.get(p.optionId)
    return option ? [{ ...option, qty: p.qty ?? 1 }] : []
  })
}

/** What is in the dish as it is built right now, and its calories. The same sum the server makes. */
export function built(item: GuestItem, items: ReadonlyMap<string, GuestItem>, line: GuestLineInput) {
  const chosen = (line.choices ?? []).flatMap((c) => {
    const dish = items.get(c.menuItemId)
    return dish ? [{ dish, options: chosenOf(dish, c.options) }] : []
  })
  const own = chosenOf(item, line.options)
  const taken = new Set(chosen.map((c) => c.dish.id))
  return {
    allergens: [
      ...new Set([
        ...dishAllergens(item, own),
        ...fixedParts(item, items)
          .filter((p) => !taken.has(p.id))
          .flatMap((p) => p.allergens),
        ...chosen.flatMap((c) => dishAllergens(c.dish, c.options)),
      ]),
    ],
    calories: dishCalories(item.calories, [...own, ...chosen.flatMap((c) => c.options)]),
  }
}

/** "Contains: …", or nothing when there is nothing to name. */
export const containsText = (x: Tools, allergens: readonly Allergen[]): string | false =>
  allergens.length > 0 &&
  x.t('contains', { list: allergens.map((a) => x.t(`allergen.${a}`)).join(x.t('list_comma')) })
