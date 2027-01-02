import type { Ctx } from '../../../platform/context.ts'
import { runsThisBranch } from '../../../platform/responsibility.ts'
import { settleBookingMoney } from '../../payments/index.ts'
import { lockBook } from './booking.ts'
import { loadRules } from './rules.ts'

/**
 * A booking that is off: the fee the guest agreed to is kept from the deposit and the rest goes back. Safe to run any
 * number of times. Only the server in charge of the branch moves money.
 */
export async function settleDeposit(ctx: Ctx, id: string): Promise<void> {
  if (!ctx.branchId || !(await runsThisBranch(ctx))) return
  await lockBook(ctx)
  const row = await ctx.tx
    .selectFrom('reservations.reservation')
    .select(['status', 'name', 'noShowFeeFils', 'depositFils'])
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!row || (row.status !== 'cancelled' && row.status !== 'no_show')) return
  await settleBookingMoney(ctx, {
    reservationId: id,
    feeFils: row.noShowFeeFils,
    vat: (await loadRules(ctx)).feeVat,
    name: row.name,
  })
}
