import type { NightReport } from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { getBranch } from '../../identity/index.ts'
import { orderView } from '../../ordering/index.ts'
import { commission, firstEntries } from '../domain/rules.ts'
import { movementsOf, viewEvents } from './events.ts'
import { eventRow } from './shared.ts'

export async function nightReport(ctx: Ctx, eventId: string): Promise<NightReport> {
  const row = await eventRow(ctx, eventId)
  const [event] = await viewEvents(ctx, [row])
  const day = row.businessDate
  const sum = (values: readonly number[]) => values.reduce((s, v) => s + v, 0)

  const sales = await ctx.tx
    .selectFrom('nightlife.nightSale')
    .select('netFils')
    .where('branchId', '=', ctx.branch)
    .where('businessDate', '=', day)
    .execute()
  const covers = await ctx.tx
    .selectFrom('nightlife.doorBill')
    .select(['amountFils', 'paidAt'])
    .where('eventId', '=', eventId)
    .execute()
  // Cover not yet paid, of people who are already in.
  const unpaid = await ctx.tx
    .selectFrom('nightlife.doorBill as b')
    .select(['b.amountFils', 'b.people'])
    .where('b.eventId', '=', eventId)
    .where('b.paidAt', 'is', null)
    .where('b.kind', '=', 'cover')
    .execute()
  const refusals = await ctx.tx
    .selectFrom('nightlife.refusal')
    .select('people')
    .where('eventId', '=', eventId)
    .execute()
  const comps = await ctx.tx
    .selectFrom('nightlife.comp')
    .select('valueFils')
    .where('branchId', '=', ctx.branch)
    .where('businessDate', '=', day)
    .execute()
  const { closingHour } = await getBranch(ctx, ctx.branch)
  const walkouts = await ctx.tx
    .selectFrom('nightlife.tab')
    .select(['walkoutFils', 'openedAt'])
    .where('branchId', '=', ctx.branch)
    .where('walkoutFils', '>', 0)
    .execute()

  const stillOpen = await ctx.tx
    .selectFrom('nightlife.tab')
    .select(['orderId', 'name', 'openedAt', 'holdState', 'holdFils', 'keptReason'])
    .where('branchId', '=', ctx.branch)
    .where('status', '=', 'open')
    .orderBy('openedAt')
    .execute()
  const openTabs: NightReport['openTabs'] = []
  for (const tab of stillOpen) {
    if (businessDay(new Date(tab.openedAt), closingHour) !== day) continue
    openTabs.push({
      name: tab.name,
      openFils: (await orderView(ctx, tab.orderId)).openFils,
      holdFils: tab.holdState === 'held' ? tab.holdFils : 0,
      keptReason: tab.keptReason,
    })
  }

  const promoters = await ctx.tx
    .selectFrom('nightlife.promoter')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .execute()
  const arrived = await ctx.tx
    .selectFrom('nightlife.admission as a')
    .innerJoin('nightlife.listEntry as e', 'e.id', 'a.entryId')
    .select(['e.promoterId', 'a.people'])
    .where('a.eventId', '=', eventId)
    .where('a.direction', '=', 'in')
    .where('a.reentry', '=', false)
    .execute()
  const bookings = await ctx.tx
    .selectFrom('nightlife.vipBooking')
    .select(['promoterId', 'orderId'])
    .where('eventId', '=', eventId)
    .where('orderId', 'is not', null)
    .where('promoterId', 'is not', null)
    .execute()
  const spent = new Map<string, number>()
  for (const booking of bookings) {
    const { totals } = await orderView(ctx, booking.orderId as string)
    const id = booking.promoterId as string
    spent.set(id, (spent.get(id) ?? 0) + totals.netFils + totals.serviceChargeFils)
  }
  const earned = promoters
    .map((p) => {
      const guests = sum(arrived.filter((a) => a.promoterId === p.id).map((a) => a.people))
      const spendFils = spent.get(p.id) ?? 0
      return {
        name: p.name,
        kind: p.kind as 'promoter' | 'host',
        guests,
        spendFils,
        commissionFils: commission(p, guests, spendFils),
      }
    })
    .filter((p) => p.guests > 0 || p.spendFils > 0)

  const takings = sum(sales.map((s) => s.netFils))
  const commissionFils = sum(earned.map((e) => e.commissionFils))
  return {
    event: event as NightReport['event'],
    unpaidCoverFils: sum(unpaid.map((u) => Number(u.amountFils))),
    unpaidCoverPeople: sum(unpaid.map((u) => u.people)),
    admitted: firstEntries(await movementsOf(ctx, eventId)),
    refused: sum(refusals.map((r) => r.people)),
    takingsFils: takings,
    coverFils: sum(covers.filter((c) => c.paidAt !== null).map((c) => c.amountFils)),
    feeFils: row.feeFils,
    promoFils: row.promoFils,
    commissionFils,
    compFils: sum(comps.map((c) => c.valueFils)),
    walkoutFils: sum(
      walkouts
        .filter((w) => businessDay(new Date(w.openedAt), closingHour) === day)
        .map((w) => w.walkoutFils),
    ),
    openTabs,
    profitFils: takings - row.feeFils - row.promoFils - commissionFils,
    promoters: earned,
  }
}
