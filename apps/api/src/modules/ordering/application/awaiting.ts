import type { Ctx } from '../../../platform/context.ts'

/** How many of these orders still wait for their money before anything happens with them. */
export async function countAwaitingPayment(ctx: Ctx, orderIds: string[]): Promise<number> {
  if (orderIds.length === 0) return 0
  const { count } = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .where('branchId', '=', ctx.branch)
    .where('id', 'in', orderIds)
    .where('status', '=', 'open')
    .where('payBy', '>', ctx.now.toISOString())
    .executeTakeFirstOrThrow()
  return Number(count)
}
