import { type PeriodRecords, RefundClaims } from '@mubinflow/contracts'
import { vatRecordsKeptUntil } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'

const KEY = 'tax.refund_claims'

const refundClaims = (ctx: Ctx): Promise<RefundClaims> => ctx.setting(KEY, RefundClaims, { openFor: [] })

const recordsOf = (periodTo: string, claimOpen: boolean): PeriodRecords => ({
  claimOpen,
  keptUntil: vatRecordsKeptUntil(periodTo, claimOpen),
})

export async function periodRecords(ctx: Ctx, periodTo: string): Promise<PeriodRecords> {
  return recordsOf(periodTo, (await refundClaims(ctx)).openFor.includes(periodTo))
}

export async function saveRefundClaim(
  ctx: Ctx,
  input: { periodTo: string; open: boolean },
): Promise<PeriodRecords> {
  await ctx.lock(KEY)
  const others = (await refundClaims(ctx)).openFor.filter((day) => day !== input.periodTo)
  const next = { openFor: (input.open ? [...others, input.periodTo] : others).sort() }
  await ctx.saveSetting(KEY, next, null)
  await ctx.audit('tax.refund_claim_marked', { details: { ...input } })
  await ctx.live('tax', { branchId: null })
  return recordsOf(input.periodTo, input.open)
}
