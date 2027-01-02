import type { Ctx } from '../../../platform/context.ts'

/** People on the bills still open in this branch, as the waiters entered them. */
export async function openCovers(ctx: Ctx): Promise<number> {
  const row = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select((eb) => eb.fn.coalesce(eb.fn.sum<number>('covers'), eb.lit(0)).as('covers'))
    .where('branchId', '=', ctx.branch)
    .where('status', '=', 'open')
    // A bill forgotten from days ago is nobody who is here now.
    .where('openedAt', '>', new Date(ctx.now.getTime() - 18 * 3_600_000).toISOString())
    .executeTakeFirstOrThrow()
  return Number(row.covers)
}

/** The bills still open in this branch that somebody is sitting at: at a table, or under a name. */
export async function openBillIds(ctx: Ctx): Promise<string[]> {
  const rows = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where('status', '=', 'open')
    .where('channel', 'in', ['waiter', 'counter', 'table_qr'])
    .where('openedAt', '>', new Date(ctx.now.getTime() - 18 * 3_600_000).toISOString())
    .orderBy('openedAt')
    .execute()
  return rows.map((r) => r.id)
}
