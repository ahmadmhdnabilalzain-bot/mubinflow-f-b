/** What a manager is asked about, read from this module's own records. */
import { canteenApi, hotelApi } from '@mubinflow/contracts'
import { describeApproval } from '../../identity/index.ts'
import { checkStake } from '../../ordering/index.ts'

export function describeSegmentsApprovals(): void {
  describeApproval(hotelApi.chargeRoom, async (_ctx, { body }) => ({
    name: `${body.room} · ${body.guestName}`,
    amountFils: body.amountFils + (body.tipFils ?? 0),
  }))
  describeApproval(hotelApi.chargePackage, async (ctx, { params, body }) => {
    const bill = await checkStake(ctx, params.id)
    return bill ? { name: `${body.room} · ${bill.name}`, amountFils: bill.openFils } : null
  })
  describeApproval(canteenApi.giveBack, async (ctx, { params, body }) => {
    const account = await ctx.tx
      .selectFrom('segments.mealAccount')
      .select('name')
      .where('id', '=', params.id)
      .executeTakeFirst()
    return account ? { name: account.name, amountFils: body.amountFils } : null
  })
}
