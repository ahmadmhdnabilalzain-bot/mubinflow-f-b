/**
 * What a guest says about their health is used to serve them. Unless they are somebody the venue remembers, it is
 * taken off the order afterwards. A day after: a table that pays first is closed while its food is still being made.
 */
import type { Allergen } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'

const KEPT_MS = 24 * 3_600_000

export async function noteStated(
  ctx: Ctx,
  order: { id: string; allergies: string[]; statedAllergies: string[] },
  stated: readonly Allergen[],
): Promise<void> {
  if (stated.length === 0) return
  // One a waiter or a profile had put there already is theirs, not this guest's to take away.
  const fresh = stated.filter((a) => !order.allergies.includes(a))
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ statedAllergies: [...new Set([...order.statedAllergies, ...fresh])] })
    .where('id', '=', order.id)
    .execute()
}

/** Runs every hour. */
export async function forgetStatedAllergies(ctx: Ctx): Promise<void> {
  const orders = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select(['id', 'allergies', 'statedAllergies'])
    .where('branchId', '=', ctx.branch)
    .where('status', '<>', 'open')
    .where('closedAt', '<', new Date(ctx.now.getTime() - KEPT_MS).toISOString())
    .where((eb) => eb.fn<number>('cardinality', ['statedAllergies']), '>', 0)
    .execute()
  for (const order of orders) {
    await ctx.tx
      .updateTable('ordering.guestOrder')
      .set({
        allergies: order.allergies.filter((a) => !order.statedAllergies.includes(a)),
        statedAllergies: [],
      })
      .where('id', '=', order.id)
      .execute()
    // The kitchen's note of having seen it names the same thing.
    await ctx.tx
      .updateTable('ordering.ticket')
      .set({ allergySeen: [] })
      .where('orderId', '=', order.id)
      .execute()
  }
}
