import type { RenewInput, SubscribeInput } from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { codeForSale, mealPlan, nextMonth, renewed, startSubscription } from '../../guests/index.ts'
import { findPayment } from './money.ts'
import { sellValue } from './value-sales.ts'

/*
 * A month of a coffee or meal plan is sold as a prepaid pass, at the price the manager set for the plan, so the
 * cashier needs no leave to price it. The money, the books and the VAT on each use are those of a pass.
 */

const passFor = async (
  ctx: Ctx,
  planId: string,
  guestId: string,
  input: { paymentId: string; method: 'cash' | 'card' | 'bank_transfer' },
) => {
  const plan = await mealPlan(ctx, planId)
  return sellValue(
    ctx,
    {
      paymentId: input.paymentId,
      kind: 'pass',
      uses: plan.uses,
      menuItemIds: plan.menuItemIds,
      amountFils: plan.priceFils,
      method: input.method,
      guestId,
      label: plan.name,
    },
    { priced: true },
  )
}

export async function subscribe(ctx: Ctx, input: z.output<typeof SubscribeInput>) {
  // Asked again after a lost answer, no second subscription is made.
  const again = await findPayment(ctx, input.paymentId)
  const sale = await passFor(ctx, input.planId, input.guestId, input)
  if (again) {
    const row = await ctx.tx
      .selectFrom('payments.subscriptionSale')
      .select('subscriptionId')
      .where('id', '=', input.paymentId)
      .executeTakeFirstOrThrow()
    return { subscriptionId: row.subscriptionId, code: sale.code }
  }
  const { id } = await startSubscription(ctx, {
    planId: input.planId,
    guestId: input.guestId,
    accountId: sale.accountId,
  })
  await noteSale(ctx, input.paymentId, id)
  return { subscriptionId: id, code: sale.code }
}

export async function renewSubscription(ctx: Ctx, id: string, input: z.output<typeof RenewInput>) {
  await ctx.lock(`payments.subscription:${id}`)
  // Asked again after a lost answer: the month is paid, and no second one is taken.
  if (await findPayment(ctx, input.paymentId)) return { code: await codeForSale(ctx, input.paymentId) }
  const next = await nextMonth(ctx, id)
  const sale = await passFor(ctx, next.planId, next.guestId, input)
  await renewed(ctx, id, sale.accountId, next.period)
  await noteSale(ctx, input.paymentId, id)
  return { code: sale.code }
}

const noteSale = (ctx: Ctx, paymentId: string, subscriptionId: string) =>
  ctx.tx
    .insertInto('payments.subscriptionSale')
    .values({
      id: paymentId,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      subscriptionId,
    })
    .execute()
