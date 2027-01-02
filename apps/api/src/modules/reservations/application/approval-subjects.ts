/** What a manager is asked about, read from this module's own records. */
import { reservationsApi } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { describeApproval } from '../../identity/index.ts'
import { aheadOrder, orderStake } from '../../ordering/index.ts'

const booking = (ctx: Ctx, id: string) =>
  ctx.tx
    .selectFrom('reservations.reservation')
    .select(['name', 'partySize', 'startsAt', 'minSpendFils', 'orderId'])
    .where('id', '=', id)
    .executeTakeFirst()

const said = (name: string, people: number, at: string) =>
  `${name} · ${people} · ${at.slice(0, 16).replace('T', ' ')}`

export function describeReservationsApprovals(): void {
  describeApproval(reservationsApi.aheadCannotServe, async (ctx, { params, body }) => {
    const row = await ctx.tx
      .selectFrom('reservations.reservation')
      .select(['name', 'aheadOrderId'])
      .where('id', '=', params.id)
      .executeTakeFirst()
    if (!row?.aheadOrderId) return null
    const { lines } = await aheadOrder(ctx, row.aheadOrderId)
    const dishes = lines.filter((l) => body.lineIds.includes(l.id))
    return {
      name: [row.name, ...dishes.map((l) => l.name)].join(' · '),
      amountFils: dishes.reduce((sum, l) => sum + l.amountFils, 0),
    }
  })
  describeApproval(reservationsApi.overbook, async (ctx, { body }) => {
    if ('book' in body && body.book) {
      const { name, partySize, date, time } = body.book
      return { name: `${name} · ${partySize} · ${date} ${time}` }
    }
    const row = 'reservationId' in body ? await booking(ctx, body.reservationId) : undefined
    return row ? { name: said(row.name, row.partySize, new Date(row.startsAt).toISOString()) } : null
  })
  describeApproval(reservationsApi.shortfall, async (ctx, { params }) => {
    const row = await ctx.tx
      .selectFrom('reservations.reservation')
      .select(['name', 'minSpendFils'])
      .where('orderId', '=', params.id)
      .executeTakeFirst()
    const stake = await orderStake(ctx, params.id)
    if (!row || !stake) return null
    return { name: row.name, amountFils: Math.max(0, (row.minSpendFils ?? 0) - stake.totalFils) }
  })
}
