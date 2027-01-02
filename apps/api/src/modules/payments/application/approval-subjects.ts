/** What a manager is asked about, read from this module's own records. */
import { paymentsApi } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { planStake, subscriptionStake } from '../../guests/index.ts'
import { describeApproval } from '../../identity/index.ts'
import { houseAccountName } from '../../ledger/index.ts'
import { checkStake } from '../../ordering/index.ts'
import { invoiceStake } from '../../tax/index.ts'

const attempt = async (ctx: Ctx, id: string) => {
  const row = await ctx.tx
    .selectFrom('payments.attempt')
    .select(['checkId', 'amountFils', 'tipFils'])
    .where('id', '=', id)
    .executeTakeFirst()
  if (!row) return null
  const bill = row.checkId ? await checkStake(ctx, row.checkId) : null
  return { name: bill?.name ?? '', amountFils: row.amountFils + row.tipFils }
}

/** A payment already taken, such as a deposit or what was paid for a gift card. */
const taken = async (ctx: Ctx, id: string) => {
  const row = await ctx.tx
    .selectFrom('payments.payment')
    .select(['amountFils', 'detail'])
    .where('id', '=', id)
    .executeTakeFirst()
  return row ? { name: row.detail ?? '', amountFils: row.amountFils } : null
}

const shift = async (ctx: Ctx, id: string) => {
  const row = await ctx.tx
    .selectFrom('payments.shift')
    .select(['drawer', 'userName', 'businessDay'])
    .where('id', '=', id)
    .executeTakeFirst()
  return row ? { name: `${row.drawer} · ${row.userName} · ${row.businessDay}` } : null
}

export function describePaymentsApprovals(): void {
  describeApproval(paymentsApi.collectAccount, async (ctx, { params, body }) => {
    const name = await houseAccountName(ctx, params.id)
    return name === null ? null : { name, amountFils: body.amountFils }
  })
  describeApproval(paymentsApi.pay, async (ctx, { params, body }) => {
    const bill = await checkStake(ctx, params.id)
    return bill && { name: bill.name, amountFils: body.amountFils + (body.tipFils ?? 0) }
  })
  describeApproval(paymentsApi.cardResult, (ctx, { params }) => attempt(ctx, params.id))
  describeApproval(paymentsApi.resolve, (ctx, { params }) => attempt(ctx, params.id))
  describeApproval(paymentsApi.refundDeposit, (ctx, { params }) => taken(ctx, params.id))
  describeApproval(paymentsApi.refundValue, (ctx, { params }) => taken(ctx, params.id))
  describeApproval(paymentsApi.showCode, (ctx, { params }) => taken(ctx, params.id))
  describeApproval(paymentsApi.subscribe, async (ctx, { body }) => {
    const plan = await planStake(ctx, body.planId)
    return plan && { name: plan.name, nameAr: plan.nameAr, amountFils: plan.priceFils }
  })
  describeApproval(paymentsApi.renewSubscription, async (ctx, { params }) => {
    const plan = await subscriptionStake(ctx, params.id)
    return plan && { name: plan.name, nameAr: plan.nameAr, amountFils: plan.priceFils }
  })
  describeApproval(paymentsApi.sellValue, async (_ctx, { body }) => ({
    name: body.label ?? '',
    amountFils: body.amountFils,
  }))
  describeApproval(paymentsApi.drawer, async (_ctx, { body }) => ({ amountFils: body.amountFils ?? 0 }))
  describeApproval(paymentsApi.shiftReport, (ctx, { params }) => shift(ctx, params.id))
  describeApproval(paymentsApi.printReport, async (ctx, { body }) =>
    'shiftId' in body && body.shiftId ? shift(ctx, String(body.shiftId)) : {},
  )
  describeApproval(paymentsApi.refund, (ctx, { params, body }) => invoiceStake(ctx, params.id, body.lines))
  describeApproval(paymentsApi.reopen, (ctx, { params }) => invoiceStake(ctx, params.id))
  describeApproval(paymentsApi.giveBackExcess, async (ctx, { params }) => {
    const bill = await checkStake(ctx, params.id)
    return bill && { name: bill.name, amountFils: Math.max(0, -bill.openFils) }
  })
}
