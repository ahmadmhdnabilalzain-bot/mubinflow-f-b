import type { Allergen, GuestItem } from '@mubinflow/contracts'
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

/** "Contains: …", or nothing when there is nothing to name. */
export const containsText = (x: Tools, allergens: readonly Allergen[]): string | false =>
  allergens.length > 0 &&
  x.t('contains', { list: allergens.map((a) => x.t(`allergen.${a}`)).join(x.t('list_comma')) })
