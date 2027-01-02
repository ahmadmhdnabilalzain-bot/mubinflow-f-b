import type { UnitCostMicro } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { loadBook } from './book.ts'

/** What one base unit of each ingredient cost by the venue's own bills. One never bought is left out. */
export async function boughtCosts(ctx: Ctx, ids: readonly string[]): Promise<Map<string, UnitCostMicro>> {
  if (ids.length === 0 || !ctx.can('stock.view_cost')) return new Map()
  const book = await loadBook(ctx)
  return new Map(
    ids.flatMap((id) => {
      const cost = book.bought(id)
      return cost === null ? [] : [[id, cost] as const]
    }),
  )
}
