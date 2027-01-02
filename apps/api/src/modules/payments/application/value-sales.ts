import type { PaymentMethod, SellValueInput, ValueSale } from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid } from '../../../platform/errors.ts'
import { openDrawer } from '../../devices/index.ts'
import { codeForSale, issue, listValue } from '../../guests/index.ts'
import { assertSelling, getBranch } from '../../identity/index.ts'
import { bookMoney, findPayment } from './money.ts'
import { myShift, requireShift } from './shift.ts'

const ASK_AGAIN_MS = 10 * 60_000

/** A pass is booked with the gift cards: both are money for something later. */
const purposeOf = (kind: 'gift_card' | 'store_credit' | 'pass') =>
  kind === 'store_credit' ? 'store_credit' : 'gift_card'

const lockSale = (ctx: Ctx, paymentId: string) => ctx.lock(`payments.value_sale:${paymentId}`)

/** Until when the person who sold it may be given the code again, or null for anybody else. */
export const codeStillTheirs = (
  ctx: Ctx,
  sale: { branchId: string; takenBy: string | null; takenAt: string },
): Date | null => {
  const until = new Date(Date.parse(sale.takenAt) + ASK_AGAIN_MS)
  return sale.branchId === ctx.branch && sale.takenBy === ctx.actor.id && ctx.now <= until ? until : null
}

/** Takes the money for a gift card or for credit, and makes it. Sent again, it answers the same. */
export async function sellValue(ctx: Ctx, input: z.output<typeof SellValueInput>) {
  // Whoever sells a pass says what ten coffees cost, so it takes the right to give credit. Asked before anything
  // is answered, so that asking again is no way round it.
  if (input.kind === 'pass') {
    await ctx.allow('guests.credit')
    if (!input.uses) throw invalid('uses_needed', 'Say how many times it can be used')
    // Every use is worth at least a dirham, so what it covers can always be paid.
    if (input.amountFils < input.uses * 100) {
      throw invalid('pass_price_low', 'The price is less than AED 1 for each use')
    }
  }
  await lockSale(ctx, input.paymentId)
  const code = await codeForSale(ctx, input.paymentId)
  const before = await findPayment(ctx, input.paymentId)
  if (before) {
    // The code is money: it is shown again only to the till that just sold it, when the answer was lost.
    if (
      !codeStillTheirs(ctx, before) ||
      before.purpose !== purposeOf(input.kind) ||
      before.amountFils !== input.amountFils
    ) {
      throw invalid('payment_reused', 'This payment number was used for something else')
    }
    return { paymentId: input.paymentId, accountId: before.referenceId, code }
  }
  await assertSelling(ctx)
  if ((await getBranch(ctx, ctx.branch)).status === 'closed') {
    throw conflict('branch_paused', 'This branch is paused and is not selling')
  }
  // A transfer is money the till never sees.
  if (input.method === 'bank_transfer') await ctx.allow('payments.on_account')
  const shift = input.method === 'cash' ? await requireShift(ctx) : await myShift(ctx)
  const { id: accountId } = await issue(
    ctx,
    {
      kind: input.kind,
      amount: input.kind === 'pass' ? (input.uses as number) : input.amountFils,
      paidFils: input.amountFils,
      menuItemIds: input.menuItemIds,
      guestId: input.guestId,
      label: input.label,
      expiresOn: input.expiresOn,
    },
    { origin: 'sold', code },
  )
  await bookMoney(ctx, {
    paymentId: input.paymentId,
    purpose: purposeOf(input.kind),
    method: input.method,
    amountFils: input.amountFils,
    tipFils: 0,
    referenceId: accountId,
    guestId: input.guestId ?? null,
    staffId: ctx.actor.id,
    shiftId: shift?.id ?? null,
    detail: input.detail ?? null,
  })
  await ctx.audit('payments.value_sold', {
    entity: 'payment',
    entityId: input.paymentId,
    details: { kind: input.kind, amountFils: input.amountFils, method: input.method },
  })
  if (input.method === 'cash') await openDrawer(ctx, { reason: 'cash_sale', key: input.paymentId })
  return { paymentId: input.paymentId, accountId, code }
}

/** The latest sales of this branch, with what can still be given back. */
export async function valueSales(ctx: Ctx): Promise<ValueSale[]> {
  const sales = await ctx.tx
    .selectFrom('payments.payment')
    .select(['id', 'takenAt', 'method', 'amountFils', 'referenceId', 'takenByName'])
    .where('branchId', '=', ctx.branch)
    .where('purpose', 'in', ['gift_card', 'store_credit'])
    .orderBy('takenAt', 'desc')
    .limit(50)
    .execute()
  const accounts = new Map((await listValue(ctx)).map((a) => [a.id, a]))
  return sales.flatMap((s) => {
    const account = accounts.get(s.referenceId)
    if (!account) return []
    return [
      {
        paymentId: s.id,
        takenAt: s.takenAt,
        method: s.method as PaymentMethod,
        amountFils: s.amountFils,
        leftFils: Math.min(s.amountFils, Math.max(0, account.owedFils)),
        kind: account.kind,
        codeEnd: account.codeEnd,
        guestName: account.guestName,
        by: s.takenByName,
      },
    ]
  })
}
