import type { Ctx } from '../../../platform/context.ts'

/** Called when a supplier is switched off. Switching them on again does not bring the link back. */
export async function endSupplierLink(ctx: Ctx, supplierId: string): Promise<void> {
  await ctx.tx
    .updateTable('purchasing.supplierLink')
    .set({ endedAt: ctx.now.toISOString() })
    .where('supplierId', '=', supplierId)
    .where('revokedAt', 'is', null)
    .where('endedAt', 'is', null)
    .execute()
}
