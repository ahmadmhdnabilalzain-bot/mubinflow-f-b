import type { Ctx } from '../../../platform/context.ts'
import { getCompany } from '../../identity/index.ts'

/**
 * The VAT a purchase lets the company claim back. Without a TRN there is none: what was paid as VAT is part of the
 * cost. Every place that books VAT on money going out asks here.
 */
export async function claimableVat(ctx: Ctx, vatFils: number): Promise<number> {
  return (await getCompany(ctx)).trn ? vatFils : 0
}
