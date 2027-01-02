/** What a manager is asked about, read from this module's own records. */
import { channelsApi } from '@mubinflow/contracts'
import { describeApproval } from '../../identity/index.ts'

export function describeChannelsApprovals(): void {
  describeApproval(channelsApi.cancel, async (ctx, { params }) => {
    const order = await ctx.tx
      .selectFrom('channels.appOrder')
      .select(['code', 'ref', 'totalFils'])
      .where('id', '=', params.id)
      .executeTakeFirst()
    return order ? { name: order.code ?? order.ref, amountFils: order.totalFils } : null
  })
  describeApproval(channelsApi.giveFloat, async (ctx, { params, body }) => {
    const driver = await ctx.tx
      .selectFrom('channels.driver')
      .select('name')
      .where('id', '=', params.id)
      .executeTakeFirst()
    return driver ? { name: driver.name, amountFils: body.amountFils } : null
  })
}
