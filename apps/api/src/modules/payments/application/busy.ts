import type { Ctx } from '../../../platform/context.ts'

/** Tills that are open right now. Software is not changed under somebody who is selling. */
export async function openShiftCount(ctx: Ctx): Promise<number> {
  const row = await ctx.tx
    .selectFrom('payments.shift')
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .where('status', '=', 'open')
    .executeTakeFirstOrThrow()
  return Number(row.count)
}
