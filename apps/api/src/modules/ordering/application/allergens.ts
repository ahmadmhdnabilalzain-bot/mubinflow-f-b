import type { Ctx } from '../../../platform/context.ts'
import { allergensNow, type OrderedDish } from '../../catalog/index.ts'
import { type LineRow, optionsOf, partsOf } from './state.ts'

const dishOf = (menuItemId: string | null, options: readonly { optionId: string | null }[]): OrderedDish => ({
  menuItemId,
  optionIds: options.flatMap((o) => o.optionId ?? []),
})

/**
 * Brings the allergens of lines up to what the menu knows now, before they go further: an owner who finds nuts
 * in a sauce during service must reach the dishes already taken. Allergens are only ever added, so a warning
 * that was there when the dish was ordered stays.
 */
export async function bringAllergensUpToDate(ctx: Ctx, lines: readonly LineRow[]): Promise<LineRow[]> {
  if (lines.length === 0) return []
  const dishes = lines.map((line) => [
    dishOf(line.menuItemId, optionsOf(line)),
    ...partsOf(line).map((p) => dishOf(p.menuItemId, p.options)),
  ])
  const now = await allergensNow(ctx, dishes.flat())
  let at = 0
  const result: LineRow[] = []
  for (const [i, line] of lines.entries()) {
    const count = dishes[i]?.length ?? 0
    const found = now.slice(at, at + count).flat()
    at += count
    const allergens = [...new Set([...line.allergens, ...found])]
    if (allergens.length > line.allergens.length) {
      await ctx.tx.updateTable('ordering.orderLine').set({ allergens }).where('id', '=', line.id).execute()
    }
    result.push({ ...line, allergens })
  }
  return result
}
