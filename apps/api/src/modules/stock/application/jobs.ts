import type { EventPayload } from '@mubinflow/contracts'
import { costOf, microToFils } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { fromStock, usableQuantities } from '../domain/recipes.ts'
import { onLinesSent } from './sales.ts'
import { bookInUse } from './substitutes.ts'

export interface JobNeeds {
  lines: {
    ingredientId: string
    name: string
    nameAr: string | null
    baseUnit: string
    /** Milli base units, as it leaves the store room. */
    qty: number
    costFils: number
  }[]
  /** Dishes nobody has written a recipe for: their ingredients are not in the list. */
  withoutRecipe: string[]
  costFils: number
}

/** What a piece of work such as a catering event needs from the store room, worked out from the dishes' recipes. */
export async function jobNeeds(
  ctx: Ctx,
  dishes: readonly { menuItemId: string; qty: number }[],
): Promise<JobNeeds> {
  const book = await bookInUse(ctx)
  const total = new Map<string, number>()
  const withoutRecipe: string[] = []
  for (const dish of dishes) {
    const usable = usableQuantities(book, { menuItemId: dish.menuItemId, qty: dish.qty, options: [] })
    if (!usable) {
      withoutRecipe.push(dish.menuItemId)
      continue
    }
    for (const [id, qty] of fromStock(book, usable)) total.set(id, (total.get(id) ?? 0) + qty)
  }
  const lines = [...total]
    .map(([ingredientId, qty]) => {
      const facts = book.ingredients.get(ingredientId)
      return {
        ingredientId,
        name: facts?.name ?? '',
        nameAr: facts?.nameAr ?? null,
        baseUnit: facts?.baseUnit ?? 'pc',
        qty,
        costFils: microToFils(costOf(qty, book.unit(ingredientId).cost)),
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
  return { lines, withoutRecipe, costFils: lines.reduce((s, l) => s + l.costFils, 0) }
}

/**
 * Takes a job's dishes out of stock and books their cost, exactly as for dishes sent to the kitchen. A line id that was
 * already taken is not taken twice.
 */
export const useForJob = (ctx: Ctx, job: EventPayload<'ordering.lines_sent'>) => onLinesSent(ctx, job)

/** What the lines taken for a job cost. incomplete: an ingredient had no price yet. */
export async function jobCost(
  ctx: Ctx,
  lineIds: readonly string[],
): Promise<{ costFils: number; incomplete: boolean }> {
  if (lineIds.length === 0) return { costFils: 0, incomplete: false }
  const row = await ctx.tx
    .selectFrom('stock.saleLine')
    .select([
      sql<number>`coalesce(sum(cost_fils), 0)::bigint`.as('fils'),
      sql<boolean>`coalesce(bool_or(incomplete), false)`.as('incomplete'),
    ])
    .where('lineId', 'in', [...lineIds])
    .executeTakeFirstOrThrow()
  // What bills entered since have changed.
  const late = await ctx.tx
    .selectFrom('stock.recost')
    .select(sql<number>`coalesce(round(sum(delta_micro) / 10000.0), 0)::bigint`.as('fils'))
    .where('lineId', 'in', [...lineIds])
    .executeTakeFirstOrThrow()
  return { costFils: Number(row.fils) + Number(late.fils), incomplete: row.incomplete }
}
