import type { Allergen, SellableItem } from '@mubinflow/contracts'
import { settleChoices } from '@mubinflow/core'
// By path, not by alias: this rule is tested without a browser.
import { allergensOf } from '../../entities/order/allergens.ts'

const AT_MOST = 3

/** Everything in a dish as it comes, with its usual choices and what they bring. */
const asItComes = (item: SellableItem) => allergensOf(item, settleChoices(item.groups, null, []))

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
