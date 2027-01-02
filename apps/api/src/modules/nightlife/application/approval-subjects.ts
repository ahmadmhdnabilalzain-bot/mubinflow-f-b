/** What a manager is asked about, read from this module's own records. */
import { nightlifeApi } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { describeApproval } from '../../identity/index.ts'
import { orderStake } from '../../ordering/index.ts'

const tab = (ctx: Ctx, id: string) =>
  ctx.tx.selectFrom('nightlife.tab').select(['name', 'orderId']).where('id', '=', id).executeTakeFirst()

/** A tab's name and what is still open on it: what is kept, given up or left unpaid. */
async function tabStake(ctx: Ctx, id: string) {
  const row = await tab(ctx, id)
  const stake = row && (await orderStake(ctx, row.orderId))
  return row && stake ? { name: row.name, amountFils: stake.openFils } : null
}

/** What a table with a minimum is still short of: what is charged, or let go. */
async function missing(ctx: Ctx, where: { id: string } | { orderId: string }) {
  let query = ctx.tx.selectFrom('nightlife.vipBooking').select(['name', 'minSpendFils', 'orderId'])
  query = 'id' in where ? query.where('id', '=', where.id) : query.where('orderId', '=', where.orderId)
  const row = await query.executeTakeFirst()
  const stake = row?.orderId ? await orderStake(ctx, row.orderId) : null
  return row && stake ? { name: row.name, amountFils: Math.max(0, row.minSpendFils - stake.totalFils) } : null
}

export function describeNightlifeApprovals(): void {
  describeApproval(nightlifeApi.cancelEntry, async (ctx, { params }) => {
    const entry = await ctx.tx
      .selectFrom('nightlife.listEntry')
      .select('name')
      .where('id', '=', params.id)
      .executeTakeFirst()
    if (!entry) return null
    const ticket = await ctx.tx
      .selectFrom('nightlife.doorBill')
      .select('amountFils')
      .where('entryId', '=', params.id)
      .where('paidAt', 'is', null)
      .executeTakeFirst()
    return { name: entry.name, ...(ticket ? { amountFils: ticket.amountFils } : {}) }
  })
  describeApproval(nightlifeApi.admit, async (ctx, { params, body }) => {
    const event = await ctx.tx
      .selectFrom('nightlife.event')
      .select(['name', 'nameAr', 'coverFils'])
      .where('id', '=', params.id)
      .executeTakeFirst()
    if (!event) return null
    const people = body.people ?? 1
    return {
      name: `${event.name} · ${people}`,
      nameAr: event.nameAr && `${event.nameAr} · ${people}`,
      amountFils: body.charge ? event.coverFils * people : 0,
    }
  })
  describeApproval(nightlifeApi.shortfall, (ctx, { params }) => missing(ctx, { id: params.id }))
  describeApproval(nightlifeApi.tillShortfall, (ctx, { params }) => missing(ctx, { orderId: params.id }))
  describeApproval(nightlifeApi.keepTab, (ctx, { params }) => tabStake(ctx, params.id))
  describeApproval(nightlifeApi.writeOffTab, (ctx, { params }) => tabStake(ctx, params.id))
  describeApproval(nightlifeApi.walkOut, (ctx, { params }) => tabStake(ctx, params.id))
  describeApproval(nightlifeApi.endShisha, async (ctx, { params }) => {
    const session = await ctx.tx
      .selectFrom('nightlife.shishaSession')
      .select(['label', 'depositFils'])
      .where('id', '=', params.id)
      .executeTakeFirst()
    return session ? { name: session.label, amountFils: session.depositFils } : null
  })
}
