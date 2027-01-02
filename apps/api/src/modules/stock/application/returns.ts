import type { EventPayload } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { itemIndex } from '../../catalog/index.ts'
import { fromStock, usableQuantities } from '../domain/recipes.ts'
import { post } from './movements.ts'
import { bookInUse } from './substitutes.ts'
import { consume, noteUsage } from './usage.ts'

/**
 * A dish that came back and was made again used its ingredients twice. The first time is the sale; the second is waste,
 * written once in the waste book, so that the loss is counted once.
 */
export async function onDishReturned(ctx: Ctx, event: EventPayload<'ordering.dish_returned'>): Promise<void> {
  if (event.outcome !== 'remade') return
  await ctx.lock(`stock.return:${event.returnId}`)
  const book = await bookInUse(ctx)
  const items = new Map((await itemIndex(ctx)).map((i) => [i.id, i]))
  const parts = new Map<string, number>()
  for (const line of event.lines) {
    const usable = usableQuantities(book, {
      menuItemId: line.menuItemId,
      qty: line.qty,
      byWeight: line.menuItemId !== null && items.get(line.menuItemId)?.soldBy === 'weight',
      options: line.options,
      channel: event.channel,
    })
    if (!usable) continue
    for (const [ingredientId, qty] of fromStock(book, usable)) {
      parts.set(ingredientId, (parts.get(ingredientId) ?? 0) + qty)
    }
  }
  const [first] = event.lines
  // Without a recipe nothing is known of what it took.
  if (!first?.menuItemId || parts.size === 0) return
  const written = await ctx.tx
    .selectFrom('stock.log')
    .select('id')
    .where('id', '=', event.returnId)
    .executeTakeFirst()
  if (written) return
  const day = localDate(ctx.now)
  const { moves, micro } = consume(book, parts, { kind: 'waste', sourceId: event.returnId })
  await post(ctx, moves, day)
  await noteUsage(ctx, {
    id: event.returnId,
    kind: 'waste',
    menuItemId: first.menuItemId,
    qty: first.qty,
    reason: 'returned_by_guest',
    day,
    valueMicro: micro,
    byName: event.byName,
  })
}
