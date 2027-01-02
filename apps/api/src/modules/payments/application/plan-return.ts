/** A plan month paid twice, at the till and online: the online money goes back by itself. */
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { AppError } from '../../../platform/errors.ts'
import { refundValue } from './refunds.ts'

/** True where this payment was for a month that had been paid already. */
export async function isSecondMonth(ctx: Ctx, attemptId: string): Promise<boolean> {
  const row = await ctx.tx
    .selectFrom('payments.planRenewal as r')
    .leftJoin('payments.subscriptionSale as s', 's.id', 'r.paymentId')
    .select('s.id as sale')
    .where('r.paymentId', '=', attemptId)
    .executeTakeFirst()
  return row !== undefined && row.sale === null
}

export async function sendBackSecondMonth(ctx: Ctx, attemptId: string): Promise<void> {
  if (!(await isSecondMonth(ctx, attemptId))) return
  const refundId = (
    await sql<{ id: string }>`select platform.stable_id(${attemptId}::text, 'second_month') as id`.execute(
      ctx.tx,
    )
  ).rows[0]?.id as string
  await sql`savepoint second_month`.execute(ctx.tx)
  try {
    await refundValue(ctx, attemptId, { refundId, reason: 'This month was paid already', cardDone: false })
    await sql`release savepoint second_month`.execute(ctx.tx)
  } catch (error) {
    if (!(error instanceof AppError)) throw error
    // The company did not take the refund: the pass stays, and a person gives the money back.
    await sql`rollback to savepoint second_month`.execute(ctx.tx)
    await ctx.notify({
      kind: 'payments.plan_paid_twice',
      severity: 'warning',
      permission: 'payments.refund',
      params: {},
      link: '/pos/subscriptions',
      dedupeKey: `payments.plan_twice:${attemptId}`,
    })
  }
}
