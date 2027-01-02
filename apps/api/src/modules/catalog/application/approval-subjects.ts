/** What a manager is asked about, read from this module's own records. */
import { catalogApi } from '@mubinflow/contracts'
import { describeApproval } from '../../identity/index.ts'

export function describeCatalogApprovals(): void {
  describeApproval(catalogApi.publishMenu, async (ctx, { params }) => {
    const menu = await ctx.tx
      .selectFrom('catalog.menu')
      .select(['name', 'nameAr'])
      .where('id', '=', params.id)
      .executeTakeFirst()
    return menu ?? null
  })
}
