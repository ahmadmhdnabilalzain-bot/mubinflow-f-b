import type { Allergen, SellableItem } from '@mubinflow/contracts'
// By path, not by alias: this rule is tested without a browser.
import { allergensOf } from '../../entities/order/allergens.ts'

const AT_MOST = 3

/** Everything in a dish as it comes, with its usual choices. */
const asItComes = (item: SellableItem) =>
  allergensOf(
    item,
    item.groups.flatMap((g) =>
      g.options.filter((o) => o.isDefault && !o.soldOut).map((o) => ({ optionId: o.id, qty: 1 })),
    ),
  )

/**
 * What to offer after a dish: what the owner chose, that can be sold now, is not ordered already and holds nothing
 * the guest is allergic to.
 */
export function suggestionsFor(
  itemId: string,
  items: ReadonlyMap<string, SellableItem>,
  given: { allergies: readonly Allergen[]; taken: readonly string[] },
): SellableItem[] {
  return (items.get(itemId)?.upsellIds ?? [])
    .flatMap((id) => items.get(id) ?? [])
    .filter(
      (dish) =>
        !dish.soldOut &&
        dish.remaining !== 0 &&
        !given.taken.includes(dish.id) &&
        !asItComes(dish).some((a) => given.allergies.includes(a)),
    )
    .slice(0, AT_MOST)
}
