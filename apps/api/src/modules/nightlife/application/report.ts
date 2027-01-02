import type { NightReport } from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { getBranch } from '../../identity/index.ts'
import { orderView } from '../../ordering/index.ts'
import { firstEntries } from '../domain/rules.ts'
import { bottlesOfNight } from './bottle-runs.ts'
import { movementsOf, viewEvents } from './events.ts'
import { promoterRows } from './promoters.ts'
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
  const earned = await promoterRows(ctx, row.id, day, promoters, closingHour)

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
    bottles: await bottlesOfNight(ctx, day),
    profitFils: takings - row.feeFils - row.promoFils - commissionFils,
    promoters: earned,
  }
}
