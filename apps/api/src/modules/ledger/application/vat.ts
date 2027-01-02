import type { Ctx } from '../../../platform/context.ts'
import { entityAt } from '../../identity/index.ts'

/**
 * The VAT a purchase lets the company claim back. Without a TRN there is none: what was paid as VAT is part of the
 * cost. Every place that books VAT on money going out asks here.
 */
export async function claimableVat(
  ctx: Ctx,
  vatFils: number,
  branchId: string | null = ctx.branchId,
): Promise<number> {
  return (await entityAt(ctx, branchId)).trn ? vatFils : 0
}
