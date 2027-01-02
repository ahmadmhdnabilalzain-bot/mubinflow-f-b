import type { CollectAccountInput } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { collectFromAccount } from '../../ledger/index.ts'
import { bookMoney, findPayment, today } from './money.ts'
import { myShift, requireShift } from './shift.ts'

/** A company pays what it signed for, at the till: the money goes into the shift like any other. */
export async function collectAccount(ctx: Ctx, accountId: string, input: CollectAccountInput): Promise<void> {
  await ctx.lock(`payments.account:${input.paymentId}`)
  const before = await findPayment(ctx, input.paymentId)
  if (before) {
    if (before.purpose === 'house_account' && before.referenceId === accountId) return
    throw invalid('payment_reused', 'This payment number was used for something else')
  }
  // A transfer is money the till never sees.
  if (input.method === 'bank_transfer') await ctx.allow('payments.on_account')
  const shift = input.method === 'cash' ? await requireShift(ctx) : await myShift(ctx)
  const { name } = await collectFromAccount(ctx, {
    accountId,
    paymentId: input.paymentId,
    amountFils: input.amountFils,
    date: await today(ctx),
  })
  await bookMoney(ctx, {
    paymentId: input.paymentId,
    purpose: 'house_account',
    method: input.method,
    amountFils: input.amountFils,
    tipFils: 0,
    referenceId: accountId,
    guestId: null,
    staffId: ctx.actor.id,
    shiftId: shift?.id ?? null,
    detail: name,
  })
  await ctx.audit('payments.account_collected', {
    entity: 'payment',
    entityId: input.paymentId,
    details: { amountFils: input.amountFils, method: input.method, name },
  })
}
