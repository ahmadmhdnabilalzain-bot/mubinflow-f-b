import type { Ctx } from '../../../platform/context.ts'
import { readSettings } from './settings.ts'

/** Whether as many tickets are being made as the venue says its kitchen can take. Never, when no number is set. */
export async function kitchenFull(ctx: Ctx): Promise<boolean> {
  const { busyTickets } = await readSettings(ctx)
  if (busyTickets === 0) return false
  const { count } = await ctx.tx
    .selectFrom('ordering.ticket as t')
    .innerJoin('ordering.guestOrder as o', 'o.id', 't.orderId')
    .select((eb) => eb.fn.countAll<string>().as('count'))
    .where('t.branchId', '=', ctx.branch)
    .where('t.state', 'in', ['new', 'preparing'])
    // Yesterday's unbumped tickets are not work, and practice is not either.
    .where('t.firedAt', '>', new Date(ctx.now.getTime() - 3 * 3_600_000).toISOString())
    .where('o.practice', '=', false)
    .executeTakeFirstOrThrow()
  return Number(count) >= busyTickets
}
