import type { CardTip } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { bookMoney, findPayment, lockCheckMoney, today } from './money.ts'
import { myShift } from './shift.ts'

/** Everything the card paid has been given back, or is set aside to be. */
const givenBack = sql`p.amount_fils <= coalesce((select sum(f.amount_fils) from payments.refund f
    where f.payment_id = p.id), 0)
  + coalesce((select sum((part ->> 'fils')::int) from payments.owed_refund o, jsonb_array_elements(o.parts) part
    where o.check_id = p.check_id and (part ->> 'paymentId')::uuid = p.id
      and not exists (select 1 from payments.refund h where h.request_id = o.id)), 0)`

/** Today's card payments of bills that the card company has not paid out: a slip may still carry a tip. */
export async function cardTips(ctx: Ctx, paymentId?: string): Promise<CardTip[]> {
  const day = await today(ctx)
  const { rows } = await sql<CardTip>`
    select p.id as payment_id, p.taken_at, p.taken_by_name as by, p.amount_fils, r.number as invoice_number,
      p.tip_fils + coalesce((select sum(a.tip_fils) from payments.payment a where a.tips_payment_id = p.id), 0)::int
        as tip_fils
    from payments.payment p
    left join lateral (
      select number from payments.receipt where check_id = p.check_id order by at desc limit 1
    ) r on true
    where p.branch_id = ${ctx.branch} and p.method = 'card' and p.purpose = 'check'
      and p.tips_payment_id is null and p.business_day = ${day}
      -- Money that went back has no slip to carry a tip.
      and p.amount_fils > coalesce((select sum(f.amount_fils) from payments.refund f where f.payment_id = p.id), 0)
      and not exists (select 1 from payments.settlement_item s where s.item_id = p.id)
      and not (${givenBack})
      ${paymentId ? sql`and p.id = ${paymentId}` : sql``}
    order by p.taken_at desc, p.id desc
    limit 100
  `.execute(ctx.tx)
  return rows
}

/** Adds the tip from the slip. Sent again with the same number, nothing more is added. */
export async function addCardTip(
  ctx: Ctx,
  paymentId: string,
  input: { adjustId: string; tipFils: number },
): Promise<void> {
  const original = await findPayment(ctx, paymentId)
  if (!original?.checkId || original.branchId !== ctx.branch || original.tipsPaymentId) {
    throw notFound('Payment')
  }
  await lockCheckMoney(ctx, original.checkId)
  const before = await findPayment(ctx, input.adjustId)
  if (before) {
    if (before.tipsPaymentId !== paymentId || before.tipFils !== input.tipFils) {
      throw invalid('payment_reused', 'This payment number was used for something else')
    }
    return
  }
  if (original.method !== 'card' || original.purpose !== 'check') throw notFound('Payment')
  if (original.businessDay !== (await today(ctx))) {
    throw conflict('tip_late', 'A tip can be added on the day the card was taken only')
  }
  const { rows } = await sql<{ back: boolean }>`
    select ${givenBack} as back from payments.payment p where p.id = ${paymentId}
  `.execute(ctx.tx)
  if (rows[0]?.back) throw conflict('tip_given_back', 'This bill was given back. No tip can be added')
  const [open] = await cardTips(ctx, paymentId)
  if (!open) throw conflict('tip_paid_out', 'The card company has already paid this one out')
  if (open.tipFils + input.tipFils > original.amountFils) {
    throw invalid('tip_large', 'The tip is more than the bill. Check the slip')
  }
  await bookMoney(
    ctx,
    {
      paymentId: input.adjustId,
      purpose: 'check',
      method: 'card',
      amountFils: 0,
      tipFils: input.tipFils,
      checkId: original.checkId,
      guestId: original.guestId,
      staffId: original.staffId,
      shiftId: (await myShift(ctx))?.id ?? null,
      tipsPaymentId: paymentId,
    },
    { orderId: original.orderId, invoiceId: original.invoiceId },
  )
  await ctx.audit('payments.tip_added', {
    entity: 'payment',
    entityId: paymentId,
    details: { tipFils: input.tipFils },
  })
}
