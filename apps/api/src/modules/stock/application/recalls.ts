import type { EventPayload } from '@mubinflow/contracts'
import { costOf } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { blockedStock } from '../../compliance/index.ts'
import { loadBook } from './book.ts'
import { alertCrossings, lockStock, type Move, onHand, post, today, usable } from './movements.ts'
import { levelsChanged } from './portions.ts'
import { noteUsage } from './usage.ts'

async function inBatch(ctx: Ctx, batchId: string) {
  const rows = await ctx.tx
    .selectFrom('stock.level')
    .select(['placeId', 'qty'])
    .where('branchId', '=', ctx.branch)
    .where('batchId', '=', batchId)
    .where('qty', '>', 0)
    .orderBy('qty', 'desc')
    .execute()
  return { rows, qty: rows.reduce((sum, r) => sum + r.qty, 0) }
}

/**
 * A batch was blocked or freed. Nothing moves, but what may be used changes: dishes that need it go off the menu or come
 * back, and whoever buys hears that it runs low.
 */
export async function onBatchBlocked(
  ctx: Ctx,
  event: EventPayload<'compliance.batch_released'>,
  change: 'blocked' | 'released',
): Promise<void> {
  if (!event.batchId) return
  await lockStock(ctx, [event.ingredientId])
  const { qty } = await inBatch(ctx, event.batchId)
  if (qty === 0) return
  const blocked = await blockedStock(ctx)
  const now = await usable(ctx, event.ingredientId, blocked)
  const before = change === 'blocked' ? now.qty + qty : now.qty - qty
  await alertCrossings(ctx, new Map([[event.ingredientId, before]]), blocked)
  await levelsChanged(ctx, [event.ingredientId])
  await ctx.live('stock')
}

/** Recalled goods in the bin: off the shelf, and a loss in the books. Never more than the records say is left of them. */
export async function onBatchDisposed(
  ctx: Ctx,
  event: EventPayload<'compliance.batch_disposed'>,
): Promise<void> {
  const { ingredientId, batchId, actionId } = event
  await lockStock(ctx, [ingredientId])
  const done = await ctx.tx
    .selectFrom('stock.movement')
    .select('id')
    .where('sourceId', '=', actionId)
    .limit(1)
    .executeTakeFirst()
  if (done) return
  const book = await loadBook(ctx)
  const take = (qty: number, from: Pick<Move, 'batchId' | 'placeId'> = {}): Move => ({
    ...from,
    ingredientId,
    kind: 'waste',
    sourceId: actionId,
    qty: -qty,
    valueMicro: -costOf(qty, book.unit(ingredientId).cost),
    note: event.note,
  })
  const moves: Move[] = []
  let left = event.qty
  if (batchId) {
    for (const row of (await inBatch(ctx, batchId)).rows) {
      const qty = Math.min(left, row.qty)
      if (qty <= 0) break
      moves.push(take(qty, { batchId, placeId: row.placeId }))
      left -= qty
    }
  } else {
    // A delivery without code or date is not kept apart on the shelf.
    const qty = Math.min(left, Math.max(0, await onHand(ctx, ingredientId)))
    if (qty > 0) moves.push(take(qty))
    left -= qty
  }
  const qty = event.qty - left
  if (qty === 0) return
  const day = await today(ctx)
  await post(ctx, moves, day)
  await noteUsage(ctx, {
    id: actionId,
    day,
    kind: 'waste',
    ingredientId,
    qty,
    reason: 'recalled',
    note: event.note,
    byName: event.byName,
    valueMicro: moves.reduce((sum, m) => sum - (m.valueMicro ?? 0), 0),
  })
}
