import type { BodyOf, guestOrderingApi } from '@mubinflow/contracts'
import type { Ctx } from '../../../../platform/context.ts'
import { conflict, notFound } from '../../../../platform/errors.ts'
import { heldForBill, onlinePayment, startOnlinePayment } from '../../../payments/index.ts'
import { amountToPay, paysByPhone } from '../../domain/guest.ts'
import { assertInCharge, loadState, lockOpenOrder } from '../state.ts'
import { receiptToken } from './receipt.ts'
import { shopSettings } from './shop.ts'
import { assertNotOver, blockedBy, lockVisit, modeOf, peekVisit, standing, visitData } from './visit.ts'

/** A tip larger than the payment and fifty dirhams is a typing mistake. */
const mostTip = (amountFils: number) => Math.max(amountFils, 5_000)

/** Opens the gateway's page for all, some or part of what is still open on the guest's own bill. */
export async function payBill(
  ctx: Ctx,
  input: BodyOf<typeof guestOrderingApi.pay>,
): Promise<{ paymentId: string; payUrl: string }> {
  await assertInCharge(ctx)
  const data = visitData(ctx)
  const visit = await lockVisit(ctx)
  const at = await standing(ctx, visit)
  assertNotOver(at)
  const waiting = visit.orderId
    ? await ctx.tx
        .selectFrom('ordering.guestOrder')
        .select(['status', 'payBy'])
        .where('id', '=', visit.orderId)
        .executeTakeFirst()
    : undefined
  // Also in the minute before the order is taken off: a page opened now would only race with that.
  if (waiting?.payBy && (waiting.status === 'cancelled' || waiting.payBy <= ctx.now.toISOString())) {
    throw conflict('not_paid_in_time', 'The order was not paid in time. Please order again')
  }
  const payFirst = waiting?.status === 'open' && waiting.payBy !== null
  const allowed =
    data.place === 'table'
      ? paysByPhone(await modeOf(ctx, data)) && !(await blockedBy(ctx, visit, at))
      : data.place === 'shop' && (payFirst || (await shopSettings(ctx)).onlinePayment)
  if (!allowed) throw conflict('pay_with_staff', 'Please pay our staff')
  // Part of the money does not start the kitchen, so it is all of it or nothing.
  if (payFirst && input.pay.what !== 'all') throw conflict('pay_all_first', 'Pay the whole order to send it')
  if (!at.orderId) throw conflict('nothing_to_pay', 'There is nothing to pay yet')
  const order = await lockOpenOrder(ctx, at.orderId)
  const state = await loadState(ctx, order)
  const check = state.checks.find((c) => c.openFils > 0 && c.shares.length > 0)
  if (!check) throw conflict('nothing_to_pay', 'There is nothing to pay')
  const openFils = Math.max(0, check.openFils - (await heldForBill(ctx, order.id)))
  const amountFils = amountToPay(input.pay, {
    openFils,
    totalFils: check.totals.totalFils,
    lines: check.shares,
  })
  if (amountFils <= 0) throw conflict('nothing_to_pay', 'There is nothing to pay')

  const started = await startOnlinePayment(ctx, {
    purpose: 'check',
    checkId: check.row.id,
    reference: ctx.actor.id as string,
    amountFils,
    tipFils: Math.min(input.tipFils, mostTip(amountFils)),
    returnPath: data.path,
    language: input.language,
  })
  await ctx.tx
    .updateTable('ordering.guestVisit')
    .set({
      orderId: order.id,
      paymentIds: [...new Set([...visit.paymentIds, started.paymentId])].slice(-20),
    })
    .where('id', '=', visit.id)
    .execute()
  return started
}

/** Asks whether the money arrived. Only about payments this phone started. */
export async function paymentState(ctx: Ctx, paymentId: string) {
  const visit = await peekVisit(ctx)
  if (!visit?.paymentIds.includes(paymentId)) throw notFound('Payment')
  const payment = await onlinePayment(ctx, paymentId)
  return {
    state: payment.state,
    ...(payment.returned ? { returned: true } : {}),
    amountFils: payment.amountFils,
    tipFils: payment.tipFils,
    receiptToken: payment.invoiceId ? await receiptToken(ctx, payment.invoiceId) : null,
  }
}
