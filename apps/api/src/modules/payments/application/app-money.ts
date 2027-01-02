import type { EventPayload } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'

// Money a delivery app took for the venue, listed beside the payments. The books are kept from the invoice and the
// app's payout file; these rows only show it.

async function write(
  ctx: Ctx,
  row: {
    id: string
    kind: 'payment' | 'refund'
    amountFils: number
    businessDay: string
    appName: string
    about: string | null
  },
) {
  await ctx.tx
    .insertInto('payments.appMoney')
    .values({ ...row, companyId: ctx.companyId, branchId: ctx.branch, at: ctx.now.toISOString() })
    .onConflict((c) => c.doNothing())
    .execute()
}

export const noteAppSale = (ctx: Ctx, sale: EventPayload<'channels.app_sale'>) =>
  write(ctx, {
    id: sale.paymentId,
    kind: 'payment',
    amountFils: sale.amountFils,
    businessDay: sale.businessDay,
    appName: sale.appName,
    about: sale.invoiceNumber,
  })

/** The reason of an app refund is the app's name (`channels` says so). */
export async function noteAppRefund(ctx: Ctx, refund: EventPayload<'payments.refunded'>): Promise<void> {
  if (refund.method !== 'aggregator') return
  await write(ctx, {
    id: refund.refundId,
    kind: 'refund',
    amountFils: refund.amountFils,
    businessDay: refund.businessDay,
    appName: refund.reason ?? '',
    about: null,
  })
}
