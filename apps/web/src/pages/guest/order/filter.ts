import type { Allergen, Diet, GuestItem } from '@mubinflow/contracts'
import { contained } from './allergens.ts'

export interface Wants {
  without: Allergen[]
  diets: Diet[]
}
export const NOTHING: Wants = { without: [], diets: [] }

/** show: as asked. ask: not known, so nothing is promised. hide: it is not what they asked for. */
export type Verdict = 'show' | 'ask' | 'hide'

/** Every way of getting through a step, or of answering a question that must be answered, brings it along. */
function alwaysBrings(item: GuestItem, items: ReadonlyMap<string, GuestItem>, avoided: readonly Allergen[]) {
  const has = (allergens: readonly string[]) => avoided.some((a) => allergens.includes(a))
  return (
    has(contained(item, items)) ||
    item.comboSteps.some(
      (s) => s.min > 0 && s.choices.every((c) => has(items.get(c.itemId)?.allergens ?? [])),
    ) ||
    item.groups.some((g) => g.min > 0 && g.options.every((o) => has(o.addsAllergens)))
  )
}

const meets = (item: GuestItem, diet: Diet) =>
  item.diets.includes(diet) || (diet === 'vegetarian' && item.diets.includes('vegan'))

export function verdict(item: GuestItem, items: ReadonlyMap<string, GuestItem>, wants: Wants): Verdict {
  // A diet is what the venue states, never worked out here.
  if (!wants.diets.every((d) => meets(item, d))) return 'hide'
  if (wants.without.length === 0) return 'show'
  if (alwaysBrings(item, items, wants.without)) return 'hide'
  const parts = item.comboSteps.flatMap((s) => s.choices.flatMap((c) => items.get(c.itemId) ?? []))
  return [item, ...parts].every((p) => p.allergensKnown) ? 'show' : 'ask'
}
