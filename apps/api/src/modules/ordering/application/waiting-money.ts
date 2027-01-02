import type { Ctx } from '../../../platform/context.ts'
import { conflict } from '../../../platform/errors.ts'
import { moneyWaiting } from '../../payments/index.ts'
import { loadState } from './state.ts'

async function heldChecks(ctx: Ctx, orderId: string, waiting: ReadonlyMap<string, unknown>) {
  if (waiting.size === 0) return []
  return ctx.tx
    .selectFrom('ordering.guestCheck')
    .select('id')
    .where('orderId', '=', orderId)
    .where('id', 'in', [...waiting.keys()])
    .execute()
}

/** Whether a card machine still has part of this order's money. Nothing may change its parts by itself then. */
export const isWaitedFor = async (ctx: Ctx, orderId: string): Promise<boolean> =>
  (await heldChecks(ctx, orderId, await moneyWaiting(ctx))).length > 0

/**
 * While a card payment waits on a bill, or nobody knows what became of it, the bill may not come to less than what is
 * paid and waited for: no discount, cancellation, move or split that would leave the money without its place.
 * Looked at after the change, and the change is undone with the refusal.
 */
export async function assertWaitingCovered(ctx: Ctx, orderId: string): Promise<void> {
  const waiting = await moneyWaiting(ctx)
  const held = await heldChecks(ctx, orderId, waiting)
  if (held.length === 0) return
  const order = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .selectAll()
    .where('id', '=', orderId)
    .executeTakeFirstOrThrow()
  const { checks } = await loadState(ctx, order)
  for (const { id } of held) {
    const money = waiting.get(id) ?? []
    const check = checks.find((c) => c.row.id === id)
    const needed = (check?.paidFils ?? 0) + money.reduce((sum, m) => sum + m.amountFils, 0)
    if (check && check.totals.totalFils >= needed) continue
    const [first] = money
    throw conflict('payment_waiting', `A card payment is waiting at ${first?.till ?? 'another screen'}`, {
      till: first?.till ?? null,
      amountFils: first?.amountFils ?? 0,
      checkId: id,
    })
  }
}
