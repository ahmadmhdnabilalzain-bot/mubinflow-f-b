import type { Ctx } from '../../../platform/context.ts'
import { conflict } from '../../../platform/errors.ts'
import { closeCheck, lockCheck } from './checks.ts'
import { touched } from './shared.ts'
import { lockOrder } from './state.ts'

/**
 * Opens a paid check again so that it can be corrected. What was paid stays on it. The invoice is not touched: the
 * caller credits it, and closing the check again issues the new one.
 */
export async function reopenCheck(ctx: Ctx, checkId: string, invoiceId: string): Promise<string> {
  const { order, state, check } = await lockCheck(ctx, checkId)
  if (check.row.status !== 'paid') throw conflict('check_not_paid', 'This bill is not closed')
  const rest = state.checks.find((c) => c.row.rest && c.row.status === 'open' && c.row.id !== checkId)
  if (rest && rest.shares.length > 0) {
    throw conflict('finish_other_bill_first', 'Take payment for the rest of this table first')
  }
  if (rest) {
    await ctx.tx
      .updateTable('ordering.guestCheck')
      .set({ status: 'void' })
      .where('id', '=', rest.row.id)
      .execute()
  }
  // It becomes the check that gathers everything not on another one, so that what is added lands on it.
  await ctx.tx.deleteFrom('ordering.checkItem').where('checkId', '=', checkId).execute()
  await ctx.tx
    .updateTable('ordering.guestCheck')
    .set({
      status: 'open',
      rest: true,
      reopenedInvoiceId: invoiceId,
      invoiceId: null,
      invoiceNumber: null,
      totalFils: null,
      closedAt: null,
    })
    .where('id', '=', checkId)
    .execute()
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ status: 'open', closedAt: null, billAskedAt: null })
    .where('id', '=', order.id)
    .execute()
  await ctx.audit('ordering.reopened', {
    entity: 'order',
    entityId: order.id,
    details: { number: order.number, check: check.row.number },
  })
  await touched(ctx, order.id)
  return order.id
}

/** Closes a re-opened check on which nothing is owed either way, issuing the new invoice. */
export async function settleReopened(ctx: Ctx, checkId: string): Promise<string | null> {
  const { order, state, check } = await lockCheck(ctx, checkId)
  if (check.row.status === 'paid') return check.row.invoiceId
  if (!check.row.reopenedInvoiceId) throw conflict('not_reopened', 'This bill was not opened again')
  if (check.shares.length === 0) throw conflict('empty_check', 'There is nothing on this check yet')
  if (check.openFils !== 0) throw conflict('not_settled', 'There is still money to take or to give back')
  const { invoice } = await closeCheck(ctx, order, state, check, { roundingFils: 0 })
  await touched(ctx, order.id)
  return invoice?.id ?? null
}

/**
 * Money given back from an open check, out of one of its payments: a corrected bill, or a card the machine says was
 * never charged. Nothing happens for money that is not on an open check, such as an ordinary refund.
 */
export async function noteReturned(
  ctx: Ctx,
  input: { paymentId: string; refundId: string; amountFils: number },
): Promise<void> {
  const paid = await ctx.tx
    .selectFrom('ordering.checkPayment as p')
    .innerJoin('ordering.guestCheck as c', 'c.id', 'p.checkId')
    .select(['p.checkId', 'p.method', 'c.orderId'])
    .where('p.paymentId', '=', input.paymentId)
    .where('p.returnsPaymentId', 'is', null)
    .where('c.status', '=', 'open')
    .executeTakeFirst()
  if (!paid) return
  await lockOrder(ctx, paid.orderId)
  await ctx.tx
    .insertInto('ordering.checkPayment')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      checkId: paid.checkId,
      paymentId: input.refundId,
      returnsPaymentId: input.paymentId,
      method: paid.method,
      amountFils: -input.amountFils,
      tipFils: 0,
      paidAt: ctx.now.toISOString(),
    })
    .execute()
  await touched(ctx, paid.orderId)
}
