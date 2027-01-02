/** What a manager is asked about, read from this module's own records. */
import { purchasingApi } from '@mubinflow/contracts'
import { describeApproval } from '../../identity/index.ts'

export function describePurchasingApprovals(): void {
  describeApproval(purchasingApi.postBill, async (ctx, { body }) => {
    const supplier = await ctx.tx
      .selectFrom('purchasing.supplier')
      .select(['name', 'nameAr'])
      .where('id', '=', body.supplierId)
      .executeTakeFirst()
    if (!supplier) return null
    // As typed: net of each line, and the tax on it.
    const amountFils = (body.lines ?? []).reduce((sum, l) => sum + (l.netFils ?? 0) + (l.vatFils ?? 0), 0)
    const name = `${supplier.name} · ${body.number}`
    return { name, nameAr: supplier.nameAr && `${supplier.nameAr} · ${body.number}`, amountFils }
  })
}
