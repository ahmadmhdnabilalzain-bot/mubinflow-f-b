/**
 * Money a bill no longer wants. A page opened before the bill was paid or changed says so before it takes any, and
 * money that arrives all the same goes back by itself.
 */
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { AppError } from '../../../platform/errors.ts'
import { checkForPayment } from '../../ordering/index.ts'
import { attemptRow } from './attempts.ts'
import { giveBackReceived } from './refunds.ts'

export type StalePage = 'paid' | 'changed' | null

/** What an open payment page must say instead of taking money. */
export async function stalePage(ctx: Ctx, attemptId: string): Promise<StalePage> {
  const attempt = await attemptRow(ctx, attemptId)
  if (!attempt?.checkId || attempt.purpose !== 'check' || attempt.state === 'paid') return null
  const own = ctx.inBranch(attempt.branchId)
  const check = await checkForPayment(own, attempt.checkId)
  if (check?.status === 'paid') return 'paid'
  const { billFils } = (attempt.payPage ?? {}) as { billFils?: number }
  const changed =
    !check || attempt.amountFils > check.openFils || (billFils !== undefined && billFils !== check.totalFils)
  return changed ? 'changed' : null
}

/**
 * Sends back money that has just arrived and found no room on its bill. What the company will not send is left for a
 * person, as any payment in doubt.
 */
export async function sendBackSurplus(ctx: Ctx, attemptId: string): Promise<void> {
  const attempt = await attemptRow(ctx, attemptId)
  if (attempt?.state !== 'in_doubt' || attempt.method !== 'online' || !attempt.checkId) return
  const check = await checkForPayment(ctx, attempt.checkId)
  // With room for it, something else stands in the way and a person decides.
  if (check && check.status !== 'paid' && check.openFils >= attempt.amountFils) return
  await sql`savepoint send_back`.execute(ctx.tx)
  try {
    await giveBackReceived(ctx, attempt)
    await sql`release savepoint send_back`.execute(ctx.tx)
  } catch (error) {
    if (!(error instanceof AppError)) throw error
    await sql`rollback to savepoint send_back`.execute(ctx.tx)
    return
  }
  await ctx.audit('payments.surplus_returned', {
    entity: 'payment',
    entityId: attemptId,
    details: { amountFils: attempt.amountFils, tipFils: attempt.tipFils },
  })
}
