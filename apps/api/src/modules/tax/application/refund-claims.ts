import { RefundClaims } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'

const KEY = 'tax.refund_claims'

export const refundClaims = (ctx: Ctx): Promise<RefundClaims> =>
  ctx.setting(KEY, RefundClaims, { openFor: [] })

export async function saveRefundClaim(
  ctx: Ctx,
  input: { periodTo: string; open: boolean },
): Promise<RefundClaims> {
  await ctx.lock(KEY)
  const others = (await refundClaims(ctx)).openFor.filter((day) => day !== input.periodTo)
  const next = { openFor: (input.open ? [...others, input.periodTo] : others).sort() }
  await ctx.saveSetting(KEY, next, null)
  await ctx.audit('tax.refund_claim_marked', { details: { ...input } })
  await ctx.live('tax', { branchId: null })
  return next
}
