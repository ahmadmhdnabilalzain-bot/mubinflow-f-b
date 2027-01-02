import type { Allergen } from '@mubinflow/contracts'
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

/**
 * For each dish of each set among these lines, what is in it (with the set's own) and what is in the others, by
 * what the menu knows now.
 */
export async function setDishAllergens(
  ctx: Ctx,
  lines: readonly LineRow[],
): Promise<Map<string, { name: string; own: Allergen[]; others: Allergen[] }[]>> {
  const sets = new Map(lines.filter((l) => partsOf(l).length > 0).map((l) => [l.id, l]))
  const dishes = [...sets.values()].map((line) => [
    dishOf(line.menuItemId, optionsOf(line)),
    ...partsOf(line).map((p) => dishOf(p.menuItemId, p.options)),
  ])
  const now = dishes.length ? await allergensNow(ctx, dishes.flat()) : []
  let at = 0
  return new Map(
    [...sets.values()].map((line, i) => {
      const [set = [], ...parts] = now.slice(at, at + (dishes[i]?.length ?? 0))
      at += dishes[i]?.length ?? 0
      return [
        line.id,
        partsOf(line).map((p, n) => ({
          name: p.name,
          own: [...new Set([...set, ...(parts[n] ?? [])])],
          others: [...new Set(parts.filter((_, m) => m !== n).flat())],
        })),
      ]
    }),
  )
}
