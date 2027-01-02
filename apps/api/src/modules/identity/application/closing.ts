import type { Ctx } from '../../../platform/context.ts'

/**
 * Closes the company for good: nobody signs in any more, and what identifies the people who could is removed. Their
 * names stay, because invoices, the books and the activity log refer to them and have to be kept.
 */
export async function closeCompany(ctx: Ctx): Promise<void> {
  await ctx.tx
    .updateTable('identity.appUser')
    .set({
      status: 'disabled',
      email: null,
      phone: null,
      passwordHash: null,
      pinHash: null,
      totpSecret: null,
    })
    .execute()
  await ctx.tx
    .updateTable('identity.device')
    .set({ revokedAt: ctx.now.toISOString() })
    .where('revokedAt', 'is', null)
    .execute()
  await ctx.tx
    .updateTable('platform.session')
    .set({ revokedAt: ctx.now.toISOString() })
    .where('companyId', '=', ctx.companyId)
    .where('revokedAt', 'is', null)
    .execute()
  await ctx.tx
    .updateTable('identity.company')
    .set({ status: 'closed' })
    .where('id', '=', ctx.companyId)
    .execute()
  await ctx.audit('identity.company_closed', { entity: 'company', entityId: ctx.companyId })
}
